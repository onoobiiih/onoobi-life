import type { Ctx, Route } from "../http/core.ts";
import { badRequest, notFound, obj, str } from "../http/core.ts";
import type { Db, SqlParam } from "../db/types.ts";
import { parseJson, toBool } from "../db/types.ts";
import { newId } from "../lib/crypto.ts";
import { audit } from "../lib/audit.ts";
import { notify } from "./notifications.ts";
import { isCountry, isLanguage } from "@onoobi/shared";

export interface MaintenanceNotice {
  enabled: boolean;
  message: string;
  updatedAt: string | null;
}

const startedAt = Date.now();

export async function getMaintenance(db: Db): Promise<MaintenanceNotice> {
  const row = await db.get<{ value: unknown; updated_at: string }>("SELECT value, updated_at FROM app_settings WHERE key = 'maintenance'");
  const v = parseJson<{ enabled?: boolean; message?: string }>(row?.value, {});
  return { enabled: v.enabled === true, message: v.message ?? "", updatedAt: row?.updated_at ?? null };
}

function clean(s: string): string {
  return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
}

async function userAudit(ctx: Ctx, userId: string) {
  const rows = await ctx.services.db.all<Record<string, unknown>>(
    `SELECT a.id, a.action, a.actor_role, a.metadata, a.ip, a.created_at, actor.email AS actor_email
       FROM audit_logs a LEFT JOIN users actor ON actor.id = a.actor_user_id
      WHERE (a.target_type = 'user' AND a.target_id = ?) OR a.actor_user_id = ?
      ORDER BY a.created_at DESC, a.id DESC LIMIT 30`,
    [userId, userId],
  );
  return rows.map((r) => ({
    id: r.id,
    action: r.action,
    actorEmail: r.actor_email ?? null,
    actorRole: r.actor_role,
    metadata: parseJson(r.metadata, {}),
    ip: r.ip,
    createdAt: r.created_at,
  }));
}

