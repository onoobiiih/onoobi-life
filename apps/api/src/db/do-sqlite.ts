import type { Db, SqlParam } from "./types.ts";

/** Subconjunto do armazenamento SQLite de um Durable Object usado aqui (tipos mínimos, sem depender do runtime). */
export interface SqlCursor {
  toArray(): Record<string, unknown>[];
}
export interface DoStorage {
  sql: { exec(query: string, ...bindings: unknown[]): SqlCursor };
  transaction<T>(closure: () => Promise<T>): Promise<T>;
}

type Bindable = string | number | null;
const bind = (params: SqlParam[] = []): Bindable[] => params.map((p) => (typeof p === "boolean" ? (p ? 1 : 0) : p));

/**
 * Adaptador do banco SQLite embutido em um Durable Object do Cloudflare (plano gratuito).
 * O SQL é o mesmo dialeto "sqlite" usado nos testes, então as mesmas migrations e consultas valem.
 * As transações usam storage.transaction(): se a função lançar erro, tudo é desfeito.
 */
export class DoSqliteDb implements Db {
  readonly dialect = "sqlite" as const;
  private storage: DoStorage;
  private inTx = false;

  constructor(storage: DoStorage) {
    this.storage = storage;
  }

  private q(sql: string, params?: SqlParam[]): Record<string, unknown>[] {
    return this.storage.sql.exec(sql, ...bind(params)).toArray();
  }

  private handle(): Db {
    return {
      dialect: "sqlite",
      all: async <T>(sql: string, params?: SqlParam[]) => this.q(sql, params) as T[],
      get: async <T>(sql: string, params?: SqlParam[]) => this.q(sql, params)[0] as T | undefined,
      run: async (sql: string, params?: SqlParam[]) => {
        this.q(sql, params);
        const row = this.q("SELECT changes() AS c")[0];
        return { changes: Number(row?.c ?? 0) };
      },
      exec: async (sql: string) => {
        this.storage.sql.exec(sql);
      },
      transaction: <T>(fn: (tx: Db) => Promise<T>) => fn(this.handle()), // transação aninhada reutiliza a externa
      close: async () => undefined,
    };
  }

  all<T>(sql: string, params?: SqlParam[]): Promise<T[]> {
    return this.handle().all<T>(sql, params);
  }
  get<T>(sql: string, params?: SqlParam[]): Promise<T | undefined> {
    return this.handle().get<T>(sql, params);
  }
  run(sql: string, params?: SqlParam[]): Promise<{ changes: number }> {
    return this.handle().run(sql, params);
  }
  exec(sql: string): Promise<void> {
    return this.handle().exec(sql);
  }
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
    if (this.inTx) return fn(this.handle());
    this.inTx = true;
    return this.storage.transaction(() => fn(this.handle())).finally(() => {
      this.inTx = false;
    });
  }
  async close(): Promise<void> {}
}
