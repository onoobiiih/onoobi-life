/**
 * Núcleo da API, independente do ambiente de execução.
 * Recebe um Request (API Web padrão) e devolve um Response, de modo que o mesmo código roda:
 *   - no Node.js (src/app.ts converte http.IncomingMessage ↔ Request/Response; usado em testes e desenvolvimento);
 *   - no Cloudflare Workers, dentro de um Durable Object com SQLite (src/worker.ts).
 */
import type { Config } from "./config.ts";
import type { Db } from "./db/types.ts";
import { applyMigrations } from "./db/migrate.ts";
import type { Migration } from "./db/migrate.ts";
import type { Ctx, CompiledRoute, Services, Route } from "./http/core.ts";
import { compile, HttpError, FileResponse, unauthorized, forbidden } from "./http/core.ts";
import { MemoryRateLimiter } from "./http/rate-limit.ts";
import { ConsoleMailer } from "./lib/mailer.ts";
import type { Mailer } from "./lib/mailer.ts";
import { parseCookies, resolveSession } from "./modules/sessions.ts";
import { ensurePlans } from "./modules/accounts.ts";
import { authRoutes } from "./modules/auth.ts";
import { meRoutes } from "./modules/me.ts";
import { notificationRoutes } from "./modules/notifications.ts";
import { adminRoutes, planRoutes } from "./modules/admin.ts";
import { systemRoutes } from "./modules/system.ts";
import { financeRoutes } from "./modules/finance.ts";
import { debtRoutes } from "./modules/debts.ts";
import { reportRoutes } from "./modules/reports.ts";
import { receiptRoutes } from "./modules/receipts.ts";

export const APP_VERSION = "0.4.0";
const MAX_BODY_BYTES = 512 * 1024;

const healthRoute: Route = {
  method: "GET",
  path: "/api/health",
  access: "public",
  async handler(ctx) {
    await ctx.services.db.get("SELECT 1 AS ok");
    return { ok: true, app: "ONUBI Life", version: APP_VERSION, stage: 2, db: ctx.services.db.dialect };
  },
};

const ROUTES: CompiledRoute[] = [healthRoute, ...authRoutes, ...meRoutes, ...notificationRoutes, ...planRoutes, ...systemRoutes, ...adminRoutes, ...financeRoutes, ...debtRoutes, ...reportRoutes, ...receiptRoutes].map(compile);

export const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; " +
  "manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";

export function securityHeaders(h: Headers, config: Config) {
  h.set("X-Content-Type-Options", "nosniff");
  h.set("X-Frame-Options", "DENY");
  h.set("Referrer-Policy", "strict-origin-when-cross-origin");
  h.set("Cross-Origin-Opener-Policy", "same-origin");
  h.set("Cross-Origin-Resource-Policy", "same-origin");
  h.set("Permissions-Policy", "camera=(self), geolocation=(), microphone=(), payment=()");
  h.set("Content-Security-Policy", CSP);
  if (config.appOrigin.startsWith("https://")) h.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
}

async function readBody(request: Request, limit = MAX_BODY_BYTES): Promise<unknown> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > limit) throw new HttpError(413, "PAYLOAD_TOO_LARGE");
  if (!request.body) return undefined;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      throw new HttpError(413, "PAYLOAD_TOO_LARGE");
    }
    chunks.push(value);
  }
  if (!size) return undefined;
  const all = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    all.set(c, off);
    off += c.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(all));
  } catch {
    throw new HttpError(400, "VALIDATION", "Malformed JSON");
  }
}

/** Proteção CSRF: mutações exigem JSON e origem igual à da aplicação. */
function checkMutationOrigin(request: Request, config: Config) {
  const origin = request.headers.get("origin");
  if (request.headers.get("sec-fetch-site") === "cross-site") throw new HttpError(403, "BAD_ORIGIN");
  if (origin && origin !== config.appOrigin) throw new HttpError(403, "BAD_ORIGIN");
  const len = Number(request.headers.get("content-length") ?? 0);
  const hasBody = len > 0 || request.headers.has("transfer-encoding");
  if (hasBody && !(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "VALIDATION", "Content-Type must be application/json");
  }
}

function json(status: number, payload: unknown, setCookies: string[], config: Config): Response {
  const h = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  securityHeaders(h, config);
  for (const c of setCookies) h.append("Set-Cookie", c);
  return new Response(JSON.stringify(payload), { status, headers: h });
}

