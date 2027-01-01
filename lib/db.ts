import "server-only";

import { Pool } from "pg";
import type { Credential } from "./contracts.ts";

// PostgreSQL persistence (Neon on Vercel, or any Postgres via DATABASE_URL).
//
// Code-first contract: the app must work identically before and after
// DATABASE_URL is set. Every helper here is best-effort — when the database
// is not configured or unreachable it returns false/undefined and callers
// fall back to the signed stateless-token flow. Nothing here ever throws
// into a request handler, and no flow claims a database write that did not
// happen: callers only use the boolean result for audit/status reporting.

const runtime = globalThis as typeof globalThis & {
  process?: { env?: Record<string, string | undefined> };
  __verityPool?: Pool;
  __veritySchemaReady?: Promise<boolean>;
};

export function isDatabaseConfigured(): boolean {
  const url = runtime.process?.env?.DATABASE_URL;
  return typeof url === "string" && url.startsWith("postgres");
}

function pool(): Pool | undefined {
  const url = runtime.process?.env?.DATABASE_URL;
  if (!url || !url.startsWith("postgres")) return undefined;
  runtime.__verityPool ??= new Pool({
    connectionString: url,
    // Neon requires TLS; local Postgres usually does not offer it.
    ssl: /neon\.tech|sslmode=require/u.test(url) ? { rejectUnauthorized: true } : undefined,
    max: 3,
    connectionTimeoutMillis: 3000,
    query_timeout: 5000,
  });
  return runtime.__verityPool;
}

