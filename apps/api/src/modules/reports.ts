/**
 * Etapa 2 (parte 2) — Relatórios.
 *  - Período calculado no servidor no fuso da pessoa: este mês, mês passado, 3 ou 12 meses.
 *  - Transferências entre contas próprias não entram (não são receita nem despesa).
 *  - Exportação em CSV (abre no Excel, Numbers e Google Sheets); PDF é gerado pelo navegador (imprimir).
 */
import type { Ctx, Route } from "../http/core.ts";
import { FileResponse, badRequest } from "../http/core.ts";
import { isCurrency, translate } from "@onoobi/shared";
import type { TranslationKey } from "@onoobi/shared";
import { prefs } from "./finance.ts";

export const REPORT_PERIODS = ["month", "lastMonth", "3m", "12m"] as const;
type Period = (typeof REPORT_PERIODS)[number];

function monthStart(today: string, back: number): string {
  const [y, m] = today.split("-").map(Number);
  const total = y * 12 + (m - 1) - back;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}-01`;
}
function monthEnd(start: string): string {
  const [y, m] = start.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${start.slice(0, 7)}-${String(last).padStart(2, "0")}`;
}

export function reportRange(period: Period, today: string): { from: string; to: string } {
  if (period === "month") return { from: monthStart(today, 0), to: monthEnd(monthStart(today, 0)) };
  if (period === "lastMonth") {
    const s = monthStart(today, 1);
    return { from: s, to: monthEnd(s) };
  }
  return { from: monthStart(today, period === "3m" ? 2 : 11), to: monthEnd(monthStart(today, 0)) };
}

async function params(ctx: Ctx) {
  const p = await prefs(ctx);
  const raw = ctx.query.get("period") ?? "month";
  if (!(REPORT_PERIODS as readonly string[]).includes(raw)) throw badRequest({ period: "invalid" });
  const period = raw as Period;
  const currency = (ctx.query.get("currency") ?? p.currency).toUpperCase();
  if (!isCurrency(currency)) throw badRequest({ currency: "invalid" });
  return { p, period, currency, ...reportRange(period, p.today) };
}

