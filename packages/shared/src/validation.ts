/** Validações usadas no cliente (para feedback imediato) E no servidor (fonte de verdade). */

export const EMAIL_MAX = 254;
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 200;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isEmail(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const e = v.trim();
  return e.length <= EMAIL_MAX && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
}

export type PasswordIssue = "tooShort" | "tooLong" | "needsVariety" | "containsEmail";

/** Política: 10+ caracteres, ao menos 3 de 4 classes (minúscula, maiúscula, dígito, símbolo) e sem conter o e-mail. */
export function passwordIssues(password: string, email?: string): PasswordIssue[] {
  const issues: PasswordIssue[] = [];
  if (password.length < PASSWORD_MIN) issues.push("tooShort");
  if (password.length > PASSWORD_MAX) issues.push("tooLong");
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  if (classes < 3) issues.push("needsVariety");
  if (email) {
    const local = normalizeEmail(email).split("@")[0];
    if (local.length >= 4 && password.toLowerCase().includes(local)) issues.push("containsEmail");
  }
  return issues;
}

export function isHexColor(v: unknown): v is string {
  return typeof v === "string" && /^#[0-9A-Fa-f]{6}$/.test(v);
}

export function isClockTime(v: unknown): v is string {
  return typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
}

export function cleanText(v: unknown, max: number): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "string") throw new TypeError("Expected text");
  // Remove caracteres de controle e espaços nas pontas.
  const s = v.replace(/[\u0000-\u001F\u007F]/g, "").trim();
  if (s.length > max) throw new RangeError(`Text longer than ${max}`);
  return s.length ? s : null;
}

/** Avatar enviado como data URL já redimensionado pelo cliente (máx. ~200 KB). */
export const AVATAR_MAX_BYTES = 200 * 1024;
export function isAvatarDataUrl(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(v);
  if (!m) return false;
  const bytes = Math.floor((m[2].length * 3) / 4);
  return bytes <= AVATAR_MAX_BYTES;
}
