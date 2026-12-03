import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Icon } from "../icons.tsx";
import { Link } from "../router.tsx";
import { useApp } from "../store.tsx";
import { get, post, patch, put, ApiError } from "../api.ts";
import { setThemeOverride } from "../theme.ts";
import { RoadmapContent } from "./Roadmap.tsx";
import { Card, Sheet, TextField, SelectField, Toggle, Spinner, Segmented, useSubmit, EmptyState } from "../components/ui.tsx";
import { countryOptions, languageOptions, relativeTime } from "../options.ts";
import { PLAN_CODES, countryName, formatMoney, parseMoney, LANGUAGE_LABELS, isLanguage } from "@onoobi/shared";
import type { TranslationKey } from "@onoobi/shared";

const TABS = ["overview", "users", "announcements", "plans", "audit", "system", "roadmap", "preview"] as const;
type Tab = (typeof TABS)[number];
const TAB_ICONS: Record<Tab, string> = { overview: "chart", users: "users", announcements: "bell", plans: "star", audit: "list", system: "settings", roadmap: "layout", preview: "eye" };

/* ---------------------------------------------------------------- helpers */

function useAuditLabel() {
  const { tk } = useApp();
  return (action: string) => {
    const label = tk(`auditAction.${action}`);
    return label === `auditAction.${action}` ? action : label;
  };
}

function actionTone(action: string): string {
  if (/failed|blocked|suspended|deleted|mfa_disabled/.test(action)) return "danger";
  if (/admin\./.test(action)) return "violet";
  if (/mfa_enabled|register|active/.test(action)) return "accent";
  return "teal";
}

function MetaChips({ meta }: { meta: Record<string, unknown> }) {
  const entries = Object.entries(meta).filter(([, v]) => v !== null && v !== "");
  if (!entries.length) return null;
  return (
    <div className="meta-chips">
      {entries.map(([k, v]) => (
        <span key={k}>
          {k}: {String(v)}
        </span>
      ))}
    </div>
  );
}

function Kpi({ label, value, icon, tone, sub }: { label: string; value: ReactNode; icon: string; tone: string; sub?: ReactNode }) {
  return (
    <div className={`kpi tone-${tone}`}>
      <div className="kpi-icon">
        <Icon name={icon} size={18} />
      </div>
      <div className="tiny muted">{label}</div>
      <div className="v">{value}</div>
      {sub && <div className="tiny faint">{sub}</div>}
    </div>
  );
}

