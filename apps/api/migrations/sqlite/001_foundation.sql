-- ONOOBI LIFE — Etapa 1: fundação (SQLite: desenvolvimento e testes)
-- Mantenha este arquivo equivalente a migrations/postgres/001_foundation.sql

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'blocked')),
  status_reason TEXT,
  email_verified_at TEXT,
  mfa_enabled INTEGER NOT NULL DEFAULT 0,
  mfa_secret_enc TEXT,
  mfa_pending_secret_enc TEXT,
  mfa_last_step INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_login_at TEXT
);
CREATE INDEX idx_users_created_at ON users (created_at);
CREATE INDEX idx_users_status ON users (status);

CREATE TABLE user_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  display_name TEXT,
  avatar_data_url TEXT,
  country TEXT,
  state TEXT,
  city TEXT,
  profession TEXT,
  residence_type TEXT,
  goals TEXT NOT NULL DEFAULT '[]',
  onboarding_step INTEGER NOT NULL DEFAULT 0,
  onboarding_completed_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_profiles_country ON user_profiles (country);

CREATE TABLE user_preferences (
  user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  language TEXT NOT NULL DEFAULT 'en-US',
  currency TEXT NOT NULL DEFAULT 'USD',
  timezone TEXT NOT NULL DEFAULT 'UTC',
  theme TEXT NOT NULL DEFAULT 'auto' CHECK (theme IN ('light', 'dark', 'auto')),
  accent_color TEXT NOT NULL DEFAULT '#10B981',
  text_scale REAL NOT NULL DEFAULT 1,
  high_contrast INTEGER NOT NULL DEFAULT 0,
  reduce_motion INTEGER NOT NULL DEFAULT 0,
  notification_prefs TEXT NOT NULL,
  dashboard_layout TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_prefs_language ON user_preferences (language);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  mfa_verified INTEGER NOT NULL DEFAULT 0,
  preview_plan TEXT,
  ip TEXT,
  user_agent TEXT,
  device_label TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX idx_sessions_user ON sessions (user_id);
CREATE INDEX idx_sessions_last_seen ON sessions (last_seen_at);

-- Tokens de uso único: redefinição de senha e desafio de 2FA no login
CREATE TABLE auth_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('password_reset', 'mfa_login')),
  token_hash TEXT NOT NULL UNIQUE,
  attempts INTEGER NOT NULL DEFAULT 0,
  ip TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE INDEX idx_auth_tokens_user ON auth_tokens (user_id, purpose);

CREATE TABLE mfa_recovery_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_recovery_user ON mfa_recovery_codes (user_id);

CREATE TABLE consents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  version TEXT NOT NULL,
  granted INTEGER NOT NULL,
  ip TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_consents_user ON consents (user_id);

CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  title_key TEXT NOT NULL,
  body_key TEXT NOT NULL,
  params TEXT NOT NULL DEFAULT '{}',
  link TEXT,
  dedupe_key TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (user_id, dedupe_key)
);
CREATE INDEX idx_notifications_user ON notifications (user_id, created_at);

CREATE TABLE plans (
  code TEXT PRIMARY KEY,
  price_monthly_minor INTEGER NOT NULL CHECK (price_monthly_minor >= 0),
  price_yearly_minor INTEGER NOT NULL CHECK (price_yearly_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  trial_days INTEGER NOT NULL DEFAULT 0 CHECK (trial_days >= 0),
  max_members INTEGER NOT NULL DEFAULT 1 CHECK (max_members >= 1),
  features TEXT NOT NULL DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);

CREATE TABLE user_plans (
  user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  plan_code TEXT NOT NULL REFERENCES plans (code),
  source TEXT NOT NULL CHECK (source IN ('default', 'promo', 'store', 'stripe')),
  valid_until TEXT,
  granted_by TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_user_plans_plan ON user_plans (plan_code);

-- Auditoria: sem chave estrangeira para preservar o histórico após exclusão de contas.
CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT,
  actor_role TEXT,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  ip TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_audit_created ON audit_logs (created_at);
CREATE INDEX idx_audit_target ON audit_logs (target_type, target_id);
CREATE INDEX idx_audit_actor ON audit_logs (actor_user_id);

-- Caixa de saída do provedor de e-mail "console" (somente desenvolvimento; bloqueado em produção).
CREATE TABLE email_outbox (
  id TEXT PRIMARY KEY,
  to_email TEXT NOT NULL,
  template TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
