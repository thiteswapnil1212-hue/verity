import "server-only";

import { Pool } from "pg";
import type { Credential } from "./contracts.ts";
import { filterProfiles, levelForScore, strongestProbe, type FindProfile } from "./find-students.ts";
import { toPgVectorLiteral, vectorColumnForDims, VECTOR_SCHEMA_SQL, vectorSearchSql } from "./vector-store.ts";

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
  __verityVectorReady?: Promise<boolean>;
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
ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS skill TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS github_username TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS company TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS github_verification_code TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS github_verified_username TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS github_verified_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users (lower(email)) WHERE email IS NOT NULL;
ALTER TABLE credentials ADD COLUMN IF NOT EXISTS credential_token TEXT;
CREATE TABLE IF NOT EXISTS account_sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS shortlists (
  recruiter_id TEXT NOT NULL REFERENCES users(id), credential_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (recruiter_id, credential_id)
);
CREATE TABLE IF NOT EXISTS reveal_requests (
  id TEXT PRIMARY KEY, credential_id TEXT NOT NULL, recruiter_id TEXT NOT NULL REFERENCES users(id),
  student_id TEXT NOT NULL REFERENCES users(id), status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), decided_at TIMESTAMPTZ,
  UNIQUE (credential_id, recruiter_id)
);
CREATE TABLE IF NOT EXISTS rag_chunks (
  verification_id TEXT NOT NULL, chunk_id TEXT NOT NULL,
  kind TEXT NOT NULL, repo TEXT NOT NULL, path TEXT, title TEXT NOT NULL,
  text TEXT NOT NULL, embedding JSONB NOT NULL, embedding_source TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days'),
  PRIMARY KEY (verification_id, chunk_id)
);
CREATE INDEX IF NOT EXISTS idx_rag_chunks_verification ON rag_chunks(verification_id);
ALTER TABLE rag_chunks ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days');
CREATE INDEX IF NOT EXISTS idx_rag_chunks_expiry ON rag_chunks(expires_at);
ALTER TABLE review_cases ADD COLUMN IF NOT EXISTS subject TEXT;
CREATE INDEX IF NOT EXISTS idx_sessions_user ON account_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_reveal_student ON reveal_requests(student_id, status);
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

/** Best-effort pgvector setup (Phase 2), separate from the main schema:
 *  when the extension cannot be created this resolves false and RAG
 *  retrieval stays on the JSONB embedding + in-memory scoring. Never
 *  blocks or breaks a request. */
