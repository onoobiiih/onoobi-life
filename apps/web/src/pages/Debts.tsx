/** Etapa 2 (parte 2): Dívidas e crédito — cadastro, pagamentos, plano para quitar e score. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "../icons.tsx";
import { useApp } from "../store.tsx";
import { get, post, patch, del } from "../api.ts";
import { Sheet, TextField, SelectField, Segmented, Spinner, EmptyState, useSubmit } from "../components/ui.tsx";
import { DEBT_KINDS, parseMoney, simulatePayoff } from "@onoobi/shared";
import type { TranslationKey, PayoffStrategy } from "@onoobi/shared";
import { PageHead, MoreOptions, MoneyField, confirmDelete, inputFromMinor, useMoney, useAccounts } from "./Finance.tsx";

interface Debt {
  id: string;
  name: string;
  kind: string;
  creditor: string | null;
  currency: string;
  balanceMinor: number;
  paidMinor: number;
  remainingMinor: number;
  percentPaid: number;
  aprBp: number;
  minPaymentMinor: number;
  dueDay: number | null;
  notes: string | null;
  paidOff: boolean;
  payments: { id: string; amountMinor: number; date: string; fromAccount: boolean }[];
}
interface Score {
  id: string;
  score: number;
  date: string;
  source: string | null;
}

const DEBT_ICONS: Record<string, string> = {
  credit_card: "wallet",
  personal_loan: "bank",
  auto_loan: "car",
  mortgage: "home",
  student_loan: "briefcase",
  medical: "heart",
  family: "users",
  other: "trendingDown",
};

/** "24,99" → 2499 pontos-base. */
function parsePercentBp(v: string): number | null {
  const s = v.trim().replace("%", "").replace(",", ".");
  if (!s) return 0;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || n > 1000) return null;
  return Math.round(n * 100);
}

function DebtSheet({ initial, onClose, onSaved }: { initial: Debt | null; onClose(): void; onSaved(): void }) {
  const { t, me, toast } = useApp();
  const [name, setName] = useState(initial?.name ?? "");
  const [kind, setKind] = useState(initial?.kind ?? "credit_card");
  const [creditor, setCreditor] = useState(initial?.creditor ?? "");
  const currency = initial?.currency ?? me!.preferences.currency;
  const [balance, setBalance] = useState(initial ? inputFromMinor(initial.balanceMinor) : "");
  const [apr, setApr] = useState(initial ? String(initial.aprBp / 100) : "");
  const [min, setMin] = useState(initial ? inputFromMinor(initial.minPaymentMinor) : "");
  const [dueDay, setDueDay] = useState(initial?.dueDay ? String(initial.dueDay) : "");
  const balanceMinor = parseMoney(balance, currency);
  const minMinor = min.trim() ? parseMoney(min, currency) : 0;
  const aprBp = parsePercentBp(apr);
  const day = dueDay.trim() ? Number(dueDay) : null;
  const dayOk = day === null || (Number.isInteger(day) && day >= 1 && day <= 31);
  const save = useSubmit(
    () => {
      const body = { name, kind, creditor: creditor || null, balanceMinor, aprBp, minPaymentMinor: minMinor, dueDay: day };
      return initial ? patch(`/api/finance/debts/${initial.id}`, body) : post("/api/finance/debts", { ...body, currency });
    },
    {
      onSuccess() {
        toast(t("common.saved"));
        onSaved();
        onClose();
      },
    },
  );
  const remove = useSubmit(() => del(`/api/finance/debts/${initial!.id}`), {
    onSuccess() {
      onSaved();
      onClose();
    },
  });
  return (
    <Sheet open onClose={onClose} title={initial ? t("debt.edit") : t("debt.new")}>
      <form className="stack" style={{ marginTop: 12 }} onSubmit={save.submit}>
        <TextField label={t("debt.name")} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} required placeholder="Visa, Financiamento do carro…" />
        <SelectField label={t("debt.kind")} value={kind} onChange={(e) => setKind(e.target.value)} options={DEBT_KINDS.map((k) => ({ value: k, label: t(`debtKind.${k}` as TranslationKey) }))} />
        <MoneyField label={t("debt.balance")} value={balance} onChange={setBalance} currency={currency} />
        <TextField label={t("debt.apr")} inputMode="decimal" value={apr} onChange={(e) => setApr(e.target.value)} placeholder="24,99" hint={t("debt.aprHint")} error={aprBp === null ? t("tx.amountInvalid") : null} />
        <MoneyField label={t("debt.min")} value={min} onChange={setMin} currency={currency} required={false} />
        <MoreOptions>
          <TextField label={t("debt.creditor")} value={creditor} maxLength={80} onChange={(e) => setCreditor(e.target.value)} />
          <TextField label={t("debt.dueDay")} inputMode="numeric" value={dueDay} onChange={(e) => setDueDay(e.target.value)} placeholder="10" error={dayOk ? null : t("tx.amountInvalid")} />
        </MoreOptions>
        <div className="row between">
          {initial ? (
            <button type="button" className="btn ghost" style={{ color: "var(--danger)" }} onClick={() => confirmDelete(t) && remove.submit()}>
              <Icon name="trash" size={16} /> {t("common.delete")}
            </button>
          ) : (
            <span />
          )}
          <button className="btn primary" disabled={save.busy || !name.trim() || balanceMinor === null || balanceMinor <= 0 || aprBp === null || minMinor === null || minMinor < 0 || !dayOk}>
            {t("common.save")}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

function PaySheet({ debt, onClose, onSaved }: { debt: Debt; onClose(): void; onSaved(): void }) {
  const { t, toast } = useApp();
  const money = useMoney();
  const { accounts } = useAccounts();
  const usable = (accounts ?? []).filter((a) => !a.archived && a.currency === debt.currency);
  const [amount, setAmount] = useState(debt.minPaymentMinor > 0 ? inputFromMinor(Math.min(debt.minPaymentMinor, debt.remainingMinor)) : "");
  const [accountId, setAccountId] = useState<string>("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  useEffect(() => {
    if (accounts && accountId === "" && usable.length) setAccountId(usable[0].id);
  }, [accounts, usable, accountId]);
  const minor = parseMoney(amount, debt.currency);
  const tooMuch = minor !== null && minor > debt.remainingMinor;
  const pay = useSubmit(() => post(`/api/finance/debts/${debt.id}/payments`, { amountMinor: minor, date, accountId: accountId === "none" ? null : accountId || null }), {
    onSuccess() {
      toast(t("common.saved"));
      onSaved();
      onClose();
    },
  });
  return (
    <Sheet open onClose={onClose} title={`${t("debt.pay")}: ${debt.name}`}>
      <form className="stack" style={{ marginTop: 12 }} onSubmit={pay.submit}>
        <p className="small muted">{t("debt.remaining", { amount: money(debt.remainingMinor, debt.currency) })}</p>
        <MoneyField label={t("tx.amount")} value={amount} onChange={setAmount} currency={debt.currency} />
        {tooMuch && <p className="small" style={{ color: "var(--danger)" }}>{t("debt.aboveRemaining")}</p>}
        <SelectField
          label={t("debt.payFrom")}
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
          options={[...usable.map((a) => ({ value: a.id, label: `${a.name} · ${money(a.balanceMinor, a.currency)}` })), { value: "none", label: t("debt.noAccount") }]}
        />
        <TextField label={t("tx.date")} type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        <button className="btn primary" disabled={pay.busy || minor === null || minor <= 0 || tooMuch}>
          <Icon name="check" size={16} /> {t("common.save")}
        </button>
      </form>
    </Sheet>
  );
}

