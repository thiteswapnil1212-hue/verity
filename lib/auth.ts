import "server-only";
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { createAccountSession, deleteAccountSession, findSessionAccount, type Account } from "./db.ts";

// Real accounts: email + scrypt-hashed password, opaque session token in an
// httpOnly cookie, only the token hash stored in Neon.
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  return `scrypt:${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}
export function verifyPassword(password: string, stored: string): boolean {
  const [, salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = scryptSync(password, salt, 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
export const SESSION_COOKIE = "verity_session";
export function sessionTokenFrom(request: Request): string | undefined {
  const cookie = request.headers.get("cookie") ?? "";
  return cookie.split(";").map((c) => c.trim()).find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1) || undefined;
}
export async function accountFromRequest(request: Request): Promise<Account | undefined> {
  const token = sessionTokenFrom(request);
  return token ? findSessionAccount(tokenHash(token)) : undefined;
}
export async function startAccountSession(request: Request, userId: string): Promise<string | undefined> {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + 30 * 86_400_000);
  if (!(await createAccountSession(tokenHash(token), userId, expires.toISOString()))) return undefined;
  const secure = new URL(request.url).protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";
  return `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${30 * 86_400}${secure ? "; Secure" : ""}`;
}
export async function endAccountSession(request: Request): Promise<string> {
  const token = sessionTokenFrom(request);
  if (token) await deleteAccountSession(tokenHash(token));
  return `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}
