<p align="center">
  <img src="docs/assets/verity-logo.svg" alt="Verity logo" width="120" />
</p>

<h1 align="center">Verity</h1>

<p align="center"><strong>Proof over Profiles. We don't catch AI. We prove hard work.</strong></p>

<p align="center">
  INCURSION 2027 · Rogue Protocol RP-4: Proof of Work · Team THE LAST AVENGERS
</p>

<p align="center">
  <a href="https://verity-thiteswapnil1212-hues-projects.vercel.app">Live product</a> ·
  <a href="https://verity-thiteswapnil1212-hues-projects.vercel.app/app">Open the app</a> ·
  <a href="https://drive.google.com/file/d/1KlbTAWSl8Q2MpI5PTjtZ9EhFTuqPozkf/view?usp=drivesdk">Demo video</a>
</p>

Verity turns real work into a verified, privacy-first skill record. A
student connects a work record with consent, three agents check the
evidence, the student answers questions about their own work, and the
result is a signed proof card a recruiter can verify in under a minute —
with the student's name and college hidden until the student chooses to
reveal them.

Uncertain cases go to a person. Nobody is auto-rejected.

## Demo video

[![Watch the Verity demo video](docs/assets/demo-thumbnail.svg)](https://drive.google.com/file/d/1KlbTAWSl8Q2MpI5PTjtZ9EhFTuqPozkf/view?usp=drivesdk)

**[Watch the 3 minute 49 second demo](https://drive.google.com/file/d/1KlbTAWSl8Q2MpI5PTjtZ9EhFTuqPozkf/view?usp=drivesdk)**
— the recruiter's problem, the three agents deciding, the proof card
with the name hidden, an edited card failing its seal check, and the
measured results, including the weakest pattern.

## Screenshots

| Landing — the problem and the example card | App — connect work, sample cases, daily allowance |
| --- | --- |
| ![Verity landing page](docs/assets/screenshot-landing.svg) | ![Verity verification app](docs/assets/screenshot-app.svg) |

## The problem

Two resumes can look identical. One student did months of real work; the
other copied a project the night before. A resume cannot tell them apart,
and neither can a two-minute generic quiz. Verity checks the work record
itself — what was done, over how many days, what was fixed, what was
finished — and then asks the student to explain their own work.

## Work-record source, stated plainly

Rings records were not provided to the team, so Verity does not claim a
Rings integration and does not invent a Rings API. The live prototype
reads a student's public GitHub activity from the last 90 days, with
consent, as today's real work record. The design is source-independent:
if Rings records become available, only the record source changes — the
same agents, Captain, proof card and blind recruiter flow check that
record. Labelled synthetic cases are used only for detector measurement
and reviewer evaluation, never as the student product path.

## How it works

1. **Connect.** The student creates an account, enters a GitHub username
   and consents. Verity reads only public activity from the last 90 days
   (pushes, pull requests, issues, reviews) through GitHub's REST API.
   Hours are unknown on GitHub and stay 0 rather than being invented.
   The username and repository names never reach recruiters.
2. **Measure.** Deterministic code computes 12 work parameters — steady
   work, clear commit messages, mistakes fixed, working with others,
   finished projects, recent work, range of projects, work in steady
   pieces, fixes after mistakes, work in other projects, human time
   pattern, work growing over time. Every parameter carries its evidence
   and a plain reason; a low score always says why, and evidence that
   was not seen is marked NOT OBSERVED instead of guessed.
3. **Read the work (RAG).** Each main project's README, ranked source
   files, commit messages and pull requests are chunked, embedded
   (Gemini embeddings, with a deterministic hashing fallback that is
   labelled honestly) and stored per verification in Neon PostgreSQL.
   Agents and the viva retrieve cited excerpts (`[E1]`, `[E2]`, …) with
   hybrid vector + keyword ranking. Chunks can contain repository names
   and paths, so they stay server-side; recruiters see counts and plain
   reasons only. Chunks expire after 30 days.
4. **Agents decide, Captain routes.** A LangGraph Captain routes by
   state — evidence, integrity, own-work viva, assessment, human
   review — with conditional routing and bounded retries. The Evidence,
   Integrity and Assessment agents reason with an LLM over structured,
   schema-validated outputs. Deterministic code computes metrics,
   integrity signals, hidden tests and signing; an LLM never signs,
   never sets the final score alone, and can never clear a deterministic
   integrity flag.
5. **Own-work viva.** Exactly five adaptive questions, generated from the
   student's own projects, commits, pull requests and retrieved
   evidence, each following from the previous answer. AI use is not
   treated as fraud; ownership and understanding are what is tested. A
   weak round gets one retry with different questions, then a person
   reviews.
6. **Proof card.** A signed, shareable card: skill, what the student can
   do, evidence level, Work / Record completeness / Trust with reasons,
   the 12 parameters with evidence, strongest evidence, points to probe
   in an interview, period and expiry, QR code and share link, PNG/PDF
   download, English and Hindi summaries, and an explicit statement of
   what the card proves and does not prove. A signature proves the card
   was issued by Verity and was not edited; it does not by itself prove
   skill.
7. **Blind recruiter flow.** Recruiters search verified students by
   skill with names hidden, shortlist, and request a name. The student
   approves or denies each reveal, can stop sharing, can see who saw the
   card, and can revoke it. Revocation fails closed: a revoked card
   never reveals identity.

The LLM layer is a six-model fallback chain (Groq and Gemini models
alternating, each with its own quota). If every model fails, built-in
deterministic rules finish the job and the trace says so honestly — the
student never sees "LLM unavailable", and no result is fabricated.

## Architecture

```mermaid
flowchart TD
    S[Student] -->|account + consent| UI[Next.js app<br/>landing / and app /app]
    R[Recruiter] -->|blind search, verify card| UI
    UI --> API[API routes<br/>auth, rate limits, validation]
    API --> SRC[Work-record source<br/>public GitHub activity, 90 days<br/>Rings record plugs in here]
    SRC --> DET[Deterministic services<br/>12 parameters, integrity signals,<br/>metrics, signing, hidden tests]
    SRC --> RAG[RAG ingest<br/>README, source, commits, PRs<br/>chunk + embed, Neon, 30-day expiry]
    DET --> CAP[LangGraph Captain<br/>state routing, bounded retries]
    RAG -->|cited evidence E1, E2| CAP
    CAP --> EV[Evidence Agent]
    CAP --> IN[Integrity Agent]
    CAP --> AS[Assessment Agent]
    EV --> LLM[LLM fallback chain<br/>Groq / Gemini, then built-in rules]
    IN --> LLM
    AS --> LLM
    CAP --> VIVA[Own-work viva<br/>5 adaptive questions]
    VIVA --> CAP
    CAP -->|uncertain| HR[Human review<br/>never auto-reject]
    CAP -->|verified| CARD[Signed proof card<br/>QR, share link, PNG/PDF,<br/>English + Hindi]
    HR --> CARD
    CARD --> VER[Public verification<br/>genuine vs edited seal,<br/>under one minute]
    API --> DB[(Neon PostgreSQL<br/>accounts, credentials, grants,<br/>review cases, audit, usage)]
    DET --> DB
    RAG --> DB
```

Three decision agents plus a routing Captain is deliberate. Early
planning had more agents; the extra ones were theatre, so they were cut.
Normalisation, metrics, signing, authorisation and score gates are
deterministic services, not agents.

Skill evidence, record completeness and integrity risk are kept
separate. A complete record can still be fake; the trust check decides.
Conflict lowers completeness and triggers review — it does not directly
lower skill and never rejects a student.

## Features live today

- Student and recruiter accounts on Neon PostgreSQL (email + hashed
  password, secure cookie sessions); card checkers need no account.
- Consent-based work check over 90 days of public activity, with a
  visible daily allowance of 20 checks per student, enforced
  server-side.
- Three agents working one by one in a staged, full-screen flow, each
  with a plain-language decision and an honest label for whether an AI
  model or built-in rules produced it.
- 12 evidence-backed parameters with plain verdicts, scores, evidence
  and reasons for every score drop.
- Five adaptive viva questions grounded in the student's own work and
  retrieved evidence.
- Signed proof card with QR verification, share link, PNG/PDF download,
  English and Hindi summaries, expiry, revocation, and
  proves / does-not-prove wording.
- Edited-card detection: a tampered card fails with a broken-seal
  verdict that is distinct from "card not found".
- Blind recruiter search by skill (relevance search with synonyms and
  typo tolerance), shortlisting, and student-approved name reveal.
  Clearly labelled sample profiles demonstrate the search; they are not
  real students and cannot be shortlisted or contacted.
- One-click sample cases — genuine, padded, fake — so a reviewer can see
  a pass, a flag and a human-review routing without an account. Sample
  cases never touch a signed-in student's profile.
- Public evaluation metrics on the site and at `GET /api/metrics`,
  reported as measured, including the weakest pattern.
- Security hardening: challenge and viva tokens are consumed before
  scoring and cannot be replayed; name reveal and revocation fail
  closed when the database is unavailable; reviewer-issued cards belong
  to the reviewed student, never to a demo account.

## Evaluation

300 held-out synthetic cases across ten archetypes (genuine, irregular,
shared-device, strong-but-inconsistent, weak-but-consistent, scripted,
padded, edited, sync-mismatch, copied work), generated independently of
the detector. Measured on the live rules:

| Metric | Result | What it means |
| --- | --- | --- |
| Cases tested | 300 | 10 patterns × 30 cases each, held out from the detector |
| Precision | 94.7% | When Verity flags a record, it is right 94.7% of the time |
| Recall | 71.3% | Of all manipulated records, 71.3% are caught |
| False positives | 4.0% | Genuine students wrongly flagged — they go to a person, never auto-rejected |
| Manipulated cases missed | 28.7% | The honest gap; copied work is most of it |
| Routed to human review | 37.7% | Uncertain cases a person decides instead of the machine |

Confusion counts behind those numbers: 107 manipulated cases caught,
6 genuine cases wrongly flagged, 144 genuine cases cleared, 43
manipulated cases missed.

Flagged out of 30, by case type:

| Case type | Flagged | Truth |
| --- | --- | --- |
| Genuine | 0 of 30 | Genuine |
| Irregular genuine | 0 of 30 | Genuine |
| Shared device | 6 of 30 | Genuine |
| Strong, low consistency | 0 of 30 | Genuine |
| Weak, high consistency | 0 of 30 | Genuine |
| Scripted | 24 of 30 | Manipulated |
| Padded | 22 of 30 | Manipulated |
| Edited | 25 of 30 | Manipulated |
| Sync mismatch | 24 of 30 | Manipulated |
| Copied work | 12 of 30 | Manipulated |

Copied work is the hardest pattern to catch and is reported as a
limitation, not hidden. Numbers are not tuned on the held-out set to
manufacture 100%. The same numbers are public on the live site and at
`GET /api/metrics` — no key needed.

## Stack

Next.js + TypeScript · LangGraph · Groq / Gemini · RAG over the work
record · PostgreSQL (Neon) · Zod · GSAP / Lenis / Motion · Tailwind ·
Lucide · Vercel.

PostgreSQL stores accounts, verifications, credentials, disclosure
grants, review cases, consent records, audit events, rate limits, daily
usage and consumed challenge tokens. Without `DATABASE_URL`, flows fall
back to signed stateless tokens and in-memory limits, and `/api/status`
reports the database state honestly.

## Setup

You need Node.js 20 or newer and npm. Then:

```bash
git clone https://github.com/thiteswapnil1212-hue/verity.git
cd verity
npm install
cp .env.example .env.local   # fill values yourself, never commit keys
npm run dev                  # open http://localhost:3000
```

Check it before you change anything:

```bash
npm run typecheck
npm test
npm run build
npm run start                # production server
```

No keys yet? The app still runs: without LLM keys the built-in
deterministic rules decide and the trace says so, and without
`DATABASE_URL` flows fall back to signed stateless tokens. Open
`GET /api/status` to see exactly what is configured — it reports
booleans only, never secret values.

Environment variables (server-side only): `GROQ_API_KEY`, `LLM_BASE_URL`,
`LLM_MODEL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `VERITY_SIGNING_SECRET`
(at least 32 characters), `VERITY_REVIEWER_TOKEN`, and optionally
`DATABASE_URL` (schema is created idempotently on first use) and
`GITHUB_TOKEN`. Put `GITHUB_TOKEN` only in `.env.local` locally or in
Vercel's environment settings in production — never in code or chat. It
raises GitHub's REST rate limit only; it does not unlock a student's
private activity, and `/api/status` reports only a boolean for it.
Only the reviewer role needs its key; students and recruiters use real
accounts.

## API

`POST /api/verification/start` (consent required) ·
`POST /api/challenge/submit` · `GET /api/credential/verify` ·
`POST /api/disclosure/grant` · `POST /api/credential/revoke` ·
`POST /api/review/queue` · `POST /api/review/decide` ·
`GET /api/metrics` · `GET /api/usage` · `GET /api/status`

Verification starts are rate-limited per IP and per student to protect
model quota.

## Built on a branch, not live yet

The following were built and tested on the `feature/mcp-server` branch
on 2 January 2027 and are **not** merged or live; the live product above
does not depend on them:

- An MCP server exposing consent-gated work-evidence and blind
  card-verification tools (no identity reveal, no signing).
- pgvector nearest-neighbour retrieval for RAG chunks, with the current
  JSONB + in-memory path as honest fallback.
- Redis-backed daily usage counting with database/memory fallback
  (dormant without `REDIS_URL`).
- Elasticsearch blind-profile search with a privacy whitelist and
  in-process fallback (dormant without `ELASTICSEARCH_URL`).
- An ML integrity model (logistic regression over work-pattern
  features) and copied-code similarity, used only to raise human
  review, never to reject. Its synthetic held-out result is reported
  separately from the live metrics and is not a real-student accuracy
  claim.

## Limitations

- GitHub covers coding work only, and only public activity is visible; a
  student whose real work is private or off GitHub will look thinner
  than they are. Private work needs each student's own GitHub sign-in
  consent, which is the next step and is not built yet.
- Students enter their GitHub username and Verity checks the public work
  directly — there is no ownership-code step, so username ownership is
  not separately verified. This is stated on the student screen; the
  account-bound card and five own-work questions mitigate it but do not
  fully prove ownership.
- Synthetic archetype labels are generator labels, not real-world ground
  truth; metrics measure the detector on synthetic data.
- Email verification and password reset are not built yet.
- Token payloads are readable, not encrypted, so identity travels only
  in its own student-held claim.
- Rings records were not provided; no Rings API, partnership or data
  access is claimed.

## Team

THE LAST AVENGERS — Swapnil Thite (lead), Deep Somani, Yash Kabade,
Yash Ambekar. INCURSION 2027, GDG on Campus DYPIT, Pimpri, Pune.

<p align="center">
  <img src="docs/assets/verity-end-screen.svg" alt="Verity — Proof over profiles. We don't catch AI. We prove hard work." width="720" />
</p>
