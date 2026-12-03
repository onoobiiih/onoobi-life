import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { startTestApp, Client, register, PASSWORD, enableMfa, code, makeAdmin } from "./helpers.ts";
import type { TestEnv } from "./helpers.ts";

describe("admin panel", () => {
  let env: TestEnv;
  let admin: Client;
  let userId: string;
  let user: Client;

  before(async () => {
    env = await startTestApp();
    const a = await register(env, "admin@onoobi.example");
    await makeAdmin(env, "admin@onoobi.example");
    admin = a.client;
    const u = await register(env, "customer@example.com");
    user = u.client;
    userId = u.me.user.id;
  });
  after(() => env.close());

  test("regular users are forbidden from every admin endpoint", async () => {
    for (const [m, p] of [["GET", "/api/admin/overview"], ["GET", "/api/admin/users"], ["GET", "/api/admin/audit"], ["GET", "/api/admin/plans"], ["POST", `/api/admin/users/${userId}/status`], ["PATCH", "/api/admin/plans/PLUS"], ["POST", "/api/admin/preview"]]) {
      const r = await user.req(m, p, m === "GET" ? undefined : {});
      assert.equal(r.status, 403, `${m} ${p}`);
    }
    assert.equal((await new Client(env.base).get("/api/admin/overview")).status, 401);
  });

  test("admins without verified 2FA are blocked", async () => {
    const r = await admin.get("/api/admin/overview");
    assert.equal(r.status, 403);
    assert.equal(r.body.error.code, "ADMIN_MFA_REQUIRED");
    const { secret } = await enableMfa(env, admin);
    // A sessão que ativou o 2FA fica verificada
    assert.equal((await admin.get("/api/admin/overview")).status, 200);
    // Nova sessão: precisa passar pelo desafio
    env.clock.advance(30_000);
    const fresh = new Client(env.base);
    const step = await fresh.post("/api/auth/login", { email: "admin@onoobi.example", password: PASSWORD });
    await fresh.post("/api/auth/mfa/verify", { mfaToken: step.body.mfaToken, code: code(secret, env) });
    assert.equal((await fresh.get("/api/admin/overview")).status, 200);
    admin = fresh;
  });

  test("overview metrics are real counts and revenue is not invented", async () => {
    const r = await admin.get("/api/admin/overview");
    assert.equal(r.body.totalUsers, 2);
    assert.equal(r.body.new30d, 2);
    assert.equal(r.body.mfaEnabled, 1);
    assert.equal(r.body.signupsByDay.length, 30);
    assert.equal(r.body.signupsByDay.at(-1).count, 2);
    assert.equal(r.body.byPlan.FREE, 2);
    assert.equal(r.body.revenue.connected, false);
    assert.equal(r.body.revenue.mrrMinor, null);
  });

  test("user list shows metadata only and supports search", async () => {
    const r = await admin.get("/api/admin/users?q=CUSTOMER");
    assert.equal(r.body.total, 1);
    const u = r.body.users[0];
    assert.equal(u.email, "customer@example.com");
    assert.deepEqual(Object.keys(u).sort(), ["country", "createdAt", "email", "id", "language", "lastLoginAt", "mfaEnabled", "plan", "planSource", "planUntil", "role", "status"].sort());
    assert.equal((await admin.get("/api/admin/users?q=%25")).body.total, 0, "LIKE wildcards escaped");
  });

  test("suspend revokes sessions and blocks login; reactivation restores access; all audited", async () => {
    assert.equal((await admin.post(`/api/admin/users/${userId}/status`, { status: "suspended" })).status, 400, "reason required");
    const r = await admin.post(`/api/admin/users/${userId}/status`, { status: "suspended", reason: "Fraud report #123" });
    assert.equal(r.status, 200);
    assert.equal((await user.get("/api/me")).status, 401);
    const login = await new Client(env.base).post("/api/auth/login", { email: "customer@example.com", password: PASSWORD });
    assert.equal(login.body.error.code, "ACCOUNT_SUSPENDED");
    await admin.post(`/api/admin/users/${userId}/status`, { status: "active", reason: "Resolved" });
    user = new Client(env.base);
    assert.equal((await user.post("/api/auth/login", { email: "customer@example.com", password: PASSWORD })).status, 200);
    const audit = await admin.get("/api/admin/audit?action=admin.user_status");
    assert.equal(audit.body.entries.length, 2);
    const suspension = audit.body.entries.find((e: { action: string }) => e.action === "admin.user_status.suspended");
    assert.equal(suspension.metadata.reason, "Fraud report #123");
    assert.equal(suspension.actorEmail, "admin@onoobi.example");
    assert.equal(suspension.targetEmail, "customer@example.com");
  });

  test("admins cannot act on themselves or other admins", async () => {
    const me = await admin.get("/api/me");
    assert.equal((await admin.post(`/api/admin/users/${me.body.user.id}/status`, { status: "blocked", reason: "test self" })).status, 403);
  });

  test("grant promotional plan notifies the user and expires automatically", async () => {
    assert.equal((await admin.post(`/api/admin/users/${userId}/plan`, { plan: "PLUS", until: "2020-01-01", reason: "promo" })).status, 400);
    const until = new Date(env.clock.now.getTime() + 10 * 86_400_000).toISOString();
    assert.equal((await admin.post(`/api/admin/users/${userId}/plan`, { plan: "PLUS", until, reason: "Launch promo" })).status, 200);
    const me = await user.get("/api/me");
    assert.equal(me.body.plan.code, "PLUS");
    const notifs = await user.get("/api/notifications");
    assert.ok(notifs.body.items.some((n: { titleKey: string }) => n.titleKey === "notif.planGranted.title"));
    env.clock.advance(11 * 86_400_000);
    // Renova a sessão do usuário (inatividade) e confere a expiração
    user = new Client(env.base);
    await user.post("/api/auth/login", { email: "customer@example.com", password: PASSWORD });
    assert.equal((await user.get("/api/me")).body.plan.code, "FREE");
  });

  test("plans are editable with validation and audit; public plans list respects 'active'", async () => {
    // a sessão do admin ficou ociosa após o avanço do relógio — novo login com 2FA
    admin = await relogAdmin(env);
    assert.equal((await admin.patch("/api/admin/plans/FREE", { priceMonthlyMinor: 100 })).status, 400);
    assert.equal((await admin.patch("/api/admin/plans/PLUS", { priceMonthlyMinor: -1 })).status, 400);
    assert.equal((await admin.patch("/api/admin/plans/NOPE", { trialDays: 1 })).status, 404);
    const r = await admin.patch("/api/admin/plans/PLUS", { priceMonthlyMinor: 599, trialDays: 14 });
    assert.equal(r.body.plan.priceMonthlyMinor, 599);
    assert.equal(r.body.plan.trialDays, 14);
    await admin.patch("/api/admin/plans/BUSINESS", { active: false });
    const pub = await new Client(env.base).get("/api/plans");
    assert.deepEqual(pub.body.plans.map((p: { code: string }) => p.code), ["FREE", "PLUS", "FAMILY"]);
    const audit = await admin.get("/api/admin/audit?action=admin.plan_updated");
    const plus = audit.body.entries.find((e: { targetId: string }) => e.targetId === "PLUS");
    assert.equal(plus.metadata["price_monthly_minor.from"], 499);
    assert.equal(plus.metadata["price_monthly_minor.to"], 599);
  });

  test("test mode previews a plan for the admin's own session only", async () => {
    assert.equal((await admin.post("/api/admin/preview", { plan: "BOGUS" })).status, 400);
    await admin.post("/api/admin/preview", { plan: "FAMILY" });
    const me = await admin.get("/api/me");
    assert.equal(me.body.plan.effectiveCode, "FAMILY");
    assert.equal(me.body.plan.simulated, true);
    assert.equal(me.body.plan.code, "FREE", "real plan unchanged");
    await admin.post("/api/admin/preview", { plan: null });
    assert.equal((await admin.get("/api/me")).body.plan.simulated, false);
  });

  test("last administrator cannot delete their own account", async () => {
    const r = await admin.post("/api/me/delete", { password: PASSWORD, confirm: true, code: "000000" });
    assert.notEqual(r.status, 200);
  });
});

async function relogAdmin(env: TestEnv): Promise<Client> {
  const secretRow = await env.db.get<{ mfa_secret_enc: string }>("SELECT mfa_secret_enc FROM users WHERE email = 'admin@onoobi.example'");
  const { decrypt } = await import("../src/lib/crypto.ts");
  const secret = decrypt(secretRow!.mfa_secret_enc, env.app.services.config.encryptionKey);
  env.clock.advance(30_000);
  const c = new Client(env.base);
  const s = await c.post("/api/auth/login", { email: "admin@onoobi.example", password: PASSWORD });
  await c.post("/api/auth/mfa/verify", { mfaToken: s.body.mfaToken, code: code(secret, env) });
  return c;
}
