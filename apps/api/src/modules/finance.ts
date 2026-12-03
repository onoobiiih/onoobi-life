/**
 * Etapa 2 (parte 1) — Vida financeira: contas, categorias, lançamentos, orçamentos, contas a pagar e objetivos.
 * Regras-chave:
 *  - Valores sempre em unidades menores (inteiros).
 *  - Transferências entre contas próprias NÃO contam como receita/despesa.
 *  - Compra no cartão de crédito = despesa; pagar a fatura = transferência (sem dupla contagem).
 *  - Toda consulta filtra por user_id (isolamento entre contas).
 */
import type { Ctx, Route } from "../http/core.ts";
import { HttpError, badRequest, notFound, obj } from "../http/core.ts";
import type { Db, SqlParam } from "../db/types.ts";
import { toBool } from "../db/types.ts";
import { newId } from "../lib/crypto.ts";
import { notify } from "./notifications.ts";
import {
  ACCOUNT_TYPES,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  PAYMENT_METHODS,
  BILL_FREQUENCIES,
  BILL_STATUSES,
  GOAL_PRIORITIES,
  BUDGET_PERIODS,
  BUDGET_THRESHOLDS,
  isCurrency,
  isHexColor,
  isIsoDate,
  todayIn,
  addDays,
  advanceDate,
  periodRange,
  monthlyNeeded,
  formatMoney,
  translate,
  cleanText,
} from "@onoobi/shared";
import type { BillFrequency, Language, TranslationKey } from "@onoobi/shared";

const MAX_MINOR = 100_000_000_000_000; // 1 trilhão em unidades menores

/* ------------------------------------------------------------ helpers */

export function txt(b: Record<string, unknown>, key: string, max: number, required = false): string | null {
  let v: string | null;
  try {
    v = cleanText(b[key], max);
  } catch {
    throw badRequest({ [key]: "invalid" });
  }
  if (required && !v) throw badRequest({ [key]: "required" });
  return v;
}

export function money(b: Record<string, unknown>, key: string, opts: { allowZero?: boolean; allowNegative?: boolean } = {}): number {
  const v = b[key];
  if (typeof v !== "number" || !Number.isSafeInteger(v) || Math.abs(v) > MAX_MINOR) throw badRequest({ [key]: "invalid" });
  if (!opts.allowNegative && v < 0) throw badRequest({ [key]: "invalid" });
  if (!opts.allowZero && v === 0) throw badRequest({ [key]: "invalid" });
  return v;
}

export function oneOf<T extends string>(b: Record<string, unknown>, key: string, values: readonly T[], fallback?: T): T {
  const v = b[key] ?? fallback;
  if (typeof v !== "string" || !(values as readonly string[]).includes(v)) throw badRequest({ [key]: "invalid" });
  return v as T;
}

export function date(b: Record<string, unknown>, key: string, fallback?: string): string {
  const v = b[key] ?? fallback;
  if (!isIsoDate(v)) throw badRequest({ [key]: "invalid" });
  return v;
}

export async function prefs(ctx: Ctx): Promise<{ currency: string; timezone: string; language: Language; today: string }> {
  const r = await ctx.services.db.get<{ currency: string; timezone: string; language: Language }>(
    "SELECT currency, timezone, language FROM user_preferences WHERE user_id = ?",
    [ctx.auth!.userId],
  );
  const timezone = r?.timezone ?? "UTC";
  return { currency: (r?.currency ?? "USD").trim(), timezone, language: r?.language ?? "en-US", today: todayIn(timezone, ctx.services.now()) };
}

interface AccountRow {
  id: string;
  name: string;
  type: string;
  currency: string;
  institution: string | null;
  color: string;
  opening_balance_minor: number;
  credit_limit_minor: number | null;
  archived: unknown;
  created_at: string;
}

export async function ownAccount(db: Db, userId: string, id: unknown): Promise<AccountRow> {
  if (typeof id !== "string") throw badRequest({ accountId: "invalid" });
  const a = await db.get<AccountRow>("SELECT * FROM financial_accounts WHERE id = ? AND user_id = ?", [id, userId]);
  if (!a) throw badRequest({ accountId: "invalid" });
  return a;
}

async function customCategoryIds(db: Db, userId: string, kind: "income" | "expense"): Promise<Set<string>> {
  const rows = await db.all<{ id: string }>("SELECT id FROM custom_categories WHERE user_id = ? AND kind = ?", [userId, kind]);
  return new Set(rows.map((r) => `custom:${r.id}`));
}

export async function validCategory(db: Db, userId: string, kind: "income" | "expense", v: unknown): Promise<string> {
  const builtin: readonly string[] = kind === "expense" ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
  if (typeof v === "string" && builtin.includes(v)) return v;
  if (typeof v === "string" && (await customCategoryIds(db, userId, kind)).has(v)) return v;
  throw badRequest({ category: "invalid" });
}

/** Saldos por conta: abertura + receitas − despesas − transferências enviadas + transferências recebidas. */
export async function balances(db: Db, userId: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const accs = await db.all<{ id: string; opening_balance_minor: number }>("SELECT id, opening_balance_minor FROM financial_accounts WHERE user_id = ?", [userId]);
  for (const a of accs) out.set(a.id, Number(a.opening_balance_minor));
  const sums = await db.all<{ account_id: string; kind: string; total: number }>(
    "SELECT account_id, kind, SUM(amount_minor) AS total FROM transactions WHERE user_id = ? GROUP BY account_id, kind",
    [userId],
  );
  for (const s of sums) {
    const sign = s.kind === "income" ? 1 : -1;
    out.set(s.account_id, (out.get(s.account_id) ?? 0) + sign * Number(s.total));
  }
  const incoming = await db.all<{ transfer_account_id: string; total: number }>(
    "SELECT transfer_account_id, SUM(amount_minor) AS total FROM transactions WHERE user_id = ? AND kind = 'transfer' GROUP BY transfer_account_id",
    [userId],
  );
  for (const s of incoming) out.set(s.transfer_account_id, (out.get(s.transfer_account_id) ?? 0) + Number(s.total));
  // Meus Sonhos: o que foi guardado sai da conta; o que foi retirado volta.
  const saved = await db.all<{ account_id: string; total: number }>(
    "SELECT account_id, SUM(amount_minor) AS total FROM goal_contributions WHERE user_id = ? AND account_id IS NOT NULL GROUP BY account_id",
    [userId],
  );
  for (const s of saved) out.set(s.account_id, (out.get(s.account_id) ?? 0) - Number(s.total));
  return out;
}

