-- Verity PostgreSQL schema (001). Idempotent: safe to run repeatedly.
-- Applied automatically on first database use (see lib/db.ts ensureSchema),
-- or manually with: psql "$DATABASE_URL" -f db/migrations/001_init.sql

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  display_name TEXT,
  role TEXT NOT NULL DEFAULT 'student',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS consent_records (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  scope TEXT NOT NULL,
  granted BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS verifications (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL,
  persona_id TEXT,
  display_name TEXT,
  outcome TEXT NOT NULL,
  reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  evidence_references JSONB NOT NULL DEFAULT '[]'::jsonb,
  trace JSONB NOT NULL DEFAULT '[]'::jsonb,
  credential_id TEXT,
  synthetic BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS credentials (
  id TEXT PRIMARY KEY,
  pseudonymous_subject TEXT NOT NULL,
  owner TEXT,
  display_name TEXT,
  payload JSONB NOT NULL,
  revoked_at TIMESTAMPTZ,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS disclosure_grants (
  id BIGSERIAL PRIMARY KEY,
  pseudonymous_subject TEXT NOT NULL,
  verifier_id TEXT NOT NULL,
  display_name TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (pseudonymous_subject, verifier_id)
);

CREATE TABLE IF NOT EXISTS review_cases (
  verification_id TEXT PRIMARY KEY,
  persona_id TEXT,
  display_name TEXT,
  reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  evidence_references JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'open',
  decision TEXT,
  synthetic BOOLEAN NOT NULL DEFAULT true,
  seeded BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_events (
  id BIGSERIAL PRIMARY KEY,
  actor TEXT,
  event TEXT NOT NULL,
  subject TEXT,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_verifications_subject ON verifications(subject);
CREATE INDEX IF NOT EXISTS idx_credentials_subject ON credentials(pseudonymous_subject);
CREATE INDEX IF NOT EXISTS idx_review_cases_status ON review_cases(status);
CREATE INDEX IF NOT EXISTS idx_audit_events_subject ON audit_events(subject);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket TEXT PRIMARY KEY, window_start TIMESTAMPTZ NOT NULL DEFAULT now(), hits INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS consumed_tokens (
  token_hash TEXT PRIMARY KEY, consumed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
