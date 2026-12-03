import { useEffect, useState } from "react";
import { Icon } from "../icons.tsx";
import { Link } from "../router.tsx";
import { useApp } from "../store.tsx";
import { get, post, patch, ApiError } from "../api.ts";
import { Card, Sheet, TextField, SelectField, Toggle, Spinner, useSubmit } from "../components/ui.tsx";
import { relativeTime } from "../options.ts";
import { PLAN_CODES, countryName, formatMoney, LANGUAGE_LABELS, isLanguage } from "@onoobi/shared";
import type { TranslationKey } from "@onoobi/shared";

const TABS = ["overview", "users", "plans", "audit", "preview"] as const;
type Tab = (typeof TABS)[number];

interface Overview {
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

function HBars({ rows }: { rows: { label: string; n: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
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

function OverviewTab() {
  const { t, language, toast, errorText } = useApp();
  const [o, setO] = useState<Overview | null>(null);
  useEffect(() => {
    get<Overview>("/api/admin/overview").then(setO).catch((e) => toast(errorText(e), "error"));
  }, [toast, errorText]);
  if (!o) return <Spinner />;
  const max = Math.max(1, ...o.signupsByDay.map((d) => d.count));
  const kpis = [
    ["admin.metric.totalUsers", o.totalUsers],
    ["admin.metric.active7d", o.active7d],
    ["admin.metric.active30d", o.active30d],
    ["admin.metric.new30d", o.new30d],
    ["admin.metric.mfaAdoption", o.totalUsers ? `${Math.round((o.mfaEnabled / o.totalUsers) * 100)}%` : "—"],
    ["admin.metric.suspended", o.suspendedOrBlocked],
    ["admin.metric.paid", o.revenue.paidSubscribers],
    ["admin.metric.mrr", o.revenue.mrrMinor === null ? "—" : formatMoney(o.revenue.mrrMinor, "USD", language)],
  ] as const;
  return (
    <div className="stack">
      <div className="kpis">
        {kpis.map(([k, v]) => (
          <div key={k} className="kpi">
            <div className="tiny muted">{t(k)}</div>
            <div className="v">{v}</div>
          </div>
        ))}
      </div>
      {!o.revenue.connected && (
        <div className="notice warning">
          <Icon name="info" />
          <span>{t("admin.metric.revenuePending")}</span>
        </div>
      )}
      <Card title={t("admin.metric.signupsChart")} icon="chart">
        <div className="bars" role="img" aria-label={t("admin.metric.signupsChart")}>
          {o.signupsByDay.map((d) => (
            <div key={d.date} style={{ height: `${(d.count / max) * 100}%` }} title={`${d.date}: ${d.count}`} />
          ))}
        </div>
        <div className="row between tiny faint" style={{ marginTop: 6 }}>
          <span>{o.signupsByDay[0]?.date}</span>
          <span>{o.signupsByDay.at(-1)?.date}</span>
        </div>
      </Card>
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

interface AdminUser {
  id: string;
  email: string;
  role: string;
  status: string;
  mfaEnabled: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  country: string | null;
  plan: string;
  planUntil: string | null;
}

function UserActionSheet({ user, onClose, onDone }: { user: AdminUser | null; onClose(): void; onDone(): void }) {
  const { t, toast } = useApp();
  const [action, setAction] = useState<"suspended" | "blocked" | "active" | "revoke" | "plan">("suspended");
  const [reason, setReason] = useState("");
  const [plan, setPlan] = useState("PLUS");
  const [until, setUntil] = useState(() => new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10));
  useEffect(() => {
    setReason("");
    setAction(user?.status === "active" ? "suspended" : "active");
  }, [user]);
  const s = useSubmit(
    () => {
      if (!user) return Promise.resolve();
      if (action === "revoke") return post(`/api/admin/users/${user.id}/revoke-sessions`, { reason });
      if (action === "plan") return post(`/api/admin/users/${user.id}/plan`, { plan, until: new Date(until + "T23:59:59Z").toISOString(), reason });
      return post(`/api/admin/users/${user.id}/status`, { status: action, reason });
    },
    {
      onSuccess() {
        toast(t("admin.action.done"));
        onDone();
      },
    },
  );
  if (!user) return null;
  const options = [
    ...(user.status === "active"
      ? [
          { value: "suspended", label: t("admin.action.suspend") },
          { value: "blocked", label: t("admin.action.block") },
        ]
      : [{ value: "active", label: t("admin.action.reactivate") }]),
    { value: "revoke", label: t("admin.action.revokeSessions") },
    { value: "plan", label: t("admin.action.grantPlan") },
  ];
  return (
    <Sheet open onClose={onClose} title={user.email}>
      <form className="stack" style={{ marginTop: 12 }} onSubmit={s.submit}>
        <SelectField label={t("admin.audit.action")} value={action} onChange={(e) => setAction(e.target.value as typeof action)} options={options} />
        {action === "plan" && (
          <>
            <SelectField label={t("admin.users.plan")} value={plan} onChange={(e) => setPlan(e.target.value)} options={PLAN_CODES.map((c) => ({ value: c, label: c }))} />
            {plan !== "FREE" && <TextField label={t("admin.action.until")} type="date" value={until} onChange={(e) => setUntil(e.target.value)} required />}
          </>
        )}
        <TextField label={t("admin.action.reason")} value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={500} required />
        <button className={`btn ${action === "blocked" || action === "suspended" ? "danger" : "primary"}`} disabled={s.busy || reason.trim().length < 3}>
          {t("common.confirm")}
        </button>
      </form>
    </Sheet>
  );
}

function UsersTab() {
  const { t, language, toast, errorText } = useApp();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ total: number; pageSize: number; users: AdminUser[] } | null>(null);
  const [selected, setSelected] = useState<AdminUser | null>(null);
  const load = () =>
    get(`/api/admin/users?${new URLSearchParams({ q, page: String(page) })}`)
      .then(setData)
      .catch((e) => toast(errorText(e), "error"));
  useEffect(() => {
    const id = setTimeout(load, 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, page]);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <div className="stack">
      <div className="notice">
        <Icon name="lock" />
        <span>{t("admin.users.privacyNote")}</span>
      </div>
      <TextField label={t("admin.users.search")} type="search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      <div className="card" style={{ padding: 0 }}>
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
              {data?.users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{u.email}</div>
                    <div className="tiny faint">
                      {t(`admin.role.${u.role}` as TranslationKey)} {u.mfaEnabled ? "· 2FA" : ""}
                    </div>
                  </td>
                  <td>
                    <span className={`badge ${u.status === "active" ? "accent" : "danger"}`}>{t(`admin.status.${u.status}` as TranslationKey)}</span>
                  </td>
                  <td>
                    {u.plan}
                    {u.planUntil && <div className="tiny faint">→ {u.planUntil.slice(0, 10)}</div>}
                  </td>
                  <td>{u.country ? countryName(u.country, language) : "—"}</td>
                  <td className="small">{new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(new Date(u.createdAt))}</td>
                  <td className="small">{u.lastLoginAt ? relativeTime(u.lastLoginAt, language) : t("admin.users.never")}</td>
                  <td>
                    {u.role !== "admin" && (
                      <button className="btn small outline" onClick={() => setSelected(u)}>
                        {t("common.edit")}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="row between">
        <button className="btn small outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          {t("common.previous")}
        </button>
        <span className="small muted">
          {t("common.page", { page })} / {pages} · {data?.total ?? 0}
        </span>
        <button className="btn small outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>
          {t("common.next")}
        </button>
      </div>
      <UserActionSheet
        user={selected}
        onClose={() => setSelected(null)}
        onDone={() => {
          setSelected(null);
          load();
        }}
      />
    </div>
  );
}

interface AdminPlan {
  code: string;
  priceMonthlyMinor: number;
  priceYearlyMinor: number;
  trialDays: number;
  maxMembers: number;
  active: boolean;
  currency: string;
}

function PlanEditor({ plan, onSaved }: { plan: AdminPlan; onSaved(p: AdminPlan): void }) {
  const { t, toast, language } = useApp();
  const [f, setF] = useState(plan);
  const num = (k: keyof AdminPlan) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: Number(e.target.value) }));
  const s = useSubmit(
    () =>
      patch<{ plan: AdminPlan }>(`/api/admin/plans/${plan.code}`, {
        priceMonthlyMinor: f.priceMonthlyMinor,
        priceYearlyMinor: f.priceYearlyMinor,
        trialDays: f.trialDays,
        maxMembers: f.maxMembers,
        active: f.active,
      }),
    {
      onSuccess(r) {
        onSaved(r.plan);
        toast(t("common.saved"));
      },
    },
  );
  const free = plan.code === "FREE";
  return (
    <Card title={plan.code} icon="star" action={<span className="small muted">{formatMoney(f.priceMonthlyMinor || 0, plan.currency, language)}</span>}>
      <form className="stack" onSubmit={s.submit}>
        <div className="row wrap" style={{ alignItems: "flex-start" }}>
          <div className="grow" style={{ minWidth: 160 }}>
            <TextField label={t("admin.plans.monthly")} type="number" min={0} step={1} disabled={free} value={f.priceMonthlyMinor} onChange={num("priceMonthlyMinor")} />
          </div>
          <div className="grow" style={{ minWidth: 160 }}>
            <TextField label={t("admin.plans.yearly")} type="number" min={0} step={1} disabled={free} value={f.priceYearlyMinor} onChange={num("priceYearlyMinor")} />
          </div>
          <div className="grow" style={{ minWidth: 120 }}>
            <TextField label={t("admin.plans.trialDays")} type="number" min={0} max={90} value={f.trialDays} onChange={num("trialDays")} />
          </div>
          <div className="grow" style={{ minWidth: 120 }}>
            <TextField label={t("admin.plans.maxMembers")} type="number" min={1} max={50} value={f.maxMembers} onChange={num("maxMembers")} />
          </div>
        </div>
        <Toggle label={t("admin.plans.active")} checked={f.active} disabled={free} onChange={(v) => setF((x) => ({ ...x, active: v }))} />
        <button className="btn primary small" style={{ alignSelf: "flex-start" }} disabled={s.busy}>
          {t("common.save")}
        </button>
      </form>
    </Card>
  );
}

function PlansTab() {
  const { toast, errorText } = useApp();
  const [plans, setPlans] = useState<AdminPlan[] | null>(null);
  useEffect(() => {
    get<{ plans: AdminPlan[] }>("/api/admin/plans").then((r) => setPlans(r.plans)).catch((e) => toast(errorText(e), "error"));
  }, [toast, errorText]);
  if (!plans) return <Spinner />;
  return (
    <div className="stack">
      {plans.map((p) => (
        <PlanEditor key={p.code} plan={p} onSaved={(np) => setPlans((ps) => ps!.map((x) => (x.code === np.code ? np : x)))} />
      ))}
    </div>
  );
}

interface AuditEntry {
  id: string;
  action: string;
  actorEmail: string | null;
  actorRole: string | null;
  targetType: string | null;
  targetId: string | null;
  targetEmail: string | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  createdAt: string;
}

function AuditTab() {
  const { t, language, toast, errorText } = useApp();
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
  }, [page, filter, toast, errorText]);
  return (
    <div className="stack">
      <TextField label={t("admin.audit.action")} placeholder="auth. / admin. / privacy." value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1); }} />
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
                  <td className="small" style={{ whiteSpace: "nowrap" }}>{new Intl.DateTimeFormat(language, { dateStyle: "short", timeStyle: "medium" }).format(new Date(e.createdAt))}</td>
                  <td>
                    <code className="small">{e.action}</code>
                    {Object.keys(e.metadata).length > 0 && <div className="tiny faint mono">{JSON.stringify(e.metadata)}</div>}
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
        <button className="btn small outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          {t("common.previous")}
        </button>
        <span className="small muted">{t("common.page", { page })}</span>
        <button className="btn small outline" disabled={!data?.hasMore} onClick={() => setPage(page + 1)}>
          {t("common.next")}
        </button>
      </div>
    </div>
  );
}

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
            <button className="chip" aria-pressed={current === null} onClick={() => setPreview(null)}>
              {t("admin.preview.off")}
            </button>
            {PLAN_CODES.map((c) => (
              <button key={c} className="chip" aria-pressed={current === c} onClick={() => setPreview(c)}>
                {c}
              </button>
            ))}
          </div>
        </div>
      </div>
    </Card>
  );
}

