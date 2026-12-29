# Engineering Constitution

Verity is an Agentic AI skill verification product (INCURSION 2027, RP-4).
Build a reliable, maintainable, secure and genuinely functional product.
Act as an experienced engineer, not an enthusiastic code generator.
Prefer a 100% functional, understandable and testable small feature over
ten impressive-looking but incomplete features.

## Understand before coding

- Inspect the repository, structure, dependencies and current implementation.
- Read relevant files before modifying them. Reuse existing components.
- Do not assume a feature is missing without inspecting it.
- Do not rewrite working code unnecessarily.
- Do not introduce a new architecture without explaining why the current one
  is insufficient. Ask before assumptions that affect architecture or data
  integrity.

## Code quality

- Strict TypeScript. Avoid `any` unless genuinely unavoidable and documented.
- Small, focused, reusable functions. Clear descriptive naming.
- Separate business logic, UI, data access and orchestration.
- Validate all external inputs and agent outputs. Handle errors explicitly;
  never silently swallow them.
- No duplicated logic, unnecessary dependencies, patterns or wrappers.
- Never leave placeholder implementations disguised as working features.
- Remove dead code and unused imports. Keep files reasonably sized.

## Genuine agentic AI

- The Verification Captain makes state-dependent decisions: conditional
  routing, retries, missing-evidence handling and human review.
- Agents receive structured context, inspect evidence, use explicitly defined
  tools, return validated structured outputs with reasons and evidence
  references, recommend the next action, and let the Captain decide.
- No hardcoded fake agent conversation. No agents returning static JSON or
  predetermined success messages.
- Never claim an LLM was used when the implementation is rule-based.
  Document which components are deterministic and which use an LLM.
- An LLM never controls credential signing or verification, cryptography,
  hidden challenge test results, final numerical metrics, or authorization.
- LLMs may assist bounded explanations and ambiguous evidence interpretation,
  with schema validation, timeouts and honest unavailable states.
- A deterministic integrity signal requiring human review overrides any LLM
  recommendation to clear.

## Architecture

- Next.js + TypeScript, server-side orchestration.
- Verification Captain state machine (LangGraph).
- Evidence Agent, Integrity Agent, Assessment Agent. No more agents without
  a demonstrated requirement.
- Deterministic metrics and validation services.
- Server-side credential signing and verification.
- Synthetic JSON evidence for the MVP. No LangGraph alternatives, databases,
  queues or vector databases just for technology demonstrations.
- Business logic stays independent of UI. Sensitive operations stay on the
  server. Explicit TypeScript contracts for agent inputs, outputs and state.
- Single source of truth for shared types and business rules.
- Every API has defined request and response contracts.
- Every agent has a defined responsibility, input, output and permitted tools.
- Every agent decision is traceable through structured events.

## Security and data integrity

- Never expose private signing keys, API keys or secrets to the browser.
  Keys live in server environment variables only, never in code or chat.
- Never trust client-submitted scores or integrity results.
- Never expose hidden challenge tests or private evidence client-side.
- Validate all API inputs. Enforce authorization on protected endpoints.
  Students cannot access reviewer operations.
- Do not expose student identity in blind verification. Disclosure grants
  are server-enforced and only the credential owner can create them.
- Suspicious activity is not confirmed fraud. Never automatically reject a
  student based on risk scores.
- Do not execute arbitrary student code inside the main Next.js server.

## UI/UX quality

Professional, credible EdTech verification product. Avoid generic AI landing
pages, excessive gradients and glow, random glassmorphism, unnecessary
animation, emoji interface elements, fake statistics, testimonials, company
logos, fake activity presented as real, repeated AI marketing copy, generic
headings, decorative cards and badges, and buttons that do nothing.
Every UI element serves a real user task. Concise human copy, clear
hierarchy, consistent spacing and typography, restrained palette, accessible
contrast, responsive layout, meaningful loading, empty, error and success
states, clear data visualisation, honest synthetic/demo labels.

## Product logic and honesty

- Skill evidence, evidence confidence and integrity risk stay separate.
  Activity consistency is not actual skill.
- Never invent Rings APIs, integrations, partnerships or data access.
  Label synthetic data and simulated integrations clearly.
- A valid signature proves credential integrity, not the truth of the
  underlying skill claim. Do not display uncalibrated confidence as a
  scientifically verified probability.
- Never use fabricated metrics, fake success states or hardcoded results in
  the actual product flow.

## Working rules

- One phase at a time. Never implement multiple phases simultaneously.
- Never proceed to another phase without explicit approval.
- Nothing is added to the repository without telling the user first.
- Never replace working implementations with generated alternatives without
  justification.
- Keep dependencies minimal and explain why each new one is needed.
- Before every commit, inspect the Git diff and confirm only intended files
  are included. Commit one file or topic at a time with human messages.
- Before implementing a feature, state: what was understood, which files
  change, which new files are necessary, how it will work, potential risks.
  Then implement only the agreed scope. Do not make unrelated changes.

## Testing and validation

After implementation run TypeScript checks, linting where configured, the
production build, relevant API routes, normal and failure paths, missing and
malformed evidence, conflicting evidence, unauthorized requests, credential
tampering, expired and revoked credentials where implemented, blind
disclosure, and challenge submission and retry behaviour.
Review accessibility, responsiveness and performance before UI completion.
Never claim a test passed unless it was actually executed.
Fix errors caused by your changes before declaring completion.
A phase is complete only after verification, never from generated code alone.

## Phase completion report

At the end of each phase report: implemented functionality; files created
and modified; architecture decisions; commands executed; actual test results;
known limitations; security considerations; Git diff summary; recommended
next phase.
