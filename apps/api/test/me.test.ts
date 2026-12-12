import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { startTestApp, Client, register, PASSWORD, enableMfa, code } from "./helpers.ts";
import type { TestEnv } from "./helpers.ts";
import { WIDGETS } from "@onoobi/shared";

describe("profile, preferences, dashboard, sessions, privacy", () => {
  let env: TestEnv;
  before(async () => {
    env = await startTestApp();
  });
  after(() => env.close());

  test("profile update persists and validates", async () => {
    const { client } = await register(env, "profile@example.com");
    const ok = await client.patch("/api/me/profile", {
      displayName: "  Mariana Silva ",
      country: "BR",
      state: "SP",
      city: "São Paulo",
      profession: "Designer",
      residenceType: "rentedApartment",
      goals: ["saveMoney", "payDebts", "saveMoney"],
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.profile.displayName, "Mariana Silva");
    assert.deepEqual(ok.body.profile.goals, ["saveMoney", "payDebts"]);
    const me = await client.get("/api/me");
    assert.equal(me.body.profile.city, "São Paulo", "persists across requests");
    for (const bad of [{ country: "XX" }, { residenceType: "castle" }, { goals: ["fly"] }, { displayName: "x".repeat(81) }, { avatarDataUrl: "javascript:alert(1)" }]) {
      assert.equal((await client.patch("/api/me/profile", bad)).status, 400, JSON.stringify(bad));
    }
    const avatar = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    assert.equal((await client.patch("/api/me/profile", { avatarDataUrl: avatar })).body.profile.avatarDataUrl, avatar);
    assert.equal((await client.patch("/api/me/profile", { avatarDataUrl: null })).body.profile.avatarDataUrl, null);
  });

  test("preferences: language, currency, timezone, appearance, notifications", async () => {
    const { client } = await register(env, "prefs@example.com");
    const r = await client.patch("/api/me/preferences", {
      language: "es",
      currency: "EUR",
      timezone: "Europe/Madrid",
      theme: "dark",
      accentColor: "#0ea5e9",
      textScale: 1.15,
      highContrast: true,
      reduceMotion: true,
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.preferences.language, "es");
    assert.equal(r.body.preferences.accentColor, "#0EA5E9");
    assert.equal(r.body.preferences.highContrast, true);
    for (const bad of [{ language: "fr" }, { currency: "ABC" }, { timezone: "Nowhere/City" }, { theme: "neon" }, { accentColor: "red" }, { textScale: 5 }, { highContrast: "yes" }]) {
      assert.equal((await client.patch("/api/me/preferences", bad)).status, 400, JSON.stringify(bad));
    }
    const prefs = r.body.preferences.notificationPrefs;
    prefs.categories.finance.push = false;
    prefs.categories.security.inApp = false; // não pode ser desligado
    prefs.quietHours = { enabled: true, start: "23:00", end: "06:30" };
    const n = await client.patch("/api/me/preferences", { notificationPrefs: prefs });
    assert.equal(n.body.preferences.notificationPrefs.categories.finance.push, false);
    assert.equal(n.body.preferences.notificationPrefs.categories.security.inApp, true);
    assert.equal(n.body.preferences.notificationPrefs.quietHours.start, "23:00");
    assert.equal(n.body.preferences.notificationPrefs.hideSensitiveOnLockScreen, true, "lock screen privacy is on by default");
    prefs.quietHours.start = "25:00";
    assert.equal((await client.patch("/api/me/preferences", { notificationPrefs: prefs })).status, 400);
  });

  test("onboarding completion is recorded once and never resets", async () => {
    const { client } = await register(env, "onboard@example.com");
    assert.equal((await client.post("/api/me/onboarding", { step: 2 })).body.profile.onboardingStep, 2);
    const done = await client.post("/api/me/onboarding", { step: 4, completed: true });
    const at = done.body.profile.onboardingCompletedAt;
    assert.ok(at);
    env.clock.advance(60_000);
    const again = await client.post("/api/me/onboarding", { step: 4, completed: true });
    assert.equal(again.body.profile.onboardingCompletedAt, at);
    assert.equal((await client.post("/api/me/onboarding", { step: 99 })).status, 400);
  });

  test("dashboard layout: reorder, hide, sanitize", async () => {
    const { client, me } = await register(env, "dash@example.com");
    assert.equal(me.preferences.dashboardLayout.length, WIDGETS.length);
    const layout = [...me.preferences.dashboardLayout].reverse().map((w: { id: string; visible: boolean }) => ({ ...w, visible: !w.visible }));
    layout.push({ id: "evil<script>", visible: true });
    const r = await client.put("/api/me/dashboard", { layout });
    assert.equal(r.status, 200);
    assert.equal(r.body.layout.length, WIDGETS.length);
    assert.equal(r.body.layout[0].id, layout[0].id);
    const reloaded = await client.get("/api/me");
    assert.deepEqual(reloaded.body.preferences.dashboardLayout, r.body.layout);
    assert.equal((await client.put("/api/me/dashboard", { layout: "nope" })).status, 400);
  });

  test("sessions: list devices, revoke one, revoke others, isolation between users", async () => {
    const { client: a1 } = await register(env, "sess@example.com");
    const a2 = new Client(env.base, "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1");
    await a2.post("/api/auth/login", { email: "sess@example.com", password: PASSWORD });
    const a3 = new Client(env.base, "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0 Safari/537.36");
    await a3.post("/api/auth/login", { email: "sess@example.com", password: PASSWORD });
    const list = await a1.get("/api/me/sessions");
    assert.equal(list.body.sessions.length, 3);
    assert.equal(list.body.sessions.filter((s: { current: boolean }) => s.current).length, 1);
    assert.ok(list.body.sessions.some((s: { deviceLabel: string }) => s.deviceLabel === "Safari · iPhone"));
    assert.ok(!JSON.stringify(list.body).includes("token"), "no token material exposed");

    const { client: other } = await register(env, "intruder@example.com");
    const victimSession = list.body.sessions.find((s: { deviceLabel: string }) => s.deviceLabel === "Safari · iPhone").id;
    assert.equal((await other.del(`/api/me/sessions/${victimSession}`)).status, 404, "cannot revoke another user's session");
    assert.equal((await a2.get("/api/me")).status, 200);

    assert.equal((await a1.del(`/api/me/sessions/${victimSession}`)).status, 200);
    assert.equal((await a2.get("/api/me")).status, 401);
    const r = await a1.post("/api/me/sessions/revoke-others");
    assert.equal(r.body.revoked, 1);
    assert.equal((await a3.get("/api/me")).status, 401);
    assert.equal((await a1.get("/api/me")).status, 200);
  });

  test("sessions expire after idle period", async () => {
    const { client } = await register(env, "idle@example.com");
    env.clock.advance(15 * 86_400_000);
    assert.equal((await client.get("/api/me")).status, 401);
  });

  test("change password revokes other sessions and validates current password", async () => {
    const { client } = await register(env, "pw@example.com");
    const other = new Client(env.base, "Firefox/120.0 (Linux)");
    await other.post("/api/auth/login", { email: "pw@example.com", password: PASSWORD });
    assert.equal((await client.post("/api/me/password", { currentPassword: "nope-Nope-1", newPassword: "N3w-Password!!" })).status, 401);
    assert.equal((await client.post("/api/me/password", { currentPassword: PASSWORD, newPassword: "weak" })).body.error.code, "WEAK_PASSWORD");
    assert.equal((await client.post("/api/me/password", { currentPassword: PASSWORD, newPassword: "N3w-Password!!" })).status, 200);
    assert.equal((await client.get("/api/me")).status, 200, "current session kept");
    assert.equal((await other.get("/api/me")).status, 401, "other sessions revoked");
  });

  test("notifications: list, mark read, isolation", async () => {
    const { client } = await register(env, "notif@example.com");
    const list = await client.get("/api/notifications");
    assert.equal(list.body.items.length, 1);
    assert.equal(list.body.items[0].titleKey, "notif.welcome.title");
    const { client: other } = await register(env, "notif-other@example.com");
    assert.equal((await other.post(`/api/notifications/${list.body.items[0].id}/read`)).status, 404);
    assert.equal((await other.get("/api/notifications")).body.items.every((n: { id: string }) => n.id !== list.body.items[0].id), true);
    const read = await client.post(`/api/notifications/${list.body.items[0].id}/read`);
    assert.equal(read.body.unread, 0);
    assert.equal((await client.get("/api/notifications?category=bogus")).status, 400);
  });

  test("2FA disable requires password and a valid code", async () => {
    const { client } = await register(env, "mfaoff@example.com");
    const { secret } = await enableMfa(env, client);
    env.clock.advance(30_000);
    assert.equal((await client.post("/api/me/mfa/disable", { password: PASSWORD, code: "000000" })).status, 401);
    assert.equal((await client.post("/api/me/mfa/disable", { password: "Wrong-123-abc", code: code(secret, env) })).status, 401);
    assert.equal((await client.post("/api/me/mfa/disable", { password: PASSWORD, code: code(secret, env) })).status, 200);
    assert.equal((await client.get("/api/me")).body.user.mfaEnabled, false);
  });

  test("data export contains the user's data and no secrets", async () => {
    const { client } = await register(env, "export@example.com");
    await client.patch("/api/me/profile", { displayName: "Exportadora" });
    await enableMfa(env, client);
    const r = await client.get("/api/me/export");
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-disposition")!, /attachment; filename="onubi-life-export-/);
    const text = JSON.stringify(r.body);
    assert.equal(r.body.profile.displayName, "Exportadora");
    assert.equal(r.body.account.email, "export@example.com");
    for (const secret of ["password_hash", "token_hash", "mfa_secret", "code_hash", "scrypt$"]) assert.ok(!text.includes(secret), `export leaks ${secret}`);
  });

  test("account deletion: requires confirmation + password, removes all personal data", async () => {
    const { client, me } = await register(env, "delete@example.com");
    assert.equal((await client.post("/api/me/delete", { password: PASSWORD })).body.error.code, "CONFIRMATION_MISMATCH");
    assert.equal((await client.post("/api/me/delete", { password: "Wrong-123-abc", confirm: true })).status, 401);
    assert.equal((await client.post("/api/me/delete", { password: PASSWORD, confirm: true })).status, 200);
    assert.equal((await client.get("/api/me")).status, 401);
    for (const table of ["users", "user_profiles", "user_preferences", "sessions", "notifications", "consents", "user_plans"]) {
      const col = table === "users" ? "id" : "user_id";
      const n = await env.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE ${col} = ?`, [me.user.id]);
      assert.equal(Number(n!.n), 0, `${table} still has rows`);
    }
    const auditRow = await env.db.get<{ metadata: string }>("SELECT metadata FROM audit_logs WHERE action = 'privacy.account_deleted' AND target_id = ?", [me.user.id]);
    assert.ok(auditRow);
    assert.ok(!auditRow!.metadata.includes("delete@example.com"));
    assert.equal((await new Client(env.base).post("/api/auth/login", { email: "delete@example.com", password: PASSWORD })).status, 401);
  });

  test("palettes and hidden amounts (0.4.0)", async () => {
    const { client } = await register(env, "palette@example.com");
    const me = await client.get("/api/me");
    assert.equal(me.body.preferences.hideAmounts, false);
    assert.ok(["auto", "midnight", "clean_white"].includes(me.body.preferences.palette), "default derived from theme");
    const r = await client.patch("/api/me/preferences", { palette: "clean_white" });
    assert.equal(r.status, 200);
    assert.equal(r.body.preferences.palette, "clean_white");
    assert.equal(r.body.preferences.theme, "light", "Clean White is a light palette");
    const o = await client.patch("/api/me/preferences", { palette: "ocean_blue", hideAmounts: true });
    assert.equal(o.body.preferences.theme, "dark");
    assert.equal(o.body.preferences.hideAmounts, true);
    const c = await client.patch("/api/me/preferences", { palette: "custom", theme: "light", accentColor: "#6366f1" });
    assert.equal(c.body.preferences.palette, "custom");
    assert.equal(c.body.preferences.theme, "light", "custom keeps the chosen mode");
    assert.equal(c.body.preferences.accentColor, "#6366F1");
    assert.equal((await client.patch("/api/me/preferences", { palette: "neon" })).status, 400);
    assert.equal((await client.patch("/api/me/preferences", { hideAmounts: "yes" })).status, 400);
    assert.equal((await client.get("/api/me")).body.preferences.palette, "custom", "persisted");
  });
});
