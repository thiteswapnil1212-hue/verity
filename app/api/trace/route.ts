import { z } from "zod";
import { apiState, auth, errorResponse, json } from "../../../lib/api.ts";
import { accountFromRequest } from "../../../lib/auth.ts";
export async function GET(request: Request): Promise<Response> {
  const account = await accountFromRequest(request);
  const studentSubject = account?.role === "student" ? account.id : auth(request, "student");
  const role = studentSubject ? "student" : auth(request, "reviewer") ? "reviewer" : undefined;
  if (!role) return errorResponse(401, "unauthorized", "Authorization required.");
  const parsed = z.object({ verificationId: z.string().min(1) }).safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return errorResponse(400, "invalid_input", "Verification id is required.");
  const row = apiState.verifications.get(parsed.data.verificationId); if (!row) return errorResponse(404, "not_found", "Verification not found.");
  if (role === "student" && row.subject !== studentSubject) return errorResponse(404, "not_found", "Verification not found.");
  return json({ trace: row.trace });
}
