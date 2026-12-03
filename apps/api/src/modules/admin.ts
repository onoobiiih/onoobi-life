import type { Ctx, Route } from "../http/core.ts";
import { badRequest, forbidden, notFound, obj, str } from "../http/core.ts";
import { parseJson, toBool } from "../db/types.ts";
import type { SqlParam } from "../db/types.ts";
import { audit } from "../lib/audit.ts";
import { revokeAllSessions } from "./sessions.ts";
import { notify } from "./notifications.ts";
import { isPlanCode, PLAN_CODES } from "@onoobi/shared";

const DAY = 86_400_000;
const PAGE_SIZE = 25;

function page(ctx: Ctx): number {
  const p = Number(ctx.query.get("page") ?? 1);
  return Number.isInteger(p) && p >= 1 && p <= 10_000 ? p : 1;
}

function reason(b: Record<string, unknown>): string {
  const r = str(b, "reason", { min: 3, max: 500 })!.trim();
  if (r.length < 3) throw badRequest({ reason: "required" });
  return r;
}

async function targetUser(ctx: Ctx) {
  const u = await ctx.services.db.get<{ id: string; email: string; role: string; status: string }>("SELECT id, email, role, status FROM users WHERE id = ?", [ctx.params.id]);
  if (!u) throw notFound();
  if (u.id === ctx.auth!.userId) throw forbidden("FORBIDDEN");
  return u;
}

