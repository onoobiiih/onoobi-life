/**
 * Etapa 2 (parte 2) — Dívidas e crédito.
 *  - Cada dívida tem saldo inicial, juros ao ano (pontos-base), pagamento mínimo e dia de vencimento.
 *  - Pagamento pode sair de uma conta: aí vira uma despesa (categoria "debts") e o saldo da conta cai.
 *  - Histórico de score informado pela própria pessoa (sem consulta a bureaus).
 *  - Toda consulta filtra por user_id.
 */
import type { Route } from "../http/core.ts";
import { badRequest, notFound, obj } from "../http/core.ts";
import type { Db } from "../db/types.ts";
import { newId } from "../lib/crypto.ts";
import { DEBT_KINDS, isCurrency } from "@onoobi/shared";
import { txt, money, oneOf, date, prefs, ownAccount, balances, checkBudgets } from "./finance.ts";

function intField(b: Record<string, unknown>, key: string, min: number, max: number, optional = false): number | null {
  const v = b[key];
  if ((v === undefined || v === null || v === "") && optional) return null;
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) throw badRequest({ [key]: "invalid" });
  return v;
}

async function debtList(db: Db, uid: string) {
  const rows = await db.all<Record<string, unknown>>(
    `SELECT d.*, COALESCE((SELECT SUM(p.amount_minor) FROM debt_payments p WHERE p.debt_id = d.id), 0) AS paid
     FROM debts d WHERE d.user_id = ? ORDER BY d.created_at ASC`,
    [uid],
  );
  const payments = await db.all<Record<string, unknown>>(
    "SELECT id, debt_id, amount_minor, date, transaction_id FROM debt_payments WHERE user_id = ? ORDER BY date DESC, created_at DESC LIMIT 300",
    [uid],
  );
  return rows.map((r) => {
    const balance = Number(r.balance_minor);
    const paid = Number(r.paid);
    const remaining = Math.max(0, balance - paid);
    return {
      id: String(r.id),
      name: String(r.name),
      kind: String(r.kind),
      creditor: (r.creditor as string | null) ?? null,
      currency: String(r.currency).trim(),
      balanceMinor: balance,
      paidMinor: paid,
      remainingMinor: remaining,
      percentPaid: balance > 0 ? Math.min(100, Math.round((paid / balance) * 1000) / 10) : 0,
      aprBp: Number(r.apr_bp),
      minPaymentMinor: Number(r.min_payment_minor),
      dueDay: r.due_day === null || r.due_day === undefined ? null : Number(r.due_day),
      notes: (r.notes as string | null) ?? null,
      paidOff: remaining === 0,
      payments: payments
        .filter((p) => p.debt_id === r.id)
        .slice(0, 10)
        .map((p) => ({ id: String(p.id), amountMinor: Number(p.amount_minor), date: String(p.date), fromAccount: Boolean(p.transaction_id) })),
    };
  });
}

async function scoreList(db: Db, uid: string) {
  const rows = await db.all<Record<string, unknown>>("SELECT id, score, date, source FROM credit_scores WHERE user_id = ? ORDER BY date DESC, created_at DESC LIMIT 60", [uid]);
  return rows.map((r) => ({ id: String(r.id), score: Number(r.score), date: String(r.date), source: (r.source as string | null) ?? null }));
}

async function ownDebt(db: Db, uid: string, id: string) {
  const d = await db.get<Record<string, unknown>>("SELECT * FROM debts WHERE id = ? AND user_id = ?", [id, uid]);
  if (!d) throw notFound();
  return d;
}

