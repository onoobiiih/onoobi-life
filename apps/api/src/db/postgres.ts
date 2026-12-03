import type { Db, SqlParam } from "./types.ts";

/**
 * Adaptador PostgreSQL (produção). Requer o pacote "pg" (dependência opcional do @onoobi/api).
 * Converte marcadores "?" em "$n" e normaliza Date -> ISO e BIGINT (contagens) -> number.
 */

interface PgQueryable {
  query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
}
interface PgClient extends PgQueryable {
  release(): void;
}
interface PgPool extends PgQueryable {
  connect(): Promise<PgClient>;
  end(): Promise<void>;
}

export function toPgPlaceholders(sql: string): string {
  let i = 0;
  let out = "";
  let inString = false;
  for (const ch of sql) {
    if (ch === "'") inString = !inString;
    if (ch === "?" && !inString) {
      i += 1;
      out += `$${i}`;
    } else out += ch;
  }
  return out;
}

function normalizeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v instanceof Date) out[k] = v.toISOString();
    else if (typeof v === "bigint") out[k] = Number(v);
    else out[k] = v;
  }
  return out;
}

function wrap(q: PgQueryable, root: PostgresDb | null): Db {
  const db: Db = {
    dialect: "postgres",
    async all<T>(sql: string, params: SqlParam[] = []) {
      const r = await q.query(toPgPlaceholders(sql), params);
      return r.rows.map(normalizeRow) as T[];
    },
    async get<T>(sql: string, params: SqlParam[] = []) {
      const rows = await db.all<T>(sql, params);
      return rows[0];
    },
    async run(sql: string, params: SqlParam[] = []) {
      const r = await q.query(toPgPlaceholders(sql), params);
      return { changes: r.rowCount ?? 0 };
    },
    async exec(sql: string) {
      await q.query(sql);
    },
    transaction<T>(fn: (tx: Db) => Promise<T>) {
      return root ? root.transaction(fn) : fn(db);
    },
    async close() {},
  };
  return db;
}

export class PostgresDb implements Db {
  readonly dialect = "postgres" as const;
  private pool: PgPool;
  private root: Db;

  private constructor(pool: PgPool) {
    this.pool = pool;
    this.root = wrap(pool, this);
  }

  static async connect(url: string): Promise<PostgresDb> {
    let pg: { default?: { Pool: new (o: object) => PgPool; types: { setTypeParser(oid: number, fn: (v: string) => unknown): void } } };
    try {
      pg = (await import("pg" as string)) as typeof pg;
    } catch {
      throw new Error('PostgreSQL selected but the "pg" package is not installed. Run: npm install pg -w @onoobi/api');
    }
    const mod = pg.default!;
    mod.types.setTypeParser(20, (v: string) => Number(v)); // int8 (COUNT, BIGINT) -> number
    mod.types.setTypeParser(1700, (v: string) => Number(v)); // numeric (SUM de BIGINT) -> number; valores limitados a 1e14
    const sslRequired = /sslmode=require/.test(url);
    const pool = new mod.Pool({ connectionString: url, max: 10, ssl: sslRequired ? { rejectUnauthorized: true } : undefined });
    return new PostgresDb(pool);
  }

  all<T>(sql: string, params?: SqlParam[]) {
    return this.root.all<T>(sql, params);
  }
  get<T>(sql: string, params?: SqlParam[]) {
    return this.root.get<T>(sql, params);
  }
  run(sql: string, params?: SqlParam[]) {
    return this.root.run(sql, params);
  }
  exec(sql: string) {
    return this.root.exec(sql);
  }
  async transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(wrap(client, null));
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }
  close() {
    return this.pool.end();
  }
}
