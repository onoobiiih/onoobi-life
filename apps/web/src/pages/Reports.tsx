/** Etapa 2 (parte 2): Relatórios — para onde foi o dinheiro, mês a mês, maiores gastos e exportação. */
import { useEffect, useState } from "react";
import { Icon } from "../icons.tsx";
import { useApp } from "../store.tsx";
import { get } from "../api.ts";
import { Segmented, SelectField, Spinner, EmptyState } from "../components/ui.tsx";
import { CATEGORY_ICONS } from "@onoobi/shared";
import type { TranslationKey } from "@onoobi/shared";
import { PageHead, useMoney, useCategories } from "./Finance.tsx";

type Period = "month" | "lastMonth" | "3m" | "12m";
interface Report {
  period: Period;
  from: string;
  to: string;
  currency: string;
  currencies: string[];
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
  count: number;
  byCategory: { category: string; totalMinor: number; count: number; percent: number }[];
  byIncome: { category: string; totalMinor: number }[];
  byMonth: { month: string; incomeMinor: number; expenseMinor: number }[];
  topExpenses: { id: string; date: string; description: string | null; category: string | null; amountMinor: number }[];
}

export function ReportsPage() {
  const { t, me, language } = useApp();
  const money = useMoney();
  const cats = useCategories();
  const [period, setPeriod] = useState<Period>("month");
  const [currency, setCurrency] = useState(me!.preferences.currency);
  const [r, setR] = useState<Report | null>(null);
  useEffect(() => {
    setR(null);
    get<Report>(`/api/finance/reports?period=${period}&currency=${encodeURIComponent(currency)}`).then(setR).catch(() => undefined);
  }, [period, currency]);

  const fmtDate = (d: string) => new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(new Date(d + "T12:00:00Z"));
  const fmtMonth = (m: string, long = false) => new Intl.DateTimeFormat(language, { month: long ? "long" : "short", year: long ? "numeric" : undefined }).format(new Date(m + "-15T12:00:00Z"));
  const maxMonth = r ? Math.max(1, ...r.byMonth.map((m) => Math.max(m.incomeMinor, m.expenseMinor))) : 1;

  return (
    <div className="rise report-page">
      <PageHead
        title={t("module.reports")}
        hint={t("simple.hint.reports")}
        action={
          r && r.count > 0 ? (
            <>
              <a className="btn primary" href={`/api/finance/reports/export?period=${period}&currency=${encodeURIComponent(currency)}`} download>
                <Icon name="download" size={16} /> {t("rep.download")}
              </a>
              <button className="btn outline" onClick={() => window.print()}>
                <Icon name="copy" size={16} /> {t("rep.pdf")}
              </button>
            </>
          ) : undefined
        }
      />
      <div className="stack">
        <div className="no-print">
          <Segmented<Period>
            label={t("rep.period")}
            value={period}
            onChange={setPeriod}
            options={(["month", "lastMonth", "3m", "12m"] as const).map((p) => ({ value: p, label: t(`rep.period.${p}` as TranslationKey) }))}
          />
        </div>
        {r && r.currencies.length > 1 && (
          <div className="no-print" style={{ maxWidth: 220 }}>
            <SelectField label={t("rep.currency")} value={currency} onChange={(e) => setCurrency(e.target.value)} options={r.currencies.map((c) => ({ value: c, label: c }))} />
          </div>
        )}
        {!r ? (
          <Spinner />
        ) : (
          <>
            <p className="tiny faint">
              {fmtDate(r.from)} – {fmtDate(r.to)} · {r.currency}
            </p>
            <div className="fin-month three">
              <div>
                <span className="small muted">{t("rep.in")}</span>
                <strong style={{ color: "var(--accent)" }}>{money(r.incomeMinor, r.currency)}</strong>
              </div>
              <div>
                <span className="small muted">{t("rep.out")}</span>
                <strong>{money(r.expenseMinor, r.currency)}</strong>
              </div>
              <div>
                <span className="small muted">{r.netMinor >= 0 ? t("rep.left") : t("rep.short")}</span>
                <strong style={{ color: r.netMinor >= 0 ? "var(--accent)" : "var(--danger)" }}>{money(Math.abs(r.netMinor), r.currency)}</strong>
              </div>
            </div>
            {r.count === 0 ? (
              <div className="card">
                <EmptyState icon="chart" title={t("rep.empty")} />
              </div>
            ) : (
              <>
                {r.byCategory.length > 0 && (
                  <section className="card stack">
                    <h3>{t("rep.whereWent")}</h3>
                    <div className="stack tight">
                      {r.byCategory.map((c) => (
                        <div key={c.category} className="bar-row">
                          <div className="row between small">
                            <span className="row" style={{ gap: 8 }}>
                              <Icon name={CATEGORY_ICONS[c.category] ?? "list"} size={16} /> {cats.label(c.category)}
                            </span>
                            <strong>{money(c.totalMinor, r.currency)}</strong>
                          </div>
                          <div className="progress" title={t("rep.ofExpenses", { percent: c.percent })}>
                            <span style={{ width: `${Math.max(2, c.percent)}%` }} />
                          </div>
                          <span className="tiny faint">{t("rep.ofExpenses", { percent: c.percent.toLocaleString(language) })}</span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
                {r.byMonth.length > 1 && (
                  <section className="card stack">
                    <h3>{t("rep.monthly")}</h3>
                    <div className="month-chart" role="img" aria-label={t("rep.monthly")}>
                      {r.byMonth.map((m) => (
                        <div key={m.month} className="month-col" title={`${fmtMonth(m.month, true)}: +${money(m.incomeMinor, r.currency)} / −${money(m.expenseMinor, r.currency)}`}>
                          <div className="month-bars">
                            <span className="in" style={{ height: `${(m.incomeMinor / maxMonth) * 100}%` }} />
                            <span className="out" style={{ height: `${(m.expenseMinor / maxMonth) * 100}%` }} />
                          </div>
                          <span className="tiny faint">{fmtMonth(m.month)}</span>
                        </div>
                      ))}
                    </div>
                    <div className="row small" style={{ gap: 16 }}>
                      <span className="row" style={{ gap: 6 }}><span className="legend in" /> {t("rep.in")}</span>
                      <span className="row" style={{ gap: 6 }}><span className="legend out" /> {t("rep.out")}</span>
                    </div>
                    <div className="list">
                      {[...r.byMonth].reverse().filter((m) => m.incomeMinor > 0 || m.expenseMinor > 0).map((m) => (
                        <div key={m.month} className="list-item small">
                          <span className="grow">{fmtMonth(m.month, true)}</span>
                          <span style={{ color: "var(--accent)" }}>+{money(m.incomeMinor, r.currency)}</span>
                          <span>−{money(m.expenseMinor, r.currency)}</span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
                {r.topExpenses.length > 0 && (
                  <section className="card stack tight">
                    <h3>{t("rep.top")}</h3>
                    <div className="list">
                      {r.topExpenses.map((x) => (
                        <div key={x.id} className="list-item">
                          <span className="card-icon"><Icon name={CATEGORY_ICONS[x.category ?? ""] ?? "list"} size={16} /></span>
                          <span className="grow">
                            <span style={{ display: "block", fontWeight: 650 }}>{x.description || cats.label(x.category)}</span>
                            <span className="tiny faint">{cats.label(x.category)} · {fmtDate(x.date)}</span>
                          </span>
                          <strong>{money(x.amountMinor, r.currency)}</strong>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
                {r.byIncome.length > 0 && (
                  <section className="card stack tight">
                    <h3>{t("rep.incomeFrom")}</h3>
                    <div className="list">
                      {r.byIncome.map((c) => (
                        <div key={c.category} className="list-item small">
                          <span className="grow">{cats.label(c.category)}</span>
                          <strong style={{ color: "var(--accent)" }}>{money(c.totalMinor, r.currency)}</strong>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
                <p className="tiny faint">{t("rep.transfersNote")} {t("rep.pdfHint")}</p>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