export interface CoreOptions {
  config: Config;
  db: Db;
  migrations: Migration[];
  mailer?: Mailer;
  now?: () => Date;
  quiet?: boolean;
}

export interface RequestInfo {
  /** IP do cliente, já resolvido pelo ambiente (socket/X-Forwarded-For no Node, CF-Connecting-IP no Cloudflare). */
  ip: string;
}

export interface Core {
  services: Services;
  fetch(request: Request, info: RequestInfo): Promise<Response>;
}

export async function createCore(opts: CoreOptions): Promise<Core> {
  const { config, db } = opts;
  const now = opts.now ?? (() => new Date());
  await applyMigrations(db, opts.migrations, opts.quiet ? () => {} : console.log);
  await ensurePlans(db, now());
  const services: Services = {
    config,
    db,
    mailer: opts.mailer ?? new ConsoleMailer(db, opts.quiet),
    limiter: new MemoryRateLimiter(config.rateLimitEnabled, () => now().getTime()),
    now,
  };

  async function fetch(request: Request, info: RequestInfo): Promise<Response> {
    const started = Date.now();
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    const ctx: Ctx = {
      headers: request.headers,
      status: 200,
      method,
      path: url.pathname,
      query: url.searchParams,
      params: {},
      ip: info.ip.slice(0, 64),
      userAgent: (request.headers.get("user-agent") ?? "").slice(0, 400),
      cookies: parseCookies(request.headers.get("cookie") ?? undefined),
      body: undefined,
      auth: null,
      services,
      setCookies: [],
    };
    let response: Response;
    try {
      let matched: CompiledRoute | undefined;
      let pathMatched = false;
      for (const r of ROUTES) {
        const m = r.regex.exec(url.pathname);
        if (!m) continue;
        pathMatched = true;
        if (r.method !== method) continue;
        matched = r;
        try {
          r.keys.forEach((k, i) => (ctx.params[k] = decodeURIComponent(m[i + 1])));
        } catch {
          throw new HttpError(400, "VALIDATION", "Malformed path");
        }
        break;
      }
      if (!matched) throw pathMatched ? new HttpError(405, "VALIDATION", "Method not allowed") : new HttpError(404, "NOT_FOUND");
      if (method !== "GET") {
        checkMutationOrigin(request, config);
        ctx.body = await readBody(request, matched.maxBody);
      }
      ctx.auth = await resolveSession(ctx);
      if (matched.access !== "public" && !ctx.auth) throw unauthorized();
      if (matched.access === "admin") {
        // Permissão verificada no servidor; esconder botões no frontend nunca é suficiente.
        if (ctx.auth!.role !== "admin") throw forbidden();
        if (config.adminRequireMfa && !(ctx.auth!.mfaEnabled && ctx.auth!.mfaVerified)) throw forbidden("ADMIN_MFA_REQUIRED");
      }
      const result = await matched.handler(ctx);
      if (result instanceof FileResponse) {
        const h = new Headers({
          "Content-Type": result.contentType,
          "Content-Disposition": `attachment; filename="${result.filename}"`,
          "Cache-Control": "no-store",
        });
        securityHeaders(h, config);
        for (const c of ctx.setCookies) h.append("Set-Cookie", c);
        response = new Response(result.body, { status: 200, headers: h });
      } else {
        response = json(ctx.status, result ?? { ok: true }, ctx.setCookies, config);
      }
    } catch (err) {
      if (err instanceof HttpError) {
        response = json(err.status, { error: { code: err.code, message: err.message, fields: err.fields } }, ctx.setCookies, config);
        if (err.status === 413) response.headers.set("Connection", "close");
      } else {
        // Nunca expor detalhes internos; o log não inclui corpo da requisição.
        console.error(`[error] ${method} ${url.pathname}:`, (err as Error).stack ?? err);
        response = json(500, { error: { code: "INTERNAL", message: "Internal error" } }, [], config);
      }
    }
    if (!opts.quiet) {
      // Log sem query string (pode conter tokens) e sem corpo.
      console.log(JSON.stringify({ t: new Date().toISOString(), m: method, p: url.pathname, s: response.status, ms: Date.now() - started }));
    }
    return response;
  }

  return { services, fetch };
}
