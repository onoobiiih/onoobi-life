import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { loadConfig } from "./config.ts";
import { openDb } from "./db/index.ts";
import { createApp } from "./app.ts";
import { bootstrapAdmin } from "./lib/bootstrap.ts";

const here = dirname(fileURLToPath(import.meta.url));
const defaultDist = join(here, "..", "..", "web", "dist");

const config = loadConfig(process.env, {});
if (!config.webDistDir && existsSync(defaultDist)) config.webDistDir = defaultDist;

const db = await openDb(config.databaseUrl);
const app = await createApp({ config, db });

await bootstrapAdmin(db, process.env.ADMIN_BOOTSTRAP_EMAIL);

app.server.listen(config.port, () => {
  console.log(`[onubi-life] ${config.env} — listening on ${config.appOrigin} (port ${config.port}, db: ${db.dialect})`);
  if (!config.webDistDir) console.log("[onubi-life] web build not found — run `npm run build` to serve the app UI.");
});

async function shutdown(signal: string) {
  console.log(`[onubi-life] ${signal} received, shutting down…`);
  app.server.close();
  await db.close();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