function accountDto(a: AccountRow, balance: number) {
  return {
    id: a.id,
    name: a.name,
    type: a.type,
    currency: a.currency.trim(),
    institution: a.institution,
    color: a.color,
    openingBalanceMinor: Number(a.opening_balance_minor),
    creditLimitMinor: a.credit_limit_minor === null ? null : Number(a.credit_limit_minor),
    archived: toBool(a.archived),
    balanceMinor: balance,
    createdAt: a.created_at,
  };
}

/** Alertas de orçamento (50/75/90/100%), idempotentes por período e limite. */
export async function checkBudgets(ctx: Ctx, db: Db, category: string, currency: string) {
  const p = await prefs(ctx);
  const budgets = await db.all<{ id: string; period: "monthly" | "weekly"; amount_minor: number; currency: string }>(
    "SELECT id, period, amount_minor, currency FROM budgets WHERE user_id = ? AND category = ? AND currency = ?",
    [ctx.auth!.userId, category, currency],
  );
  for (const b of budgets) {
    const range = periodRange(b.period, p.today);
    const spent = Number(
      (await db.get<{ s: number }>(
        "SELECT COALESCE(SUM(amount_minor), 0) AS s FROM transactions WHERE user_id = ? AND kind = 'expense' AND category = ? AND currency = ? AND date >= ? AND date <= ?",
        [ctx.auth!.userId, category, currency, range.start, range.end],
      ))?.s ?? 0,
    );
    const pct = (spent / Number(b.amount_minor)) * 100;
    const crossed = [...BUDGET_THRESHOLDS].reverse().find((th) => pct >= th);
    if (!crossed) continue;
    const catLabel = translate(p.language, (category.startsWith("custom:") ? "cat.other" : `cat.${category}`) as TranslationKey);
    await notify(
      db,
      ctx.auth!.userId,
      {
        category: "finance",
        priority: crossed >= 90 ? "high" : "normal",
        titleKey: "notif.budget.title",
        bodyKey: "notif.budget.body",
        params: { category: catLabel, percent: String(crossed), spent: formatMoney(spent, currency, p.language), limit: formatMoney(Number(b.amount_minor), currency, p.language) },
        link: "/finance/budgets",
        dedupeKey: `budget:${b.id}:${range.start}:${crossed}`,
      },
      ctx.services.now(),
    );
  }
}

/** Lembretes de contas que vencem em até 3 dias (gerados ao consultar; a Etapa 5 trará agendamento ativo). */
async function billReminders(ctx: Ctx, today: string, language: Language) {
  const { db, now } = ctx.services;
  const soon = await db.all<{ id: string; name: string; amount_minor: number; currency: string; due_date: string }>(
    "SELECT id, name, amount_minor, currency, due_date FROM bills WHERE user_id = ? AND status IN ('pending', 'scheduled') AND due_date <= ?",
    [ctx.auth!.userId, addDays(today, 3)],
  );
  for (const b of soon) {
    const overdue = b.due_date < today;
    await notify(
      db,
      ctx.auth!.userId,
      {
        category: "finance",
        priority: overdue ? "high" : "normal",
        titleKey: overdue ? "notif.billOverdue.title" : "notif.billDue.title",
        bodyKey: "notif.billDue.body",
        params: { name: b.name, amount: formatMoney(Number(b.amount_minor), b.currency.trim(), language), date: b.due_date },
        link: "/finance/bills",
        dedupeKey: `bill:${b.id}:${b.due_date}:${overdue ? "overdue" : "soon"}`,
      },
      now(),
    );
  }
}

interface TxRow {
  id: string;
  account_id: string;
  kind: "income" | "expense" | "transfer";
  amount_minor: number;
  currency: string;
  date: string;
  description: string | null;
  category: string | null;
  transfer_account_id: string | null;
  payment_method: string | null;
  notes: string | null;
  is_business: unknown;
  source: string;
  created_at: string;
  account_name?: string;
  transfer_account_name?: string | null;
}

const txDto = (r: TxRow) => ({
  id: r.id,
  accountId: r.account_id,
  accountName: r.account_name ?? null,
  kind: r.kind,
  amountMinor: Number(r.amount_minor),
  currency: r.currency.trim(),
  date: r.date,
  description: r.description,
  category: r.category,
  transferAccountId: r.transfer_account_id,
  transferAccountName: r.transfer_account_name ?? null,
  paymentMethod: r.payment_method,
  notes: r.notes,
  isBusiness: toBool(r.is_business),
  source: r.source,
  createdAt: r.created_at,
});

const TX_SELECT = `SELECT t.*, a.name AS account_name, ta.name AS transfer_account_name
  FROM transactions t JOIN financial_accounts a ON a.id = t.account_id
  LEFT JOIN financial_accounts ta ON ta.id = t.transfer_account_id`;

