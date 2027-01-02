# Verity ML + DL integrity (Phase 5)

Branch-only for now (`feature/mcp-server`); the live site does not use
it yet. The deterministic rules in `lib/integrity.ts` caught scripted,
padded, edited and conflicting records, but copied work was the
weakest pattern: hours varied to look natural while the task shape
underneath repeated. This phase adds a learned signal for that, plus
a code-similarity signal for copied work.

## ML: suspicion model (`lib/ml-integrity.ts`)

- Logistic regression in TypeScript, no new dependency, no Python
  service. Fourteen work-pattern features from the same records the
  rules inspect: repeated exact values, repeated task shape (tasks,
  difficulty, errors, fix time — hours ignored on purpose, because
  copied work varies hours), padding share, hours per task, variation
  in hours/tasks/fix time, witness mismatch/unavailable, edited
  share, burst share. Identity, college, language and other protected
  or proxy attributes are never features.
- Training data is synthetic archetype recipes generated in the same
  file with their own seed namespace, separate from the held-out
  evaluation set in `lib/data.ts`. Training runs deterministically
  in-process on first use (~0.6 s, then cached).
- Output is a 0–1 suspicion score with plain-language top reasons.
  It is **not** a calibrated probability about a real student; it is
  a triage ranking learned from synthetic patterns until real
  reviewed outcomes exist to train on.
- Wiring: the Captain's integrity node and the Integrity Agent both
  see the score. At or above the 0.7 review threshold it adds a human
  review. It never rejects, and it never clears a deterministic rule
  flag. Thin records (fewer than 5 active days) get no score at all —
  thin evidence is not a pattern.
- Measured on the 300 synthetic held-out cases: rules alone flag
  107/150 manipulated with 6 false flags; rules + ML flag 134/150
  with the same 6 false flags, and copied work goes from the weakest
  pattern to 30/30 flagged. This is synthetic-on-synthetic — the
  training archetypes mirror the evaluation archetypes — so it proves
  the model learns combinations the rules miss, not real-world
  accuracy. `/api/metrics` reports it separately as `mlEvaluation`
  with that note; the headline metrics stay rules-only.

## DL: copied-work similarity (`lib/copied-work.ts`)

- Code is normalised first: comments stripped, strings/numbers masked,
  non-keyword identifiers masked. Renaming every variable does not
  hide a copy.
- Two signals: 5-token shingle containment (catches renamed copies)
  and embedding cosine over the normalised text (Gemini embedding
  model when `GEMINI_API_KEY` is set, deterministic hashing embedding
  otherwise — the source is reported in the result, never disguised).
- At or above 0.75 combined similarity it asks for a human review.
  Template/starter code and common idioms can match honestly, so the
  result is a similarity signal, never proof of copying; the viva is
  where ownership is tested. Matched references are internal only and
  must never reach a recruiter or the proof card.
- No corpus or a tiny candidate returns `NOT OBSERVED` with a null
  score — never cleared, never failed.

## Honest limits / merge-time checklist

- The copied-work service is not wired into the verification flow
  yet: there is no comparison corpus store. Before finale merge,
  decide the corpus (consented student work only, retention, who can
  see matches) — do not compare against other students' work without
  that decision.
- Retrain on real reviewed outcomes when they exist; until then keep
  the synthetic-training label wherever the score is shown.
- Re-check the 0.7 threshold against genuine personas after any
  feature change; a genuine student routed to review by the model is
  a cost, not a catch.
- AI-generated-text detection is deliberately not used as a gate:
  it is weak and biased against non-native writers. Understanding is
  tested by the viva instead.
