import { z } from "zod";
import { errorResponse, json, rateLimit, readJson, tooMany } from "../../../../lib/api.ts";
import { hashPassword, startAccountSession } from "../../../../lib/auth.ts";
import { createAccount, isDatabaseConfigured } from "../../../../lib/db.ts";
const Body = z.object({ email: z.string().trim().toLowerCase().email().max(160), password: z.string().min(8).max(200),
  role: z.enum(["student", "recruiter"]), name: z.string().trim().min(1).max(60), company: z.string().trim().max(80).optional() });
export async function POST(request: Request) {
  if (!(await rateLimit(request, "auth-register", 20))) return tooMany();
  if (!isDatabaseConfigured()) return errorResponse(503, "unavailable", "Accounts need the database. Please try again later.");
  const parsed = await readJson(request, Body); if ("response" in parsed) return parsed.response;
  const v = parsed.value;
  const account = await createAccount({ id: `user-${crypto.randomUUID()}`, email: v.email, passwordHash: hashPassword(v.password), role: v.role, displayName: v.name, company: v.company });
  if (account === "exists") return errorResponse(409, "exists", "An account with this email already exists. Please sign in.");
  if (!account) return errorResponse(503, "unavailable", "We could not create your account. Please try again.");
  const cookie = await startAccountSession(request, account.id);
  if (!cookie) return errorResponse(503, "unavailable", "Account created, but sign-in failed. Please sign in.");
  return new Response(JSON.stringify({ account }), { status: 201, headers: { "content-type": "application/json", "set-cookie": cookie } });
}
