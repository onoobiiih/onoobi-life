import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { startTestApp, Client, register, PASSWORD, enableMfa, code } from "./helpers.ts";
import type { TestEnv } from "./helpers.ts";

describe("authentication", () => {
  let env: TestEnv;
  before(async () => {
    env = await startTestApp();
  });
  after(() => env.close());

  test("register creates account with defaults, consents, FREE plan and welcome notification", async () => {
    const { client, me } = await register(env, "Ana@Example.com");
    assert.equal(me.user.email, "ana@example.com", "email normalized");
    assert.equal(me.user.role, "user");
    assert.equal(me.plan.code, "FREE");
    assert.equal(me.preferences.timezone, "America/New_York");
    assert.equal(me.profile.onboardingCompletedAt, null);
    assert.equal(me.unreadNotifications, 1);
    assert.deepEqual(me.integrations, { google: false, apple: false, phone: false });
    const consents = await env.db.all<{ kind: string }>("SELECT kind FROM consents WHERE user_id = ?", [me.user.id]);
    assert.deepEqual(consents.map((c) => c.kind).sort(), ["privacy", "terms"]);
    const row = await env.db.get<{ password_hash: string }>("SELECT password_hash FROM users WHERE id = ?", [me.user.id]);
    assert.ok(row!.password_hash.startsWith("scrypt$"), "password stored only as scrypt hash");
    assert.ok(!row!.password_hash.includes(PASSWORD));
    const meAgain = await client.get("/api/me");
    assert.equal(meAgain.status, 200);
    const cookie = [...client.cookies.values()][0];
    const sess = await env.db.get<{ token_hash: string }>("SELECT token_hash FROM sessions WHERE user_id = ?", [me.user.id]);
    assert.notEqual(sess!.token_hash, cookie, "session token stored hashed");
  });

  test("register validation: duplicate email, weak password, terms, invalid email", async () => {
    const c = new Client(env.base);
    assert.equal((await c.post("/api/auth/register", { email: "ana@example.com", password: PASSWORD, acceptTerms: true })).body.error.code, "EMAIL_TAKEN");
    assert.equal((await c.post("/api/auth/register", { email: "b@example.com", password: "short", acceptTerms: true })).body.error.code, "WEAK_PASSWORD");
    assert.equal((await c.post("/api/auth/register", { email: "b@example.com", password: PASSWORD })).body.error.code, "TERMS_REQUIRED");
    assert.equal((await c.post("/api/auth/register", { email: "not-an-email", password: PASSWORD, acceptTerms: true })).status, 400);
  });

  test("session cookie is HttpOnly and SameSite", async () => {
    const r = await new Client(env.base).post("/api/auth/register", { email: "cookie@example.com", password: PASSWORD, acceptTerms: true });
    const sc = r.headers.getSetCookie()[0];
    assert.match(sc, /HttpOnly/);
    assert.match(sc, /SameSite=Lax/);
    assert.match(sc, /Path=\//);
  });

  test("login, logout and generic error for wrong credentials", async () => {
    const c = new Client(env.base);
    const bad = await c.post("/api/auth/login", { email: "ana@example.com", password: "Wrong-Pass-123" });
    assert.equal(bad.status, 401);
    assert.equal(bad.body.error.code, "INVALID_CREDENTIALS");
    const unknown = await c.post("/api/auth/login", { email: "nobody@example.com", password: "Wrong-Pass-123" });
    assert.equal(unknown.body.error.code, "INVALID_CREDENTIALS", "no account enumeration");
    const ok = await c.post("/api/auth/login", { email: "ANA@example.com", password: PASSWORD });
    assert.equal(ok.status, 200);
    assert.equal((await c.get("/api/me")).status, 200);
    await c.post("/api/auth/logout");
    assert.equal((await c.get("/api/me")).status, 401);
  });

  test("new device sign-in creates a security notification only once per device", async () => {
    const { me } = await register(env, "devices@example.com");
    const android = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36";
    await new Client(env.base, android).post("/api/auth/login", { email: "devices@example.com", password: PASSWORD });
    await new Client(env.base, android).post("/api/auth/login", { email: "devices@example.com", password: PASSWORD });
    const rows = await env.db.all("SELECT * FROM notifications WHERE user_id = ? AND title_key = 'notif.newLogin.title'", [me.user.id]);
    assert.equal(rows.length, 1);
  });

  test("login is rate limited per email", async () => {
    await register(env, "ratelimit@example.com");
    const c = new Client(env.base);
    let last = 0;
    for (let i = 0; i < 9; i++) last = (await c.post("/api/auth/login", { email: "ratelimit@example.com", password: "Wrong-Pass-123" })).status;
    assert.equal(last, 429);
    env.clock.advance(16 * 60_000);
    assert.equal((await c.post("/api/auth/login", { email: "ratelimit@example.com", password: PASSWORD })).status, 200);
  });

  test("password reset: generic response, single-use token, expiry, revokes sessions", async () => {
    const { client } = await register(env, "reset@example.com");
    const anon = new Client(env.base);
    assert.equal((await anon.post("/api/auth/password/forgot", { email: "ghost@example.com" })).status, 200);
    assert.equal((await anon.post("/api/auth/password/forgot", { email: "reset@example.com" })).status, 200);
    const mail = await env.db.get<{ body: string; subject: string }>("SELECT body, subject FROM email_outbox WHERE to_email = 'reset@example.com' ORDER BY created_at DESC");
    assert.ok(mail, "reset email sent");
    const ghost = await env.db.get("SELECT 1 FROM email_outbox WHERE to_email = 'ghost@example.com'");
    assert.equal(ghost, undefined);
    const token = /token=([\w-]+)/.exec(mail!.body)![1];
    const weak = await anon.post("/api/auth/password/reset", { token, password: "weak" });
    assert.equal(weak.body.error.code, "WEAK_PASSWORD");
    const ok = await anon.post("/api/auth/password/reset", { token, password: "N3w-Password!!" });
    assert.equal(ok.status, 200);
    assert.equal((await client.get("/api/me")).status, 401, "old sessions revoked");
    assert.equal((await anon.post("/api/auth/password/reset", { token, password: "An0ther-Pass!!" })).body.error.code, "TOKEN_INVALID", "single use");
    assert.equal((await anon.post("/api/auth/login", { email: "reset@example.com", password: "N3w-Password!!" })).status, 200);
    // Expiração
    await anon.post("/api/auth/password/forgot", { email: "reset@example.com" });
    const mail2 = await env.db.get<{ body: string }>("SELECT body FROM email_outbox WHERE to_email = 'reset@example.com' ORDER BY created_at DESC, rowid DESC");
    const token2 = /token=([\w-]+)/.exec(mail2!.body)![1];
    env.clock.advance(31 * 60_000);
    assert.equal((await anon.post("/api/auth/password/reset", { token: token2, password: "An0ther-Pass!!" })).body.error.code, "TOKEN_INVALID");
  });

  test("reset email is written in the user's language", async () => {
    const c = new Client(env.base);
    await c.post("/api/auth/register", { email: "pt@example.com", password: PASSWORD, acceptTerms: true, language: "pt-BR" });
    await new Client(env.base).post("/api/auth/password/forgot", { email: "pt@example.com" });
    const mail = await env.db.get<{ subject: string }>("SELECT subject FROM email_outbox WHERE to_email = 'pt@example.com'");
    assert.equal(mail!.subject, "Redefina sua senha do ONOOBI LIFE");
  });

  test("2FA: setup, enable, login challenge, replay protection, recovery codes", async () => {
    const { client, me } = await register(env, "mfa@example.com");
    const { secret, recoveryCodes } = await enableMfa(env, client);
    assert.equal(recoveryCodes.length, 10);
    const stored = await env.db.get<{ mfa_secret_enc: string }>("SELECT mfa_secret_enc FROM users WHERE id = ?", [me.user.id]);
    assert.ok(stored!.mfa_secret_enc.startsWith("v1."), "secret encrypted at rest");
    assert.ok(!stored!.mfa_secret_enc.includes(secret));

    const c = new Client(env.base);
    const step1 = await c.post("/api/auth/login", { email: "mfa@example.com", password: PASSWORD });
    assert.equal(step1.body.mfaRequired, true);
    assert.equal(c.cookies.size, 0, "no session before second factor");
    // Mesmo código usado na ativação: rejeitado (anti-replay)
    assert.equal((await c.post("/api/auth/mfa/verify", { mfaToken: step1.body.mfaToken, code: code(secret, env) })).body.error.code, "MFA_INVALID");
    env.clock.advance(30_000);
    const ok = await c.post("/api/auth/mfa/verify", { mfaToken: step1.body.mfaToken, code: code(secret, env) });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.me.session.mfaVerified, true);
    // Token de desafio é de uso único
    env.clock.advance(30_000);
    assert.equal((await new Client(env.base).post("/api/auth/mfa/verify", { mfaToken: step1.body.mfaToken, code: code(secret, env) })).body.error.code, "TOKEN_INVALID");

    // Código de recuperação funciona uma única vez
    const c2 = new Client(env.base);
    const s2 = await c2.post("/api/auth/login", { email: "mfa@example.com", password: PASSWORD });
    assert.equal((await c2.post("/api/auth/mfa/verify", { mfaToken: s2.body.mfaToken, code: recoveryCodes[0] })).status, 200);
    const c3 = new Client(env.base);
    const s3 = await c3.post("/api/auth/login", { email: "mfa@example.com", password: PASSWORD });
    assert.equal((await c3.post("/api/auth/mfa/verify", { mfaToken: s3.body.mfaToken, code: recoveryCodes[0] })).body.error.code, "MFA_INVALID");
  });

  test("2FA challenge locks after 5 wrong attempts", async () => {
    const { client } = await register(env, "mfalock@example.com");
    await enableMfa(env, client);
    const c = new Client(env.base);
    const s = await c.post("/api/auth/login", { email: "mfalock@example.com", password: PASSWORD });
    for (let i = 0; i < 5; i++) await c.post("/api/auth/mfa/verify", { mfaToken: s.body.mfaToken, code: "000000" });
    assert.equal((await c.post("/api/auth/mfa/verify", { mfaToken: s.body.mfaToken, code: "000000" })).body.error.code, "TOKEN_INVALID");
  });

  test("session probe returns null for anonymous visitors without a 401", async () => {
    const anon = await new Client(env.base).get("/api/auth/session");
    assert.equal(anon.status, 200);
    assert.equal(anon.body.me, null);
    const { client } = await register(env, "probe@example.com");
    assert.equal((await client.get("/api/auth/session")).body.me.user.email, "probe@example.com");
  });

  test("providers endpoint never advertises unconfigured social login", async () => {
    const r = await new Client(env.base).get("/api/auth/providers");
    assert.deepEqual(r.body, { email: true, google: false, apple: false, phone: false });
  });
});
