import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { startTestApp, register } from "./helpers.ts";
import type { TestEnv, Client } from "./helpers.ts";
import { reportRange } from "../src/modules/reports.ts";

describe("reports (stage 2, part 2)", () => {
  let env: TestEnv;
  let c: Client;
  let other: Client;

  before(async () => {
    env = await startTestApp();
    c = (await register(env, "reports@example.com")).client;
    other = (await register(env, "other-reports@example.com")).client;
    await c.patch("/api/me/preferences", { currency: "USD", timezone: "America/New_York" });
    const a = (await c.post("/api/finance/accounts", { name: "Chase", type: "checking", currency: "USD", openingBalanceMinor: 100000 })).body.account.id;
    const b = (await c.post("/api/finance/accounts", { name: "Savings", type: "savings", currency: "USD" })).body.account.id;
    const today = (await c.get("/api/finance/summary")).body.today as string;
    await c.post("/api/finance/transactions", { kind: "income", accountId: a, amountMinor: 300000, category: "salary", date: today });
    await c.post("/api/finance/transactions", { kind: "expense", accountId: a, amountMinor: 60000, category: "groceries", date: today, description: "=HYPERLINK(\"x\")" });
    await c.post("/api/finance/transactions", { kind: "expense", accountId: a, amountMinor: 40000, category: "fuel", date: today });
    await c.post("/api/finance/transactions", { kind: "transfer", accountId: a, transferAccountId: b, amountMinor: 50000, date: today });
  });
  after(() => env.close());

  test("period ranges", () => {
    assert.deepEqual(reportRange("month", "2026-12-03"), { from: "2026-12-01", to: "2026-12-31" });
    assert.deepEqual(reportRange("lastMonth", "2026-01-15"), { from: "2025-12-01", to: "2025-12-31" });
    assert.deepEqual(reportRange("3m", "2026-02-10"), { from: "2025-12-01", to: "2026-02-28" });
    assert.deepEqual(reportRange("12m", "2026-12-03"), { from: "2026-01-01", to: "2026-12-31" });
  });

  test("totals by category exclude transfers", async () => {
    assert.equal((await c.get("/api/finance/reports?period=forever")).status, 400);
    const r = await c.get("/api/finance/reports?period=month");
    assert.equal(r.status, 200);
    assert.equal(r.body.incomeMinor, 300000);
    assert.equal(r.body.expenseMinor, 100000);
    assert.equal(r.body.netMinor, 200000);
    assert.equal(r.body.byCategory[0].category, "groceries");
    assert.equal(r.body.byCategory[0].percent, 60);
    assert.equal(r.body.byMonth.length, 1);
    assert.equal((await c.get("/api/finance/reports?period=12m")).body.byMonth.length, 12);
  });

  test("CSV export: download headers, BOM, formula-safe text, negative expenses", async () => {
    const res = await c.get<string>("/api/finance/reports/export?period=month");
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /text\/csv/);
    assert.match(res.headers.get("content-disposition") ?? "", /attachment; filename="onubi-life-/);
    const body = res.body;
    assert.ok(body.includes("\"'=HYPERLINK"), "formula neutralized");
    assert.ok(body.includes("\"-600.00\""), "expense negative");
    assert.ok(body.includes("\"3000.00\""));
    assert.equal(body.split("\r\n").filter(Boolean).length, 5, "header + 4 rows (transfer included as movement)");
  });

  test("isolation", async () => {
    const r = await other.get("/api/finance/reports?period=month");
    assert.equal(r.body.count, 0);
  });
});
