import { useEffect, useState } from "react";
import { Icon } from "../icons.tsx";
import { Link } from "../router.tsx";
import { useApp, useMePatch } from "../store.tsx";
import { get, put, patch } from "../api.ts";
import { Card, Toggle } from "../components/ui.tsx";
import { relativeTime } from "../options.ts";
import { WIDGETS, MODULES, greetingPeriod, CURRENT_STAGE, isModuleReady } from "@onoobi/shared";
import { FinanceWidget, useFinanceSummary, useMoney } from "./Finance.tsx";
import type { Summary } from "./Finance.tsx";
import type { NotificationDto, TranslationKey, WidgetLayoutItem } from "@onoobi/shared";

const WIDGET_ICONS: Record<string, string> = {
  setup: "sparkles",
  alerts: "bell",
  balance: "wallet",
  availableAfterBills: "calendarCheck",
  upcomingBills: "calendarCheck",
  recentExpenses: "list",
  goals: "star",
  todayEvents: "calendar",
  tasks: "check",
  maintenance: "tool",
  expiringDocs: "lock",
  shoppingList: "cart",
  savings: "piggy",
  weeklySummary: "chart",
};

function SetupWidget() {
  const { me, t } = useApp();
  const m = me!;
  const items = [
    { key: "widget.setup.profile", done: Boolean(m.profile.displayName), to: "/profile/profile" },
    { key: "widget.setup.region", done: Boolean(m.profile.country), to: "/profile/preferences" },
    { key: "widget.setup.goals", done: m.profile.goals.length > 0, to: "/profile/profile" },
    { key: "widget.setup.mfa", done: m.user.mfaEnabled, to: "/profile/security" },
  ] as const;
  const done = items.filter((i) => i.done).length;
  return (
    <div className="stack tight">
      <div className="row between small">
        <span className="muted">{t("widget.setup.progress", { done, total: items.length })}</span>
        <span style={{ fontWeight: 700 }}>{Math.round((done / items.length) * 100)}%</span>
      </div>
      <div className="progress">
        <span style={{ width: `${(done / items.length) * 100}%` }} />
      </div>
      {done === items.length ? (
        <p className="small muted" style={{ marginTop: 8 }}>{t("widget.setup.allDone")}</p>
      ) : (
        <div style={{ marginTop: 6 }}>
          {items.map((i) => (
            <Link key={i.key} to={i.to} className="check-item" title={t(i.key)}>
              <span className={`check-dot ${i.done ? "done" : ""}`}>{i.done && <Icon name="check" size={14} />}</span>
              <span className="grow small" style={{ color: i.done ? "var(--muted)" : "var(--text)", textDecoration: i.done ? "line-through" : "none" }}>
                {t(i.key)}
              </span>
              {!i.done && <Icon name="chevronRight" size={16} />}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function AlertsWidget() {
  const { t, tk, language, me } = useApp();
  const [items, setItems] = useState<NotificationDto[] | null>(null);
  useEffect(() => {
    get<{ items: NotificationDto[] }>("/api/notifications?unread=1&limit=3")
      .then((r) => setItems(r.items))
      .catch(() => setItems([]));
  }, [me?.unreadNotifications]);
  if (!items) return <div className="small muted">{t("common.loading")}</div>;
  return (
    <div className="stack tight">
      {items.length === 0 ? (
        <div className="row small muted">
          <Icon name="shieldCheck" /> {t("widget.alerts.empty")}
        </div>
      ) : (
        items.map((n) => (
          <div key={n.id} className="row" style={{ alignItems: "flex-start" }}>
            <span className={`badge ${n.priority === "high" ? "danger" : "accent"}`}>{t(`notifCat.${n.category}` as TranslationKey)}</span>
            <div className="grow">
              <div className="small" style={{ fontWeight: 650 }}>{tk(n.titleKey, n.params)}</div>
              <div className="tiny faint">{relativeTime(n.createdAt, language)}</div>
            </div>
          </div>
        ))
      )}
      <Link to="/notifications" className="small" title={t("widget.alerts.viewAll")}>
        {t("widget.alerts.viewAll")} →
      </Link>
    </div>
  );
}

function PendingWidget({ stage, moduleId }: { stage: number; moduleId?: string }) {
  const { t } = useApp();
  const mod = MODULES.find((m) => m.id === moduleId);
  return (
    <div className="pending">
      <div className="stack tight">
        <Link to={`/roadmap?stage=${stage}`} className="badge link-badge" title={t("roadmap.view")}>
          {t("common.comingInStage", { stage, stageName: t(`stage.${stage}` as TranslationKey) })} →
        </Link>
        <p>{t("widget.pendingBody")}</p>
        {mod && (
          <Link to={`/m/${mod.id}`} className="small" title={t(`module.${mod.id}` as TranslationKey)}>
            {t(`module.${mod.id}` as TranslationKey)} →
          </Link>
        )}
      </div>
    </div>
  );
}

/** Topo do painel (referência visual ONUBI Life): patrimônio, entradas/saídas do mês, ações rápidas, metas e pagamentos. */
function Overview({ s }: { s: Summary | null }) {
  const { me, t, toast, errorText, language } = useApp();
  const patchMe = useMePatch();
  const money = useMoney();
  const hidden = me!.preferences.hideAmounts;

  async function toggleHidden() {
    const next = !hidden;
    patchMe((x) => ({ ...x, preferences: { ...x.preferences, hideAmounts: next } })); // resposta imediata
    try {
      await patch("/api/me/preferences", { hideAmounts: next });
    } catch (e) {
      patchMe((x) => ({ ...x, preferences: { ...x.preferences, hideAmounts: !next } }));
      toast(errorText(e), "error");
    }
  }

  const noAccounts = s !== null && s.accounts.length === 0;
  // Patrimônio por moeda: moedas diferentes nunca são somadas sem conversão.
  const totals = s?.totals ?? [];
  const main = totals.find((x) => x.currency === s?.currency) ?? totals[0];
  const others = totals.filter((x) => x !== main);
  const monthNet = s?.month.netMinor ?? 0;
  const topGoal = s?.goals.find((g) => !g.completedAt) ?? s?.goals[0];
  const bills = s?.upcomingBills.slice(0, 3) ?? [];
  const day = (iso: string) => new Intl.DateTimeFormat(language, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

  return (
    <>
      <div className="dash-top">
        <section className="wealth" aria-live="polite">
          <button className="eye" onClick={toggleHidden} aria-label={hidden ? t("dash.show") : t("dash.hide")} title={hidden ? t("dash.show") : t("dash.hide")} aria-pressed={hidden}>
            <Icon name={hidden ? "eyeOff" : "eye"} size={20} />
          </button>
          <div className="label">{t("dash.netWorth")}</div>
          {s === null ? (
            <div className="amount" aria-busy="true">…</div>
          ) : noAccounts ? (
            <div className="stack tight" style={{ marginTop: 8 }}>
              <p style={{ margin: 0 }}>{t("dash.start")}</p>
              <Link to="/finance/accounts?new=1" className="btn small start" title={t("acc.new")}>
                <Icon name="plus" size={14} /> {t("acc.new")}
              </Link>
            </div>
          ) : (
            <>
              <div className="amount">{main ? money(main.assetsMinor - main.debtMinor, main.currency) : "—"}</div>
              {others.map((o) => (
                <div key={o.currency} className="amount secondary">{money(o.assetsMinor - o.debtMinor, o.currency)}</div>
              ))}
              <div className={`delta ${monthNet < 0 ? "neg" : ""}`}>
                <Icon name={monthNet < 0 ? "arrowDown" : "arrowUp"} size={14} />
                {t("dash.monthNet", { amount: (monthNet > 0 && !hidden ? "+" : "") + money(monthNet, s.currency) })}
              </div>
              <div className="note">{others.length ? t("dash.multiCurrency") : t("dash.netWorthHint")}</div>
            </>
          )}
        </section>
        <div className="dash-side">
          <div className="flow">
            <Link to="/finance/transactions?kind=income" className="card" title={t("dash.income")}>
              <div className="k"><Icon name="arrowUp" size={16} /> {t("dash.income")}</div>
              <div className="v in">{s ? money(s.month.incomeMinor, s.currency) : "…"}</div>
              <div className="tiny faint">{t("dash.thisMonth")}</div>
            </Link>
            <Link to="/finance/transactions?kind=expense" className="card" title={t("dash.expenses")}>
              <div className="k"><Icon name="arrowDown" size={16} /> {t("dash.expenses")}</div>
              <div className="v out">{s ? money(s.month.expenseMinor, s.currency) : "…"}</div>
              <div className="tiny faint">{t("dash.thisMonth")}</div>
            </Link>
          </div>
          <nav className="quick" aria-label={t("quick.title")}>
            <Link to={noAccounts ? "/finance/accounts?new=1" : "/finance/transactions?new=income"} title={t("quick.addIncome")}>
              <span className="qi"><Icon name="plus" size={20} /></span>
              {t("dash.quick.income")}
            </Link>
            <Link to={noAccounts ? "/finance/accounts?new=1" : "/finance/transactions?new=expense"} title={t("quick.addExpense")}>
              <span className="qi out"><Icon name="minus" size={20} /></span>
              {t("dash.quick.expense")}
            </Link>
            <Link to={noAccounts ? "/finance/accounts?new=1" : "/finance/transactions?new=transfer"} title={t("dash.quick.transfer")}>
              <span className="qi"><Icon name="repeat" size={20} /></span>
              {t("dash.quick.transfer")}
            </Link>
            <Link to="/finance/receipts" title={t("quick.scanReceipt")}>
              <span className="qi"><Icon name="scan" size={20} /></span>
              {t("dash.quick.receipt")}
            </Link>
          </nav>
        </div>
      </div>

      <div className="dash-grid">
        <Card title={t("dash.myGoals")} icon="star" action={<Link to="/finance/goals" className="small" title={t("module.goals")}>{t("fin.seeAll")} →</Link>}>
          {!s ? (
            <div className="small muted">{t("common.loading")}</div>
          ) : !topGoal ? (
            <div className="stack tight">
              <p className="small muted" style={{ margin: 0 }}>{t("dash.noGoals")}</p>
              <Link to="/finance/goals" className="small" title={t("goal.new")}>{t("goal.new")} →</Link>
            </div>
          ) : (
            <Link to="/finance/goals" className="stack tight widget-link" title={topGoal.name}>
              <div className="row between"><strong>{topGoal.name}</strong><span style={{ fontWeight: 800 }}>{topGoal.percent}%</span></div>
              <div className="progress"><span style={{ width: `${Math.min(100, topGoal.percent)}%` }} /></div>
              <span className="small muted">{t("dash.goalOf", { saved: money(topGoal.savedMinor, topGoal.currency), target: money(topGoal.targetMinor, topGoal.currency) })}</span>
            </Link>
          )}
        </Card>
        <Card title={t("dash.upcoming")} icon="calendarCheck" action={<Link to="/finance/bills" className="small" title={t("module.bills")}>{t("fin.seeAll")} →</Link>}>
          {!s ? (
            <div className="small muted">{t("common.loading")}</div>
          ) : bills.length === 0 ? (
            <div className="stack tight">
              <p className="small muted" style={{ margin: 0 }}>{t("dash.noBills")}</p>
              <Link to="/finance/bills" className="small" title={t("bill.new")}>{t("bill.new")} →</Link>
            </div>
          ) : (
            <div>
              {bills.map((b) => (
                <Link key={b.id} to="/finance/bills" className={`pay-row ${b.overdue ? "overdue" : ""}`} title={b.name}>
                  <div>
                    <div style={{ fontWeight: 650 }}>{b.name}</div>
                    <div className="when">{day(b.dueDate)}</div>
                  </div>
                  <div className="amt">{money(b.amountMinor, b.currency)}</div>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

export function DashboardPage() {
  const { me, t, toast, errorText, language } = useApp();
  const patchMe = useMePatch();
  const m = me!;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<WidgetLayoutItem[]>(m.preferences.dashboardLayout);
  const [saving, setSaving] = useState(false);

  const period = greetingPeriod(new Date(), m.preferences.timezone);
  const firstName = m.profile.displayName?.split(" ")[0];
  const greeting = firstName ? t(`greeting.${period}` as TranslationKey, { name: firstName }) : t(`greeting.${period}.anon` as TranslationKey);
  const todayRaw = new Intl.DateTimeFormat(language, { weekday: "long", day: "numeric", month: "long", timeZone: m.preferences.timezone }).format(new Date());
  const today = todayRaw.charAt(0).toUpperCase() + todayRaw.slice(1);

  const layout = editing ? draft : m.preferences.dashboardLayout;
  const finance = useFinanceSummary();
  const widgetReady = (id: string) => {
    const def = WIDGETS.find((x) => x.id === id);
    const mod = MODULES.find((x) => x.id === def?.moduleId);
    return !def?.moduleId || (mod ? isModuleReady(mod) : false);
  };
  const visible = layout.filter((w) => w.visible);

  function move(i: number, dir: -1 | 1) {
    setDraft((d) => {
      const n = [...d];
      const j = i + dir;
      if (j < 0 || j >= n.length) return d;
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
  }

  async function save() {
    setSaving(true);
    try {
      const r = await put<{ layout: WidgetLayoutItem[] }>("/api/me/dashboard", { layout: draft });
      patchMe((x) => ({ ...x, preferences: { ...x.preferences, dashboardLayout: r.layout } }));
      setEditing(false);
      toast(t("dashboard.saved"));
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rise">
      <header className="row between" style={{ alignItems: "flex-end", marginBottom: 14 }}>
        <div>
          <p className="small muted" style={{ margin: 0 }}>{today}</p>
          <h1 style={{ marginTop: 4 }}>{greeting}</h1>
        </div>
        <Link to="/roadmap" className="badge link-badge" title={t("roadmap.view")}>
          {t("plan.current")}: {m.plan.effectiveCode}
        </Link>
      </header>
      <Overview s={finance} />

      <div className="row between" style={{ marginTop: 24 }}>
        <h2>{t("dash.more")}</h2>
        {editing ? (
          <div className="row">
            <button className="btn ghost small" onClick={() => setEditing(false)}>
              {t("common.cancel")}
            </button>
            <button className="btn primary small" onClick={save} disabled={saving}>
              {t("dashboard.doneCustomizing")}
            </button>
          </div>
        ) : (
          <button
            className="btn outline small"
            onClick={() => {
              setDraft(m.preferences.dashboardLayout);
              setEditing(true);
            }}
          >
            <Icon name="layout" size={16} /> {t("dashboard.customize")}
          </button>
        )}
      </div>

      {editing ? (
        <Card className="flat" title={t("dashboard.customize")}>
          <p className="small muted">{t("dashboard.customizeHint")}</p>
          <div className="list">
            {draft.map((w, i) => {
              const def = WIDGETS.find((x) => x.id === w.id)!;
              return (
                <div key={w.id} className="row" style={{ borderBottom: "1px solid var(--border)" }}>
                  <div className="row" style={{ gap: 4 }}>
                    <button className="btn icon small ghost" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t("common.moveUp")}>
                      <Icon name="arrowUp" size={16} />
                    </button>
                    <button className="btn icon small ghost" onClick={() => move(i, 1)} disabled={i === draft.length - 1} aria-label={t("common.moveDown")}>
                      <Icon name="arrowDown" size={16} />
                    </button>
                  </div>
                  <div className="grow">
                    <Toggle
                      label={
                        <span className="row" style={{ gap: 8 }}>
                          {t(`widget.${w.id}` as TranslationKey)}
                          {!widgetReady(w.id) && <span className="badge">{t("common.stage", { stage: def.stage })}</span>}
                        </span>
                      }
                      checked={w.visible}
                      onChange={(v) => setDraft((d) => d.map((x) => (x.id === w.id ? { ...x, visible: v } : x)))}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : visible.length === 0 ? (
        <div className="card" style={{ marginTop: 16 }}>
          <p className="muted center">{t("dashboard.empty")}</p>
        </div>
      ) : (
        <div className="widgets">
          {visible.map((w, idx) => {
            const def = WIDGETS.find((x) => x.id === w.id)!;
            return (
              <div key={w.id} className={`widget ${w.id === "setup" ? "wide" : ""}`} style={{ animationDelay: `${idx * 40}ms` }}>
                <Card title={t(`widget.${w.id}` as TranslationKey)} icon={WIDGET_ICONS[w.id]}>
                  {w.id === "setup" ? (
                    <SetupWidget />
                  ) : w.id === "alerts" ? (
                    <AlertsWidget />
                  ) : widgetReady(w.id) && ["balance", "availableAfterBills", "upcomingBills", "recentExpenses", "goals"].includes(w.id) ? (
                    <FinanceWidget id={w.id} summary={finance} />
                  ) : (
                    <PendingWidget stage={def.stage} moduleId={def.moduleId} />
                  )}
                </Card>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
