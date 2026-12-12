import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Icon } from "../icons.tsx";
import { Link, navigate, useLocation } from "../router.tsx";
import { useApp, useMePatch } from "../store.tsx";
import { get, patch, post, del, ApiError } from "../api.ts";
import { Card, TextField, PasswordField, SelectField, Toggle, Segmented, Avatar, useSubmit, Spinner } from "../components/ui.tsx";
import { countryOptions, currencyOptions, timezoneOptions, languageOptions, resizeImage, relativeTime } from "../options.ts";
import {
  ACCENT_COLORS,
  PALETTES,
  TEXT_SCALES,
  THEMES,
  PERSONAL_GOALS,
  RESIDENCE_TYPES,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CHANNELS,
  COUNTRY_DEFAULTS,
  formatMoney,
  isLanguage,
  passwordIssues,
} from "@onoobi/shared";
import type { PersonalGoal, ResidenceType, SessionDto, TranslationKey, NotificationPrefs, Theme, Palette } from "@onoobi/shared";

const SECTIONS = [
  { id: "profile", icon: "user" },
  { id: "preferences", icon: "globe" },
  { id: "appearance", icon: "palette" },
  { id: "notifications", icon: "bell" },
  { id: "security", icon: "shield" },
  { id: "privacy", icon: "lock" },
  { id: "plan", icon: "star" },
  { id: "about", icon: "info" },
] as const;

