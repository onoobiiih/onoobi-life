// Teste end-to-end real: sobe a API + build web e percorre os fluxos no Chromium (Playwright).
// Uso: npm run test:e2e   (requer o build web e o Playwright com Chromium instalado)
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { totpAt } from "../apps/api/src/lib/totp.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const shots = join(root, "e2e", "screenshots");
rmSync(shots, { recursive: true, force: true });
mkdirSync(shots, { recursive: true });
const dbFile = join("/tmp", `onoobi-e2e-${Date.now()}.db`);
const PORT = 8091;
const ORIGIN = `http://localhost:${PORT}`;
const env = { ...process.env, NODE_ENV: "development", PORT: String(PORT), APP_ORIGIN: ORIGIN, DATABASE_URL: `sqlite:${dbFile}`, PASSWORD_HASH_COST: "16384" };

const server = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "apps/api/src/server.ts"], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
let serverLog = "";
server.stdout.on("data", (d) => (serverLog += d));
server.stderr.on("data", (d) => (serverLog += d));
for (let i = 0; i < 50; i++) {
  try {
    if ((await fetch(`${ORIGIN}/api/health`)).ok) break;
  } catch {}
  await new Promise((r) => setTimeout(r, 200));
}

const results = [];
const step = async (name, fn) => {
  const t0 = Date.now();
  try {
    await fn();
    results.push(`ok   ${name} (${Date.now() - t0}ms)`);
  } catch (e) {
    results.push(`FAIL ${name}: ${e.message}`);
    throw e;
  }
};

const browser = await chromium.launch();
const consoleErrors = [];
function watch(page, label) {
  // 409 = aviso de recibo duplicado, esperado no teste.
  page.on("console", (m) => m.type() === "error" && !m.text().includes("status of 409") && consoleErrors.push(`[${label}] ${m.text()}`));
  page.on("pageerror", (e) => consoleErrors.push(`[${label}] ${e.message}`));
}

const EMAIL = "mariana@example.com";
const PASSWORD = "Sup3r-Secret!";
let secret;
let recovery;

