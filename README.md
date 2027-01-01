# Verity

**Proof over Profiles. We don't catch AI. We prove hard work.**

Verity turns real work activity into verified, privacy-first skill records.
Students control identity disclosure. Employers verify evidence in under a
minute. Machines flag uncertainty, humans decide doubtful cases, and nobody
is auto-rejected.

INCURSION 2027 · Rogue Protocol RP-4 · Team THE LAST AVENGERS

Live: https://verity-thiteswapnil1212-hues-projects.vercel.app
Landing at `/`, the app at `/app` (employer view at `/app?tab=employer`).

## Status

Complete working prototype, deployed on Vercel with PostgreSQL (Neon)
persistence. Landing page, student verification, employer blind verify,
reviewer queue and evaluation metrics are live and tested (37 tests).
Synthetic data only, clearly labelled; no real personal data. Work records
are simulated Rings-style activity; no Rings API is invented or claimed —
real integration follows sponsor documentation.

## How it works

1. The student consents, then shares a work history (sample histories A–F
   in the demo; neutral IDs, a fresh 30-day window ending today).
2. A LangGraph Captain routes by state — evidence, integrity, live
   challenge, assessment, human review — with conditional routing and
   bounded retries. Evidence, Integrity and Assessment agents reason with
   an LLM; deterministic code computes metrics, integrity signals,
   challenge hidden tests and signing.
3. The LLM layer is a six-model fallback chain (Groq and Gemini models
   alternating, each with its own quota, 8s per try, 15s chain budget).
   If every model fails, built-in deterministic rules finish the job and
   the trace says so honestly. A model recommendation can never override
   a deterministic human-review signal, and a card can never issue on a
   failing challenge score (deterministic gate on every path).
4. Skill evidence, evidence confidence and integrity risk are shown
   separately. Consistency and recency affect confidence only.
5. Issued proof cards are HMAC-signed server-side and travel as signed
   tokens that verify on any instance. Employers verify blind (name
   hidden); the student can reveal their name to one employer for up to
   7 days, and can revoke the card — revocation is checked on every
   verify, including the token path. An edited card fails verification
   (try it in the employer view). Summaries are in English and Hindi,
   with what the card does and does not prove.

## Evaluation

300 held-out synthetic cases (ten archetypes: genuine, irregular,
shared-device, strong-but-inconsistent, weak-but-consistent, scripted,
padded, edited, sync-mismatch, copied work), generated independently of
the detector. Measured: precision 94.4%, recall 68%, false positives 4%,
human review 36%. Copied work is the hardest pattern to catch; uncertain
cases go to a person instead of being rejected. Numbers are reported as
measured, not tuned to 100%.

## Stack

Next.js + TypeScript · LangGraph · Groq / Gemini · PostgreSQL (Neon) ·
Zod · Vercel. PostgreSQL stores verifications, credentials, disclosure
grants, review cases, consent records, audit events, rate limits and
consumed challenge tokens; without `DATABASE_URL` every flow falls back
to signed stateless tokens and in-memory limits, and `/api/status`
reports the database state honestly.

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
(at least 32 characters), `VERITY_REVIEWER_TOKEN`, and optionally
`DATABASE_URL` (schema is created idempotently on first use).
Student and employer demo sessions are issued automatically by the
server; only the reviewer role needs its key.

## Demo flow

Open the landing page, start verification, tick consent, pick a sample
history. Sample A is genuine (challenge, then proof card); sample C is
automated activity (human review). Verify the card as an employer, try
editing it, reveal the name, revoke it. Review queue and metrics are
under Demo tools (reviewer key required).

API: `POST /api/verification/start` (consent required),
`POST /api/challenge/submit`, `GET /api/credential/verify`,
`POST /api/disclosure/grant`, `POST /api/credential/revoke`,
`POST /api/review/queue`, `POST /api/review/decide`, `GET /api/metrics`,
`GET /api/status`. Verification starts are rate-limited per IP to
protect the model quota.

## Limitations

Synthetic archetype labels are generator labels, not real-world ground
truth, and metrics measure the integrity detector on synthetic data.
Real student and recruiter accounts (email + hashed password, secure
cookie sessions in Neon) hold persistent profiles, proof cards,
blind skill search, shortlists and student-approved name reveal.
Production still needs email verification, password reset, asymmetric
public-key verification, and more work-tool connections
(Rings per sponsor docs). Token payloads are readable, not encrypted, so
identity travels only in its own student-held claim.




GitHub note: students enter their GitHub username and Verity checks the public work directly. Account ownership is not separately verified; this is a known limitation.
