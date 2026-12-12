import type { Db } from "../db/types.ts";
import { parseJson, toBool } from "../db/types.ts";
import type { AuthState, Services } from "../http/core.ts";
import { newId } from "../lib/crypto.ts";
import {
  PALETTES,
  paletteFromTheme,
  DEFAULT_PLANS,
  defaultDashboardLayout,
  defaultNotificationPrefs,
  normalizeDashboardLayout,
  isPlanCode,
  COUNTRY_DEFAULTS,
} from "@onoobi/shared";
import type { Language, MeResponse, PlanCode, ProfileDto, PreferencesDto, NotificationPrefs, Theme, Palette } from "@onoobi/shared";
import { unreadCount } from "./notifications.ts";

export const TERMS_VERSION = "2026-12-draft";

/** Garante que os planos padrão existam. Não sobrescreve valores editados pelo administrador. */
export async function ensurePlans(db: Db, at: Date): Promise<void> {
  let order = 0;
  for (const p of DEFAULT_PLANS) {
    await db.run(
      `INSERT INTO plans (code, price_monthly_minor, price_yearly_minor, currency, trial_days, max_members, features, active, sort_order, updated_at)
       VALUES (?, ?, ?, 'USD', ?, ?, ?, ?, ?, ?) ON CONFLICT (code) DO NOTHING`,
      [p.code, p.priceMonthlyMinor, p.priceYearlyMinor, p.trialDays, p.maxMembers, JSON.stringify(p.features), true, order++, at.toISOString()],
    );
  }
}

export async function createUserRecords(
  tx: Db,
  input: { email: string; passwordHash: string; language: Language; timezone: string; ip: string },
  at: Date,
): Promise<string> {
  const id = newId();
  const iso = at.toISOString();
  await tx.run("INSERT INTO users (id, email, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)", [id, input.email, input.passwordHash, iso, iso]);
  await tx.run("INSERT INTO user_profiles (user_id, goals, updated_at) VALUES (?, '[]', ?)", [id, iso]);
  // Moeda inicial é apenas uma sugestão; o país escolhido no onboarding pode alterá-la.
  const currency = input.language === "pt-BR" ? COUNTRY_DEFAULTS.BR.currency : "USD";
  await tx.run(
    `INSERT INTO user_preferences (user_id, language, currency, timezone, theme, notification_prefs, dashboard_layout, updated_at)
     VALUES (?, ?, ?, ?, 'dark', ?, ?, ?)`,
    [id, input.language, currency, input.timezone, JSON.stringify(defaultNotificationPrefs()), JSON.stringify(defaultDashboardLayout()), iso],
  );
  await tx.run("INSERT INTO user_plans (user_id, plan_code, source, updated_at) VALUES (?, 'FREE', 'default', ?)", [id, iso]);
  for (const kind of ["terms", "privacy"]) {
    await tx.run("INSERT INTO consents (id, user_id, kind, version, granted, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", [newId(), id, kind, TERMS_VERSION, true, input.ip, iso]);
  }
  return id;
}

interface ProfileRow {
  display_name: string | null;
  avatar_data_url: string | null;
  country: string | null;
  state: string | null;
  city: string | null;
  profession: string | null;
  residence_type: ProfileDto["residenceType"];
  goals: unknown;
  onboarding_step: number;
  onboarding_completed_at: string | null;
}
interface PrefRow {
  language: Language;
  currency: string;
  timezone: string;
  theme: Theme;
  palette: string | null;
  hide_amounts: unknown;
  accent_color: string;
  text_scale: number;
  high_contrast: unknown;
  reduce_motion: unknown;
  notification_prefs: unknown;
  dashboard_layout: unknown;
}

export async function getProfile(db: Db, userId: string): Promise<ProfileDto> {
  const r = await db.get<ProfileRow>("SELECT * FROM user_profiles WHERE user_id = ?", [userId]);
  if (!r) throw new Error("Profile missing");
  return {
    displayName: r.display_name,
    avatarDataUrl: r.avatar_data_url,
    country: r.country,
    state: r.state,
    city: r.city,
    profession: r.profession,
    residenceType: r.residence_type,
    goals: parseJson(r.goals, []),
    onboardingStep: Number(r.onboarding_step),
    onboardingCompletedAt: r.onboarding_completed_at,
  };
}

export async function getPreferences(db: Db, userId: string): Promise<PreferencesDto> {
  const r = await db.get<PrefRow>("SELECT * FROM user_preferences WHERE user_id = ?", [userId]);
  if (!r) throw new Error("Preferences missing");
  const defaults = defaultNotificationPrefs();
  const stored = parseJson<Partial<NotificationPrefs>>(r.notification_prefs, {});
  return {
    language: r.language,
    currency: r.currency.trim(),
    timezone: r.timezone,
    theme: r.theme,
    // Sem paleta salva (contas anteriores à 0.4): quem já tinha escolhido outra cor de destaque fica com "custom" para não perder a cor.
    palette: (PALETTES as readonly string[]).includes(r.palette ?? "") ? (r.palette as Palette) : r.accent_color.toUpperCase() !== "#10B981" ? "custom" : paletteFromTheme(r.theme),
    hideAmounts: toBool(r.hide_amounts),
    accentColor: r.accent_color,
    textScale: Number(r.text_scale),
    highContrast: toBool(r.high_contrast),
    reduceMotion: toBool(r.reduce_motion),
    notificationPrefs: { ...defaults, ...stored, categories: { ...defaults.categories, ...(stored.categories ?? {}) } },
    dashboardLayout: normalizeDashboardLayout(parseJson(r.dashboard_layout, [])),
  };
}

export async function getPlan(db: Db, userId: string, at: Date): Promise<{ code: PlanCode; until: string | null }> {
  const r = await db.get<{ plan_code: string; valid_until: string | null }>("SELECT plan_code, valid_until FROM user_plans WHERE user_id = ?", [userId]);
  if (!r || !isPlanCode(r.plan_code)) return { code: "FREE", until: null };
  // Planos promocionais expirados voltam automaticamente ao FREE.
  if (r.valid_until && new Date(r.valid_until).getTime() <= at.getTime()) return { code: "FREE", until: null };
  return { code: r.plan_code, until: r.valid_until };
}

export async function buildMe(services: Services, auth: AuthState): Promise<MeResponse> {
  const { db, now, config } = services;
  const user = await db.get<{ id: string; email: string; role: "user" | "admin"; mfa_enabled: unknown; created_at: string }>(
    "SELECT id, email, role, mfa_enabled, created_at FROM users WHERE id = ?",
    [auth.userId],
  );
  if (!user) throw new Error("User missing");
  const plan = await getPlan(db, auth.userId, now());
  const preview = auth.role === "admin" && isPlanCode(auth.previewPlan) ? auth.previewPlan : null;
  return {
    user: { id: user.id, email: user.email, role: user.role, mfaEnabled: toBool(user.mfa_enabled), createdAt: user.created_at },
    session: { id: auth.sessionId, mfaVerified: auth.mfaVerified, previewPlan: preview },
    profile: await getProfile(db, auth.userId),
    preferences: await getPreferences(db, auth.userId),
    plan: { code: plan.code, effectiveCode: preview ?? plan.code, until: plan.until, simulated: preview !== null },
    unreadNotifications: await unreadCount(db, auth.userId),
    integrations: config.integrations,
  };
}
