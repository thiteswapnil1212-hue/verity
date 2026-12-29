import assert from "node:assert/strict";
import test from "node:test";
import { POST as startVerification, setVerificationRunnerForTest } from "../app/api/verification/start/route.ts";
import { POST as startChallenge } from "../app/api/challenge/start/route.ts";
import { POST as submitChallenge, setVerificationResumerForTest } from "../app/api/challenge/submit/route.ts";
import { GET as verifyCredential } from "../app/api/credential/verify/route.ts";
import { POST as createGrant } from "../app/api/disclosure/grant/route.ts";
import { GET as reviewQueue } from "../app/api/review/queue/route.ts";
import { POST as reviewDecision } from "../app/api/review/decide/route.ts";
import { GET as metrics } from "../app/api/metrics/route.ts";
import { GET as trace } from "../app/api/trace/route.ts";
import { GET as status } from "../app/api/status/route.ts";
import { apiState, seedDemoCredential } from "../lib/api.ts";

process.env.VERITY_STUDENT_TOKEN = "test-student-token";
process.env.VERITY_REVIEWER_TOKEN = "test-reviewer-token";
process.env.VERITY_VERIFIER_TOKEN = "test-verifier-token";
process.env.VERITY_SIGNING_SECRET = "test-secret-which-is-longer-than-32-characters";
const auth = (token) => ({ authorization: `Bearer ${token}` });
const request = (url, method, body, token) => new Request(`http://localhost${url}`, { method, headers: { ...auth(token), "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

test("malformed verification input is rejected with consistent error shape", async () => {
  const response = await startVerification(request("/api/verification/start", "POST", "bad", process.env.VERITY_STUDENT_TOKEN));
  assert.equal(response.status, 400);
  assert.ok((await response.json()).error.code);
});

test("student cannot call reviewer endpoints", async () => {
  const response = await reviewQueue(request("/api/review/queue", "GET", undefined, process.env.VERITY_STUDENT_TOKEN));
  assert.equal(response.status, 403);
});

test("challenge attempts are single-use and replay is rejected", async () => {
  apiState.verifications.set("api-replay", { id: "api-replay", subject: "student-demo", persona: "synthetic", outcome: "issue", trace: [], reasons: [], evidenceReferences: [] });
  const started = await startChallenge(request("/api/challenge/start", "POST", { challengeId: "bounded-positive-sum-v1", verificationId: "api-replay" }, process.env.VERITY_STUDENT_TOKEN));
  const attempt = await started.json();
  const body = { token: attempt.token, verificationId: "api-replay", submission: { operation: "sum_values_above_threshold", threshold: 0, explanation: "positive zero empty negative" } };
  assert.equal((await submitChallenge(request("/api/challenge/submit", "POST", body, process.env.VERITY_STUDENT_TOKEN))).status, 200);
  assert.equal((await submitChallenge(request("/api/challenge/submit", "POST", body, process.env.VERITY_STUDENT_TOKEN))).status, 400);
});

test("blind credential verify omits identity; valid grant enables identity disclosure", async () => {
  const credential = await seedDemoCredential();
  assert.ok(credential);
  const blind = await verifyCredential(new Request(`http://localhost/api/credential/verify?credentialId=${credential.id}`, { headers: auth(process.env.VERITY_VERIFIER_TOKEN) }));
  assert.equal("identity" in await blind.json(), false);
  const grant = await createGrant(request("/api/disclosure/grant", "POST", { verifierId: "viewer-1", expiresAt: "2030-01-01T00:00:00.000Z" }, process.env.VERITY_STUDENT_TOKEN));
  assert.equal(grant.status, 200);
  const disclosed = await verifyCredential(new Request(`http://localhost/api/credential/verify?credentialId=${credential.id}&discloseIdentity=true&verifierId=viewer-1`, { headers: auth(process.env.VERITY_VERIFIER_TOKEN) }));
  assert.equal((await disclosed.json()).identity.displayName, "Synthetic Genuine Persona");
});

test("tampered credential fails API verification", async () => {
  const credential = await seedDemoCredential();
  assert.ok(credential);
  apiState.credentials.set(credential.id, { ...credential, skill: "tampered" });
  const response = await verifyCredential(new Request(`http://localhost/api/credential/verify?credentialId=${credential.id}`, { headers: auth(process.env.VERITY_VERIFIER_TOKEN) }));
  assert.equal((await response.json()).valid, false);
  apiState.credentials.set(credential.id, credential);
});

test("metrics are explicitly synthetic and reviewer protected", async () => {
  const forbidden = await metrics(request("/api/metrics", "GET", undefined, process.env.VERITY_STUDENT_TOKEN));
  assert.equal(forbidden.status, 403);
  const response = await metrics(request("/api/metrics", "GET", undefined, process.env.VERITY_REVIEWER_TOKEN));
  const data = await response.json();
  assert.equal(data.synthetic, true);
  assert.equal(data.cases, 60);
});

test("status and trace endpoints respond without exposing key material", async () => {
  const state = await (await status()).json();
  assert.equal(state.service, "verity");
  assert.equal(JSON.stringify(state).includes(process.env.VERITY_SIGNING_SECRET), false);
  const missing = await trace(new Request("http://localhost/api/trace?verificationId=missing", { headers: auth(process.env.VERITY_STUDENT_TOKEN) }));
  assert.equal(missing.status, 404);
});

test("review decision requires reviewer authorization", async () => {
  const response = await reviewDecision(request("/api/review/decide", "POST", { verificationId: "missing", decision: "continue_review" }, process.env.VERITY_STUDENT_TOKEN));
  assert.equal(response.status, 403);
});

test("genuine API flow resumes Captain after challenge and returns signed credential", async () => {
  setVerificationRunnerForTest(async (_input, id) => ({ outcome: null, trace: [], evidenceConfidence: 0.9, integrityRisk: "low", __interrupt__: [{ value: { kind: "challenge_required", verificationId: id } }] }));
  setVerificationResumerForTest(async () => ({ outcome: "issue", trace: [{ id: "trace-final", occurredAt: new Date().toISOString(), actor: "assessment", event: "issue", details: {} }], evidenceConfidence: 0.9, integrityRisk: "low" }));
  const started = await startVerification(request("/api/verification/start", "POST", { personaId: "persona-genuine" }, process.env.VERITY_STUDENT_TOKEN));
  const startBody = await started.json();
  assert.equal(startBody.outcome, "challenge_required");
  assert.ok(startBody.traceId && startBody.challenge.token);
  const submitted = await submitChallenge(request("/api/challenge/submit", "POST", { token: startBody.challenge.token, verificationId: startBody.verificationId, submission: { operation: "sum_values_above_threshold", threshold: 0, explanation: "positive zero empty negative" } }, process.env.VERITY_STUDENT_TOKEN));
  const final = await submitted.json();
  assert.equal(final.finalDecision, "issue");
  assert.ok(final.credential.id && final.credential.signature);
  assert.equal(apiState.credentials.has(final.credential.id), true);
});

test("scripted API persona reaches human review without challenge issuance", async () => {
  setVerificationRunnerForTest(async () => ({ outcome: "human_review", trace: [], evidenceConfidence: 0.5, integrityRisk: "high" }));
  const response = await startVerification(request("/api/verification/start", "POST", { personaId: "persona-scripted" }, process.env.VERITY_STUDENT_TOKEN));
  const result = await response.json();
  assert.equal(result.outcome, "human_review");
  assert.equal(result.challenge, undefined);
});
