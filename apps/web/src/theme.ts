import type { PreferencesDto } from "@onoobi/shared";

let mql: MediaQueryList | null = null;
let current: PreferencesDto | null = null;
let override: "dark" | null = null;

/** Força um tema (ex.: painel admin sempre escuro) até ser liberado com null. */
export function setThemeOverride(theme: "dark" | null) {
  override = theme;
  applyAppearance(current);
}

function resolveTheme(theme: PreferencesDto["theme"] | undefined): "light" | "dark" {
  if (theme === "light" || theme === "dark") return theme;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Aplica tema, cor de destaque, escala de texto, contraste e movimento no elemento raiz. */
/** Cor de destaque fixa de cada paleta nomeada; "custom" e "auto" usam a cor escolhida pela pessoa. */
const PALETTE_ACCENT: Partial<Record<PreferencesDto["palette"], string>> = {
  midnight: "#10B981",
  emerald: "#34D399",
  clean_white: "#059669",
  ocean_blue: "#10B981",
  black_premium: "#10B981",
};

const META_COLOR: Record<string, string> = { midnight: "#040706", emerald: "#02130D", clean_white: "#F4F6F8", ocean_blue: "#050B18", black_premium: "#000000" };

export function applyAppearance(p: PreferencesDto | null) {
  current = p;
  const root = document.documentElement;
  const theme = override ?? resolveTheme(p?.theme ?? "dark");
  const chosen = override ? "midnight" : (p?.palette ?? "midnight");
  // "auto" vira Clean White ou Midnight conforme o modo do aparelho.
  const palette = chosen === "auto" ? (theme === "dark" ? "midnight" : "clean_white") : chosen;
  root.dataset.theme = theme;
  root.dataset.palette = palette;
  root.dataset.contrast = p?.highContrast ? "high" : "normal";
  root.dataset.reduceMotion = String(Boolean(p?.reduceMotion));
  root.style.setProperty("--accent", PALETTE_ACCENT[palette] ?? p?.accentColor ?? "#10B981");
  root.style.setProperty("--text-scale", String(p?.textScale ?? 1));
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", META_COLOR[palette] ?? (theme === "dark" ? "#040706" : "#F4F6F8"));
  if (!mql) {
    mql = window.matchMedia("(prefers-color-scheme: dark)");
    mql.addEventListener("change", () => applyAppearance(current));
  }
}
