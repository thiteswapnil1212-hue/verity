# Verity Redis usage counter (Phase 3)

Branch-only for now (`feature/mcp-server`); the live site does not use
it yet. The daily check allowance — 20 verification checks per
student per Asia/Kolkata day, shown in the UI before the student
presses Check — was counted in PostgreSQL, or in one serverless
instance's memory when no database was configured. This phase counts
it in Redis when `REDIS_URL` is set, so the check-and-increment is
one atomic step shared by every instance.

## How it works

- `lib/redis-usage.ts` speaks RESP directly over TCP/TLS
  (`redis://` or `rediss://`, optional username/password/database).
  No new dependency and no connection pool: one short-lived
  connection per command, hard timeout (`REDIS_TIMEOUT_MS`, default
  1000 ms, clamped 100–5000).
- Consuming runs one Lua script: read the count, seed it from the
  caller's floor (below), refuse at the limit without incrementing,
  otherwise increment and set expiry to IST midnight. Two instances
  racing for the last check cannot both spend it, and yesterday's
  counter deletes itself.
- The key is `verity:usage:<sha256(bucket)>`. The bucket contains
  the student identifier, so it is hashed — listing Redis keys
  reveals neither the student nor the day.
- `/api/status` reports `redis: { configured, availability:
  "not_probed" }`. Configured means the URL parses; it never claims
  Redis answered.

## Honest fallback

Redis is the fast counter, not the only record:

- Every successful Redis consume also writes through to the
  PostgreSQL counter, and the instance keeps a memory mirror.
- Every read reconciles with `max(redis, database, memory)`.
- Consuming passes that maximum as a floor into the Lua script, so
  if Redis was down while checks were spent through the
  database/memory fallback, it seeds itself on recovery instead of
  handing those checks back.
- If `REDIS_URL` is unset or malformed, Redis is unreachable, times
  out, or answers nonsense, the helpers report unavailable and the
  allowance uses the exact database/memory path from before this
  phase. After a failure a 30-second circuit breaker skips Redis, so
  an outage costs one timeout per half minute, not one per request.

The displayed "checks left today" is therefore still the real
number in every state: Redis up, Redis down, or Redis never
configured.

## Limits

- Dormant until a real Redis exists: no provider account was created
  for this phase, and nothing here is tested against a hosted Redis.
  Tests drive an injected transport and a fake RESP server over real
  TCP (auth, database select, floor seeding, limit block, expiry,
  wrong password, mid-day outage fallback).
- Only the daily usage allowance moves to Redis. The per-IP rate
  limit stays on PostgreSQL/memory; moving it is a separate decision.
- To switch it on at merge time: set `REDIS_URL` in the server
  environment (never in code or chat), deploy, confirm
  `/api/status` shows `redis.configured: true`, then spend one check
  and confirm the count survives a redeploy and a Redis restart.
