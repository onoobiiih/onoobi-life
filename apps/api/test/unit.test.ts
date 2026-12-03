import { test } from "node:test";
import assert from "node:assert/strict";
import { hotp, base32Encode, base32Decode, verifyTotp, totpAt } from "../src/lib/totp.ts";
import { hashPassword, verifyPassword, encrypt, decrypt, recoveryCode } from "../src/lib/crypto.ts";
import { toPgPlaceholders } from "../src/db/postgres.ts";
import { deviceLabel } from "../src/lib/device.ts";
import { loadConfig } from "../src/config.ts";
import { MemoryRateLimiter } from "../src/http/rate-limit.ts";
import { randomBytes } from "node:crypto";

test("HOTP matches RFC 4226 Appendix D test vectors", () => {
  const secret = Buffer.from("12345678901234567890");
  const expected = ["755224", "287082", "359152", "969429", "338314", "254676", "287922", "162583", "399871", "520489"];
  expected.forEach((e, i) => assert.equal(hotp(secret, i), e));
});

test("TOTP matches RFC 6238 SHA-1 vectors (8 digits truncated to 6)", () => {
  const secret = Buffer.from("12345678901234567890");
  // RFC: T=59 -> 94287082 ; T=1111111109 -> 07081804 ; T=2000000000 -> 69279037
  assert.equal(hotp(secret, Math.floor(59 / 30), 8), "94287082");
  assert.equal(hotp(secret, Math.floor(1111111109 / 30), 8), "07081804");
  assert.equal(hotp(secret, Math.floor(2000000000 / 30), 8), "69279037");
});

test("base32 round trip", () => {
  for (let i = 0; i < 20; i++) {
    const b = randomBytes(i + 1);
    assert.deepEqual(base32Decode(base32Encode(b)), b);
  }
});

test("TOTP verification: clock drift window and replay protection", () => {
  const secret = base32Encode(Buffer.from("12345678901234567890"));
  const now = 1_800_000_000_000;
  const c = totpAt(secret, now);
  const step = verifyTotp(secret, c, now, null);
  assert.ok(step !== null);
  assert.equal(verifyTotp(secret, c, now, step), null, "same code must not be accepted twice");
  assert.ok(verifyTotp(secret, totpAt(secret, now - 30_000), now, null) !== null, "previous step accepted");
  assert.equal(verifyTotp(secret, totpAt(secret, now - 90_000), now, null), null, "old step rejected");
  assert.equal(verifyTotp(secret, "12345", now, null), null);
});

test("password hashing uses scrypt with salt and verifies", async () => {
  const a = await hashPassword("Sup3r-Secret!", 1024);
  const b = await hashPassword("Sup3r-Secret!", 1024);
  assert.notEqual(a, b);
  assert.ok(a.startsWith("scrypt$1024$8$1$"));
  assert.ok(await verifyPassword("Sup3r-Secret!", a));
  assert.ok(!(await verifyPassword("wrong", a)));
  assert.ok(!(await verifyPassword("x", "garbage")));
});

test("AES-256-GCM encryption round trip and tamper detection", () => {
  const key = randomBytes(32);
  const ct = encrypt("JBSWY3DPEHPK3PXP", key);
  assert.equal(decrypt(ct, key), "JBSWY3DPEHPK3PXP");
  const parts = ct.split(".");
  parts[3] = Buffer.from("tampered").toString("base64url");
  assert.throws(() => decrypt(parts.join("."), key));
  assert.throws(() => decrypt(ct, randomBytes(32)));
});

test("recovery codes format", () => {
  const codes = new Set(Array.from({ length: 50 }, recoveryCode));
  assert.equal(codes.size, 50);
  for (const c of codes) assert.match(c, /^[a-z0-9]{5}-[a-z0-9]{5}$/);
});

test("postgres placeholder conversion ignores quoted text", () => {
  assert.equal(toPgPlaceholders("SELECT * FROM t WHERE a = ? AND b = '?' AND c = ?"), "SELECT * FROM t WHERE a = $1 AND b = '?' AND c = $2");
});

test("device labels", () => {
  assert.equal(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1"), "Safari · iPhone");
  assert.equal(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36"), "Chrome · Windows");
  assert.equal(deviceLabel(""), "Unknown device");
});

test("config refuses insecure production settings", () => {
  const key = randomBytes(32).toString("base64");
  assert.throws(() => loadConfig({ NODE_ENV: "production", DATABASE_URL: "postgres://x/y", APP_ORIGIN: "https://app.example.com" }), /APP_ENCRYPTION_KEY/);
  assert.throws(() => loadConfig({ NODE_ENV: "production", APP_ENCRYPTION_KEY: key, DATABASE_URL: "sqlite:./x.db", APP_ORIGIN: "https://a.com" }), /SQLite/);
  assert.throws(() => loadConfig({ NODE_ENV: "staging", APP_ENCRYPTION_KEY: key, DATABASE_URL: "postgres://x/y", APP_ORIGIN: "http://a.com" }), /https/);
  assert.throws(() => loadConfig({ NODE_ENV: "staging", APP_ENCRYPTION_KEY: key, DATABASE_URL: "postgres://x/y", APP_ORIGIN: "https://a.com", ADMIN_REQUIRE_MFA: "false" }), /ADMIN_REQUIRE_MFA/);
  assert.throws(() => loadConfig({ NODE_ENV: "production", APP_ENCRYPTION_KEY: key, DATABASE_URL: "postgres://x/y", APP_ORIGIN: "https://a.com" }), /MAIL_PROVIDER=console/);
  const ok = loadConfig({ NODE_ENV: "staging", APP_ENCRYPTION_KEY: key, DATABASE_URL: "postgres://x/y", APP_ORIGIN: "https://a.com" });
  assert.equal(ok.adminRequireMfa, true);
  assert.deepEqual(ok.integrations, { google: false, apple: false, phone: false });
});

test("rate limiter window", () => {
  let t = 0;
  const rl = new MemoryRateLimiter(true, () => t);
  for (let i = 0; i < 3; i++) assert.ok(rl.hit("k", 3, 1000));
  assert.ok(!rl.hit("k", 3, 1000));
  t = 1001;
  assert.ok(rl.hit("k", 3, 1000));
});
