import { useState } from "react";
import { Logo, Icon } from "../icons.tsx";
import { navigate } from "../router.tsx";
import { useApp } from "../store.tsx";
import { patch, post } from "../api.ts";
import { TextField, SelectField, Toggle, Avatar } from "../components/ui.tsx";
import { countryOptions, currencyOptions, timezoneOptions, languageOptions, resizeImage } from "../options.ts";
import { COUNTRY_DEFAULTS, PERSONAL_GOALS, RESIDENCE_TYPES, NOTIFICATION_CATEGORIES, isLanguage } from "@onoobi/shared";
import type { MeResponse, PersonalGoal, ResidenceType, TranslationKey, NotificationPrefs } from "@onoobi/shared";

const STEPS = ["profile", "location", "goals", "notifications"] as const;

export function OnboardingPage() {
  const { me, t, setMe, toast, errorText } = useApp();
  const m = me!;
  const [step, setStep] = useState(Math.min(m.profile.onboardingStep, STEPS.length - 1));
  const [displayName, setDisplayName] = useState(m.profile.displayName ?? "");
  const [avatar, setAvatar] = useState<string | null>(m.profile.avatarDataUrl);
  const [profession, setProfession] = useState(m.profile.profession ?? "");
  const [country, setCountry] = useState(m.profile.country ?? "");
  const [state, setState] = useState(m.profile.state ?? "");
  const [city, setCity] = useState(m.profile.city ?? "");
  const [residence, setResidence] = useState<string>(m.profile.residenceType ?? "");
  const [language, setLanguageSel] = useState(m.preferences.language);
  const [currency, setCurrency] = useState(m.preferences.currency);
  const [timezone, setTimezone] = useState(m.preferences.timezone);
  const [goals, setGoals] = useState<PersonalGoal[]>(m.profile.goals);
  const [notif, setNotif] = useState<NotificationPrefs>(m.preferences.notificationPrefs);

  async function saveStep(i: number) {
    const s = STEPS[i];
    let me2: MeResponse = m;
    if (s === "profile") {
      const r = await patch("/api/me/profile", { displayName: displayName || null, avatarDataUrl: avatar, profession: profession || null });
      me2 = { ...me2, profile: r.profile };
    } else if (s === "location") {
      const r = await patch("/api/me/profile", { country: country || null, state: state || null, city: city || null, residenceType: (residence || null) as ResidenceType | null });
      const p = await patch("/api/me/preferences", { language, currency, timezone });
      me2 = { ...me2, profile: r.profile, preferences: p.preferences };
    } else if (s === "goals") {
      const r = await patch("/api/me/profile", { goals });
      me2 = { ...me2, profile: r.profile };
    } else {
      const p = await patch("/api/me/preferences", { notificationPrefs: notif });
      me2 = { ...me2, preferences: p.preferences };
    }
    return me2;
  }

  async function go(next: number, save: boolean) {
    let me2 = m;
    if (save) me2 = await saveStep(step);
    const done = next >= STEPS.length;
    const r = await post("/api/me/onboarding", done ? { step: STEPS.length, completed: true } : { step: next });
    setMe({ ...me2, profile: r.profile });
    if (done) {
      toast(t("onboarding.finishedToast"));
      navigate("/", { replace: true });
    } else setStep(next);
  }

  const [busy, setBusy] = useState(false);
  async function run(next: number, save: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      await go(next, save);
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  }

  function onCountry(c: string) {
    setCountry(c);
    const d = COUNTRY_DEFAULTS[c];
    if (d) {
      setCurrency(d.currency);
      setLanguageSel(d.language);
    }
  }

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    try {
      setAvatar(await resizeImage(file));
    } catch {
      toast(t("error.VALIDATION"), "error");
    }
  }

  const s = STEPS[step];
  return (
    <div className="auth-panel" style={{ maxWidth: 620, justifyContent: "flex-start", paddingTop: 32 }}>
      <div className="row between">
        <div className="auth-brand">
          <Logo size={36} />
          <b>ONOOBI LIFE</b>
        </div>
        <button className="btn ghost small" onClick={() => run(STEPS.length, false)} disabled={busy}>
          {t("onboarding.skipAll")}
        </button>
      </div>
      <div className="stack tight">
        <span className="badge accent" style={{ alignSelf: "flex-start" }}>
          {t("onboarding.progress", { current: step + 1, total: STEPS.length })}
        </span>
        <h1>{t("onboarding.title")}</h1>
        <p className="muted">{t("onboarding.subtitle")}</p>
        <div className="progress" aria-hidden="true">
          <span style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
        </div>
      </div>

      <section className="card stack rise" key={s}>
        <h2>{t(`onboarding.step.${s}` as TranslationKey)}</h2>
        {s === "profile" && (
          <>
            <div className="row">
              <Avatar name={displayName || m.user.email} src={avatar} size="lg" />
              <div className="stack tight">
                <label className="btn outline small">
                  <Icon name="camera" size={16} /> {t("field.photo.change")}
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => onPhoto(e.target.files?.[0])} />
                </label>
                {avatar && (
                  <button className="btn ghost small" onClick={() => setAvatar(null)}>
                    {t("field.photo.remove")}
                  </button>
                )}
              </div>
            </div>
            <TextField label={t("field.name")} value={displayName} maxLength={80} onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" />
            <TextField label={t("field.profession")} value={profession} maxLength={80} onChange={(e) => setProfession(e.target.value)} hint={t("common.optional")} />
          </>
        )}
        {s === "location" && (
          <>
            <SelectField label={t("field.country")} value={country} onChange={(e) => onCountry(e.target.value)} options={countryOptions(m.preferences.language)} placeholder={t("common.select")} />
            <div className="row wrap" style={{ alignItems: "flex-start" }}>
              <div className="grow" style={{ minWidth: 200 }}>
                <TextField label={t("field.state")} value={state} maxLength={80} onChange={(e) => setState(e.target.value)} />
              </div>
              <div className="grow" style={{ minWidth: 200 }}>
                <TextField label={t("field.city")} value={city} maxLength={80} onChange={(e) => setCity(e.target.value)} />
              </div>
            </div>
            <SelectField label={t("field.language")} value={language} onChange={(e) => isLanguage(e.target.value) && setLanguageSel(e.target.value)} options={languageOptions} />
            <SelectField label={t("field.currency")} value={currency} onChange={(e) => setCurrency(e.target.value)} options={currencyOptions(m.preferences.language)} />
            <SelectField label={t("field.timezone")} value={timezone} onChange={(e) => setTimezone(e.target.value)} options={timezoneOptions()} />
            <SelectField
              label={t("field.residenceType")}
              value={residence}
              onChange={(e) => setResidence(e.target.value)}
              options={RESIDENCE_TYPES.map((r) => ({ value: r, label: t(`residence.${r}` as TranslationKey) }))}
              placeholder={t("common.select")}
            />
          </>
        )}
        {s === "goals" && (
          <>
            <p className="muted">{t("field.goals")}</p>
            <div className="chips">
              {PERSONAL_GOALS.map((g) => (
                <button key={g} type="button" className="chip" aria-pressed={goals.includes(g)} onClick={() => setGoals((cur) => (cur.includes(g) ? cur.filter((x) => x !== g) : [...cur, g]))}>
                  {t(`goal.${g}` as TranslationKey)}
                </button>
              ))}
            </div>
          </>
        )}
        {s === "notifications" && (
          <div className="list">
            {NOTIFICATION_CATEGORIES.map((c) => (
              <Toggle
                key={c}
                label={t(`notifCat.${c}` as TranslationKey)}
                checked={notif.categories[c].push}
                disabled={c === "security"}
                onChange={(v) => setNotif((n) => ({ ...n, categories: { ...n.categories, [c]: { ...n.categories[c], push: v } } }))}
              />
            ))}
            <Toggle label={t("notifPrefs.hideSensitive")} checked={notif.hideSensitiveOnLockScreen} onChange={(v) => setNotif((n) => ({ ...n, hideSensitiveOnLockScreen: v }))} />
            <p className="small muted" style={{ marginTop: 12 }}>
              {t("notifPrefs.deliveryNote")}
            </p>
          </div>
        )}
      </section>

      <div className="stack tight">
        <button className="btn primary block" disabled={busy} onClick={() => run(step + 1, true)}>
          {step === STEPS.length - 1 ? t("onboarding.finish") : t("common.next")}
        </button>
        <div className="row between">
          <button className="btn ghost" disabled={step === 0 || busy} onClick={() => setStep(step - 1)}>
            <Icon name="chevronLeft" /> {t("common.back")}
          </button>
          <button className="btn ghost" disabled={busy} onClick={() => run(step + 1, false)}>
            {t("common.skip")}
          </button>
        </div>
      </div>
    </div>
  );
}
