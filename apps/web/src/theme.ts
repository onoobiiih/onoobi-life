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
export function applyAppearance(p: PreferencesDto | null) {
  current = p;
  const root = document.documentElement;
  const theme = override ?? resolveTheme(p?.theme ?? "dark");
  root.dataset.theme = theme;
  root.dataset.contrast = p?.highContrast ? "high" : "normal";
  root.dataset.reduceMotion = String(Boolean(p?.reduceMotion));
  root.style.setProperty("--accent", p?.accentColor ?? "#10B981");
  root.style.setProperty("--text-scale", String(p?.textScale ?? 1));
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#040706" : "#064E3B");
  if (!mql) {
    mql = window.matchMedia("(prefers-color-scheme: dark)");
    mql.addEventListener("change", () => applyAppearance(current));
  }
}
