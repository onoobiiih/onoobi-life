import type { Ctx, AuthState, Services } from "../http/core.ts";
import type { Db } from "../db/types.ts";
import { toBool } from "../db/types.ts";
import { newId, randomToken, sha256 } from "../lib/crypto.ts";
import { deviceLabel } from "../lib/device.ts";

export const SESSION_COOKIE = "onoobi_session";
const DAY = 86_400_000;
const TOUCH_INTERVAL_MS = 5 * 60_000;

export function cookieHeader(services: Services, name: string, value: string, maxAgeSec: number): string {
  const secure = services.config.appOrigin.startsWith("https://");
  // __Host- exige Secure; mantemos o nome simples e reforçamos com HttpOnly + SameSite=Lax + Path=/
  return [
    `${name}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSec}`,
    secure ? "Secure" : "",
  ]
    .filter(Boolean)
    .join("; ");
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i === -1) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k && !(k in out)) out[k] = v;
  }
  return out;
}

export async function createSession(
  db: Db,
  ctx: Ctx,
  userId: string,
  opts: { mfaVerified: boolean },
): Promise<{ id: string; token: string; deviceLabel: string }> {
  const { config, now } = ctx.services;
  const token = randomToken(32);
  const id = newId();
  const t = now();
  const label = deviceLabel(ctx.userAgent);
  await db.run(
    `INSERT INTO sessions (id, user_id, token_hash, mfa_verified, ip, user_agent, device_label, created_at, last_seen_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, userId, sha256(token), opts.mfaVerified, ctx.ip, ctx.userAgent.slice(0, 400), label, t.toISOString(), t.toISOString(), new Date(t.getTime() + config.sessionTtlDays * DAY).toISOString()],
  );
  ctx.setCookies.push(cookieHeader(ctx.services, SESSION_COOKIE, token, config.sessionTtlDays * 86_400));
  return { id, token, deviceLabel: label };
}

export function clearSessionCookie(ctx: Ctx) {
  ctx.setCookies.push(cookieHeader(ctx.services, SESSION_COOKIE, "", 0));
}

interface SessionRow {
  id: string;
  user_id: string;
  mfa_verified: unknown;
  preview_plan: string | null;
  last_seen_at: string;
  expires_at: string;
  revoked_at: string | null;
  role: "user" | "admin";
  status: string;
  mfa_enabled: unknown;
  email: string;
}

/** Resolve a sessão a partir do cookie. Sessões expiradas, revogadas, ociosas ou de contas não ativas são rejeitadas. */
export async function resolveSession(ctx: Ctx): Promise<AuthState | null> {
  const token = ctx.cookies[SESSION_COOKIE];
  if (!token || token.length > 100) return null;
  const { db, config, now } = ctx.services;
  const row = await db.get<SessionRow>(
    `SELECT s.id, s.user_id, s.mfa_verified, s.preview_plan, s.last_seen_at, s.expires_at, s.revoked_at,
            u.role, u.status, u.mfa_enabled, u.email
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?`,
    [sha256(token)],
  );
  if (!row || row.revoked_at || row.status !== "active") return null;
  const t = now();
  if (new Date(row.expires_at).getTime() <= t.getTime()) return null;
  if (t.getTime() - new Date(row.last_seen_at).getTime() > config.sessionIdleDays * DAY) return null;
  if (t.getTime() - new Date(row.last_seen_at).getTime() > TOUCH_INTERVAL_MS) {
    await db.run("UPDATE sessions SET last_seen_at = ?, ip = ? WHERE id = ?", [t.toISOString(), ctx.ip, row.id]);
  }
  return {
    userId: row.user_id,
    sessionId: row.id,
    role: row.role,
    mfaEnabled: toBool(row.mfa_enabled),
    mfaVerified: toBool(row.mfa_verified),
    previewPlan: row.role === "admin" ? row.preview_plan : null,
    email: row.email,
  };
}

export async function revokeAllSessions(db: Db, userId: string, at: Date, exceptSessionId?: string): Promise<number> {
  const r = exceptSessionId
    ? await db.run("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND id <> ?", [at.toISOString(), userId, exceptSessionId])
    : await db.run("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", [at.toISOString(), userId]);
  return r.changes;
}