export const reportRoutes: Route[] = [
  {
    method: "GET",
    path: "/api/finance/reports",
    access: "user",
    async handler(ctx) {
      const { db } = ctx.services;
      const uid = ctx.auth!.userId;
      const { period, currency, from, to } = await params(ctx);
      const base = "FROM transactions WHERE user_id = ? AND currency = ? AND date >= ? AND date <= ? AND kind IN ('income', 'expense')";
      const args = [uid, currency, from, to];
      const totals = await db.all<{ kind: string; total: number; n: number }>(`SELECT kind, SUM(amount_minor) AS total, COUNT(*) AS n ${base} GROUP BY kind`, args);
      const income = Number(totals.find((x) => x.kind === "income")?.total ?? 0);
      const expense = Number(totals.find((x) => x.kind === "expense")?.total ?? 0);
      const byCategory = await db.all<{ category: string; total: number; n: number }>(
        `SELECT COALESCE(category, 'other') AS category, SUM(amount_minor) AS total, COUNT(*) AS n ${base} AND kind = 'expense' GROUP BY COALESCE(category, 'other') ORDER BY total DESC`,
        args,
      );
      const byIncome = await db.all<{ category: string; total: number }>(
        `SELECT COALESCE(category, 'otherIncome') AS category, SUM(amount_minor) AS total ${base} AND kind = 'income' GROUP BY COALESCE(category, 'otherIncome') ORDER BY total DESC`,
        args,
      );
      const byMonthRows = await db.all<{ month: string; kind: string; total: number }>(
        `SELECT SUBSTR(date, 1, 7) AS month, kind, SUM(amount_minor) AS total ${base} GROUP BY SUBSTR(date, 1, 7), kind`,
        args,
      );
      // Todos os meses do período aparecem, mesmo sem movimento.
      const months: { month: string; incomeMinor: number; expenseMinor: number }[] = [];
      for (let m = from.slice(0, 7); m <= to.slice(0, 7); ) {
        months.push({
          month: m,
          incomeMinor: Number(byMonthRows.find((r) => r.month === m && r.kind === "income")?.total ?? 0),
          expenseMinor: Number(byMonthRows.find((r) => r.month === m && r.kind === "expense")?.total ?? 0),
        });
        const [y, mo] = m.split("-").map(Number);
        m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
      }
      const top = await db.all<Record<string, unknown>>(
        `SELECT id, date, description, category, amount_minor ${base} AND kind = 'expense' ORDER BY amount_minor DESC, date DESC LIMIT 5`,
        args,
      );
      const currencies = await db.all<{ currency: string }>("SELECT DISTINCT currency FROM transactions WHERE user_id = ?", [uid]);
      return {
        period,
        from,
        to,
        currency,
        currencies: currencies.map((c) => c.currency.trim()),
        incomeMinor: income,
        expenseMinor: expense,
        netMinor: income - expense,
        count: totals.reduce((s, x) => s + Number(x.n), 0),
        byCategory: byCategory.map((r) => ({ category: r.category, totalMinor: Number(r.total), count: Number(r.n), percent: expense > 0 ? Math.round((Number(r.total) / expense) * 1000) / 10 : 0 })),
        byIncome: byIncome.map((r) => ({ category: r.category, totalMinor: Number(r.total) })),
        byMonth: months,
        topExpenses: top.map((r) => ({ id: String(r.id), date: String(r.date), description: (r.description as string | null) ?? null, category: (r.category as string | null) ?? null, amountMinor: Number(r.amount_minor) })),
      };
    },
  },
  {
    method: "GET",
    path: "/api/finance/reports/export",
    access: "user",
    async handler(ctx) {
      const { db } = ctx.services;
      const uid = ctx.auth!.userId;
      const { p, currency, from, to } = await params(ctx);
      const lang = p.language;
      const tr = (k: string) => translate(lang, k as TranslationKey);
      const custom = new Map(
        (await db.all<{ id: string; name: string }>("SELECT id, name FROM custom_categories WHERE user_id = ?", [uid])).map((c) => [c.id, c.name]),
      );
      const rows = await db.all<Record<string, unknown>>(
        `SELECT t.date, t.kind, t.amount_minor, t.currency, t.description, t.category, t.payment_method, a.name AS account_name, ta.name AS to_name
         FROM transactions t JOIN financial_accounts a ON a.id = t.account_id LEFT JOIN financial_accounts ta ON ta.id = t.transfer_account_id
         WHERE t.user_id = ? AND t.currency = ? AND t.date >= ? AND t.date <= ? ORDER BY t.date ASC, t.created_at ASC`,
        [uid, currency, from, to],
      );
      // Proteção contra injeção de fórmulas ao abrir no Excel: valores que começam com = + - @ ganham apóstrofo.
      const cell = (v: unknown) => {
        let s = v === null || v === undefined ? "" : String(v);
        // Números (valores) passam direto; textos perigosos ganham apóstrofo.
        if (!/^-?\d+(\.\d+)?$/.test(s) && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
        return `"${s.replace(/"/g, '""')}"`;
      };
      const catName = (c: unknown) => (typeof c !== "string" || !c ? "" : c.startsWith("custom:") ? (custom.get(c) ?? "") : tr(`cat.${c}`));
      const header = [tr("tx.date"), tr("acc.type"), tr("tx.account"), tr("tx.category"), tr("tx.description"), tr("tx.amount"), tr("field.currency"), tr("tx.paymentMethod")];
      const lines = [header.map(cell).join(",")];
      for (const r of rows) {
        const kind = String(r.kind);
        const amount = Number(r.amount_minor) / 100;
        lines.push(
          [
            r.date,
            tr(`tx.kind.${kind}`),
            kind === "transfer" ? `${r.account_name} → ${r.to_name}` : r.account_name,
            kind === "transfer" ? "" : catName(r.category),
            r.description,
            (kind === "expense" ? -amount : amount).toFixed(2),
            String(r.currency).trim(),
            r.payment_method ? tr(`payment.${r.payment_method}`) : "",
          ]
            .map(cell)
            .join(","),
        );
      }
      // BOM UTF-8 para o Excel reconhecer acentos.
      return new FileResponse(`onubi-life-${from}-${to}.csv`, "text/csv; charset=utf-8", "﻿" + lines.join("\r\n") + "\r\n");
    },
  },
];
