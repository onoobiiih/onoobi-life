/**
 * Catálogo de módulos, widgets, ações rápidas e planos.
 * "stage" indica em qual etapa do roadmap o módulo fica operacional.
 * A interface usa esse dado para NUNCA apresentar um módulo pendente como funcional.
 */

export const CURRENT_STAGE = 2;

export const STAGES = [1, 2, 3, 4, 5, 6, 7] as const;
export type Stage = (typeof STAGES)[number];

export type ModuleArea = "finance" | "life" | "savings" | "work" | "ecosystem";

export interface ModuleDef {
  id: string;
  area: ModuleArea;
  stage: Stage;
  icon: string;
  /** Rota do módulo quando estiver funcionando. Enquanto ausente, o módulo abre sua página informativa. */
  route?: string;
}

/** Um módulo está pronto (verde) quando tem rota: é liberado individualmente, sem esperar a etapa inteira. */
export function isModuleReady(m: { stage: number; route?: string }): boolean {
  return Boolean(m.route);
}

/** Funcionalidades da Etapa 1, já disponíveis, com o caminho exato no app. */
export const FOUNDATION_FEATURES: Array<{ id: string; icon: string; route: string; adminOnly?: boolean }> = [
  { id: "dashboard", icon: "home", route: "/" },
  { id: "profile", icon: "user", route: "/profile/profile" },
  { id: "security", icon: "shieldCheck", route: "/profile/security" },
  { id: "languages", icon: "globe", route: "/profile/preferences" },
  { id: "appearance", icon: "palette", route: "/profile/appearance" },
  { id: "notifications", icon: "bell", route: "/notifications" },
  { id: "privacy", icon: "lock", route: "/profile/privacy" },
  { id: "admin", icon: "shieldCheck", route: "/admin", adminOnly: true },
];

export const MODULES: ModuleDef[] = [
  // Finanças — Etapa 2
  { id: "accounts", area: "finance", stage: 2, icon: "wallet" , route: "/finance/accounts" },
  { id: "transactions", area: "finance", stage: 2, icon: "list" , route: "/finance/transactions" },
  { id: "budgets", area: "finance", stage: 2, icon: "pie" , route: "/finance/budgets" },
  { id: "bills", area: "finance", stage: 2, icon: "calendarCheck" , route: "/finance/bills" },
  { id: "goals", area: "finance", stage: 2, icon: "star" , route: "/finance/goals" },
  { id: "debts", area: "finance", stage: 2, icon: "trendingDown", route: "/finance/debts" },
  { id: "reports", area: "finance", stage: 2, icon: "chart", route: "/finance/reports" },
  { id: "receipts", area: "finance", stage: 2, icon: "scan", route: "/finance/receipts" },
  { id: "subscriptions", area: "finance", stage: 5, icon: "repeat" },
  { id: "banks", area: "finance", stage: 6, icon: "bank" },
  // Minha Vida — Etapa 3
  { id: "calendar", area: "life", stage: 3, icon: "calendar" },
  { id: "tasks", area: "life", stage: 3, icon: "check" },
  { id: "documents", area: "life", stage: 3, icon: "lock" },
  { id: "home", area: "life", stage: 3, icon: "home" },
  { id: "vehicles", area: "life", stage: 3, icon: "car" },
  { id: "family", area: "life", stage: 3, icon: "users" },
  { id: "pets", area: "life", stage: 3, icon: "paw" },
  { id: "pantry", area: "life", stage: 3, icon: "box" },
  { id: "travel", area: "life", stage: 3, icon: "plane" },
  { id: "health", area: "life", stage: 3, icon: "heart" },
  // Economia — Etapa 4
  { id: "shopping", area: "savings", stage: 4, icon: "cart" },
  { id: "prices", area: "savings", stage: 4, icon: "tag" },
  { id: "savingsCalc", area: "savings", stage: 4, icon: "piggy" },
  // Trabalho — Etapa 4
  { id: "work", area: "work", stage: 4, icon: "clock" },
  { id: "selfEmployed", area: "work", stage: 4, icon: "briefcase" },
  // Ecossistema e inteligência — Etapas 5 e 6
  { id: "automations", area: "ecosystem", stage: 5, icon: "zap" },
  { id: "assistant", area: "ecosystem", stage: 6, icon: "sparkles" },
  { id: "protect", area: "ecosystem", stage: 6, icon: "shield" },
  { id: "jobs", area: "ecosystem", stage: 6, icon: "search" },
  { id: "services", area: "ecosystem", stage: 6, icon: "tool" },
];

