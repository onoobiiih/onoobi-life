import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse, Server } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { join, normalize, extname, resolve, sep } from "node:path";
import type { Config } from "./config.ts";
import type { Db } from "./db/types.ts";
import { migrate } from "./db/index.ts";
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

const MAX_BODY_BYTES = 512 * 1024;

const healthRoute: Route = {
  method: "GET",
  path: "/api/health",
  access: "public",
  async handler(ctx) {
    await ctx.services.db.get("SELECT 1 AS ok");
    return { ok: true, version: "0.3.0", stage: 2, db: ctx.services.db.dialect };
  },
};

const ROUTES: CompiledRoute[] = [healthRoute, ...authRoutes, ...meRoutes, ...notificationRoutes, ...planRoutes, ...systemRoutes, ...adminRoutes, ...financeRoutes, ...debtRoutes, ...reportRoutes, ...receiptRoutes].map(compile);

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

function securityHeaders(res: ServerResponse, config: Config) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(self), geolocation=(), microphone=(), payment=()");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; " +
      "manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  );
  if (config.appOrigin.startsWith("https://")) res.setHeader("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
}

function clientIp(req: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const fwd = String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim();
    if (fwd) return fwd.slice(0, 64);
  }
  return (req.socket.remoteAddress ?? "unknown").slice(0, 64);
}

async function readBody(req: IncomingMessage, limit = MAX_BODY_BYTES): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, "PAYLOAD_TOO_LARGE");
    chunks.push(chunk as Buffer);
  }
  if (!size) return undefined;
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "VALIDATION", "Malformed JSON");
  }
}

/** Proteção CSRF: mutações exigem JSON e origem igual à da aplicação. */
function checkMutationOrigin(req: IncomingMessage, config: Config) {
  const origin = req.headers.origin;
  const site = req.headers["sec-fetch-site"];
  if (site === "cross-site") throw new HttpError(403, "BAD_ORIGIN");
  if (origin && origin !== config.appOrigin) throw new HttpError(403, "BAD_ORIGIN");
  const len = Number(req.headers["content-length"] ?? 0);
  const hasBody = len > 0 || req.headers["transfer-encoding"] !== undefined;
  if (hasBody && !String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "VALIDATION", "Content-Type must be application/json");
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown, setCookies: string[] = []) {
  const body = JSON.stringify(payload);
  if (setCookies.length) res.setHeader("Set-Cookie", setCookies);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Content-Length": Buffer.byteLength(body) });
  res.end(body);
}

async function serveStatic(req: IncomingMessage, res: ServerResponse, distDir: string, path: string): Promise<void> {
  const root = resolve(distDir);
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    decoded = "\0";
  }
  let file = normalize(join(root, decoded));
  if (decoded.includes("\0") || (file !== root && !file.startsWith(root + sep))) {
    sendJson(res, 400, { error: { code: "VALIDATION", message: "Bad path" } });
    return;
  }
  let isFile = false;
  try {
    isFile = (await stat(file)).isFile();
  } catch {
    isFile = false;
  }
  // SPA: rotas desconhecidas sem extensão devolvem index.html.
  if (!isFile) {
    if (extname(decoded)) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    file = join(root, "index.html");
  }
  const ext = extname(file);
  const body = await readFile(file);
  const hashed = /\/assets\//.test(file);
  res.writeHead(200, {
    "Content-Type": MIME[ext] ?? "application/octet-stream",
    "Content-Length": body.length,
    "Cache-Control": hashed ? "public, max-age=31536000, immutable" : ext === ".html" || file.endsWith("sw.js") ? "no-cache" : "public, max-age=3600",
  });
  res.end(req.method === "HEAD" ? undefined : body);
}

export interface AppOptions {
  config: Config;
  db: Db;
  mailer?: Mailer;
  now?: () => Date;
  quiet?: boolean;
  trustProxy?: boolean;
}

export interface App {
  server: Server;
  services: Services;
  handle(req: IncomingMessage, res: ServerResponse): Promise<void>;
}

export async function createApp(opts: AppOptions): Promise<App> {
  const { config, db } = opts;
  const now = opts.now ?? (() => new Date());
  await migrate(db, opts.quiet ? () => {} : console.log);
  await ensurePlans(db, now());
  const services: Services = {
    config,
    db,
    mailer: opts.mailer ?? new ConsoleMailer(db, opts.quiet),
    limiter: new MemoryRateLimiter(config.rateLimitEnabled, () => now().getTime()),
    now,
  };
  const trustProxy = opts.trustProxy ?? (config.env === "production" || config.env === "staging");

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const started = Date.now();
    const url = new URL(req.url ?? "/", "http://internal");
    const method = (req.method ?? "GET").toUpperCase();
    securityHeaders(res, config);
    const ctx: Ctx = {
      req,
      res,
      method,
      path: url.pathname,
      query: url.searchParams,
      params: {},
      ip: clientIp(req, trustProxy),
      userAgent: String(req.headers["user-agent"] ?? "").slice(0, 400),
      cookies: parseCookies(req.headers.cookie),
      body: undefined,
      auth: null,
      services,
      setCookies: [],
    };
    try {
      if (!url.pathname.startsWith("/api/")) {
        if (method !== "GET" && method !== "HEAD") throw new HttpError(405, "VALIDATION", "Method not allowed");
        if (!config.webDistDir) throw new HttpError(404, "NOT_FOUND");
        await serveStatic(req, res, config.webDistDir, url.pathname);
        return;
      }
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
        checkMutationOrigin(req, config);
        ctx.body = await readBody(req, matched.maxBody);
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
        if (ctx.setCookies.length) res.setHeader("Set-Cookie", ctx.setCookies);
        res.writeHead(200, {
          "Content-Type": result.contentType,
          "Content-Disposition": `attachment; filename="${result.filename}"`,
          "Cache-Control": "no-store",
        });
        res.end(result.body);
      } else {
        sendJson(res, res.statusCode && res.statusCode !== 200 ? res.statusCode : 200, result ?? { ok: true }, ctx.setCookies);
      }
    } catch (err) {
      if (err instanceof HttpError) {
        // Corpo grande demais: responde e encerra a conexão (o resto do envio é descartado).
        if (err.status === 413) {
          res.setHeader("Connection", "close");
          res.once("finish", () => req.destroy());
        }
        sendJson(res, err.status, { error: { code: err.code, message: err.message, fields: err.fields } }, ctx.setCookies);
      } else {
        // Nunca expor detalhes internos; o log não inclui corpo da requisição.
        console.error(`[error] ${method} ${url.pathname}:`, (err as Error).stack ?? err);
        if (!res.headersSent) sendJson(res, 500, { error: { code: "INTERNAL", message: "Internal error" } });
      }
    } finally {
      if (!opts.quiet) {
        // Log sem query string (pode conter tokens) e sem corpo.
        console.log(JSON.stringify({ t: new Date().toISOString(), m: method, p: url.pathname, s: res.statusCode, ms: Date.now() - started }));
      }
    }
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((e) => {
      console.error("[fatal]", e);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  server.headersTimeout = 20_000;
  server.requestTimeout = 30_000;
  return { server, services, handle };
}