function HBars({ rows }: { rows: { label: string; n: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  if (!rows.length) return <p className="small muted">—</p>;
  return (
    <div>
      {rows.map((r) => (
        <div key={r.label} className="hbar">
          <span className="small" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.label}</span>
          <div className="progress">
            <span style={{ width: `${(r.n / max) * 100}%` }} />
          </div>
          <span className="small" style={{ textAlign: "right", fontWeight: 650 }}>{r.n}</span>
        </div>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- overview */

interface Overview {
  generatedAt: string;
  totalUsers: number;
  active7d: number;
  active30d: number;
  new30d: number;
  mfaEnabled: number;
  suspendedOrBlocked: number;
  signupsByDay: { date: string; count: number }[];
  byCountry: { key: string | null; n: number }[];
  byLanguage: { key: string; n: number }[];
  byPlan: Record<string, number>;
  revenue: { connected: boolean; paidSubscribers: number; mrrMinor: number | null };
}

function OverviewTab({ reloadKey, goUsers }: { reloadKey: number; goUsers(): void }) {
  const { t, language, toast, errorText } = useApp();
  const [o, setO] = useState<Overview | null>(null);
  const [audit, setAudit] = useState<AuditEntry[] | null>(null);
  const label = useAuditLabel();
  useEffect(() => {
    get<Overview>("/api/admin/overview").then(setO).catch((e) => toast(errorText(e), "error"));
    get<{ entries: AuditEntry[] }>("/api/admin/audit?page=1").then((r) => setAudit(r.entries.slice(0, 6))).catch(() => setAudit([]));
  }, [reloadKey, toast, errorText]);
  if (!o) return <Spinner />;
  const max = Math.max(1, ...o.signupsByDay.map((d) => d.count));
  const mfaPct = o.totalUsers ? Math.round((o.mfaEnabled / o.totalUsers) * 100) : 0;
  return (
    <div className="stack">
      <div className="kpis">
        <Kpi tone="emerald" icon="users" label={t("admin.metric.totalUsers")} value={o.totalUsers} />
        <Kpi tone="teal" icon="zap" label={t("admin.metric.active7d")} value={o.active7d} sub={`${t("admin.metric.active30d")}: ${o.active30d}`} />
        <Kpi tone="sky" icon="sparkles" label={t("admin.metric.new30d")} value={o.new30d} />
        <Kpi tone="violet" icon="shieldCheck" label={t("admin.metric.mfaAdoption")} value={`${mfaPct}%`} sub={`${o.mfaEnabled}/${o.totalUsers}`} />
        <Kpi tone="rose" icon="alert" label={t("admin.metric.suspended")} value={o.suspendedOrBlocked} />
        <Kpi tone="gold" icon="star" label={t("admin.metric.paid")} value={o.revenue.paidSubscribers} />
        <Kpi tone="lime" icon="wallet" label={t("admin.metric.mrr")} value={o.revenue.mrrMinor === null ? "—" : formatMoney(o.revenue.mrrMinor, "USD", language)} sub={!o.revenue.connected ? t("admin.sys.status.pending") : undefined} />
        <Kpi tone="emerald" icon="globe" label={t("admin.metric.byCountry")} value={o.byCountry.filter((c) => c.key).length} />
      </div>
      {!o.revenue.connected && (
        <div className="notice warning">
          <Icon name="info" />
          <span>{t("admin.metric.revenuePending")}</span>
        </div>
      )}
      <div className="admin-grid-2">
        <Card title={t("admin.metric.signupsChart")} icon="chart" action={<span className="badge accent">{o.new30d}</span>}>
          <div className="bars v2" role="img" aria-label={t("admin.metric.signupsChart")}>
            {o.signupsByDay.map((d) => (
              <div key={d.date} style={{ height: `${Math.max(2, (d.count / max) * 100)}%` }} title={`${d.date}: ${d.count}`} />
            ))}
          </div>
          <div className="row between tiny faint" style={{ marginTop: 6 }}>
            <span>{o.signupsByDay[0]?.date}</span>
            <span>{o.signupsByDay.at(-1)?.date}</span>
          </div>
        </Card>
        <Card title={t("admin.users.activity")} icon="list" action={<button className="btn small ghost" onClick={goUsers}>{t("admin.tab.users")} →</button>}>
          {!audit ? (
            <Spinner />
          ) : (
            <div className="timeline">
              {audit.map((e) => (
                <div key={e.id}>
                  <span className="dot" />
                  <div>
                    <div className="small" style={{ fontWeight: 650 }}>{label(e.action)}</div>
                    <div className="tiny faint">
                      {e.targetEmail ?? e.actorEmail ?? t("admin.audit.system")} · {relativeTime(e.createdAt, language)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
      <div className="widgets" style={{ marginTop: 0 }}>
        <Card title={t("admin.metric.byCountry")} icon="globe">
          <HBars rows={o.byCountry.map((r) => ({ label: r.key ? countryName(r.key, language) : t("admin.metric.unknown"), n: Number(r.n) }))} />
        </Card>
        <Card title={t("admin.metric.byLanguage")} icon="globe">
          <HBars rows={o.byLanguage.map((r) => ({ label: isLanguage(r.key) ? LANGUAGE_LABELS[r.key] : r.key, n: Number(r.n) }))} />
        </Card>
        <Card title={t("admin.metric.byPlan")} icon="star">
          <HBars rows={Object.entries(o.byPlan).map(([k, n]) => ({ label: k, n }))} />
        </Card>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- users */

interface AdminUser {
  id: string;
  email: string;
  role: string;
  status: string;
  mfaEnabled: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  country: string | null;
  language: string | null;
  plan: string;
  planUntil: string | null;
}

interface UserDetail extends AdminUser {
  displayName: string | null;
  statusReason: string | null;
  timezone: string | null;
  onboardingCompleted: boolean;
  planSource: string | null;
  activeSessions: number;
}

function statusBadge(status: string) {
  return status === "active" ? "accent" : status === "suspended" ? "warning" : "danger";
}

function UserDetailSheet({ userId, onClose, onChanged }: { userId: string | null; onClose(): void; onChanged(): void }) {
  const { t, language, toast, errorText } = useApp();
  const label = useAuditLabel();
  const [data, setData] = useState<{ user: UserDetail; activity: AuditEntry[] } | null>(null);
  const [action, setAction] = useState<"suspended" | "blocked" | "active" | "revoke" | "plan">("suspended");
  const [reason, setReason] = useState("");
  const [plan, setPlan] = useState("PLUS");
  const [until, setUntil] = useState(() => new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10));

  const load = useCallback(() => {
    if (!userId) return;
    get(`/api/admin/users/${userId}`)
      .then((r) => {
        setData(r);
        setAction(r.user.status === "active" ? "suspended" : "active");
      })
      .catch((e) => toast(errorText(e), "error"));
  }, [userId, toast, errorText]);
  useEffect(() => {
    setData(null);
    setReason("");
    load();
  }, [load]);

  const s = useSubmit(
    () => {
      if (!userId) return Promise.resolve();
      if (action === "revoke") return post(`/api/admin/users/${userId}/revoke-sessions`, { reason });
      if (action === "plan") return post(`/api/admin/users/${userId}/plan`, { plan, until: new Date(until + "T23:59:59Z").toISOString(), reason });
      return post(`/api/admin/users/${userId}/status`, { status: action, reason });
    },
    {
      onSuccess() {
        toast(t("admin.action.done"));
        setReason("");
        load();
        onChanged();
      },
    },
  );

  if (!userId) return null;
  const u = data?.user;
  const fmt = (iso: string | null) => (iso ? new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) : t("admin.users.never"));
  const options = u
    ? [
        ...(u.status === "active"
          ? [
              { value: "suspended", label: t("admin.action.suspend") },
              { value: "blocked", label: t("admin.action.block") },
            ]
          : [{ value: "active", label: t("admin.action.reactivate") }]),
        { value: "revoke", label: t("admin.action.revokeSessions") },
        { value: "plan", label: t("admin.action.grantPlan") },
      ]
    : [];
  return (
    <Sheet open onClose={onClose} title={u?.displayName ?? u?.email ?? t("admin.users.details")} wide>
      {!u ? (
        <Spinner />
      ) : (
        <div className="stack" style={{ marginTop: 12 }}>
          <div className="row wrap" style={{ gap: 8 }}>
            <span className={`badge ${statusBadge(u.status)}`}>{t(`admin.status.${u.status}` as TranslationKey)}</span>
            <span className="badge violet">{t(`admin.role.${u.role}` as TranslationKey)}</span>
            <span className="badge teal">{u.plan}</span>
            {u.mfaEnabled && <span className="badge accent">2FA</span>}
          </div>
          <div className="info-grid">
            <div><div className="k">{t("admin.users.email")}</div><div className="v">{u.email}</div></div>
            <div><div className="k">{t("field.country")}</div><div className="v">{u.country ? countryName(u.country, language) : "—"}</div></div>
            <div><div className="k">{t("field.language")}</div><div className="v">{u.language && isLanguage(u.language) ? LANGUAGE_LABELS[u.language] : "—"}</div></div>
            <div><div className="k">{t("field.timezone")}</div><div className="v">{u.timezone ?? "—"}</div></div>
            <div><div className="k">{t("admin.users.created")}</div><div className="v">{fmt(u.createdAt)}</div></div>
            <div><div className="k">{t("admin.users.lastLogin")}</div><div className="v">{fmt(u.lastLoginAt)}</div></div>
            <div><div className="k">{t("admin.users.sessions")}</div><div className="v">{u.activeSessions}</div></div>
            <div><div className="k">{t("admin.users.onboarding")}</div><div className="v">{u.onboardingCompleted ? t("common.yes") : t("common.no")}</div></div>
            {u.planUntil && <div><div className="k">{t("admin.action.until")}</div><div className="v">{fmt(u.planUntil)}</div></div>}
            {u.statusReason && <div><div className="k">{t("admin.users.statusReason")}</div><div className="v">{u.statusReason}</div></div>}
          </div>

          <h3>{t("admin.users.actions")}</h3>
          {u.role === "admin" ? (
            <div className="notice"><Icon name="lock" /><span>{t("admin.users.protected")}</span></div>
          ) : (
            <form className="stack" onSubmit={s.submit}>
              <SelectField label={t("admin.audit.action")} value={action} onChange={(e) => setAction(e.target.value as typeof action)} options={options} />
              {action === "plan" && (
                <div className="row wrap" style={{ alignItems: "flex-start" }}>
                  <div className="grow" style={{ minWidth: 160 }}>
                    <SelectField label={t("admin.users.plan")} value={plan} onChange={(e) => setPlan(e.target.value)} options={PLAN_CODES.map((c) => ({ value: c, label: c }))} />
                  </div>
                  {plan !== "FREE" && (
                    <div className="grow" style={{ minWidth: 160 }}>
                      <TextField label={t("admin.action.until")} type="date" value={until} onChange={(e) => setUntil(e.target.value)} required />
                    </div>
                  )}
                </div>
              )}
              <TextField label={t("admin.action.reason")} value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={500} required />
              <button className={`btn ${action === "blocked" || action === "suspended" ? "danger" : "primary"}`} style={{ alignSelf: "flex-start" }} disabled={s.busy || reason.trim().length < 3}>
                {t("common.confirm")}
              </button>
            </form>
          )}

          <h3>{t("admin.users.activity")}</h3>
          <div className="timeline">
            {data.activity.map((e) => (
              <div key={e.id}>
                <span className="dot" />
                <div>
                  <div className="row wrap" style={{ gap: 8 }}>
                    <span className="small" style={{ fontWeight: 650 }}>{label(e.action)}</span>
                    <span className="tiny faint">{fmt(e.createdAt)}</span>
                  </div>
                  <div className="tiny faint">{e.actorEmail ?? e.actorRole ?? t("admin.audit.system")}{e.ip ? ` · ${e.ip}` : ""}</div>
                  <MetaChips meta={e.metadata} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Sheet>
  );
}

function UsersTab({ reloadKey }: { reloadKey: number }) {
  const { t, language, toast, errorText } = useApp();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ total: number; pageSize: number; users: AdminUser[] } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const load = useCallback(
    () =>
      get(`/api/admin/users?${new URLSearchParams({ q, page: String(page), status })}`)
        .then(setData)
        .catch((e) => toast(errorText(e), "error")),
    [q, page, status, toast, errorText],
  );
  useEffect(() => {
    const id = setTimeout(load, 250);
    return () => clearTimeout(id);
  }, [load, reloadKey]);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <div className="stack">
      <div className="notice">
        <Icon name="lock" />
        <span>{t("admin.users.privacyNote")}</span>
      </div>
      <div className="row wrap" style={{ alignItems: "flex-end" }}>
        <div className="grow" style={{ minWidth: 220 }}>
          <TextField label={t("admin.users.search")} type="search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </div>
        <Segmented<string>
          label={t("admin.users.status")}
          value={status}
          onChange={(v) => { setStatus(v); setPage(1); }}
          options={[
            { value: "", label: t("admin.users.filterAll") },
            { value: "active", label: t("admin.status.active") },
            { value: "suspended", label: t("admin.status.suspended") },
            { value: "blocked", label: t("admin.status.blocked") },
          ]}
        />
      </div>
      <div className="card" style={{ padding: 0 }}>
        {!data ? (
          <div style={{ padding: 20 }}><Spinner /></div>
        ) : data.users.length === 0 ? (
          <EmptyState icon="users" title={t("admin.users.empty")} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t("admin.users.email")}</th>
                  <th>{t("admin.users.status")}</th>
                  <th>{t("admin.users.plan")}</th>
                  <th>{t("field.country")}</th>
                  <th>{t("admin.users.created")}</th>
                  <th>{t("admin.users.lastLogin")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.users.map((u) => (
                  <tr key={u.id} className="clickable" onClick={() => setSelected(u.id)}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{u.email}</div>
                      <div className="tiny faint">
                        {t(`admin.role.${u.role}` as TranslationKey)} {u.mfaEnabled ? "· 2FA" : ""}
                      </div>
                    </td>
                    <td><span className={`badge ${statusBadge(u.status)}`}>{t(`admin.status.${u.status}` as TranslationKey)}</span></td>
                    <td>
                      <span className="badge teal">{u.plan}</span>
                      {u.planUntil && <div className="tiny faint">→ {u.planUntil.slice(0, 10)}</div>}
                    </td>
                    <td>{u.country ? countryName(u.country, language) : "—"}</td>
                    <td className="small">{new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(new Date(u.createdAt))}</td>
                    <td className="small">{u.lastLoginAt ? relativeTime(u.lastLoginAt, language) : t("admin.users.never")}</td>
                    <td>
                      <button className="btn small outline" onClick={(e) => { e.stopPropagation(); setSelected(u.id); }}>
                        {t("admin.users.details")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="row between">
        <button className="btn small outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t("common.previous")}</button>
        <span className="small muted">{t("common.page", { page })} / {pages} · {data?.total ?? 0}</span>
        <button className="btn small outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>{t("common.next")}</button>
      </div>
      <UserDetailSheet userId={selected} onClose={() => setSelected(null)} onChanged={load} />
    </div>
  );
}

/* ---------------------------------------------------------------- announcements */

interface Announcement {
  id: string;
  title: string;
  body: string;
  priority: "low" | "normal" | "high";
  audience: { language: string | null; country: string | null };
  recipients: number;
  author: string | null;
  createdAt: string;
}

function AnnouncementsTab({ reloadKey }: { reloadKey: number }) {
  const { t, language, toast, errorText } = useApp();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [priority, setPriority] = useState<"low" | "normal" | "high">("normal");
  const [lang, setLang] = useState("");
  const [country, setCountry] = useState("");
  const [list, setList] = useState<Announcement[] | null>(null);
  const load = useCallback(() => get<{ announcements: Announcement[] }>("/api/admin/announcements").then((r) => setList(r.announcements)).catch((e) => toast(errorText(e), "error")), [toast, errorText]);
  useEffect(() => {
    load();
  }, [load, reloadKey]);
  const send = useSubmit(() => post<{ recipients: number }>("/api/admin/announcements", { title, body, priority, audience: { language: lang || null, country: country || null } }), {
    onSuccess(r) {
      toast(t("admin.ann.sent", { count: r.recipients }));
      setTitle("");
      setBody("");
      load();
    },
  });
  return (
    <div className="admin-grid-2">
      <Card title={t("admin.ann.new")} icon="bell">
        <form className="stack" onSubmit={send.submit}>
          <TextField label={t("admin.ann.title")} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required />
          <div className="field">
            <label htmlFor="ann-body">{t("admin.ann.body")}</label>
            <textarea id="ann-body" className="input" rows={4} maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} required />
          </div>
          <div className="field">
            <span className="label">{t("admin.ann.priority")}</span>
            <Segmented<"low" | "normal" | "high">
              label={t("admin.ann.priority")}
              value={priority}
              onChange={setPriority}
              options={(["low", "normal", "high"] as const).map((p) => ({ value: p, label: t(`admin.ann.priority.${p}` as TranslationKey) }))}
            />
          </div>
          <div className="row wrap" style={{ alignItems: "flex-start" }}>
            <div className="grow" style={{ minWidth: 180 }}>
              <SelectField label={t("admin.ann.audience")} value={lang} onChange={(e) => setLang(e.target.value)} options={languageOptions} placeholder={t("admin.ann.allLanguages")} />
            </div>
            <div className="grow" style={{ minWidth: 180 }}>
              <SelectField label={t("field.country")} value={country} onChange={(e) => setCountry(e.target.value)} options={countryOptions(language)} placeholder={t("admin.ann.allCountries")} />
            </div>
          </div>
          {(title || body) && (
            <div className="ann-preview">
              <div className="tiny faint" style={{ marginBottom: 6 }}>{t("admin.ann.preview")}</div>
              <div className="row" style={{ alignItems: "flex-start" }}>
                <span className="card-icon"><Icon name="bell" size={18} /></span>
                <div>
                  <strong>{title}</strong>
                  <p className="small muted">{body}</p>
                </div>
              </div>
            </div>
          )}
          <p className="tiny faint">{t("admin.ann.hint")}</p>
          <button className="btn primary" style={{ alignSelf: "flex-start" }} disabled={send.busy || title.trim().length < 3 || body.trim().length < 3}>
            <Icon name="zap" size={16} /> {t("admin.ann.send")}
          </button>
        </form>
      </Card>
      <Card title={t("admin.ann.history")} icon="list">
        {!list ? (
          <Spinner />
        ) : list.length === 0 ? (
          <EmptyState icon="bell" title={t("admin.ann.empty")} />
        ) : (
          <div className="list">
            {list.map((a) => (
              <div key={a.id} className="list-item" style={{ alignItems: "flex-start" }}>
                <div className="grow">
                  <div className="row wrap" style={{ gap: 8 }}>
                    <strong className="small">{a.title}</strong>
                    <span className={`badge ${a.priority === "high" ? "danger" : a.priority === "low" ? "" : "accent"}`}>{t(`admin.ann.priority.${a.priority}` as TranslationKey)}</span>
                  </div>
                  <p className="small muted">{a.body}</p>
                  <div className="tiny faint">
                    {t("admin.ann.recipients", { count: a.recipients })} · {a.audience.language ?? t("admin.ann.allLanguages")} · {a.audience.country ? countryName(a.audience.country, language) : t("admin.ann.allCountries")} · {relativeTime(a.createdAt, language)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

/* ---------------------------------------------------------------- plans */

interface AdminPlan {
  code: string;
  priceMonthlyMinor: number;
  priceYearlyMinor: number;
  trialDays: number;
  maxMembers: number;
  active: boolean;
  currency: string;
  features: string[];
}

const minorToInput = (m: number) => (m / 100).toFixed(2);

function PlanEditor({ plan, users, onSaved }: { plan: AdminPlan; users: number; onSaved(p: AdminPlan): void }) {
  const { t, toast, language } = useApp();
  const [monthly, setMonthly] = useState(minorToInput(plan.priceMonthlyMinor));
  const [yearly, setYearly] = useState(minorToInput(plan.priceYearlyMinor));
  const [trialDays, setTrial] = useState(plan.trialDays);
  const [maxMembers, setMembers] = useState(plan.maxMembers);
  const [active, setActive] = useState(plan.active);
  const m = parseMoney(monthly, "USD");
  const y = parseMoney(yearly, "USD");
  const s = useSubmit(
    () => patch<{ plan: AdminPlan }>(`/api/admin/plans/${plan.code}`, { priceMonthlyMinor: m ?? -1, priceYearlyMinor: y ?? -1, trialDays, maxMembers, active }),
    {
      onSuccess(r) {
        onSaved(r.plan);
        toast(t("common.saved"));
      },
    },
  );
  const free = plan.code === "FREE";
  const tones: Record<string, string> = { FREE: "teal", PLUS: "emerald", FAMILY: "sky", BUSINESS: "gold" };
  return (
    <section className={`card tone-${tones[plan.code] ?? "emerald"}`}>
      <div className="card-head">
        <h3>
          <span className="card-icon" style={{ background: "color-mix(in srgb, var(--tone) 18%, transparent)", color: "var(--tone)" }}>
            <Icon name="star" size={18} />
          </span>
          {plan.code}
        </h3>
        <div className="row" style={{ gap: 8 }}>
          <span className="badge">{t("admin.plans.subscribers", { count: users })}</span>
          <span style={{ fontWeight: 750, fontSize: "1.15rem" }}>{m !== null ? formatMoney(m, "USD", language) : "—"}</span>
        </div>
      </div>
      <form className="stack" onSubmit={s.submit}>
        <div className="row wrap" style={{ alignItems: "flex-start" }}>
          <div className="grow" style={{ minWidth: 140 }}>
            <TextField label={t("admin.plans.monthlyUsd")} inputMode="decimal" disabled={free} value={monthly} onChange={(e) => setMonthly(e.target.value)} error={m === null ? t("error.VALIDATION") : null} />
          </div>
          <div className="grow" style={{ minWidth: 140 }}>
            <TextField label={t("admin.plans.yearlyUsd")} inputMode="decimal" disabled={free} value={yearly} onChange={(e) => setYearly(e.target.value)} error={y === null ? t("error.VALIDATION") : null} />
          </div>
          <div className="grow" style={{ minWidth: 110 }}>
            <TextField label={t("admin.plans.trialDays")} type="number" min={0} max={90} value={trialDays} onChange={(e) => setTrial(Number(e.target.value))} />
          </div>
          <div className="grow" style={{ minWidth: 110 }}>
            <TextField label={t("admin.plans.maxMembers")} type="number" min={1} max={50} value={maxMembers} onChange={(e) => setMembers(Number(e.target.value))} />
          </div>
        </div>
        <Toggle label={t("admin.plans.active")} checked={active} disabled={free} onChange={setActive} />
        <button className="btn primary small" style={{ alignSelf: "flex-start" }} disabled={s.busy || m === null || y === null}>
          {t("common.save")}
        </button>
      </form>
    </section>
  );
}

function PlansTab({ reloadKey }: { reloadKey: number }) {
  const { toast, errorText } = useApp();
  const [plans, setPlans] = useState<AdminPlan[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    get<{ plans: AdminPlan[] }>("/api/admin/plans").then((r) => setPlans(r.plans)).catch((e) => toast(errorText(e), "error"));
    get<Overview>("/api/admin/overview").then((o) => setCounts(o.byPlan)).catch(() => undefined);
  }, [reloadKey, toast, errorText]);
  if (!plans) return <Spinner />;
  return (
    <div className="widgets" style={{ marginTop: 0, gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))" }}>
      {plans.map((p) => (
        <PlanEditor key={p.code + p.priceMonthlyMinor} plan={p} users={counts[p.code] ?? 0} onSaved={(np) => setPlans((ps) => ps!.map((x) => (x.code === np.code ? { ...x, ...np } : x)))} />
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- audit */

interface AuditEntry {
  id: string;
  action: string;
  actorEmail: string | null;
  actorRole: string | null;
  targetType?: string | null;
  targetId?: string | null;
  targetEmail?: string | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  createdAt: string;
}

function AuditTab({ reloadKey }: { reloadKey: number }) {
  const { t, language, toast, errorText } = useApp();
  const label = useAuditLabel();
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("");
  const [data, setData] = useState<{ entries: AuditEntry[]; hasMore: boolean } | null>(null);
  useEffect(() => {
    const id = setTimeout(() => {
      get(`/api/admin/audit?${new URLSearchParams({ page: String(page), action: filter })}`)
        .then(setData)
        .catch((e) => toast(errorText(e), "error"));
    }, 250);
    return () => clearTimeout(id);
  }, [page, filter, reloadKey, toast, errorText]);
  const filters = [
    { value: "", label: t("admin.users.filterAll") },
    { value: "admin.", label: "Admin" },
    { value: "auth.", label: t("settings.section.security") },
    { value: "privacy.", label: t("settings.section.privacy") },
  ];
  return (
    <div className="stack">
      <Segmented<string> label={t("admin.audit.action")} value={filter} onChange={(v) => { setFilter(v); setPage(1); }} options={filters} />
      <div className="card" style={{ padding: 0 }}>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t("admin.audit.when")}</th>
                <th>{t("admin.audit.action")}</th>
                <th>{t("admin.audit.actor")}</th>
                <th>{t("admin.audit.target")}</th>
                <th>IP</th>
              </tr>
            </thead>
            <tbody>
              {data?.entries.map((e) => (
                <tr key={e.id}>
                  <td className="small" style={{ whiteSpace: "nowrap" }}>{new Intl.DateTimeFormat(language, { dateStyle: "short", timeStyle: "short" }).format(new Date(e.createdAt))}</td>
                  <td>
                    <span className={`badge ${actionTone(e.action)}`}>{label(e.action)}</span>
                    <MetaChips meta={e.metadata} />
                  </td>
                  <td className="small">{e.actorEmail ?? e.actorRole ?? t("admin.audit.system")}</td>
                  <td className="small">{e.targetEmail ?? (e.targetType ? `${e.targetType}:${(e.targetId ?? "").slice(0, 8)}` : "—")}</td>
                  <td className="small mono">{e.ip ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="row between">
        <button className="btn small outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t("common.previous")}</button>
        <span className="small muted">{t("common.page", { page })}</span>
        <button className="btn small outline" disabled={!data?.hasMore} onClick={() => setPage(page + 1)}>{t("common.next")}</button>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- system */

interface SystemInfo {
  version: string;
  stage: number;
  environment: string;
  database: { dialect: string; latencyMs: number; users: number; sessions: number; auditEntries: number };
  uptimeSeconds: number;
  node: string;
  security: { adminRequireMfa: boolean; https: boolean };
  integrations: { id: string; status: "connected" | "devOnly" | "pending" }[];
  maintenance: { enabled: boolean; message: string; updatedAt: string | null };
}

function SystemTab({ reloadKey }: { reloadKey: number }) {
  const { t, toast, errorText, refresh } = useApp();
  const [s, setS] = useState<SystemInfo | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    get<SystemInfo>("/api/admin/system")
      .then((r) => {
        setS(r);
        setEnabled(r.maintenance.enabled);
        setMessage(r.maintenance.message);
      })
      .catch((e) => toast(errorText(e), "error"));
  }, [reloadKey, toast, errorText]);
  const save = useSubmit(() => put("/api/admin/system/maintenance", { enabled, message }), {
    async onSuccess() {
      toast(t("common.saved"));
      await refresh();
    },
  });
  if (!s) return <Spinner />;
  const uptime = s.uptimeSeconds > 86400 ? `${Math.floor(s.uptimeSeconds / 86400)}d` : s.uptimeSeconds > 3600 ? `${Math.floor(s.uptimeSeconds / 3600)}h` : `${Math.floor(s.uptimeSeconds / 60)}min`;
  return (
    <div className="stack">
      <div className="kpis">
        <Kpi tone="emerald" icon="globe" label={t("admin.sys.environment")} value={s.environment} sub={s.node} />
        <Kpi tone="teal" icon="box" label={t("admin.sys.database")} value={s.database.dialect} sub={t("admin.sys.latency", { ms: s.database.latencyMs })} />
        <Kpi tone="sky" icon="clock" label={t("admin.sys.uptime")} value={uptime} />
        <Kpi tone="violet" icon="tag" label={t("admin.sys.version")} value={`v${s.version}`} sub={t("common.stage", { stage: s.stage })} />
      </div>
      <p className="tiny faint">{t("admin.sys.records", { users: s.database.users, sessions: s.database.sessions, audit: s.database.auditEntries })}</p>
      <div className="admin-grid-2">
        <Card title={t("admin.sys.integrations")} icon="zap">
          <div className="list">
            {s.integrations.map((i) => (
              <div key={i.id} className="list-item">
                <span className={`status-dot ${i.status === "connected" ? "ok" : i.status === "devOnly" ? "warn" : "off"}`} />
                <span className="grow small" style={{ fontWeight: 600 }}>{t(`admin.sys.integration.${i.id}` as TranslationKey)}</span>
                <span className={`badge ${i.status === "connected" ? "accent" : i.status === "devOnly" ? "warning" : ""}`}>{t(`admin.sys.status.${i.status}` as TranslationKey)}</span>
              </div>
            ))}
          </div>
        </Card>
        <div className="stack">
          <Card title={t("admin.sys.maintenance")} icon="alert">
            <form className="stack" onSubmit={save.submit}>
              <p className="small muted">{t("admin.sys.maintenanceHint")}</p>
              <Toggle label={t("admin.sys.maintenance")} checked={enabled} onChange={setEnabled} />
              <TextField label={t("admin.sys.maintenanceMessage")} value={message} maxLength={300} onChange={(e) => setMessage(e.target.value)} />
              <button className="btn primary small" style={{ alignSelf: "flex-start" }} disabled={save.busy}>{t("common.save")}</button>
            </form>
          </Card>
          <Card title={t("admin.sys.security")} icon="shieldCheck">
            <div className="list">
              <div className="list-item"><span className={`status-dot ${s.security.adminRequireMfa ? "ok" : "warn"}`} /><span className="small">{t("admin.sys.mfaEnforced")}</span></div>
              <div className="list-item"><span className={`status-dot ${s.security.https ? "ok" : "warn"}`} /><span className="small">{t("admin.sys.https")}</span></div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- preview */

function PreviewTab() {
  const { me, t, refresh, toast, errorText } = useApp();
  async function setPreview(plan: string | null) {
    try {
      await post("/api/admin/preview", { plan });
      await refresh();
    } catch (e) {
      toast(errorText(e), "error");
    }
  }
  const current = me!.session.previewPlan;
  return (
    <Card title={t("admin.tab.preview")} icon="eye">
      <div className="stack">
        <p className="small muted">{t("admin.preview.body")}</p>
        <div className="field">
          <span className="label">{t("admin.preview.as")}</span>
          <div className="chips">
            <button className="chip" aria-pressed={current === null} onClick={() => setPreview(null)}>{t("admin.preview.off")}</button>
            {PLAN_CODES.map((c) => (
              <button key={c} className="chip" aria-pressed={current === c} onClick={() => setPreview(c)}>{c}</button>
            ))}
          </div>
        </div>
      </div>
    </Card>
  );
}

/* ---------------------------------------------------------------- page */

export function AdminPage() {
  const { me, t, language } = useApp();
  const [tab, setTab] = useState<Tab>("overview");
  const [reloadKey, setReloadKey] = useState(0);
  const [loadedAt, setLoadedAt] = useState(new Date().toISOString());
  const [gate, setGate] = useState<"checking" | "ok" | "mfa" | "forbidden">("checking");

  // O painel administrativo usa sempre o tema verde-escuro/preto.
  useEffect(() => {
    setThemeOverride("dark");
    return () => setThemeOverride(null);
  }, []);

  useEffect(() => {
    get("/api/admin/plans")
      .then(() => setGate("ok"))
      .catch((e) => setGate(e instanceof ApiError && e.code === "ADMIN_MFA_REQUIRED" ? "mfa" : "forbidden"));
  }, [me?.user.mfaEnabled, me?.session.mfaVerified]);

  if (me!.user.role !== "admin" || gate === "forbidden") {
    return <div className="card center"><p>{t("error.FORBIDDEN")}</p></div>;
  }
  return (
    <div className="rise">
      <section className="admin-hero">
        <div className="row between wrap" style={{ position: "relative", zIndex: 1 }}>
          <div>
            <div className="row" style={{ gap: 8 }}>
              <span className="pulse" />
              <span className="tiny" style={{ color: "#8fd6b6", letterSpacing: "0.08em", textTransform: "uppercase" }}>{t("admin.subtitle")}</span>
            </div>
            <h1 style={{ marginTop: 6 }}>{t("admin.title")}</h1>
            <p className="small">{t("admin.updatedAt", { when: relativeTime(loadedAt, language) })}</p>
          </div>
          {gate === "ok" && (
            <button
              className="btn outline small"
              style={{ color: "#e7f3ed", borderColor: "rgb(255 255 255 / 0.2)" }}
              onClick={() => {
                setReloadKey((k) => k + 1);
                setLoadedAt(new Date().toISOString());
              }}
            >
              <Icon name="repeat" size={16} /> {t("admin.refresh")}
            </button>
          )}
        </div>
      </section>
      {gate === "checking" && <Spinner />}
      {gate === "mfa" && (
        <div className="notice warning">
          <Icon name="shield" />
          <div className="stack tight">
            <span>{t("error.ADMIN_MFA_REQUIRED")}</span>
            <Link to="/profile/security" className="btn small dark" title={t("settings.section.security")}>{t("settings.section.security")}</Link>
          </div>
        </div>
      )}
      {gate === "ok" && (
        <>
          <div className="tabs" role="tablist">
            {TABS.map((x) => (
              <button key={x} role="tab" aria-selected={tab === x} onClick={() => setTab(x)}>
                <span className="row" style={{ gap: 6 }}>
                  <Icon name={TAB_ICONS[x]} size={16} /> {t(`admin.tab.${x}` as TranslationKey)}
                </span>
              </button>
            ))}
          </div>
          {tab === "overview" && <OverviewTab reloadKey={reloadKey} goUsers={() => setTab("users")} />}
          {tab === "users" && <UsersTab reloadKey={reloadKey} />}
          {tab === "announcements" && <AnnouncementsTab reloadKey={reloadKey} />}
          {tab === "plans" && <PlansTab reloadKey={reloadKey} />}
          {tab === "audit" && <AuditTab reloadKey={reloadKey} />}
          {tab === "system" && <SystemTab reloadKey={reloadKey} />}
          {tab === "roadmap" && <RoadmapContent admin />}
          {tab === "preview" && <PreviewTab />}
        </>
      )}
    </div>
  );
}
