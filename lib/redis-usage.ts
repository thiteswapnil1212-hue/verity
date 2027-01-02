import "server-only";

import { createHash } from "node:crypto";
import { connect as netConnect, type Socket } from "node:net";
import { connect as tlsConnect } from "node:tls";

/** Phase 3 Redis usage counter (branch `feature/mcp-server`).
 *
 * The daily check allowance (20 per student per Asia/Kolkata day) is
 * counted in Redis when `REDIS_URL` is configured: one atomic Lua
 * script checks the limit and increments, so two serverless instances
 * can never both spend the last check. The key expires at IST
 * midnight, so yesterday's counter cleans itself up.
 *
 * Redis is a fast counter, not the only record. Callers keep the
 * PostgreSQL counter as a write-through backup and reconcile with
 * `max(redis, database, memory)`, seeding Redis from that floor when
 * it comes back after an outage. If Redis is not configured, is
 * unreachable, times out, or answers nonsense, every helper here
 * returns `undefined` and the caller falls back to the exact
 * database/memory path that existed before this phase. Nothing
 * claims Redis counted a check when it did not.
 *
 * No new dependency: this speaks RESP directly over TCP/TLS, which
 * is all the two commands below need. The counter key is a hash of
 * the usage bucket, so a student identifier never sits in Redis.
 */

export type RedisConfig = {
  host: string;
  port: number;
  username?: string;
  password?: string;
  db: number;
  tls: boolean;
};

export type RedisReply = string | number | null | RedisReply[];

/** Sends one command and resolves with its reply. Injectable so
 *  tests can drive the counter without a Redis server. */
export type RedisTransport = (config: RedisConfig, args: readonly string[]) => Promise<RedisReply>;

export type RedisUsageOptions = {
  config?: RedisConfig;
  transport?: RedisTransport;
  timeoutMs?: number;
};

const DEFAULT_TIMEOUT_MS = 1000;
const CIRCUIT_COOLDOWN_MS = 30_000;

/** Parse `redis://` / `rediss://` URLs. Anything malformed returns
 *  undefined, which callers treat as "not configured" and fall back
 *  — a typo in the environment must never break verification. */
