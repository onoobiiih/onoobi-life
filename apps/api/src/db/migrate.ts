import type { Db } from "./types.ts";

export interface Migration {
  name: string;
  sql: string;
}

/**
 * Aplica, em ordem, as migrations ainda não executadas. Cada migration roda em sua própria transação.
 * Independente do ambiente: no Node as migrations vêm do disco; no Cloudflare vêm embutidas no pacote.
 */
export async function applyMigrations(db: Db, migrations: Migration[], log: (m: string) => void = () => {}): Promise<string[]> {
  await db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
  const done = new Set((await db.all<{ name: string }>("SELECT name FROM schema_migrations")).map((r) => r.name));
  const applied: string[] = [];
  for (const m of [...migrations].sort((a, b) => a.name.localeCompare(b.name))) {
    if (done.has(m.name)) continue;
    await db.transaction(async (tx) => {
      await tx.exec(m.sql);
      await tx.run("INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)", [m.name, new Date().toISOString()]);
    });
    log(`[migrate] applied ${m.name}`);
    applied.push(m.name);
  }
  return applied;
}
