-- Etapa 2 (parte 2): dívidas, pagamentos, histórico de score e recibos.
CREATE TABLE debts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  creditor TEXT,
  currency TEXT NOT NULL,
  balance_minor BIGINT NOT NULL CHECK (balance_minor > 0),
  apr_bp INTEGER NOT NULL DEFAULT 0 CHECK (apr_bp >= 0 AND apr_bp <= 100000),
  min_payment_minor BIGINT NOT NULL DEFAULT 0 CHECK (min_payment_minor >= 0),
  due_day INTEGER CHECK (due_day IS NULL OR (due_day >= 1 AND due_day <= 31)),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_debts_user ON debts (user_id);

CREATE TABLE debt_payments (
  id TEXT PRIMARY KEY,
  debt_id TEXT NOT NULL REFERENCES debts (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  date TEXT NOT NULL,
  transaction_id TEXT REFERENCES transactions (id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_debt_payments_debt ON debt_payments (debt_id);

CREATE TABLE credit_scores (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  score INTEGER NOT NULL CHECK (score >= 0 AND score <= 1000),
  date TEXT NOT NULL,
  source TEXT,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_credit_scores_user ON credit_scores (user_id, date);

CREATE TABLE receipts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  image TEXT NOT NULL,
  image_hash TEXT NOT NULL,
  merchant TEXT,
  amount_minor BIGINT,
  currency TEXT NOT NULL,
  date TEXT NOT NULL,
  category TEXT,
  transaction_id TEXT REFERENCES transactions (id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_receipts_user ON receipts (user_id, date);
CREATE INDEX idx_receipts_hash ON receipts (user_id, image_hash);
