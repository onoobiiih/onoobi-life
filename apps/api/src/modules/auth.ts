import type { Ctx, Route } from "../http/core.ts";
import { HttpError, badRequest, obj, str } from "../http/core.ts";
import { hashPassword, verifyPassword, passwordNeedsRehash, randomToken, sha256, newId, decrypt } from "../lib/crypto.ts";
import { verifyTotp } from "../lib/totp.ts";
import { audit } from "../lib/audit.ts";
import { createSession, clearSessionCookie, revokeAllSessions } from "./sessions.ts";
import { buildMe, createUserRecords } from "./accounts.ts";
import { notify } from "./notifications.ts";
import { getMaintenance } from "./system.ts";
import type { Db } from "../db/types.ts";
import { toBool } from "../db/types.ts";
import {
  isEmail,
  normalizeEmail,
  passwordIssues,
  PASSWORD_MAX,
  isLanguage,
  negotiateLanguage,
  isTimeZone,
  translate,
} from "@onoobi/shared";
import type { Language } from "@onoobi/shared";

const MIN = 60_000;
const RESET_TTL_MS = 30 * MIN;
const MFA_CHALLENGE_TTL_MS = 5 * MIN;
const MFA_MAX_ATTEMPTS = 5;

/** Hash fictício usado quando o e-mail não existe, para igualar o tempo de resposta (evita enumeração). */
let dummyHash: Promise<string> | null = null;
function getDummyHash(cost: number) {
  dummyHash ??= hashPassword("dummy-password-for-timing", cost);
  return dummyHash;
}

function limit(ctx: Ctx, key: string, max: number, windowMs: number) {
  if (!ctx.services.limiter.hit(key, max, windowMs)) throw new HttpError(429, "RATE_LIMITED");
}

function requestLanguage(ctx: Ctx, explicit: unknown): Language {
  if (isLanguage(explicit)) return explicit;
  const header = String(ctx.req.headers["accept-language"] ?? "");
  return negotiateLanguage(header.split(",").map((p) => p.split(";")[0]));
}

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  role: "user" | "admin";
  status: string;
  mfa_enabled: unknown;
  mfa_secret_enc: string | null;
  mfa_last_step: number | null;
}

/** Verifica um código TOTP ou de recuperação e consome o que for usado (anti-reutilização). */
export async function consumeSecondFactor(db: Db, ctx: Ctx, user: UserRow, code: string): Promise<boolean> {
  const clean = code.trim().toLowerCase();
  const { config, now } = ctx.services;
  if (/^\d{6}$/.test(clean) && user.mfa_secret_enc) {
    const secret = decrypt(user.mfa_secret_enc, config.encryptionKey);
    const step = verifyTotp(secret, clean, now().getTime(), user.mfa_last_step === null ? null : Number(user.mfa_last_step));
    if (step === null) return false;
    const r = await db.run("UPDATE users SET mfa_last_step = ? WHERE id = ? AND (mfa_last_step IS NULL OR mfa_last_step < ?)", [step, user.id, step]);
    return r.changes === 1;
  }
  if (/^[a-z0-9]{5}-[a-z0-9]{5}$/.test(clean)) {
    const r = await db.run("UPDATE mfa_recovery_codes SET used_at = ? WHERE user_id = ? AND code_hash = ? AND used_at IS NULL", [
      now().toISOString(),
      user.id,
      sha256(clean),
    ]);
    if (r.changes === 1) {
      await audit(db, { actorUserId: user.id, actorRole: user.role, action: "auth.mfa.recovery_code_used", targetType: "user", targetId: user.id, ip: ctx.ip }, now());
      return true;
    }
  }
  return false;
}

async function maybeNotifyNewDevice(db: Db, ctx: Ctx, userId: string, label: string, currentSessionId: string) {
  const known = await db.get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND device_label = ? AND id <> ?",
    [userId, label, currentSessionId],
  );
  if (Number(known?.n ?? 0) === 0) {
    await notify(db, userId, { category: "security", priority: "high", titleKey: "notif.newLogin.title", bodyKey: "notif.newLogin.body", params: { device: label }, link: "/profile/security" }, ctx.services.now());
  }
}

