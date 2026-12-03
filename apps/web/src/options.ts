import { COUNTRY_CODES, countryName, supportedCurrencies, supportedTimeZones, LANGUAGE_LABELS, SUPPORTED_LANGUAGES } from "@onoobi/shared";
import type { Language } from "@onoobi/shared";

const cache = new Map<string, Array<{ value: string; label: string }>>();

export function countryOptions(lang: Language) {
  const key = `c:${lang}`;
  if (!cache.has(key)) {
    cache.set(
      key,
      COUNTRY_CODES.map((c) => ({ value: c, label: countryName(c, lang) })).sort((a, b) => a.label.localeCompare(b.label, lang)),
    );
  }
  return cache.get(key)!;
}

export function currencyOptions(lang: Language) {
  const key = `$:${lang}`;
  if (!cache.has(key)) {
    let names: Intl.DisplayNames | null = null;
    try {
      names = new Intl.DisplayNames([lang], { type: "currency" });
    } catch {
      names = null;
    }
    cache.set(
      key,
      supportedCurrencies().map((c) => ({ value: c, label: `${c} — ${names?.of(c) ?? c}` })),
    );
  }
  return cache.get(key)!;
}

export function timezoneOptions() {
  if (!cache.has("tz")) cache.set("tz", supportedTimeZones().map((z) => ({ value: z, label: z.replace(/_/g, " ") })));
  return cache.get("tz")!;
}

export const languageOptions = SUPPORTED_LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_LABELS[l] }));

export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function relativeTime(iso: string, lang: Language): string {
  const diff = (new Date(iso).getTime() - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), "second");
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), "day");
  return new Intl.DateTimeFormat(lang, { dateStyle: "medium" }).format(new Date(iso));
}

/** Redimensiona uma imagem no navegador (máx. 256 px, JPEG) antes do envio. */
export async function resizeImage(file: File, max = 256): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const side = Math.round(Math.min(img.width, img.height) * scale);
    const canvas = document.createElement("canvas");
    canvas.width = side;
    canvas.height = side;
    const ctx = canvas.getContext("2d")!;
    // Recorte central quadrado
    const s = Math.min(img.width, img.height);
    ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, side, side);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}
