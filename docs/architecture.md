# Verity Architecture: Phase 1 Foundation

## Scope and dependencies

Phase 1 established typed contracts and synthetic fixtures. Phase 2 adds deterministic metrics, integrity checks, a bounded challenge evaluator, and credential utilities. Phase 3 adds a LangGraph Captain and server-side structured LLM reasoning. Phase 4 adds server-only Next.js API routes; no UI is included.

- **Next.js** provides the planned application and server route foundation.
- **React** is the rendering runtime used by Next.js.
- **React DOM** provides the web renderer used by Next.js.
- **TypeScript** enforces strict compile-time contracts across application code.
- **Zod** validates runtime inputs and outputs at trust boundaries.
- **server-only** marks challenge and credential modules so Next.js rejects imports from client components. It does not replace server deployment/access controls.

`server-only` protects server module boundaries at build time.

Phase 3 adds **@langchain/langgraph** for the typed state graph, conditional edges, and review interrupts. **@langchain/openai** connects to Groq's OpenAI-compatible API; **@langchain/google-genai** provides Gemini fallback. Both clients are server-only.

## Captain state schema

`lib/contracts.ts` is the source of truth for runtime schemas and inferred TypeScript types. `VerificationState` records lifecycle status, current phase, and update time. The planned Captain state will compose the verification state with subject/skill references, evidence sources, deterministic parameter results, a separate confidence assessment, integrity risk, challenge state, trace events, and human-review disposition. Phase 2 implements deterministic library functions only, not a Captain or state machine.

Skill evidence, evidence confidence, and integrity risk are separate fields and concepts. Parameter results describe measured skill evidence. Confidence describes support quality. Integrity describes risk indicators. None alone is a rejection decision.

## Planned routing logic

The future orchestrator will validate intake, collect evidence, run deterministic integrity checks, offer/score a skill challenge, then route clear cases for a verification decision and uncertain cases to human review. Any high or unknown risk and conflicting evidence should route to review according to later explicit policy. No route may auto-reject a person. Routing implementation and thresholds are not part of Phase 1.

## Deterministic and LLM boundary

Calculations, schema validation, evidence normalization, integrity signals, challenge rubric scoring, and credential signing are deterministic and versioned. `lib/metrics.ts` uses fixed formulas and carries evidence references and parameter-level confidence. Its aggregate skill score averages only depth, error/correction, ownership, and a supplied challenge score. Consistency and recency remain visible parameters but have `contributesToSkillEvidence: false`; they affect the separate confidence value only. With no live challenge, its placeholder score is excluded from the aggregate.

The metrics are transparent proxies, not validated measurements of skill. Depth uses recorded difficulty and task count. Error/correction uses recorded errors and whether fix time was recorded. Ownership uses task-to-hour ratio and recorded repair activity. These fields cannot establish authorship or quality on their own. Thresholds and formulas need domain review before use with real people.

Integrity rules in `lib/integrity.ts` flag repeated records, high hours with few tasks, witness mismatches, and explicit source edit metadata. The reason codes and supporting record references are auditable indicators only. A signal is suspicious evidence, not confirmed fraud; any signal requires human review, and no result auto-rejects.

`lib/challenge.ts` evaluates a bounded declarative operation over private test cases; it never runs submitted code. The task, accepted submission schema, test set, and deterministic rubric are narrow and versioned. A cryptographically random token is stored by digest, expires, and is consumed once. Its in-memory store is process-local and does not provide durable or cross-instance replay protection.

`lib/credential.ts` signs canonical credential fields with HMAC-SHA-256 using `VERITY_SIGNING_SECRET` (minimum 32 characters). The signing key is read only on the server and is not included in the credential. Verification checks shape, signature, issue time, expiry, and a caller-supplied active/revoked status. The status source and key rotation/revocation registry are not implemented. Identity claims are separate from pseudonymous credentials; identity disclosure requires a valid credential and a matching, unexpired, unrevoked grant returned by a server-side lookup. English and Hindi summaries describe both what the credential supports and what it does not establish.

In production, challenge attempt consumption, identity grant lookup, and credential revocation status need durable storage. The current process-local attempt store and caller-provided grant/status lookups are prototype-only.

## Security model

