/** Contratos da API compartilhados entre backend e frontend. */
import type { Language } from "./locale.ts";
import type { NotificationPrefs, PlanCode, Theme, Palette, WidgetLayoutItem, ResidenceType, PersonalGoal, NotificationCategory } from "./catalog.ts";

export type Role = "user" | "admin";
export type AccountStatus = "active" | "suspended" | "blocked";

export interface ApiError {
  error: { code: string; message: string; fields?: Record<string, string> };
}

export interface MeResponse {
  user: {
    id: string;
    email: string;
    role: Role;
    mfaEnabled: boolean;
    createdAt: string;
  };
  session: { id: string; mfaVerified: boolean; previewPlan: PlanCode | null };
  profile: ProfileDto;
  preferences: PreferencesDto;
  plan: { code: PlanCode; effectiveCode: PlanCode; until: string | null; simulated: boolean };
  unreadNotifications: number;
  integrations: { google: boolean; apple: boolean; phone: boolean };
}

export interface ProfileDto {
  displayName: string | null;
  avatarDataUrl: string | null;
  country: string | null;
  state: string | null;
  city: string | null;
  profession: string | null;
  residenceType: ResidenceType | null;
  goals: PersonalGoal[];
  onboardingStep: number;
  onboardingCompletedAt: string | null;
}

export interface PreferencesDto {
  language: Language;
  currency: string;
  timezone: string;
  theme: Theme;
  palette: Palette;
  /** Oculta os valores monetários na tela (um toque no ícone de olho). */
  hideAmounts: boolean;
  accentColor: string;
  textScale: number;
  highContrast: boolean;
  reduceMotion: boolean;
  notificationPrefs: NotificationPrefs;
  dashboardLayout: WidgetLayoutItem[];
}

export interface NotificationDto {
  id: string;
  category: NotificationCategory;
  priority: "low" | "normal" | "high";
  titleKey: string;
  bodyKey: string;
  params: Record<string, string>;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface SessionDto {
  id: string;
  deviceLabel: string;
  ip: string | null;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}
