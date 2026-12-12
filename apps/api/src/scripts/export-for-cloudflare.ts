/**
 * Exporta todos os dados do PostgreSQL (Render) para um arquivo JSON importável no ONUBI Life do Cloudflare.
 * Converte tipos do Postgres para o formato SQLite usado pelo app: datas → ISO-8601 (UTC),
 * booleanos → 1/0, JSONB → texto JSON, BIGINT → número inteiro.
 *
 * Uso (com acesso ao banco, ex.: restauração local do backup do Render):
 *   DATABASE_URL=postgres://... node apps/api/src/scripts/export-for-cloudflare.ts saida.json
 * O arquivo contém dados pessoais e segredos cifrados: guarde-o com cuidado e apague-o depois da importação.
 */
import { writeFileSync } from "node:fs";
import pg from "pg";

// Ordem de criação (respeita as chaves estrangeiras).
export const TABLES = [
  "announcements", "app_settings", "users", "user_profiles", "user_preferences", "sessions", "auth_tokens",
  "mfa_recovery_codes", "consents", "notifications", "plans", "user_plans", "audit_logs", "email_outbox",
  "financial_accounts", "custom_categories", "transactions", "budgets", "bills", "goals", "goal_contributions",
  "debts", "debt_payments", "credit_scores", "receipts",
];

function convert(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "bigint") return Number(v);
  if (Buffer.isBuffer(v)) return v.toString("base64");
  if (typeof v === "object") return JSON.stringify(v);
  if (typeof v === "string" && /^-?\d{1,15}$/.test(v)) return v; // BIGINT chega como texto; o importador converte pelo tipo da coluna
  return v;
}

const out = process.argv[2] ?? "onubi-life-export.json";
const url = process.env.DATABASE_URL ?? "";
const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
// O endereço externo do Render exige TLS. A conexão é cifrada; o certificado não é conferido (migração única).
const client = new pg.Client({ connectionString: url, ssl: local ? undefined : { rejectUnauthorized: false } });
await client.connect();
const dump: { table: string; rows: Record<string, unknown>[] }[] = [];
for (const table of TABLES) {
  const { rows } = await client.query(`SELECT * FROM ${table}`);
  dump.push({ table, rows: rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, convert(v)]))) });
  console.log(`${table}: ${rows.length}`);
}
await client.end();
writeFileSync(out, JSON.stringify({ format: "onubi-life-export/1", exportedAt: new Date().toISOString(), tables: dump }));
console.log(`→ ${out}`);
