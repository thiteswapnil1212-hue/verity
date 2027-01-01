import { auth, errorResponse, json, seedDemoCredential } from "../../../../lib/api.ts";
import { recordCredential } from "../../../../lib/db.ts";

// A clearly labelled sample card so an employer with no share link yet
// can see exactly what a genuine check looks like. Name stays hidden.
export async function GET(request: Request): Promise<Response> {
  if (!auth(request, "verifier")) return errorResponse(401, "unauthorized", "Verifier authorization required.");
  const credential = await seedDemoCredential();
  if (!credential) return errorResponse(503, "sample_unavailable", "The sample card is not available right now.");
  await recordCredential(credential, "student-demo", "Sample student");
  return json({ synthetic: true, credentialId: credential.id });
}
