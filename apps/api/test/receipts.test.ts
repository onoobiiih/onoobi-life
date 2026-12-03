import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { startTestApp, register } from "./helpers.ts";
import type { TestEnv, Client } from "./helpers.ts";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const PNG2 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

describe("receipts scanner (stage 2, part 2)", () => {
  let env: TestEnv;
  let c: Client;
  let other: Client;
  let account: string;
  let receipt: string;

  before(async () => {
    env = await startTestApp();
    c = (await register(env, "receipts@example.com")).client;
    other = (await register(env, "other-receipts@example.com")).client;
    await c.patch("/api/me/preferences", { currency: "USD", timezone: "America/New_York" });
    account = (await c.post("/api/finance/accounts", { name: "Chase", type: "checking", currency: "USD", openingBalanceMinor: 100000 })).body.account.id;
  });
  after(() => env.close());

  const bal = async () => (await c.get("/api/finance/accounts")).body.accounts[0].balanceMinor as number;

  test("rejects non-images and fake images", async () => {
    assert.equal((await c.post("/api/finance/receipts", { image: "hello" })).status, 400);
    assert.equal((await c.post("/api/finance/receipts", { image: "data:image/png;base64," + Buffer.from("<script>").toString("base64") })).status, 400);
    assert.equal((await c.post("/api/finance/receipts", { image: "data:image/svg+xml;base64,PHN2Zz4=" })).status, 400);
    assert.equal((await c.post("/api/finance/receipts", { image: PNG, accountId: account })).status, 400, "expense needs amount");
  });

  test("save as expense: balance drops, linked transaction", async () => {
    const start = await bal();
    const r = await c.post("/api/finance/receipts", { image: PNG, thumb: PNG, merchant: "Walmart", amountMinor: 4599, date: "2026-12-02", category: "groceries", accountId: account });
    assert.equal(r.status, 201);
    assert.ok(r.body.receipt.transactionId);
    assert.equal(r.body.receipt.currency, "USD");
    receipt = r.body.receipt.id;
    assert.equal(await bal(), start - 4599);
    const list = await c.get("/api/finance/receipts");
    assert.equal(list.body.receipts.length, 1);
    assert.equal(list.body.receipts[0].image, undefined, "list does not send full images");
    assert.ok((await c.get(`/api/finance/receipts/${receipt}`)).body.receipt.image.startsWith("data:image/png"));
  });

  test("duplicates: same photo or same amount+date+store need confirmation", async () => {
    const same = await c.post("/api/finance/receipts", { image: PNG, merchant: "Other" });
    assert.equal(same.status, 409);
    assert.equal(same.body.error.code, "DUPLICATE");
    assert.equal(same.body.error.fields.duplicate, "image");
    const similar = await c.post("/api/finance/receipts", { image: PNG2, merchant: "walmart", amountMinor: 4599, date: "2026-12-02" });
    assert.equal(similar.status, 409);
    assert.equal(similar.body.error.fields.duplicate, "similar");
    const forced = await c.post("/api/finance/receipts", { image: PNG2, merchant: "walmart", amountMinor: 4599, date: "2026-12-02", force: true });
    assert.equal(forced.status, 201);
    assert.equal(forced.body.receipt.transactionId, null, "saved only, no expense");
  });

  test("editing amount updates the linked expense; delete with expense restores balance", async () => {
    const start = await bal();
    await c.patch(`/api/finance/receipts/${receipt}`, { amountMinor: 5000 });
    assert.equal(await bal(), start + 4599 - 5000);
    await c.del(`/api/finance/receipts/${receipt}?withExpense=1`);
    assert.equal(await bal(), start + 4599);
  });

  test("isolation", async () => {
    const mine = (await c.get("/api/finance/receipts")).body.receipts[0].id;
    assert.equal((await other.get("/api/finance/receipts")).body.receipts.length, 0);
    assert.equal((await other.get(`/api/finance/receipts/${mine}`)).status, 404);
    assert.equal((await other.patch(`/api/finance/receipts/${mine}`, { merchant: "x" })).status, 404);
    assert.equal((await other.del(`/api/finance/receipts/${mine}`)).status, 404);
  });

  test("large body allowed only on the receipts route", async () => {
    const big = "x".repeat(700_000);
    assert.equal((await c.post("/api/finance/accounts", { name: big })).status, 413);
    assert.equal((await c.post("/api/finance/receipts", { image: "data:image/png;base64," + "A".repeat(700_000) })).status, 400);
  });
});
