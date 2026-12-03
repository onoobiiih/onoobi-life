/**
 * Valores monetários são SEMPRE representados como inteiros em unidades menores
 * (centavos, pence, etc.). Isso elimina erros de arredondamento de ponto flutuante.
 * Ex.: US$ 12,34 => 1234 ; ¥ 500 (JPY, sem casas decimais) => 500.
 */

const exponentCache = new Map<string, number>();

/** Número de casas decimais da moeda segundo a ISO 4217 (via Intl). */
export function currencyExponent(currency: string): number {
  const code = currency.toUpperCase();
  const cached = exponentCache.get(code);
  if (cached !== undefined) return cached;
  const exp = new Intl.NumberFormat("en-US", { style: "currency", currency: code }).resolvedOptions()
    .maximumFractionDigits ?? 2;
  exponentCache.set(code, exp);
  return exp;
}

/** Formata unidades menores conforme o idioma/região do usuário. */
export function formatMoney(minor: number, currency: string, locale: string): string {
  if (!Number.isSafeInteger(minor)) throw new RangeError("Money amount must be a safe integer (minor units)");
  const exp = currencyExponent(currency);
  // Divisão feita com strings para evitar imprecisão em valores grandes.
  const negative = minor < 0;
  const abs = Math.abs(minor).toString().padStart(exp + 1, "0");
  const intPart = exp ? abs.slice(0, -exp) : abs;
  const fracPart = exp ? abs.slice(-exp) : "";
  const asNumber = Number(`${negative ? "-" : ""}${intPart}${exp ? "." + fracPart : ""}`);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: exp,
    maximumFractionDigits: exp,
  }).format(asNumber);
}

/**
 * Converte texto digitado pelo usuário em unidades menores.
 * Aceita "1234.56", "1,234.56", "1.234,56", "1234,5", "-12".
 * Retorna null se o texto não for um valor válido.
 */
export function parseMoney(input: string, currency: string): number | null {
  const exp = currencyExponent(currency);
  let s = input.trim().replace(/\s| /g, "").replace(/[^\d.,-]/g, "");
  if (!s || !/^-?[\d.,]+$/.test(s)) return null;
  const negative = s.startsWith("-");
  s = s.replace("-", "");
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  const sepIndex = Math.max(lastDot, lastComma);
  let intDigits: string;
  let fracDigits = "";
  if (sepIndex === -1) {
    intDigits = s;
  } else {
    const tail = s.slice(sepIndex + 1);
    const sepChar = s[sepIndex];
    const otherSepUsed = sepChar === "." ? lastComma !== -1 : lastDot !== -1;
    // Um único separador seguido de exatamente 3 dígitos é tratado como milhar ("1,234" / "1.234").
    const groups = s.split(sepChar);
    const looksLikeThousands =
      !otherSepUsed &&
      exp !== 3 &&
      /^[1-9]\d{0,2}$/.test(groups[0]) &&
      groups.slice(1).every((g) => g.length === 3);
    if (looksLikeThousands) {
      intDigits = s.replace(/[.,]/g, "");
    } else {
      intDigits = s.slice(0, sepIndex).replace(/[.,]/g, "");
      fracDigits = tail;
    }
  }
  if (!/^\d*$/.test(intDigits) || !/^\d*$/.test(fracDigits)) return null;
  if (fracDigits.length > exp) return null;
  const minorStr = (intDigits || "0") + fracDigits.padEnd(exp, "0");
  const value = Number(minorStr);
  if (!Number.isSafeInteger(value)) return null;
  return negative ? -value : value;
}

/** Soma segura de valores em unidades menores. */
export function sumMinor(values: number[]): number {
  let total = 0;
  for (const v of values) {
    if (!Number.isSafeInteger(v)) throw new RangeError("Invalid minor amount");
    total += v;
    if (!Number.isSafeInteger(total)) throw new RangeError("Money overflow");
  }
  return total;
}
