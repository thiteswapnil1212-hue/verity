import assert from "node:assert/strict";
import { createServer } from "node:net";
import test from "node:test";

// Phase 3 Redis usage counter. No DATABASE_URL / REDIS_URL here by
// default: Redis must report unavailable honestly so the daily
// allowance falls back to the database/memory path. A fake RESP
// server below proves the real wire protocol without a Redis host.
delete process.env.DATABASE_URL;
delete process.env.REDIS_URL;

const redis = await import("../lib/redis-usage.ts");
const api = await import("../lib/api.ts");
const { GET: statusRoute } = await import("../app/api/status/route.ts");

const future = () => Date.now() + 60 * 60 * 1000;

test("redis URL parsing accepts redis/rediss and rejects malformed config", () => {
  assert.deepEqual(redis.parseRedisUrl("redis://localhost"), {
    host: "localhost", port: 6379, db: 0, tls: false,
  });
  assert.deepEqual(redis.parseRedisUrl("rediss://user:p%40ss@cache.example.com:6380/2"), {
    host: "cache.example.com", port: 6380, username: "user", password: "p@ss", db: 2, tls: true,
  });
  assert.deepEqual(redis.parseRedisUrl("redis://:onlypass@127.0.0.1:6379/0"), {
    host: "127.0.0.1", port: 6379, password: "onlypass", db: 0, tls: false,
  });
  for (const bad of [undefined, "", "not a url", "http://localhost:6379", "redis://", "redis://host:99999", "redis://host/abc", "redis://host/-1"]) {
    assert.equal(redis.parseRedisUrl(bad), undefined, `expected undefined for ${bad}`);
  }
  assert.equal(redis.isRedisConfigured(), false);
});

test("usage key is a stable hash that never carries the student", () => {
  const bucket = "check-usage:2027-01-02:student-secret-id";
  const key = redis.redisUsageKey(bucket);
  assert.equal(key, redis.redisUsageKey(bucket));
  assert.ok(key.startsWith("verity:usage:"));
  assert.ok(!key.includes("student-secret-id"));
  assert.ok(!key.includes("2027-01-02"));
  assert.notEqual(key, redis.redisUsageKey("check-usage:2027-01-03:student-secret-id"));
});

test("RESP encoding uses byte lengths and replies parse strictly", () => {
  assert.equal(redis.encodeRedisCommand(["GET", "k"]), "*2\r\n$3\r\nGET\r\n$1\r\nk\r\n");
  // é is two bytes: length prefix must count bytes, not characters.
  assert.equal(redis.encodeRedisCommand(["SET", "k", "é"]), "*3\r\n$3\r\nSET\r\n$1\r\nk\r\n$2\r\né\r\n");
  assert.deepEqual(redis.parseRedisReply(Buffer.from(":20\r\n")), { reply: 20, consumed: 5 });
  assert.deepEqual(redis.parseRedisReply(Buffer.from("$-1\r\n")), { reply: null, consumed: 5 });
  assert.deepEqual(redis.parseRedisReply(Buffer.from("+OK\r\n")), { reply: "OK", consumed: 5 });
  assert.deepEqual(redis.parseRedisReply(Buffer.from("*2\r\n$1\r\na\r\n:3\r\n")), { reply: ["a", 3], consumed: 15 });
  assert.equal(redis.parseRedisReply(Buffer.from("$5\r\nab")), undefined); // incomplete
  assert.equal(redis.parseRedisReply(Buffer.alloc(0)), undefined);
  assert.throws(() => redis.parseRedisReply(Buffer.from("-ERR nope\r\n")), /Redis error: ERR nope/u);
  assert.throws(() => redis.parseRedisReply(Buffer.from("?wat\r\n")), /protocol error/u);
});

