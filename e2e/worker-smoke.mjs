// Verificação ponta a ponta do ONUBI Life rodando no Cloudflare Workers (wrangler dev local ou URL publicada).
// Uso: node e2e/worker-smoke.mjs [BASE_URL]   (padrão http://localhost:8787)
// Cria contas descartáveis com e-mails aleatórios; não apaga nem altera dados de outros usuários.
import assert from "node:assert/strict";

const BASE = (process.argv[2] ?? process.env.BASE_URL ?? "http://localhost:8787").replace(/\/$/, "");
// --readonly: só verificações que não criam nada (usado contra a produção a cada publicação).
const READONLY = process.argv.includes("--readonly");
const results = [];

class Client {
  cookies = new Map();
  async req(method, path, body) {
    const headers = { Origin: BASE, "User-Agent": "ONUBI-smoke/1.0" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.cookies.size) headers.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) {
      const [kv] = c.split(";");
      const i = kv.indexOf("=");
      const v = kv.slice(i + 1);
      if (v) this.cookies.set(kv.slice(0, i), v);
      else this.cookies.delete(kv.slice(0, i));
    }
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, body: json, headers: res.headers };
  }
  get = (p) => this.req("GET", p);
  post = (p, b = {}) => this.req("POST", p, b);
}

async function step(name, fn) {
  const t = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t });
    console.log(`ok   ${name} (${Date.now() - t} ms)`);
  } catch (err) {
    results.push({ name, ok: false, error: String(err?.message ?? err) });
    console.log(`FAIL ${name}: ${err?.message ?? err}`);
  }
}

const today = new Date().toISOString().slice(0, 10);
const rnd = Math.random().toString(36).slice(2, 10);
const pw = `Verde-Marinho-${Date.now() % 9973}-Cofre!`;
const a = new Client();
const b = new Client();
let checking, card;

await step("health: API responde com banco SQLite do Durable Object", async () => {
  const r = await a.get("/api/health");
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.db, "sqlite");
});

await step("app web: index.html servido com cabeçalhos de segurança", async () => {
  const res = await fetch(BASE + "/");
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<div id="root"|<script/);
  assert.match(res.headers.get("content-security-policy") ?? "", /default-src 'self'/);
});

await step("SPA: rota interna devolve o app (não 404)", async () => {
  const res = await fetch(BASE + "/finance");
  assert.equal(res.status, 200);
});

if (READONLY) {
  await step("sem sessão, dados privados exigem login", async () => {
    assert.equal((await a.get("/api/finance/summary")).status, 401);
  });
  await step("CSRF: mutação de outra origem é recusada", async () => {
    const res = await fetch(BASE + "/api/auth/logout", { method: "POST", headers: { Origin: "https://evil.example", "Content-Type": "application/json" }, body: "{}" });
    assert.equal(res.status, 403);
  });
  const failedRo = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failedRo.length}/${results.length} aprovados em ${BASE} (somente leitura)`);
  process.exit(failedRo.length ? 1 : 0);
}

await step("cadastro cria sessão (cookie HttpOnly)", async () => {
  const r = await a.post("/api/auth/register", { email: `smoke-${rnd}@example.com`, password: pw, acceptTerms: true, language: "pt-BR" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.ok(a.cookies.size > 0);
  assert.equal((await a.get("/api/me")).status, 200);
});

await step("logout e login de novo (hash de senha no Worker)", async () => {
  assert.equal((await a.post("/api/auth/logout")).status, 200);
  assert.equal((await a.get("/api/me")).status, 401);
  assert.equal((await a.post("/api/auth/login", { email: `smoke-${rnd}@example.com`, password: "senha-errada-123" })).status, 401);
  const r = await a.post("/api/auth/login", { email: `smoke-${rnd}@example.com`, password: pw });
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

await step("CSRF: mutação de outra origem é recusada", async () => {
  const res = await fetch(BASE + "/api/auth/logout", { method: "POST", headers: { Origin: "https://evil.example", "Content-Type": "application/json" }, body: "{}" });
  assert.equal(res.status, 403);
});

await step("contas, receita, despesa e saldo exatos (inteiros)", async () => {
  checking = (await a.post("/api/finance/accounts", { name: "Chase", type: "checking", currency: "USD", openingBalanceMinor: 250000 })).body.account.id;
  card = (await a.post("/api/finance/accounts", { name: "Visa", type: "credit_card", currency: "USD", creditLimitMinor: 500000 })).body.account.id;
  assert.equal((await a.post("/api/finance/transactions", { kind: "income", accountId: checking, amountMinor: 300000, category: "salary", date: today })).status, 201);
  assert.equal((await a.post("/api/finance/transactions", { kind: "expense", accountId: checking, amountMinor: 12345, category: "groceries", date: today })).status, 201);
  const s = await a.get("/api/finance/summary");
  assert.equal(s.body.accounts.find((x) => x.id === checking).balanceMinor, 250000 + 300000 - 12345);
});

await step("fatura do cartão não conta duas vezes", async () => {
  await a.post("/api/finance/transactions", { kind: "expense", accountId: card, amountMinor: 8000, category: "restaurants", date: today });
  const before = (await a.get("/api/finance/summary")).body.month.expenseMinor;
  assert.equal((await a.post("/api/finance/transactions", { kind: "transfer", accountId: checking, transferAccountId: card, amountMinor: 8000, date: today })).status, 201);
  const s = (await a.get("/api/finance/summary")).body;
  assert.equal(s.month.expenseMinor, before, "transferência não é despesa");
  assert.equal(s.accounts.find((x) => x.id === card).balanceMinor, 0);
});

await step("isolamento: outro usuário não vê nem altera os dados", async () => {
  assert.equal((await b.post("/api/auth/register", { email: `smoke2-${rnd}@example.com`, password: pw, acceptTerms: true })).status, 201);
  const s = await b.get("/api/finance/summary");
  assert.equal(s.body.accounts.length, 0);
  const r = await b.post("/api/finance/transactions", { kind: "expense", accountId: checking, amountMinor: 1, category: "groceries", date: today });
  assert.ok([400, 404].includes(r.status), `status ${r.status}`);
});

await step("idempotência por clientRef (sem duplicata)", async () => {
  const body = { kind: "expense", accountId: checking, amountMinor: 999, category: "fuel", clientRef: `smoke-${rnd}`, date: today };
  const r1 = await a.post("/api/finance/transactions", body);
  const r2 = await a.post("/api/finance/transactions", body);
  assert.equal(r1.body.transaction.id, r2.body.transaction.id);
});

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} aprovados em ${BASE}`);
process.exit(failed.length ? 1 : 0);