async function completeLogin(ctx: Ctx, user: UserRow, mfaVerified: boolean) {
  const { db, now, config } = ctx.services;
  const session = await createSession(db, ctx, user.id, { mfaVerified });
  await db.run("UPDATE users SET last_login_at = ? WHERE id = ?", [now().toISOString(), user.id]);
  await audit(db, { actorUserId: user.id, actorRole: user.role, action: "auth.login", targetType: "user", targetId: user.id, metadata: { mfa: mfaVerified }, ip: ctx.ip }, now());
  await maybeNotifyNewDevice(db, ctx, user.id, session.deviceLabel, session.id);
  return buildMe(ctx.services, {
    userId: user.id,
    sessionId: session.id,
    role: user.role,
    mfaEnabled: toBool(user.mfa_enabled),
    mfaVerified,
    previewPlan: null,
    email: user.email,
  }).then((me) => ({ me, adminMfaRequired: config.adminRequireMfa }));
}

export const authRoutes: Route[] = [
  {
    method: "GET",
    path: "/api/auth/providers",
    access: "public",
    async handler(ctx) {
      return { email: true, ...ctx.services.config.integrations };
    },
  },
  {
    // Verificação de sessão sem erro 401 (usada na abertura do app).
    method: "GET",
    path: "/api/auth/session",
    access: "public",
    async handler(ctx) {
      const m = await getMaintenance(ctx.services.db);
      return { me: ctx.auth ? await buildMe(ctx.services, ctx.auth) : null, notice: m.enabled ? { maintenance: m.message } : null };
    },
  },
  {
    method: "POST",
    path: "/api/auth/register",
    access: "public",
    async handler(ctx) {
      limit(ctx, `register:ip:${ctx.ip}`, 10, 60 * MIN);
      const b = obj(ctx.body);
      const email = str(b, "email", { max: 254 })!;
      const password = str(b, "password", { max: PASSWORD_MAX })!;
      if (!isEmail(email)) throw badRequest({ email: "invalid" });
      if (b.acceptTerms !== true) throw new HttpError(400, "TERMS_REQUIRED", "Terms must be accepted", { acceptTerms: "required" });
      const issues = passwordIssues(password, email);
      if (issues.length) throw new HttpError(400, "WEAK_PASSWORD", "Weak password", { password: issues.join(",") });
      const normalized = normalizeEmail(email);
      const { db, config, now } = ctx.services;
      const language = requestLanguage(ctx, b.language);
      const timezone = isTimeZone(b.timezone) ? (b.timezone as string) : "UTC";
      const passwordHash = await hashPassword(password, config.passwordHashCost);
      let userId: string;
      try {
        userId = await db.transaction((tx) =>
          createUserRecords(tx, { email: normalized, passwordHash, language, timezone, ip: ctx.ip }, now()),
        );
      } catch (err) {
        if (/UNIQUE|unique|duplicate/.test(String((err as Error).message))) throw new HttpError(409, "EMAIL_TAKEN", "Email already registered", { email: "taken" });
        throw err;
      }
      await audit(db, { actorUserId: userId, actorRole: "user", action: "auth.register", targetType: "user", targetId: userId, ip: ctx.ip }, now());
      await notify(db, userId, { category: "system", titleKey: "notif.welcome.title", bodyKey: "notif.welcome.body", link: "/profile", dedupeKey: "welcome" }, now());
      const session = await createSession(db, ctx, userId, { mfaVerified: false });
      await db.run("UPDATE users SET last_login_at = ? WHERE id = ?", [now().toISOString(), userId]);
      ctx.res.statusCode = 201;
      return { me: await buildMe(ctx.services, { userId, sessionId: session.id, role: "user", mfaEnabled: false, mfaVerified: false, previewPlan: null, email: normalized }) };
    },
  },
  {
    method: "POST",
    path: "/api/auth/login",
    access: "public",
    async handler(ctx) {
      const b = obj(ctx.body);
      const email = normalizeEmail(str(b, "email", { max: 254 })!);
      const password = str(b, "password", { max: PASSWORD_MAX })!;
      limit(ctx, `login:ip:${ctx.ip}`, 30, 15 * MIN);
      limit(ctx, `login:email:${email}`, 8, 15 * MIN);
      const { db, config, now } = ctx.services;
      const user = await db.get<UserRow>("SELECT * FROM users WHERE email = ?", [email]);
      const ok = await verifyPassword(password, user?.password_hash ?? (await getDummyHash(config.passwordHashCost)));
      if (!user || !ok) {
        if (user) await audit(db, { actorUserId: null, actorRole: null, action: "auth.login_failed", targetType: "user", targetId: user.id, ip: ctx.ip }, now());
        throw new HttpError(401, "INVALID_CREDENTIALS");
      }
      if (user.status !== "active") throw new HttpError(403, "ACCOUNT_SUSPENDED");
      ctx.services.limiter.reset(`login:email:${email}`);
      if (passwordNeedsRehash(user.password_hash, config.passwordHashCost)) {
        await db.run("UPDATE users SET password_hash = ? WHERE id = ?", [await hashPassword(password, config.passwordHashCost), user.id]);
      }
      if (toBool(user.mfa_enabled)) {
        const token = randomToken(32);
        await db.run(
          "INSERT INTO auth_tokens (id, user_id, purpose, token_hash, ip, created_at, expires_at) VALUES (?, ?, 'mfa_login', ?, ?, ?, ?)",
          [newId(), user.id, sha256(token), ctx.ip, now().toISOString(), new Date(now().getTime() + MFA_CHALLENGE_TTL_MS).toISOString()],
        );
        return { mfaRequired: true, mfaToken: token };
      }
      const { me } = await completeLogin(ctx, user, false);
      return { me };
    },
  },
  {
    method: "POST",
    path: "/api/auth/mfa/verify",
    access: "public",
    async handler(ctx) {
      const b = obj(ctx.body);
      const token = str(b, "mfaToken", { max: 100 })!;
      const code = str(b, "code", { max: 20 })!;
      limit(ctx, `mfa:ip:${ctx.ip}`, 20, 15 * MIN);
      const { db, now } = ctx.services;
      const row = await db.get<{ id: string; user_id: string; attempts: number; expires_at: string; used_at: string | null }>(
        "SELECT id, user_id, attempts, expires_at, used_at FROM auth_tokens WHERE token_hash = ? AND purpose = 'mfa_login'",
        [sha256(token)],
      );
      if (!row || row.used_at || new Date(row.expires_at) <= now() || Number(row.attempts) >= MFA_MAX_ATTEMPTS) {
        throw new HttpError(401, "TOKEN_INVALID");
      }
      await db.run("UPDATE auth_tokens SET attempts = attempts + 1 WHERE id = ?", [row.id]);
      const user = await db.get<UserRow>("SELECT * FROM users WHERE id = ?", [row.user_id]);
      if (!user || user.status !== "active") throw new HttpError(403, "ACCOUNT_SUSPENDED");
      if (!(await consumeSecondFactor(db, ctx, user, code))) {
        await audit(db, { actorUserId: null, actorRole: null, action: "auth.mfa_failed", targetType: "user", targetId: user.id, ip: ctx.ip }, now());
        throw new HttpError(401, "MFA_INVALID");
      }
      const used = await db.run("UPDATE auth_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL", [now().toISOString(), row.id]);
      if (used.changes !== 1) throw new HttpError(401, "TOKEN_INVALID");
      const { me } = await completeLogin(ctx, user, true);
      return { me };
    },
  },
  {
    method: "POST",
    path: "/api/auth/logout",
    access: "public",
    async handler(ctx) {
      if (ctx.auth) {
        const { db, now } = ctx.services;
        await db.run("UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ?", [now().toISOString(), ctx.auth.sessionId, ctx.auth.userId]);
      }
      clearSessionCookie(ctx);
      return { ok: true };
    },
  },
  {
    method: "POST",
    path: "/api/auth/password/forgot",
    access: "public",
    async handler(ctx) {
      const b = obj(ctx.body);
      const emailRaw = str(b, "email", { max: 254 })!;
      if (!isEmail(emailRaw)) throw badRequest({ email: "invalid" });
      const email = normalizeEmail(emailRaw);
      limit(ctx, `forgot:ip:${ctx.ip}`, 10, 60 * MIN);
      const { db, now, config, mailer } = ctx.services;
      // Resposta idêntica exista ou não a conta (evita enumeração de e-mails).
      const allowedForEmail = ctx.services.limiter.hit(`forgot:email:${email}`, 3, 60 * MIN);
      const user = await db.get<{ id: string; status: string }>("SELECT id, status FROM users WHERE email = ?", [email]);
      if (user && user.status === "active" && allowedForEmail) {
        const token = randomToken(32);
        // Invalida tokens anteriores ainda não usados.
        await db.run("UPDATE auth_tokens SET used_at = ? WHERE user_id = ? AND purpose = 'password_reset' AND used_at IS NULL", [now().toISOString(), user.id]);
        await db.run(
          "INSERT INTO auth_tokens (id, user_id, purpose, token_hash, ip, created_at, expires_at) VALUES (?, ?, 'password_reset', ?, ?, ?, ?)",
          [newId(), user.id, sha256(token), ctx.ip, now().toISOString(), new Date(now().getTime() + RESET_TTL_MS).toISOString()],
        );
        const pref = await db.get<{ language: Language }>("SELECT language FROM user_preferences WHERE user_id = ?", [user.id]);
        const lang = pref?.language ?? "en-US";
        const link = `${config.appOrigin}/reset-password?token=${encodeURIComponent(token)}`;
        await mailer.send({ to: email, template: "password_reset", subject: translate(lang, "email.reset.subject"), body: translate(lang, "email.reset.body", { link }) });
        await audit(db, { actorUserId: null, actorRole: null, action: "auth.password_reset_requested", targetType: "user", targetId: user.id, ip: ctx.ip }, now());
      }
      return { ok: true };
    },
  },
  {
    method: "POST",
    path: "/api/auth/password/reset",
    access: "public",
    async handler(ctx) {
      const b = obj(ctx.body);
      const token = str(b, "token", { max: 100 })!;
      const password = str(b, "password", { max: PASSWORD_MAX })!;
      limit(ctx, `reset:ip:${ctx.ip}`, 20, 60 * MIN);
      const { db, now, config } = ctx.services;
      const row = await db.get<{ id: string; user_id: string; expires_at: string; used_at: string | null; email: string; role: string }>(
        `SELECT t.id, t.user_id, t.expires_at, t.used_at, u.email, u.role FROM auth_tokens t JOIN users u ON u.id = t.user_id
          WHERE t.token_hash = ? AND t.purpose = 'password_reset'`,
        [sha256(token)],
      );
      if (!row || row.used_at || new Date(row.expires_at) <= now()) throw new HttpError(400, "TOKEN_INVALID");
      const issues = passwordIssues(password, row.email);
      if (issues.length) throw new HttpError(400, "WEAK_PASSWORD", "Weak password", { password: issues.join(",") });
      const hash = await hashPassword(password, config.passwordHashCost);
      await db.transaction(async (tx) => {
        const used = await tx.run("UPDATE auth_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL", [now().toISOString(), row.id]);
        if (used.changes !== 1) throw new HttpError(400, "TOKEN_INVALID");
        await tx.run("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?", [hash, now().toISOString(), row.user_id]);
        await revokeAllSessions(tx, row.user_id, now());
        await audit(tx, { actorUserId: row.user_id, actorRole: row.role, action: "auth.password_reset", targetType: "user", targetId: row.user_id, ip: ctx.ip }, now());
        await notify(tx, row.user_id, { category: "security", priority: "high", titleKey: "notif.passwordChanged.title", bodyKey: "notif.passwordChanged.body" }, now());
      });
      clearSessionCookie(ctx);
      return { ok: true };
    },
  },
];

