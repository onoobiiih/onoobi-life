// Embute as migrations SQLite em um módulo TypeScript para o Cloudflare Workers (que não tem sistema de arquivos).
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const api = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(api, "migrations", "sqlite");
const list = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().map((name) => ({ name, sql: readFileSync(join(dir, name), "utf8") }));
mkdirSync(join(api, "src", "generated"), { recursive: true });
writeFileSync(
  join(api, "src", "generated", "migrations.ts"),
  `// Gerado por apps/api/scripts/gen-migrations.mjs — não edite.\nimport type { Migration } from "../db/migrate.ts";\nexport const MIGRATIONS: Migration[] = ${JSON.stringify(list, null, 2)};\n`,
);
console.log(`[gen-migrations] ${list.length} migrations embedded`);