export function ensureVectorSchema(): Promise<boolean> {
  const db = pool();
  if (!db) return Promise.resolve(false);
  runtime.__verityVectorReady ??= (async () => {
    if (!(await ensureSchema())) return false;
    try {
      await db.query(VECTOR_SCHEMA_SQL);
      return true;
    } catch (error) {
      console.error("pgvector schema setup failed; JSONB retrieval fallback stays on", error);
      return false;
    }
  })();
  return runtime.__verityVectorReady;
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

export async function recordCredential(credential: Credential, owner: string, displayName: string, credentialToken?: string): Promise<boolean> {
  return run(
    `INSERT INTO credentials (id, pseudonymous_subject, owner, display_name, payload, issued_at, expires_at, credential_token)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, display_name = EXCLUDED.display_name, credential_token = COALESCE(EXCLUDED.credential_token, credentials.credential_token)`,
    [credential.id, credential.pseudonymousSubject, owner, displayName,
     JSON.stringify(credential), credential.issuedAt, credential.expiresAt, credentialToken ?? null],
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
  verificationId: string; personaId: string; displayName: string; subject?: string;
  reasons: string[]; evidenceReferences: string[]; seeded?: boolean;
};

export async function recordReviewCase(reviewCase: ReviewCaseRecord): Promise<boolean> {
  return run(
    `INSERT INTO review_cases (verification_id, persona_id, display_name, reasons, evidence_references, seeded, subject)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (verification_id) DO UPDATE SET reasons = EXCLUDED.reasons,
       subject = COALESCE(EXCLUDED.subject, review_cases.subject), updated_at = now()`,
    [reviewCase.verificationId, reviewCase.personaId, reviewCase.displayName,
     JSON.stringify(reviewCase.reasons), JSON.stringify(reviewCase.evidenceReferences),
     reviewCase.seeded ?? false, reviewCase.subject ?? null],
  );
}

export async function listOpenReviewCases(): Promise<ReviewCaseRecord[] | undefined> {
  const rows = await query<{
    verification_id: string; persona_id: string | null; display_name: string | null;
    reasons: string[]; evidence_references: string[]; seeded: boolean; subject: string | null;
  }>(
    `SELECT rc.verification_id, rc.persona_id, rc.display_name, rc.reasons,
       rc.evidence_references, rc.seeded,
       COALESCE(rc.subject, v.subject) AS subject
     FROM review_cases rc
     LEFT JOIN verifications v ON v.id = rc.verification_id
     WHERE rc.status = 'open' ORDER BY rc.created_at DESC LIMIT 50`,
    [],
  );
  return rows?.map((row) => ({
    verificationId: row.verification_id,
    personaId: row.persona_id ?? "unknown",
    displayName: row.display_name ?? "Synthetic persona",
    ...(row.subject ? { subject: row.subject } : {}),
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

/** Daily usage counter: consume one hit and return the new total.
 *  Undefined when no database, so callers fall back to memory. The bucket
 *  carries the calendar date, so the window never resets it early. */
export async function consumeUsageDb(bucket: string): Promise<number | undefined> {
  const rows = await query<{ hits: number }>(
    `INSERT INTO rate_limits (bucket, window_start, hits) VALUES ($1, now(), 1)
     ON CONFLICT (bucket) DO UPDATE SET hits = rate_limits.hits + 1
     RETURNING hits`,
    [bucket],
  );
  if (!rows) return undefined;
  return rows[0]?.hits;
}

/** Read today's usage without consuming. Undefined when no database. */
export async function peekUsageDb(bucket: string): Promise<number | undefined> {
  const rows = await query<{ hits: number }>("SELECT hits FROM rate_limits WHERE bucket = $1", [bucket]);
  if (!rows) return undefined;
  return rows[0]?.hits ?? 0;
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

/** True = revoked, false = DB reachable and not revoked,
 *  undefined = DB unavailable (callers must fail closed for identity). */
export async function grantRevoked(subject: string, verifierId: string): Promise<boolean | undefined> {
  const rows = await query<{ revoked_at: string | null }>(
    "SELECT revoked_at FROM disclosure_grants WHERE pseudonymous_subject = $1 AND verifier_id = $2", [subject, verifierId]);
  if (!rows) return undefined;
  return Boolean(rows[0]?.revoked_at);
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


// --- Real accounts (Neon) -------------------------------------------------
export type Account = { id: string; email: string; role: "student" | "recruiter"; displayName: string; skill: string; githubUsername: string; company: string; githubVerified: boolean; githubVerificationCode: string };
type AccountRow = { id: string; email: string; role: string; display_name: string | null; skill: string | null; github_username: string | null; company: string | null; password_hash?: string | null; github_verification_code?: string | null; github_verified_username?: string | null };
const toAccount = (r: AccountRow): Account => ({ id: r.id, email: r.email, role: r.role === "recruiter" ? "recruiter" : "student", displayName: r.display_name ?? "", skill: r.skill ?? "", githubUsername: r.github_username ?? "", company: r.company ?? "", githubVerified: !!r.github_verified_username && r.github_verified_username.toLowerCase() === (r.github_username ?? "").toLowerCase(), githubVerificationCode: r.github_verification_code ?? "" });
const ACCOUNT_COLS = "id, email, role, display_name, skill, github_username, company, github_verification_code, github_verified_username";

export async function createAccount(input: { id: string; email: string; passwordHash: string; role: string; displayName: string; company?: string }): Promise<Account | "exists" | undefined> {
  const rows = await query<AccountRow>(
    `INSERT INTO users (id, email, password_hash, role, display_name, company) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT DO NOTHING RETURNING ${ACCOUNT_COLS}`,
    [input.id, input.email, input.passwordHash, input.role, input.displayName, input.company ?? null]);
  if (!rows) return undefined;
  return rows[0] ? toAccount(rows[0]) : "exists";
}
export async function findAccountByEmail(email: string): Promise<(Account & { passwordHash: string }) | undefined> {
  const rows = await query<AccountRow>(`SELECT ${ACCOUNT_COLS}, password_hash FROM users WHERE lower(email) = lower($1)`, [email]);
  const r = rows?.[0];
  return r?.password_hash ? { ...toAccount(r), passwordHash: r.password_hash } : undefined;
}
export async function createAccountSession(tokenHash: string, userId: string, expiresAt: string): Promise<boolean> {
  return run("INSERT INTO account_sessions (token_hash, user_id, expires_at) VALUES ($1,$2,$3)", [tokenHash, userId, expiresAt]);
}
export async function findSessionAccount(tokenHash: string): Promise<Account | undefined> {
  const rows = await query<AccountRow>(
    `SELECT ${ACCOUNT_COLS.split(", ").map((c) => `u.${c}`).join(", ")} FROM account_sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`, [tokenHash]);
  return rows?.[0] ? toAccount(rows[0]) : undefined;
}
export async function deleteAccountSession(tokenHash: string): Promise<boolean> {
  return run("DELETE FROM account_sessions WHERE token_hash = $1", [tokenHash]);
}
export async function updateProfile(userId: string, p: { displayName: string; skill: string; githubUsername: string; company: string }): Promise<Account | undefined> {
  const rows = await query<AccountRow>(
    `UPDATE users SET display_name=$2, skill=$3, github_username=$4, company=$5, github_verified_username=CASE WHEN lower(coalesce(github_verified_username,''))=lower(coalesce($4,'')) THEN github_verified_username ELSE NULL END, github_verified_at=CASE WHEN lower(coalesce(github_verified_username,''))=lower(coalesce($4,'')) THEN github_verified_at ELSE NULL END WHERE id=$1 RETURNING ${ACCOUNT_COLS}`,
    [userId, p.displayName, p.skill || null, p.githubUsername || null, p.company || null]);
  return rows?.[0] ? toAccount(rows[0]) : undefined;
}
export type OwnedCard = { credentialId: string; credentialToken: string | null; payload: Credential; revokedAt: string | null };
export async function latestCardForOwner(owner: string, displayName?: string): Promise<OwnedCard | undefined> {
  // Cards issued in a guest session carry a session subject, not the
  // account id. Claim the newest such card with the same display name
  // so the profile never says "No proof card yet" when a card exists.
  if (displayName) await run(
    `UPDATE credentials SET owner=$1 WHERE id = (
       SELECT c.id FROM credentials c WHERE c.display_name=$2 AND c.revoked_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id=c.owner)
       ORDER BY c.issued_at DESC LIMIT 1)
     AND NOT EXISTS (SELECT 1 FROM credentials WHERE owner=$1)`, [owner, displayName]);
  const rows = await query<{ id: string; credential_token: string | null; payload: Credential; revoked_at: string | null }>(
    "SELECT id, credential_token, payload, revoked_at FROM credentials WHERE owner = $1 ORDER BY issued_at DESC LIMIT 1", [owner]);
  const r = rows?.[0];
  return r ? { credentialId: r.id, credentialToken: r.credential_token, payload: r.payload, revokedAt: r.revoked_at } : undefined;
}
export type BlindProfile = FindProfile;
export async function searchBlindProfiles(recruiterId: string, skill: string, level = ""): Promise<BlindProfile[] | undefined> {
  const rows = await query<{ id: string; payload: Credential; shortlisted: boolean; reveal_status: string | null; revealed_name: string | null }>(
    `SELECT c.id, c.payload,
       EXISTS (SELECT 1 FROM shortlists s WHERE s.recruiter_id=$1 AND s.credential_id=c.id) AS shortlisted,
       (SELECT status FROM reveal_requests r WHERE r.recruiter_id=$1 AND r.credential_id=c.id) AS reveal_status,
       (SELECT display_name FROM disclosure_grants g WHERE g.pseudonymous_subject=c.pseudonymous_subject AND g.verifier_id=$1 AND g.revoked_at IS NULL AND g.expires_at > now()) AS revealed_name
     FROM (SELECT DISTINCT ON (owner) * FROM credentials WHERE owner IS NOT NULL AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now()) ORDER BY owner, issued_at DESC) c
     JOIN users u ON u.id = c.owner AND u.email IS NOT NULL AND u.role = 'student'
     WHERE ($2 = '' OR c.payload->>'skill' ILIKE '%' || $2 || '%')
     ORDER BY c.issued_at DESC LIMIT 50`, [recruiterId, skill]);
  if (!rows) return undefined;
  const profiles = rows.map((r) => {
    const { strongest, probe } = strongestProbe(r.payload.parameters);
    return { credentialId: r.id, skill: r.payload.skill, workScore: r.payload.workScore ?? null,
      confidence: r.payload.confidence?.score ?? null, integrityStatus: r.payload.integrityStatus,
      evidencePeriod: r.payload.evidencePeriod, issuedAt: r.payload.issuedAt, expiresAt: r.payload.expiresAt ?? "",
      shortlisted: r.shortlisted, revealStatus: r.reveal_status,
      level: levelForScore(r.payload.workScore), strongest, probe,
      ...(r.revealed_name ? { revealedName: r.revealed_name } : {}) };
  });
  // Strongest evidence first — a recruiter scans top-down.
  return filterProfiles(profiles, "", level)
    .sort((a, b) => (b.workScore ?? 0) - (a.workScore ?? 0));
}
export async function setShortlist(recruiterId: string, credentialId: string, save: boolean): Promise<boolean> {
  return save
    ? run("INSERT INTO shortlists (recruiter_id, credential_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [recruiterId, credentialId])
    : run("DELETE FROM shortlists WHERE recruiter_id=$1 AND credential_id=$2", [recruiterId, credentialId]);
}
export async function credentialOwner(credentialId: string): Promise<{ owner: string; subject: string; displayName: string } | undefined> {
  const rows = await query<{ owner: string | null; pseudonymous_subject: string; display_name: string | null }>(
    "SELECT owner, pseudonymous_subject, display_name FROM credentials WHERE id=$1 AND revoked_at IS NULL", [credentialId]);
  const r = rows?.[0];
  return r?.owner ? { owner: r.owner, subject: r.pseudonymous_subject, displayName: r.display_name ?? "" } : undefined;
}
export async function createRevealRequest(id: string, credentialId: string, recruiterId: string, studentId: string): Promise<boolean> {
  return run(`INSERT INTO reveal_requests (id, credential_id, recruiter_id, student_id) VALUES ($1,$2,$3,$4)
    ON CONFLICT (credential_id, recruiter_id) DO UPDATE SET status='pending', decided_at=NULL WHERE reveal_requests.status='denied'`,
    [id, credentialId, recruiterId, studentId]);
}
export type RevealRequest = { id: string; credentialId: string; recruiterId: string; company: string; status: string; createdAt: string };
export async function listRevealRequestsForStudent(studentId: string): Promise<RevealRequest[] | undefined> {
  const rows = await query<{ id: string; credential_id: string; recruiter_id: string; company: string | null; status: string; created_at: string }>(
    `SELECT r.id, r.credential_id, r.recruiter_id, u.company, r.status, r.created_at FROM reveal_requests r
     JOIN users u ON u.id=r.recruiter_id WHERE r.student_id=$1 ORDER BY r.created_at DESC LIMIT 50`, [studentId]);
  return rows?.map((r) => ({ id: r.id, credentialId: r.credential_id, recruiterId: r.recruiter_id, company: r.company ?? "A recruiter", status: r.status, createdAt: new Date(r.created_at).toISOString() }));
}
export async function decideRevealRequest(requestId: string, studentId: string, approve: boolean): Promise<{ credentialId: string; recruiterId: string } | undefined> {
  const rows = await query<{ credential_id: string; recruiter_id: string }>(
    `UPDATE reveal_requests SET status=$3, decided_at=now() WHERE id=$1 AND student_id=$2 AND status='pending'
     RETURNING credential_id, recruiter_id`, [requestId, studentId, approve ? "approved" : "denied"]);
  const r = rows?.[0];
  return r ? { credentialId: r.credential_id, recruiterId: r.recruiter_id } : undefined;
}

// --- RAG evidence chunks (student/server-only) ---------------------------
// Chunks carry repo names and file paths from the student's own public
// work. They are read back only for that student's verification (agent
// grounding and viva) and never exposed to recruiters.
export type RagChunkRow = { id: string; docId: string; kind: string; repo: string; path?: string; title: string; text: string; embedding: number[] };
/** Retention: chunks expire 30 days after ingest (expires_at), expired
 *  rows are deleted opportunistically on write, and loads never return
 *  expired chunks. One multi-row INSERT in a transaction: either the
 *  whole index lands or none of it does. */
export const RAG_RETENTION_DAYS = 30;
export async function saveRagChunks(verificationId: string, chunks: readonly RagChunkRow[], embeddingSource: string): Promise<boolean> {
  if (chunks.length === 0) return false;
  const db = pool();
  if (!db || !(await ensureSchema())) return false;
  // pgvector columns are written alongside the JSONB embedding when the
  // extension is available; JSONB stays the source of truth either way.
  const vectorReady = await ensureVectorSchema();
  const client = await db.connect().catch(() => undefined);
  if (!client) return false;
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM rag_chunks WHERE expires_at <= now()");
    const values: string[] = [];
    const params: unknown[] = [];
    const perRow = vectorReady ? 11 : 9;
    chunks.forEach((chunk, i) => {
      const base = i * perRow;
      const literal = vectorReady ? toPgVectorLiteral(chunk.embedding) : undefined;
      const column = vectorReady ? vectorColumnForDims(chunk.embedding.length) : undefined;
      values.push(vectorReady
        ? `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6},$${base + 7},$${base + 8},$${base + 9}, now() + interval '${RAG_RETENTION_DAYS} days', $${base + 10}::vector(256), $${base + 11}::vector(768))`
        : `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6},$${base + 7},$${base + 8},$${base + 9}, now() + interval '${RAG_RETENTION_DAYS} days')`);
      params.push(verificationId, chunk.id, chunk.kind, chunk.repo, chunk.path ?? null, chunk.title, chunk.text, JSON.stringify(chunk.embedding), embeddingSource);
      if (vectorReady) params.push(column === "embedding_256" ? literal ?? null : null, column === "embedding_768" ? literal ?? null : null);
    });
    await client.query(
      `INSERT INTO rag_chunks (verification_id, chunk_id, kind, repo, path, title, text, embedding, embedding_source, expires_at${vectorReady ? ", embedding_256, embedding_768" : ""})
       VALUES ${values.join(",")}
       ON CONFLICT (verification_id, chunk_id) DO UPDATE SET
         kind = EXCLUDED.kind, repo = EXCLUDED.repo, path = EXCLUDED.path,
         title = EXCLUDED.title, text = EXCLUDED.text,
         embedding = EXCLUDED.embedding, embedding_source = EXCLUDED.embedding_source,
         expires_at = EXCLUDED.expires_at${vectorReady ? ",\n         embedding_256 = EXCLUDED.embedding_256, embedding_768 = EXCLUDED.embedding_768" : ""}`,
      params);
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("rag chunk save failed", error);
    return false;
  } finally {
    client.release();
  }
}
export async function deleteRagChunks(verificationId: string): Promise<boolean> {
  return run("DELETE FROM rag_chunks WHERE verification_id = $1", [verificationId]);
}
export async function loadRagChunks(verificationId: string): Promise<{ chunks: RagChunkRow[]; embeddingSource: string } | undefined> {
  const rows = await query<{ chunk_id: string; kind: string; repo: string; path: string | null; title: string; text: string; embedding: number[]; embedding_source: string }>(
    "SELECT chunk_id, kind, repo, path, title, text, embedding, embedding_source FROM rag_chunks WHERE verification_id=$1 AND expires_at > now() ORDER BY chunk_id LIMIT 200", [verificationId]);
  if (!rows || rows.length === 0) return undefined;
  return {
    embeddingSource: rows[0].embedding_source,
    chunks: rows.map((r) => ({ id: r.chunk_id, docId: r.chunk_id.split("#")[0], kind: r.kind, repo: r.repo,
      ...(r.path ? { path: r.path } : {}), title: r.title, text: r.text,
      embedding: Array.isArray(r.embedding) ? r.embedding.map(Number) : [] })),
  };
}

/** Which embedding source/size a verification's stored chunks use, so
 *  the query can be embedded the same way before vector search. */
export async function ragVectorInfo(verificationId: string): Promise<{ embeddingSource: string; dims: number; chunks: number } | undefined> {
  const rows = await query<{ embedding_source: string; dims: number; chunks: string }>(
    `SELECT embedding_source, jsonb_array_length(embedding) AS dims, count(*) AS chunks
       FROM rag_chunks
      WHERE verification_id = $1 AND expires_at > now() AND jsonb_typeof(embedding) = 'array'
      GROUP BY embedding_source, dims ORDER BY count(*) DESC LIMIT 1`, [verificationId]);
  const row = rows?.[0];
  return row ? { embeddingSource: row.embedding_source, dims: Number(row.dims), chunks: Number(row.chunks) } : undefined;
}

export type RagVectorCandidate = RagChunkRow & { vectorScore: number };

/** pgvector nearest-neighbour candidates for one verification.
 *  Undefined means "vector store unavailable" (no database, extension
 *  missing, unsupported dimension, or query failure) and the caller
 *  must fall back to loadRagChunks + in-memory retrieval — an empty
 *  array means the search ran and genuinely found nothing. */
export async function searchRagChunksByVector(
  verificationId: string,
  queryEmbedding: readonly number[],
  embeddingSource: string,
  candidateLimit = 24,
): Promise<RagVectorCandidate[] | undefined> {
  const literal = toPgVectorLiteral(queryEmbedding);
  const sql = vectorSearchSql(queryEmbedding.length);
  if (!literal || !sql) return undefined;
  if (!(await ensureVectorSchema())) return undefined;
  const limit = Math.min(Math.max(Math.trunc(candidateLimit) || 24, 1), 100);
  const rows = await query<{ chunk_id: string; kind: string; repo: string; path: string | null; title: string; text: string; embedding: number[]; vector_score: number }>(
    sql, [verificationId, literal, embeddingSource, limit]);
  if (!rows) return undefined;
  return rows.map((r) => ({ id: r.chunk_id, docId: r.chunk_id.split("#")[0], kind: r.kind, repo: r.repo,
    ...(r.path ? { path: r.path } : {}), title: r.title, text: r.text,
    embedding: Array.isArray(r.embedding) ? r.embedding.map(Number) : [],
    vectorScore: Number(r.vector_score) }));
}