export const systemRoutes: Route[] = [
  {
    method: "GET",
    path: "/api/admin/users/:id",
    access: "admin",
    async handler(ctx) {
      const { db, now } = ctx.services;
      const u = await db.get<Record<string, unknown>>(
        `SELECT u.id, u.email, u.role, u.status, u.status_reason, u.mfa_enabled, u.created_at, u.last_login_at,
                pr.country, pr.display_name, pr.onboarding_completed_at, pf.language, pf.timezone,
                up.plan_code, up.valid_until, up.source
           FROM users u
           LEFT JOIN user_profiles pr ON pr.user_id = u.id
           LEFT JOIN user_preferences pf ON pf.user_id = u.id
           LEFT JOIN user_plans up ON up.user_id = u.id
          WHERE u.id = ?`,
        [ctx.params.id],
      );
      if (!u) throw notFound();
      const active = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?", [
        ctx.params.id,
        now().toISOString(),
      ]);
      return {
        user: {
          id: u.id,
          email: u.email,
          // Nome de exibição é metadado de conta (como o e-mail); nenhum dado financeiro/documento é exposto.
          displayName: u.display_name ?? null,
          role: u.role,
          status: u.status,
          statusReason: u.status_reason ?? null,
          mfaEnabled: toBool(u.mfa_enabled),
          createdAt: u.created_at,
          lastLoginAt: u.last_login_at,
          country: u.country,
          language: u.language,
          timezone: u.timezone,
          onboardingCompleted: Boolean(u.onboarding_completed_at),
          plan: u.plan_code,
          planUntil: u.valid_until,
          planSource: u.source,
          activeSessions: Number(active?.n ?? 0),
        },
        activity: await userAudit(ctx, String(u.id)),
      };
    },
  },
  {
    method: "GET",
    path: "/api/admin/announcements",
    access: "admin",
    async handler(ctx) {
      const rows = await ctx.services.db.all<Record<string, unknown>>(
        `SELECT a.*, u.email AS author FROM announcements a LEFT JOIN users u ON u.id = a.created_by ORDER BY a.created_at DESC LIMIT 50`,
      );
      return {
        announcements: rows.map((r) => ({
          id: r.id,
          title: r.title,
          body: r.body,
          priority: r.priority,
          audience: parseJson(r.audience, {}),
          recipients: Number(r.recipients),
          author: r.author ?? null,
          createdAt: r.created_at,
        })),
      };
    },
  },
  {
    method: "POST",
    path: "/api/admin/announcements",
    access: "admin",
    async handler(ctx) {
      const b = obj(ctx.body);
      const title = clean(str(b, "title", { min: 3, max: 120 })!);
      const body = clean(str(b, "body", { min: 3, max: 1000 })!);
      if (title.length < 3 || body.length < 3) throw badRequest({ title: "required" });
      const priority = b.priority ?? "normal";
      if (priority !== "low" && priority !== "normal" && priority !== "high") throw badRequest({ priority: "invalid" });
      const aud = b.audience === undefined ? {} : obj(b.audience);
      const language = aud.language ?? null;
      const country = aud.country ?? null;
      if (language !== null && !isLanguage(language)) throw badRequest({ language: "invalid" });
      if (country !== null && !isCountry(country)) throw badRequest({ country: "invalid" });
      const { db, now } = ctx.services;
      const where = ["u.status = 'active'"];
      const params: SqlParam[] = [];
      if (language) {
        where.push("pf.language = ?");
        params.push(language as string);
      }
      if (country) {
        where.push("pr.country = ?");
        params.push(country as string);
      }
      const id = newId();
      const recipients = await db.transaction(async (tx) => {
        const users = await tx.all<{ id: string }>(
          `SELECT u.id FROM users u
             LEFT JOIN user_preferences pf ON pf.user_id = u.id
             LEFT JOIN user_profiles pr ON pr.user_id = u.id
            WHERE ${where.join(" AND ")}`,
          params,
        );
        for (const u of users) {
          await notify(
            tx,
            u.id,
            { category: "system", priority: priority as "low" | "normal" | "high", titleKey: "notif.announcement.title", bodyKey: "notif.announcement.body", params: { title, body }, dedupeKey: `ann:${id}` },
            now(),
          );
        }
        const audience = { language, country };
        await tx.run(
          "INSERT INTO announcements (id, title, body, priority, audience, recipients, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          [id, title, body, priority as string, JSON.stringify(audience), users.length, ctx.auth!.userId, now().toISOString()],
        );
        await audit(tx, { actorUserId: ctx.auth!.userId, actorRole: "admin", action: "admin.announcement_sent", targetType: "announcement", targetId: id, metadata: { recipients: users.length, language, country }, ip: ctx.ip }, now());
        return users.length;
      });
      ctx.res.statusCode = 201;
      return { id, recipients };
    },
  },
  {
    method: "GET",
    path: "/api/admin/system",
    access: "admin",
    async handler(ctx) {
      const { db, config } = ctx.services;
      const t0 = Date.now();
      await db.get("SELECT 1 AS ok");
      const dbLatencyMs = Date.now() - t0;
      const counts = async (table: string) => Number((await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n ?? 0);
      return {
        version: "0.1.1",
        stage: 1,
        environment: config.env,
        database: { dialect: db.dialect, latencyMs: dbLatencyMs, users: await counts("users"), sessions: await counts("sessions"), auditEntries: await counts("audit_logs") },
        uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
        node: process.version,
        security: { adminRequireMfa: config.adminRequireMfa, https: config.appOrigin.startsWith("https://") },
        integrations: [
          { id: "database", status: "connected" },
          { id: "email", status: config.mailProvider === "console" ? "devOnly" : "connected" },
          { id: "googleLogin", status: config.integrations.google ? "connected" : "pending" },
          { id: "appleLogin", status: config.integrations.apple ? "connected" : "pending" },
          { id: "payments", status: "pending" },
          { id: "push", status: "pending" },
          { id: "banks", status: "pending" },
          { id: "ai", status: "pending" },
          { id: "maps", status: "pending" },
          { id: "storage", status: "pending" },
        ],
        maintenance: await getMaintenance(db),
      };
    },
  },
  {
    method: "PUT",
    path: "/api/admin/system/maintenance",
    access: "admin",
    async handler(ctx) {
      const b = obj(ctx.body);
      if (typeof b.enabled !== "boolean") throw badRequest({ enabled: "invalid" });
      const message = clean(str(b, "message", { max: 300, optional: true }) ?? "");
      const { db, now } = ctx.services;
      const value = JSON.stringify({ enabled: b.enabled, message });
      await db.run(
        `INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('maintenance', ?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        [value, ctx.auth!.userId, now().toISOString()],
      );
      await audit(db, { actorUserId: ctx.auth!.userId, actorRole: "admin", action: "admin.maintenance_updated", targetType: "system", targetId: "maintenance", metadata: { enabled: b.enabled, message }, ip: ctx.ip }, now());
      return { maintenance: await getMaintenance(db) };
    },
  },
];