export function AdminPage() {
  const { me, t } = useApp();
  const [tab, setTab] = useState<Tab>("overview");
  const [gate, setGate] = useState<"checking" | "ok" | "mfa" | "forbidden">("checking");
  useEffect(() => {
    get("/api/admin/plans")
      .then(() => setGate("ok"))
      .catch((e) => setGate(e instanceof ApiError && e.code === "ADMIN_MFA_REQUIRED" ? "mfa" : "forbidden"));
  }, [me?.user.mfaEnabled, me?.session.mfaVerified]);

  if (me!.user.role !== "admin" || gate === "forbidden") {
    return (
      <div className="card center">
        <p>{t("error.FORBIDDEN")}</p>
      </div>
    );
  }
  return (
    <div className="rise">
      <div className="page-head">
        <div>
          <h1>{t("admin.title")}</h1>
        </div>
      </div>
      {gate === "checking" && <Spinner />}
      {gate === "mfa" && (
        <div className="notice warning">
          <Icon name="shield" />
          <div className="stack tight">
            <span>{t("error.ADMIN_MFA_REQUIRED")}</span>
            <Link to="/profile/security" className="btn small dark" title={t("settings.section.security")}>
              {t("settings.section.security")}
            </Link>
          </div>
        </div>
      )}
      {gate === "ok" && (
        <>
          <div className="tabs" role="tablist">
            {TABS.map((x) => (
              <button key={x} role="tab" aria-selected={tab === x} onClick={() => setTab(x)}>
                {t(`admin.tab.${x}` as TranslationKey)}
              </button>
            ))}
          </div>
          {tab === "overview" && <OverviewTab />}
          {tab === "users" && <UsersTab />}
          {tab === "plans" && <PlansTab />}
          {tab === "audit" && <AuditTab />}
          {tab === "preview" && <PreviewTab />}
        </>
      )}
    </div>
  );
}
