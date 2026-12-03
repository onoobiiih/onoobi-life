import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DICTIONARIES,
  SUPPORTED_LANGUAGES,
  formatMoney,
  parseMoney,
  currencyExponent,
  sumMinor,
  normalizeDashboardLayout,
  defaultDashboardLayout,
  WIDGETS,
  MODULES,
  QUICK_ACTIONS,
  passwordIssues,
  negotiateLanguage,
  greetingPeriod,
  isTimeZone,
  isCurrency,
  isCountry,
  isAvatarDataUrl,
  translate,
  RESIDENCE_TYPES,
  PERSONAL_GOALS,
  NOTIFICATION_CATEGORIES,
  DEFAULT_PLANS,
} from "../src/index.ts";
import type { TranslationKey } from "../src/index.ts";

const en = DICTIONARIES["en-US"];
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

test("i18n: every language has exactly the same keys, none empty, same placeholders", () => {
  const keys = Object.keys(en).sort();
  for (const lang of SUPPORTED_LANGUAGES) {
    const dict = DICTIONARIES[lang];
    assert.deepEqual(Object.keys(dict).sort(), keys, `key mismatch in ${lang}`);
    for (const k of keys as TranslationKey[]) {
      assert.ok(dict[k].trim().length > 0, `${lang}:${k} is empty`);
      assert.equal(placeholders(dict[k]), placeholders(en[k]), `${lang}:${k} placeholders differ`);
    }
  }
});

test("i18n: every catalog id used by the UI has a translation", () => {
  const required: string[] = [
    ...MODULES.map((m) => `module.${m.id}`),
    ...MODULES.map((m) => `moduleInfo.${m.id}`),
    ...WIDGETS.map((w) => `widget.${w.id}`),
    ...QUICK_ACTIONS.map((q) => `quick.${q.id}`),
    ...RESIDENCE_TYPES.map((r) => `residence.${r}`),
    ...PERSONAL_GOALS.map((g) => `goal.${g}`),
    ...NOTIFICATION_CATEGORIES.map((c) => `notifCat.${c}`),
    ...DEFAULT_PLANS.flatMap((p) => [`plan.${p.code}`, ...p.features.map((f) => `planFeature.${f}`)]),
    ...[1, 2, 3, 4, 5, 6, 7].map((s) => `stage.${s}`),
  ];
  for (const k of required) assert.ok(k in en, `missing translation key ${k}`);
});

test("i18n: interpolation", () => {
  assert.equal(translate("pt-BR", "onboarding.progress", { current: 2, total: 4 }), "Etapa 2 de 4");
  assert.equal(translate("es", "greeting.morning", { name: "Ana" }), "¡Buenos días, Ana!");
});

test("money: exponent per currency", () => {
  assert.equal(currencyExponent("USD"), 2);
  assert.equal(currencyExponent("JPY"), 0);
  assert.equal(currencyExponent("BHD"), 3);
});

test("money: format respects locale", () => {
  assert.equal(formatMoney(123456, "USD", "en-US"), "$1,234.56");
  assert.equal(formatMoney(123456, "BRL", "pt-BR").replace(/ /g, " "), "R$ 1.234,56");
  assert.equal(formatMoney(-5, "USD", "en-US"), "-$0.05");
  assert.equal(formatMoney(500, "JPY", "en-US"), "¥500");
});

test("money: parse common inputs to minor units", () => {
  const cases: Array<[string, string, number | null]> = [
    ["1234.56", "USD", 123456],
    ["1,234.56", "USD", 123456],
    ["1.234,56", "BRL", 123456],
    ["1234,5", "BRL", 123450],
    ["1,234", "USD", 123400],
    ["12", "USD", 1200],
    ["-12.30", "USD", -1230],
    ["0.125", "USD", null],
    ["abc", "USD", null],
    ["", "USD", null],
    ["500", "JPY", 500],
    ["0.1", "USD", 10],
  ];
  for (const [input, cur, expected] of cases) assert.equal(parseMoney(input, cur), expected, `${input} ${cur}`);
});

test("money: 0.1 + 0.2 is exact in minor units", () => {
  assert.equal(sumMinor([parseMoney("0.1", "USD")!, parseMoney("0.2", "USD")!]), 30);
});

test("dashboard layout normalization drops unknown/duplicate ids and appends new widgets", () => {
  const out = normalizeDashboardLayout([
    { id: "alerts", visible: true },
    { id: "alerts", visible: false },
    { id: "hacker", visible: true },
    { id: "balance", visible: "yes" },
  ]);
  assert.equal(out[0].id, "alerts");
  assert.equal(out[0].visible, true);
  assert.equal(out[1].id, "balance");
  assert.equal(out[1].visible, false);
  assert.equal(out.length, WIDGETS.length);
  assert.equal(new Set(out.map((w) => w.id)).size, WIDGETS.length);
  assert.deepEqual(normalizeDashboardLayout("garbage"), defaultDashboardLayout());
});

