/**
 * Servidor Node.js do ONUBI Life (desenvolvimento local e testes automatizados).
 * Converte http.IncomingMessage ↔ Request/Response e delega a API ao núcleo independente (core-app.ts),
 * o mesmo usado no Cloudflare Workers. Também serve o app web compilado (no Cloudflare, quem serve são os Static Assets).
 */
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse, Server } from "node:http";
import { Readable } from "node:stream";
import { readFile, stat } from "node:fs/promises";
import { join, normalize, extname, resolve, sep } from "node:path";
import type { Config } from "./config.ts";
import type { Db } from "./db/types.ts";
import { loadMigrations } from "./db/index.ts";
import type { Services } from "./http/core.ts";
import type { Mailer } from "./lib/mailer.ts";
import { createCore, securityHeaders } from "./core-app.ts";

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

function applyHeaders(res: ServerResponse, config: Config) {
  const h = new Headers();
  securityHeaders(h, config);
  h.forEach((v, k) => res.setHeader(k, v));
}

function clientIp(req: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const fwd = String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim();
    if (fwd) return fwd.slice(0, 64);
  }
  return (req.socket.remoteAddress ?? "unknown").slice(0, 64);
}

function plain(res: ServerResponse, status: number, text: string) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(text);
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
    res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: { code: "VALIDATION", message: "Bad path" } }));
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
    if (extname(decoded)) return plain(res, 404, "Not found");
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
  const core = await createCore({ config, db, migrations: loadMigrations(db.dialect), mailer: opts.mailer, now: opts.now, quiet: opts.quiet });
  const trustProxy = opts.trustProxy ?? (config.env === "production" || config.env === "staging");

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const method = (req.method ?? "GET").toUpperCase();
    const url = new URL(req.url ?? "/", config.appOrigin);
    if (!url.pathname.startsWith("/api/")) {
      applyHeaders(res, config);
      if (method !== "GET" && method !== "HEAD") return plain(res, 405, "Method not allowed");
      if (!config.webDistDir) return plain(res, 404, "Not found");
      return serveStatic(req, res, config.webDistDir, url.pathname);
    }
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (v === undefined) continue;
      for (const item of Array.isArray(v) ? v : [v]) headers.append(k, item);
    }
    const hasBody = method !== "GET" && method !== "HEAD";
    const request = new Request(url, {
      method,
      headers,
      body: hasBody ? (Readable.toWeb(req) as ReadableStream<Uint8Array>) : undefined,
      // exigido pelo Node para corpo em stream
      duplex: hasBody ? "half" : undefined,
    });
    const response = await core.fetch(request, { ip: clientIp(req, trustProxy) });
    const out: Record<string, string | string[]> = {};
    response.headers.forEach((v, k) => {
      if (k !== "set-cookie") out[k] = v;
    });
    const cookies = response.headers.getSetCookie();
    if (cookies.length) out["set-cookie"] = cookies;
    const body = Buffer.from(await response.arrayBuffer());
    out["content-length"] = String(body.length);
    res.writeHead(response.status, out);
    if (response.status === 413) res.once("finish", () => req.destroy());
    res.end(body);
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
  return { server, services: core.services, handle };
}
