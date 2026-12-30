# Verity

**Proof over Profiles. We don't catch AI. We prove hard work.**

Verity turns real work activity into verified, privacy-first skill records.
Students control identity disclosure. Employers verify evidence in under 60 seconds.
Machine flags uncertainty, humans decide doubtful cases, nobody is auto-rejected.

INCURSION 2027 · Rogue Protocol RP-4 · Team THE LAST AVENGERS

## Status

Phase 5 complete: foundation, deterministic core, LangGraph agentic layer,
API layer and enterprise UI (student, employer, reviewer, evaluation) are
implemented and tested.
Synthetic data only, clearly labelled. No real personal data.
Simulated Rings-style records; real integration per sponsor documentation.
No Rings API is invented or claimed.

## How it works

- LangGraph Verification Captain routes by state: evidence, integrity,
  challenge, assessment, human review. Conditional routing, bounded retries,
  never auto-reject.
- Evidence, Integrity and Assessment agents use an LLM (Groq primary,
  Gemini fallback) with structured, schema-validated output and a 15 second
  per-provider timeout. Missing keys or timeouts return an honest
  unavailable state and route to human review.
- Deterministic tools compute the six skill parameters, integrity signals,
  challenge hidden tests and credential signing. An LLM recommendation can
  never override a deterministic human-review signal.
- Skill evidence, evidence confidence and integrity risk are separate.
  Consistency and recency affect confidence only, never skill directly.
- Credentials are HMAC-signed server-side. Blind verification hides identity;
  the owning student can grant disclosure to one verifier. Verification
  returns English and Hindi summaries with proves / does-not-prove.

## Stack

Next.js + TypeScript · LangGraph · Groq / Gemini · Zod · Vercel planned.
Synthetic JSON fixtures for the MVP. PostgreSQL persistence is wired
code-first (`lib/db.ts`, `db/migrations/001_init.sql`): set `DATABASE_URL`
(server-side only, e.g. Neon via Vercel Storage) and verifications,
credentials, disclosure grants, review cases, consent and audit events are
stored durably; without it every flow falls back to signed stateless
tokens and `/api/status` reports `database.configured: false` honestly.

## Setup

```bash
npm install
cp .env.example .env.local   # fill values yourself, never commit keys
npm run typecheck
npm test
npm run build
npm run start
```

Environment variables (server-side only): `GROQ_API_KEY`, `LLM_BASE_URL`,
`LLM_MODEL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `VERITY_SIGNING_SECRET`
(at least 32 characters), `VERITY_STUDENT_TOKEN`, `VERITY_REVIEWER_TOKEN`,
`VERITY_VERIFIER_TOKEN`, and optionally `DATABASE_URL` (PostgreSQL;
the schema is created idempotently on first use).

## Demo flow (UI)

Open the app, enter the demo role tokens from your server environment
(student / reviewer / verifier) in the matching portal, choose a synthetic
persona and run verification. The same flow is available over the API:


1. `POST /api/verification/start` with a synthetic persona id.
2. Genuine persona returns a live challenge; scripted, padded, edited and
   sync-mismatch personas route to human review deterministically.
3. `POST /api/challenge/submit` scores hidden tests server-side and resumes
   the Captain; a retry request returns a new task, never a credential.
4. Issued credential verifies blind via `GET /api/credential/verify`;
   `POST /api/disclosure/grant` lets the owner reveal identity to one verifier.
5. `GET /api/metrics` reports precision, recall, false-positive/negative
   and human-review rates over 300 held-out synthetic cases (ten archetypes,
   including irregular, shared-device and copied work), labelled synthetic.
   The generator is independent of the detector, so the numbers are not
   tuned to 100%.

## Limitations

Synthetic archetype labels are generator labels, not real-world ground truth.
Credentials, identity disclosure grants, challenge attempts and human-review
cases travel as HMAC-signed stateless tokens, so they verify on any
serverless instance without a database; the reviewer queue also includes
clearly labelled seeded synthetic cases. Remaining in-memory state (traces,
replay detection) is best-effort per instance and does not survive cold
starts.
HMAC verification is server-side for the MVP; asymmetric public-key
verification and a revocation registry are production work.
