/**
 * Promove uma conta EXISTENTE a administrador — procedimento seguro para criar o primeiro admin.
 *
 * 1. Crie a conta normalmente pela interface (a senha nunca passa pela linha de comando).
 * 2. No servidor, com acesso ao banco:  npm run admin:create -- --email voce@empresa.com
 * 3. Entre no app e ative o 2FA: o painel /admin só abre com 2FA ativo e verificado na sessão.
 *
 * Não existem credenciais padrão no código.
 */
import { parseArgs } from "node:util";
import { loadConfig } from "../config.ts";
import { openDb, migrate } from "../db/index.ts";
import { audit } from "../lib/audit.ts";
import { normalizeEmail } from "@onoobi/shared";

const { values } = parseArgs({ options: { email: { type: "string" }, revoke: { type: "boolean", default: false } } });
if (!values.email) {
  console.error("Usage: npm run admin:create -- --email user@example.com [--revoke]");
  process.exit(1);
}
const config = loadConfig();
const db = await openDb(config.databaseUrl);
await migrate(db);
const email = normalizeEmail(values.email);
const user = await db.get<{ id: string; role: string; status: string }>("SELECT id, role, status FROM users WHERE email = ?", [email]);
if (!user) {
  console.error(`No account found for ${email}. Create it through the app first.`);
  process.exit(2);
}
if (user.status !== "active") {
  console.error(`Account ${email} is ${user.status}; reactivate it first.`);
  process.exit(3);
}
const role = values.revoke ? "user" : "admin";
await db.run("UPDATE users SET role = ?, updated_at = ? WHERE id = ?", [role, new Date().toISOString(), user.id]);
// Sessões existentes são encerradas para que a nova função passe a valer com um login novo.
await db.run("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", [new Date().toISOString(), user.id]);
await audit(db, { actorUserId: null, actorRole: "cli", action: values.revoke ? "admin.role_revoked_cli" : "admin.role_granted_cli", targetType: "user", targetId: user.id });
console.log(`${email} is now ${role}. Sign in again${role === "admin" ? " and enable 2FA to access /admin" : ""}.`);
await db.close();