export interface WidgetDef {
  id: string;
  stage: Stage;
  /** Widgets visíveis por padrão para um novo usuário. */
  defaultVisible: boolean;
  moduleId?: string;
}

export const WIDGETS: WidgetDef[] = [
  { id: "setup", stage: 1, defaultVisible: true },
  { id: "alerts", stage: 1, defaultVisible: true },
  { id: "balance", stage: 2, defaultVisible: false, moduleId: "accounts" }, // já aparece no topo do painel (0.4.0)
  { id: "availableAfterBills", stage: 2, defaultVisible: true, moduleId: "bills" },
  { id: "upcomingBills", stage: 2, defaultVisible: false, moduleId: "bills" }, // topo: Próximos pagamentos
  { id: "recentExpenses", stage: 2, defaultVisible: true, moduleId: "transactions" },
  { id: "goals", stage: 2, defaultVisible: false, moduleId: "goals" }, // topo: Minhas metas
  { id: "todayEvents", stage: 3, defaultVisible: true, moduleId: "calendar" },
  { id: "tasks", stage: 3, defaultVisible: true, moduleId: "tasks" },
  { id: "maintenance", stage: 3, defaultVisible: false, moduleId: "home" },
  { id: "expiringDocs", stage: 3, defaultVisible: false, moduleId: "documents" },
  { id: "shoppingList", stage: 4, defaultVisible: false, moduleId: "shopping" },
  { id: "savings", stage: 4, defaultVisible: false, moduleId: "savingsCalc" },
  { id: "weeklySummary", stage: 5, defaultVisible: false, moduleId: "reports" },
];

export const WIDGET_IDS = WIDGETS.map((w) => w.id);

export interface WidgetLayoutItem {
  id: string;
  visible: boolean;
}

export function defaultDashboardLayout(): WidgetLayoutItem[] {
  return WIDGETS.map((w) => ({ id: w.id, visible: w.defaultVisible }));
}

/**
 * Normaliza um layout salvo: remove ids desconhecidos/duplicados e acrescenta
 * widgets novos (lançados depois que o usuário salvou o layout) no final.
 */
export function normalizeDashboardLayout(input: unknown): WidgetLayoutItem[] {
  const out: WidgetLayoutItem[] = [];
  const seen = new Set<string>();
  if (Array.isArray(input)) {
    for (const item of input) {
      if (!item || typeof item !== "object") continue;
      const id = (item as { id?: unknown }).id;
      const visible = (item as { visible?: unknown }).visible;
      if (typeof id !== "string" || !WIDGET_IDS.includes(id) || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, visible: visible === true });
    }
  }
  for (const w of WIDGETS) if (!seen.has(w.id)) out.push({ id: w.id, visible: w.defaultVisible });
  return out;
}

export interface QuickActionDef {
  id: string;
  stage: Stage;
  icon: string;
  route?: string;
}

export const QUICK_ACTIONS: QuickActionDef[] = [
  { id: "addExpense", stage: 2, icon: "minus", route: "/finance/transactions?new=expense" },
  { id: "addIncome", stage: 2, icon: "plus", route: "/finance/transactions?new=income" },
  { id: "scanReceipt", stage: 2, icon: "scan" },
  { id: "addReminder", stage: 3, icon: "bell" },
  { id: "addTask", stage: 3, icon: "check" },
  { id: "addDocument", stage: 3, icon: "lock" },
  { id: "logFuel", stage: 3, icon: "car" },
  { id: "logHours", stage: 4, icon: "clock" },
  { id: "addShoppingList", stage: 4, icon: "cart" },
];

export const RESIDENCE_TYPES = ["ownHouse", "rentedHouse", "ownApartment", "rentedApartment", "withFamily", "other"] as const;
export type ResidenceType = (typeof RESIDENCE_TYPES)[number];

export const PERSONAL_GOALS = [
  "saveMoney",
  "getOrganized",
  "controlExpenses",
  "planFuture",
  "manageHome",
  "payDebts",
  "organizeFamily",
  "trackWork",
] as const;
export type PersonalGoal = (typeof PERSONAL_GOALS)[number];

