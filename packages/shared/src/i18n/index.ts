import { enUS } from "./en-US.ts";
import type { Dictionary, TranslationKey } from "./en-US.ts";
import { ptBR } from "./pt-BR.ts";
import { es } from "./es.ts";
import type { Language } from "../locale.ts";

export type { Dictionary, TranslationKey };

export const DICTIONARIES: Record<Language, Dictionary> = {
  "en-US": enUS,
  "pt-BR": ptBR,
  es,
};

export type TParams = Record<string, string | number>;

/** Interpola "{param}" no texto. Parâmetros ausentes são mantidos visíveis para facilitar a detecção. */
export function interpolate(template: string, params?: TParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

export function translate(language: Language, key: TranslationKey, params?: TParams): string {
  const dict = DICTIONARIES[language] ?? enUS;
  return interpolate(dict[key] ?? enUS[key] ?? key, params);
}

export function isTranslationKey(v: unknown): v is TranslationKey {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(enUS, v);
}
