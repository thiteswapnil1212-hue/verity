# Verity Elasticsearch student search (Phase 4)

Branch-only for now (`feature/mcp-server`); the live site does not
use it yet. Find Students already had relevance search in-process —
an inverted index with synonyms (`ts` → TypeScript, `ml` → machine
learning), prefix matching and small-typo tolerance over the
profiles loaded into one serverless instance. This phase runs the
same search on a real Elasticsearch index when `ELASTICSEARCH_URL`
is set, so ranking happens in the search engine as the number of
verified students grows.

## How it works

- `lib/elasticsearch-search.ts` speaks the Elasticsearch REST API
  with `fetch`. No new dependency. Config comes from
  `ELASTICSEARCH_URL`, optional `ELASTICSEARCH_INDEX` (default
  `verity-students`), and one auth method: `ELASTICSEARCH_API_KEY`
  or `ELASTICSEARCH_USERNAME` + `ELASTICSEARCH_PASSWORD`.
  Credentials inside the URL are rejected. Hard timeout
  (`ELASTICSEARCH_TIMEOUT_MS`, default 1500 ms, clamped 100–5000).
- On each recruiter search, the blind profiles PostgreSQL just
  returned are upserted in one bulk request (`refresh=wait_for`),
  then Elasticsearch returns ranked credential ids. The route
  hydrates those ids back to the PostgreSQL profiles in ranked
  order. Sample profiles are never indexed; they are demo data and
  stay on the in-process search, after real students.
- The query shares the synonym map and tokenizer with the
  in-process search, so a query means the same thing on both
  paths. Each token must match (synonym alternatives are OR-ed),
  matching is fuzzy (`fuzziness: AUTO`) for small typos and
  phrase-prefix for partial words, skill is boosted over parameter
  labels, and evidence level is an exact filter. An empty query is
  "show everyone", strongest work first.
- `/api/status` reports `elasticsearch: { configured,
  availability: "not_probed" }`, and the search response carries
  `searchEngine: "elasticsearch" | "in-process"` — which engine
  actually answered, never a claim.

## Privacy

Only blind fields enter the index, built by an explicit whitelist
(`studentSearchDocument`): credential id, skill, evidence level and
its label, work score, record completeness, integrity status,
strongest/probe parameter labels, issue and expiry dates. Name,
college, GitHub username, repo names, shortlist and reveal state
never enter Elasticsearch. Reveal state is per-recruiter and is
hydrated from PostgreSQL after ranking. The index mapping is
`dynamic: "strict"`, so a document carrying an unexpected field is
rejected by the cluster instead of indexed. Hydration drops ids
PostgreSQL no longer returns — revoked, expired, or no longer a
student — so a stale document can never resurrect a card, and the
level filter is re-checked at hydration.

## Honest fallback

Elasticsearch is the ranking engine, not the only record:

- If `ELASTICSEARCH_URL` is unset or malformed, the cluster is
  unreachable, times out, returns a server error, reports bulk
  document errors, or answers a shape the code does not recognise,
  the helpers report unavailable and the route runs the exact
  in-process search from before this phase.
- After a failure a 30-second circuit breaker skips Elasticsearch,
  so an outage costs one timeout per half minute, not one per
  search.
- An empty Elasticsearch result is a real "searched, found
  nobody", not a fallback trigger.

## Limits

- Dormant until a real cluster exists: no provider account was
  created for this phase, and nothing here is tested against a
  hosted Elasticsearch. Tests drive an injected transport and a
  fake Elasticsearch over real HTTP (auth header, bulk NDJSON,
  ranked hydration, stale-id drop, outage fallback).
- Sync is search-time upsert of the profiles PostgreSQL returns
  (currently capped at 50). That keeps the index correct at
  today's scale, but it is not yet a background indexer: before
  real scale, move sync to credential issue/revoke and lift the
  PostgreSQL cap so hydration can serve ids beyond the first 50.
  Until then Elasticsearch improves ranking, not recall beyond
  what PostgreSQL returns — and the docs say so rather than
  claiming scale that is not wired.
- The configured user needs index-create, bulk-write and search
  privileges on the one index. A read-only user makes sync fail
  and search falls back to in-process, honestly reported.
- To switch it on at merge time: set `ELASTICSEARCH_URL` and auth
  in the server environment (never in code or chat), deploy,
  confirm `/api/status` shows `elasticsearch.configured: true`,
  then search as a recruiter and confirm the response says
  `searchEngine: "elasticsearch"` and a typo query still finds the
  right skill.
