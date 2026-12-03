import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "./types.ts";
import { SqliteDb } from "./sqlite.ts";
import { PostgresDb } from "./postgres.ts";

export type { Db } from "./types.ts";

export async function openDb(url: string): Promise<Db> {
  if (url.startsWith("sqlite:")) return new SqliteDb(url.slice("sqlite:".length) || ":memory:");
  if (url.startsWith("postgres://") || url.startsWith("postgresql://")) return PostgresDb.connect(url);
  throw new Error("Unsupported DATABASE_URL (use sqlite:... or postgres://...)");
}

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "migrations");

/** Aplica, em ordem, as migrations ainda não executadas. Cada migration roda em sua própria transação. */
export async function migrate(db: Db, log: (m: string) => void = () => {}): Promise<string[]> {
  await db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
  const dir = join(MIGRATIONS_DIR, db.dialect);
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const done = new Set((await db.all<{ name: string }>("SELECT name FROM schema_migrations")).map((r) => r.name));
  const applied: string[] = [];
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = readFileSync(join(dir, file), "utf8");
    await db.transaction(async (tx) => {
      await tx.exec(sql);
      await tx.run("INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)", [file, new Date().toISOString()]);
    });
    log(`[migrate] applied ${file}`);
    applied.push(file);
  }
  return applied;
}