export const adminRoutes: Route[] = [
  {
    method: "GET",
    path: "/api/admin/overview",
    access: "admin",
    async handler(ctx) {
      const { db, now } = ctx.services;
      const t = now().getTime();
      const iso = (ms: number) => new Date(ms).toISOString();
      const count = async (sql: string, params: SqlParam[] = []) => Number((await db.get<{ n: number }>(sql, params))?.n ?? 0);
      const totalUsers = await count("SELECT COUNT(*) AS n FROM users");
      const signupRows = await db.all<{ created_at: string }>("SELECT created_at FROM users WHERE created_at > ?", [iso(t - 30 * DAY)]);
      const days: { date: string; count: number }[] = [];
      for (let i = 29; i >= 0; i--) days.push({ date: iso(t - i * DAY).slice(0, 10), count: 0 });
      for (const r of signupRows) {
        const d = days.find((x) => x.date === r.created_at.slice(0, 10));
        if (d) d.count += 1;
      }
      const planRows = await db.all<{ plan_code: string; valid_until: string | null }>("SELECT plan_code, valid_until FROM user_plans");
      const byPlan: Record<string, number> = Object.fromEntries(PLAN_CODES.map((c) => [c, 0]));
      for (const r of planRows) {
        const expired = r.valid_until && new Date(r.valid_until).getTime() <= t;
        byPlan[expired ? "FREE" : r.plan_code] = (byPlan[expired ? "FREE" : r.plan_code] ?? 0) + 1;
      }
      return {
        generatedAt: now().toISOString(),
        totalUsers,
        active7d: await count("SELECT COUNT(DISTINCT user_id) AS n FROM sessions WHERE last_seen_at > ?", [iso(t - 7 * DAY)]),
        active30d: await count("SELECT COUNT(DISTINCT user_id) AS n FROM sessions WHERE last_seen_at > ?", [iso(t - 30 * DAY)]),
        new30d: signupRows.length,
        mfaEnabled: await count("SELECT COUNT(*) AS n FROM users WHERE mfa_enabled = ?", [true]),
        suspendedOrBlocked: await count("SELECT COUNT(*) AS n FROM users WHERE status <> 'active'"),
        signupsByDay: days,
        byCountry: await db.all<{ key: string | null; n: number }>(
          "SELECT p.country AS key, COUNT(*) AS n FROM user_profiles p GROUP BY p.country ORDER BY n DESC LIMIT 15",
        ),
        byLanguage: await db.all<{ key: string; n: number }>("SELECT language AS key, COUNT(*) AS n FROM user_preferences GROUP BY language ORDER BY n DESC"),
        byPlan,
        // Receita só existirá com a integração de pagamentos (Etapa 5). Nunca exibimos valores inventados.
        revenue: { connected: false, paidSubscribers: await count("SELECT COUNT(*) AS n FROM user_plans WHERE source IN ('store', 'stripe')"), mrrMinor: null, arrMinor: null },
      };
    },
  },
  {
    method: "GET",
    path: "/api/admin/users",
    access: "admin",
    async handler(ctx) {
      const { db } = ctx.services;
      const q = (ctx.query.get("q") ?? "").trim().toLowerCase().slice(0, 100);
      const status = ctx.query.get("status") ?? "";
      const p = page(ctx);
      const conds: string[] = [];
      const params: SqlParam[] = [];
      if (q) {
        conds.push("u.email LIKE ? ESCAPE '\\'");
        params.push(`%${q.replace(/[\\%_]/g, (m) => "\\" + m)}%`);
      }
      if (status) {
        if (!["active", "suspended", "blocked"].includes(status)) throw badRequest({ status: "invalid" });
        conds.push("u.status = ?");
        params.push(status);
      }
      const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";
      const total = Number((await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM users u ${where}`, params))?.n ?? 0);
      const rows = await db.all<Record<string, unknown>>(
        `SELECT u.id, u.email, u.role, u.status, u.mfa_enabled, u.created_at, u.last_login_at,
                pr.country, pf.language, up.plan_code, up.valid_until, up.source
           FROM users u
           LEFT JOIN user_profiles pr ON pr.user_id = u.id
           LEFT JOIN user_preferences pf ON pf.user_id = u.id
           LEFT JOIN user_plans up ON up.user_id = u.id
           ${where}
          ORDER BY u.created_at DESC LIMIT ? OFFSET ?`,
        [...params, PAGE_SIZE, (p - 1) * PAGE_SIZE],
      );
      return {
        page: p,
        pageSize: PAGE_SIZE,
        total,
        users: rows.map((r) => ({
          id: r.id,
          email: r.email,
          role: r.role,
          status: r.status,
          mfaEnabled: toBool(r.mfa_enabled),
          createdAt: r.created_at,
          lastLoginAt: r.last_login_at,
          country: r.country,
          language: r.language,
          plan: r.plan_code,
          planUntil: r.valid_until,
          planSource: r.source,
        })),
      };
    },
  },
  {
    method: "POST",
    path: "/api/admin/users/:id/status",
    access: "admin",
    async handler(ctx) {
      const b = obj(ctx.body);
      const status = b.status;
      if (status !== "active" && status !== "suspended" && status !== "blocked") throw badRequest({ status: "invalid" });
      const why = reason(b);
      const u = await targetUser(ctx);
      if (u.role === "admin") throw forbidden("FORBIDDEN");
      const { db, now } = ctx.services;
      await db.transaction(async (tx) => {
        await tx.run("UPDATE users SET status = ?, status_reason = ?, updated_at = ? WHERE id = ?", [status, why, now().toISOString(), u.id]);
        if (status !== "active") await revokeAllSessions(tx, u.id, now());
        await audit(tx, { actorUserId: ctx.auth!.userId, actorRole: "admin", action: `admin.user_status.${status}`, targetType: "user", targetId: u.id, metadata: { from: u.status, to: status, reason: why }, ip: ctx.ip }, now());
      });
      return { ok: true };
    },
  },
  {
    method: "POST",
    path: "/api/admin/users/:id/revoke-sessions",
    access: "admin",
    async handler(ctx) {
      const b = obj(ctx.body);
      const why = reason(b);
      const u = await targetUser(ctx);
      const { db, now } = ctx.services;
      const n = await revokeAllSessions(db, u.id, now());
      await audit(db, { actorUserId: ctx.auth!.userId, actorRole: "admin", action: "admin.user_sessions_revoked", targetType: "user", targetId: u.id, metadata: { count: n, reason: why }, ip: ctx.ip }, now());
      return { ok: true, revoked: n };
    },
  },
  {
    method: "POST",
    path: "/api/admin/users/:id/plan",
    access: "admin",
    async handler(ctx) {
      const b = obj(ctx.body);
      if (!isPlanCode(b.plan)) throw badRequest({ plan: "invalid" });
      const why = reason(b);
      const u = await targetUser(ctx);
      const { db, now } = ctx.services;
      let until: string | null = null;
      if (b.plan !== "FREE") {
        const raw = str(b, "until", { max: 40 })!;
        const d = new Date(raw);
        const t = now().getTime();
        if (Number.isNaN(d.getTime()) || d.getTime() <= t || d.getTime() > t + 730 * DAY) throw badRequest({ until: "invalid" });
        until = d.toISOString();
      }
      await db.transaction(async (tx) => {
        await tx.run(
          `UPDATE user_plans SET plan_code = ?, source = ?, valid_until = ?, granted_by = ?, updated_at = ? WHERE user_id = ?`,
          [b.plan as string, b.plan === "FREE" ? "default" : "promo", until, ctx.auth!.userId, now().toISOString(), u.id],
        );
        await audit(tx, { actorUserId: ctx.auth!.userId, actorRole: "admin", action: "admin.plan_granted", targetType: "user", targetId: u.id, metadata: { plan: b.plan as string, until, reason: why }, ip: ctx.ip }, now());
        if (until) {
          await notify(tx, u.id, { category: "system", titleKey: "notif.planGranted.title", bodyKey: "notif.planGranted.body", params: { plan: b.plan as string, until: until.slice(0, 10) } }, now());
        }
      });
      return { ok: true };
    },
  },
  {
    method: "GET",
    path: "/api/admin/plans",
    access: "admin",
    async handler(ctx) {
      const rows = await ctx.services.db.all<Record<string, unknown>>("SELECT * FROM plans ORDER BY sort_order");
      return { plans: rows.map(planDto) };
    },
  },
  {
    method: "PATCH",
    path: "/api/admin/plans/:code",
    access: "admin",
    async handler(ctx) {
      const code = ctx.params.code;
      if (!isPlanCode(code)) throw notFound();
      const b = obj(ctx.body);
      const set: Record<string, SqlParam> = {};
      const intField = (key: string, col: string, min: number, max: number) => {
        if (!(key in b)) return;
        const v = b[key];
        if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) throw badRequest({ [key]: "invalid" });
        set[col] = v;
      };
      intField("priceMonthlyMinor", "price_monthly_minor", 0, 1_000_000);
      intField("priceYearlyMinor", "price_yearly_minor", 0, 10_000_000);
      intField("trialDays", "trial_days", 0, 90);
      intField("maxMembers", "max_members", 1, 50);
      if ("active" in b) {
        if (typeof b.active !== "boolean") throw badRequest({ active: "invalid" });
        if (code === "FREE" && b.active === false) throw badRequest({ active: "free_plan_required" });
        set.active = b.active;
      }
      if (code === "FREE" && ((set.price_monthly_minor ?? 0) !== 0 || (set.price_yearly_minor ?? 0) !== 0)) throw badRequest({ price: "free_plan_must_be_zero" });
      const { db, now } = ctx.services;
      const before = await db.get<Record<string, unknown>>("SELECT * FROM plans WHERE code = ?", [code]);
      if (!before) throw notFound();
      const keys = Object.keys(set);
      if (!keys.length) return { plan: planDto(before) };
      await db.transaction(async (tx) => {
        await tx.run(`UPDATE plans SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ?, updated_by = ? WHERE code = ?`, [
          ...keys.map((k) => set[k]),
          now().toISOString(),
          ctx.auth!.userId,
          code,
        ]);
        const meta: Record<string, string | number | boolean | null> = {};
        for (const k of keys) {
          meta[`${k}.from`] = before[k] as string | number | boolean | null;
          meta[`${k}.to`] = set[k];
        }
        await audit(tx, { actorUserId: ctx.auth!.userId, actorRole: "admin", action: "admin.plan_updated", targetType: "plan", targetId: code, metadata: meta, ip: ctx.ip }, now());
      });
      return { plan: planDto((await db.get<Record<string, unknown>>("SELECT * FROM plans WHERE code = ?", [code]))!) };
    },
  },
  {
    method: "GET",
    path: "/api/admin/audit",
    access: "admin",
    async handler(ctx) {
      const { db } = ctx.services;
      const p = page(ctx);
      const action = (ctx.query.get("action") ?? "").trim().slice(0, 80);
      const where = action ? "WHERE a.action LIKE ? ESCAPE '\\'" : "";
      const params: SqlParam[] = action ? [`${action.replace(/[\\%_]/g, (m) => "\\" + m)}%`] : [];
      const rows = await db.all<Record<string, unknown>>(
        `SELECT a.id, a.action, a.actor_role, a.target_type, a.target_id, a.metadata, a.ip, a.created_at,
                actor.email AS actor_email, target.email AS target_email
           FROM audit_logs a
           LEFT JOIN users actor ON actor.id = a.actor_user_id
           LEFT JOIN users target ON a.target_type = 'user' AND target.id = a.target_id
           ${where}
          ORDER BY a.created_at DESC, a.id DESC LIMIT ? OFFSET ?`,
        [...params, PAGE_SIZE + 1, (p - 1) * PAGE_SIZE],
      );
      return {
        page: p,
        hasMore: rows.length > PAGE_SIZE,
        entries: rows.slice(0, PAGE_SIZE).map((r) => ({
          id: r.id,
          action: r.action,
          actorEmail: r.actor_email ?? null,
          actorRole: r.actor_role,
          targetType: r.target_type,
          targetId: r.target_id,
          targetEmail: r.target_email ?? null,
          metadata: parseJson(r.metadata, {}),
          ip: r.ip,
          createdAt: r.created_at,
        })),
      };
    },
  },
  {
    method: "POST",
    path: "/api/admin/preview",
    access: "admin",
    async handler(ctx) {
      const b = obj(ctx.body);
      const plan = b.plan === null ? null : b.plan;
      if (plan !== null && !isPlanCode(plan)) throw badRequest({ plan: "invalid" });
      const { db, now } = ctx.services;
      await db.run("UPDATE sessions SET preview_plan = ? WHERE id = ?", [plan, ctx.auth!.sessionId]);
      await audit(db, { actorUserId: ctx.auth!.userId, actorRole: "admin", action: "admin.preview_mode", targetType: "session", targetId: ctx.auth!.sessionId, metadata: { plan }, ip: ctx.ip }, now());
      return { ok: true, previewPlan: plan };
    },
  },
];

function planDto(r: Record<string, unknown>) {
  return {
    code: r.code,
    priceMonthlyMinor: Number(r.price_monthly_minor),
    priceYearlyMinor: Number(r.price_yearly_minor),
    currency: String(r.currency).trim(),
    trialDays: Number(r.trial_days),
    maxMembers: Number(r.max_members),
    features: parseJson<string[]>(r.features, []),
    active: toBool(r.active),
    updatedAt: r.updated_at,
  };
}

export const planRoutes: Route[] = [
  {
    method: "GET",
    path: "/api/plans",
    access: "public",
    async handler(ctx) {
      const rows = await ctx.services.db.all<Record<string, unknown>>("SELECT * FROM plans WHERE active = ? ORDER BY sort_order", [true]);
      return { plans: rows.map(planDto) };
    },
  },
];

