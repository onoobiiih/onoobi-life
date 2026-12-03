import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Icon, Logo } from "../icons.tsx";
import { Link, navigate, useLocation } from "../router.tsx";
import { useApp } from "../store.tsx";
import { post, get, ApiError } from "../api.ts";
import { TextField, PasswordField, useSubmit } from "../components/ui.tsx";
import { languageOptions, deviceTimeZone } from "../options.ts";
import { passwordIssues, isLanguage } from "@onoobi/shared";
import type { MeResponse, TranslationKey } from "@onoobi/shared";

function AuthLayout({ children }: { children: ReactNode }) {
  const { t, language, setLanguage } = useApp();
  return (
    <div className="auth">
      <div className="auth-art" aria-hidden="true">
        <div className="row">
          <Logo size={44} />
          <b style={{ letterSpacing: "0.06em" }}>ONOOBI LIFE</b>
        </div>
        <div className="stack">
          <h2>{t("app.tagline")}</h2>
          <p>{t("app.slogan")}</p>
        </div>
        <p className="small">{t("app.by")}</p>
      </div>
      <div className="auth-panel">
        <div className="row between">
          <div className="auth-brand">
            <Logo size={40} />
            <div>
              <b>ONOOBI LIFE</b>
              <div className="tiny muted">{t("app.slogan")}</div>
            </div>
          </div>
          <label className="sr-only" htmlFor="lang">
            {t("field.language")}
          </label>
          <select id="lang" className="input" style={{ width: "auto", minHeight: 40 }} value={language} onChange={(e) => isLanguage(e.target.value) && setLanguage(e.target.value)}>
            {languageOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        {children}
      </div>
    </div>
  );
}

function ProviderButtons() {
  const { t } = useApp();
  const [providers, setProviders] = useState<{ google: boolean; apple: boolean; phone: boolean } | null>(null);
  useEffect(() => {
    get("/api/auth/providers").then(setProviders).catch(() => setProviders({ google: false, apple: false, phone: false }));
  }, []);
  const items = [
    { id: "google", icon: "google", key: "auth.provider.google" },
    { id: "apple", icon: "apple", key: "auth.provider.apple" },
    { id: "phone", icon: "phone", key: "auth.provider.phone" },
  ] as const;
  return (
    <div className="stack tight">
      {items.map((p) => {
        const enabled = providers?.[p.id] === true;
        return (
          <button key={p.id} type="button" className="btn outline block provider-btn" disabled={!enabled} title={enabled ? undefined : t("auth.provider.pending")}>
            <span className="row" style={{ gap: 10 }}>
              <Icon name={p.icon} /> {t(p.key)}
            </span>
            {!enabled && <span className="badge">{t("common.notConfigured")}</span>}
          </button>
        );
      })}
    </div>
  );
}

function afterLogin(me: MeResponse) {
  navigate(me.profile.onboardingCompletedAt ? "/" : "/welcome", { replace: true });
}

export function LoginPage() {
  const { t, setMe } = useApp();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [code, setCode] = useState("");

  const login = useSubmit(() => post<{ me?: MeResponse; mfaRequired?: boolean; mfaToken?: string }>("/api/auth/login", { email, password }), {
    onSuccess(r) {
      if (r.mfaRequired && r.mfaToken) setMfaToken(r.mfaToken);
      else if (r.me) {
        setMe(r.me);
        afterLogin(r.me);
      }
    },
  });
  const verify = useSubmit(() => post<{ me: MeResponse }>("/api/auth/mfa/verify", { mfaToken, code }), {
    onSuccess(r) {
      setMe(r.me);
      afterLogin(r.me);
    },
  });
  useEffect(() => {
    if (verify.error instanceof ApiError && verify.error.code === "TOKEN_INVALID") {
      setMfaToken(null);
      setCode("");
    }
  }, [verify.error]);

  if (mfaToken) {
    return (
      <AuthLayout>
        <div className="stack tight">
          <h1>{t("auth.mfa.title")}</h1>
          <p className="muted">{t("auth.mfa.subtitle")}</p>
        </div>
        <form className="stack" onSubmit={verify.submit}>
          <TextField
            label={t("auth.mfa.code")}
            className="input code"
            inputMode="text"
            autoComplete="one-time-code"
            autoFocus
            maxLength={11}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            hint={t("auth.mfa.recoveryHint")}
            required
          />
          <button className="btn primary block" disabled={verify.busy || code.length < 6}>
            {t("auth.mfa.submit")}
          </button>
          <button type="button" className="btn ghost block" onClick={() => setMfaToken(null)}>
            {t("auth.backToLogin")}
          </button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <div className="stack tight">
        <h1>{t("auth.login.title")}</h1>
        <p className="muted">{t("auth.login.subtitle")}</p>
      </div>
      <form className="stack" onSubmit={login.submit}>
        <TextField label={t("auth.email")} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <PasswordField label={t("auth.password")} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <div className="row between">
          <span />
          <Link to="/forgot-password" className="small">
            {t("auth.login.forgot")}
          </Link>
        </div>
        <button className="btn primary block" disabled={login.busy}>
          {t("auth.login.submit")}
        </button>
      </form>
      <div className="divider">{t("auth.or")}</div>
      <ProviderButtons />
      <p className="center small muted">
        {t("auth.login.noAccount")} <Link to="/register">{t("auth.login.createAccount")}</Link>
      </p>
    </AuthLayout>
  );
}

function PasswordHints({ password, email }: { password: string; email: string }) {
  const { t } = useApp();
  if (!password) return null;
  const issues = passwordIssues(password, email);
  const all = ["tooShort", "needsVariety", "containsEmail"] as const;
  return (
    <ul className="small" style={{ margin: 0, paddingLeft: 0, listStyle: "none", display: "grid", gap: 4 }}>
      {all.map((k) => (
        <li key={k} className="row" style={{ gap: 6, color: issues.includes(k) ? "var(--muted)" : "var(--accent-strong)" }}>
          <Icon name={issues.includes(k) ? "x" : "check"} size={14} /> {t(`password.${k}` as TranslationKey)}
        </li>
      ))}
    </ul>
  );
}

export function RegisterPage() {
  const { t, setMe, language } = useApp();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [accept, setAccept] = useState(false);
  const reg = useSubmit(() => post<{ me: MeResponse }>("/api/auth/register", { email, password, acceptTerms: accept, language, timezone: deviceTimeZone() }), {
    onSuccess(r) {
      setMe(r.me);
      navigate("/welcome", { replace: true });
    },
  });
  const fieldErr = reg.error instanceof ApiError ? reg.error.fields : undefined;
  return (
    <AuthLayout>
      <div className="stack tight">
        <h1>{t("auth.register.title")}</h1>
        <p className="muted">{t("auth.register.subtitle")}</p>
      </div>
      <form className="stack" onSubmit={reg.submit}>
        <TextField label={t("auth.email")} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} error={fieldErr?.email ? t("error.EMAIL_TAKEN") : null} />
        <PasswordField label={t("auth.password")} autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <PasswordHints password={password} email={email} />
        <label className="checkbox">
          <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} required />
          <span>{t("auth.register.acceptTerms")}</span>
        </label>
        <button className="btn primary block" disabled={reg.busy || !accept || passwordIssues(password, email).length > 0}>
          {t("auth.register.submit")}
        </button>
      </form>
      <div className="divider">{t("auth.or")}</div>
      <ProviderButtons />
      <p className="center small muted">
        {t("auth.register.haveAccount")} <Link to="/login">{t("auth.login.submit")}</Link>
      </p>
    </AuthLayout>
  );
}