test("peek/consume over an injected transport, with honest unavailable", async () => {
  redis.resetRedisCircuitForTests();
  const config = { host: "fake-transport", port: 6379, db: 0, tls: false };
  const seen = [];
  const transport = async (_config, args) => {
    seen.push(args);
    if (args[0] === "GET") return "7";
    return -20; // blocked at the limit
  };
  assert.equal(await redis.peekUsageRedis("bucket-a", { config, transport }), 7);
  assert.deepEqual(seen[0], ["GET", redis.redisUsageKey("bucket-a")]);
  const blocked = await redis.consumeUsageRedis("bucket-a", { limit: 20, expiresAtMs: future(), floor: 7 }, { config, transport });
  assert.deepEqual(blocked, { allowed: false, used: 20 });
  const evalArgs = seen[1];
  assert.equal(evalArgs[0], "EVAL");
  assert.equal(evalArgs[1], redis.CONSUME_USAGE_SCRIPT);
  assert.deepEqual(evalArgs.slice(2), ["1", redis.redisUsageKey("bucket-a"), "20", evalArgs[5], "7"]);
  assert.ok(redis.CONSUME_USAGE_SCRIPT.includes("PEXPIREAT"));
  assert.ok(redis.CONSUME_USAGE_SCRIPT.includes("math.max"));

  // Nonsense replies and bad inputs are unavailable, never a count.
  const nonsense = async () => "not-a-number";
  assert.equal(await redis.peekUsageRedis("bucket-a", { config, transport: nonsense }), undefined);
  assert.equal(await redis.consumeUsageRedis("bucket-a", { limit: 0, expiresAtMs: future() }, { config, transport }), undefined);
  assert.equal(await redis.consumeUsageRedis("bucket-a", { limit: 20, expiresAtMs: Date.now() - 1 }, { config, transport }), undefined);
  assert.equal(await redis.peekUsageRedis("", { config, transport }), undefined);
  // No config and no REDIS_URL: unavailable, caller falls back.
  assert.equal(await redis.peekUsageRedis("bucket-a"), undefined);
  assert.equal(await redis.consumeUsageRedis("bucket-a", { limit: 20, expiresAtMs: future() }), undefined);
});

test("a failing Redis opens the circuit instead of timing out every request", async () => {
  redis.resetRedisCircuitForTests();
  const config = { host: "down-host", port: 6379, db: 0, tls: false };
  let calls = 0;
  const transport = async () => { calls += 1; throw new Error("connection refused"); };
  assert.equal(await redis.peekUsageRedis("bucket-b", { config, transport }), undefined);
  assert.equal(await redis.peekUsageRedis("bucket-b", { config, transport }), undefined);
  assert.equal(calls, 1); // second call skipped by the circuit breaker
  redis.resetRedisCircuitForTests();
  assert.equal(await redis.peekUsageRedis("bucket-b", { config, transport }), undefined);
  assert.equal(calls, 2);
  redis.resetRedisCircuitForTests();
});

/** Minimal RESP server: AUTH/SELECT/GET/EVAL with the same counter
 *  semantics the Lua script has, so the real TCP transport, RESP
 *  framing and reply parsing run end to end. */
function startFakeRedis({ password } = {}) {
  const store = new Map();
  const commands = [];
  const sockets = new Set();
  const parseCommand = (buffer) => {
    const headEnd = buffer.indexOf("\r\n");
    if (headEnd < 0) return undefined;
    const count = Number(buffer.subarray(1, headEnd).toString());
    let offset = headEnd + 2;
    const args = [];
    for (let i = 0; i < count; i += 1) {
      const lenEnd = buffer.indexOf("\r\n", offset);
      if (lenEnd < 0) return undefined;
      const length = Number(buffer.subarray(offset + 1, lenEnd).toString());
      const start = lenEnd + 2;
      if (buffer.length < start + length + 2) return undefined;
      args.push(buffer.subarray(start, start + length).toString());
      offset = start + length + 2;
    }
    return { args, consumed: offset };
  };
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    let buffer = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        const parsed = parseCommand(buffer);
        if (!parsed) break;
        buffer = buffer.subarray(parsed.consumed);
        const [command, ...rest] = parsed.args;
        commands.push(parsed.args);
        if (command === "AUTH") {
          const given = rest[rest.length - 1];
          socket.write(password && given !== password ? "-WRONGPASS invalid password\r\n" : "+OK\r\n");
        } else if (command === "SELECT") {
          socket.write("+OK\r\n");
        } else if (command === "GET") {
          const entry = store.get(rest[0]);
          socket.write(entry ? `$${String(entry.value).length}\r\n${entry.value}\r\n` : "$-1\r\n");
        } else if (command === "EVAL") {
          const [, , key, limitText, expiryText, floorText] = rest;
          const stored = store.get(key)?.value ?? 0;
          const current = Math.max(stored, Number(floorText));
          if (current >= Number(limitText)) {
            if (stored < current) store.set(key, { value: current, expiresAtMs: Number(expiryText) });
            socket.write(`:${-current}\r\n`);
          } else {
            store.set(key, { value: current + 1, expiresAtMs: Number(expiryText) });
            socket.write(`:${current + 1}\r\n`);
          }
        } else {
          socket.write("-ERR unknown command\r\n");
        }
      }
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({
      port: server.address().port,
      store,
      commands,
      close: () => new Promise((done) => {
        for (const socket of sockets) socket.destroy();
        server.close(done);
      }),
    }));
  });
}

