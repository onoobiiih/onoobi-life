import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "./types.ts";
import { SqliteDb } from "./sqlite.ts";
import { PostgresDb } from "./postgres.ts";
import { applyMigrations } from "./migrate.ts";
import type { Migration } from "./migrate.ts";

export type { Db } from "./types.ts";

export async function openDb(url: string): Promise<Db> {
  if (url.startsWith("sqlite:")) return new SqliteDb(url.slice("sqlite:".length) || ":memory:");
  if (url.startsWith("postgres://") || url.startsWith("postgresql://")) return PostgresDb.connect(url);
  throw new Error("Unsupported DATABASE_URL (use sqlite:... or postgres://...)");
}

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "migrations");

/** Lê as migrations do dialeto a partir do disco (Node). */
export function loadMigrations(dialect: "sqlite" | "postgres"): Migration[] {
  const dir = join(MIGRATIONS_DIR, dialect);
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((name) => ({ name, sql: readFileSync(join(dir, name), "utf8") }));
}

/** Aplica, em ordem, as migrations ainda não executadas (Node). */
export async function migrate(db: Db, log: (m: string) => void = () => {}): Promise<string[]> {
  return applyMigrations(db, loadMigrations(db.dialect), log);
}