export function ForgotPasswordPage() {
  const { t } = useApp();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const f = useSubmit(() => post("/api/auth/password/forgot", { email }), { onSuccess: () => setSent(true) });
  return (
    <AuthLayout>
      <div className="stack tight">
        <h1>{t("auth.forgot.title")}</h1>
        <p className="muted">{t("auth.forgot.subtitle")}</p>
      </div>
      {sent ? (
        <div className="notice success" role="status">
          <Icon name="mail" />
          <span>{t("auth.forgot.sent")}</span>
        </div>
      ) : (
        <form className="stack" onSubmit={f.submit}>
          <TextField label={t("auth.email")} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <button className="btn primary block" disabled={f.busy}>
            {t("auth.forgot.submit")}
          </button>
        </form>
      )}
      <Link to="/login" className="center small">
        {t("auth.backToLogin")}
      </Link>
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const { t, toast } = useApp();
  const { query } = useLocation();
  const token = query.get("token") ?? "";
  const [password, setPassword] = useState("");
  const r = useSubmit(() => post("/api/auth/password/reset", { token, password }), {
    onSuccess() {
      toast(t("auth.reset.done"));
      navigate("/login", { replace: true });
    },
  });
  return (
    <AuthLayout>
      <div className="stack tight">
        <h1>{t("auth.reset.title")}</h1>
      </div>
      <form className="stack" onSubmit={r.submit}>
        <PasswordField label={t("auth.reset.newPassword")} autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <PasswordHints password={password} email="" />
        <button className="btn primary block" disabled={r.busy || !token || passwordIssues(password).length > 0}>
          {t("auth.reset.submit")}
        </button>
      </form>
      <Link to="/login" className="center small">
        {t("auth.backToLogin")}
      </Link>
    </AuthLayout>
  );
}