/** Valida e normaliza os campos de um lançamento (criação/edição). */
async function parseTx(ctx: Ctx, b: Record<string, unknown>) {
  const { db } = ctx.services;
  const uid = ctx.auth!.userId;
  const p = await prefs(ctx);
  const kind = oneOf(b, "kind", ["income", "expense", "transfer"] as const);
  const account = await ownAccount(db, uid, b.accountId);
  if (toBool(account.archived)) throw badRequest({ accountId: "archived" });
  const amount = money(b, "amountMinor");
  let transferAccountId: string | null = null;
  let category: string | null = null;
  if (kind === "transfer") {
    const to = await ownAccount(db, uid, b.transferAccountId);
    if (to.id === account.id) throw badRequest({ transferAccountId: "same_account" });
    if (to.currency.trim() !== account.currency.trim()) throw badRequest({ transferAccountId: "currency_mismatch" });
    transferAccountId = to.id;
  } else {
    category = await validCategory(db, uid, kind, b.category);
  }
  const paymentMethod = b.paymentMethod === undefined || b.paymentMethod === null ? null : oneOf(b, "paymentMethod", PAYMENT_METHODS);
  if (b.isBusiness !== undefined && typeof b.isBusiness !== "boolean") throw badRequest({ isBusiness: "invalid" });
  return {
    kind,
    accountId: account.id,
    currency: account.currency.trim(),
    amount,
    date: date(b, "date", p.today),
    description: txt(b, "description", 140),
    category,
    transferAccountId,
    paymentMethod,
    notes: txt(b, "notes", 1000),
    isBusiness: b.isBusiness === true,
  };
}

/* ------------------------------------------------------------ routes */