Treat all submitted records as untrusted. Validate them server-side with Zod, authorize access by subject and purpose, minimize stored personal information, and keep signing keys and secrets server-side. `server-only` protects the hidden challenge and signing modules from client-component imports. Never send secrets or held-out evaluation cases to browser bundles. HMAC signatures require safe environment configuration and operational key rotation; a missing/short secret fails signing and verification closed. Human review must be available for doubtful cases, and the system must not auto-reject.

## Persistence: PostgreSQL with stateless-token fallback

`lib/db.ts` is the PostgreSQL data-access layer (`pg`, server-only, `DATABASE_URL` env). Schema lives in `db/migrations/001_init.sql` (users, consent_records, verifications, credentials, disclosure_grants, review_cases, audit_events) and is applied idempotently on first use, so connecting Neon in Vercel Storage needs no manual migration. Every helper is best-effort: with no `DATABASE_URL` or an unreachable database it returns false/undefined and routes fall back to the signed stateless-token flow, so the app works identically before and after the database is connected. `/api/status` reports `database: {configured, reachable}`. Production still needs a retention/deletion policy, access controls and backups beyond this schema.

## Phase 4 API contracts and decisions

All handlers use JSON error envelopes `{ error: { code, message } }`, validate bodies and query parameters with Zod, and do not return stack traces. Student, verifier, and reviewer requests use separate bearer tokens from `VERITY_STUDENT_TOKEN`, `VERITY_VERIFIER_TOKEN`, and `VERITY_REVIEWER_TOKEN`. These tokens are a prototype auth boundary, not a substitute for an identity provider or per-user authorization.

- `POST /api/verification/start`: student bearer plus `{ personaId }`; starts the Captain on an explicitly synthetic persona.
- `POST /api/challenge/start`: student bearer plus `{ challengeId, verificationId }`; returns prompt, visible examples, one-time token, and expiry. Hidden tests stay server-side.
- `POST /api/challenge/submit`: student bearer plus `{ token, verificationId, submission }`; scores server-side and rejects replay.
- `GET /api/credential/verify?credentialId=...`: verifier bearer; blind by default. Identity is added only after a valid credential and unexpired grant for that verifier.
- `POST /api/disclosure/grant`: student bearer plus `{ verifierId, expiresAt }`; records a single-viewer grant.
- `GET /api/review/queue` and `POST /api/review/decide`: reviewer bearer only; return reason/reference data and record a review decision.
- `GET /api/trace?verificationId=...`: student owner or reviewer; returns structured trace events.
- `GET /api/metrics`: reviewer bearer; recomputes confusion metrics (precision, recall, false-positive/negative and human-review rates, per-archetype breakdown) from the 300 held-out synthetic cases and labels the result synthetic.
- `GET /api/status`: public non-secret service/configuration status.

`lib/api.ts` keeps a process-global in-memory cache and deterministically seeds the demo credential from `VERITY_SIGNING_SECRET`, but cross-request state no longer depends on it: credentials, identity claims, disclosure grants, challenge attempts and human-review cases are HMAC-signed stateless tokens (`lib/credential.ts`) that any instance can verify, and the reviewer queue includes labelled seeded synthetic cases plus signed case tokens carried by the client. Token payloads are readable, so identity never rides inside the credential token. Production still needs durable transactional storage for revocation, replay protection, audit logs and traces. Scores in requests are not used; metrics are recomputed server-side. No handler returns hidden challenge cases or secret values.

The API build also declares `@types/node` and `@types/react` as development dependencies because Next.js requires those declarations for its production TypeScript build. `/api/status` reports provider configuration only (`availability: not_probed`); it does not contact a paid provider as a health check.

## Phase 2 verification

`npm run typecheck` checks strict TypeScript types. `npm test` uses Node's built-in test runner and TypeScript type stripping; no test framework dependency was added. Tests cover normal, scripted, padded, irregular, edited, and conflicting synthetic cases, challenge single-use/expiry, and credential integrity/disclosure behavior. They are checks of the implemented rules, not real-world accuracy evidence.

## Phase 3 agent contracts and routing

