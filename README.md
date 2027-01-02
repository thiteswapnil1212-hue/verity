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

Working product, deployed on Vercel with PostgreSQL (Neon) persistence.
Landing page, student and recruiter accounts, GitHub work verification,
blind recruiter search, proof-card sharing, reviewer queue and evaluation
metrics are live.

**Work-record source: GitHub.** Rings records were not provided to the
team, so Verity does not claim a Rings integration or invent a Rings API.
Students consent to Verity reading their public GitHub activity from the
last 90 days; that day-by-day record is what the agents check. If Rings
records become available later, only the record source changes — the same
agents, Captain, proof card and blind recruiter flow check that record.
Labelled synthetic cases remain only for reviewer evaluation and detector
measurement; they are not the student product path.

## How it works

1. The student creates an account, enters their GitHub username and
   consents. Verity reads only public GitHub activity from the last
   90 days (pushes, pull requests, issues and reviews) through GitHub's
   REST API and maps it to day-by-day evidence. Hours are unknown on
   GitHub and stay 0 rather than being invented. The username and repo
   names never reach recruiters. Commit messages, pull requests,
   README/tests presence and work in other projects feed 12 deterministic
   work parameters (steady work, commit clarity, mistakes fixed,
   collaboration, finished projects, recency, range, steady pieces,
   fixes, outside work, human time pattern, growth). Every parameter
   carries its evidence and a plain reason; a low score always says why.
   No label is ever produced — evidence only.
   On top of the counts, proper RAG reads the work itself: each main
   project's README, ranked source files, commit messages and pull
   requests are ingested, chunked, embedded (Gemini embedding model,
   deterministic hashing fallback labelled honestly) and stored per
   verification in Neon. Agents and the viva retrieve cited excerpts
   ([E1], [E2]...) hybrid vector+keyword, and anything not in the index
   is NOT OBSERVED, never guessed. Chunks carry repo names and paths,
   so they stay student/server-only; recruiters get counts only.
2. A LangGraph Captain routes by state — evidence, integrity, own-work
   viva, assessment, human review — with conditional routing and
   bounded retries. Evidence, Integrity and Assessment agents reason with
   an LLM; deterministic code computes metrics, integrity signals,
   challenge hidden tests and signing.
3. The LLM layer is a six-model fallback chain (Groq and Gemini models
   alternating, each with its own quota, 8s per try, 15s chain budget).
   If every model fails, built-in deterministic rules finish the job and
   the trace says so honestly. A model recommendation can never override
   a deterministic human-review signal, and a card can never issue on a
   failing viva score (deterministic gate on every path). The viva is 5
   short sequential questions about the student's own project, each
   following from the previous answer; Agent 3 assesses understanding
   (AI use is not treated as fraud), one retry round, then human review.
   Sample evaluation cases keep the generic bounded challenge.
4. Skill evidence, record completeness and integrity risk are shown
   separately. Consistency and recency affect record completeness only.
5. Issued proof cards carry the 12 parameters and score reasons inside
   the signed payload and in Neon, so recruiters read the same evidence
   and reasons the student saw. Cards are HMAC-signed server-side and travel as signed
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
the detector. Measured: precision 94.7%, recall 71.3%, false positives 4%,
human review 37.7%. Copied work is the hardest pattern to catch; uncertain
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
`DATABASE_URL` (schema is created idempotently on first use), and
optionally `GITHUB_TOKEN`. Put `GITHUB_TOKEN` only in `.env.local`
locally or in Vercel's environment settings in production — never in
code or chat. It is sent server-side as an Authorization header and
raises GitHub's REST rate limit; without it, the same public-activity
requests run unauthenticated. It does not unlock a student's private
activity — Verity still reads public events only. `/api/status`
reports only `github.tokenConfigured` as a boolean, never the value.
Students and recruiters use real accounts (email + hashed password,
secure cookie sessions in Neon); only the reviewer role needs its key.

## Demo flow

Open the landing page, create a student account, enter a GitHub username,
tick consent and check the work. The three agents speak live, the Captain
routes to a live question, proof card or human review, and the card can be
shared by link. A recruiter account searches verified students by skill
with names hidden, shortlists, and requests a name the student may approve
or deny. Labelled synthetic evaluation cases, the review queue and metrics
sit behind reviewer access.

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
public-key verification, and more work-record sources beyond GitHub
(Rings records were not provided; no Rings API is claimed). GitHub covers
coding work only and only public activity is visible, so a student whose
real work is private or off GitHub will look thinner than they are.
Token payloads are readable, not encrypted, so identity travels only in
its own student-held claim.




GitHub note: students enter their GitHub username and Verity checks the public work directly — there is no ownership-code step. Account ownership of the username is therefore not separately verified; this is a known limitation, stated on the student screen.
