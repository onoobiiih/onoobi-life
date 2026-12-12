import type { Config } from "../config.ts";
import type { Db } from "../db/types.ts";
import type { Mailer } from "../lib/mailer.ts";
import type { RateLimiter } from "./rate-limit.ts";

export class HttpError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string>;
  constructor(status: number, code: string, message?: string, fields?: Record<string, string>) {
    super(message ?? code);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export const badRequest = (fields?: Record<string, string>) => new HttpError(400, "VALIDATION", "Invalid input", fields);
export const unauthorized = () => new HttpError(401, "UNAUTHORIZED", "Authentication required");
export const forbidden = (code = "FORBIDDEN") => new HttpError(403, code, "Forbidden");
export const notFound = () => new HttpError(404, "NOT_FOUND", "Not found");

export interface AuthState {
  userId: string;
  sessionId: string;
  role: "user" | "admin";
  mfaEnabled: boolean;
  mfaVerified: boolean;
  previewPlan: string | null;
  email: string;
}

export interface Services {
  config: Config;
  db: Db;
  mailer: Mailer;
  limiter: RateLimiter;
  now: () => Date;
}

export interface Ctx {
  /** Cabeçalhos da requisição (API Web padrão: funciona no Node e no Cloudflare Workers). */
  headers: Headers;
  /** Status HTTP da resposta de sucesso (padrão 200). */
  status: number;
  method: string;
  path: string;
  query: URLSearchParams;
  params: Record<string, string>;
  ip: string;
  userAgent: string;
  cookies: Record<string, string>;
  body: unknown;
  auth: AuthState | null;
  services: Services;
  /** Cabeçalhos Set-Cookie acumulados durante a requisição. */
  setCookies: string[];
}

export type Access = "public" | "user" | "admin";
export type Handler = (ctx: Ctx) => Promise<unknown>;

export interface Route {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  access: Access;
  handler: Handler;
  /** Limite do corpo da requisição em bytes (padrão 512 KB). Usado por rotas com foto. */
  maxBody?: number;
}

export interface CompiledRoute extends Route {
  regex: RegExp;
  keys: string[];
}

export function compile(route: Route): CompiledRoute {
  const keys: string[] = [];
  const pattern = route.path.replace(/:(\w+)/g, (_m, k: string) => {
    keys.push(k);
    return "([^/]+)";
  });
  return { ...route, regex: new RegExp(`^${pattern}$`), keys };
}

/** Resposta binária/arquivo — permite que um handler controle cabeçalhos de download. */
export class FileResponse {
  filename: string;
  contentType: string;
  body: string;
  constructor(filename: string, contentType: string, body: string) {
    this.filename = filename;
    this.contentType = contentType;
    this.body = body;
  }
}

/* ---------- helpers de validação de entrada ---------- */

export function obj(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw badRequest({ body: "object_expected" });
  return body as Record<string, unknown>;
}

export function str(o: Record<string, unknown>, key: string, opts: { min?: number; max: number; optional?: boolean }): string | undefined {
  const v = o[key];
  if (v === undefined || v === null || v === "") {
    if (opts.optional) return undefined;
    throw badRequest({ [key]: "required" });
  }
  if (typeof v !== "string") throw badRequest({ [key]: "string_expected" });
  if (v.length > opts.max || v.length < (opts.min ?? 0)) throw badRequest({ [key]: "length" });
  return v;
}