export function parseRedisUrl(raw: string | undefined): RedisConfig | undefined {
  if (!raw) return undefined;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  if (url.protocol !== "redis:" && url.protocol !== "rediss:") return undefined;
  const host = url.hostname;
  if (!host) return undefined;
  const port = url.port ? Number(url.port) : 6379;
  if (!Number.isInteger(port) || port < 1 || port > 65_535) return undefined;
  const dbText = url.pathname.replace(/^\//u, "");
  if (dbText !== "" && !/^\d+$/u.test(dbText)) return undefined;
  const db = dbText === "" ? 0 : Number(dbText);
  if (!Number.isInteger(db) || db < 0 || db > 1024) return undefined;
  const decode = (value: string): string | undefined => {
    if (!value) return undefined;
    try {
      return decodeURIComponent(value);
    } catch {
      return undefined;
    }
  };
  const username = decode(url.username);
  const password = decode(url.password);
  if ((url.username && username === undefined) || (url.password && password === undefined)) return undefined;
  return {
    host,
    port,
    ...(username ? { username } : {}),
    ...(password ? { password } : {}),
    db,
    tls: url.protocol === "rediss:",
  };
}

function envConfig(): RedisConfig | undefined {
  return parseRedisUrl(process.env.REDIS_URL);
}

/** True when REDIS_URL parses. Says nothing about reachability —
 *  the status route reports it exactly that way. */
export function isRedisConfigured(): boolean {
  return envConfig() !== undefined;
}

/** Hashed counter key: stable for one bucket, reveals nothing about
 *  the student or the day to anyone listing Redis keys. */
export function redisUsageKey(bucket: string): string {
  return `verity:usage:${createHash("sha256").update(bucket).digest("hex")}`;
}

/** Encode one command as a RESP array of bulk strings. */
export function encodeRedisCommand(args: readonly string[]): string {
  let out = `*${args.length}\r\n`;
  for (const arg of args) out += `$${Buffer.byteLength(arg)}\r\n${arg}\r\n`;
  return out;
}

/** Parse one RESP reply from the front of `buffer`. Returns
 *  undefined when the reply is incomplete (more bytes needed) and
 *  throws on a protocol error or a Redis error reply. */
export function parseRedisReply(buffer: Buffer): { reply: RedisReply; consumed: number } | undefined {
  if (buffer.length === 0) return undefined;
  const lineEnd = buffer.indexOf("\r\n");
  if (lineEnd < 0) return undefined;
  const type = String.fromCharCode(buffer[0]);
  const line = buffer.subarray(1, lineEnd).toString("utf8");
  const afterLine = lineEnd + 2;
  if (type === "+") return { reply: line, consumed: afterLine };
  if (type === "-") throw new Error(`Redis error: ${line}`);
  if (type === ":") {
    const value = Number(line);
    if (!Number.isInteger(value)) throw new Error("Redis protocol error: bad integer reply");
    return { reply: value, consumed: afterLine };
  }
  if (type === "$") {
    const length = Number(line);
    if (!Number.isInteger(length) || length < -1) throw new Error("Redis protocol error: bad bulk length");
    if (length === -1) return { reply: null, consumed: afterLine };
    if (buffer.length < afterLine + length + 2) return undefined;
    return { reply: buffer.subarray(afterLine, afterLine + length).toString("utf8"), consumed: afterLine + length + 2 };
  }
  if (type === "*") {
    const count = Number(line);
    if (!Number.isInteger(count) || count < -1) throw new Error("Redis protocol error: bad array length");
    if (count === -1) return { reply: null, consumed: afterLine };
    const items: RedisReply[] = [];
    let offset = afterLine;
    for (let i = 0; i < count; i += 1) {
      const parsed = parseRedisReply(buffer.subarray(offset));
      if (!parsed) return undefined;
      items.push(parsed.reply);
      offset += parsed.consumed;
    }
    return { reply: items, consumed: offset };
  }
  throw new Error(`Redis protocol error: unknown reply type ${type}`);
}

function timeoutFromEnv(): number {
  const parsed = Number(process.env.REDIS_TIMEOUT_MS);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_TIMEOUT_MS;
  return Math.min(5000, Math.max(100, Math.floor(parsed)));
}

/** One short-lived connection per command: AUTH/SELECT handshake
 *  (when configured) pipelined with the command itself, replies
 *  read in order, hard timeout so a dead Redis can never hang a
 *  verification. Serverless-friendly; no pool to leak. */
function tcpTransport(timeoutMs: number): RedisTransport {
  return (config, args) =>
    new Promise<RedisReply>((resolve, reject) => {
      const commands: string[][] = [];
      if (config.password) {
        commands.push(config.username ? ["AUTH", config.username, config.password] : ["AUTH", config.password]);
      }
      if (config.db !== 0) commands.push(["SELECT", String(config.db)]);
      commands.push([...args]);

      let socket: Socket;
      let settled = false;
      let received = Buffer.alloc(0);
      const replies: RedisReply[] = [];
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.destroy();
        if (error) reject(error);
        else resolve(replies[replies.length - 1]);
      };
      const timer = setTimeout(() => finish(new Error("Redis timed out")), timeoutMs);
      const onConnect = () => {
        socket.write(commands.map(encodeRedisCommand).join(""));
      };
      socket = config.tls
        ? tlsConnect({ host: config.host, port: config.port, servername: config.host }, onConnect)
        : netConnect({ host: config.host, port: config.port }, onConnect);
      socket.on("data", (chunk: Buffer) => {
        received = Buffer.concat([received, chunk]);
        try {
          while (replies.length < commands.length) {
            const parsed = parseRedisReply(received);
            if (!parsed) break;
            replies.push(parsed.reply);
            received = received.subarray(parsed.consumed);
          }
        } catch (error) {
          finish(error instanceof Error ? error : new Error("Redis protocol error"));
          return;
        }
        if (replies.length >= commands.length) finish();
      });
      socket.on("error", (error) => finish(error));
      socket.on("close", () => {
        if (!settled) finish(new Error("Redis connection closed before replying"));
      });
    });
}

