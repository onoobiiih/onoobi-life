import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { startTestApp, register } from "./helpers.ts";
import type { TestEnv, Client } from "./helpers.ts";

describe("debts and credit (stage 2, part 2)", () => {
  let env: TestEnv;
  let c: Client;
  let other: Client;
  let checking: string;
  let debt: string;

  before(async () => {
    env = await startTestApp();
    c = (await register(env, "debts@example.com")).client;
    other = (await register(env, "other-debts@example.com")).client;
    await c.patch("/api/me/preferences", { currency: "USD", timezone: "America/New_York" });
    checking = (await c.post("/api/finance/accounts", { name: "Chase", type: "checking", currency: "USD", openingBalanceMinor: 100000 })).body.account.id;
  });
  after(() => env.close());

  const bal = async () => (await c.get("/api/finance/accounts")).body.accounts.find((a: { id: string }) => a.id === checking).balanceMinor as number;

  test("create debt with validation", async () => {
    assert.equal((await c.post("/api/finance/debts", { name: "", balanceMinor: 100 })).status, 400);
    assert.equal((await c.post("/api/finance/debts", { name: "X", balanceMinor: 0 })).status, 400);
    assert.equal((await c.post("/api/finance/debts", { name: "X", balanceMinor: 100, kind: "casino" })).status, 400);
    assert.equal((await c.post("/api/finance/debts", { name: "X", balanceMinor: 100, aprBp: -1 })).status, 400);
    const r = await c.post("/api/finance/debts", { name: "Visa", kind: "credit_card", balanceMinor: 50000, aprBp: 2499, minPaymentMinor: 2500, dueDay: 10 });
    assert.equal(r.status, 201);
    assert.equal(r.body.debt.remainingMinor, 50000);
    assert.equal(r.body.debt.currency, "USD");
    debt = r.body.debt.id;
  });

  test("payment from an account creates an expense and lowers the balance; undo restores it", async () => {
    const start = await bal();
    assert.equal((await c.post(`/api/finance/debts/${debt}/payments`, { amountMinor: 60000, accountId: checking })).status, 400, "above remaining");
    const r = await c.post(`/api/finance/debts/${debt}/payments`, { amountMinor: 10000, accountId: checking });
    assert.equal(r.status, 201);
    assert.equal(r.body.debt.remainingMinor, 40000);
    assert.equal(r.body.debt.percentPaid, 20);
    assert.equal(await bal(), start - 10000);
    const tx = await c.get("/api/finance/transactions?kind=expense");
    assert.ok(tx.body.transactions.some((t: { category: string; amountMinor: number }) => t.category === "debts" && t.amountMinor === 10000));
    // pagamento só anotado (sem conta) não mexe no saldo
    await c.post(`/api/finance/debts/${debt}/payments`, { amountMinor: 5000 });
    assert.equal(await bal(), start - 10000);
    const list = await c.get("/api/finance/debts");
    const d = list.body.debts[0];
    assert.equal(d.remainingMinor, 35000);
    const fromAccount = d.payments.find((p: { fromAccount: boolean }) => p.fromAccount);
    assert.equal((await c.del(`/api/finance/debts/${debt}/payments/${fromAccount.id}`)).status, 200);
    assert.equal(await bal(), start);
  });

  test("pay off fully marks as paid off", async () => {
    const d = (await c.get("/api/finance/debts")).body.debts[0];
    const r = await c.post(`/api/finance/debts/${debt}/payments`, { amountMinor: d.remainingMinor });
    assert.equal(r.body.debt.paidOff, true);
  });

  test("credit score history", async () => {
    assert.equal((await c.post("/api/finance/credit-scores", { score: 2000 })).status, 400);
    await c.post("/api/finance/credit-scores", { score: 680, date: "2026-10-01", source: "Credit Karma" });
    const r = await c.post("/api/finance/credit-scores", { score: 702, date: "2026-11-01" });
    assert.equal(r.body.scores[0].score, 702);
  });

  test("isolation between users", async () => {
    assert.equal((await other.get("/api/finance/debts")).body.debts.length, 0);
    assert.equal((await other.patch(`/api/finance/debts/${debt}`, { name: "hack" })).status, 404);
    assert.equal((await other.post(`/api/finance/debts/${debt}/payments`, { amountMinor: 1 })).status, 404);
    assert.equal((await other.del(`/api/finance/debts/${debt}`)).status, 404);
    const s = (await c.get("/api/finance/debts")).body.scores[0];
    assert.equal((await other.del(`/api/finance/credit-scores/${s.id}`)).status, 404);
  });
});
