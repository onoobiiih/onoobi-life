import { useEffect, useState } from "react";
import { Icon } from "../icons.tsx";
import { Link } from "../router.tsx";
import { useApp, useMePatch } from "../store.tsx";
import { get, put } from "../api.ts";
import { Card, Toggle } from "../components/ui.tsx";
import { relativeTime } from "../options.ts";
import { WIDGETS, MODULES, greetingPeriod, CURRENT_STAGE, isModuleReady } from "@onoobi/shared";
import { FinanceWidget, useFinanceSummary } from "./Finance.tsx";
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
      <section className="hero">
        <p className="small" style={{ position: "relative", zIndex: 1 }}>{today}</p>
        <h1 style={{ position: "relative", zIndex: 1, marginTop: 6 }}>{greeting}</h1>
        <p style={{ position: "relative", zIndex: 1, marginTop: 4 }}>{t("greeting.subtitle")}</p>
        <div className="hero-meta">
          <span className="pill">{t("plan.current")}: {m.plan.effectiveCode}</span>
          <span className="pill">{t("notifications.unread", { count: m.unreadNotifications })}</span>
          <Link to="/roadmap" className="pill link-badge" title={t("roadmap.view")}>
            {t("common.stage", { stage: CURRENT_STAGE })} · {t(`stage.${CURRENT_STAGE}` as TranslationKey)} →
          </Link>
        </div>
      </section>

      <div className="row between" style={{ marginTop: 24 }}>
        <h2>{t("nav.home")}</h2>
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