// After a failure, skip Redis for a short cooldown so an outage adds
// one timeout per half minute, not one per request. Keyed by target
// so a config change is never blocked by an old failure.
const circuitOpenUntil = new Map<string, number>();

/** Test hook: forget circuit-breaker state between cases. */
export function resetRedisCircuitForTests(): void {
  circuitOpenUntil.clear();
}

async function send(args: readonly string[], options: RedisUsageOptions): Promise<RedisReply | undefined> {
  const config = options.config ?? envConfig();
  if (!config) return undefined;
  const circuitKey = `${config.host}:${config.port}:${config.db}`;
  if ((circuitOpenUntil.get(circuitKey) ?? 0) > Date.now()) return undefined;
  const transport = options.transport ?? tcpTransport(options.timeoutMs ?? timeoutFromEnv());
  try {
    const reply = await transport(config, args);
    circuitOpenUntil.delete(circuitKey);
    return reply;
  } catch {
    circuitOpenUntil.set(circuitKey, Date.now() + CIRCUIT_COOLDOWN_MS);
    return undefined;
  }
}

function toCount(reply: RedisReply | undefined): number | undefined {
  if (reply === undefined) return undefined;
  if (reply === null) return 0;
  const value = typeof reply === "number" ? reply : typeof reply === "string" && /^-?\d+$/u.test(reply) ? Number(reply) : Number.NaN;
  return Number.isInteger(value) && value >= 0 ? value : undefined;
}

/** Read today's count without consuming. Undefined when Redis is
 *  not configured, unreachable, or answers nonsense — the caller
 *  then uses the database/memory count. A missing key is a real 0. */
export async function peekUsageRedis(bucket: string, options: RedisUsageOptions = {}): Promise<number | undefined> {
  if (!bucket) return undefined;
  return toCount(await send(["GET", redisUsageKey(bucket)], options));
}

/** Atomic check-and-increment. `floor` is the highest count the
 *  caller already knows from the database/memory backup: if Redis
 *  was down while checks were spent elsewhere, the script seeds
 *  itself from the floor instead of handing those checks back.
 *  Blocked attempts do not increment. The key always carries the
 *  IST-midnight expiry, so counters delete themselves. */
export const CONSUME_USAGE_SCRIPT = `
local stored = tonumber(redis.call('GET', KEYS[1]) or '0')
local current = math.max(stored, tonumber(ARGV[3]))
if current >= tonumber(ARGV[1]) then
  if stored < current then
    redis.call('SET', KEYS[1], current)
    redis.call('PEXPIREAT', KEYS[1], ARGV[2])
  end
  return -current
end
local used = current + 1
redis.call('SET', KEYS[1], used)
redis.call('PEXPIREAT', KEYS[1], ARGV[2])
return used
`.trim();

export async function consumeUsageRedis(
  bucket: string,
  input: { limit: number; expiresAtMs: number; floor?: number },
  options: RedisUsageOptions = {},
): Promise<{ allowed: boolean; used: number } | undefined> {
  if (!bucket || !Number.isInteger(input.limit) || input.limit < 1) return undefined;
  if (!Number.isFinite(input.expiresAtMs) || input.expiresAtMs <= Date.now()) return undefined;
  const floor = Number.isInteger(input.floor) && (input.floor ?? 0) > 0 ? (input.floor as number) : 0;
  const reply = await send(
    ["EVAL", CONSUME_USAGE_SCRIPT, "1", redisUsageKey(bucket), String(input.limit), String(Math.floor(input.expiresAtMs)), String(floor)],
    options,
  );
  if (typeof reply !== "number" || !Number.isInteger(reply) || reply === 0) return undefined;
  return reply > 0 ? { allowed: true, used: reply } : { allowed: false, used: -reply };
}
