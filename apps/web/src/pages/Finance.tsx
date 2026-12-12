/** Etapa 2 (parte 1): Finanças — visão geral, contas, lançamentos, orçamentos, contas a pagar e Meus Sonhos. */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Icon } from "../icons.tsx";
import { Link, navigate, useLocation } from "../router.tsx";
import { useApp } from "../store.tsx";
import { get, post, patch, del } from "../api.ts";
import { Card, Sheet, TextField, SelectField, Toggle, Segmented, Spinner, EmptyState, StageBadge, useSubmit } from "../components/ui.tsx";
import { currencyOptions } from "../options.ts";
import {
  MODULES,
  ACCOUNT_TYPES,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  PAYMENT_METHODS,
  BILL_FREQUENCIES,
  GOAL_PRIORITIES,
  BUDGET_PERIODS,
  CATEGORY_ICONS,
  ACCENT_COLORS,
  formatMoney,
  parseMoney,
  isModuleReady,
} from "@onoobi/shared";
import type { TranslationKey } from "@onoobi/shared";
import { moduleHref } from "./Module.tsx";

/* ================================================================ tipos */

export interface Account {
  id: string;
  name: string;
  type: string;
  currency: string;
  institution: string | null;
  color: string;
  openingBalanceMinor: number;
  creditLimitMinor: number | null;
  archived: boolean;
  balanceMinor: number;
}
export interface Tx {
  id: string;
  accountId: string;
  accountName: string | null;
  kind: "income" | "expense" | "transfer";
  amountMinor: number;
  currency: string;
  date: string;
  description: string | null;
  category: string | null;
  transferAccountId: string | null;
  transferAccountName: string | null;
  paymentMethod: string | null;
  notes: string | null;
  isBusiness: boolean;
  source: string;
}
export interface Bill {
  id: string;
  name: string;
  amountMinor: number;
  currency: string;
  dueDate: string;
  frequency: string;
  company: string | null;
  category: string;
  status: string;
  overdue: boolean;
  daysUntilDue: number;
  paymentLink: string | null;
  notes: string | null;
  lastPaidAt: string | null;
}
export interface Goal {
  id: string;
  name: string;
  icon: string;
  targetMinor: number;
  savedMinor: number;
  currency: string;
  deadline: string | null;
  priority: string;
  percent: number;
  monthlyNeededMinor: number | null;
  completedAt: string | null;
}
export interface Budget {
  id: string;
  category: string;
  period: string;
  currency: string;
  limitMinor: number;
  spentMinor: number;
  remainingMinor: number;
  percent: number;
  projectedMinor: number;
  periodStart: string;
  periodEnd: string;
}
export interface Summary {
  currency: string;
  today: string;
  accounts: Account[];
  totals: { currency: string; assetsMinor: number; debtMinor: number }[];
  month: { start: string; end: string; incomeMinor: number; expenseMinor: number; netMinor: number };
  recent: Tx[];
  upcomingBills: Bill[];
  billsDue30Minor: number;
  availableAfterBillsMinor: number | null;
  goals: Goal[];
  goalsSaved?: { currency: string; savedMinor: number }[];
  budgets: Budget[];
}
interface CustomCategory {
  id: string;
  kind: "income" | "expense";
  name: string;
}

/* ================================================================ utilitários */

/** Valores mascarados quando "ocultar valores" está ativo (o mesmo formato em todas as telas). */
export const HIDDEN_AMOUNT = "•••••";

export function useMoney() {
  const { language, me } = useApp();
  const hidden = Boolean(me?.preferences.hideAmounts);
  return useCallback((minor: number, currency: string) => (hidden ? HIDDEN_AMOUNT : formatMoney(minor, currency, language)), [language, hidden]);
}

export function useCategories() {
  const { t } = useApp();
  const [custom, setCustom] = useState<CustomCategory[]>([]);
  const reload = useCallback(() => get<{ custom: CustomCategory[] }>("/api/finance/categories").then((r) => setCustom(r.custom)).catch(() => undefined), []);
  useEffect(() => {
    reload();
  }, [reload]);
  const label = useCallback(
    (id: string | null) => {
      if (!id) return "—";
      if (id.startsWith("custom:")) return custom.find((c) => c.id === id)?.name ?? t("cat.other");
      return t(`cat.${id}` as TranslationKey);
    },
    [custom, t],
  );
  const options = useCallback(
    (kind: "income" | "expense") => [
      ...(kind === "expense" ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).map((c) => ({ value: c as string, label: t(`cat.${c}` as TranslationKey) })),
      ...custom.filter((c) => c.kind === kind).map((c) => ({ value: c.id, label: c.name })),
    ],
    [custom, t],
  );
  return { custom, label, options, reload };
}

export function useAccounts() {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const reload = useCallback(() => get<{ accounts: Account[] }>("/api/finance/accounts").then((r) => setAccounts(r.accounts)), []);
  useEffect(() => {
    reload().catch(() => setAccounts([]));
  }, [reload]);
  return { accounts, reload };
}

/** Campo de valor monetário: aceita "1.234,56" ou "1,234.56"; envia unidades menores. */
export function MoneyField({ label, value, onChange, currency, allowNegative, hint, required = true }: { label: string; value: string; onChange(v: string): void; currency: string; allowNegative?: boolean; hint?: ReactNode; required?: boolean }) {
  const { t } = useApp();
  const parsed = value.trim() ? parseMoney(value, currency) : null;
  const invalid = value.trim() !== "" && (parsed === null || (!allowNegative && parsed < 0));
  return (
    <TextField
      label={`${label} (${currency})`}
      inputMode="decimal"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      required={required}
      error={invalid ? t("tx.amountInvalid") : null}
      hint={hint}
      placeholder="0.00"
    />
  );
}

export const inputFromMinor = (m: number) => (m / 100).toFixed(2);

export function confirmDelete(t: (k: TranslationKey) => string) {
  return window.confirm(t("common.confirmDelete"));
}

/** Os cinco módulos prontos, na ordem em que fazem sentido para quem está começando. */
const FIN_TILES = [
  { id: "accounts", to: "/finance/accounts", icon: "wallet" },
  { id: "transactions", to: "/finance/transactions", icon: "list" },
  { id: "budgets", to: "/finance/budgets", icon: "pie" },
  { id: "bills", to: "/finance/bills", icon: "calendarCheck" },
  { id: "goals", to: "/finance/goals", icon: "star" },
  { id: "debts", to: "/finance/debts", icon: "trendingDown" },
  { id: "reports", to: "/finance/reports", icon: "chart" },
  { id: "receipts", to: "/finance/receipts", icon: "scan" },
] as const;

