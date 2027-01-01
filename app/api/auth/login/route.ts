import { z } from "zod";
import { errorResponse, rateLimit, readJson, tooMany } from "../../../../lib/api.ts";
import { startAccountSession, verifyPassword } from "../../../../lib/auth.ts";
import { findAccountByEmail } from "../../../../lib/db.ts";
const Body = z.object({ email: z.string().trim().toLowerCase().email().max(160), password: z.string().min(1).max(200) });
export async function POST(request: Request) {
  if (!(await rateLimit(request, "auth-login", 30))) return tooMany();
  const parsed = await readJson(request, Body); if ("response" in parsed) return parsed.response;
  const found = await findAccountByEmail(parsed.value.email);
  if (!found || !verifyPassword(parsed.value.password, found.passwordHash))
    return errorResponse(401, "invalid_login", "Email or password is wrong.");
  const { passwordHash: _drop, ...account } = found;
  const cookie = await startAccountSession(request, account.id);
  if (!cookie) return errorResponse(503, "unavailable", "Sign-in is not available right now.");
  return new Response(JSON.stringify({ account }), { headers: { "content-type": "application/json", "set-cookie": cookie } });
}
