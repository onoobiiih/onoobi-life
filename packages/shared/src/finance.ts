/** Regras financeiras compartilhadas (cliente e servidor). Todos os valores em unidades menores. */

export const ACCOUNT_TYPES = ["checking", "savings", "cash", "credit_card", "wallet", "joint", "international", "other"] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const EXPENSE_CATEGORIES = [
  "rent", "mortgage", "electricity", "water", "gas", "internet", "phone", "food", "groceries", "restaurants",
  "fuel", "transport", "health", "insurance", "education", "leisure", "travel", "clothing", "subscriptions",
  "pets", "taxes", "maintenance", "business", "debts", "other",
] as const;
export const INCOME_CATEGORIES = ["salary", "overtime", "freelance", "commissions", "tips", "benefits", "refunds", "rentalIncome", "otherIncome"] as const;

export const CATEGORY_ICONS: Record<string, string> = {
  rent: "home", mortgage: "home", electricity: "zap", water: "box", gas: "zap", internet: "globe", phone: "phone",
  food: "cart", groceries: "cart", restaurants: "cart", fuel: "car", transport: "car", health: "heart", insurance: "shield",
  education: "briefcase", leisure: "sparkles", travel: "plane", clothing: "tag", subscriptions: "repeat", pets: "paw",
  taxes: "bank", maintenance: "tool", business: "briefcase", debts: "trendingDown", other: "list",
  salary: "wallet", overtime: "clock", freelance: "briefcase", commissions: "star", tips: "sparkles", benefits: "heart",
  refunds: "repeat", rentalIncome: "home", otherIncome: "plus",
};

export const PAYMENT_METHODS = ["cash", "debit", "credit", "bankTransfer", "pix", "wallet", "check", "other"] as const;
export const BILL_FREQUENCIES = ["once", "weekly", "monthly", "yearly"] as const;
export type BillFrequency = (typeof BILL_FREQUENCIES)[number];
export const BILL_STATUSES = ["pending", "paid", "scheduled", "disputed"] as const;
export const GOAL_PRIORITIES = ["low", "medium", "high"] as const;
export const BUDGET_PERIODS = ["monthly", "weekly"] as const;
export const BUDGET_THRESHOLDS = [50, 75, 90, 100] as const;

