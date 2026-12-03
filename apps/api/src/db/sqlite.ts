import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { Db, SqlParam } from "./types.ts";

type Bindable = string | number | null;
const bind = (params: SqlParam[] = []): Bindable[] => params.map((p) => (typeof p === "boolean" ? (p ? 1 : 0) : p));

/**
 * Adaptador SQLite (módulo nativo node:sqlite). Uso: desenvolvimento local e testes automatizados.
 * Como há uma única conexão, transações são serializadas por uma fila para que consultas de outras
 * requisições não "entrem" em uma transação aberta.
 */
export class SqliteDb implements Db {
  readonly dialect = "sqlite" as const;
  private db: DatabaseSync;
  private chain: Promise<unknown> = Promise.resolve();
  private inTx = false;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  }

  private serialize<T>(fn: () => Promise<T> | T): Promise<T> {
    const next = this.chain.then(fn, fn);
    this.chain = next.catch(() => undefined);
    return next;
  }

  private direct(): Db {
    const self = this;
    return {
      dialect: "sqlite",
      all: async <T>(sql: string, params?: SqlParam[]) => self.db.prepare(sql).all(...bind(params)) as T[],
      get: async <T>(sql: string, params?: SqlParam[]) => self.db.prepare(sql).get(...bind(params)) as T | undefined,
      run: async (sql: string, params?: SqlParam[]) => ({ changes: Number(self.db.prepare(sql).run(...bind(params)).changes) }),
      exec: async (sql: string) => self.db.exec(sql),
      transaction: <T>(fn: (tx: Db) => Promise<T>) => fn(this.direct()), // transações aninhadas reutilizam a externa
      close: async () => undefined,
    };
  }

  all<T>(sql: string, params?: SqlParam[]): Promise<T[]> {
    return this.serialize(() => this.direct().all<T>(sql, params));
  }
  get<T>(sql: string, params?: SqlParam[]): Promise<T | undefined> {
    return this.serialize(() => this.direct().get<T>(sql, params));
  }
  run(sql: string, params?: SqlParam[]): Promise<{ changes: number }> {
    return this.serialize(() => this.direct().run(sql, params));
  }
  exec(sql: string): Promise<void> {
    return this.serialize(() => this.direct().exec(sql));
  }
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
    if (this.inTx) throw new Error("Nested transaction on the root handle; use the tx object");
    return this.serialize(async () => {
      this.inTx = true;
      this.db.exec("BEGIN IMMEDIATE");
      try {
        const result = await fn(this.direct());
        this.db.exec("COMMIT");
        return result;
      } catch (err) {
        this.db.exec("ROLLBACK");
        throw err;
      } finally {
        this.inTx = false;
      }
    });
  }
  async close(): Promise<void> {
    await this.chain;
    this.db.close();
  }
}