export const financeRoutes: Route[] = [
  /* ----- Resumo ----- */
  {
    method: "GET",
    path: "/api/finance/summary",
    access: "user",
    async handler(ctx) {
      const { db } = ctx.services;
      const uid = ctx.auth!.userId;
      const p = await prefs(ctx);
      await billReminders(ctx, p.today, p.language);
      const accRows = await db.all<AccountRow>("SELECT * FROM financial_accounts WHERE user_id = ? AND archived = ? ORDER BY created_at", [uid, false]);
      const bal = await balances(db, uid);
      const accounts = accRows.map((a) => accountDto(a, bal.get(a.id) ?? 0));
      const totals = new Map<string, { currency: string; assetsMinor: number; debtMinor: number }>();
      for (const a of accounts) {
        const t = totals.get(a.currency) ?? { currency: a.currency, assetsMinor: 0, debtMinor: 0 };
        if (a.balanceMinor < 0) t.debtMinor += -a.balanceMinor;
        else t.assetsMinor += a.balanceMinor;
        totals.set(a.currency, t);
      }
      const month = periodRange("monthly", p.today);
      const flows = await db.all<{ kind: string; total: number }>(
        "SELECT kind, SUM(amount_minor) AS total FROM transactions WHERE user_id = ? AND currency = ? AND date >= ? AND date <= ? AND kind IN ('income', 'expense') GROUP BY kind",
        [uid, p.currency, month.start, month.end],
      );
      const incomeMinor = Number(flows.find((f) => f.kind === "income")?.total ?? 0);
      const expenseMinor = Number(flows.find((f) => f.kind === "expense")?.total ?? 0);
      const recent = (await db.all<TxRow>(`${TX_SELECT} WHERE t.user_id = ? ORDER BY t.date DESC, t.created_at DESC LIMIT 6`, [uid])).map(txDto);
      const billRows = await db.all<Record<string, unknown>>(
        "SELECT * FROM bills WHERE user_id = ? AND status IN ('pending', 'scheduled', 'disputed') ORDER BY due_date LIMIT 50",
        [uid],
      );
      const upcomingBills = billRows.slice(0, 5).map((r) => billDto(r, p.today));
      const due30 = billRows
        .filter((r) => String(r.currency).trim() === p.currency && String(r.due_date) <= addDays(p.today, 30) && r.status !== "disputed")
        .reduce((s, r) => s + Number(r.amount_minor), 0);
      const cashLike = accounts.filter((a) => a.currency === p.currency && a.type !== "credit_card").reduce((s, a) => s + a.balanceMinor, 0);
      const goals = await goalList(db, uid, p.today);
      return {
        currency: p.currency,
        today: p.today,
        accounts,
        totals: [...totals.values()],
        month: { start: month.start, end: month.end, incomeMinor, expenseMinor, netMinor: incomeMinor - expenseMinor },
        recent,
        upcomingBills,
        billsDue30Minor: due30,
        // Estimativa: saldo em contas (exceto cartões) na moeda principal − contas a vencer em 30 dias.
        availableAfterBillsMinor: accounts.length ? cashLike - due30 : null,
        goals: goals.slice(0, 3),
        // Total guardado em Meus Sonhos por moeda (já descontado dos saldos das contas).
        goalsSaved: [...goals.reduce((m, g) => m.set(g.currency, (m.get(g.currency) ?? 0) + g.savedMinor), new Map<string, number>())]
          .filter(([, v]) => v > 0)
          .map(([currency, savedMinor]) => ({ currency, savedMinor })),
        budgets: await budgetList(db, uid, p.today),
      };
    },
  },

  /* ----- Contas ----- */
  {
    method: "GET",
    path: "/api/finance/accounts",
    access: "user",
    async handler(ctx) {
      const { db } = ctx.services;
      const uid = ctx.auth!.userId;
      const rows = await db.all<AccountRow>("SELECT * FROM financial_accounts WHERE user_id = ? ORDER BY archived, created_at", [uid]);
      const bal = await balances(db, uid);
      return { accounts: rows.map((a) => accountDto(a, bal.get(a.id) ?? 0)) };
    },
  },
  {
    method: "POST",
    path: "/api/finance/accounts",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      const { db, now } = ctx.services;
      const uid = ctx.auth!.userId;
      const count = Number((await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM financial_accounts WHERE user_id = ?", [uid]))?.n ?? 0);
      if (count >= 200) throw badRequest({ accounts: "limit" });
      const name = txt(b, "name", 60, true)!;
      const type = oneOf(b, "type", ACCOUNT_TYPES);
      if (!isCurrency(b.currency)) throw badRequest({ currency: "invalid" });
      const color = b.color === undefined ? "#10B981" : isHexColor(b.color) ? (b.color as string).toUpperCase() : (() => { throw badRequest({ color: "invalid" }); })();
      const opening = b.openingBalanceMinor === undefined ? 0 : money(b, "openingBalanceMinor", { allowZero: true, allowNegative: true });
      const limit = b.creditLimitMinor === undefined || b.creditLimitMinor === null ? null : money(b, "creditLimitMinor", { allowZero: true });
      const id = newId();
      const iso = now().toISOString();
      await db.run(
        `INSERT INTO financial_accounts (id, user_id, name, type, currency, institution, color, opening_balance_minor, credit_limit_minor, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, uid, name, type, b.currency as string, txt(b, "institution", 80), color, opening, limit, iso, iso],
      );
      const a = await ownAccount(db, uid, id);
      ctx.res.statusCode = 201;
      return { account: accountDto(a, opening) };
    },
  },
  {
    method: "PATCH",
    path: "/api/finance/accounts/:id",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      const { db, now } = ctx.services;
      const uid = ctx.auth!.userId;
      await ownAccount(db, uid, ctx.params.id);
      const set: Record<string, SqlParam> = {};
      if ("name" in b) set.name = txt(b, "name", 60, true);
      if ("type" in b) set.type = oneOf(b, "type", ACCOUNT_TYPES);
      if ("institution" in b) set.institution = txt(b, "institution", 80);
      if ("color" in b) {
        if (!isHexColor(b.color)) throw badRequest({ color: "invalid" });
        set.color = (b.color as string).toUpperCase();
      }
      if ("openingBalanceMinor" in b) set.opening_balance_minor = money(b, "openingBalanceMinor", { allowZero: true, allowNegative: true });
      if ("creditLimitMinor" in b) set.credit_limit_minor = b.creditLimitMinor === null ? null : money(b, "creditLimitMinor", { allowZero: true });
      if ("archived" in b) {
        if (typeof b.archived !== "boolean") throw badRequest({ archived: "invalid" });
        set.archived = b.archived;
      }
      // Moeda não pode mudar depois de criada (evita reinterpretar lançamentos existentes).
      const keys = Object.keys(set);
      if (keys.length) {
        await db.run(`UPDATE financial_accounts SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ? AND user_id = ?`, [
          ...keys.map((k) => set[k]),
          now().toISOString(),
          ctx.params.id,
          uid,
        ]);
      }
      const a = await ownAccount(db, uid, ctx.params.id);
      return { account: accountDto(a, (await balances(db, uid)).get(a.id) ?? 0) };
    },
  },
  {
    method: "DELETE",
    path: "/api/finance/accounts/:id",
    access: "user",
    async handler(ctx) {
      const { db, now } = ctx.services;
      const uid = ctx.auth!.userId;
      await ownAccount(db, uid, ctx.params.id);
      const used = Number(
        (await db.get<{ n: number }>("SELECT (SELECT COUNT(*) FROM transactions WHERE user_id = ? AND (account_id = ? OR transfer_account_id = ?)) + (SELECT COUNT(*) FROM goal_contributions WHERE user_id = ? AND account_id = ?) AS n", [uid, ctx.params.id, ctx.params.id, uid, ctx.params.id]))?.n ?? 0,
      );
      if (used > 0) {
        // Com histórico: arquiva em vez de apagar, para não perder lançamentos.
        await db.run("UPDATE financial_accounts SET archived = ?, updated_at = ? WHERE id = ? AND user_id = ?", [true, now().toISOString(), ctx.params.id, uid]);
        return { ok: true, archived: true };
      }
      await db.run("DELETE FROM financial_accounts WHERE id = ? AND user_id = ?", [ctx.params.id, uid]);
      return { ok: true, archived: false };
    },
  },

  /* ----- Categorias ----- */
  {
    method: "GET",
    path: "/api/finance/categories",
    access: "user",
    async handler(ctx) {
      const rows = await ctx.services.db.all<{ id: string; kind: string; name: string }>(
        "SELECT id, kind, name FROM custom_categories WHERE user_id = ? ORDER BY name",
        [ctx.auth!.userId],
      );
      return { expense: EXPENSE_CATEGORIES, income: INCOME_CATEGORIES, custom: rows.map((r) => ({ id: `custom:${r.id}`, kind: r.kind, name: r.name })) };
    },
  },
  {
    method: "POST",
    path: "/api/finance/categories",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      const kind = oneOf(b, "kind", ["income", "expense"] as const);
      const name = txt(b, "name", 40, true)!;
      const id = newId();
      try {
        await ctx.services.db.run("INSERT INTO custom_categories (id, user_id, kind, name, created_at) VALUES (?, ?, ?, ?, ?)", [
          id,
          ctx.auth!.userId,
          kind,
          name,
          ctx.services.now().toISOString(),
        ]);
      } catch {
        throw new HttpError(409, "VALIDATION", "Category exists", { name: "taken" });
      }
      ctx.res.statusCode = 201;
      return { category: { id: `custom:${id}`, kind, name } };
    },
  },
  {
    method: "DELETE",
    path: "/api/finance/categories/:id",
    access: "user",
    async handler(ctx) {
      const raw = ctx.params.id.replace(/^custom:/, "");
      const r = await ctx.services.db.run("DELETE FROM custom_categories WHERE id = ? AND user_id = ?", [raw, ctx.auth!.userId]);
      if (!r.changes) throw notFound();
      return { ok: true };
    },
  },

  /* ----- Lançamentos ----- */
  {
    method: "GET",
    path: "/api/finance/transactions",
    access: "user",
    async handler(ctx) {
      const { db } = ctx.services;
      const q = ctx.query;
      const where = ["t.user_id = ?"];
      const params: SqlParam[] = [ctx.auth!.userId];
      const acc = q.get("accountId");
      if (acc) {
        where.push("(t.account_id = ? OR t.transfer_account_id = ?)");
        params.push(acc, acc);
      }
      const kind = q.get("kind");
      if (kind) {
        if (!["income", "expense", "transfer"].includes(kind)) throw badRequest({ kind: "invalid" });
        where.push("t.kind = ?");
        params.push(kind);
      }
      const cat = q.get("category");
      if (cat) {
        where.push("t.category = ?");
        params.push(cat.slice(0, 80));
      }
      for (const [k, op] of [["from", ">="], ["to", "<="]] as const) {
        const v = q.get(k);
        if (v) {
          if (!isIsoDate(v)) throw badRequest({ [k]: "invalid" });
          where.push(`t.date ${op} ?`);
          params.push(v);
        }
      }
      const search = (q.get("q") ?? "").trim().toLowerCase().slice(0, 80);
      if (search) {
        where.push("(LOWER(COALESCE(t.description, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(t.notes, '')) LIKE ? ESCAPE '\\')");
        const like = `%${search.replace(/[\\%_]/g, (m) => "\\" + m)}%`;
        params.push(like, like);
      }
      const page = Math.max(1, Math.min(10_000, Number(q.get("page") ?? 1) || 1));
      const size = 30;
      const rows = await db.all<TxRow>(`${TX_SELECT} WHERE ${where.join(" AND ")} ORDER BY t.date DESC, t.created_at DESC LIMIT ? OFFSET ?`, [...params, size + 1, (page - 1) * size]);
      // Totais do filtro (por moeda), sem transferências.
      const totals = await db.all<{ currency: string; kind: string; total: number }>(
        `SELECT t.currency, t.kind, SUM(t.amount_minor) AS total FROM transactions t WHERE ${where.join(" AND ")} AND t.kind <> 'transfer' GROUP BY t.currency, t.kind`,
        params,
      );
      return {
        page,
        hasMore: rows.length > size,
        transactions: rows.slice(0, size).map(txDto),
        totals: totals.map((t) => ({ currency: t.currency.trim(), kind: t.kind, totalMinor: Number(t.total) })),
      };
    },
  },
  {
    method: "POST",
    path: "/api/finance/transactions",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      const { db, now } = ctx.services;
      const uid = ctx.auth!.userId;
      const tx = await parseTx(ctx, b);
      const clientRef = b.clientRef === undefined ? null : txt(b, "clientRef", 80);
      const sourceRef = clientRef ? `client:${clientRef}` : null;
      if (sourceRef) {
        // Idempotência: reenvio do mesmo lançamento (ex.: fila offline) devolve o existente.
        const existing = await db.get<TxRow>(`${TX_SELECT} WHERE t.user_id = ? AND t.source_ref = ?`, [uid, sourceRef]);
        if (existing) return { transaction: txDto(existing), duplicate: true };
      }
      const id = newId();
      const iso = now().toISOString();
      await db.run(
        `INSERT INTO transactions (id, user_id, account_id, kind, amount_minor, currency, date, description, category, transfer_account_id, payment_method, notes, is_business, source, source_ref, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?, ?)`,
        [id, uid, tx.accountId, tx.kind, tx.amount, tx.currency, tx.date, tx.description, tx.category, tx.transferAccountId, tx.paymentMethod, tx.notes, tx.isBusiness, sourceRef, iso, iso],
      );
      if (tx.kind === "expense" && tx.category) await checkBudgets(ctx, db, tx.category, tx.currency);
      ctx.res.statusCode = 201;
      return { transaction: txDto((await db.get<TxRow>(`${TX_SELECT} WHERE t.id = ?`, [id]))!) };
    },
  },
  {
    method: "PATCH",
    path: "/api/finance/transactions/:id",
    access: "user",
    async handler(ctx) {
      const { db, now } = ctx.services;
      const uid = ctx.auth!.userId;
      const current = await db.get<TxRow>("SELECT * FROM transactions WHERE id = ? AND user_id = ?", [ctx.params.id, uid]);
      if (!current) throw notFound();
      const merged = {
        kind: current.kind,
        accountId: current.account_id,
        amountMinor: Number(current.amount_minor),
        date: current.date,
        description: current.description,
        category: current.category,
        transferAccountId: current.transfer_account_id,
        paymentMethod: current.payment_method,
        notes: current.notes,
        isBusiness: toBool(current.is_business),
        ...obj(ctx.body),
      };
      const tx = await parseTx(ctx, merged);
      await db.run(
        `UPDATE transactions SET kind = ?, account_id = ?, amount_minor = ?, currency = ?, date = ?, description = ?, category = ?, transfer_account_id = ?, payment_method = ?, notes = ?, is_business = ?, updated_at = ?
          WHERE id = ? AND user_id = ?`,
        [tx.kind, tx.accountId, tx.amount, tx.currency, tx.date, tx.description, tx.category, tx.transferAccountId, tx.paymentMethod, tx.notes, tx.isBusiness, now().toISOString(), ctx.params.id, uid],
      );
      if (tx.kind === "expense" && tx.category) await checkBudgets(ctx, db, tx.category, tx.currency);
      return { transaction: txDto((await db.get<TxRow>(`${TX_SELECT} WHERE t.id = ?`, [ctx.params.id]))!) };
    },
  },
  {
    method: "DELETE",
    path: "/api/finance/transactions/:id",
    access: "user",
    async handler(ctx) {
      const r = await ctx.services.db.run("DELETE FROM transactions WHERE id = ? AND user_id = ?", [ctx.params.id, ctx.auth!.userId]);
      if (!r.changes) throw notFound();
      return { ok: true };
    },
  },

  /* ----- Orçamentos ----- */
  {
    method: "GET",
    path: "/api/finance/budgets",
    access: "user",
    async handler(ctx) {
      const p = await prefs(ctx);
      return { budgets: await budgetList(ctx.services.db, ctx.auth!.userId, p.today), today: p.today };
    },
  },
  {
    method: "POST",
    path: "/api/finance/budgets",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      const { db, now } = ctx.services;
      const uid = ctx.auth!.userId;
      const category = await validCategory(db, uid, "expense", b.category);
      const period = oneOf(b, "period", BUDGET_PERIODS, "monthly");
      const amount = money(b, "amountMinor");
      if (!isCurrency(b.currency)) throw badRequest({ currency: "invalid" });
      const iso = now().toISOString();
      // Upsert: um orçamento por categoria e período.
      await db.run(
        `INSERT INTO budgets (id, user_id, category, period, amount_minor, currency, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, category, period) DO UPDATE SET amount_minor = excluded.amount_minor, currency = excluded.currency, updated_at = excluded.updated_at`,
        [newId(), uid, category, period, amount, b.currency as string, iso, iso],
      );
      await checkBudgets(ctx, db, category, b.currency as string);
      const p = await prefs(ctx);
      ctx.res.statusCode = 201;
      return { budgets: await budgetList(db, uid, p.today) };
    },
  },
  {
    method: "DELETE",
    path: "/api/finance/budgets/:id",
    access: "user",
    async handler(ctx) {
      const r = await ctx.services.db.run("DELETE FROM budgets WHERE id = ? AND user_id = ?", [ctx.params.id, ctx.auth!.userId]);
      if (!r.changes) throw notFound();
      return { ok: true };
    },
  },

  /* ----- Contas a pagar ----- */
  {
    method: "GET",
    path: "/api/finance/bills",
    access: "user",
    async handler(ctx) {
      const p = await prefs(ctx);
      await billReminders(ctx, p.today, p.language);
      const rows = await ctx.services.db.all<Record<string, unknown>>("SELECT * FROM bills WHERE user_id = ? ORDER BY status = 'paid', due_date", [ctx.auth!.userId]);
      return { bills: rows.map((r) => billDto(r, p.today)), today: p.today };
    },
  },
  {
    method: "POST",
    path: "/api/finance/bills",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      const { db, now } = ctx.services;
      const uid = ctx.auth!.userId;
      if (!isCurrency(b.currency)) throw badRequest({ currency: "invalid" });
      const category = b.category === undefined ? "other" : await validCategory(db, uid, "expense", b.category);
      const link = txt(b, "paymentLink", 500);
      if (link && !/^https:\/\//i.test(link)) throw badRequest({ paymentLink: "https_required" });
      const id = newId();
      const iso = now().toISOString();
      await db.run(
        `INSERT INTO bills (id, user_id, name, amount_minor, currency, due_date, frequency, company, category, status, payment_link, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          uid,
          txt(b, "name", 80, true),
          money(b, "amountMinor"),
          b.currency as string,
          date(b, "dueDate"),
          oneOf(b, "frequency", BILL_FREQUENCIES, "monthly"),
          txt(b, "company", 80),
          category,
          oneOf(b, "status", ["pending", "scheduled", "disputed"] as const, "pending"),
          link,
          txt(b, "notes", 1000),
          iso,
          iso,
        ],
      );
      const p = await prefs(ctx);
      ctx.res.statusCode = 201;
      return { bill: billDto((await db.get<Record<string, unknown>>("SELECT * FROM bills WHERE id = ?", [id]))!, p.today) };
    },
  },
  {
    method: "PATCH",
    path: "/api/finance/bills/:id",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      const { db, now } = ctx.services;
      const uid = ctx.auth!.userId;
      const cur = await db.get("SELECT id FROM bills WHERE id = ? AND user_id = ?", [ctx.params.id, uid]);
      if (!cur) throw notFound();
      const set: Record<string, SqlParam> = {};
      if ("name" in b) set.name = txt(b, "name", 80, true);
      if ("amountMinor" in b) set.amount_minor = money(b, "amountMinor");
      if ("dueDate" in b) set.due_date = date(b, "dueDate");
      if ("frequency" in b) set.frequency = oneOf(b, "frequency", BILL_FREQUENCIES);
      if ("company" in b) set.company = txt(b, "company", 80);
      if ("category" in b) set.category = await validCategory(db, uid, "expense", b.category);
      if ("status" in b) set.status = oneOf(b, "status", BILL_STATUSES);
      if ("notes" in b) set.notes = txt(b, "notes", 1000);
      if ("paymentLink" in b) {
        const link = txt(b, "paymentLink", 500);
        if (link && !/^https:\/\//i.test(link)) throw badRequest({ paymentLink: "https_required" });
        set.payment_link = link;
      }
      const keys = Object.keys(set);
      if (keys.length) {
        await db.run(`UPDATE bills SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ? AND user_id = ?`, [...keys.map((k) => set[k]), now().toISOString(), ctx.params.id, uid]);
      }
      const p = await prefs(ctx);
      return { bill: billDto((await db.get<Record<string, unknown>>("SELECT * FROM bills WHERE id = ?", [ctx.params.id]))!, p.today) };
    },
  },
  {
    method: "DELETE",
    path: "/api/finance/bills/:id",
    access: "user",
    async handler(ctx) {
      const r = await ctx.services.db.run("DELETE FROM bills WHERE id = ? AND user_id = ?", [ctx.params.id, ctx.auth!.userId]);
      if (!r.changes) throw notFound();
      return { ok: true };
    },
  },
  {
    method: "POST",
    path: "/api/finance/bills/:id/pay",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      const { db, now } = ctx.services;
      const uid = ctx.auth!.userId;
      const p = await prefs(ctx);
      const bill = await db.get<Record<string, unknown>>("SELECT * FROM bills WHERE id = ? AND user_id = ?", [ctx.params.id, uid]);
      if (!bill) throw notFound();
      if (bill.status === "paid") throw new HttpError(409, "VALIDATION", "Already paid", { status: "paid" });
      const account = await ownAccount(db, uid, b.accountId);
      if (account.currency.trim() !== String(bill.currency).trim()) throw badRequest({ accountId: "currency_mismatch" });
      const paidOn = date(b, "date", p.today);
      const amount = b.amountMinor === undefined ? Number(bill.amount_minor) : money(b, "amountMinor");
      const dueDate = String(bill.due_date);
      const iso = now().toISOString();
      const txId = newId();
      await db.transaction(async (tx) => {
        // source_ref único por vencimento: marcar como paga duas vezes nunca duplica a despesa.
        const ins = await tx.run(
          `INSERT INTO transactions (id, user_id, account_id, kind, amount_minor, currency, date, description, category, source, source_ref, created_at, updated_at)
           VALUES (?, ?, ?, 'expense', ?, ?, ?, ?, ?, 'bill', ?, ?, ?) ON CONFLICT (user_id, source_ref) DO NOTHING`,
          [txId, uid, account.id, amount, account.currency.trim(), paidOn, String(bill.name), String(bill.category), `bill:${bill.id}:${dueDate}`, iso, iso],
        );
        if (ins.changes === 0) throw new HttpError(409, "VALIDATION", "Already paid for this due date", { status: "paid" });
        const freq = String(bill.frequency) as BillFrequency;
        if (freq === "once") {
          await tx.run("UPDATE bills SET status = 'paid', last_paid_at = ?, updated_at = ? WHERE id = ?", [iso, iso, bill.id as string]);
        } else {
          await tx.run("UPDATE bills SET status = 'pending', due_date = ?, last_paid_at = ?, updated_at = ? WHERE id = ?", [advanceDate(dueDate, freq), iso, iso, bill.id as string]);
        }
      });
      await checkBudgets(ctx, db, String(bill.category), account.currency.trim());
      return {
        bill: billDto((await db.get<Record<string, unknown>>("SELECT * FROM bills WHERE id = ?", [bill.id as string]))!, p.today),
        transaction: txDto((await db.get<TxRow>(`${TX_SELECT} WHERE t.id = ?`, [txId]))!),
      };
    },
  },

  /* ----- Objetivos (Meus Sonhos) ----- */
  {
    method: "GET",
    path: "/api/finance/goals",
    access: "user",
    async handler(ctx) {
      const p = await prefs(ctx);
      const goals = await goalList(ctx.services.db, ctx.auth!.userId, p.today);
      const contributions = await ctx.services.db.all<Record<string, unknown>>(
        "SELECT id, goal_id, amount_minor, date, note FROM goal_contributions WHERE user_id = ? ORDER BY date DESC, created_at DESC LIMIT 200",
        [ctx.auth!.userId],
      );
      return {
        goals,
        contributions: contributions.map((c) => ({ id: c.id, goalId: c.goal_id, amountMinor: Number(c.amount_minor), date: c.date, note: c.note })),
        today: p.today,
      };
    },
  },
  {
    method: "POST",
    path: "/api/finance/goals",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      const { db, now } = ctx.services;
      if (!isCurrency(b.currency)) throw badRequest({ currency: "invalid" });
      const deadline = b.deadline === undefined || b.deadline === null || b.deadline === "" ? null : date(b, "deadline");
      const id = newId();
      const iso = now().toISOString();
      await db.run(
        "INSERT INTO goals (id, user_id, name, icon, target_minor, currency, deadline, priority, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [id, ctx.auth!.userId, txt(b, "name", 80, true), oneOf(b, "icon", ["star", "home", "car", "plane", "briefcase", "heart", "shield", "piggy", "monitor", "users"] as const, "star"), money(b, "targetMinor"), b.currency as string, deadline, oneOf(b, "priority", GOAL_PRIORITIES, "medium"), iso, iso],
      );
      const p = await prefs(ctx);
      ctx.res.statusCode = 201;
      return { goal: (await goalList(db, ctx.auth!.userId, p.today)).find((g) => g.id === id) };
    },
  },
  {
    method: "PATCH",
    path: "/api/finance/goals/:id",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      const { db, now } = ctx.services;
      const uid = ctx.auth!.userId;
      if (!(await db.get("SELECT id FROM goals WHERE id = ? AND user_id = ?", [ctx.params.id, uid]))) throw notFound();
      const set: Record<string, SqlParam> = {};
      if ("name" in b) set.name = txt(b, "name", 80, true);
      if ("targetMinor" in b) set.target_minor = money(b, "targetMinor");
      if ("deadline" in b) set.deadline = b.deadline === null || b.deadline === "" ? null : date(b, "deadline");
      if ("priority" in b) set.priority = oneOf(b, "priority", GOAL_PRIORITIES);
      const keys = Object.keys(set);
      if (keys.length) await db.run(`UPDATE goals SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ? AND user_id = ?`, [...keys.map((k) => set[k]), now().toISOString(), ctx.params.id, uid]);
      const p = await prefs(ctx);
      return { goal: (await goalList(db, uid, p.today)).find((g) => g.id === ctx.params.id) };
    },
  },
  {
    method: "DELETE",
    path: "/api/finance/goals/:id",
    access: "user",
    async handler(ctx) {
      const r = await ctx.services.db.run("DELETE FROM goals WHERE id = ? AND user_id = ?", [ctx.params.id, ctx.auth!.userId]);
      if (!r.changes) throw notFound();
      return { ok: true };
    },
  },
  {
    method: "POST",
    path: "/api/finance/goals/:id/contributions",
    access: "user",
    async handler(ctx) {
      const b = obj(ctx.body);
      const { db, now } = ctx.services;
      const uid = ctx.auth!.userId;
      const p = await prefs(ctx);
      const goal = await db.get<{ id: string; name: string; target_minor: number; currency: string; completed_at: string | null }>(
        "SELECT id, name, target_minor, currency, completed_at FROM goals WHERE id = ? AND user_id = ?",
        [ctx.params.id, uid],
      );
      if (!goal) throw notFound();
      const amount = money(b, "amountMinor", { allowNegative: true });
      const saved = Number((await db.get<{ s: number }>("SELECT COALESCE(SUM(amount_minor), 0) AS s FROM goal_contributions WHERE goal_id = ?", [goal.id]))?.s ?? 0);
      if (saved + amount < 0) throw badRequest({ amountMinor: "below_zero" });
      // Conta de onde o dinheiro sai (ou para onde volta). Opcional: sem conta, é só planejamento.
      let accountId: string | null = null;
      if (b.accountId !== undefined && b.accountId !== null && b.accountId !== "") {
        const acc = await ownAccount(db, uid, b.accountId);
        if (toBool(acc.archived) || acc.currency.trim() !== String(goal.currency).trim()) throw badRequest({ accountId: "invalid" });
        accountId = acc.id;
        if (amount > 0 && ((await balances(db, uid)).get(acc.id) ?? 0) < amount) throw badRequest({ amountMinor: "insufficient" });
      }
      await db.run("INSERT INTO goal_contributions (id, goal_id, user_id, account_id, amount_minor, date, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [
        newId(),
        goal.id,
        uid,
        accountId,
        amount,
        date(b, "date", p.today),
        txt(b, "note", 200),
        now().toISOString(),
      ]);
      const newSaved = saved + amount;
      if (newSaved >= Number(goal.target_minor) && !goal.completed_at) {
        await db.run("UPDATE goals SET completed_at = ? WHERE id = ?", [now().toISOString(), goal.id]);
        await notify(db, uid, { category: "finance", priority: "high", titleKey: "notif.goalReached.title", bodyKey: "notif.goalReached.body", params: { name: goal.name }, link: "/finance/goals", dedupeKey: `goal:${goal.id}:reached` }, now());
      } else if (newSaved < Number(goal.target_minor) && goal.completed_at) {
        await db.run("UPDATE goals SET completed_at = NULL WHERE id = ?", [goal.id]);
      }
      ctx.res.statusCode = 201;
      return { goal: (await goalList(db, uid, p.today)).find((g) => g.id === goal.id) };
    },
  },
];