export const debtRoutes: Route[] = [
  {
    method: "GET",
    path: "/api/finance/debts",
    access: "user",
    async handler(ctx) {
      const uid = ctx.auth!.userId;
      return { debts: await debtList(ctx.services.db, uid), scores: await scoreList(ctx.services.db, uid) };
    },
  },
  {
    method: "POST",
    path: "/api/finance/debts",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      const { db, now } = ctx.services;
      const uid = ctx.auth!.userId;
      const p = await prefs(ctx);
      const currency = typeof b.currency === "string" ? b.currency.toUpperCase() : p.currency;
      if (!isCurrency(currency)) throw badRequest({ currency: "invalid" });
      const id = newId();
      const iso = now().toISOString();
      await db.run(
        `INSERT INTO debts (id, user_id, name, kind, creditor, currency, balance_minor, apr_bp, min_payment_minor, due_day, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          uid,
          txt(b, "name", 80, true),
          oneOf(b, "kind", DEBT_KINDS, "other"),
          txt(b, "creditor", 80),
          currency,
          money(b, "balanceMinor"),
          intField(b, "aprBp", 0, 100000, true) ?? 0,
          b.minPaymentMinor === undefined || b.minPaymentMinor === null ? 0 : money(b, "minPaymentMinor", { allowZero: true }),
          intField(b, "dueDay", 1, 31, true),
          txt(b, "notes", 1000),
          iso,
          iso,
        ],
      );
      ctx.res.statusCode = 201;
      return { debt: (await debtList(db, uid)).find((d) => d.id === id) };
    },
  },
  {
    method: "PATCH",
    path: "/api/finance/debts/:id",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      const { db, now } = ctx.services;
      const uid = ctx.auth!.userId;
      const d = await ownDebt(db, uid, ctx.params.id);
      await db.run(
        "UPDATE debts SET name = ?, kind = ?, creditor = ?, balance_minor = ?, apr_bp = ?, min_payment_minor = ?, due_day = ?, notes = ?, updated_at = ? WHERE id = ? AND user_id = ?",
        [
          b.name === undefined ? String(d.name) : txt(b, "name", 80, true),
          b.kind === undefined ? String(d.kind) : oneOf(b, "kind", DEBT_KINDS),
          b.creditor === undefined ? ((d.creditor as string | null) ?? null) : txt(b, "creditor", 80),
          b.balanceMinor === undefined ? Number(d.balance_minor) : money(b, "balanceMinor"),
          b.aprBp === undefined ? Number(d.apr_bp) : (intField(b, "aprBp", 0, 100000, true) ?? 0),
          b.minPaymentMinor === undefined ? Number(d.min_payment_minor) : money(b, "minPaymentMinor", { allowZero: true }),
          b.dueDay === undefined ? ((d.due_day as number | null) ?? null) : intField(b, "dueDay", 1, 31, true),
          b.notes === undefined ? ((d.notes as string | null) ?? null) : txt(b, "notes", 1000),
          now().toISOString(),
          ctx.params.id,
          uid,
        ],
      );
      return { debt: (await debtList(db, uid)).find((x) => x.id === ctx.params.id) };
    },
  },
  {
    method: "DELETE",
    path: "/api/finance/debts/:id",
    access: "user",
    async handler(ctx) {
      // Os lançamentos já feitos continuam no histórico (o dinheiro realmente saiu).
      const r = await ctx.services.db.run("DELETE FROM debts WHERE id = ? AND user_id = ?", [ctx.params.id, ctx.auth!.userId]);
      if (!r.changes) throw notFound();
      return { ok: true };
    },
  },
  {
    method: "POST",
    path: "/api/finance/debts/:id/payments",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      const { db, now } = ctx.services;
      const uid = ctx.auth!.userId;
      const p = await prefs(ctx);
      const d = await ownDebt(db, uid, ctx.params.id);
      const amount = money(b, "amountMinor");
      const paid = Number((await db.get<{ s: number }>("SELECT COALESCE(SUM(amount_minor), 0) AS s FROM debt_payments WHERE debt_id = ?", [d.id as string]))?.s ?? 0);
      if (amount > Number(d.balance_minor) - paid) throw badRequest({ amountMinor: "above_remaining" });
      const when = date(b, "date", p.today);
      const iso = now().toISOString();
      let txId: string | null = null;
      const currency = String(d.currency).trim();
      if (b.accountId !== undefined && b.accountId !== null && b.accountId !== "") {
        const acc = await ownAccount(db, uid, b.accountId);
        if (acc.currency.trim() !== currency) throw badRequest({ accountId: "currency_mismatch" });
        if (acc.type !== "credit_card" && ((await balances(db, uid)).get(acc.id) ?? 0) < amount) throw badRequest({ amountMinor: "insufficient" });
        txId = newId();
      }
      await db.transaction(async (tx) => {
        if (txId) {
          await tx.run(
            `INSERT INTO transactions (id, user_id, account_id, kind, amount_minor, currency, date, description, category, source, created_at, updated_at)
             VALUES (?, ?, ?, 'expense', ?, ?, ?, ?, 'debts', 'debt', ?, ?)`,
            [txId, uid, String(b.accountId), amount, currency, when, String(d.name), iso, iso],
          );
        }
        await tx.run("INSERT INTO debt_payments (id, debt_id, user_id, amount_minor, date, transaction_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", [
          newId(),
          d.id as string,
          uid,
          amount,
          when,
          txId,
          iso,
        ]);
      });
      if (txId) await checkBudgets(ctx, db, "debts", currency);
      ctx.res.statusCode = 201;
      return { debt: (await debtList(db, uid)).find((x) => x.id === d.id) };
    },
  },
  {
    method: "DELETE",
    path: "/api/finance/debts/:id/payments/:pid",
    access: "user",
    async handler(ctx) {
      const { db } = ctx.services;
      const uid = ctx.auth!.userId;
      const pay = await db.get<{ id: string; transaction_id: string | null }>("SELECT id, transaction_id FROM debt_payments WHERE id = ? AND debt_id = ? AND user_id = ?", [
        ctx.params.pid,
        ctx.params.id,
        uid,
      ]);
      if (!pay) throw notFound();
      await db.transaction(async (tx) => {
        await tx.run("DELETE FROM debt_payments WHERE id = ?", [pay.id]);
        // Desfaz também a despesa criada pelo pagamento, para o saldo da conta voltar.
        if (pay.transaction_id) await tx.run("DELETE FROM transactions WHERE id = ? AND user_id = ?", [pay.transaction_id, uid]);
      });
      return { ok: true };
    },
  },
  {
    method: "POST",
    path: "/api/finance/credit-scores",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      const { db, now } = ctx.services;
      const uid = ctx.auth!.userId;
      const p = await prefs(ctx);
      await db.run("INSERT INTO credit_scores (id, user_id, score, date, source, created_at) VALUES (?, ?, ?, ?, ?, ?)", [
        newId(),
        uid,
        intField(b, "score", 0, 1000),
        date(b, "date", p.today),
        txt(b, "source", 60),
        now().toISOString(),
      ]);
      ctx.res.statusCode = 201;
      return { scores: await scoreList(db, uid) };
    },
  },
  {
    method: "DELETE",
    path: "/api/finance/credit-scores/:id",
    access: "user",
    async handler(ctx) {
      const r = await ctx.services.db.run("DELETE FROM credit_scores WHERE id = ? AND user_id = ?", [ctx.params.id, ctx.auth!.userId]);
      if (!r.changes) throw notFound();
      return { ok: true };
    },
  },
];