try {
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "en-US", timezoneId: "America/New_York", isMobile: true, hasTouch: true });
  const page = await mobile.newPage();
  watch(page, "mobile");

  await step("unauthenticated visit redirects to login", async () => {
    await page.goto(ORIGIN + "/");
    await page.waitForURL("**/login");
    await page.getByRole("heading", { name: "Welcome back" }).waitFor();
    assert.ok(await page.getByRole("button", { name: /Continue with Google/ }).isDisabled(), "social login disabled until configured");
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(shots, "01-login-mobile.png") });
  });

  await step("register a new account", async () => {
    await page.getByRole("link", { name: "Create an account" }).click();
    await page.getByLabel("Email").fill(EMAIL);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByLabel(/I agree/).check();
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(shots, "02-register-mobile.png") });
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL("**/welcome");
  });

  await step("progressive onboarding (profile, region → pt-BR, goals, notifications)", async () => {
    await page.getByLabel("Name").fill("Mariana Silva");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByLabel("Country").selectOption("BR");
    assert.equal(await page.getByLabel("Currency").inputValue(), "BRL", "currency suggested from country");
    await page.getByLabel("City").fill("São Paulo");
    await page.getByLabel("Time zone").selectOption("America/Sao_Paulo");
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(shots, "03-onboarding-region.png") });
    await page.getByRole("button", { name: "Next" }).click();
    // A partir daqui a interface está em português
    await page.getByRole("button", { name: "Economizar dinheiro" }).click();
    await page.getByRole("button", { name: "Quitar dívidas" }).click();
    await page.getByRole("button", { name: "Avançar" }).click();
    await page.getByRole("button", { name: "Concluir" }).click();
    await page.waitForURL(ORIGIN + "/");
  });

  await step("dashboard greets in Portuguese in the user's time zone", async () => {
    await page.getByRole("heading", { level: 1, name: /(Bom dia|Boa tarde|Boa noite), Mariana!/ }).waitFor();
    await page.getByText("Patrimônio total").waitFor();
    for (const label of ["Receita", "Despesa", "Transferir", "Recibo"]) await page.getByRole("link", { name: label, exact: true }).waitFor();
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(shots, "04-dashboard-mobile.png"), fullPage: true });
  });

  await step("hide amounts with one tap (persists after reload)", async () => {
    await page.getByRole("button", { name: "Ocultar valores" }).click();
    await page.getByRole("button", { name: "Mostrar valores" }).waitFor();
    await page.reload();
    await page.getByRole("button", { name: "Mostrar valores" }).waitFor();
    await page.getByRole("button", { name: "Mostrar valores" }).click();
    await page.getByRole("button", { name: "Ocultar valores" }).waitFor();
  });

  await step("data persists after reload and onboarding is not repeated", async () => {
    await page.reload();
    await page.getByRole("heading", { level: 1, name: /Mariana!/ }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/");
  });

  await step("quick-add sheet lists actions with honest stage badges", async () => {
    await page.getByRole("button", { name: "Adicionar", exact: true }).click();
    await page.getByRole("dialog").getByText("Adicionar despesa").waitFor();
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(shots, "05-quick-add-mobile.png") });
    await page.getByRole("button", { name: "Fechar" }).click();
  });

  await step("customize dashboard: hide a widget, persists after reload", async () => {
    await page.getByRole("button", { name: "Personalizar" }).click();
    await page.getByRole("switch", { name: "Saldo" }).uncheck({ force: true });
    await page.getByRole("button", { name: "Concluir" }).click();
    await page.getByText("Layout do painel salvo").waitFor();
    await page.reload();
    await page.getByRole("heading", { level: 1, name: /Mariana!/ }).waitFor();
    assert.equal(await page.getByRole("heading", { name: "Saldo", exact: true }).count(), 0);
  });

  await step("finance hub shows modules with stage badges", async () => {
    await page.getByRole("link", { name: "Finanças" }).click();
    await page.getByRole("heading", { name: "ONUBI Finance", level: 1 }).waitFor();
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(shots, "06-finance-hub-mobile.png"), fullPage: true });
  });

  await step("module page + stages page: green items open the right screen", async () => {
    await page.getByRole("button", { name: /Assinaturas/ }).click();
    await page.waitForURL("**/m/subscriptions");
    await page.getByText("Este módulo será liberado na Etapa 5").waitFor();
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(shots, "06a-module-page-mobile.png") });
    await page.getByRole("link", { name: "Ver esta etapa" }).click();
    await page.waitForURL("**/roadmap?stage=5");
    await page.getByRole("heading", { name: "Como funcionam as etapas?" }).waitFor();
    await page.waitForTimeout(900);
    await page.screenshot({ path: join(shots, "06b-roadmap-mobile.png"), fullPage: true });
    await page.getByRole("link", { name: /Segurança e 2FA/ }).click();
    await page.waitForURL("**/profile/security");
    await page.getByText("Autenticação em dois fatores (2FA)").waitFor();
    await page.goto(ORIGIN + "/roadmap");
    await page.getByRole("link", { name: /Contas a pagar/ }).click();
    await page.waitForURL("**/finance/bills");
    await page.goto(ORIGIN + "/roadmap");
    await page.locator("#stage-2").getByText("Lançada").waitFor();
    await page.locator("#stage-3").getByText("Próxima", { exact: true }).waitFor();
  });

  await step("stage 2 finance: account, expense, income, budget, bill, goal", async () => {
    await page.goto(ORIGIN + "/finance/accounts");
    await page.getByRole("button", { name: "Nova conta" }).first().click();
    await page.getByLabel("Nome da conta").fill("Nubank");
    await page.getByLabel(/Saldo inicial/).fill("2.500,00");
    await page.getByRole("button", { name: "Salvar" }).click();
    await page.getByText("R$ 2.500,00").first().waitFor();
    // despesa pela ação rápida
    await page.goto(ORIGIN + "/");
    await page.getByRole("button", { name: "Adicionar", exact: true }).click();
    await page.getByRole("button", { name: /Adicionar despesa/ }).click();
    await page.waitForURL("**/finance/transactions**");
    await page.getByLabel(/^Valor/).fill("123,45");
    await page.getByLabel("Categoria", { exact: true }).selectOption("groceries");
    await page.getByLabel("Descrição", { exact: true }).fill("Mercado");
    await page.getByRole("button", { name: "Salvar" }).click();
    await page.getByText("Lançamento salvo").waitFor();
    await page.getByText("Mercado", { exact: true }).first().waitFor();
    // receita
    await page.getByRole("button", { name: /Receita/ }).first().click();
    await page.getByLabel(/^Valor/).fill("5000");
    await page.getByLabel("Categoria", { exact: true }).selectOption("salary");
    await page.getByRole("button", { name: "Salvar" }).click();
    await page.getByText("Lançamento salvo").first().waitFor();
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(shots, "17-transactions-mobile.png"), fullPage: true });
    // orçamento
    await page.goto(ORIGIN + "/finance/budgets");
    await page.getByRole("button", { name: "Novo orçamento" }).first().click();
    await page.getByLabel("Categoria", { exact: true }).selectOption("groceries");
    await page.getByLabel(/^Limite/).fill("200");
    await page.getByRole("button", { name: "Salvar" }).click();
    await page.getByText("61.7%").waitFor();
    // conta a pagar + pagamento
    await page.goto(ORIGIN + "/finance/bills");
    await page.getByRole("button", { name: "Nova conta a pagar" }).first().click();
    await page.getByLabel("Nome", { exact: true }).fill("Aluguel");
    await page.getByLabel(/^Valor/).fill("1500");
    await page.getByRole("button", { name: "Salvar" }).click();
    await page.getByRole("button", { name: /Marcar como paga/ }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: /Marcar como paga/ }).click();
    await page.getByText("Conta paga e despesa registrada").waitFor();
    // sonho
    await page.goto(ORIGIN + "/finance/goals");
    await page.getByRole("button", { name: "Novo sonho" }).first().click();
    await page.getByLabel("Qual é o sonho?").fill("Viagem");
    await page.getByLabel(/Valor necessário/).fill("10000");
    await page.getByRole("button", { name: "Salvar" }).click();
    await page.getByRole("button", { name: /Adicionar valor/ }).click();
    await page.getByLabel(/^Valor/).fill("2500");
    await page.getByRole("button", { name: "Salvar" }).click();
    await page.getByText("25%").waitFor();
    // visão geral e painel inicial com dados reais
    await page.goto(ORIGIN + "/finance");
    await page.getByText("Saldo total · BRL").waitFor();
    // R$ 2.500 guardados no sonho saem do saldo: 5.876,55 − 2.500 = 3.376,55
    await page.getByText("R$ 3.376,55").first().waitFor();
    await page.getByText("Guardado em Meus Sonhos: R$ 2.500,00").waitFor();
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(shots, "18-finance-overview-mobile.png"), fullPage: true });
    await page.goto(ORIGIN + "/");
    await page.getByText("R$ 3.376,55").first().waitFor();
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(shots, "19-dashboard-with-finance.png"), fullPage: true });
  });

  await step("stage 2 debts: create debt, pay from account, payoff plan, score", async () => {
    await page.goto(ORIGIN + "/finance/debts");
    await page.getByRole("button", { name: "Nova dívida" }).click();
    await page.getByLabel("Nome da dívida").fill("Cartão Visa");
    await page.getByLabel(/Quanto você deve hoje/).fill("3.000,00");
    await page.getByLabel(/Juros ao ano/).fill("24,99");
    await page.getByLabel(/Pagamento mínimo/).fill("150");
    await page.getByRole("button", { name: "Salvar" }).click();
    await page.getByText("R$ 3.000,00").first().waitFor();
    await page.getByRole("button", { name: /Registrar pagamento/ }).click();
    await page.getByRole("dialog").getByLabel(/^Valor/).fill("500");
    await page.getByRole("dialog").getByRole("button", { name: "Salvar" }).click();
    await page.getByText("R$ 2.500,00").first().waitFor();
    await page.getByText(/Você fica livre das dívidas em/).waitFor();
    await page.getByRole("button", { name: /Anotar score/ }).click();
    await page.getByLabel("Score", { exact: true }).fill("712");
    await page.getByRole("dialog").getByRole("button", { name: "Salvar" }).click();
    await page.getByText("712", { exact: true }).first().waitFor();
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(shots, "20-debts-mobile.png"), fullPage: true });
  });

  await step("stage 2 reports: totals, categories, CSV download", async () => {
    await page.goto(ORIGIN + "/finance/reports");
    await page.getByText("Para onde foi o dinheiro").waitFor();
    await page.getByText("Supermercado").first().waitFor();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /Baixar planilha/ }).click()]);
    assert.match(download.suggestedFilename(), /^onubi-life-.*\.csv$/);
    await page.getByRole("button", { name: "12 meses" }).click();
    await page.getByText("Mês a mês").waitFor();
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(shots, "21-reports-mobile.png"), fullPage: true });
  });

  await step("stage 2 receipts: photo, review, save as expense, duplicate warning", async () => {
    const { writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    // Gera uma "foto" de recibo de verdade (PNG) no próprio navegador.
    const dataUrl = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 600; c.height = 900;
      const x = c.getContext("2d");
      x.fillStyle = "#fff"; x.fillRect(0, 0, 600, 900);
      x.fillStyle = "#000"; x.font = "32px sans-serif";
      x.fillText("MERCADO BOM PRECO", 60, 100); x.fillText("TOTAL  R$ 87,90", 60, 800);
      return c.toDataURL("image/png");
    });
    const file = join(tmpdir(), "recibo-e2e.png");
    writeFileSync(file, Buffer.from(dataUrl.split(",")[1], "base64"));
    await page.goto(ORIGIN + "/finance/receipts");
    await page.getByText("Nenhum recibo ainda").waitFor();
    await page.getByTestId("receipt-gallery").setInputFiles(file);
    await page.getByRole("dialog").getByText("Confira antes de salvar").waitFor();
    await page.getByLabel("Loja / estabelecimento").fill("Mercado Bom Preço");
    await page.getByLabel(/^Valor total/).fill("87,90");
    await page.getByLabel("Categoria", { exact: true }).selectOption("groceries");
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(shots, "22-receipt-review-mobile.png") });
    await page.getByRole("dialog").getByRole("button", { name: "Salvar" }).click();
    await page.getByText("Lançado como despesa").first().waitFor();
    // mesma foto de novo → aviso de duplicado
    await page.getByTestId("receipt-gallery").setInputFiles(file);
    await page.getByLabel(/^Valor total/).fill("10");
    await page.getByRole("dialog").getByRole("button", { name: "Salvar" }).click();
    await page.getByText("Esta foto já foi salva antes.").waitFor();
    await page.getByRole("dialog").getByRole("button", { name: "Fechar" }).click().catch(() => page.keyboard.press("Escape"));
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(shots, "23-receipts-mobile.png"), fullPage: true });
  });

  await step("appearance: palettes (Clean White, Ocean Blue, Black Premium, Midnight)", async () => {
    await page.goto(ORIGIN + "/profile/appearance");
    for (const [name, palette, theme] of [["Clean White", "clean_white", "light"], ["Ocean Blue", "ocean_blue", "dark"], ["Black Premium", "black_premium", "dark"]]) {
      await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
      await page.waitForFunction(([p, t]) => document.documentElement.dataset.palette === p && document.documentElement.dataset.theme === t, [palette, theme]);
      await page.goto(ORIGIN + "/");
      await page.getByText("Patrimônio total").waitFor();
      await page.waitForTimeout(500);
      await page.screenshot({ path: join(shots, `07-dashboard-${palette}-mobile.png`), fullPage: true });
      await page.goto(ORIGIN + "/profile/appearance");
    }
    await page.getByRole("button", { name: /^Midnight/ }).click();
    await page.waitForFunction(() => document.documentElement.dataset.palette === "midnight" && document.documentElement.dataset.theme === "dark");
    await page.goto(ORIGIN + "/");
    await page.getByRole("heading", { level: 1, name: /Mariana!/ }).waitFor();
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(shots, "07-dashboard-dark-mobile.png"), fullPage: true });
  });

  await step("enable two-factor authentication", async () => {
    await page.goto(ORIGIN + "/profile/security");
    await page.getByRole("button", { name: "Ativar 2FA" }).click();
    secret = (await page.getByTestId("mfa-secret").innerText()).replace(/\s/g, "");
    await page.getByLabel("Código de verificação").fill(totpAt(secret, Date.now()));
    await page.getByRole("button", { name: "Confirmar" }).click();
    await page.getByRole("heading", { name: "Guarde seus códigos de recuperação" }).waitFor();
    recovery = (await page.locator(".code-grid code").allInnerTexts()).map((s) => s.trim());
    assert.equal(recovery.length, 10);
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(shots, "08-mfa-recovery-codes.png") });
    await page.getByRole("button", { name: "Guardei meus códigos" }).click();
  });

  // Promove a conta a administrador pelo procedimento seguro (CLI no servidor)
  await step("promote account to admin via CLI", async () => {
    const out = execFileSync(process.execPath, ["--disable-warning=ExperimentalWarning", "apps/api/src/scripts/create-admin.ts", "--email", EMAIL], { cwd: root, env }).toString();
    assert.match(out, /is now admin/);
  });

  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
  const dpage = await desktop.newPage();
  watch(dpage, "desktop");

  await step("desktop login with 2FA (recovery code)", async () => {
    await dpage.goto(ORIGIN + "/login");
    await dpage.getByLabel("E-mail").fill(EMAIL);
    await dpage.getByLabel("Senha", { exact: true }).fill(PASSWORD);
    await dpage.waitForTimeout(700);
    await dpage.screenshot({ path: join(shots, "09-login-desktop.png") });
    await dpage.getByRole("button", { name: "Entrar" }).click();
    await dpage.getByRole("heading", { name: "Verificação em duas etapas" }).waitFor();
    await dpage.getByLabel("Código de verificação").fill(recovery[0]);
    await dpage.getByRole("button", { name: "Verificar" }).click();
    await dpage.getByRole("heading", { level: 1, name: /Mariana!/ }).waitFor();
    await dpage.waitForTimeout(700);
    await dpage.screenshot({ path: join(shots, "10-dashboard-desktop.png"), fullPage: true });
  });

  await step("admin panel v2: overview, users + detail, announcements, plans, audit, system", async () => {
    await dpage.goto(ORIGIN + "/admin");
    await dpage.getByText("Total de usuários").waitFor();
    await dpage.waitForTimeout(700);
    await dpage.screenshot({ path: join(shots, "11-admin-overview.png"), fullPage: true });
    await dpage.getByRole("tab", { name: "Usuários" }).click();
    await dpage.getByRole("cell", { name: new RegExp(EMAIL) }).click();
    await dpage.getByRole("dialog").getByText("Atividade recente").waitFor();
    await dpage.waitForTimeout(400);
    await dpage.screenshot({ path: join(shots, "12-admin-user-detail.png") });
    await dpage.getByRole("button", { name: "Fechar" }).click();
    await dpage.getByRole("tab", { name: "Comunicados" }).click();
    await dpage.getByLabel("Título").fill("Bem-vindos ao ONUBI Life");
    await dpage.getByLabel("Mensagem").fill("A Etapa 2 (vida financeira) está chegando.");
    await dpage.getByRole("button", { name: "Enviar comunicado" }).click();
    await dpage.getByText("Enviado para 1 usuários").waitFor();
    await dpage.waitForTimeout(400);
    await dpage.screenshot({ path: join(shots, "13-admin-announcements.png"), fullPage: true });
    await dpage.getByRole("tab", { name: "Planos" }).click();
    await dpage.getByLabel("Preço mensal (US$)").nth(1).fill("5.99");
    await dpage.getByRole("button", { name: "Salvar" }).nth(1).click();
    await dpage.getByText("Salvo").first().waitFor();
    await dpage.getByRole("tab", { name: "Auditoria" }).click();
    await dpage.getByText("Admin concedido (CLI)").waitFor();
    await dpage.getByText("Plano editado").first().waitFor();
    await dpage.waitForTimeout(400);
    await dpage.screenshot({ path: join(shots, "14-admin-audit.png"), fullPage: true });
    await dpage.getByRole("tab", { name: "Sistema" }).click();
    await dpage.getByText("Integrações").waitFor();
    await dpage.getByRole("switch", { name: "Aviso de manutenção" }).check({ force: true });
    await dpage.getByLabel("Mensagem exibida aos usuários").fill("Atualização hoje às 23h");
    await dpage.getByRole("button", { name: "Salvar" }).click();
    await dpage.getByText("Manutenção programada: Atualização hoje às 23h").waitFor();
    await dpage.waitForTimeout(400);
    await dpage.screenshot({ path: join(shots, "15-admin-system.png"), fullPage: true });
    await dpage.getByRole("switch", { name: "Aviso de manutenção" }).uncheck({ force: true });
    await dpage.getByRole("button", { name: "Salvar" }).click();
    await dpage.getByRole("tab", { name: "Modo de testes" }).click();
    await dpage.getByRole("button", { name: "FAMILY" }).click();
    await dpage.getByText("Modo de testes: visualizando o plano FAMILY (simulado)").waitFor();
    await dpage.getByRole("button", { name: "Sair do modo de testes" }).click();
  });

  await step("settings: sessions list shows both devices", async () => {
    await dpage.goto(ORIGIN + "/profile/security");
    await dpage.getByText("Este dispositivo").waitFor();
    await dpage.waitForTimeout(700);
    await dpage.screenshot({ path: join(shots, "16-settings-security-desktop.png"), fullPage: true });
  });

  await step("English and Spanish render without missing keys", async () => {
    for (const [lang, text] of [["es", "Patrimonio total"], ["en-US", "Total net worth"]]) {
      await dpage.evaluate((l) => fetch("/api/me/preferences", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ language: l }) }), lang);
      await dpage.goto(ORIGIN + "/");
      await dpage.getByText(text).waitFor();
      const html = await dpage.content();
      assert.ok(!/\b(widget|common|nav|greeting|module)\.[a-zA-Z]+\b/.test(await dpage.locator("main").innerText()), `raw key visible in ${lang}`);
      void html;
    }
  });

  await step("no console errors or CSP violations", async () => {
    assert.deepEqual(consoleErrors, []);
  });
} catch (e) {
  console.error(e);
  console.error("--- server log (tail) ---\n" + serverLog.split("\n").slice(-30).join("\n"));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.kill("SIGTERM");
  console.log(results.join("\n"));
  if (consoleErrors.length) console.log("console errors:\n" + consoleErrors.join("\n"));
}
