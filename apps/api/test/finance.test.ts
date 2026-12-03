import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { startTestApp, register } from "./helpers.ts";
import type { TestEnv, Client } from "./helpers.ts";

describe("finance (stage 2, part 1)", () => {
  let env: TestEnv;
  let c: Client;
  let checking: string;
  let card: string;
  let savings: string;

  before(async () => {
    env = await startTestApp();
    c = (await register(env, "money@example.com")).client;
    await c.patch("/api/me/preferences", { currency: "USD", timezone: "America/New_York" });
  });
  after(() => env.close());

  test("accounts: create with validation, opening balance", async () => {
    assert.equal((await c.post("/api/finance/accounts", { name: "", type: "checking", currency: "USD" })).status, 400);
    assert.equal((await c.post("/api/finance/accounts", { name: "X", type: "bitcoin", currency: "USD" })).status, 400);
    assert.equal((await c.post("/api/finance/accounts", { name: "X", type: "checking", currency: "ZZZ" })).status, 400);
    const a = await c.post("/api/finance/accounts", { name: "Chase Checking", type: "checking", currency: "USD", institution: "Chase", openingBalanceMinor: 250000 });
    assert.equal(a.status, 201);
    assert.equal(a.body.account.balanceMinor, 250000);
    checking = a.body.account.id;
    card = (await c.post("/api/finance/accounts", { name: "Visa", type: "credit_card", currency: "USD", creditLimitMinor: 500000 })).body.account.id;
    savings = (await c.post("/api/finance/accounts", { name: "Savings", type: "savings", currency: "USD" })).body.account.id;
  });

  test("transactions: income/expense change balances; validation", async () => {
    assert.equal((await c.post("/api/finance/transactions", { kind: "expense", accountId: checking, amountMinor: 0, category: "groceries" })).status, 400);
    assert.equal((await c.post("/api/finance/transactions", { kind: "expense", accountId: checking, amountMinor: 100, category: "salary" })).status, 400, "income category on expense");
    assert.equal((await c.post("/api/finance/transactions", { kind: "expense", accountId: checking, amountMinor: 100, category: "groceries", date: "2026-02-30" })).status, 400);
    const inc = await c.post("/api/finance/transactions", { kind: "income", accountId: checking, amountMinor: 300000, category: "salary", description: "Paycheck", date: "2026-12-01" });
    assert.equal(inc.status, 201);
    await c.post("/api/finance/transactions", { kind: "expense", accountId: checking, amountMinor: 12345, category: "groceries", description: "Walmart", date: "2026-12-02" });
    const s = await c.get("/api/finance/summary");
    const acc = s.body.accounts.find((a: { id: string }) => a.id === checking);
    assert.equal(acc.balanceMinor, 250000 + 300000 - 12345);
    assert.equal(s.body.month.incomeMinor, 300000);
    assert.equal(s.body.month.expenseMinor, 12345);
  });

  test("credit card purchase + bill payment is not double counted", async () => {
    await c.post("/api/finance/transactions", { kind: "expense", accountId: card, amountMinor: 8000, category: "restaurants", date: "2026-12-02" });
    const pay = await c.post("/api/finance/transactions", { kind: "transfer", accountId: checking, transferAccountId: card, amountMinor: 8000, date: "2026-12-03" });
    assert.equal(pay.status, 201);
    const s = await c.get("/api/finance/summary");
    assert.equal(s.body.month.expenseMinor, 12345 + 8000, "only the purchase counts as expense");
    assert.equal(s.body.accounts.find((a: { id: string }) => a.id === card).balanceMinor, 0);
    assert.equal(s.body.accounts.find((a: { id: string }) => a.id === checking).balanceMinor, 250000 + 300000 - 12345 - 8000);
    assert.equal((await c.post("/api/finance/transactions", { kind: "transfer", accountId: checking, transferAccountId: checking, amountMinor: 1 })).status, 400);
  });

  test("idempotent creation with clientRef", async () => {
    const body = { kind: "expense", accountId: checking, amountMinor: 999, category: "fuel", clientRef: "offline-123", date: "2026-12-03" };
    const a = await c.post("/api/finance/transactions", body);
    const b = await c.post("/api/finance/transactions", body);
    assert.equal(a.body.transaction.id, b.body.transaction.id);
    assert.equal(b.body.duplicate, true);
  });

  test("list, filter, search, edit, delete transactions", async () => {
    const all = await c.get("/api/finance/transactions");
    assert.equal(all.body.transactions.length, 5);
    assert.equal((await c.get("/api/finance/transactions?kind=expense")).body.transactions.length, 3);
    const found = await c.get("/api/finance/transactions?q=walm");
    assert.equal(found.body.transactions.length, 1);
    const id = found.body.transactions[0].id;
    const ed = await c.patch(`/api/finance/transactions/${id}`, { amountMinor: 15000 });
    assert.equal(ed.body.transaction.amountMinor, 15000);
    assert.equal(ed.body.transaction.category, "groceries");
    const fuel = (await c.get("/api/finance/transactions?category=fuel")).body.transactions[0].id;
    assert.equal((await c.del(`/api/finance/transactions/${fuel}`)).status, 200);
    assert.equal((await c.get("/api/finance/transactions")).body.transactions.length, 4);
  });

  test("isolation: another user cannot see or touch my data", async () => {
    const other = (await register(env, "thief@example.com")).client;
    assert.equal((await other.get("/api/finance/accounts")).body.accounts.length, 0);
    assert.equal((await other.post("/api/finance/transactions", { kind: "expense", accountId: checking, amountMinor: 100, category: "other" })).status, 400);
    const mine = (await c.get("/api/finance/transactions")).body.transactions[0].id;
    assert.equal((await other.del(`/api/finance/transactions/${mine}`)).status, 404);
    assert.equal((await other.patch(`/api/finance/accounts/${checking}`, { name: "hacked" })).status, 400);
  });

  test("budgets: progress and threshold alerts (once per threshold)", async () => {
    await c.post("/api/finance/budgets", { category: "groceries", period: "monthly", amountMinor: 20000, currency: "USD" });
    let b = (await c.get("/api/finance/budgets")).body.budgets.find((x: { category: string }) => x.category === "groceries");
    assert.equal(b.spentMinor, 15000);
    assert.equal(b.percent, 75);
    await c.post("/api/finance/transactions", { kind: "expense", accountId: checking, amountMinor: 4000, category: "groceries", date: "2026-12-03" });
    b = (await c.get("/api/finance/budgets")).body.budgets.find((x: { category: string }) => x.category === "groceries");
    assert.equal(b.percent, 95);
    await c.post("/api/finance/transactions", { kind: "expense", accountId: checking, amountMinor: 10, category: "groceries", date: "2026-12-03" });
    const notifs = (await c.get("/api/notifications?category=finance")).body.items.filter((n: { titleKey: string }) => n.titleKey === "notif.budget.title");
    assert.deepEqual(notifs.map((n: { params: { percent: string } }) => n.params.percent).sort(), ["75", "90"]);
    // upsert
    await c.post("/api/finance/budgets", { category: "groceries", period: "monthly", amountMinor: 50000, currency: "USD" });
    const list = (await c.get("/api/finance/budgets")).body.budgets.filter((x: { category: string }) => x.category === "groceries");
    assert.equal(list.length, 1);
    assert.equal(list[0].limitMinor, 50000);
  });

  test("bills: pay creates one expense, recurring bill advances, never double pays", async () => {
    const bill = await c.post("/api/finance/bills", { name: "Rent", amountMinor: 150000, currency: "USD", dueDate: "2026-12-05", frequency: "monthly", category: "rent" });
    assert.equal(bill.status, 201);
    const id = bill.body.bill.id;
    const s = await c.get("/api/finance/summary");
    assert.equal(s.body.upcomingBills[0].name, "Rent");
    assert.equal(s.body.billsDue30Minor, 150000);
    const due = (await c.get("/api/notifications?category=finance")).body.items.find((n: { titleKey: string }) => n.titleKey === "notif.billDue.title");
    assert.ok(due, "reminder created for bill due within 3 days");
    const pay = await c.post(`/api/finance/bills/${id}/pay`, { accountId: checking });
    assert.equal(pay.status, 200);
    assert.equal(pay.body.bill.dueDate, "2027-01-05");
    assert.equal(pay.body.transaction.amountMinor, 150000);
    const rentTx = (await c.get("/api/finance/transactions?category=rent")).body.transactions;
    assert.equal(rentTx.length, 1);
    const once = await c.post("/api/finance/bills", { name: "Repair", amountMinor: 5000, currency: "USD", dueDate: "2026-12-10", frequency: "once" });
    await c.post(`/api/finance/bills/${once.body.bill.id}/pay`, { accountId: checking });
    assert.equal((await c.post(`/api/finance/bills/${once.body.bill.id}/pay`, { accountId: checking })).status, 409);
    assert.equal((await c.post("/api/finance/bills", { name: "Bad", amountMinor: 1, currency: "USD", dueDate: "2026-12-10", paymentLink: "javascript:alert(1)" })).status, 400);
  });

  test("goals: money saved leaves the chosen account and returns on withdraw/delete", async () => {
    const bal = async () => (await c.get("/api/finance/accounts")).body.accounts.find((a: { id: string }) => a.id === savings).balanceMinor as number;
    await c.post("/api/finance/transactions", { kind: "income", accountId: savings, amountMinor: 100000, category: "salary" });
    const start = await bal();
    const g = (await c.post("/api/finance/goals", { name: "Truck", currency: "USD", targetMinor: 500000 })).body.goal.id;
    assert.equal((await c.post(`/api/finance/goals/${g}/contributions`, { amountMinor: 1000, accountId: "nope" })).status, 400);
    assert.equal((await c.post(`/api/finance/goals/${g}/contributions`, { amountMinor: start + 1, accountId: savings })).status, 400, "more than the balance");
    assert.equal((await c.post(`/api/finance/goals/${g}/contributions`, { amountMinor: 40000, accountId: savings })).status, 201);
    assert.equal(await bal(), start - 40000);
    const s = await c.get("/api/finance/summary");
    assert.ok(s.body.goalsSaved.some((x: { currency: string; savedMinor: number }) => x.currency === "USD" && x.savedMinor >= 40000));
    await c.post(`/api/finance/goals/${g}/contributions`, { amountMinor: -10000, accountId: savings });
    assert.equal(await bal(), start - 30000);
    // conta usada por um sonho é arquivada, não apagada
    assert.equal((await c.del(`/api/finance/accounts/${savings}`)).body.archived, true);
    await c.patch(`/api/finance/accounts/${savings}`, { archived: false });
    await c.del(`/api/finance/goals/${g}`);
    assert.equal(await bal(), start);
  });

  test("goals: contributions, monthly needed, completion notification", async () => {
    const g = await c.post("/api/finance/goals", { name: "Emergency fund", targetMinor: 120000, currency: "USD", deadline: "2027-12-03" });
    assert.equal(g.status, 201);
    assert.equal(g.body.goal.monthlyNeededMinor, 10000);
    const id = g.body.goal.id;
    assert.equal((await c.post(`/api/finance/goals/${id}/contributions`, { amountMinor: -1 })).status, 400);
    let r = await c.post(`/api/finance/goals/${id}/contributions`, { amountMinor: 60000 });
    assert.equal(r.body.goal.percent, 50);
    r = await c.post(`/api/finance/goals/${id}/contributions`, { amountMinor: 60000 });
    assert.equal(r.body.goal.percent, 100);
    assert.ok(r.body.goal.completedAt);
    const n = (await c.get("/api/notifications?category=finance")).body.items.find((x: { titleKey: string }) => x.titleKey === "notif.goalReached.title");
    assert.equal(n.params.name, "Emergency fund");
  });

  test("account with history is archived instead of deleted; empty account is deleted", async () => {
    const r = await c.del(`/api/finance/accounts/${checking}`);
    assert.equal(r.body.archived, true);
    assert.equal((await c.post("/api/finance/transactions", { kind: "expense", accountId: checking, amountMinor: 1, category: "other" })).status, 400);
    const empty = (await c.post("/api/finance/accounts", { name: "Temp", type: "cash", currency: "USD" })).body.account.id;
    assert.equal((await c.del(`/api/finance/accounts/${empty}`)).body.archived, false);
    void savings;
  });

  test("custom categories", async () => {
    const cat = await c.post("/api/finance/categories", { kind: "expense", name: "Kids" });
    assert.equal(cat.status, 201);
    const acc = (await c.post("/api/finance/accounts", { name: "Cash", type: "cash", currency: "USD" })).body.account.id;
    assert.equal((await c.post("/api/finance/transactions", { kind: "expense", accountId: acc, amountMinor: 500, category: cat.body.category.id })).status, 201);
    assert.equal((await c.post("/api/finance/categories", { kind: "expense", name: "Kids" })).status, 409);
  });
});