function ProfileSection() {
  const { me, t, toast } = useApp();
  const patchMe = useMePatch();
  const p = me!.profile;
  const [form, setForm] = useState({
    displayName: p.displayName ?? "",
    profession: p.profession ?? "",
    country: p.country ?? "",
    state: p.state ?? "",
    city: p.city ?? "",
    residenceType: p.residenceType ?? "",
  });
  const [goals, setGoals] = useState<PersonalGoal[]>(p.goals);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = useSubmit(
    () =>
      patch("/api/me/profile", {
        displayName: form.displayName || null,
        profession: form.profession || null,
        country: form.country || null,
        state: form.state || null,
        city: form.city || null,
        residenceType: (form.residenceType || null) as ResidenceType | null,
        goals,
      }),
    {
      onSuccess(r) {
        patchMe((m) => ({ ...m, profile: r.profile }));
        toast(t("common.saved"));
      },
    },
  );
  async function onPhoto(file?: File, remove = false) {
    try {
      const avatarDataUrl = remove ? null : file ? await resizeImage(file) : null;
      const r = await patch("/api/me/profile", { avatarDataUrl });
      patchMe((m) => ({ ...m, profile: r.profile }));
      toast(t("common.saved"));
    } catch (e) {
      toast(e instanceof ApiError ? t("error.VALIDATION") : t("error.INTERNAL"), "error");
    }
  }
  return (
    <form className="stack" onSubmit={save.submit}>
      <Card>
        <div className="row">
          <Avatar name={p.displayName ?? me!.user.email} src={p.avatarDataUrl} size="lg" />
          <div className="stack tight">
            <strong>{p.displayName ?? me!.user.email}</strong>
            <span className="small muted">{me!.user.email}</span>
            <div className="row">
              <label className="btn outline small">
                <Icon name="camera" size={16} /> {t("field.photo.change")}
                <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => onPhoto(e.target.files?.[0])} />
              </label>
              {p.avatarDataUrl && (
                <button type="button" className="btn ghost small" onClick={() => onPhoto(undefined, true)}>
                  {t("field.photo.remove")}
                </button>
              )}
            </div>
          </div>
        </div>
      </Card>
      <Card>
        <div className="stack">
          <TextField label={t("field.name")} value={form.displayName} maxLength={80} onChange={set("displayName")} />
          <TextField label={t("field.profession")} value={form.profession} maxLength={80} onChange={set("profession")} />
          <SelectField label={t("field.country")} value={form.country} onChange={set("country")} options={countryOptions(me!.preferences.language)} placeholder={t("common.select")} />
          <div className="row wrap" style={{ alignItems: "flex-start" }}>
            <div className="grow" style={{ minWidth: 200 }}>
              <TextField label={t("field.state")} value={form.state} maxLength={80} onChange={set("state")} />
            </div>
            <div className="grow" style={{ minWidth: 200 }}>
              <TextField label={t("field.city")} value={form.city} maxLength={80} onChange={set("city")} />
            </div>
          </div>
          <SelectField
            label={t("field.residenceType")}
            value={form.residenceType}
            onChange={set("residenceType")}
            options={RESIDENCE_TYPES.map((r) => ({ value: r, label: t(`residence.${r}` as TranslationKey) }))}
            placeholder={t("common.select")}
          />
          <div className="field">
            <span className="label">{t("field.goals")}</span>
            <div className="chips">
              {PERSONAL_GOALS.map((g) => (
                <button key={g} type="button" className="chip" aria-pressed={goals.includes(g)} onClick={() => setGoals((cur) => (cur.includes(g) ? cur.filter((x) => x !== g) : [...cur, g]))}>
                  {t(`goal.${g}` as TranslationKey)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Card>
      <button className="btn primary" disabled={save.busy}>
        {t("common.save")}
      </button>
    </form>
  );
}

function PreferencesSection() {
  const { me, t, toast } = useApp();
  const patchMe = useMePatch();
  const pr = me!.preferences;
  const [language, setLanguage] = useState(pr.language);
  const [currency, setCurrency] = useState(pr.currency);
  const [timezone, setTimezone] = useState(pr.timezone);
  const save = useSubmit(() => patch("/api/me/preferences", { language, currency, timezone }), {
    onSuccess(r) {
      patchMe((m) => ({ ...m, preferences: r.preferences }));
      toast(t("common.saved"));
    },
  });
  const suggestion = me!.profile.country ? COUNTRY_DEFAULTS[me!.profile.country] : undefined;
  return (
    <form className="stack" onSubmit={save.submit}>
      <Card>
        <div className="stack">
          <SelectField label={t("field.language")} value={language} onChange={(e) => isLanguage(e.target.value) && setLanguage(e.target.value)} options={languageOptions} />
          <SelectField
            label={t("field.currency")}
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            options={currencyOptions(pr.language)}
            hint={formatMoney(123456, currency, language)}
          />
          {suggestion && suggestion.currency !== currency && (
            <button type="button" className="btn ghost small" style={{ alignSelf: "flex-start" }} onClick={() => setCurrency(suggestion.currency)}>
              {suggestion.currency}?
            </button>
          )}
          <SelectField
            label={t("field.timezone")}
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            options={timezoneOptions()}
            hint={new Intl.DateTimeFormat(language, { dateStyle: "full", timeStyle: "short", timeZone: timezone }).format(new Date())}
          />
        </div>
      </Card>
      <button className="btn primary" disabled={save.busy}>
        {t("common.save")}
      </button>
    </form>
  );
}

/** Amostras das paletas: fundo + três cores de destaque. */
const PALETTE_PREVIEW: Record<Palette, string[]> = {
  auto: ["linear-gradient(90deg, #F4F6F8 50%, #040706 50%)", "#059669", "#10B981", "#64748B"],
  midnight: ["linear-gradient(135deg, #0c4a3a, #020504)", "#10B981", "#6EE7B7", "#12211C"],
  emerald: ["linear-gradient(135deg, #059669, #022c1f)", "#34D399", "#A7F3D0", "#0B3326"],
  clean_white: ["linear-gradient(135deg, #FFFFFF, #EEF2F5)", "#059669", "#101418", "#E3E8EE"],
  ocean_blue: ["linear-gradient(135deg, #123a7a, #040a17)", "#10B981", "#60A5FA", "#13223D"],
  black_premium: ["linear-gradient(135deg, #1c1c1c, #000000)", "#10B981", "#F5F5F5", "#222222"],
  custom: ["linear-gradient(135deg, #64748B, #1E293B)", "#10B981", "#F59E0B", "#EC4899"],
};

function AppearanceSection() {
  const { me, t, toast, errorText } = useApp();
  const patchMe = useMePatch();
  const pr = me!.preferences;
  async function update(body: Record<string, unknown>) {
    try {
      const r = await patch("/api/me/preferences", body);
      patchMe((m) => ({ ...m, preferences: r.preferences }));
    } catch (e) {
      toast(errorText(e), "error");
    }
  }
  return (
    <Card>
      <div className="stack">
        <div className="field">
          <span className="label">{t("appearance.palette")}</span>
          <div className="palettes" role="group" aria-label={t("appearance.palette")}>
            {PALETTES.map((p) => (
              <button key={p} type="button" className="palette-opt" aria-pressed={pr.palette === p} onClick={() => update({ palette: p })}>
                <span className="sw" style={{ background: PALETTE_PREVIEW[p][0] }}>
                  {PALETTE_PREVIEW[p].slice(1).map((c, i) => (
                    <i key={i} style={{ background: p === "custom" && i === 0 ? pr.accentColor : c }} />
                  ))}
                </span>
                <strong>{t(`palette.${p}` as TranslationKey)}</strong>
                <span>{t(`palette.${p}.desc` as TranslationKey)}</span>
              </button>
            ))}
          </div>
        </div>
        {pr.palette === "custom" && (
          <>
            <div className="field">
              <span className="label">{t("appearance.customMode")}</span>
              <Segmented<Theme> label={t("appearance.customMode")} value={pr.theme} onChange={(v) => update({ theme: v })} options={THEMES.map((th) => ({ value: th, label: t(`appearance.theme.${th}` as TranslationKey) }))} />
            </div>
            <div className="field">
              <span className="label">{t("appearance.accent")}</span>
              <div className="swatches">
                {ACCENT_COLORS.map((c) => (
                  <button key={c} type="button" className="swatch" style={{ background: c }} aria-pressed={pr.accentColor.toUpperCase() === c} aria-label={c} onClick={() => update({ accentColor: c })} />
                ))}
                <input type="color" className="swatch" aria-label={t("appearance.accent")} value={pr.accentColor} onChange={(e) => update({ accentColor: e.target.value })} />
              </div>
            </div>
          </>
        )}
        <div className="field">
          <span className="label">{t("appearance.textSize")}</span>
          <Segmented<number>
            label={t("appearance.textSize")}
            value={pr.textScale}
            onChange={(v) => update({ textScale: v })}
            options={TEXT_SCALES.map((s) => ({ value: s, label: t(`appearance.textSize.${s}` as TranslationKey) }))}
          />
        </div>
        <div className="list">
          <Toggle label={t("appearance.highContrast")} checked={pr.highContrast} onChange={(v) => update({ highContrast: v })} />
          <Toggle label={t("appearance.reduceMotion")} checked={pr.reduceMotion} onChange={(v) => update({ reduceMotion: v })} />
        </div>
      </div>
    </Card>
  );
}

function NotificationsSection() {
  const { me, t, toast } = useApp();
  const patchMe = useMePatch();
  const [prefs, setPrefs] = useState<NotificationPrefs>(me!.preferences.notificationPrefs);
  const save = useSubmit(() => patch("/api/me/preferences", { notificationPrefs: prefs }), {
    onSuccess(r) {
      patchMe((m) => ({ ...m, preferences: r.preferences }));
      toast(t("common.saved"));
    },
  });
  return (
    <form className="stack" onSubmit={save.submit}>
      <div className="notice">
        <Icon name="info" />
        <span>{t("notifPrefs.deliveryNote")}</span>
      </div>
      <Card>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th />
                {NOTIFICATION_CHANNELS.map((c) => (
                  <th key={c}>{t(`channel.${c}` as TranslationKey)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {NOTIFICATION_CATEGORIES.map((cat) => (
                <tr key={cat}>
                  <td style={{ fontWeight: 600 }}>{t(`notifCat.${cat}` as TranslationKey)}</td>
                  {NOTIFICATION_CHANNELS.map((ch) => (
                    <td key={ch}>
                      <span className="switch">
                        <input
                          type="checkbox"
                          role="switch"
                          aria-label={`${t(`notifCat.${cat}` as TranslationKey)} — ${t(`channel.${ch}` as TranslationKey)}`}
                          checked={prefs.categories[cat][ch]}
                          disabled={cat === "security" && ch === "inApp"}
                          onChange={(e) => setPrefs((p) => ({ ...p, categories: { ...p.categories, [cat]: { ...p.categories[cat], [ch]: e.target.checked } } }))}
                        />
                        <span />
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card>
        <div className="list">
          <Toggle label={t("notifPrefs.quietHours")} checked={prefs.quietHours.enabled} onChange={(v) => setPrefs((p) => ({ ...p, quietHours: { ...p.quietHours, enabled: v } }))} />
          {prefs.quietHours.enabled && (
            <div className="row" style={{ padding: "12px 0" }}>
              <TextField label={t("notifPrefs.from")} type="time" value={prefs.quietHours.start} onChange={(e) => setPrefs((p) => ({ ...p, quietHours: { ...p.quietHours, start: e.target.value } }))} />
              <TextField label={t("notifPrefs.to")} type="time" value={prefs.quietHours.end} onChange={(e) => setPrefs((p) => ({ ...p, quietHours: { ...p.quietHours, end: e.target.value } }))} />
            </div>
          )}
          <Toggle label={t("notifPrefs.hideSensitive")} checked={prefs.hideSensitiveOnLockScreen} onChange={(v) => setPrefs((p) => ({ ...p, hideSensitiveOnLockScreen: v }))} />
        </div>
      </Card>
      <button className="btn primary" disabled={save.busy}>
        {t("common.save")}
      </button>
    </form>
  );
}

function MfaCard() {
  const { me, t, toast, refresh } = useApp();
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [disabling, setDisabling] = useState(false);
  const [password, setPassword] = useState("");
  const start = useSubmit(() => post("/api/me/mfa/setup"), { onSuccess: setSetup });
  const enable = useSubmit(() => post<{ recoveryCodes: string[] }>("/api/me/mfa/enable", { code }), {
    onSuccess(r) {
      setCodes(r.recoveryCodes);
      setSetup(null);
      setCode("");
    },
  });
  const disable = useSubmit(() => post("/api/me/mfa/disable", { password, code }), {
    async onSuccess() {
      setDisabling(false);
      setPassword("");
      setCode("");
      await refresh();
      toast(t("common.saved"));
    },
  });

  if (codes) {
    return (
      <Card title={t("security.mfa.recoveryTitle")} icon="key">
        <div className="stack">
          <p className="small muted">{t("security.mfa.recoveryBody")}</p>
          <div className="code-grid">
            {codes.map((c) => (
              <code key={c}>{c}</code>
            ))}
          </div>
          <div className="row wrap">
            <button
              className="btn outline small"
              onClick={() => navigator.clipboard?.writeText(codes.join("\n")).then(() => toast(t("common.copied")))}
            >
              <Icon name="copy" size={16} /> {t("common.copy")}
            </button>
            <button
              className="btn primary small"
              onClick={async () => {
                setCodes(null);
                await refresh();
              }}
            >
              {t("security.mfa.recoveryDone")}
            </button>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card title={t("security.mfa.title")} icon="shieldCheck" action={<span className={`badge ${me!.user.mfaEnabled ? "accent" : "warning"}`}>{me!.user.mfaEnabled ? t("common.enabled") : t("common.disabled")}</span>}>
      <div className="stack">
        <p className="small muted">{me!.user.mfaEnabled ? t("security.mfa.on") : t("security.mfa.off")}</p>
        {!me!.user.mfaEnabled && !setup && (
          <button className="btn primary" style={{ alignSelf: "flex-start" }} onClick={() => start.submit()} disabled={start.busy}>
            {t("security.mfa.enable")}
          </button>
        )}
        {setup && (
          <form className="stack" onSubmit={enable.submit}>
            <p className="small">{t("security.mfa.setupStep1")}</p>
            <a className="btn outline small" style={{ alignSelf: "flex-start" }} href={setup.otpauthUrl}>
              <Icon name="key" size={16} /> {t("security.mfa.openApp")}
            </a>
            <div className="field">
              <span className="label">{t("security.mfa.secret")}</span>
              <div className="row">
                <div className="secret-box grow" data-testid="mfa-secret">{setup.secret.replace(/(.{4})/g, "$1 ").trim()}</div>
                <button type="button" className="btn icon outline" aria-label={t("common.copy")} onClick={() => navigator.clipboard?.writeText(setup.secret).then(() => toast(t("common.copied")))}>
                  <Icon name="copy" />
                </button>
              </div>
            </div>
            <p className="small">{t("security.mfa.setupStep2")}</p>
            <TextField label={t("auth.mfa.code")} className="input code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
            <div className="row">
              <button type="button" className="btn ghost" onClick={() => setSetup(null)}>
                {t("common.cancel")}
              </button>
              <button className="btn primary" disabled={enable.busy || code.length !== 6}>
                {t("common.confirm")}
              </button>
            </div>
          </form>
        )}
        {me!.user.mfaEnabled && !disabling && (
          <button className="btn outline" style={{ alignSelf: "flex-start" }} onClick={() => setDisabling(true)}>
            {t("security.mfa.disable")}
          </button>
        )}
        {disabling && (
          <form className="stack" onSubmit={disable.submit}>
            <PasswordField label={t("security.confirmWithPassword")} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            <TextField label={t("auth.mfa.code")} autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required />
            <div className="row">
              <button type="button" className="btn ghost" onClick={() => setDisabling(false)}>
                {t("common.cancel")}
              </button>
              <button className="btn danger" disabled={disable.busy}>
                {t("security.mfa.disable")}
              </button>
            </div>
          </form>
        )}
      </div>
    </Card>
  );
}

function PasswordCard() {
  const { me, t, toast } = useApp();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const s = useSubmit(() => post("/api/me/password", { currentPassword: current, newPassword: next }), {
    onSuccess() {
      setCurrent("");
      setNext("");
      toast(t("security.password.done"));
    },
  });
  return (
    <Card title={t("security.password.title")} icon="key">
      <form className="stack" onSubmit={s.submit}>
        <PasswordField label={t("security.password.current")} autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        <PasswordField
          label={t("security.password.new")}
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          required
          hint={next ? passwordIssues(next, me!.user.email).map((i) => t(`password.${i}` as TranslationKey)).join(" · ") || "✓" : undefined}
        />
        <button className="btn primary" style={{ alignSelf: "flex-start" }} disabled={s.busy || passwordIssues(next, me!.user.email).length > 0}>
          {t("security.password.submit")}
        </button>
      </form>
    </Card>
  );
}

function SessionsCard() {
  const { t, toast, errorText, language } = useApp();
  const [sessions, setSessions] = useState<SessionDto[] | null>(null);
  const load = () => get<{ sessions: SessionDto[] }>("/api/me/sessions").then((r) => setSessions(r.sessions));
  useEffect(() => {
    load().catch((e) => toast(errorText(e), "error"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function revoke(id: string) {
    try {
      await del(`/api/me/sessions/${id}`);
      toast(t("security.sessions.revoked"));
      await load();
    } catch (e) {
      toast(errorText(e), "error");
    }
  }
  async function revokeOthers() {
    try {
      await post("/api/me/sessions/revoke-others");
      toast(t("security.sessions.revoked"));
      await load();
    } catch (e) {
      toast(errorText(e), "error");
    }
  }
  return (
    <Card title={t("security.sessions.title")} icon="monitor">
      {!sessions ? (
        <Spinner />
      ) : (
        <>
          <div className="list">
            {sessions.map((s) => (
              <div key={s.id} className="list-item">
                <span className="card-icon">
                  <Icon name={/iPhone|Android/.test(s.deviceLabel) ? "phone" : "monitor"} size={18} />
                </span>
                <div className="grow">
                  <div className="row wrap" style={{ gap: 8 }}>
                    <strong className="small">{s.deviceLabel}</strong>
                    {s.current && <span className="badge accent">{t("security.sessions.thisDevice")}</span>}
                  </div>
                  <div className="tiny muted">
                    {t("security.sessions.lastActive", { when: relativeTime(s.lastSeenAt, language) })}
                    {s.ip ? ` · ${s.ip}` : ""}
                  </div>
                </div>
                {!s.current && (
                  <button className="btn small outline" onClick={() => revoke(s.id)}>
                    {t("security.sessions.revoke")}
                  </button>
                )}
              </div>
            ))}
          </div>
          {sessions.length > 1 && (
            <button className="btn outline small" style={{ marginTop: 12 }} onClick={revokeOthers}>
              {t("security.sessions.revokeOthers")}
            </button>
          )}
        </>
      )}
    </Card>
  );
}

function PrivacySection() {
  const { me, t, setMe } = useApp();
  const [word, setWord] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const del_ = useSubmit(() => post("/api/me/delete", { password, code: code || undefined, confirm: true }), {
    onSuccess() {
      setMe(null);
      navigate("/login", { replace: true });
    },
  });
  const confirmWord = t("privacy.delete.word");
  return (
    <div className="stack">
      <Card title={t("privacy.export.title")} icon="download">
        <div className="stack">
          <p className="small muted">{t("privacy.export.body")}</p>
          <a className="btn outline" style={{ alignSelf: "flex-start" }} href="/api/me/export" download>
            <Icon name="download" size={16} /> {t("privacy.export.button")}
          </a>
        </div>
      </Card>
      <div className="notice success">
        <Icon name="shieldCheck" />
        <span>{t("privacy.ai")}</span>
      </div>
      <Card title={t("privacy.delete.title")} icon="trash">
        <form
          className="stack"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (word.trim().toUpperCase() === confirmWord) del_.submit();
          }}
        >
          <p className="small muted">{t("privacy.delete.body")}</p>
          <TextField label={t("privacy.delete.typeWord")} value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" />
          <PasswordField label={t("security.confirmWithPassword")} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          {me!.user.mfaEnabled && <TextField label={t("security.codeIfEnabled")} autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required />}
          <button className="btn danger" style={{ alignSelf: "flex-start" }} disabled={del_.busy || word.trim().toUpperCase() !== confirmWord || !password}>
            {t("privacy.delete.button")}
          </button>
        </form>
      </Card>
    </div>
  );
}

interface PlanDto {
  code: string;
  priceMonthlyMinor: number;
  priceYearlyMinor: number;
  currency: string;
  trialDays: number;
  maxMembers: number;
  features: string[];
}

function PlanSection() {
  const { me, t, language } = useApp();
  const [plans, setPlans] = useState<PlanDto[] | null>(null);
  useEffect(() => {
    get<{ plans: PlanDto[] }>("/api/plans").then((r) => setPlans(r.plans)).catch(() => setPlans([]));
  }, []);
  return (
    <div className="stack">
      <div className="notice">
        <Icon name="info" />
        <span>{t("plan.paymentsPending")}</span>
      </div>
      {!plans ? (
        <Spinner />
      ) : (
        <div className="widgets" style={{ marginTop: 0 }}>
          {plans.map((p) => {
            const current = me!.plan.effectiveCode === p.code;
            return (
              <section key={p.code} className="card" style={current ? { borderColor: "var(--accent)", boxShadow: "0 0 0 2px var(--accent-soft)" } : undefined}>
                <div className="row between">
                  <h3>{t(`plan.${p.code}` as TranslationKey)}</h3>
                  {current && <span className="badge accent">{t("plan.current")}</span>}
                </div>
                <div style={{ fontSize: "1.5rem", fontWeight: 750, margin: "10px 0 2px" }}>
                  {p.priceMonthlyMinor === 0 ? t("plan.free") : t("plan.perMonth", { price: formatMoney(p.priceMonthlyMinor, p.currency, language) })}
                </div>
                {p.priceYearlyMinor > 0 && <div className="small muted">{t("plan.perYear", { price: formatMoney(p.priceYearlyMinor, p.currency, language) })}</div>}
                <div className="row wrap" style={{ gap: 6, margin: "10px 0" }}>
                  {p.trialDays > 0 && <span className="badge info">{t("plan.trial", { days: p.trialDays })}</span>}
                  {p.maxMembers > 1 && <span className="badge">{t("plan.members", { count: p.maxMembers })}</span>}
                </div>
                <ul className="small" style={{ margin: 0, paddingLeft: 0, listStyle: "none", display: "grid", gap: 6 }}>
                  {p.features.map((f) => (
                    <li key={f} className="row" style={{ gap: 8, alignItems: "flex-start" }}>
                      <Icon name="check" size={16} /> {t(`planFeature.${f}` as TranslationKey)}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AboutSection() {
  const { t, refresh } = useApp();
  async function logout() {
    await post("/api/auth/logout").catch(() => undefined);
    await refresh();
    navigate("/login", { replace: true });
  }
  return (
    <Card>
      <div className="stack">
        <div>
          <strong>ONUBI Life</strong> <span className="badge">v0.1.0 · {t("common.stage", { stage: 1 })}</span>
          <p className="small muted" style={{ marginTop: 6 }}>
            {t("app.tagline")} {t("app.slogan")}
          </p>
          <p className="tiny faint" style={{ marginTop: 6 }}>{t("app.by")}</p>
        </div>
        <Link to="/welcome" className="btn outline" title={t("settings.resumeOnboarding")}>
          <Icon name="sparkles" size={16} /> {t("settings.resumeOnboarding")}
        </Link>
        <button className="btn ghost" onClick={logout}>
          <Icon name="logout" size={16} /> {t("auth.logout")}
        </button>
      </div>
    </Card>
  );
}

export function SettingsPage() {
  const { t } = useApp();
  const { path } = useLocation();
  const section = path.split("/")[2] ?? "";
  const valid = SECTIONS.some((s) => s.id === section);
  const isDesktop = window.matchMedia("(min-width: 1024px)").matches;
  const active = valid ? section : isDesktop ? "profile" : "";

  return (
    <div className="rise">
      <div className="page-head">
        <div className="row">
          {active && !isDesktop && (
            <Link to="/profile" className="btn icon ghost" title={t("common.back")}>
              <Icon name="chevronLeft" />
            </Link>
          )}
          <h1>{active && !isDesktop ? t(`settings.section.${active}` as TranslationKey) : t("settings.title")}</h1>
        </div>
      </div>
      <div className="settings">
        {(isDesktop || !active) && (
          <nav className="card settings-nav" style={{ padding: 8 }} aria-label={t("settings.title")}>
            {SECTIONS.map((s) => (
              <Link key={s.id} to={`/profile/${s.id}`} className="side-link" ariaCurrent={active === s.id}>
                <Icon name={s.icon} /> {t(`settings.section.${s.id}` as TranslationKey)}
                {!isDesktop && <Icon name="chevronRight" size={16} className="faint" />}
              </Link>
            ))}
          </nav>
        )}
        {active && (
          <div className="stack" key={active}>
            {isDesktop && <h2>{t(`settings.section.${active}` as TranslationKey)}</h2>}
            {active === "profile" && <ProfileSection />}
            {active === "preferences" && <PreferencesSection />}
            {active === "appearance" && <AppearanceSection />}
            {active === "notifications" && <NotificationsSection />}
            {active === "security" && (
              <>
                <MfaCard />
                <PasswordCard />
                <SessionsCard />
              </>
            )}
            {active === "privacy" && <PrivacySection />}
            {active === "plan" && <PlanSection />}
            {active === "about" && <AboutSection />}
          </div>
        )}
      </div>
    </div>
  );
}
