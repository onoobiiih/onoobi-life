// Envia o arquivo gerado por export-for-cloudflare.ts para o ONUBI Life no Cloudflare (rota /api/_import).
// Uso: IMPORT_TOKEN=... node apps/api/scripts/import-to-cloudflare.mjs onubi-life-export.json https://onubi-life.onoobiiih.workers.dev
// A importação é recusada se o destino já tiver usuários. Depois de importar, remova o segredo IMPORT_TOKEN.
import { readFileSync } from "node:fs";

const [file, base] = process.argv.slice(2);
const token = process.env.IMPORT_TOKEN;
if (!file || !base || !token) {
  console.error("Uso: IMPORT_TOKEN=... node import-to-cloudflare.mjs <arquivo.json> <url>");
  process.exit(1);
}
const dump = JSON.parse(readFileSync(file, "utf8"));
if (dump.format !== "onubi-life-export/1") throw new Error("Formato de arquivo desconhecido");
let first = true;
for (const { table, rows } of dump.tables) {
  for (let i = 0; i === 0 || i < rows.length; i += 200) {
    const batch = rows.slice(i, i + 200);
    const res = await fetch(base.replace(/\/$/, "") + "/api/_import", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ table, rows: batch, first }),
    });
    const body = await res.json();
    if (first && res.status === 409 && body?.error?.code === "NOT_EMPTY") {
      console.log("Destino já tem usuários: dados já importados antes. Nada a fazer.");
      process.exit(0);
    }
    if (!res.ok) throw new Error(`${table}: ${res.status} ${JSON.stringify(body)}`);
    first = false;
    if (batch.length) console.log(`${table}: +${body.inserted}`);
  }
}
console.log("Importação concluída.");
