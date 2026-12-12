/**
 * ONUBI Life no Cloudflare Workers (plano gratuito).
 *
 * - Arquivos do app web: servidos pelos Static Assets do Cloudflare (sem custo, sem "adormecer").
 * - /api/*: encaminhado a um único Durable Object (LifeApi) com banco SQLite embutido.
 *   Um Durable Object processa as requisições em sequência, o que mantém os saldos consistentes,
 *   e no plano gratuito tem até 30 s de CPU por requisição (o hash de senha cabe com folga).
 */
import { DurableObject } from "cloudflare:workers";
import { loadConfig } from "./config.ts";
import { createCore } from "./core-app.ts";
import type { Core } from "./core-app.ts";
import { DoSqliteDb } from "./db/do-sqlite.ts";
import type { DoStorage } from "./db/do-sqlite.ts";
import { bootstrapAdmin } from "./lib/bootstrap.ts";
import { MIGRATIONS } from "./generated/migrations.ts";
import { importBatch } from "./lib/importer.ts";
import { HttpError } from "./http/core.ts";
import { safeEqual } from "./lib/crypto.ts";

export interface Env {
  LIFE: DurableObjectNamespace<LifeApi>;
  ASSETS: Fetcher;
  NODE_ENV?: string;
  APP_ORIGIN?: string;
  APP_ENCRYPTION_KEY?: string;
  ADMIN_BOOTSTRAP_EMAIL?: string;
  /** Segredo temporário para a importação única do Render; remova depois de importar. */
  IMPORT_TOKEN?: string;
  [key: string]: unknown;
}

/** Cabeçalho interno com o IP do visitante; qualquer valor enviado pelo cliente é descartado. */
const IP_HEADER = "x-onubi-client-ip";

export class LifeApi extends DurableObject<Env> {
  private core: Promise<Core> | null = null;
  private db: DoSqliteDb | null = null;

  private getCore(): Promise<Core> {
    this.core ??= (async () => {
      const vars: Record<string, string | undefined> = {};
      for (const [k, v] of Object.entries(this.env)) if (typeof v === "string") vars[k] = v;
      const config = loadConfig(vars, {});
      const db = new DoSqliteDb(this.ctx.storage as unknown as DoStorage);
      this.db = db;
      const core = await createCore({ config, db, migrations: MIGRATIONS });
      await bootstrapAdmin(db, vars.ADMIN_BOOTSTRAP_EMAIL);
      return core;
    })().catch((err) => {
      this.core = null; // tenta de novo na próxima requisição
      throw err;
    });
    return this.core;
  }

  private async importRoute(request: Request): Promise<Response> {
    const token = this.env.IMPORT_TOKEN;
    const given = (request.headers.get("authorization") ?? "").replace(/^Bearer /, "");
    // Sem o segredo configurado, a rota simplesmente não existe.
    if (!token || token.length < 32) return Response.json({ error: { code: "NOT_FOUND" } }, { status: 404 });
    if (request.method !== "POST" || !safeEqual(given, token)) return Response.json({ error: { code: "FORBIDDEN" } }, { status: 403 });
    try {
      const result = await importBatch(this.db!, await request.json());
      return Response.json(result);
    } catch (err) {
      if (err instanceof HttpError) return Response.json({ error: { code: err.code, message: err.message } }, { status: err.status });
      console.error("[import]", (err as Error).message);
      return Response.json({ error: { code: "IMPORT_FAILED", message: (err as Error).message } }, { status: 500 });
    }
  }

  async fetch(request: Request): Promise<Response> {
    const core = await this.getCore();
    if (new URL(request.url).pathname === "/api/_import") return this.importRoute(request);
    const ip = request.headers.get(IP_HEADER) ?? "unknown";
    return core.fetch(request, { ip });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      const headers = new Headers(request.headers);
      headers.delete(IP_HEADER);
      headers.set(IP_HEADER, request.headers.get("cf-connecting-ip") ?? "unknown");
      const stub = env.LIFE.get(env.LIFE.idFromName("main"));
      return stub.fetch(new Request(request, { headers }));
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