/** Plano para quitar: compara avalanche e bola de neve com o valor mensal informado. */
function PayoffPlan({ debts }: { debts: Debt[] }) {
  const { t, me, language } = useApp();
  const money = useMoney();
  const currency = useMemo(() => {
    const open = debts.filter((d) => !d.paidOff);
    const pref = me!.preferences.currency;
    return open.some((d) => d.currency === pref) ? pref : open[0]?.currency ?? pref;
  }, [debts, me]);
  const open = debts.filter((d) => !d.paidOff && d.currency === currency);
  const minSum = open.reduce((s, d) => s + d.minPaymentMinor, 0);
  const [strategy, setStrategy] = useState<PayoffStrategy>("avalanche");
  const [monthly, setMonthly] = useState(minSum > 0 ? inputFromMinor(minSum) : "");
  const monthlyMinor = parseMoney(monthly, currency);
  const input = open.map((d) => ({ id: d.id, balanceMinor: d.remainingMinor, aprBp: d.aprBp, minPaymentMinor: d.minPaymentMinor }));
  const res = monthlyMinor && monthlyMinor > 0 ? simulatePayoff(input, monthlyMinor, strategy) : null;
  const other = monthlyMinor && monthlyMinor > 0 ? simulatePayoff(input, monthlyMinor, strategy === "avalanche" ? "snowball" : "avalanche") : null;
  if (!open.length) return null;
  const freeDate = (months: number) => {
    const d = new Date();
    d.setMonth(d.getMonth() + months);
    return new Intl.DateTimeFormat(language, { month: "long", year: "numeric" }).format(d);
  };
  return (
    <section className="card stack">
      <h3 className="row" style={{ gap: 10 }}>
        <span className="card-icon"><Icon name="sparkles" size={18} /></span>
        {t("debt.plan")}
      </h3>
      <p className="small muted">{t("debt.planHint")}</p>
      {debts.some((d) => !d.paidOff && d.currency !== currency) && <p className="tiny faint">{t("debt.multiCurrency", { currency })}</p>}
      <MoneyField label={t("debt.monthly")} value={monthly} onChange={setMonthly} currency={currency} hint={minSum > 0 ? t("debt.minSum", { amount: money(minSum, currency) }) : undefined} />
      <Segmented<PayoffStrategy>
        label={t("debt.plan")}
        value={strategy}
        onChange={setStrategy}
        options={[
          { value: "avalanche", label: t("debt.avalanche") },
          { value: "snowball", label: t("debt.snowball") },
        ]}
      />
      {res &&
        (res.feasible ? (
          <div className="stack tight">
            <div className="notice success">
              <Icon name="check" />
              <div className="stack tight">
                <strong>{t("debt.result", { months: res.months, date: freeDate(res.months) })}</strong>
                <span className="small">{t("debt.interest", { amount: money(res.totalInterestMinor, currency) })}</span>
              </div>
            </div>
            {other?.feasible && (other.months !== res.months || other.totalInterestMinor !== res.totalInterestMinor) && (
              <p className="tiny faint">{t("debt.compare", { months: other.months, amount: money(other.totalInterestMinor, currency) })}</p>
            )}
            {res.payoffOrder.length > 1 && (
              <>
                <span className="small" style={{ fontWeight: 650 }}>{t("debt.order")}</span>
                <ol className="small" style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 4 }}>
                  {res.payoffOrder.map((o) => (
                    <li key={o.id}>
                      {open.find((d) => d.id === o.id)?.name} — <span className="muted">{t("debt.inMonth", { month: o.month })}</span>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </div>
        ) : (
          <div className="notice warning">
            <Icon name="alert" />
            <span>{t("debt.infeasible")}</span>
          </div>
        ))}
    </section>
  );
}

function ScoreCard({ scores, onChanged }: { scores: Score[]; onChanged(): void }) {
  const { t, language, toast } = useApp();
  const [open, setOpen] = useState(false);
  const [score, setScore] = useState("");
  const [source, setSource] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const n = Number(score);
  const valid = score.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= 1000;
  const save = useSubmit(() => post("/api/finance/credit-scores", { score: n, source: source || null, date }), {
    onSuccess() {
      toast(t("common.saved"));
      setOpen(false);
      setScore("");
      onChanged();
    },
  });
  const latest = scores[0];
  const delta = latest && scores[1] ? latest.score - scores[1].score : null;
  return (
    <section className="card stack tight">
      <div className="row between">
        <h3 className="row" style={{ gap: 10 }}>
          <span className="card-icon"><Icon name="shieldCheck" size={18} /></span>
          {t("debt.score")}
        </h3>
        <button className="btn small outline" onClick={() => setOpen(true)}>
          <Icon name="plus" size={14} /> {t("debt.scoreAdd")}
        </button>
      </div>
      {latest ? (
        <>
          <div className="row" style={{ alignItems: "baseline", gap: 10 }}>
            <strong style={{ fontSize: "2rem" }}>{latest.score}</strong>
            {delta !== null && delta !== 0 && (
              <span className={`badge ${delta > 0 ? "accent" : "danger"}`}>{t("debt.scoreChange", { delta: (delta > 0 ? "+" : "") + delta })}</span>
            )}
          </div>
          <div className="list">
            {scores.slice(0, 6).map((s) => (
              <div key={s.id} className="list-item small">
                <span className="grow">
                  {new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(new Date(s.date + "T12:00:00Z"))}
                  {s.source ? <span className="muted"> · {s.source}</span> : null}
                </span>
                <strong>{s.score}</strong>
                <button
                  className="btn icon small ghost"
                  aria-label={t("common.delete")}
                  onClick={async () => {
                    if (!confirmDelete(t)) return;
                    await del(`/api/finance/credit-scores/${s.id}`);
                    onChanged();
                  }}
                >
                  <Icon name="trash" size={14} />
                </button>
              </div>
            ))}
          </div>
        </>
      ) : (
        <p className="small muted">{t("debt.scoreEmpty")}</p>
      )}
      <p className="tiny faint">{t("debt.scoreHint")}</p>
      {open && (
        <Sheet open onClose={() => setOpen(false)} title={t("debt.scoreAdd")}>
          <form className="stack" style={{ marginTop: 12 }} onSubmit={save.submit}>
            <TextField label={t("debt.scoreValue")} inputMode="numeric" value={score} onChange={(e) => setScore(e.target.value)} required placeholder="720" />
            <TextField label={t("debt.scoreSource")} value={source} maxLength={60} onChange={(e) => setSource(e.target.value)} placeholder="Credit Karma, Serasa…" />
            <TextField label={t("tx.date")} type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            <button className="btn primary" disabled={save.busy || !valid}>{t("common.save")}</button>
          </form>
        </Sheet>
      )}
    </section>
  );
}

export function DebtsPage() {
  const { t, language } = useApp();
  const money = useMoney();
  const [data, setData] = useState<{ debts: Debt[]; scores: Score[] } | null>(null);
  const [editing, setEditing] = useState<Debt | null | "new">(null);
  const [paying, setPaying] = useState<Debt | null>(null);
  const load = useCallback(() => get<{ debts: Debt[]; scores: Score[] }>("/api/finance/debts").then(setData), []);
  useEffect(() => {
    load().catch(() => setData({ debts: [], scores: [] }));
  }, [load]);

  const totals = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of data?.debts ?? []) m.set(d.currency, (m.get(d.currency) ?? 0) + d.remainingMinor);
    return [...m.entries()].filter(([, v]) => v > 0);
  }, [data]);

  return (
    <div className="rise">
      <PageHead
        title={t("module.debts")}
        hint={t("simple.hint.debts")}
        action={
          <button className="btn primary" onClick={() => setEditing("new")}>
            <Icon name="plus" size={16} /> {t("debt.new")}
          </button>
        }
      />
      {!data ? (
        <Spinner />
      ) : (
        <div className="stack">
          {data.debts.length === 0 ? (
            <div className="card">
              <EmptyState icon="trendingDown" title={t("debt.empty")} />
            </div>
          ) : (
            <>
              {totals.length > 0 && (
                <div className="fin-hero" style={{ borderColor: "color-mix(in srgb, var(--danger) 35%, var(--border))", background: "linear-gradient(135deg, color-mix(in srgb, var(--danger) 12%, var(--surface)), var(--surface))" }}>
                  <div className="small muted">{t("debt.totalOwed")}</div>
                  {totals.map(([c, v]) => (
                    <div key={c} className="fin-hero-value">{money(v, c)}</div>
                  ))}
                </div>
              )}
              <div className="widgets" style={{ marginTop: 0 }}>
                {data.debts.map((d) => (
                  <section key={d.id} className="card stack tight">
                    <div className="row between">
                      <button className="row" style={{ gap: 10, background: "none", border: 0, padding: 0, color: "var(--text)", cursor: "pointer", textAlign: "left" }} onClick={() => setEditing(d)}>
                        <span className="card-icon"><Icon name={DEBT_ICONS[d.kind] ?? "trendingDown"} size={18} /></span>
                        <span>
                          <strong style={{ display: "block" }}>{d.name}</strong>
                          <span className="tiny muted">
                            {t(`debtKind.${d.kind}` as TranslationKey)}
                            {d.aprBp > 0 ? ` · ${(d.aprBp / 100).toLocaleString(language)}% a.a.` : ""}
                          </span>
                        </span>
                      </button>
                      {d.paidOff ? <span className="badge accent">{t("debt.paidOff")}</span> : <Icon name="edit" size={16} />}
                    </div>
                    <div>
                      <strong style={{ fontSize: "1.35rem" }}>{money(d.remainingMinor, d.currency)}</strong>{" "}
                      <span className="small muted">{t("simple.ofLimit", { limit: money(d.balanceMinor, d.currency) })}</span>
                    </div>
                    <div className="progress"><span style={{ width: `${d.percentPaid}%` }} /></div>
                    <div className="tiny muted">{t("debt.paidOf", { paid: money(d.paidMinor, d.currency), total: money(d.balanceMinor, d.currency) })}</div>
                    {!d.paidOff && (
                      <button className="btn small primary" style={{ alignSelf: "flex-start" }} onClick={() => setPaying(d)}>
                        <Icon name="check" size={14} /> {t("debt.pay")}
                      </button>
                    )}
                    {d.payments.length > 0 && (
                      <details className="more-options">
                        <summary>{t("debt.payments")} ({d.payments.length})</summary>
                        <div className="list">
                          {d.payments.map((p) => (
                            <div key={p.id} className="list-item small">
                              <span className="grow">{new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(new Date(p.date + "T12:00:00Z"))}</span>
                              <strong>{money(p.amountMinor, d.currency)}</strong>
                              <button
                                className="btn icon small ghost"
                                aria-label={t("debt.undoPayment")}
                                title={t("debt.undoPayment")}
                                onClick={async () => {
                                  if (!confirmDelete(t)) return;
                                  await del(`/api/finance/debts/${d.id}/payments/${p.id}`);
                                  load();
                                }}
                              >
                                <Icon name="trash" size={14} />
                              </button>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                  </section>
                ))}
              </div>
              <PayoffPlan debts={data.debts} />
            </>
          )}
          <ScoreCard scores={data.scores} onChanged={load} />
        </div>
      )}
      {editing && <DebtSheet initial={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={load} />}
      {paying && <PaySheet debt={paying} onClose={() => setPaying(null)} onSaved={load} />}
    </div>
  );
}
