import type { Ctx, Route } from "../http/core.ts";
import { HttpError, FileResponse, badRequest, notFound, obj, str } from "../http/core.ts";
import type { SqlParam } from "../db/types.ts";
import { parseJson, toBool } from "../db/types.ts";
import { hashPassword, verifyPassword, encrypt, decrypt, recoveryCode, sha256, newId } from "../lib/crypto.ts";
import { generateTotpSecret, otpauthUrl, verifyTotp } from "../lib/totp.ts";
import { audit } from "../lib/audit.ts";
import { buildMe, getPlan, getPreferences, getProfile } from "./accounts.ts";
import { notify } from "./notifications.ts";
import { clearSessionCookie, revokeAllSessions } from "./sessions.ts";
import { consumeSecondFactor } from "./auth.ts";
import {
  isAvatarDataUrl,
  isCountry,
  isCurrency,
  isTimeZone,
  isLanguage,
  isHexColor,
  isClockTime,
  cleanText,
  passwordIssues,
  PASSWORD_MAX,
  RESIDENCE_TYPES,
  PERSONAL_GOALS,
  THEMES,
  PALETTES,
  PALETTE_MODE,
  TEXT_SCALES,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CHANNELS,
  normalizeDashboardLayout,
} from "@onoobi/shared";
import type { NotificationPrefs, SessionDto, Palette } from "@onoobi/shared";

const ONBOARDING_STEPS = 4;
const RECOVERY_CODES = 10;

function text(b: Record<string, unknown>, key: string, max: number): string | null {
  try {
    return cleanText(b[key], max);
  } catch {
    throw badRequest({ [key]: "invalid" });
  }
}

function validateNotificationPrefs(v: unknown): NotificationPrefs {
  const o = obj(v);
  const cats = obj(o.categories);
  const categories = {} as NotificationPrefs["categories"];
  for (const c of NOTIFICATION_CATEGORIES) {
    const entry = cats[c] === undefined ? {} : obj(cats[c]);
    categories[c] = {} as Record<(typeof NOTIFICATION_CHANNELS)[number], boolean>;
    for (const ch of NOTIFICATION_CHANNELS) {
      const val = entry[ch];
      if (val !== undefined && typeof val !== "boolean") throw badRequest({ notificationPrefs: "invalid" });
      categories[c][ch] = val ?? true;
    }
  }
  // Alertas de segurança in-app não podem ser desligados.
  categories.security.inApp = true;
  const q = o.quietHours === undefined ? { enabled: false, start: "22:00", end: "07:00" } : obj(o.quietHours);
  if (typeof q.enabled !== "boolean" || !isClockTime(q.start) || !isClockTime(q.end)) throw badRequest({ quietHours: "invalid" });
  if (typeof o.hideSensitiveOnLockScreen !== "boolean") throw badRequest({ hideSensitiveOnLockScreen: "invalid" });
  return { categories, quietHours: { enabled: q.enabled, start: q.start as string, end: q.end as string }, hideSensitiveOnLockScreen: o.hideSensitiveOnLockScreen };
}

async function requirePasswordAndFactor(ctx: Ctx, b: Record<string, unknown>) {
  const { db } = ctx.services;
  const password = str(b, "password", { max: PASSWORD_MAX })!;
  const user = await db.get<{ id: string; email: string; password_hash: string; role: "user" | "admin"; status: string; mfa_enabled: unknown; mfa_secret_enc: string | null; mfa_last_step: number | null }>(
    "SELECT * FROM users WHERE id = ?",
    [ctx.auth!.userId],
  );
  if (!user) throw notFound();
  if (!ctx.services.limiter.hit(`reauth:${user.id}`, 10, 15 * 60_000)) throw new HttpError(429, "RATE_LIMITED");
  if (!(await verifyPassword(password, user.password_hash))) throw new HttpError(401, "INVALID_CREDENTIALS", "Wrong password", { password: "invalid" });
  if (toBool(user.mfa_enabled)) {
    const code = str(b, "code", { max: 20, optional: true });
    if (!code || !(await consumeSecondFactor(db, ctx, user, code))) throw new HttpError(401, "MFA_INVALID", "Invalid code", { code: "invalid" });
  }
  return user;
}

