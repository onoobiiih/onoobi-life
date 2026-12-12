import { createHmac } from "node:crypto";
import type { Db } from "../db/types.ts";
import { HttpError } from "../http/core.ts";

/**
 * Importação única dos dados vindos do PostgreSQL (Render) para o banco do Cloudflare.
 * Só funciona com o segredo IMPORT_TOKEN definido e enquanto o banco não tiver nenhum usuário
 * além dos já importados nesta mesma migração; tabela e colunas são conferidas contra o esquema real.
 */
export async function importBatch(db: Db, body: unknown): Promise<{ table: string; inserted: number }> {
  const b = body as { table?: unknown; rows?: unknown; first?: unknown };
  if (!b || typeof b.table !== "string" || !Array.isArray(b.rows) || b.rows.length > 1000) throw new HttpError(400, "VALIDATION");
  const table = b.table;
  if (!/^[a-z_]+$/.test(table)) throw new HttpError(400, "VALIDATION");
  const cols = await db.all<{ name: string; type: string }>(`SELECT name, type FROM pragma_table_info('${table}')`);
  if (!cols.length || table === "schema_migrations") throw new HttpError(400, "VALIDATION", "Unknown table");
  if (b.first === true) {
    const users = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM users");
    if (Number(users?.n ?? 0) > 0) throw new HttpError(409, "NOT_EMPTY", "Destination already has users; import refused");
  }
  const types = new Map(cols.map((c) => [c.name, c.type.toUpperCase()]));
  let inserted = 0;
  await db.transaction(async (tx) => {
    for (const row of b.rows as Record<string, unknown>[]) {
      const keys = Object.keys(row).filter((k) => types.has(k));
      const values = keys.map((k) => {
        const v = row[k];
        if (v === null || v === undefined) return null;
        if (/INT/.test(types.get(k)!) && typeof v === "string" && /^-?\d+$/.test(v)) return Number(v);
        return v as string | number;
      });
      await tx.run(`INSERT OR REPLACE INTO ${table} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`, values);
      inserted++;
    }
  });
  return { table, inserted };
}

/**
 * Token da importação derivado da chave do app: quem tem APP_ENCRYPTION_KEY (o Worker e a publicação no GitHub)
 * calcula o mesmo valor, sem precisar de mais um segredo. Só vale com IMPORT_ENABLED = "1".
 */
export function importToken(appEncryptionKeyB64: string): string {
  return createHmac("sha256", Buffer.from(appEncryptionKeyB64, "base64")).update("onubi-life-import-v1").digest("hex");
}