// Same DDL as db/migrations/001_init.sql, inlined so first use needs no
// manual migration step. Keep the two in sync.
const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, display_name TEXT,
  role TEXT NOT NULL DEFAULT 'student',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS consent_records (
  id BIGSERIAL PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  scope TEXT NOT NULL, granted BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS verifications (
  id TEXT PRIMARY KEY, subject TEXT NOT NULL, persona_id TEXT,
  display_name TEXT, outcome TEXT NOT NULL,
  reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  evidence_references JSONB NOT NULL DEFAULT '[]'::jsonb,
  trace JSONB NOT NULL DEFAULT '[]'::jsonb,
  credential_id TEXT, synthetic BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS credentials (
  id TEXT PRIMARY KEY, pseudonymous_subject TEXT NOT NULL, owner TEXT,
  display_name TEXT, payload JSONB NOT NULL, revoked_at TIMESTAMPTZ,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(), expires_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS disclosure_grants (
  id BIGSERIAL PRIMARY KEY, pseudonymous_subject TEXT NOT NULL,
  verifier_id TEXT NOT NULL, display_name TEXT,
  expires_at TIMESTAMPTZ NOT NULL, revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (pseudonymous_subject, verifier_id)
);
CREATE TABLE IF NOT EXISTS review_cases (
  verification_id TEXT PRIMARY KEY, persona_id TEXT, display_name TEXT,
  reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  evidence_references JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'open', decision TEXT,
  synthetic BOOLEAN NOT NULL DEFAULT true, seeded BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS audit_events (
  id BIGSERIAL PRIMARY KEY, actor TEXT, event TEXT NOT NULL, subject TEXT,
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
ALTER TABLE credentials ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ;
`;

/** Idempotent schema setup, run once per instance. False when no database. */
export function ensureSchema(): Promise<boolean> {
  const db = pool();
  if (!db) return Promise.resolve(false);
  runtime.__veritySchemaReady ??= db
    .query(SCHEMA_SQL)
    .then(() => true)
    .catch((error: unknown) => {
      console.error("database schema setup failed", error);
      runtime.__veritySchemaReady = undefined;
      return false;
    });
  return runtime.__veritySchemaReady;
}

async function run(sql: string, params: unknown[]): Promise<boolean> {
  const db = pool();
  if (!db || !(await ensureSchema())) return false;
  try {
    await db.query(sql, params);
    return true;
  } catch (error) {
    console.error("database write failed", error);
    return false;
  }
}

async function query<T>(sql: string, params: unknown[]): Promise<T[] | undefined> {
  const db = pool();
  if (!db || !(await ensureSchema())) return undefined;
  try {
    const result = await db.query(sql, params);
    return result.rows as T[];
  } catch (error) {
    console.error("database read failed", error);
    return undefined;
  }
}

/** Reachability probe for /api/status. Never blocks longer than ~2s. */
export async function databaseStatus(): Promise<{ configured: boolean; reachable: boolean }> {
  if (!isDatabaseConfigured()) return { configured: false, reachable: false };
  const probe = query<{ ok: number }>("SELECT 1 AS ok", []).then((rows) => rows !== undefined);
  const timeout = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 2000));
  return { configured: true, reachable: await Promise.race([probe, timeout]) };
}

export async function recordAudit(actor: string, event: string, subject: string, detail: Record<string, unknown> = {}): Promise<boolean> {
  return run("INSERT INTO audit_events (actor, event, subject, detail) VALUES ($1, $2, $3, $4)", [
    actor, event, subject, JSON.stringify(detail),
  ]);
}

export type VerificationRecord = {
  id: string; subject: string; personaId: string; displayName: string;
  outcome: string; reasons: string[]; evidenceReferences: string[];
  trace: unknown[]; credentialId?: string;
};

export async function recordVerification(row: VerificationRecord): Promise<boolean> {
  const user = await run(
    "INSERT INTO users (id, display_name) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET display_name = EXCLUDED.display_name",
    [row.subject, row.displayName],
  );
  if (!user) return false;
  return run(
    `INSERT INTO verifications (id, subject, persona_id, display_name, outcome, reasons, evidence_references, trace, credential_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (id) DO UPDATE SET outcome = EXCLUDED.outcome, reasons = EXCLUDED.reasons,
       trace = EXCLUDED.trace, credential_id = COALESCE(EXCLUDED.credential_id, verifications.credential_id),
       updated_at = now()`,
    [row.id, row.subject, row.personaId, row.displayName, row.outcome,
     JSON.stringify(row.reasons), JSON.stringify(row.evidenceReferences),
     JSON.stringify(row.trace), row.credentialId ?? null],
  );
}

export async function recordCredential(credential: Credential, owner: string, displayName: string): Promise<boolean> {
  return run(
    `INSERT INTO credentials (id, pseudonymous_subject, owner, display_name, payload, issued_at, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, display_name = EXCLUDED.display_name`,
    [credential.id, credential.pseudonymousSubject, owner, displayName,
     JSON.stringify(credential), credential.issuedAt, credential.expiresAt],
  );
}

export async function findCredential(id: string): Promise<Credential | undefined> {
  const rows = await query<{ payload: Credential; revoked_at: string | null }>(
    "SELECT payload, revoked_at FROM credentials WHERE id = $1", [id],
  );
  const row = rows?.[0];
  if (!row || row.revoked_at) return undefined;
  return row.payload;
}

export async function recordGrant(subject: string, verifierId: string, displayName: string, expiresAt: string): Promise<boolean> {
  return run(
    `INSERT INTO disclosure_grants (pseudonymous_subject, verifier_id, display_name, expires_at)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (pseudonymous_subject, verifier_id)
     DO UPDATE SET display_name = EXCLUDED.display_name, expires_at = EXCLUDED.expires_at, revoked_at = NULL`,
    [subject, verifierId, displayName, expiresAt],
  );
}

/** Display name when a live (unexpired, unrevoked) grant exists in the DB. */
export async function findGrantDisplayName(subject: string, verifierId: string): Promise<string | undefined> {
  const rows = await query<{ display_name: string | null }>(
    `SELECT display_name FROM disclosure_grants
     WHERE pseudonymous_subject = $1 AND verifier_id = $2
       AND revoked_at IS NULL AND expires_at > now()`,
    [subject, verifierId],
  );
  return rows?.[0]?.display_name ?? undefined;
}

export type ReviewCaseRecord = {
  verificationId: string; personaId: string; displayName: string;
  reasons: string[]; evidenceReferences: string[]; seeded?: boolean;
};

export async function recordReviewCase(reviewCase: ReviewCaseRecord): Promise<boolean> {
  return run(
    `INSERT INTO review_cases (verification_id, persona_id, display_name, reasons, evidence_references, seeded)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (verification_id) DO UPDATE SET reasons = EXCLUDED.reasons, updated_at = now()`,
    [reviewCase.verificationId, reviewCase.personaId, reviewCase.displayName,
     JSON.stringify(reviewCase.reasons), JSON.stringify(reviewCase.evidenceReferences),
     reviewCase.seeded ?? false],
  );
}

export async function listOpenReviewCases(): Promise<ReviewCaseRecord[] | undefined> {
  const rows = await query<{
    verification_id: string; persona_id: string | null; display_name: string | null;
    reasons: string[]; evidence_references: string[]; seeded: boolean;
  }>(
    `SELECT verification_id, persona_id, display_name, reasons, evidence_references, seeded
     FROM review_cases WHERE status = 'open' ORDER BY created_at DESC LIMIT 50`,
    [],
  );
  return rows?.map((row) => ({
    verificationId: row.verification_id,
    personaId: row.persona_id ?? "unknown",
    displayName: row.display_name ?? "Synthetic persona",
    reasons: Array.isArray(row.reasons) ? row.reasons : [],
    evidenceReferences: Array.isArray(row.evidence_references) ? row.evidence_references : [],
    ...(row.seeded ? { seeded: true } : {}),
  }));
}

export async function recordReviewDecision(verificationId: string, decision: string): Promise<boolean> {
  const status = decision === "issue_with_limitations" ? "decided" : "open";
  return run(
    "UPDATE review_cases SET decision = $2, status = $3, updated_at = now() WHERE verification_id = $1",
    [verificationId, decision, status],
  );
}

/** Cross-instance rate limit when PostgreSQL is configured. Returns
 *  undefined when no database, so callers fall back to memory. */
export async function consumeRateLimitDb(bucket: string, limit: number, windowSeconds: number): Promise<boolean | undefined> {
  const rows = await query<{ hits: number }>(
    `INSERT INTO rate_limits (bucket, window_start, hits) VALUES ($1, now(), 1)
     ON CONFLICT (bucket) DO UPDATE SET
       hits = CASE WHEN rate_limits.window_start < now() - ($2 || ' seconds')::interval THEN 1 ELSE rate_limits.hits + 1 END,
       window_start = CASE WHEN rate_limits.window_start < now() - ($2 || ' seconds')::interval THEN now() ELSE rate_limits.window_start END
     RETURNING hits`,
    [bucket, String(windowSeconds)],
  );
  if (!rows) return undefined;
  return (rows[0]?.hits ?? limit + 1) <= limit;
}

/** Atomically mark a token consumed across instances. True = first use,
 *  false = replay, undefined = no database (caller uses memory). */
export async function consumeTokenDb(tokenHash: string): Promise<boolean | undefined> {
  const rows = await query<{ token_hash: string }>(
    "INSERT INTO consumed_tokens (token_hash) VALUES ($1) ON CONFLICT (token_hash) DO NOTHING RETURNING token_hash",
    [tokenHash],
  );
  if (!rows) return undefined;
  return rows.length > 0;
}

export async function credentialRevoked(id: string): Promise<boolean> {
  const rows = await query<{ revoked_at: string | null }>("SELECT revoked_at FROM credentials WHERE id = $1", [id]);
  return Boolean(rows?.[0]?.revoked_at);
}

export async function revokeCredentialDb(id: string): Promise<boolean> {
  return run("UPDATE credentials SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL", [id]);
}

export async function grantRevoked(subject: string, verifierId: string): Promise<boolean> {
  const rows = await query<{ revoked_at: string | null }>(
    "SELECT revoked_at FROM disclosure_grants WHERE pseudonymous_subject = $1 AND verifier_id = $2", [subject, verifierId]);
  return Boolean(rows?.[0]?.revoked_at);
}

export async function revokeGrantsDb(subject: string): Promise<boolean> {
  return run("UPDATE disclosure_grants SET revoked_at = now() WHERE pseudonymous_subject = $1 AND revoked_at IS NULL", [subject]);
}
export type AuditRow = { actor: string | null; event: string; detail: Record<string, unknown>; createdAt: string };
export async function listAuditForCredential(credentialId: string): Promise<AuditRow[] | undefined> {
  const rows = await query<{ actor: string | null; event: string; detail: Record<string, unknown>; created_at: string }>(
    "SELECT actor, event, detail, created_at FROM audit_events WHERE subject = $1 ORDER BY created_at DESC LIMIT 50", [credentialId]);
  return rows?.map((r) => ({ actor: r.actor, event: r.event, detail: r.detail ?? {}, createdAt: new Date(r.created_at).toISOString() }));
}
/** Record consent the student actually gave in the UI. Never fabricated. */
export async function recordConsent(subject: string, displayName: string, scope = "work_verification"): Promise<boolean> {
  const user = await run(
    "INSERT INTO users (id, display_name) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET display_name = EXCLUDED.display_name",
    [subject, displayName],
  );
  if (!user) return false;
  return run("INSERT INTO consent_records (user_id, scope, granted) VALUES ($1, $2, true)", [subject, scope]);
}