/* ------------------------------------------------------------ listas compostas */

function billDto(r: Record<string, unknown>, today: string) {
  const due = String(r.due_date);
  const status = String(r.status);
  return {
    id: r.id,
    name: r.name,
    amountMinor: Number(r.amount_minor),
    currency: String(r.currency).trim(),
    dueDate: due,
    frequency: r.frequency,
    company: r.company ?? null,
    category: r.category,
    status,
    overdue: status !== "paid" && due < today,
    daysUntilDue: Math.round((Date.parse(due + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / 86_400_000),
    paymentLink: r.payment_link ?? null,
    notes: r.notes ?? null,
    lastPaidAt: r.last_paid_at ?? null,
  };
}

async function budgetList(db: Db, uid: string, today: string) {
  const rows = await db.all<{ id: string; category: string; period: "monthly" | "weekly"; amount_minor: number; currency: string }>(
    "SELECT id, category, period, amount_minor, currency FROM budgets WHERE user_id = ? ORDER BY category",
    [uid],
  );
  const out = [];
  for (const b of rows) {
    const range = periodRange(b.period, today);
    const spent = Number(
      (await db.get<{ s: number }>(
        "SELECT COALESCE(SUM(amount_minor), 0) AS s FROM transactions WHERE user_id = ? AND kind = 'expense' AND category = ? AND currency = ? AND date >= ? AND date <= ?",
        [uid, b.category, b.currency.trim(), range.start, range.end],
      ))?.s ?? 0,
    );
    const limit = Number(b.amount_minor);
    const totalDays = Math.round((Date.parse(range.end) - Date.parse(range.start)) / 86_400_000) + 1;
    const elapsed = Math.round((Date.parse(today) - Date.parse(range.start)) / 86_400_000) + 1;
    out.push({
      id: b.id,
      category: b.category,
      period: b.period,
      currency: b.currency.trim(),
      limitMinor: limit,
      spentMinor: spent,
      remainingMinor: limit - spent,
      percent: Math.round((spent / limit) * 1000) / 10,
      // Estimativa linear até o fim do período (sinalizada como estimativa na interface).
      projectedMinor: elapsed > 0 ? Math.round((spent / elapsed) * totalDays) : spent,
      periodStart: range.start,
      periodEnd: range.end,
    });
  }
  return out;
}

async function goalList(db: Db, uid: string, today: string) {
  const rows = await db.all<Record<string, unknown>>(
    `SELECT g.*, COALESCE((SELECT SUM(c.amount_minor) FROM goal_contributions c WHERE c.goal_id = g.id), 0) AS saved
       FROM goals g WHERE g.user_id = ? ORDER BY g.completed_at IS NOT NULL, g.created_at`,
    [uid],
  );
  return rows.map((g) => {
    const target = Number(g.target_minor);
    const saved = Number(g.saved);
    const deadline = (g.deadline as string | null) ?? null;
    return {
      id: g.id as string,
      name: g.name as string,
      icon: g.icon as string,
      targetMinor: target,
      savedMinor: saved,
      currency: String(g.currency).trim(),
      deadline,
      priority: g.priority as string,
      percent: Math.min(100, Math.round((saved / target) * 1000) / 10),
      monthlyNeededMinor: monthlyNeeded(target, saved, today, deadline),
      completedAt: (g.completed_at as string | null) ?? null,
    };
  });
}
