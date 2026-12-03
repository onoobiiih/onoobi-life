export type SqlParam = string | number | boolean | null;

/**
 * Interface mínima de acesso a dados, implementada para SQLite (dev/testes) e PostgreSQL (produção).
 * As consultas usam "?" como marcador; o adaptador PostgreSQL converte para $1, $2...
 * Regras de portabilidade: datas são gravadas como ISO-8601 (UTC), booleanos como boolean,
 * JSON como texto serializado; funções SQL específicas de um banco não são usadas nas consultas.
 */
export interface Db {
  readonly dialect: "sqlite" | "postgres";
  all<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  get<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T | undefined>;
  run(sql: string, params?: SqlParam[]): Promise<{ changes: number }>;
  exec(sql: string): Promise<void>;
  /** Executa fn em uma transação; desfaz tudo se fn lançar erro. */
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export function parseJson<T>(v: unknown, fallback: T): T {
  if (v === null || v === undefined) return fallback;
  if (typeof v === "string") {
    try {
      return JSON.parse(v) as T;
    } catch {
      return fallback;
    }
  }
  return v as T;
}

export function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === "1" || v === "t";
}

export function toIso(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  return String(v);
}
