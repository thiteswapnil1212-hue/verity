# Verity Architecture: Phase 1 Foundation

## Scope and dependencies

Phase 1 established typed contracts and synthetic fixtures. Phase 2 adds deterministic metrics, integrity checks, a bounded challenge evaluator, and credential utilities. Phase 3 adds a LangGraph Captain and server-side structured LLM reasoning. There is still no UI or API implementation.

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

## Persistence for a database-free MVP

The first local MVP can use in-memory or explicitly supplied fixture data for demonstrations. This is ephemeral, single-process storage: it is not durable, multi-user safe, auditable across restarts, or suitable for production personal records. A production deployment needs a reviewed database design, retention/deletion policy, access controls, backups, and audit logging. PostgreSQL is a planned option, not a Phase 1 dependency.

## Planned API contracts

No endpoints are implemented yet. Future server-side contracts should use Zod schemas for intake, verification status, challenge submission/result, credential issuance, and credential verification. Responses should distinguish `skillEvidence`, `evidenceConfidence`, `integrity`, and `verification` state. Credential signing endpoints must never expose private keys. Identity disclosure should be a separately authorized operation that checks the grant server-side. The exact endpoint shapes, authentication, and error envelopes remain for a later phase.

## Phase 2 verification

`npm run typecheck` checks strict TypeScript types. `npm test` uses Node's built-in test runner and TypeScript type stripping; no test framework dependency was added. Tests cover normal, scripted, padded, irregular, edited, and conflicting synthetic cases, challenge single-use/expiry, and credential integrity/disclosure behavior. They are checks of the implemented rules, not real-world accuracy evidence.

## Phase 3 agent contracts and routing

The Evidence Agent checks required source kinds and recommends collect-more, proceed, or review. The Integrity Agent receives Phase 2 integrity signals and recommends clear, deeper check, or review. The Assessment Agent selects challenge difficulty and recommends pass, a different challenge, or review. All outputs use Zod contracts with reason codes, rationale, and evidence references. Agents can recommend and explain; only deterministic Phase 2 functions calculate metrics, score challenge submissions, and sign credentials.

Text routing: `START → Evidence → (bounded collection / insufficient evidence / Integrity) → (human review / Assessment) → (issue / issue with limitations / human review) → END`. High or unknown integrity risk routes to the LangGraph interrupt for human review. Missing LLM credentials or invalid output also routes to review. Evidence collection is bounded to two rounds and challenge retry to one; no rejection outcome exists.

The challenge registry now contains the original task plus two bounded variants. Hidden cases remain in the server-only challenge module. None of the variants execute candidate code.

LLM configuration uses `GROQ_API_KEY`, `LLM_BASE_URL` (default `https://api.groq.com/openai/v1`), and `LLM_MODEL` (default `llama-3.3-70b-versatile`). Gemini fallback uses `GEMINI_API_KEY` and `GEMINI_MODEL` (default `gemini-2.0-flash`). Each configured provider gets at most two calls total (one retry). Gemini is attempted only after Groq fails, is unavailable/rate-limited, or returns invalid structured output after its retry. Both providers validate against the same caller-supplied Zod schema; returned value shape is provider-independent. If neither provider succeeds, the result is an explicit unavailable state. Agent trace events record the provider that answered; keys are never traced. `VERITY_SIGNING_SECRET` remains required for credential signing.

Phase 3 limitations: synthetic inputs do not validate agent quality; model behavior and availability vary; memory checkpointer and process-local stores are prototype-only; the current graph/API boundary is not production authorization. Human review persistence, durable retries, challenge consumption, grant lookup, and revocation storage remain required for production.

## Synthetic data generation and limitations

`lib/data.ts` labels every fixture synthetic. Six persona recipes create 30 daily records apiece, and a separate generator pass creates 60 held-out cases (ten per known archetype) with independent seeds, IDs, and a separate date window. Each record includes date, hours, tasks, difficulty, errors, fix time, and a witness record. The generator is reproducible and intentionally simple so its assumptions are inspectable.

These cases are not real observations, not a representative sample, and not validated indicators of dishonesty. Archetype labels are generator labels, not ground truth about a real person. Shared recipe structure means the held-out set is only separated from direct record reuse; it does not establish scientific independence or model generalization. Do not use these fixtures for real decisions or make performance claims from them. Keep held-out cases server-side if a client application is added.