The Evidence Agent checks required source kinds and recommends collect-more, proceed, or review. The Integrity Agent receives Phase 2 integrity signals and recommends clear, deeper check, or review. The Assessment Agent selects challenge difficulty and recommends pass, a different challenge, or review. All outputs use Zod contracts with reason codes, rationale, and evidence references. Agents can recommend and explain; only deterministic Phase 2 functions calculate metrics, score challenge submissions, and sign credentials.

Text routing: `START → Evidence → (bounded collection / insufficient evidence / Integrity) → (human review / Assessment) → (issue / issue with limitations / human review) → END`. High or unknown integrity risk routes to the LangGraph interrupt for human review. Missing LLM credentials or invalid output also routes to review. Evidence collection is bounded to two rounds and challenge retry to one; no rejection outcome exists.

The challenge registry now contains the original task plus two bounded variants. Hidden cases remain in the server-only challenge module. None of the variants execute candidate code.

LLM calls walk a six-model fallback chain that alternates providers, each model with its own free-tier daily quota: Groq `openai/gpt-oss-20b`, Gemini `gemini-3.5-flash-lite`, Groq `openai/gpt-oss-120b`, Gemini `gemini-3.8-flash`, Groq `qwen/qwen3.8-27b`, Gemini `gemini-3.1-flash-lite`. `LLM_MODEL` / `GEMINI_MODEL` may name a preferred first model per provider; retired model names in env config are ignored. Each model gets exactly one attempt (8s timeout, 24s chain budget per agent) — a failed model is never retried, the next model answers instead. All models validate against the same caller-supplied Zod schema. If every model fails, the result is an explicit unavailable state and deterministic built-in rules route the verification; the student never sees an unavailable error. Agent trace events record the provider and model that answered, or every model attempted before the rules took over; keys are never traced. `VERITY_SIGNING_SECRET` remains required for credential signing.

Phase 3 limitations: synthetic inputs do not validate agent quality; model behavior and availability vary; memory checkpointer and process-local stores are prototype-only; the current graph/API boundary is not production authorization. Human review persistence, durable retries, challenge consumption, grant lookup, and revocation storage remain required for production.

## Synthetic data generation and limitations

`lib/data.ts` labels every fixture synthetic. Six persona recipes create 30 daily records apiece, and a separate, independent generator creates 300 held-out cases (30 per archetype across ten archetypes: genuine, irregular genuine, shared device, strong-but-inconsistent, weak-but-consistent, scripted, padded, edited, sync mismatch and copied work) with its own PRNG, seed/ID namespace, an earlier staggered date window, and per-case intensity parameters. The detector thresholds were not consulted while choosing generator ranges, so subtle manipulation is missed and unusual genuine work is flagged; metrics are reported as measured. Each record includes date, hours, tasks, difficulty, errors, fix time, and a witness record. The generator is reproducible and intentionally simple so its assumptions are inspectable.

These cases are not real observations, not a representative sample, and not validated indicators of dishonesty. Archetype labels are generator labels, not ground truth about a real person. The held-out generator is code-independent from the persona recipes and the detector, which prevents direct record reuse and threshold leakage, but it does not establish scientific independence or model generalization. Do not use these fixtures for real decisions or make performance claims from them. Keep held-out cases server-side if a client application is added.

## Audit fixes (pre-Phase 5)

- Challenge retry: assessment `retry_different_task` pauses the graph at the
  challenge interrupt; the API issues a fresh attempt for a different variant
  and issues no credential until a final outcome. The student's real
  explanation travels with the resumed challenge result to assessment.
- Deterministic integrity `requiresHumanReview` overrides any LLM "clear"
  recommendation in the Captain. Scripted, padded, edited and sync-mismatch
  synthetic personas route to human review deterministically.
- Edited synthetic records carry explicit edit provenance metadata, so the
  held-out evaluation flags edited cases; recall is remeasured in tests.
- LLM calls have a 15 second per-provider timeout and zero SDK retries.
  Timeout returns an honest unavailable state and routes to human review.
- Disclosure grants require the credential id and authenticated ownership;
  identity is stored when a credential is issued, not only for the demo card.
- Credential verification returns synthetic labelling, English/Hindi
  summaries, proves/does-not-prove and the actual fields disclosed.
- Metrics report synthetic evaluation time honestly; employer verification
  time is not claimed from that endpoint.
