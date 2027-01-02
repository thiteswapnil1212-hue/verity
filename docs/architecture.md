# Verity Architecture

Live prototype: landing (`/`), app (`/app`), 12 API routes, LangGraph
agent layer, PostgreSQL persistence with signed-token fallback, deployed
on Vercel.

## Layers

- **UI** (`app/page.tsx`, `app/app/page.tsx`): plain-English product
  surface. Technical detail lives in the collapsed decision trace and
  this document, not in the student journey.
- **API** (`app/api/*`): validated (Zod) routes, role auth (auto-issued
  student/employer demo sessions with unique subjects; reviewer key),
  per-IP rate limits (PostgreSQL-backed when configured).
- **Captain** (`lib/graph.ts`): LangGraph state graph — evidence →
  integrity → challenge (interrupt) → assessment → human review
  (interrupt). Conditional routing, bounded retries (evidence 2,
  challenge 1), never auto-reject.
- **Agents** (`lib/agents.ts`, `lib/llm.ts`): Evidence, Integrity and
  Assessment agents with structured, schema-validated LLM output over a
  six-model Groq/Gemini fallback chain (8s per try, 15s chain budget,
  no repeat try on a failed model). All models failing routes
  deterministically with an honest trace entry.
- **RAG evidence** (`lib/rag.ts`, `lib/github.ts`): README, ranked
  source files, commit messages and pull requests from the student's
  main public repos are chunked (~1100 chars, overlap), embedded
  (Gemini `gemini-embedding-001`, 768-dim; deterministic hashing
  fallback, labelled), stored per verification in Neon `rag_chunks`,
  and retrieved hybrid (0.7 cosine + 0.3 keyword, max 2 chunks/doc)
  as cited excerpts for all three agents and each viva stage. Signed
  viva tokens carry compact packs as the no-database fallback. Repo
  names/paths/excerpts never reach recruiters — summary counts only.
  Missing document kinds are NOT OBSERVED, not failed.
- **Deterministic core** (`lib/metrics.ts`, `lib/integrity.ts`,
  `lib/challenge.ts`, `lib/credential.ts`): six skill parameters
  (consistency/recency confidence-only), integrity signals that override
  any LLM clear, bounded declarative challenge with hidden tests (no
  submitted code runs), HMAC-SHA-256 signing. A deterministic score gate
  blocks card issue below 0.7 challenge score on every path.
- **Data** (`lib/data.ts`): six sample personas (neutral IDs sample-a…f,
  fresh 30-day window) and 300 held-out synthetic cases from an
  independent generator. Synthetic only, labelled everywhere.
- **Persistence** (`lib/db.ts`, `db/migrations/001_init.sql`):
  PostgreSQL (Neon) for users, consent, verifications, credentials
  (with revocation), disclosure grants, review cases, audit events,
  rate limits and consumed challenge tokens. Every helper is
  best-effort: without `DATABASE_URL` the signed stateless-token flow
  carries credentials, identity claims, grants, review cases and
  challenge attempts across serverless instances.

## Trust boundaries

- Secrets and hidden tests are server-only; the signing key never
  reaches the browser. Token payloads are readable, so identity is a
  separate student-held claim, disclosed only by a student grant
  (max 7 days) to one named verifier.
- Consent is an explicit UI step, required by the API and recorded;
  it is never fabricated.
- Challenge attempts are signed, single-use (consumed atomically in
  PostgreSQL when configured), ownership- and state-checked, and
  retry-capped. Revocation is checked on every credential verify.
- Skill, confidence and integrity are separate concepts; a signature
  proves integrity and signer, not skill or authorship.

## Production gaps

Email verification, password reset, asymmetric public-key verification,
retention/deletion policy, and more work-record sources. GitHub public
activity (last 90 days, consent-based) is the work-record source today;
Rings records were not provided and no Rings API is claimed. If Rings
records become available, only the source changes — agents, Captain,
proof card and blind flow stay the same.
