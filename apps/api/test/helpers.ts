import type { AddressInfo } from "node:net";
import { loadConfig } from "../src/config.ts";
import type { Config } from "../src/config.ts";
import { SqliteDb } from "../src/db/sqlite.ts";
import { createApp } from "../src/app.ts";
import type { App } from "../src/app.ts";
import { totpAt } from "../src/lib/totp.ts";

export const ORIGIN = "http://localhost:4010";

export interface TestEnv {
  app: App;
  db: SqliteDb;
  base: string;
  clock: { now: Date; advance(ms: number): void };
  close(): Promise<void>;
}

export async function startTestApp(overrides: Partial<Config> = {}): Promise<TestEnv> {
  const config = loadConfig({ NODE_ENV: "test", APP_ORIGIN: ORIGIN, PASSWORD_HASH_COST: "1024" }, overrides);
  const db = new SqliteDb(":memory:");
  const clock = {
    now: new Date("2026-12-03T15:00:00.000Z"),
    advance(ms: number) {
      this.now = new Date(this.now.getTime() + ms);
    },
  };
  const app = await createApp({ config, db, quiet: true, now: () => clock.now, trustProxy: true });
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  const port = (app.server.address() as AddressInfo).port;
  return {
    app,
    db,
    base: `http://127.0.0.1:${port}`,
    clock,
    async close() {
      await new Promise<void>((r) => app.server.close(() => r()));
      await db.close();
    },
  };
}

export interface Res<T = any> {
  status: number;
  body: T;
  headers: Headers;
}

/** Cliente HTTP com "pote de cookies", simulando um navegador/dispositivo. */
export class Client {
  base: string;
  cookies = new Map<string, string>();
  ua: string;
  origin: string | null;
  /** Cada cliente simula um IP diferente (via X-Forwarded-For) para isolar os limitadores entre testes. */
  ip = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  constructor(base: string, ua = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15", origin: string | null = ORIGIN) {
    this.base = base;
    this.ua = ua;
    this.origin = origin;
  }
  async req<T = any>(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}): Promise<Res<T>> {
    const headers: Record<string, string> = { "user-agent": this.ua, "x-forwarded-for": this.ip, ...extraHeaders };
    if (this.origin) headers.origin = this.origin;
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    if (body !== undefined) headers["content-type"] ??= "application/json";
    const r = await fetch(this.base + path, { method, headers, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(";");
      const [k, v] = pair.split("=");
      if (attrs.some((a) => a.trim() === "Max-Age=0")) this.cookies.delete(k);
      else this.cookies.set(k, v);
    }
    const text = await r.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      /* resposta não-JSON */
    }
    return { status: r.status, body: parsed as T, headers: r.headers };
  }
  get<T = any>(p: string) {
    return this.req<T>("GET", p);
  }
  post<T = any>(p: string, b: unknown = {}) {
    return this.req<T>("POST", p, b);
  }
  patch<T = any>(p: string, b: unknown) {
    return this.req<T>("PATCH", p, b);
  }
  put<T = any>(p: string, b: unknown) {
    return this.req<T>("PUT", p, b);
  }
  del<T = any>(p: string) {
    return this.req<T>("DELETE", p);
  }
}

export const PASSWORD = "Sup3r-Secret!";

export async function register(env: TestEnv, email: string, client = new Client(env.base)) {
  const r = await client.post("/api/auth/register", { email, password: PASSWORD, acceptTerms: true, timezone: "America/New_York" });
  if (r.status !== 201) throw new Error(`register failed ${r.status} ${JSON.stringify(r.body)}`);
  return { client, me: r.body.me };
}

export function code(secret: string, env: TestEnv, offsetSteps = 0) {
  return totpAt(secret, env.clock.now.getTime() + offsetSteps * 30_000);
}

/** Ativa 2FA para o cliente logado; retorna segredo e códigos de recuperação. */
export async function enableMfa(env: TestEnv, client: Client) {
  const setup = await client.post("/api/me/mfa/setup");
  const secret = setup.body.secret as string;
  const en = await client.post("/api/me/mfa/enable", { code: code(secret, env) });
  if (en.status !== 200) throw new Error("enable mfa failed " + JSON.stringify(en.body));
  return { secret, recoveryCodes: en.body.recoveryCodes as string[] };
}

export async function makeAdmin(env: TestEnv, email: string) {
  await env.db.run("UPDATE users SET role = 'admin' WHERE email = ?", [email]);
}