export const NOTIFICATION_CATEGORIES = [
  "finance",
  "work",
  "family",
  "home",
  "vehicles",
  "documents",
  "shopping",
  "security",
  "system",
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_CHANNELS = ["inApp", "push", "email"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export interface NotificationPrefs {
  categories: Record<NotificationCategory, Record<NotificationChannel, boolean>>;
  quietHours: { enabled: boolean; start: string; end: string };
  /** Por padrão, não exibir valores ou dados sensíveis na tela bloqueada. */
  hideSensitiveOnLockScreen: boolean;
}

export function defaultNotificationPrefs(): NotificationPrefs {
  const categories = {} as NotificationPrefs["categories"];
  for (const c of NOTIFICATION_CATEGORIES) {
    // Segurança sempre começa com todos os canais ativos; o resto, somente in-app + push.
    categories[c] = { inApp: true, push: true, email: c === "security" };
  }
  return { categories, quietHours: { enabled: false, start: "22:00", end: "07:00" }, hideSensitiveOnLockScreen: true };
}

export const PLAN_CODES = ["FREE", "PLUS", "FAMILY", "BUSINESS"] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

export function isPlanCode(v: unknown): v is PlanCode {
  return typeof v === "string" && (PLAN_CODES as readonly string[]).includes(v);
}

/** Valores iniciais (editáveis pelo administrador). Preços em centavos de USD. */
export const DEFAULT_PLANS: Array<{
  code: PlanCode;
  priceMonthlyMinor: number;
  priceYearlyMinor: number;
  trialDays: number;
  maxMembers: number;
  features: string[];
}> = [
  { code: "FREE", priceMonthlyMinor: 0, priceYearlyMinor: 0, trialDays: 0, maxMembers: 1, features: ["manualFinance", "basicBudget", "calendar", "reminders", "shoppingList", "goals", "basicReports"] },
  { code: "PLUS", priceMonthlyMinor: 499, priceYearlyMinor: 4990, trialDays: 7, maxMembers: 1, features: ["allPersonalModules", "advancedReports", "subscriptionManager", "automations", "scannerPlus", "vault", "vehicles", "home", "priceComparison", "assistant", "noAds"] },
  { code: "FAMILY", priceMonthlyMinor: 999, priceYearlyMinor: 9990, trialDays: 7, maxMembers: 6, features: ["plusFeatures", "familyCalendar", "sharedBudget", "expenseSplit", "sharedLists", "chores", "memberPermissions", "familyGoals"] },
  { code: "BUSINESS", priceMonthlyMinor: 1999, priceYearlyMinor: 19990, trialDays: 7, maxMembers: 1, features: ["personalAndPro", "clients", "services", "invoices", "receipts", "timeTracking", "proReports", "businessExpenses", "extendedAutomationsAi"] },
];

export const ACCENT_COLORS = ["#10B981", "#0EA5E9", "#6366F1", "#F59E0B", "#EF4444", "#EC4899", "#14B8A6", "#64748B"] as const;
export const THEMES = ["light", "dark", "auto"] as const;
export type Theme = (typeof THEMES)[number];
/**
 * Paletas visuais do ONUBI Life. "auto" alterna Clean White / Midnight conforme o aparelho;
 * "custom" usa a cor de destaque escolhida e o modo claro/escuro do campo theme.
 */
export const PALETTES = ["auto", "midnight", "emerald", "clean_white", "ocean_blue", "black_premium", "custom"] as const;
export type Palette = (typeof PALETTES)[number];
/** Modo claro/escuro implícito de cada paleta (custom e auto mantêm o campo theme). */
export const PALETTE_MODE: Record<Palette, Theme | null> = {
  auto: "auto",
  midnight: "dark",
  emerald: "dark",
  clean_white: "light",
  ocean_blue: "dark",
  black_premium: "dark",
  custom: null,
};
/** Paleta de quem ainda não escolheu nenhuma (dados anteriores à versão 0.4). */
export function paletteFromTheme(theme: Theme): Palette {
  return theme === "light" ? "clean_white" : theme === "dark" ? "midnight" : "auto";
}
export const TEXT_SCALES = [0.9, 1, 1.15, 1.3] as const;