export const meRoutes: Route[] = [
  {
    method: "GET",
    path: "/api/me",
    access: "user",
    handler: async (ctx) => buildMe(ctx.services, ctx.auth!),
  },
  {
    method: "PATCH",
    path: "/api/me/profile",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      const set: Record<string, SqlParam> = {};
      if ("displayName" in b) set.display_name = text(b, "displayName", 80);
      if ("state" in b) set.state = text(b, "state", 80);
      if ("city" in b) set.city = text(b, "city", 80);
      if ("profession" in b) set.profession = text(b, "profession", 80);
      if ("avatarDataUrl" in b) {
        if (b.avatarDataUrl !== null && !isAvatarDataUrl(b.avatarDataUrl)) throw badRequest({ avatarDataUrl: "invalid" });
        set.avatar_data_url = b.avatarDataUrl as string | null;
      }
      if ("country" in b) {
        if (b.country !== null && !isCountry(b.country)) throw badRequest({ country: "invalid" });
        set.country = b.country as string | null;
      }
      if ("residenceType" in b) {
        if (b.residenceType !== null && !(RESIDENCE_TYPES as readonly unknown[]).includes(b.residenceType)) throw badRequest({ residenceType: "invalid" });
        set.residence_type = b.residenceType as string | null;
      }
      if ("goals" in b) {
        const g = b.goals;
        if (!Array.isArray(g) || g.length > PERSONAL_GOALS.length || g.some((x) => !(PERSONAL_GOALS as readonly unknown[]).includes(x))) throw badRequest({ goals: "invalid" });
        set.goals = JSON.stringify([...new Set(g as string[])]);
      }
      const keys = Object.keys(set);
      if (keys.length) {
        const { db, now } = ctx.services;
        await db.run(`UPDATE user_profiles SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE user_id = ?`, [
          ...keys.map((k) => set[k]),
          now().toISOString(),
          ctx.auth!.userId,
        ]);
      }
      return { profile: await getProfile(ctx.services.db, ctx.auth!.userId) };
    },
  },
  {
    method: "PATCH",
    path: "/api/me/preferences",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      const set: Record<string, SqlParam> = {};
      if ("language" in b) {
        if (!isLanguage(b.language)) throw badRequest({ language: "invalid" });
        set.language = b.language;
      }
      if ("currency" in b) {
        if (!isCurrency(b.currency)) throw badRequest({ currency: "invalid" });
        set.currency = b.currency;
      }
      if ("timezone" in b) {
        if (!isTimeZone(b.timezone)) throw badRequest({ timezone: "invalid" });
        set.timezone = b.timezone;
      }
      if ("theme" in b) {
        if (!(THEMES as readonly unknown[]).includes(b.theme)) throw badRequest({ theme: "invalid" });
        set.theme = b.theme as string;
      }
      if ("palette" in b) {
        if (!(PALETTES as readonly unknown[]).includes(b.palette)) throw badRequest({ palette: "invalid" });
        const palette = b.palette as Palette;
        set.palette = palette;
        // O modo claro/escuro acompanha a paleta (exceto "custom", que usa o theme informado).
        const mode = PALETTE_MODE[palette];
        if (mode) set.theme = mode;
      }
      if ("hideAmounts" in b) {
        if (typeof b.hideAmounts !== "boolean") throw badRequest({ hideAmounts: "invalid" });
        set.hide_amounts = b.hideAmounts;
      }
      if ("accentColor" in b) {
        if (!isHexColor(b.accentColor)) throw badRequest({ accentColor: "invalid" });
        set.accent_color = (b.accentColor as string).toUpperCase();
      }
      if ("textScale" in b) {
        if (!(TEXT_SCALES as readonly unknown[]).includes(b.textScale)) throw badRequest({ textScale: "invalid" });
        set.text_scale = b.textScale as number;
      }
      for (const [k, col] of [["highContrast", "high_contrast"], ["reduceMotion", "reduce_motion"]] as const) {
        if (k in b) {
          if (typeof b[k] !== "boolean") throw badRequest({ [k]: "invalid" });
          set[col] = b[k] as boolean;
        }
      }
      if ("notificationPrefs" in b) set.notification_prefs = JSON.stringify(validateNotificationPrefs(b.notificationPrefs));
      const keys = Object.keys(set);
      if (keys.length) {
        const { db, now } = ctx.services;
        await db.run(`UPDATE user_preferences SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE user_id = ?`, [
          ...keys.map((k) => set[k]),
          now().toISOString(),
          ctx.auth!.userId,
        ]);
      }
      return { preferences: await getPreferences(ctx.services.db, ctx.auth!.userId) };
    },
  },
  {
    method: "PUT",
    path: "/api/me/dashboard",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      if (!Array.isArray(b.layout) || b.layout.length > 50) throw badRequest({ layout: "invalid" });
      const layout = normalizeDashboardLayout(b.layout);
      const { db, now } = ctx.services;
      await db.run("UPDATE user_preferences SET dashboard_layout = ?, updated_at = ? WHERE user_id = ?", [JSON.stringify(layout), now().toISOString(), ctx.auth!.userId]);
      return { layout };
    },
  },
  {
    method: "POST",
    path: "/api/me/onboarding",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      const step = b.step;
      if (typeof step !== "number" || !Number.isInteger(step) || step < 0 || step > ONBOARDING_STEPS) throw badRequest({ step: "invalid" });
      const { db, now } = ctx.services;
      if (b.completed === true) {
        // COALESCE: a data de conclusão é gravada uma única vez — o onboarding não volta a ser exibido.
        await db.run("UPDATE user_profiles SET onboarding_step = ?, onboarding_completed_at = COALESCE(onboarding_completed_at, ?), updated_at = ? WHERE user_id = ?", [
          ONBOARDING_STEPS,
          now().toISOString(),
          now().toISOString(),
          ctx.auth!.userId,
        ]);
      } else {
        await db.run("UPDATE user_profiles SET onboarding_step = ?, updated_at = ? WHERE user_id = ?", [step, now().toISOString(), ctx.auth!.userId]);
      }
      return { profile: await getProfile(db, ctx.auth!.userId) };
    },
  },
  {
    method: "POST",
    path: "/api/me/password",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      const current = str(b, "currentPassword", { max: PASSWORD_MAX })!;
      const next = str(b, "newPassword", { max: PASSWORD_MAX })!;
      const { db, now, config, limiter } = ctx.services;
      if (!limiter.hit(`pwchange:${ctx.auth!.userId}`, 10, 15 * 60_000)) throw new HttpError(429, "RATE_LIMITED");
      const user = await db.get<{ password_hash: string; email: string }>("SELECT password_hash, email FROM users WHERE id = ?", [ctx.auth!.userId]);
      if (!user || !(await verifyPassword(current, user.password_hash))) throw new HttpError(401, "INVALID_CREDENTIALS", "Wrong password", { currentPassword: "invalid" });
      const issues = passwordIssues(next, user.email);
      if (issues.length) throw new HttpError(400, "WEAK_PASSWORD", "Weak password", { newPassword: issues.join(",") });
      const hash = await hashPassword(next, config.passwordHashCost);
      await db.transaction(async (tx) => {
        await tx.run("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?", [hash, now().toISOString(), ctx.auth!.userId]);
        await revokeAllSessions(tx, ctx.auth!.userId, now(), ctx.auth!.sessionId);
        await audit(tx, { actorUserId: ctx.auth!.userId, actorRole: ctx.auth!.role, action: "auth.password_changed", targetType: "user", targetId: ctx.auth!.userId, ip: ctx.ip }, now());
        await notify(tx, ctx.auth!.userId, { category: "security", priority: "high", titleKey: "notif.passwordChanged.title", bodyKey: "notif.passwordChanged.body" }, now());
      });
      return { ok: true };
    },
  },
  {
    method: "GET",
    path: "/api/me/sessions",
    access: "user",
    async handler(ctx) {
      const { db, now, config } = ctx.services;
      const idleCutoff = new Date(now().getTime() - config.sessionIdleDays * 86_400_000).toISOString();
      const rows = await db.all<{ id: string; device_label: string; ip: string | null; created_at: string; last_seen_at: string }>(
        `SELECT id, device_label, ip, created_at, last_seen_at FROM sessions
          WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? AND last_seen_at > ?
          ORDER BY last_seen_at DESC`,
        [ctx.auth!.userId, now().toISOString(), idleCutoff],
      );
      const sessions: SessionDto[] = rows.map((r) => ({
        id: r.id,
        deviceLabel: r.device_label,
        ip: r.ip,
        createdAt: r.created_at,
        lastSeenAt: r.last_seen_at,
        current: r.id === ctx.auth!.sessionId,
      }));
      return { sessions };
    },
  },
  {
    method: "DELETE",
    path: "/api/me/sessions/:id",
    access: "user",
    async handler(ctx) {
      const { db, now } = ctx.services;
      const r = await db.run("UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL", [now().toISOString(), ctx.params.id, ctx.auth!.userId]);
      if (r.changes === 0) throw notFound();
      await audit(db, { actorUserId: ctx.auth!.userId, actorRole: ctx.auth!.role, action: "auth.session_revoked", targetType: "session", targetId: ctx.params.id, ip: ctx.ip }, now());
      if (ctx.params.id === ctx.auth!.sessionId) clearSessionCookie(ctx);
      return { ok: true };
    },
  },
  {
    method: "POST",
    path: "/api/me/sessions/revoke-others",
    access: "user",
    async handler(ctx) {
      const { db, now } = ctx.services;
      const n = await revokeAllSessions(db, ctx.auth!.userId, now(), ctx.auth!.sessionId);
      await audit(db, { actorUserId: ctx.auth!.userId, actorRole: ctx.auth!.role, action: "auth.sessions_revoked_others", targetType: "user", targetId: ctx.auth!.userId, metadata: { count: n }, ip: ctx.ip }, now());
      return { ok: true, revoked: n };
    },
  },
  {
    method: "POST",
    path: "/api/me/mfa/setup",
    access: "user",
    async handler(ctx) {
      if (ctx.auth!.mfaEnabled) throw new HttpError(409, "VALIDATION", "MFA already enabled");
      const { db, config } = ctx.services;
      const secret = generateTotpSecret();
      await db.run("UPDATE users SET mfa_pending_secret_enc = ? WHERE id = ?", [encrypt(secret, config.encryptionKey), ctx.auth!.userId]);
      return { secret, otpauthUrl: otpauthUrl(secret, ctx.auth!.email) };
    },
  },
  {
    method: "POST",
    path: "/api/me/mfa/enable",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      const code = str(b, "code", { max: 10 })!;
      const { db, config, now, limiter } = ctx.services;
      if (!limiter.hit(`mfa-enable:${ctx.auth!.userId}`, 10, 15 * 60_000)) throw new HttpError(429, "RATE_LIMITED");
      const row = await db.get<{ mfa_pending_secret_enc: string | null; mfa_enabled: unknown }>("SELECT mfa_pending_secret_enc, mfa_enabled FROM users WHERE id = ?", [ctx.auth!.userId]);
      if (!row?.mfa_pending_secret_enc || toBool(row.mfa_enabled)) throw new HttpError(409, "VALIDATION", "Run setup first");
      const secret = decrypt(row.mfa_pending_secret_enc, config.encryptionKey);
      const step = verifyTotp(secret, code.trim(), now().getTime(), null);
      if (step === null) throw new HttpError(400, "MFA_INVALID", "Invalid code", { code: "invalid" });
      const codes = Array.from({ length: RECOVERY_CODES }, () => recoveryCode());
      await db.transaction(async (tx) => {
        await tx.run("UPDATE users SET mfa_enabled = ?, mfa_secret_enc = ?, mfa_pending_secret_enc = NULL, mfa_last_step = ?, updated_at = ? WHERE id = ?", [
          true,
          row.mfa_pending_secret_enc,
          step,
          now().toISOString(),
          ctx.auth!.userId,
        ]);
        await tx.run("DELETE FROM mfa_recovery_codes WHERE user_id = ?", [ctx.auth!.userId]);
        for (const c of codes) {
          await tx.run("INSERT INTO mfa_recovery_codes (id, user_id, code_hash, created_at) VALUES (?, ?, ?, ?)", [newId(), ctx.auth!.userId, sha256(c), now().toISOString()]);
        }
        // A sessão atual acabou de provar posse do segundo fator.
        await tx.run("UPDATE sessions SET mfa_verified = ? WHERE id = ?", [true, ctx.auth!.sessionId]);
        await audit(tx, { actorUserId: ctx.auth!.userId, actorRole: ctx.auth!.role, action: "auth.mfa_enabled", targetType: "user", targetId: ctx.auth!.userId, ip: ctx.ip }, now());
        await notify(tx, ctx.auth!.userId, { category: "security", priority: "high", titleKey: "notif.mfaEnabled.title", bodyKey: "notif.mfaEnabled.body" }, now());
      });
      return { recoveryCodes: codes };
    },
  },
  {
    method: "POST",
    path: "/api/me/mfa/disable",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      if (!ctx.auth!.mfaEnabled) throw new HttpError(409, "VALIDATION", "MFA not enabled");
      await requirePasswordAndFactor(ctx, b);
      const { db, now } = ctx.services;
      await db.transaction(async (tx) => {
        await tx.run("UPDATE users SET mfa_enabled = ?, mfa_secret_enc = NULL, mfa_pending_secret_enc = NULL, mfa_last_step = NULL, updated_at = ? WHERE id = ?", [false, now().toISOString(), ctx.auth!.userId]);
        await tx.run("DELETE FROM mfa_recovery_codes WHERE user_id = ?", [ctx.auth!.userId]);
        await tx.run("UPDATE sessions SET mfa_verified = ? WHERE user_id = ?", [false, ctx.auth!.userId]);
        await audit(tx, { actorUserId: ctx.auth!.userId, actorRole: ctx.auth!.role, action: "auth.mfa_disabled", targetType: "user", targetId: ctx.auth!.userId, ip: ctx.ip }, now());
        await notify(tx, ctx.auth!.userId, { category: "security", priority: "high", titleKey: "notif.mfaDisabled.title", bodyKey: "notif.mfaDisabled.body" }, now());
      });
      return { ok: true };
    },
  },
  {
    method: "GET",
    path: "/api/me/export",
    access: "user",
    async handler(ctx) {
      const { db, now } = ctx.services;
      const uid = ctx.auth!.userId;
      const user = await db.get<Record<string, unknown>>("SELECT id, email, role, status, mfa_enabled, created_at, updated_at, last_login_at FROM users WHERE id = ?", [uid]);
      const data = {
        exportedAt: now().toISOString(),
        format: "onoobi-life-export/v1",
        account: { ...user, mfa_enabled: toBool(user?.mfa_enabled) },
        profile: await getProfile(db, uid),
        preferences: await getPreferences(db, uid),
        plan: await getPlan(db, uid, now()),
        consents: await db.all("SELECT kind, version, granted, created_at FROM consents WHERE user_id = ? ORDER BY created_at", [uid]),
        sessions: await db.all("SELECT device_label, ip, created_at, last_seen_at, expires_at, revoked_at FROM sessions WHERE user_id = ? ORDER BY created_at", [uid]),
        notifications: (await db.all<Record<string, unknown>>("SELECT category, priority, title_key, body_key, params, read_at, created_at FROM notifications WHERE user_id = ? ORDER BY created_at", [uid])).map(
          (n) => ({ ...n, params: parseJson(n.params, {}) }),
        ),
        finance: {
          accounts: await db.all("SELECT id, name, type, currency, institution, opening_balance_minor, credit_limit_minor, archived, created_at FROM financial_accounts WHERE user_id = ? ORDER BY created_at", [uid]),
          categories: await db.all("SELECT id, kind, name FROM custom_categories WHERE user_id = ?", [uid]),
          transactions: await db.all("SELECT id, account_id, kind, amount_minor, currency, date, description, category, transfer_account_id, payment_method, notes, is_business, source, created_at FROM transactions WHERE user_id = ? ORDER BY date, created_at", [uid]),
          budgets: await db.all("SELECT category, period, amount_minor, currency, created_at FROM budgets WHERE user_id = ?", [uid]),
          bills: await db.all("SELECT name, amount_minor, currency, due_date, frequency, company, category, status, created_at FROM bills WHERE user_id = ?", [uid]),
          goals: await db.all("SELECT id, name, target_minor, currency, deadline, priority, completed_at, created_at FROM goals WHERE user_id = ?", [uid]),
          goalContributions: await db.all("SELECT goal_id, account_id, amount_minor, date, created_at FROM goal_contributions WHERE user_id = ? ORDER BY date", [uid]),
          debts: await db.all("SELECT id, name, kind, creditor, currency, balance_minor, apr_bp, min_payment_minor, due_day, created_at FROM debts WHERE user_id = ?", [uid]),
          debtPayments: await db.all("SELECT debt_id, amount_minor, date, created_at FROM debt_payments WHERE user_id = ? ORDER BY date", [uid]),
          creditScores: await db.all("SELECT score, date, source FROM credit_scores WHERE user_id = ? ORDER BY date", [uid]),
          // Fotos dos recibos ficam fora do JSON (tamanho); os dados de cada recibo vão aqui.
          receipts: await db.all("SELECT id, merchant, amount_minor, currency, date, category, transaction_id, notes, created_at FROM receipts WHERE user_id = ? ORDER BY date", [uid]),
        },
        activity: (await db.all<Record<string, unknown>>("SELECT action, target_type, ip, created_at, metadata FROM audit_logs WHERE target_id = ? OR actor_user_id = ? ORDER BY created_at", [uid, uid])).map(
          (a) => ({ ...a, metadata: parseJson(a.metadata, {}) }),
        ),
      };
      await audit(db, { actorUserId: uid, actorRole: ctx.auth!.role, action: "privacy.data_exported", targetType: "user", targetId: uid, ip: ctx.ip }, now());
      return new FileResponse(`onubi-life-export-${now().toISOString().slice(0, 10)}.json`, "application/json", JSON.stringify(data, null, 2));
    },
  },
  {
    method: "POST",
    path: "/api/me/delete",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      if (b.confirm !== true) throw new HttpError(400, "CONFIRMATION_MISMATCH", "Confirmation required", { confirm: "required" });
      const user = await requirePasswordAndFactor(ctx, b);
      const { db, now } = ctx.services;
      if (user.role === "admin") {
        const admins = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND status = 'active'");
        if (Number(admins?.n ?? 0) <= 1) throw new HttpError(409, "FORBIDDEN", "Cannot delete the last administrator");
      }
      await db.transaction(async (tx) => {
        // ON DELETE CASCADE remove perfil, preferências, sessões, tokens, notificações, consentimentos e plano.
        await tx.run("DELETE FROM users WHERE id = ?", [user.id]);
        await tx.run("DELETE FROM email_outbox WHERE to_email = ?", [user.email]);
        // Registro mínimo e sem dados pessoais (sem e-mail), para fins de auditoria.
        await audit(tx, { actorUserId: user.id, actorRole: user.role, action: "privacy.account_deleted", targetType: "user", targetId: user.id, ip: null }, now());
      });
      clearSessionCookie(ctx);
      return { ok: true };
    },
  },
];
