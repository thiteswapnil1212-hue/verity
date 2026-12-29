# Verity Architecture: Phase 1 Foundation

## Scope and dependencies

Phase 1 establishes typed contracts and synthetic fixtures only. There is no UI, API implementation, database, LangGraph workflow, or LLM integration yet.

- **Next.js** provides the planned application and server route foundation.
- **React** is the rendering runtime used by Next.js.
- **React DOM** provides the web renderer used by Next.js.
- **TypeScript** enforces strict compile-time contracts across application code.
- **Zod** validates runtime inputs and outputs at trust boundaries.

These are the only declared dependencies. LangGraph and model-provider packages are intentionally deferred until a later approved phase.

## Captain state schema

`lib/contracts.ts` is the source of truth for runtime schemas and inferred TypeScript types. `VerificationState` records lifecycle status, current phase, and update time. The planned Captain state will compose the verification state with subject/skill references, evidence sources, deterministic parameter results, a separate confidence assessment, integrity risk, challenge state, trace events, and human-review disposition. This phase defines the shared output contracts but does not implement a Captain or state machine.

Skill evidence, evidence confidence, and integrity risk are separate fields and concepts. Parameter results describe measured skill evidence. Confidence describes support quality. Integrity describes risk indicators. None alone is a rejection decision.

## Planned routing logic

The future orchestrator will validate intake, collect evidence, run deterministic integrity checks, offer/score a skill challenge, then route clear cases for a verification decision and uncertain cases to human review. Any high or unknown risk and conflicting evidence should route to review according to later explicit policy. No route may auto-reject a person. Routing implementation and thresholds are not part of Phase 1.

## Deterministic and LLM boundary

Calculations, schema validation, evidence normalization, integrity signals, challenge rubric scoring, and credential signing must be deterministic and versioned. A future LLM may produce a bounded explanation from already computed facts, but it must not set scores, change risk, create evidence, sign credentials, or decide a person's outcome. The explanation is not itself evidence.

## Security model

Treat all submitted records as untrusted. Validate them server-side with Zod, authorize access by subject and purpose, minimize stored personal information, and keep signing keys and secrets server-side. Never send secrets or held-out evaluation cases to browser bundles. Credentials should contain a digest and a server-generated signature; signing and verification are not implemented here. Human review must be available for doubtful cases, and the system must not auto-reject.

## Persistence for a database-free MVP

The first local MVP can use in-memory or explicitly supplied fixture data for demonstrations. This is ephemeral, single-process storage: it is not durable, multi-user safe, auditable across restarts, or suitable for production personal records. A production deployment needs a reviewed database design, retention/deletion policy, access controls, backups, and audit logging. PostgreSQL is a planned option, not a Phase 1 dependency.

## Planned API contracts

No endpoints are implemented yet. Future server-side contracts should use Zod schemas for intake, verification status, challenge submission/result, credential issuance, and credential verification. Responses should distinguish `skillEvidence`, `evidenceConfidence`, `integrity`, and `verification` state. Credential signing endpoints must never expose private keys. The exact endpoint shapes, authentication, and error envelopes remain for a later phase.

## Synthetic data generation and limitations

`lib/data.ts` labels every fixture synthetic. Six persona recipes create 30 daily records apiece, and a separate generator pass creates 60 held-out cases (ten per known archetype) with independent seeds, IDs, and a separate date window. Each record includes date, hours, tasks, difficulty, errors, fix time, and a witness record. The generator is reproducible and intentionally simple so its assumptions are inspectable.

These cases are not real observations, not a representative sample, and not validated indicators of dishonesty. Archetype labels are generator labels, not ground truth about a real person. Shared recipe structure means the held-out set is only separated from direct record reuse; it does not establish scientific independence or model generalization. Do not use these fixtures for real decisions or make performance claims from them. Keep held-out cases server-side if a client application is added.