test("real TCP transport: auth, floor seeding, limit block, expiry recorded", async () => {
  redis.resetRedisCircuitForTests();
  const fake = await startFakeRedis({ password: "s3cret" });
  try {
    const config = { host: "127.0.0.1", port: fake.port, username: "default", password: "s3cret", db: 2, tls: false };
    const bucket = "check-usage:2027-01-02:tcp-student";
    assert.equal(await redis.peekUsageRedis(bucket, { config }), 0);
    // Floor seeds a fresh Redis: 1 check was spent elsewhere.
    const first = await redis.consumeUsageRedis(bucket, { limit: 2, expiresAtMs: future(), floor: 1 }, { config });
    assert.deepEqual(first, { allowed: true, used: 2 });
    const blocked = await redis.consumeUsageRedis(bucket, { limit: 2, expiresAtMs: future() }, { config });
    assert.deepEqual(blocked, { allowed: false, used: 2 }); // no increment past the limit
    assert.equal(await redis.peekUsageRedis(bucket, { config }), 2);
    const entry = fake.store.get(redis.redisUsageKey(bucket));
    assert.equal(entry.value, 2);
    assert.ok(entry.expiresAtMs > Date.now());
    assert.ok(fake.commands.some((args) => args[0] === "AUTH" && args[1] === "default"));
    assert.ok(fake.commands.some((args) => args[0] === "SELECT" && args[1] === "2"));
    assert.ok(!JSON.stringify([...fake.store.keys()]).includes("tcp-student"));

    // Wrong password: unavailable, so the caller falls back.
    redis.resetRedisCircuitForTests();
    const bad = { ...config, password: "wrong" };
    assert.equal(await redis.peekUsageRedis(bucket, { config: bad }), undefined);
  } finally {
    redis.resetRedisCircuitForTests();
    await fake.close();
  }
});

test("daily allowance counts in Redis, then falls back without resetting", async () => {
  redis.resetRedisCircuitForTests();
  const fake = await startFakeRedis();
  const subject = `redis-api-${Date.now()}`;
  try {
    process.env.REDIS_URL = `redis://127.0.0.1:${fake.port}/0`;
    assert.equal(redis.isRedisConfigured(), true);
    const status = await (await statusRoute()).json();
    assert.deepEqual(status.redis, { configured: true, availability: "not_probed" });
    assert.ok(!JSON.stringify(status).includes(String(fake.port)));

    assert.equal((await api.peekCheckUsage(subject)).remaining, 20);
    assert.equal((await api.consumeCheckUsage(subject)).usage.used, 1);
    assert.equal((await api.consumeCheckUsage(subject)).usage.used, 2);
    assert.equal((await api.peekCheckUsage(subject)).remaining, 18);
    const stored = [...fake.store.values()];
    assert.equal(stored.length, 1);
    assert.equal(stored[0].value, 2);
    assert.ok(!JSON.stringify([...fake.store.keys()]).includes(subject));
  } finally {
    await fake.close();
  }
  // Redis is gone mid-day: the allowance must not reset to 20. The
  // memory mirror (and database, when configured) carries the count.
  redis.resetRedisCircuitForTests();
  try {
    assert.equal((await api.peekCheckUsage(subject)).used, 2);
    const next = await api.consumeCheckUsage(subject);
    assert.equal(next.allowed, true);
    assert.equal(next.usage.used, 3);
  } finally {
    delete process.env.REDIS_URL;
    redis.resetRedisCircuitForTests();
  }
  assert.equal(redis.isRedisConfigured(), false);
});
