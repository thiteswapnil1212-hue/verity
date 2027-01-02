import { auth, errorResponse, json, peekCheckUsage } from "../../../lib/api.ts";
import { accountFromRequest } from "../../../lib/auth.ts";

// Today's check allowance for the signed-in student, read-only: opening
// this never consumes a check. The start route enforces the same count.
export async function GET(request: Request): Promise<Response> {
  const account = await accountFromRequest(request);
  const subject = account?.role === "student" ? account.id : auth(request, "student");
  if (!subject) return errorResponse(401, "unauthorized", "Student authorization required.");
  return json({ usage: await peekCheckUsage(subject) });
}