test("password policy", () => {
  assert.deepEqual(passwordIssues("Sup3r-Secret!"), []);
  assert.ok(passwordIssues("short").includes("tooShort"));
  assert.ok(passwordIssues("alllowercaseletters").includes("needsVariety"));
  assert.ok(passwordIssues("Mariana2026!x", "mariana@example.com").includes("containsEmail"));
});

test("locale helpers", () => {
  assert.equal(negotiateLanguage(["pt-PT", "en"]), "pt-BR");
  assert.equal(negotiateLanguage(["es-MX"]), "es");
  assert.equal(negotiateLanguage(["fr-FR"]), "en-US");
  assert.ok(isTimeZone("America/New_York"));
  assert.ok(!isTimeZone("Mars/Base"));
  assert.ok(isCurrency("BRL"));
  assert.ok(!isCurrency("XYZ1"));
  assert.ok(isCountry("BR"));
  assert.ok(!isCountry("ZZ"));
});

test("greeting uses the user's time zone, not the server's", () => {
  const d = new Date("2026-12-03T15:00:00Z");
  assert.equal(greetingPeriod(d, "America/New_York"), "morning"); // 10:00
  assert.equal(greetingPeriod(d, "Asia/Tokyo"), "night"); // 00:00
  assert.equal(greetingPeriod(d, "Europe/London"), "afternoon"); // 15:00
});

test("avatar data url validation", () => {
  assert.ok(isAvatarDataUrl("data:image/png;base64,iVBORw0KGgo="));
  assert.ok(!isAvatarDataUrl("data:image/svg+xml;base64,PHN2Zz4="));
  assert.ok(!isAvatarDataUrl("https://example.com/a.png"));
  assert.ok(!isAvatarDataUrl("data:image/png;base64," + "A".repeat(300_000)));
});

import { advanceDate, periodRange, monthlyNeeded, isIsoDate, todayIn, EXPENSE_CATEGORIES, INCOME_CATEGORIES, ACCOUNT_TYPES, PAYMENT_METHODS } from "../src/index.ts";

test("finance date helpers", () => {
  assert.equal(advanceDate("2026-01-31", "monthly"), "2026-02-28");
  assert.equal(advanceDate("2026-12-15", "monthly"), "2027-01-15");
  assert.equal(advanceDate("2026-12-03", "weekly"), "2026-12-10");
  assert.equal(advanceDate("2028-02-29", "yearly"), "2029-02-28");
  assert.deepEqual(periodRange("monthly", "2026-02-10"), { start: "2026-02-01", end: "2026-02-28" });
  assert.deepEqual(periodRange("weekly", "2026-12-03"), { start: "2026-11-30", end: "2026-12-06" });
  assert.ok(isIsoDate("2026-02-28") && !isIsoDate("2026-02-30") && !isIsoDate("x"));
  assert.equal(todayIn("Asia/Tokyo", new Date("2026-12-03T20:00:00Z")), "2026-12-04");
});

test("goal monthly contribution", () => {
  assert.equal(monthlyNeeded(120000, 0, "2026-01-01", "2027-01-01"), 10000);
  assert.equal(monthlyNeeded(100000, 100000, "2026-01-01", "2027-01-01"), 0);
  assert.equal(monthlyNeeded(5000, 0, "2026-01-01", "2025-12-01"), 5000);
  assert.equal(monthlyNeeded(5000, 0, "2026-01-01", null), null);
});

test("finance option lists are translated", () => {
  const en = DICTIONARIES["en-US"] as Record<string, string>;
  for (const c of [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES]) assert.ok(`cat.${c}` in en, `cat.${c}`);
  for (const a of ACCOUNT_TYPES) assert.ok(`accountType.${a}` in en, `accountType.${a}`);
  for (const p of PAYMENT_METHODS) assert.ok(`payment.${p}` in en, `payment.${p}`);
});

import { simulatePayoff } from "../src/finance.ts";
test("simulatePayoff: avalanche pays less interest than snowball; infeasible when below minimums or interest", () => {
  const debts = [
    { id: "card", balanceMinor: 500000, aprBp: 2499, minPaymentMinor: 15000 },
    { id: "car", balanceMinor: 150000, aprBp: 600, minPaymentMinor: 10000 },
  ];
  const av = simulatePayoff(debts, 60000, "avalanche");
  const sn = simulatePayoff(debts, 60000, "snowball");
  assert.ok(av.feasible && sn.feasible);
  assert.ok(av.totalInterestMinor <= sn.totalInterestMinor);
  assert.equal(sn.payoffOrder[0].id, "car");
  assert.equal(av.payoffOrder.length, 2);
  assert.equal(simulatePayoff(debts, 20000, "avalanche").feasible, false, "below minimums");
  assert.equal(simulatePayoff([{ id: "x", balanceMinor: 1000000, aprBp: 3000, minPaymentMinor: 0 }], 2000, "avalanche").feasible, false, "below interest");
  assert.equal(simulatePayoff([], 1000, "snowball").months, 0);
});
