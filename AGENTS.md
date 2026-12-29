# Engineering Constitution

- Work on one approved phase at a time. Do not begin a later phase without explicit user approval.
- Do not create fake agents, fabricated agent behavior, or hardcoded verification results.
- Keep deterministic calculations separate from any future LLM explanations.
- Never expose secrets, signing material, or hidden evaluation cases to client-side code.
- Label synthetic data clearly in code, documentation, and any future user-facing output.
- Never auto-reject a person. Uncertain cases require human review.
- Inspect `git diff` before every commit. Do not commit without explicit approval.
- A phase is complete only after required verification is run and the final report covers changes, results, limitations, and security considerations.
