import { endAccountSession } from "../../../../lib/auth.ts";
export async function POST(request: Request) {
  return new Response(JSON.stringify({ signedOut: true }), { headers: { "content-type": "application/json", "set-cookie": await endAccountSession(request) } });
}
