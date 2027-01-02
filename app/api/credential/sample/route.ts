import { auth, errorResponse, json, seedDemoCredential } from "../../../../lib/api.ts";
import { encodeCredentialToken } from "../../../../lib/credential.ts";
import { recordCredential } from "../../../../lib/db.ts";

// A clearly labelled sample card so an employer with no share link yet
// can see exactly what a genuine check looks like. Name stays hidden.
// With ?edited=1 the same sample card comes back with its work score
// raised after sealing — the seal no longer matches, so verification
// must report it as changed, not as "not found".
export async function GET(request: Request): Promise<Response> {
  if (!auth(request, "verifier")) return errorResponse(401, "unauthorized", "Verifier authorization required.");
  const credential = await seedDemoCredential();
  if (!credential) return errorResponse(503, "sample_unavailable", "The sample card is not available right now.");
  await recordCredential(credential, "student-demo", "Sample student");
  if (new URL(request.url).searchParams.get("edited") === "1") {
    const edited = { ...credential, workScore: 0.99 };
    return json({ synthetic: true, edited: true, credentialId: await encodeCredentialToken(edited) });
  }
  return json({ synthetic: true, credentialId: credential.id });
}