/** Cabeçalho simples: voltar para Finanças, título, uma frase curta e o botão principal. */
export function PageHead({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  const { t } = useApp();
  return (
    <div className="simple-head">
      <Link to="/finance" className="back-link" title={t("finance.title")}>
        <Icon name="chevronLeft" size={18} /> {t("finance.title")}
      </Link>
      <h1>{title}</h1>
      {hint && <p className="muted">{hint}</p>}
      {action && <div className="simple-actions">{action}</div>}
    </div>
  );
}

/** Campos pouco usados ficam escondidos até a pessoa pedir. */
export function MoreOptions({ children }: { children: ReactNode }) {
  const { t } = useApp();
  return (
    <details className="more-options">
      <summary>{t("simple.more")}</summary>
      <div className="stack">{children}</div>
    </details>
  );
}

/* ================================================================ lançamento (formulário) */

export function TransactionSheet({ open, onClose, onSaved, initial, kindDefault = "expense" }: { open: boolean; onClose(): void; onSaved(): void; initial?: Tx | null; kindDefault?: "income" | "expense" | "transfer" }) {
  const { t, me, toast } = useApp();
  const { accounts } = useAccounts();
  const cats = useCategories();
  const active = (accounts ?? []).filter((a) => !a.archived);
  const [kind, setKind] = useState<"income" | "expense" | "transfer">(initial?.kind ?? kindDefault);
  const [accountId, setAccountId] = useState(initial?.accountId ?? "");
  const [toAccount, setToAccount] = useState(initial?.transferAccountId ?? "");
  const [amount, setAmount] = useState(initial ? inputFromMinor(initial.amountMinor) : "");
  const [category, setCategory] = useState(initial?.category ?? "");
  const [date, setDate] = useState(initial?.date ?? new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState(initial?.description ?? "");
  const [paymentMethod, setPaymentMethod] = useState(initial?.paymentMethod ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [business, setBusiness] = useState(initial?.isBusiness ?? false);
  const [newCat, setNewCat] = useState<string | null>(null);

  useEffect(() => {
    if (!accountId && active.length) setAccountId(active[0].id);
  }, [active, accountId]);
  useEffect(() => {
    if (!initial) setCategory("");
  }, [kind, initial]);

  const account = active.find((a) => a.id === accountId);
  const currency = account?.currency ?? me!.preferences.currency;
  const minor = parseMoney(amount, currency);

  const save = useSubmit(
    () => {
      const body = {
        kind,
        accountId,
        amountMinor: minor,
        date,
        description: description || null,
        category: kind === "transfer" ? null : category,
        transferAccountId: kind === "transfer" ? toAccount : null,
        paymentMethod: paymentMethod || null,
        notes: notes || null,
        isBusiness: business,
      };
      return initial ? patch(`/api/finance/transactions/${initial.id}`, body) : post("/api/finance/transactions", { ...body, clientRef: crypto.randomUUID() });
    },
    {
      onSuccess() {
        toast(t("tx.saved"));
        onSaved();
        onClose();
      },
    },
  );
  const remove = useSubmit(() => del(`/api/finance/transactions/${initial!.id}`), {
    onSuccess() {
      toast(t("tx.deleted"));
      onSaved();
      onClose();
    },
  });

  async function createCategory() {
    if (!newCat?.trim() || kind === "transfer") return;
    try {
      const r = await post<{ category: CustomCategory }>("/api/finance/categories", { kind, name: newCat.trim() });
      await cats.reload();
      setCategory(r.category.id);
      setNewCat(null);
    } catch {
      toast(t("error.VALIDATION"), "error");
    }
  }

  if (!open) return null;
  return (
    <Sheet open onClose={onClose} title={initial ? t("tx.edit") : t("tx.new")}>
      {accounts && active.length === 0 ? (
        <div className="stack" style={{ marginTop: 12 }}>
          <p className="muted">{t("tx.needAccount")}</p>
          <Link to="/finance/accounts?new=1" className="btn primary" onClick={onClose} title={t("acc.new")}>
            <Icon name="plus" size={16} /> {t("acc.new")}
          </Link>
        </div>
      ) : (
        <form className="stack" style={{ marginTop: 12 }} onSubmit={save.submit}>
          <Segmented<"income" | "expense" | "transfer">
            label={t("acc.type")}
            value={kind}
            onChange={setKind}
            options={(["expense", "income", "transfer"] as const).map((k) => ({ value: k, label: t(`tx.kind.${k}` as TranslationKey) }))}
          />
          <MoneyField label={t("tx.amount")} value={amount} onChange={setAmount} currency={currency} />
          <SelectField label={kind === "transfer" ? t("tx.fromAccount") : t("tx.account")} value={accountId} onChange={(e) => setAccountId(e.target.value)} options={active.map((a) => ({ value: a.id, label: `${a.name} · ${a.currency}` }))} />
          {kind === "transfer" ? (
            <>
              <SelectField
                label={t("tx.toAccount")}
                value={toAccount}
                onChange={(e) => setToAccount(e.target.value)}
                options={active.filter((a) => a.id !== accountId && a.currency === currency).map((a) => ({ value: a.id, label: a.name }))}
                placeholder={t("common.select")}
                required
              />
              <p className="tiny faint">{t("tx.transferHint")}</p>
            </>
          ) : (
            <>
              <SelectField label={t("tx.category")} value={category} onChange={(e) => setCategory(e.target.value)} options={cats.options(kind)} placeholder={t("common.select")} required />
              {newCat === null ? (
                <button type="button" className="btn ghost small" style={{ alignSelf: "flex-start" }} onClick={() => setNewCat("")}>
                  {t("tx.newCategory")}
                </button>
              ) : (
                <div className="row" style={{ alignItems: "flex-end" }}>
                  <div className="grow">
                    <TextField label={t("tx.categoryName")} value={newCat} maxLength={40} onChange={(e) => setNewCat(e.target.value)} />
                  </div>
                  <button type="button" className="btn outline" onClick={createCategory}>
                    {t("common.add")}
                  </button>
                </div>
              )}
            </>
          )}
          <TextField label={t("tx.date")} type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          <TextField label={t("tx.description")} value={description} maxLength={140} onChange={(e) => setDescription(e.target.value)} />
          <MoreOptions>
          {kind !== "transfer" && (
            <SelectField label={t("tx.paymentMethod")} value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} options={PAYMENT_METHODS.map((p) => ({ value: p, label: t(`payment.${p}` as TranslationKey) }))} placeholder={t("common.optional")} />
          )}
          <TextField label={t("tx.notes")} value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
          {kind === "expense" && <Toggle label={t("tx.business")} checked={business} onChange={setBusiness} />}
          </MoreOptions>
          <div className="row between">
            {initial ? (
              <button type="button" className="btn ghost" style={{ color: "var(--danger)" }} onClick={() => confirmDelete(t) && remove.submit()}>
                <Icon name="trash" size={16} /> {t("common.delete")}
              </button>
            ) : (
              <span />
            )}
            <button className="btn primary" disabled={save.busy || minor === null || minor <= 0 || !accountId || (kind === "transfer" ? !toAccount : !category)}>
              {t("common.save")}
            </button>
          </div>
        </form>
      )}
    </Sheet>
  );
}

function TxRowView({ tx, label, onClick }: { tx: Tx; label: (c: string | null) => string; onClick?(): void }) {
  const { t, language } = useApp();
  const money = useMoney();
  const sign = tx.kind === "income" ? "+" : tx.kind === "expense" ? "−" : "";
  const color = tx.kind === "income" ? "var(--accent-strong)" : tx.kind === "expense" ? "var(--text)" : "var(--info)";
  const icon = tx.kind === "transfer" ? "repeat" : CATEGORY_ICONS[tx.category ?? ""] ?? "list";
  return (
    <button className="list-button" onClick={onClick}>
      <span className="card-icon">
        <Icon name={icon} size={18} />
      </span>
      <span className="grow" style={{ minWidth: 0 }}>
        <span style={{ display: "block", fontWeight: 650, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {tx.description || (tx.kind === "transfer" ? t("tx.kind.transfer") : label(tx.category))}
        </span>
        <span className="tiny faint">
          {tx.kind === "transfer" ? `${tx.accountName} → ${tx.transferAccountName}` : `${label(tx.category)} · ${tx.accountName}`} · {new Intl.DateTimeFormat(language, { day: "2-digit", month: "short" }).format(new Date(tx.date + "T12:00:00Z"))}
        </span>
      </span>
      <strong style={{ color, whiteSpace: "nowrap" }}>
        {sign}
        {money(tx.amountMinor, tx.currency)}
      </strong>
    </button>
  );
}

/* ================================================================ visão geral (/finance) */

export function FinanceOverviewPage() {
  const { t } = useApp();
  const money = useMoney();
  const cats = useCategories();
  const [s, setS] = useState<Summary | null>(null);
  const [txKind, setTxKind] = useState<"income" | "expense" | null>(null);
  const load = useCallback(() => get<Summary>("/api/finance/summary").then(setS), []);
  useEffect(() => {
    load().catch(() => undefined);
  }, [load]);

  const steps = s
    ? [
        { done: s.accounts.length > 0, label: t("simple.step1"), to: "/finance/accounts?new=1" },
        { done: s.recent.some((x) => x.kind === "expense"), label: t("simple.step2"), to: "/finance/transactions?new=expense" },
        { done: s.budgets.length > 0, label: t("simple.step3"), to: "/finance/budgets" },
      ]
    : [];
  const soon = MODULES.filter((m) => m.area === "finance" && !isModuleReady(m));

  return (
    <div className="rise">
      <div className="simple-head">
        <h1>{t("finance.title")}</h1>
      </div>
      {!s ? (
        <Spinner />
      ) : (
        <div className="stack">
          {/* 1. Quanto eu tenho */}
          <Link to="/finance/accounts" className="fin-hero" title={t("module.accounts")}>
            {(s.totals.length ? s.totals : [{ currency: s.currency, assetsMinor: 0, debtMinor: 0 }]).map((tot) => (
              <div key={tot.currency}>
                <div className="small muted">{t("fin.totalBalance")} · {tot.currency}</div>
                <div className="fin-hero-value">{money(tot.assetsMinor - tot.debtMinor, tot.currency)}</div>
              </div>
            ))}
            {(s.goalsSaved ?? []).length > 0 && (
              <div className="small muted">
                {t("simple.inGoals", { amount: (s.goalsSaved ?? []).map((g) => money(g.savedMinor, g.currency)).join(" · ") })}
              </div>
            )}
            {s.availableAfterBillsMinor !== null && s.billsDue30Minor > 0 && (
              <div className="small muted">{t("simple.free30", { amount: money(s.availableAfterBillsMinor, s.currency) })}</div>
            )}
          </Link>
          <div className="fin-month">
            <div>
              <span className="small muted">{t("simple.monthIn")}</span>
              <strong style={{ color: "var(--accent)" }}>+{money(s.month.incomeMinor, s.currency)}</strong>
            </div>
            <div>
              <span className="small muted">{t("simple.monthOut")}</span>
              <strong>−{money(s.month.expenseMinor, s.currency)}</strong>
            </div>
          </div>

          {/* 2. Primeiros passos, só enquanto faltar algo */}
          {steps.some((x) => !x.done) && (
            <section className="card stack tight">
              <h3>{t("simple.startHere")}</h3>
              {steps.map((st, i) => (
                <Link key={i} to={st.to} className={`step-row ${st.done ? "done" : ""}`} title={st.label}>
                  <span className="step-dot">{st.done ? <Icon name="check" size={14} /> : i + 1}</span>
                  <span className="grow">{st.label}</span>
                  {!st.done && <Icon name="chevronRight" size={16} />}
                </Link>
              ))}
            </section>
          )}

          {/* 3. Ações mais comuns */}
          <h3 className="section-title">{t("simple.whatToDo")}</h3>
          <div className="fin-actions">
            <button className="btn primary big" onClick={() => setTxKind("expense")}>
              <Icon name="minus" size={18} /> {t("simple.addExpense")}
            </button>
            <button className="btn outline big" onClick={() => setTxKind("income")}>
              <Icon name="plus" size={18} /> {t("simple.addIncome")}
            </button>
          </div>

          {/* 4. Cada parte em um bloco grande */}
          <h3 className="section-title">{t("simple.organize")}</h3>
          <div className="tile-grid">
            {FIN_TILES.map((tile) => (
              <Link key={tile.id} to={tile.to} className="tile" title={t(`module.${tile.id}` as TranslationKey)}>
                <span className="card-icon"><Icon name={tile.icon} size={20} /></span>
                <strong>{t(`module.${tile.id}` as TranslationKey)}</strong>
                <span className="tiny muted">{t(`simple.hint.${tile.id}` as TranslationKey)}</span>
              </Link>
            ))}
          </div>

          {/* 5. Próximas contas e últimos lançamentos */}
          {s.upcomingBills.length > 0 && (
            <Card title={t("widget.upcomingBills")} icon="calendarCheck" action={<Link to="/finance/bills" className="small" title={t("fin.seeAll")}>{t("fin.seeAll")} →</Link>}>
              <BillMiniList bills={s.upcomingBills.slice(0, 3)} />
            </Card>
          )}
          {s.recent.length > 0 && (
            <Card title={t("fin.recent")} icon="list" action={<Link to="/finance/transactions" className="small" title={t("fin.seeAll")}>{t("fin.seeAll")} →</Link>}>
              <div className="list">
                {s.recent.slice(0, 5).map((tx) => (
                  <TxRowView key={tx.id} tx={tx} label={cats.label} onClick={() => navigate("/finance/transactions")} />
                ))}
              </div>
            </Card>
          )}

          {/* 6. O que ainda vai chegar */}
          {soon.length > 0 && (
            <div className="soon-row">
              <span className="tiny faint">{t("simple.soon")}:</span>
              {soon.map((m) => (
                <button key={m.id} className="chip pending" onClick={() => navigate(moduleHref(m))}>
                  {t(`module.${m.id}` as TranslationKey)} <StageBadge stage={m.stage} />
                </button>
              ))}
            </div>
          )}
          <p className="tiny faint">{t("fin.manualNote")}</p>
        </div>
      )}
      {txKind && <TransactionSheet open kindDefault={txKind} onClose={() => setTxKind(null)} onSaved={load} />}
    </div>
  );
}

export function BillMiniList({ bills }: { bills: Bill[] }) {
  const { t } = useApp();
  const money = useMoney();
  if (!bills.length) return <EmptyState icon="calendarCheck" title={t("bill.empty")} />;
  return (
    <div className="list">
      {bills.map((b) => (
        <div key={b.id} className="list-item">
          <div className="grow">
            <div style={{ fontWeight: 650 }}>{b.name}</div>
            <BillDue bill={b} />
          </div>
          <strong>{money(b.amountMinor, b.currency)}</strong>
        </div>
      ))}
    </div>
  );
}

function BillDue({ bill }: { bill: Bill }) {
  const { t } = useApp();
  if (bill.status === "paid") return <span className="badge accent">{t("billStatus.paid")}</span>;
  if (bill.overdue) return <span className="badge danger">{t("bill.overdueBy", { days: -bill.daysUntilDue })}</span>;
  if (bill.daysUntilDue === 0) return <span className="badge warning">{t("bill.dueToday")}</span>;
  return <span className={`badge ${bill.daysUntilDue <= 3 ? "warning" : ""}`}>{t("bill.dueIn", { days: bill.daysUntilDue })}</span>;
}

/* ================================================================ contas */

function AccountSheet({ initial, onClose, onSaved }: { initial: Account | null; onClose(): void; onSaved(): void }) {
  const { t, me, toast, language } = useApp();
  const [name, setName] = useState(initial?.name ?? "");
  const [type, setType] = useState(initial?.type ?? "checking");
  const [currency, setCurrency] = useState(initial?.currency ?? me!.preferences.currency);
  const [institution, setInstitution] = useState(initial?.institution ?? "");
  const [opening, setOpening] = useState(initial ? inputFromMinor(initial.openingBalanceMinor) : "");
  const [limit, setLimit] = useState(initial?.creditLimitMinor != null ? inputFromMinor(initial.creditLimitMinor) : "");
  const [color, setColor] = useState(initial?.color ?? "#10B981");
  const openingMinor = opening.trim() ? parseMoney(opening, currency) : 0;
  const limitMinor = limit.trim() ? parseMoney(limit, currency) : null;
  const save = useSubmit(
    () => {
      const body = { name, type, institution: institution || null, openingBalanceMinor: openingMinor ?? 0, creditLimitMinor: type === "credit_card" ? limitMinor : null, color };
      return initial ? patch(`/api/finance/accounts/${initial.id}`, body) : post("/api/finance/accounts", { ...body, currency });
    },
    {
      onSuccess() {
        toast(t("common.saved"));
        onSaved();
        onClose();
      },
    },
  );
  const remove = useSubmit(() => del<{ archived: boolean }>(`/api/finance/accounts/${initial!.id}`), {
    onSuccess(r) {
      toast(r.archived ? t("acc.archived") : t("tx.deleted"));
      onSaved();
      onClose();
    },
  });
  const restore = useSubmit(() => patch(`/api/finance/accounts/${initial!.id}`, { archived: false }), {
    onSuccess() {
      onSaved();
      onClose();
    },
  });
  return (
    <Sheet open onClose={onClose} title={initial ? t("acc.edit") : t("acc.new")}>
      <form className="stack" style={{ marginTop: 12 }} onSubmit={save.submit}>
        <TextField label={t("acc.name")} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} required placeholder="Chase, Nubank, Carteira…" />
        <SelectField label={t("acc.type")} value={type} onChange={(e) => setType(e.target.value)} options={ACCOUNT_TYPES.map((a) => ({ value: a, label: t(`accountType.${a}` as TranslationKey) }))} />
        <SelectField label={t("field.currency")} value={currency} onChange={(e) => setCurrency(e.target.value)} options={currencyOptions(language)} disabled={Boolean(initial)} hint={initial ? t("acc.currencyLocked") : undefined} />
        <MoneyField label={t("acc.opening")} value={opening} onChange={setOpening} currency={currency} allowNegative hint={t("acc.openingHint")} required={false} />
        {type === "credit_card" && <MoneyField label={t("acc.limit")} value={limit} onChange={setLimit} currency={currency} required={false} />}
        <MoreOptions>
        <TextField label={t("acc.institution")} value={institution} maxLength={80} onChange={(e) => setInstitution(e.target.value)} />
        <div className="field">
          <span className="label">{t("acc.color")}</span>
          <div className="swatches">
            {ACCENT_COLORS.map((c) => (
              <button key={c} type="button" className="swatch" style={{ background: c }} aria-pressed={color.toUpperCase() === c} aria-label={c} onClick={() => setColor(c)} />
            ))}
          </div>
        </div>
        </MoreOptions>
        <div className="row between">
          {initial ? (
            initial.archived ? (
              <button type="button" className="btn ghost" onClick={() => restore.submit()}>{t("acc.unarchive")}</button>
            ) : (
              <button type="button" className="btn ghost" style={{ color: "var(--danger)" }} title={t("acc.deleteHint")} onClick={() => confirmDelete(t) && remove.submit()}>
                <Icon name="trash" size={16} /> {t("acc.archive")}
              </button>
            )
          ) : (
            <span />
          )}
          <button className="btn primary" disabled={save.busy || !name.trim() || openingMinor === null || (type === "credit_card" && limit.trim() !== "" && limitMinor === null)}>
            {t("common.save")}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

export function AccountsPage() {
  const { t } = useApp();
  const money = useMoney();
  const { query } = useLocation();
  const { accounts, reload } = useAccounts();
  const [editing, setEditing] = useState<Account | null | "new">(query.get("new") ? "new" : null);
  const active = (accounts ?? []).filter((a) => !a.archived);
  const archived = (accounts ?? []).filter((a) => a.archived);
  return (
    <div className="rise">
      <PageHead
        title={t("module.accounts")}
        hint={t("simple.hint.accounts")}
        action={
          <button className="btn primary" onClick={() => setEditing("new")}>
            <Icon name="plus" size={16} /> {t("acc.new")}
          </button>
        }
      />
      {!accounts ? (
        <Spinner />
      ) : active.length === 0 && archived.length === 0 ? (
        <div className="card">
          <EmptyState icon="wallet" title={t("acc.empty")} body={t("fin.start")} />
        </div>
      ) : (
        <div className="stack">
          <div className="widgets" style={{ marginTop: 0 }}>
            {active.map((a) => (
              <button key={a.id} className="card account-card" style={{ textAlign: "left", cursor: "pointer", borderTop: `4px solid ${a.color}` }} onClick={() => setEditing(a)}>
                <div className="row between">
                  <span className="small muted">{t(`accountType.${a.type}` as TranslationKey)}{a.institution ? ` · ${a.institution}` : ""}</span>
                  <Icon name="edit" size={16} />
                </div>
                <div style={{ fontWeight: 700, fontSize: "1.1rem", marginTop: 6 }}>{a.name}</div>
                <div style={{ fontWeight: 800, fontSize: "1.5rem", marginTop: 4, color: a.balanceMinor < 0 ? "var(--danger)" : "var(--text)" }}>{money(a.balanceMinor, a.currency)}</div>
                {a.type === "credit_card" && a.creditLimitMinor != null && (
                  <div className="tiny faint">{t("acc.available", { amount: money(a.creditLimitMinor + Math.min(0, a.balanceMinor), a.currency) })}</div>
                )}
                <Link to={`/finance/transactions?accountId=${a.id}`} className="small" title={t("module.transactions")}>
                  {t("module.transactions")} →
                </Link>
              </button>
            ))}
          </div>
          {archived.length > 0 && (
            <Card title={t("acc.archived")} icon="box">
              <div className="list">
                {archived.map((a) => (
                  <button key={a.id} className="list-button" onClick={() => setEditing(a)}>
                    <span className="grow">{a.name}</span>
                    <span className="small muted">{money(a.balanceMinor, a.currency)}</span>
                  </button>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}
      {editing && <AccountSheet initial={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </div>
  );
}

/* ================================================================ lançamentos */

export function TransactionsPage() {
  const { t } = useApp();
  const money = useMoney();
  const { query } = useLocation();
  const cats = useCategories();
  const { accounts } = useAccounts();
  const [kind, setKind] = useState("");
  const [accountId, setAccountId] = useState(query.get("accountId") ?? "");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ transactions: Tx[]; hasMore: boolean; totals: { currency: string; kind: string; totalMinor: number }[] } | null>(null);
  const newKind = query.get("new");
  const [sheet, setSheet] = useState<{ open: boolean; tx: Tx | null; kind: "income" | "expense" | "transfer" }>({
    open: newKind === "expense" || newKind === "income" || newKind === "transfer",
    tx: null,
    kind: newKind === "income" ? "income" : newKind === "transfer" ? "transfer" : "expense",
  });
  const load = useCallback(() => {
    const qs = new URLSearchParams({ page: String(page) });
    if (kind) qs.set("kind", kind);
    if (accountId) qs.set("accountId", accountId);
    if (q.trim()) qs.set("q", q.trim());
    return get(`/api/finance/transactions?${qs}`).then(setData);
  }, [kind, accountId, q, page]);
  useEffect(() => {
    const id = setTimeout(() => load().catch(() => undefined), 200);
    return () => clearTimeout(id);
  }, [load]);
  const totalsText = useMemo(() => {
    if (!data?.totals.length) return null;
    const by = new Map<string, { income: number; expense: number }>();
    for (const x of data.totals) {
      const e = by.get(x.currency) ?? { income: 0, expense: 0 };
      if (x.kind === "income") e.income += x.totalMinor;
      else e.expense += x.totalMinor;
      by.set(x.currency, e);
    }
    return [...by.entries()].map(([c, v]) => `${t("tx.kind.income")}: ${money(v.income, c)} · ${t("tx.kind.expense")}: ${money(v.expense, c)}`).join("  |  ");
  }, [data, money, t]);

  return (
    <div className="rise">
      <PageHead
        title={t("module.transactions")}
        hint={t("simple.hint.transactions")}
        action={
          <>
            <button className="btn primary" onClick={() => setSheet({ open: true, tx: null, kind: "expense" })}>
              <Icon name="minus" size={16} /> {t("tx.kind.expense")}
            </button>
            <button className="btn outline" onClick={() => setSheet({ open: true, tx: null, kind: "income" })}>
              <Icon name="plus" size={16} /> {t("tx.kind.income")}
            </button>
          </>
        }
      />
      <div className="stack">
        <Segmented<string>
            label={t("acc.type")}
            value={kind}
            onChange={(v) => { setKind(v); setPage(1); }}
            options={[{ value: "", label: t("tx.filterAll") }, ...(["expense", "income", "transfer"] as const).map((k) => ({ value: k, label: t(`tx.kind.${k}` as TranslationKey) }))]}
        />
        <details className="more-options" open={Boolean(accountId) || undefined}>
          <summary>{t("simple.filters")}</summary>
          <div className="stack">
            <SelectField label={t("tx.account")} value={accountId} onChange={(e) => { setAccountId(e.target.value); setPage(1); }} options={(accounts ?? []).map((a) => ({ value: a.id, label: a.name }))} placeholder={t("tx.filterAll")} />
            <TextField label={t("tx.search")} type="search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          </div>
        </details>
        {totalsText && <p className="small muted">{totalsText}</p>}
        <div className="card">
          {!data ? (
            <Spinner />
          ) : data.transactions.length === 0 ? (
            <EmptyState icon="list" title={t("tx.empty")} />
          ) : (
            <div className="list">
              {data.transactions.map((tx) => (
                <TxRowView key={tx.id} tx={tx} label={cats.label} onClick={() => tx.source === "manual" && setSheet({ open: true, tx, kind: tx.kind })} />
              ))}
            </div>
          )}
        </div>
        {(page > 1 || data?.hasMore) && (
          <div className="row between">
            <button className="btn small outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t("common.previous")}</button>
            <span className="small muted">{t("common.page", { page })}</span>
            <button className="btn small outline" disabled={!data?.hasMore} onClick={() => setPage(page + 1)}>{t("common.next")}</button>
          </div>
        )}
      </div>
      {sheet.open && (
        <TransactionSheet
          open
          initial={sheet.tx}
          kindDefault={sheet.kind}
          onClose={() => {
            setSheet({ open: false, tx: null, kind: "expense" });
            if (newKind) navigate("/finance/transactions", { replace: true });
          }}
          onSaved={() => load()}
        />
      )}
    </div>
  );
}

/* ================================================================ orçamentos */

export function BudgetsPage() {
  const { t, me, toast } = useApp();
  const money = useMoney();
  const cats = useCategories();
  const [budgets, setBudgets] = useState<Budget[] | null>(null);
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState("");
  const [period, setPeriod] = useState<"monthly" | "weekly">("monthly");
  const [amount, setAmount] = useState("");
  const currency = me!.preferences.currency;
  const load = useCallback(() => get<{ budgets: Budget[] }>("/api/finance/budgets").then((r) => setBudgets(r.budgets)), []);
  useEffect(() => {
    load().catch(() => setBudgets([]));
  }, [load]);
  const minor = parseMoney(amount, currency);
  const save = useSubmit(() => post("/api/finance/budgets", { category, period, amountMinor: minor, currency }), {
    async onSuccess() {
      toast(t("common.saved"));
      setOpen(false);
      setAmount("");
      await load();
    },
  });
  async function remove(id: string) {
    if (!confirmDelete(t)) return;
    await del(`/api/finance/budgets/${id}`);
    await load();
  }
  return (
    <div className="rise">
      <PageHead title={t("module.budgets")} hint={t("simple.hint.budgets")} action={<button className="btn primary" onClick={() => setOpen(true)}><Icon name="plus" size={16} /> {t("bud.new")}</button>} />
      {!budgets ? (
        <Spinner />
      ) : budgets.length === 0 ? (
        <div className="card"><EmptyState icon="pie" title={t("bud.empty")} /></div>
      ) : (
        <div className="widgets" style={{ marginTop: 0 }}>
          {budgets.map((b) => {
            const pct = Math.min(100, b.percent);
            const tone = b.percent >= 100 ? "var(--danger)" : b.percent >= 75 ? "var(--warning)" : "var(--accent)";
            return (
              <section key={b.id} className="card stack tight">
                <div className="row between">
                  <h3 className="row" style={{ gap: 10 }}>
                    <span className="card-icon"><Icon name={CATEGORY_ICONS[b.category] ?? "pie"} size={18} /></span>
                    {cats.label(b.category)}
                  </h3>
                  <button className="btn icon small ghost" onClick={() => remove(b.id)} aria-label={t("common.delete")}><Icon name="trash" size={16} /></button>
                </div>
                <div className="row between" style={{ alignItems: "baseline" }}>
                  <span>
                    <strong style={{ fontSize: "1.35rem" }}>{money(b.spentMinor, b.currency)}</strong>{" "}
                    <span className="small muted">{t("simple.ofLimit", { limit: money(b.limitMinor, b.currency) })}</span>
                  </span>
                  <strong className="small" style={{ color: tone }}>{b.percent}%</strong>
                </div>
                <div className="progress"><span style={{ width: `${pct}%`, background: tone }} /></div>
                <div className="row between small">
                  <span style={{ color: b.remainingMinor < 0 ? "var(--danger)" : "var(--accent)", fontWeight: 600 }}>
                    {b.remainingMinor >= 0 ? t("simple.canSpend", { amount: money(b.remainingMinor, b.currency) }) : t("simple.overBy", { amount: money(-b.remainingMinor, b.currency) })}
                  </span>
                  <span className="tiny muted">{t(`period.${b.period}` as TranslationKey)}</span>
                </div>
              </section>
            );
          })}
        </div>
      )}
      {open && (
        <Sheet open onClose={() => setOpen(false)} title={t("bud.new")}>
          <form className="stack" style={{ marginTop: 12 }} onSubmit={save.submit}>
            <SelectField label={t("tx.category")} value={category} onChange={(e) => setCategory(e.target.value)} options={cats.options("expense")} placeholder={t("common.select")} required />
            <Segmented<"monthly" | "weekly"> label={t("bud.period")} value={period} onChange={setPeriod} options={BUDGET_PERIODS.map((p) => ({ value: p, label: t(`period.${p}` as TranslationKey) }))} />
            <MoneyField label={t("bud.limit")} value={amount} onChange={setAmount} currency={currency} />
            <p className="tiny faint">{t("bud.hint")}</p>
            <button className="btn primary" disabled={save.busy || !category || minor === null || minor <= 0}>{t("common.save")}</button>
          </form>
        </Sheet>
      )}
    </div>
  );
}

/* ================================================================ contas a pagar */

function BillSheet({ initial, onClose, onSaved }: { initial: Bill | null; onClose(): void; onSaved(): void }) {
  const { t, me, toast, language } = useApp();
  const cats = useCategories();
  const [name, setName] = useState(initial?.name ?? "");
  const [currency, setCurrency] = useState(initial?.currency ?? me!.preferences.currency);
  const [amount, setAmount] = useState(initial ? inputFromMinor(initial.amountMinor) : "");
  const [dueDate, setDueDate] = useState(initial?.dueDate ?? new Date().toISOString().slice(0, 10));
  const [frequency, setFrequency] = useState(initial?.frequency ?? "monthly");
  const [company, setCompany] = useState(initial?.company ?? "");
  const [category, setCategory] = useState(initial?.category ?? "other");
  const [link, setLink] = useState(initial?.paymentLink ?? "");
  const [status, setStatus] = useState(initial?.status ?? "pending");
  const minor = parseMoney(amount, currency);
  const save = useSubmit(
    () => {
      const body = { name, amountMinor: minor, dueDate, frequency, company: company || null, category, paymentLink: link || null, status };
      return initial ? patch(`/api/finance/bills/${initial.id}`, body) : post("/api/finance/bills", { ...body, currency });
    },
    {
      onSuccess() {
        toast(t("common.saved"));
        onSaved();
        onClose();
      },
    },
  );
  const remove = useSubmit(() => del(`/api/finance/bills/${initial!.id}`), {
    onSuccess() {
      onSaved();
      onClose();
    },
  });
  return (
    <Sheet open onClose={onClose} title={initial ? t("bill.edit") : t("bill.new")}>
      <form className="stack" style={{ marginTop: 12 }} onSubmit={save.submit}>
        <TextField label={t("bill.name")} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} required placeholder="Rent, Electricity, Internet…" />
        {!initial && <SelectField label={t("field.currency")} value={currency} onChange={(e) => setCurrency(e.target.value)} options={currencyOptions(language)} />}
        <MoneyField label={t("tx.amount")} value={amount} onChange={setAmount} currency={currency} />
        <div className="row wrap" style={{ alignItems: "flex-start" }}>
          <div className="grow" style={{ minWidth: 150 }}>
            <TextField label={t("bill.dueDate")} type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required />
          </div>
          <div className="grow" style={{ minWidth: 150 }}>
            <SelectField label={t("bill.frequency")} value={frequency} onChange={(e) => setFrequency(e.target.value)} options={BILL_FREQUENCIES.map((f) => ({ value: f, label: t(`freq.${f}` as TranslationKey) }))} />
          </div>
        </div>
        <MoreOptions>
        <SelectField label={t("tx.category")} value={category} onChange={(e) => setCategory(e.target.value)} options={cats.options("expense")} />
        <TextField label={t("bill.company")} value={company} maxLength={80} onChange={(e) => setCompany(e.target.value)} />
        <TextField label={t("bill.link")} type="url" value={link} maxLength={500} onChange={(e) => setLink(e.target.value)} placeholder="https://" />
        </MoreOptions>
        {initial && (
          <SelectField label={t("bill.status")} value={status} onChange={(e) => setStatus(e.target.value)} options={["pending", "scheduled", "disputed", "paid"].map((s) => ({ value: s, label: t(`billStatus.${s}` as TranslationKey) }))} />
        )}
        <div className="row between">
          {initial ? (
            <button type="button" className="btn ghost" style={{ color: "var(--danger)" }} onClick={() => confirmDelete(t) && remove.submit()}>
              <Icon name="trash" size={16} /> {t("common.delete")}
            </button>
          ) : (
            <span />
          )}
          <button className="btn primary" disabled={save.busy || !name.trim() || minor === null || minor <= 0 || (link !== "" && !/^https:\/\//i.test(link))}>
            {t("common.save")}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

function PayBillSheet({ bill, onClose, onSaved }: { bill: Bill; onClose(): void; onSaved(): void }) {
  const { t, toast } = useApp();
  const money = useMoney();
  const { accounts } = useAccounts();
  const usable = (accounts ?? []).filter((a) => !a.archived && a.currency === bill.currency);
  const [accountId, setAccountId] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  useEffect(() => {
    if (!accountId && usable.length) setAccountId(usable[0].id);
  }, [usable, accountId]);
  const pay = useSubmit(() => post(`/api/finance/bills/${bill.id}/pay`, { accountId, date }), {
    onSuccess() {
      toast(t("bill.paid"));
      onSaved();
      onClose();
    },
  });
  return (
    <Sheet open onClose={onClose} title={`${t("bill.pay")}: ${bill.name}`}>
      <form className="stack" style={{ marginTop: 12 }} onSubmit={pay.submit}>
        <div style={{ fontSize: "1.6rem", fontWeight: 800 }}>{money(bill.amountMinor, bill.currency)}</div>
        {accounts && usable.length === 0 ? (
          <div className="stack tight">
            <p className="muted">{t("tx.needAccount")}</p>
            <Link to="/finance/accounts?new=1" className="btn outline" onClick={onClose} title={t("acc.new")}>{t("acc.new")}</Link>
          </div>
        ) : (
          <>
            <SelectField label={t("bill.payFrom")} value={accountId} onChange={(e) => setAccountId(e.target.value)} options={usable.map((a) => ({ value: a.id, label: `${a.name} · ${money(a.balanceMinor, a.currency)}` }))} />
            <TextField label={t("tx.date")} type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </>
        )}
        <p className="tiny faint">{t("bill.noAutoPay")}</p>
        <button className="btn primary" disabled={pay.busy || !accountId}>
          <Icon name="check" size={16} /> {t("bill.pay")}
        </button>
      </form>
    </Sheet>
  );
}

export function BillsPage() {
  const { t, language } = useApp();
  const money = useMoney();
  const [bills, setBills] = useState<Bill[] | null>(null);
  const [editing, setEditing] = useState<Bill | null | "new">(null);
  const [paying, setPaying] = useState<Bill | null>(null);
  const load = useCallback(() => get<{ bills: Bill[] }>("/api/finance/bills").then((r) => setBills(r.bills)), []);
  useEffect(() => {
    load().catch(() => setBills([]));
  }, [load]);
  const open = (bills ?? []).filter((b) => b.status !== "paid");
  const paid = (bills ?? []).filter((b) => b.status === "paid");
  return (
    <div className="rise">
      <PageHead title={t("module.bills")} hint={t("simple.hint.bills")} action={<button className="btn primary" onClick={() => setEditing("new")}><Icon name="plus" size={16} /> {t("bill.new")}</button>} />
      {!bills ? (
        <Spinner />
      ) : bills.length === 0 ? (
        <div className="card"><EmptyState icon="calendarCheck" title={t("bill.empty")} /></div>
      ) : (
        <div className="stack">
          <div className="card">
            <div className="list">
              {open.map((b) => (
                <div key={b.id} className="list-item" style={{ flexWrap: "wrap" }}>
                  <button className="grow" style={{ background: "none", border: 0, textAlign: "left", cursor: "pointer", color: "var(--text)", padding: 0, minWidth: 180 }} onClick={() => setEditing(b)}>
                    <div style={{ fontWeight: 650 }}>{b.name}{b.company ? <span className="small muted"> · {b.company}</span> : null}</div>
                    <div className="row wrap" style={{ gap: 6, marginTop: 4 }}>
                      <BillDue bill={b} />
                      <span className="badge">{t(`freq.${b.frequency}` as TranslationKey)}</span>
                      {b.status === "disputed" && <span className="badge danger">{t("billStatus.disputed")}</span>}
                      {b.status === "scheduled" && <span className="badge info">{t("billStatus.scheduled")}</span>}
                      <span className="tiny faint">{new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(new Date(b.dueDate + "T12:00:00Z"))}</span>
                    </div>
                  </button>
                  <strong>{money(b.amountMinor, b.currency)}</strong>
                  <div className="row" style={{ gap: 6 }}>
                    {b.paymentLink && (
                      <a className="btn small outline" href={b.paymentLink} target="_blank" rel="noopener noreferrer">{t("bill.openLink")}</a>
                    )}
                    <button className="btn small primary" onClick={() => setPaying(b)}><Icon name="check" size={14} /> {t("bill.pay")}</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
          {paid.length > 0 && (
            <Card title={t("bill.paidHistory")} icon="check">
              <div className="list">
                {paid.map((b) => (
                  <button key={b.id} className="list-button" onClick={() => setEditing(b)}>
                    <span className="grow">{b.name}</span>
                    <span className="badge accent">{t("billStatus.paid")}</span>
                    <span className="small">{money(b.amountMinor, b.currency)}</span>
                  </button>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}
      {editing && <BillSheet initial={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={load} />}
      {paying && <PayBillSheet bill={paying} onClose={() => setPaying(null)} onSaved={load} />}
    </div>
  );
}

/* ================================================================ Meus Sonhos */

const GOAL_ICONS = ["star", "home", "car", "plane", "briefcase", "heart", "shield", "piggy", "monitor", "users"];

export function GoalsPage() {
  const { t, me, toast, language } = useApp();
  const money = useMoney();
  const [goals, setGoals] = useState<Goal[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [contrib, setContrib] = useState<{ goal: Goal; sign: 1 | -1 } | null>(null);
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("star");
  const [currency, setCurrency] = useState(me!.preferences.currency);
  const [target, setTarget] = useState("");
  const [deadline, setDeadline] = useState("");
  const [priority, setPriority] = useState("medium");
  const [amount, setAmount] = useState("");
  const [fromAccount, setFromAccount] = useState("");
  const { accounts, reload: reloadAccounts } = useAccounts();
  const contribAccounts = contrib ? (accounts ?? []).filter((a) => !a.archived && a.currency === contrib.goal.currency && a.type !== "credit_card") : [];
  useEffect(() => {
    if (contrib && !contribAccounts.some((a) => a.id === fromAccount)) setFromAccount(contribAccounts[0]?.id ?? "");
  }, [contrib, contribAccounts, fromAccount]);
  const load = useCallback(() => get<{ goals: Goal[] }>("/api/finance/goals").then((r) => setGoals(r.goals)), []);
  useEffect(() => {
    load().catch(() => setGoals([]));
  }, [load]);
  const targetMinor = parseMoney(target, currency);
  const create = useSubmit(() => post("/api/finance/goals", { name, icon, currency, targetMinor, deadline: deadline || null, priority }), {
    async onSuccess() {
      toast(t("common.saved"));
      setCreating(false);
      setName("");
      setTarget("");
      setDeadline("");
      await load();
    },
  });
  const amountMinor = contrib ? parseMoney(amount, contrib.goal.currency) : null;
  const addContribution = useSubmit(() => post(`/api/finance/goals/${contrib!.goal.id}/contributions`, { amountMinor: (amountMinor ?? 0) * contrib!.sign, accountId: fromAccount || null }), {
    async onSuccess() {
      toast(t("common.saved"));
      setContrib(null);
      setAmount("");
      await Promise.all([load(), reloadAccounts()]);
    },
  });
  async function remove(id: string) {
    if (!confirmDelete(t)) return;
    await del(`/api/finance/goals/${id}`);
    await load();
  }
  return (
    <div className="rise">
      <PageHead title={t("module.goals")} hint={t("simple.hint.goals")} action={<button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" size={16} /> {t("goal.new")}</button>} />
      {!goals ? (
        <Spinner />
      ) : goals.length === 0 ? (
        <div className="card"><EmptyState icon="star" title={t("goal.empty")} /></div>
      ) : (
        <div className="widgets" style={{ marginTop: 0 }}>
          {goals.map((g) => (
            <section key={g.id} className={`card stack tight ${g.completedAt ? "goal-done" : ""}`}>
              <div className="row between">
                <h3 className="row" style={{ gap: 10 }}>
                  <span className="card-icon"><Icon name={g.icon} size={18} /></span>
                  {g.name}
                </h3>
                {g.completedAt ? <span className="badge accent">🎉 {t("goal.done")}</span> : <span className="badge">{t(`priority.${g.priority}` as TranslationKey)}</span>}
              </div>
              <div className="row between small">
                <span>{t("goal.saved", { saved: money(g.savedMinor, g.currency), target: money(g.targetMinor, g.currency) })}</span>
                <strong>{g.percent}%</strong>
              </div>
              <div className="progress"><span style={{ width: `${g.percent}%` }} /></div>
              {g.deadline && (
                <div className="tiny faint">
                  {t("goal.deadline")}: {new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(new Date(g.deadline + "T12:00:00Z"))}
                </div>
              )}
              {g.monthlyNeededMinor !== null && g.monthlyNeededMinor > 0 && <div className="small" style={{ color: "var(--accent-strong)" }}>{t("goal.monthly", { amount: money(g.monthlyNeededMinor, g.currency) })}</div>}
              <div className="row wrap" style={{ gap: 6, marginTop: 4 }}>
                <button className="btn small primary" onClick={() => setContrib({ goal: g, sign: 1 })}><Icon name="plus" size={14} /> {t("goal.add")}</button>
                <button className="btn small outline" onClick={() => setContrib({ goal: g, sign: -1 })} disabled={g.savedMinor <= 0}>{t("goal.withdraw")}</button>
                <button className="btn icon small ghost" onClick={() => remove(g.id)} aria-label={t("common.delete")}><Icon name="trash" size={16} /></button>
              </div>
            </section>
          ))}
        </div>
      )}
      <p className="tiny faint" style={{ marginTop: 16 }}>{t("goal.virtualNote")}</p>
      {creating && (
        <Sheet open onClose={() => setCreating(false)} title={t("goal.new")}>
          <form className="stack" style={{ marginTop: 12 }} onSubmit={create.submit}>
            <TextField label={t("goal.name")} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} required />
            <MoneyField label={t("goal.target")} value={target} onChange={setTarget} currency={currency} />
            <TextField label={t("goal.deadline")} type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} hint={t("common.optional")} />
            <MoreOptions>
            <div className="field">
              <span className="label">{t("goal.icon")}</span>
              <div className="chips">
                {GOAL_ICONS.map((i) => (
                  <button key={i} type="button" className="chip" aria-pressed={icon === i} onClick={() => setIcon(i)} aria-label={i}><Icon name={i} size={18} /></button>
                ))}
              </div>
            </div>
            <SelectField label={t("field.currency")} value={currency} onChange={(e) => setCurrency(e.target.value)} options={currencyOptions(language)} />
            <SelectField label={t("goal.priority")} value={priority} onChange={(e) => setPriority(e.target.value)} options={GOAL_PRIORITIES.map((p) => ({ value: p, label: t(`priority.${p}` as TranslationKey) }))} />
            </MoreOptions>
            <button className="btn primary" disabled={create.busy || !name.trim() || targetMinor === null || targetMinor <= 0}>{t("common.save")}</button>
          </form>
        </Sheet>
      )}
      {contrib && (
        <Sheet open onClose={() => setContrib(null)} title={`${contrib.sign > 0 ? t("goal.add") : t("goal.withdraw")}: ${contrib.goal.name}`}>
          <form className="stack" style={{ marginTop: 12 }} onSubmit={addContribution.submit}>
            <MoneyField label={t("goal.amount")} value={amount} onChange={setAmount} currency={contrib.goal.currency} />
            {accounts && contribAccounts.length === 0 ? (
              <div className="stack tight">
                <p className="muted small">{t("tx.needAccount")}</p>
                <Link to="/finance/accounts?new=1" className="btn outline" title={t("acc.new")}>{t("acc.new")}</Link>
              </div>
            ) : (
              <SelectField
                label={contrib.sign > 0 ? t("goal.fromAccount") : t("goal.toAccount")}
                value={fromAccount}
                onChange={(e) => setFromAccount(e.target.value)}
                options={contribAccounts.map((a) => ({ value: a.id, label: `${a.name} · ${money(a.balanceMinor, a.currency)}` }))}
              />
            )}
            {contrib.sign > 0 && amountMinor !== null && (contribAccounts.find((a) => a.id === fromAccount)?.balanceMinor ?? 0) < amountMinor && (
              <p className="small" style={{ color: "var(--danger)" }}>{t("goal.insufficient")}</p>
            )}
            <button className="btn primary" disabled={addContribution.busy || amountMinor === null || amountMinor <= 0 || !fromAccount || (contrib.sign > 0 && (contribAccounts.find((a) => a.id === fromAccount)?.balanceMinor ?? 0) < amountMinor)}>{t("common.save")}</button>
          </form>
        </Sheet>
      )}
    </div>
  );
}

/* ================================================================ widgets do painel inicial */

export function useFinanceSummary() {
  const [s, setS] = useState<Summary | null>(null);
  useEffect(() => {
    get<Summary>("/api/finance/summary").then(setS).catch(() => undefined);
  }, []);
  return s;
}

export function FinanceWidget({ id, summary }: { id: string; summary: Summary | null }) {
  const { t } = useApp();
  const money = useMoney();
  const cats = useCategories();
  if (!summary) return <Spinner />;
  const s = summary;
  const noAccounts = s.accounts.length === 0;
  const startCta = (
    <Link to="/finance/accounts?new=1" className="btn small primary" title={t("acc.new")}>
      <Icon name="plus" size={14} /> {t("acc.new")}
    </Link>
  );
  if (id === "balance") {
    if (noAccounts) return <div className="stack tight"><p className="small muted">{t("fin.start")}</p>{startCta}</div>;
    return (
      <Link to="/finance/accounts" className="stack tight widget-link" title={t("module.accounts")}>
        {s.totals.map((tot) => (
          <div key={tot.currency} style={{ fontSize: "1.6rem", fontWeight: 800 }}>{money(tot.assetsMinor - tot.debtMinor, tot.currency)}</div>
        ))}
        <span className="tiny faint">{s.accounts.length} · {t("module.accounts")}</span>
      </Link>
    );
  }
  if (id === "availableAfterBills") {
    if (noAccounts) return <div className="stack tight"><p className="small muted">{t("fin.start")}</p>{startCta}</div>;
    return (
      <Link to="/finance/bills" className="stack tight widget-link" title={t("module.bills")}>
        <div style={{ fontSize: "1.6rem", fontWeight: 800, color: (s.availableAfterBillsMinor ?? 0) < 0 ? "var(--danger)" : "var(--text)" }}>{money(s.availableAfterBillsMinor ?? 0, s.currency)}</div>
        <span className="tiny faint">{t("bill.due30")}: {money(s.billsDue30Minor, s.currency)} · {t("fin.estimate")}</span>
      </Link>
    );
  }
  if (id === "upcomingBills") {
    return (
      <div className="stack tight">
        <BillMiniList bills={s.upcomingBills.slice(0, 3)} />
        <Link to="/finance/bills" className="small" title={t("module.bills")}>{s.upcomingBills.length ? t("fin.seeAll") : t("bill.new")} →</Link>
      </div>
    );
  }
  if (id === "recentExpenses") {
    const exp = s.recent.filter((x) => x.kind === "expense").slice(0, 4);
    return (
      <div className="stack tight">
        {exp.length === 0 ? (
          <p className="small muted">{t("tx.empty")}</p>
        ) : (
          <div className="list">
            {exp.map((tx) => <TxRowView key={tx.id} tx={tx} label={cats.label} onClick={() => navigate("/finance/transactions")} />)}
          </div>
        )}
        <Link to={noAccounts ? "/finance/accounts?new=1" : "/finance/transactions?new=expense"} className="small" title={t("quick.addExpense")}>{noAccounts ? t("acc.new") : t("quick.addExpense")} →</Link>
      </div>
    );
  }
  if (id === "goals") {
    return (
      <div className="stack tight">
        {s.goals.length === 0 ? (
          <p className="small muted">{t("goal.empty")}</p>
        ) : (
          s.goals.map((g) => (
            <div key={g.id} className="stack tight">
              <div className="row between small"><strong>{g.name}</strong><span>{g.percent}%</span></div>
              <div className="progress"><span style={{ width: `${g.percent}%` }} /></div>
            </div>
          ))
        )}
        <Link to="/finance/goals" className="small" title={t("module.goals")}>{s.goals.length ? t("fin.seeAll") : t("goal.new")} →</Link>
      </div>
    );
  }
  return null;
}
