# Verity MCP server

Branch-only for now (`feature/mcp-server`); the live site does not use it.
It exposes the same evidence the product uses to an MCP client over stdio,
so an agent host can ask Verity instead of guessing.

## Run

```sh
VERITY_SIGNING_SECRET=<same server secret as the app> npm run mcp
```

`GITHUB_TOKEN` is optional and only raises GitHub's rate limit. The signing
secret stays in the server environment — never commit it, never send it to
a client. This server signs nothing and reveals no identity.

## Tools

- `github_evidence` — `{ username, consent: true }`. Reads 90 days of the
  student's public GitHub work and returns skill, active days, detail
  counts and the 12 work parameters with evidence and reasons. Consent is
  required. Username, repo names and code text are never returned. Public
  coding work only; ownership is not separately proven; thin evidence is
  not fraud.
- `verify_card` — `{ card }` where card is a share token string or a card
  object. Checks the seal and returns the blind view (skill, scores,
  evidence period, parameters). The student's name and subject are never
  returned. An edited card fails with `signature_mismatch`. Revocation is
  checked on the live site; this seal check alone does not see revocations.

Deterministic code only — no LLM decides anything in these tools, and no
result here can issue a card or reject a student.
