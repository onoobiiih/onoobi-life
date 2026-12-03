import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { startTestApp, Client, register, PASSWORD } from "./helpers.ts";
import type { TestEnv } from "./helpers.ts";

describe("HTTP security", () => {
  let env: TestEnv;
  before(async () => {
    env = await startTestApp();
  });
  after(() => env.close());

  test("security headers on every response", async () => {
    const r = await new Client(env.base).get("/api/health");
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-security-policy")!, /default-src 'self'/);
    assert.match(r.headers.get("content-security-policy")!, /frame-ancestors 'none'/);
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.equal(r.headers.get("x-frame-options"), "DENY");
    assert.equal(r.headers.get("cache-control"), "no-store");
  });

  test("cross-origin mutations are rejected (CSRF)", async () => {
    const evil = new Client(env.base, undefined, "https://evil.example");
    const r = await evil.post("/api/auth/register", { email: "csrf@example.com", password: PASSWORD, acceptTerms: true });
    assert.equal(r.status, 403);
    assert.equal(r.body.error.code, "BAD_ORIGIN");
    const site = await new Client(env.base).req("POST", "/api/auth/logout", {}, { "sec-fetch-site": "cross-site" });
    assert.equal(site.status, 403);
  });

  test("mutations require JSON content type", async () => {
    const r = await new Client(env.base).req("POST", "/api/auth/login", "email=a&password=b", { "content-type": "application/x-www-form-urlencoded" });
    assert.equal(r.status, 415);
  });

  test("malformed JSON and oversized bodies", async () => {
    const c = new Client(env.base);
    assert.equal((await c.req("POST", "/api/auth/login", "{nope")).status, 400);
    const big = JSON.stringify({ email: "a@b.co", password: "x".repeat(600 * 1024) });
    assert.equal((await c.req("POST", "/api/auth/login", big)).status, 413);
  });

  test("unknown routes and wrong methods", async () => {
    const c = new Client(env.base);
    assert.equal((await c.get("/api/does-not-exist")).status, 404);
    assert.equal((await c.req("DELETE", "/api/health")).status, 405);
  });

  test("forged or tampered session cookies are rejected", async () => {
    const { client } = await register(env, "cookie-forge@example.com");
    const [name, value] = [...client.cookies][0];
    const forged = new Client(env.base);
    forged.cookies.set(name, value.slice(0, -2) + "xx");
    assert.equal((await forged.get("/api/me")).status, 401);
    forged.cookies.set(name, "a".repeat(5000));
    assert.equal((await forged.get("/api/me")).status, 401);
  });

  test("internal errors do not leak details", async () => {
    const { client } = await register(env, "errors@example.com");
    // Força um erro interno renomeando temporariamente a tabela de notificações
    await env.db.exec("ALTER TABLE notifications RENAME TO notifications_tmp");
    const origError = console.error;
    console.error = () => {};
    const r = await client.get("/api/notifications");
    console.error = origError;
    await env.db.exec("ALTER TABLE notifications_tmp RENAME TO notifications");
    assert.equal(r.status, 500);
    assert.deepEqual(r.body, { error: { code: "INTERNAL", message: "Internal error" } });
  });

  test("SQL injection attempts are treated as data", async () => {
    const c = new Client(env.base);
    const r = await c.post("/api/auth/login", { email: "' OR '1'='1", password: "' OR '1'='1" });
    assert.equal(r.status, 401);
    const { client } = await register(env, "inject@example.com");
    const p = await client.patch("/api/me/profile", { city: "x'); DROP TABLE users; --" });
    assert.equal(p.body.profile.city, "x'); DROP TABLE users; --");
    assert.ok(await env.db.get("SELECT 1 FROM users LIMIT 1"));
  });
});