export function isIsoDate(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Data de hoje (YYYY-MM-DD) no fuso do usuário. */
export function todayIn(timeZone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return parts; // en-CA => YYYY-MM-DD
}

export function addDays(date: string, days: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Avança uma data conforme a frequência; meses preservam o dia quando possível (31 → último dia). */
export function advanceDate(date: string, freq: BillFrequency): string {
  if (freq === "weekly") return addDays(date, 7);
  const [y, m, d] = date.split("-").map(Number);
  const months = freq === "monthly" ? 1 : freq === "yearly" ? 12 : 0;
  const total = m - 1 + months;
  const ny = y + Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/** Intervalo [início, fim] (inclusivo) do período atual do orçamento. Semana começa na segunda-feira. */
export function periodRange(period: "monthly" | "weekly", today: string): { start: string; end: string } {
  if (period === "monthly") {
    const [y, m] = today.split("-").map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { start: `${today.slice(0, 7)}-01`, end: `${today.slice(0, 7)}-${String(last).padStart(2, "0")}` };
  }
  const dow = (new Date(today + "T00:00:00Z").getUTCDay() + 6) % 7; // 0 = segunda
  const start = addDays(today, -dow);
  return { start, end: addDays(start, 6) };
}

/** Quanto guardar por mês para atingir a meta no prazo (arredondado para cima). null se sem prazo. */
export function monthlyNeeded(targetMinor: number, savedMinor: number, today: string, deadline: string | null): number | null {
  if (!deadline) return null;
  const remaining = Math.max(0, targetMinor - savedMinor);
  if (remaining === 0) return 0;
  if (deadline <= today) return remaining;
  const [y1, m1, d1] = today.split("-").map(Number);
  const [y2, m2, d2] = deadline.split("-").map(Number);
  let months = (y2 - y1) * 12 + (m2 - m1);
  if (d2 < d1) months -= 1;
  return Math.ceil(remaining / Math.max(1, months));
}

/* ------------------------------------------------------------ Dívidas (Etapa 2, parte 2) */

export const DEBT_KINDS = ["credit_card", "personal_loan", "auto_loan", "mortgage", "student_loan", "medical", "family", "other"] as const;
export type DebtKind = (typeof DEBT_KINDS)[number];
export const PAYOFF_STRATEGIES = ["avalanche", "snowball"] as const;
export type PayoffStrategy = (typeof PAYOFF_STRATEGIES)[number];

export interface PayoffDebt {
  id: string;
  balanceMinor: number;
  /** Juros ao ano em pontos-base (24,99% = 2499). */
  aprBp: number;
  minPaymentMinor: number;
}
export interface PayoffResult {
  feasible: boolean;
  months: number;
  totalInterestMinor: number;
  totalPaidMinor: number;
  /** Em que mês (1 = próximo mês) cada dívida termina, na ordem em que terminam. */
  payoffOrder: { id: string; month: number }[];
}

/**
 * Simula a quitação mês a mês com um valor mensal total.
 *  - avalanche: o que sobra dos mínimos vai para a dívida com maior juro (paga menos juros).
 *  - snowball (bola de neve): vai para a menor dívida (vitórias rápidas).
 * Quando uma dívida termina, o valor dela continua no plano e passa para a próxima.
 */
export function simulatePayoff(debts: PayoffDebt[], monthlyBudgetMinor: number, strategy: PayoffStrategy, maxMonths = 600): PayoffResult {
  const live = debts.filter((d) => d.balanceMinor > 0).map((d) => ({ ...d, bal: d.balanceMinor }));
  const result: PayoffResult = { feasible: true, months: 0, totalInterestMinor: 0, totalPaidMinor: 0, payoffOrder: [] };
  if (!live.length) return result;
  const minSum = live.reduce((s, d) => s + Math.max(0, d.minPaymentMinor), 0);
  if (monthlyBudgetMinor <= 0 || monthlyBudgetMinor < minSum) return { ...result, feasible: false };
  let prevTotal = live.reduce((s, d) => s + d.bal, 0);
  for (let month = 1; month <= maxMonths; month++) {
    // 1) juros do mês
    let interestThisMonth = 0;
    for (const d of live) {
      if (d.bal <= 0) continue;
      const i = Math.round((d.bal * d.aprBp) / 10000 / 12);
      d.bal += i;
      interestThisMonth += i;
    }
    result.totalInterestMinor += interestThisMonth;
    // 2) mínimos
    let left = monthlyBudgetMinor;
    for (const d of live) {
      if (d.bal <= 0) continue;
      const pay = Math.min(d.bal, Math.max(0, d.minPaymentMinor), left);
      d.bal -= pay;
      left -= pay;
      result.totalPaidMinor += pay;
    }
    // 3) o que sobra vai para a dívida-alvo, depois para as seguintes
    const order = live
      .filter((d) => d.bal > 0)
      .sort((a, b) => (strategy === "avalanche" ? b.aprBp - a.aprBp || a.bal - b.bal : a.bal - b.bal || b.aprBp - a.aprBp));
    for (const d of order) {
      if (left <= 0) break;
      const pay = Math.min(d.bal, left);
      d.bal -= pay;
      left -= pay;
      result.totalPaidMinor += pay;
    }
    for (const d of live) {
      if (d.bal <= 0 && !result.payoffOrder.some((x) => x.id === d.id)) result.payoffOrder.push({ id: d.id, month });
    }
    if (live.every((d) => d.bal <= 0)) {
      result.months = month;
      return result;
    }
    // Se o pagamento não cobre nem os juros, a dívida nunca diminui.
    const total = live.reduce((s, d) => s + Math.max(0, d.bal), 0);
    if (total >= prevTotal) return { ...result, feasible: false };
    prevTotal = total;
  }
  return { ...result, feasible: false, months: maxMonths };
}
