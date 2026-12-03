export const SUPPORTED_LANGUAGES = ["en-US", "pt-BR", "es"] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = "en-US";

export const LANGUAGE_LABELS: Record<Language, string> = {
  "en-US": "English (US)",
  "pt-BR": "Português (Brasil)",
  es: "Español",
};

export function isLanguage(v: unknown): v is Language {
  return typeof v === "string" && (SUPPORTED_LANGUAGES as readonly string[]).includes(v);
}

/** Escolhe o idioma suportado mais próximo a partir de uma lista do navegador/cabeçalho. */
export function negotiateLanguage(candidates: readonly string[]): Language {
  for (const raw of candidates) {
    const c = raw.trim();
    if (isLanguage(c)) return c;
    const base = c.split("-")[0].toLowerCase();
    if (base === "pt") return "pt-BR";
    if (base === "es") return "es";
    if (base === "en") return "en-US";
  }
  return DEFAULT_LANGUAGE;
}

/** Moedas exibidas primeiro nas listas; todas as moedas ISO 4217 suportadas pelo Intl também são aceitas. */
export const PRIORITY_CURRENCIES = ["USD", "BRL", "EUR", "CAD", "GBP", "MXN", "ARS", "CLP", "COP", "PEN", "AUD", "JPY", "CHF"] as const;

export function supportedCurrencies(): string[] {
  const all: string[] =
    typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("currency") : [...PRIORITY_CURRENCIES];
  const rest = all.filter((c) => !(PRIORITY_CURRENCIES as readonly string[]).includes(c));
  return [...PRIORITY_CURRENCIES, ...rest];
}

export function isCurrency(v: unknown): v is string {
  if (typeof v !== "string" || !/^[A-Z]{3}$/.test(v)) return false;
  try {
    new Intl.NumberFormat("en-US", { style: "currency", currency: v });
    return supportedCurrencies().includes(v);
  } catch {
    return false;
  }
}

export function supportedTimeZones(): string[] {
  return typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : ["UTC"];
}

export function isTimeZone(v: unknown): v is string {
  if (typeof v !== "string" || v.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: v });
    return true;
  } catch {
    return false;
  }
}

/** ISO 3166-1 alfa-2. Os nomes são gerados no idioma do usuário via Intl.DisplayNames. */
export const COUNTRY_CODES = (
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
  "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
  "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO " +
  "JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR " +
  "MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO " +
  "RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV " +
  "TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW"
).split(" ");

export function isCountry(v: unknown): v is string {
  return typeof v === "string" && COUNTRY_CODES.includes(v);
}

export function countryName(code: string, language: string): string {
  try {
    return new Intl.DisplayNames([language], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Sugestões padrão por país, aplicadas apenas como pré-preenchimento — o usuário sempre pode alterar. */
export const COUNTRY_DEFAULTS: Record<string, { currency: string; language: Language; unitSystem: "imperial" | "metric" }> = {
  US: { currency: "USD", language: "en-US", unitSystem: "imperial" },
  BR: { currency: "BRL", language: "pt-BR", unitSystem: "metric" },
  PT: { currency: "EUR", language: "pt-BR", unitSystem: "metric" },
  CA: { currency: "CAD", language: "en-US", unitSystem: "metric" },
  GB: { currency: "GBP", language: "en-US", unitSystem: "imperial" },
  MX: { currency: "MXN", language: "es", unitSystem: "metric" },
  ES: { currency: "EUR", language: "es", unitSystem: "metric" },
  AR: { currency: "ARS", language: "es", unitSystem: "metric" },
  CO: { currency: "COP", language: "es", unitSystem: "metric" },
  CL: { currency: "CLP", language: "es", unitSystem: "metric" },
  PE: { currency: "PEN", language: "es", unitSystem: "metric" },
};

export function formatDate(iso: string, language: string, timeZone: string, opts: Intl.DateTimeFormatOptions = { dateStyle: "medium" }): string {
  return new Intl.DateTimeFormat(language, { ...opts, timeZone }).format(new Date(iso));
}

export function formatDateTime(iso: string, language: string, timeZone: string): string {
  return formatDate(iso, language, timeZone, { dateStyle: "medium", timeStyle: "short" });
}

/** Hora local (0–23) no fuso do usuário. */
export function localHour(date: Date, timeZone: string): number {
  const h = new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone }).format(date);
  return Number(h) % 24;
}

export type GreetingPeriod = "morning" | "afternoon" | "evening" | "night";
export function greetingPeriod(date: Date, timeZone: string): GreetingPeriod {
  const h = localHour(date, timeZone);
  if (h >= 5 && h < 12) return "morning";
  if (h >= 12 && h < 18) return "afternoon";
  if (h >= 18 && h < 22) return "evening";
  return "night";
}
