import { loadConfig } from "../config.ts";
import { openDb, migrate } from "../db/index.ts";
import { ensurePlans } from "../modules/accounts.ts";

const config = loadConfig();
const db = await openDb(config.databaseUrl);
const applied = await migrate(db, console.log);
await ensurePlans(db, new Date());
console.log(applied.length ? `[migrate] ${applied.length} migration(s) applied` : "[migrate] database is up to date");
await db.close();
