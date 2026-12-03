import { createHash } from "node:crypto";

export type Env = "development" | "staging" | "production" | "test";

export interface Config {
  env: Env;
  port: number;
  appOrigin: string;
  databaseUrl: string;
  encryptionKey: Buffer;
  sessionTtlDays: number;
  sessionIdleDays: number;
  adminRequireMfa: boolean;
  mailProvider: "console";
  mailFrom: string;
  passwordHashCost: number;
  webDistDir: string | null;
  integrations: { google: boolean; apple: boolean; phone: boolean };
  /** Desativa limitadores em testes específicos. */
  rateLimitEnabled: boolean;
}

function bool(v: string | undefined, fallback: boolean): boolean {
  if (v === undefined || v === "") return fallback;
  return ["1", "true", "yes", "on"].includes(v.toLowerCase());
}

function int(v: string | undefined, fallback: number, min: number, max: number): number {
  const n = v ? Number(v) : fallback;
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`Invalid integer config value: ${v}`);
  return n;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env, overrides: Partial<Config> = {}): Config {
  const nodeEnv = (env.NODE_ENV ?? "development") as Env;
  if (!["development", "staging", "production", "test"].includes(nodeEnv)) throw new Error(`Invalid NODE_ENV ${nodeEnv}`);
  const isProdLike = nodeEnv === "production" || nodeEnv === "staging";

  let encryptionKey: Buffer;
  if (env.APP_ENCRYPTION_KEY) {
    encryptionKey = Buffer.from(env.APP_ENCRYPTION_KEY, "base64");
    if (encryptionKey.length !== 32) throw new Error("APP_ENCRYPTION_KEY must be 32 bytes encoded in base64");
  } else if (isProdLike) {
    throw new Error("APP_ENCRYPTION_KEY is required in staging/production");
  } else {
    // Chave determinística SOMENTE para desenvolvimento/testes locais.
    encryptionKey = createHash("sha256").update("onoobi-life-insecure-dev-key").digest();
    if (nodeEnv === "development") console.warn("[config] APP_ENCRYPTION_KEY not set — using an insecure development key.");
  }

  const databaseUrl = env.DATABASE_URL ?? "sqlite:./data/onoobi.db";
  if (nodeEnv === "production" && databaseUrl.startsWith("sqlite:")) {
    throw new Error("SQLite is for development/testing only. Use PostgreSQL (DATABASE_URL=postgres://...) in production.");
  }

  const mailProvider = (env.MAIL_PROVIDER ?? "console") as Config["mailProvider"];
  if (mailProvider !== "console") throw new Error(`MAIL_PROVIDER "${mailProvider}" is not implemented yet (Stage 5).`);
  if (mailProvider === "console" && nodeEnv === "production") {
    throw new Error("MAIL_PROVIDER=console is not allowed in production: configure a transactional email provider.");
  }

  const appOrigin = (env.APP_ORIGIN ?? `http://localhost:${env.PORT ?? 8080}`).replace(/\/$/, "");
  if (isProdLike && !appOrigin.startsWith("https://")) throw new Error("APP_ORIGIN must use https in staging/production");

  const cfg: Config = {
    env: nodeEnv,
    port: int(env.PORT, 8080, 0, 65535),
    appOrigin,
    databaseUrl,
    encryptionKey,
    sessionTtlDays: int(env.SESSION_TTL_DAYS, 30, 1, 365),
    sessionIdleDays: int(env.SESSION_IDLE_DAYS, 14, 1, 365),
    adminRequireMfa: bool(env.ADMIN_REQUIRE_MFA, true),
    mailProvider,
    mailFrom: env.MAIL_FROM ?? "ONOOBI LIFE <no-reply@example.com>",
    passwordHashCost: int(env.PASSWORD_HASH_COST, 32768, 1024, 1 << 20),
    webDistDir: env.WEB_DIST_DIR ?? null,
    // Os fluxos OAuth (Google/Apple) e SMS ainda não estão implementados (Etapa 6).
    // Permanecem false mesmo com as variáveis preenchidas, para nunca exibir login social que não funciona.
    integrations: { google: false, apple: false, phone: false },
    rateLimitEnabled: true,
    ...overrides,
  };
  if (isProdLike && !cfg.adminRequireMfa) throw new Error("ADMIN_REQUIRE_MFA cannot be disabled in staging/production");
  if (isProdLike && cfg.passwordHashCost < 16384) throw new Error("PASSWORD_HASH_COST too low for staging/production");
  return cfg;
}
