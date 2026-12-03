import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ReactNode, InputHTMLAttributes, SelectHTMLAttributes, FormEvent } from "react";
import { Icon } from "../icons.tsx";
import { useApp } from "../store.tsx";
import type { Stage } from "@onoobi/shared";
import { CURRENT_STAGE } from "@onoobi/shared";

export function Field({ label, hint, error, children, htmlFor }: { label: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {error ? <span className="error" role="alert">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

export function TextField({ label, hint, error, ...props }: { label: ReactNode; hint?: ReactNode; error?: string | null } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id}>
      <input id={id} className="input" aria-invalid={error ? true : undefined} {...props} />
    </Field>
  );
}

export function PasswordField({ label, hint, error, ...props }: { label: ReactNode; hint?: ReactNode; error?: string | null } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const [show, setShow] = useState(false);
  const { t } = useApp();
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id}>
      <div className="row" style={{ gap: 8 }}>
        <input id={id} className="input grow" type={show ? "text" : "password"} aria-invalid={error ? true : undefined} {...props} />
        <button type="button" className="btn icon outline" onClick={() => setShow((s) => !s)} aria-label={show ? t("common.hide") : t("common.show")}>
          <Icon name={show ? "eyeOff" : "eye"} />
        </button>
      </div>
    </Field>
  );
}

export function SelectField({ label, hint, error, options, placeholder, ...props }: { label: ReactNode; hint?: ReactNode; error?: string | null; options: Array<{ value: string; label: string }>; placeholder?: string } & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id}>
      <select id={id} className="input" {...props}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function Toggle({ checked, onChange, label, description, disabled }: { checked: boolean; onChange(v: boolean): void; label: ReactNode; description?: ReactNode; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="list-item">
      <div className="grow">
        <label htmlFor={id} style={{ fontWeight: 600, cursor: "pointer" }}>
          {label}
        </label>
        {description && <div className="small muted">{description}</div>}
      </div>
      <span className="switch">
        <input id={id} type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        <span />
      </span>
    </div>
  );
}

export function Segmented<T extends string | number>({ value, options, onChange, label }: { value: T; options: Array<{ value: T; label: string }>; onChange(v: T): void; label: string }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Card({ title, icon, action, children, className = "" }: { title?: ReactNode; icon?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <div className="card-head">
          <h3>
            {icon && (
              <span className="card-icon">
                <Icon name={icon} size={18} />
              </span>
            )}
            {title}
          </h3>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function StageBadge({ stage }: { stage: Stage }) {
  const { t } = useApp();
  if (stage <= CURRENT_STAGE) return null;
  return <span className="badge">{t("common.stage", { stage })}</span>;
}

export function Spinner({ label }: { label?: string }) {
  const { t } = useApp();
  return <div className="spinner" role="status" aria-label={label ?? t("common.loading")} />;
}

export function PageLoading() {
  return (
    <div className="page-loading">
      <Spinner />
    </div>
  );
}

export function Avatar({ name, src, size }: { name?: string | null; src?: string | null; size?: "lg" }) {
  const initials = (name ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]!.toUpperCase())
    .join("");
  return <span className={`avatar ${size ?? ""}`}>{src ? <img src={src} alt="" /> : initials || <Icon name="user" size={size ? 36 : 18} />}</span>;
}

export function Sheet({ open, onClose, title, children, wide }: { open: boolean; onClose(): void; title: ReactNode; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const { t } = useApp();
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      prev?.focus?.();
    };
  }, [open]);
  if (!open) return null;
  // Portal no <body>: o modal nunca é afetado por transformações/rolagem dos elementos da página.
  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`sheet ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined} tabIndex={-1} ref={ref}>
        <div className="sheet-head">
          <div className="grabber" />
          <div className="row between">
          <h2>{title}</h2>
          <button className="btn icon ghost" onClick={onClose} aria-label={t("common.close")}>
            <Icon name="x" />
          </button>
          </div>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function Toasts() {
  const { toasts } = useApp();
  return (
    <div className="toast-wrap" aria-live="polite">
      {toasts.map((x) => (
        <div key={x.id} className={`toast ${x.kind === "error" ? "error" : ""}`}>
          <Icon name={x.kind === "error" ? "alert" : "check"} size={18} />
          {x.text}
        </div>
      ))}
    </div>
  );
}

/** Formulário com estado de envio e tratamento padronizado de erros. */
export function useSubmit<T>(fn: () => Promise<T>, opts: { onSuccess?(r: T): void } = {}) {
  const { toast, errorText } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      opts.onSuccess?.(r);
    } catch (err) {
      setError(err);
      toast(errorText(err), "error");
    } finally {
      setBusy(false);
    }
  }
  return { submit, busy, error };
}

export function EmptyState({ icon, title, body, action }: { icon: string; title: ReactNode; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Icon name={icon} />
      </div>
      <strong style={{ color: "var(--text)" }}>{title}</strong>
      {body && <p className="small">{body}</p>}
      {action}
    </div>
  );
}
