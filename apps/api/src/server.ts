import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { loadConfig } from "./config.ts";
import { openDb } from "./db/index.ts";
import { createApp } from "./app.ts";
import { audit } from "./lib/audit.ts";

const here = dirname(fileURLToPath(import.meta.url));
const defaultDist = join(here, "..", "..", "web", "dist");

const config = loadConfig(process.env, {});
if (!config.webDistDir && existsSync(defaultDist)) config.webDistDir = defaultDist;

const db = await openDb(config.databaseUrl);
const app = await createApp({ config, db });

/**
 * Bootstrap do primeiro administrador sem acesso a terminal (ex.: plano gratuito do Render):
 * defina ADMIN_BOOTSTRAP_EMAIL com o e-mail de uma conta JÁ CRIADA pela interface.
 * Só tem efeito enquanto não existir nenhum administrador; a ação é auditada.
 * Depois de usar, remova a variável.
 */
const bootstrapEmail = process.env.ADMIN_BOOTSTRAP_EMAIL?.trim().toLowerCase();
if (bootstrapEmail) {
  const admins = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'");
  if (Number(admins?.n ?? 0) === 0) {
    const u = await db.get<{ id: string; status: string }>("SELECT id, status FROM users WHERE email = ?", [bootstrapEmail]);
    if (u && u.status === "active") {
      const now = new Date().toISOString();
      await db.run("UPDATE users SET role = 'admin', updated_at = ? WHERE id = ?", [now, u.id]);
      await db.run("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", [now, u.id]);
      await audit(db, { actorUserId: null, actorRole: "bootstrap", action: "admin.role_granted_bootstrap", targetType: "user", targetId: u.id });
      console.log("[onoobi-life] first administrator granted via ADMIN_BOOTSTRAP_EMAIL — remove this variable now.");
    } else {
      console.warn("[onoobi-life] ADMIN_BOOTSTRAP_EMAIL: no active account with that email yet.");
    }
  } else {
    console.log("[onoobi-life] ADMIN_BOOTSTRAP_EMAIL ignored: an administrator already exists. Remove the variable.");
  }
}

app.server.listen(config.port, () => {
  console.log(`[onoobi-life] ${config.env} — listening on ${config.appOrigin} (port ${config.port}, db: ${db.dialect})`);
  if (!config.webDistDir) console.log("[onoobi-life] web build not found — run `npm run build` to serve the app UI.");
});

async function shutdown(signal: string) {
  console.log(`[onoobi-life] ${signal} received, shutting down…`);
  app.server.close();
  await db.close();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
