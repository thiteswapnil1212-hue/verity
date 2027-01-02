import assert from "node:assert/strict";
import test from "node:test";
import { POST as startVerification, setVerificationRunnerForTest } from "../app/api/verification/start/route.ts";
import { POST as startChallenge } from "../app/api/challenge/start/route.ts";
import { POST as submitChallenge, setVerificationResumerForTest } from "../app/api/challenge/submit/route.ts";
import { GET as verifyCredential } from "../app/api/credential/verify/route.ts";
import { POST as createGrant } from "../app/api/disclosure/grant/route.ts";
import { POST as revokeGrant } from "../app/api/disclosure/revoke/route.ts";
import { GET as reviewQueue, POST as reviewQueuePost } from "../app/api/review/queue/route.ts";
import { POST as reviewDecision } from "../app/api/review/decide/route.ts";
import { GET as metrics } from "../app/api/metrics/route.ts";
import { GET as sampleCard } from "../app/api/credential/sample/route.ts";
import { GET as trace } from "../app/api/trace/route.ts";
import { GET as status } from "../app/api/status/route.ts";
import { DAILY_CHECK_LIMIT, apiState, auth as roleAuth, consumeCheckUsage, makeDemoSession, makeReviewCaseToken, peekCheckUsage, seedDemoCredential } from "../lib/api.ts";
import { GET as usageRoute } from "../app/api/usage/route.ts";
import { validateCitations, validateEvidenceReferences } from "../lib/rag.ts";

process.env.VERITY_STUDENT_TOKEN = "test-student-token";
process.env.VERITY_REVIEWER_TOKEN = "test-reviewer-token";
process.env.VERITY_VERIFIER_TOKEN = "test-verifier-token";
process.env.VERITY_SIGNING_SECRET = "test-secret-which-is-longer-than-32-characters";
const fetchQueueWithTokens = async (caseTokens) => (await reviewQueuePost(request("/api/review/queue", "POST", { caseTokens }, process.env.VERITY_REVIEWER_TOKEN))).json();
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
  apiState.verifications.set("api-replay", { id: "api-replay", subject: "student-demo", persona: "synthetic", displayName: "Synthetic replay persona", outcome: "challenge_required", trace: [], reasons: [], evidenceReferences: [] });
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
  const grant = await createGrant(request("/api/disclosure/grant", "POST", { credentialId: credential.id, verifierId: "viewer-1", expiresAt: new Date(Date.now() + 86400000).toISOString() }, process.env.VERITY_STUDENT_TOKEN));
  assert.equal(grant.status, 200);
  const disclosed = await verifyCredential(new Request(`http://localhost/api/credential/verify?credentialId=${credential.id}&discloseIdentity=true&verifierId=viewer-1`, { headers: auth(process.env.VERITY_VERIFIER_TOKEN) }));
  assert.equal((await disclosed.json()).identity.displayName, "Sample student (example)");
});

test("tampered credential fails API verification", async () => {
  const credential = await seedDemoCredential();
  assert.ok(credential);
  apiState.credentials.set(credential.id, { ...credential, skill: "tampered" });
  const response = await verifyCredential(new Request(`http://localhost/api/credential/verify?credentialId=${credential.id}`, { headers: auth(process.env.VERITY_VERIFIER_TOKEN) }));
  assert.equal((await response.json()).valid, false);
  apiState.credentials.set(credential.id, credential);
});

test("metrics are explicitly synthetic and public", async () => {
  const response = await metrics(request("/api/metrics", "GET"));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.synthetic, true);
  assert.equal(data.cases, 300);
  const confusion = data.confusion;
  assert.equal(confusion.truePositives + confusion.falsePositives + confusion.trueNegatives + confusion.falseNegatives, 300);
  assert.equal(Object.keys(data.byLabel).length, 10);
  assert.ok(Object.values(data.byLabel).every((entry) => entry.cases === 30));
  // Honest measured values on the synthetic set; subtle manipulation is
  // missed and unusual genuine work is flagged, so neither rate is 100%.
  assert.ok(data.precision > 0.9 && data.precision < 1);
  assert.ok(data.recall > 0.6 && data.recall < 1);
  assert.ok(data.falsePositiveRate > 0 && data.falsePositiveRate < 0.1);
  assert.ok(data.humanReviewRate > 0.3 && data.humanReviewRate < 0.45);
  assert.equal(data.verificationTime.measured, true);
  assert.ok(data.fieldsNeverDisclosedInBlindVerify.includes("college"));
  assert.ok(data.fieldsDisclosedInBlindVerify.includes("skill"));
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
  const started = await startVerification(request("/api/verification/start", "POST", { personaId: "sample-a", consent: true, displayName: "Test Student" }, process.env.VERITY_STUDENT_TOKEN));
  const startBody = await started.json();
  assert.equal(startBody.outcome, "challenge_required");
  assert.ok(startBody.traceId && startBody.challenge.token);
  const submitted = await submitChallenge(request("/api/challenge/submit", "POST", { token: startBody.challenge.token, verificationId: startBody.verificationId, submission: { operation: "sum_values_above_threshold", threshold: 0, explanation: "positive zero empty negative" } }, process.env.VERITY_STUDENT_TOKEN));
  const final = await submitted.json();
  assert.equal(final.finalDecision, "issue");
  assert.ok(final.credential.id && final.credential.signature);
  assert.equal(apiState.credentials.has(final.credential.credentialId), true);
  // Stateless: employer verify works even with server memory wiped.
  apiState.credentials.clear(); apiState.identities.clear(); apiState.grants.clear();
  const blind = await verifyCredential(new Request(`http://localhost/api/credential/verify?credentialId=${encodeURIComponent(final.credential.id)}`, { headers: auth(process.env.VERIFIER_TOKEN ?? process.env.VERITY_VERIFIER_TOKEN) }));
  const blindBody = await blind.json();
  assert.equal(blindBody.valid, true);
  assert.equal("identity" in blindBody, false);
  // Live-challenge parameter reflects the real score, not 0%.
  const live = final.metrics.skillEvidence.parameters.find((entry) => entry.parameter === "live_challenge");
  assert.ok(live.score > 0);
});

test("scripted API persona reaches human review without challenge issuance", async () => {
  setVerificationRunnerForTest(async () => ({ outcome: "human_review", trace: [], evidenceConfidence: 0.5, integrityRisk: "high" }));
  const response = await startVerification(request("/api/verification/start", "POST", { personaId: "sample-c", consent: true }, process.env.VERITY_STUDENT_TOKEN));
  const result = await response.json();
  assert.equal(result.outcome, "human_review");
  assert.equal(result.challenge, undefined);
});

test("challenge retry returns a new attempt and issues no credential", async () => {
  setVerificationRunnerForTest(async (_input, id) => ({ outcome: null, trace: [], evidenceConfidence: 0.9, integrityRisk: "low", __interrupt__: [{ value: { kind: "challenge_required", verificationId: id } }] }));
  let resumeCalls = 0;
  setVerificationResumerForTest(async () => {
    resumeCalls += 1;
    if (resumeCalls === 1) return { outcome: null, trace: [], evidenceConfidence: 0.9, integrityRisk: "low", __interrupt__: [{ value: { kind: "challenge_required" } }] };
    return { outcome: "issue", trace: [], evidenceConfidence: 0.9, integrityRisk: "low" };
  });
  const started = await startVerification(request("/api/verification/start", "POST", { personaId: "sample-a", consent: true, displayName: "Test Student" }, process.env.VERITY_STUDENT_TOKEN));
  const startBody = await started.json();
  const first = await submitChallenge(request("/api/challenge/submit", "POST", { token: startBody.challenge.token, verificationId: startBody.verificationId, submission: { operation: "sum_values_above_threshold", threshold: 0, explanation: "positive zero empty negative" } }, process.env.VERITY_STUDENT_TOKEN));
  const firstBody = await first.json();
  assert.equal(firstBody.finalDecision, "challenge_required");
  assert.equal(firstBody.credential, undefined);
  assert.ok(firstBody.challenge.token);
  assert.notEqual(firstBody.challenge.challengeId, startBody.challenge.challengeId);
  const second = await submitChallenge(request("/api/challenge/submit", "POST", { token: firstBody.challenge.token, verificationId: startBody.verificationId, submission: { operation: firstBody.challenge.operation, lower: 0, upper: 5, explanation: "lower upper inclusive empty clamp" } }, process.env.VERITY_STUDENT_TOKEN));
  const secondBody = await second.json();
  assert.equal(secondBody.finalDecision, "issue");
  assert.ok(secondBody.credential.id);
  // Issued credential identity can be disclosed by its owner.
  const grant = await createGrant(request("/api/disclosure/grant", "POST", { credentialId: secondBody.credential.id, verifierId: "viewer-2", expiresAt: new Date(Date.now() + 86400000).toISOString(), identityToken: secondBody.credential.identityToken }, process.env.VERITY_STUDENT_TOKEN));
  assert.equal(grant.status, 200);
  const grantBody = await grant.json();
  assert.ok(grantBody.disclosureToken);
  apiState.credentials.clear(); apiState.identities.clear();
  const disclosed = await verifyCredential(new Request(`http://localhost/api/credential/verify?credentialId=${encodeURIComponent(secondBody.credential.id)}&discloseIdentity=true&verifierId=viewer-2&disclosureToken=${encodeURIComponent(grantBody.disclosureToken)}`, { headers: auth(process.env.VERITY_VERIFIER_TOKEN) }));
  const disclosedBody = await disclosed.json();
  assert.equal(disclosedBody.synthetic, true);
  assert.ok(disclosedBody.summaries.en.proves.length > 0);
  assert.ok(disclosedBody.summaries.hi.doesNotProve.length > 0);
  assert.ok(disclosedBody.fieldsDisclosed.includes("identity.displayName"));
  assert.ok(disclosedBody.identity.displayName === "Sample student (example)");
});

test("reviewer queue has seeded synthetic cases and signed case tokens decide statelessly", async () => {
  const queueResponse = await reviewQueue(request("/api/review/queue", "GET", undefined, process.env.VERITY_REVIEWER_TOKEN));
  const queueBody = await queueResponse.json();
  assert.ok(queueBody.cases.length >= 2);
  assert.ok(queueBody.cases.every((entry) => entry.caseToken && entry.synthetic));
  const seeded = queueBody.cases.find((entry) => entry.seeded);
  assert.ok(seeded);
  apiState.verifications.clear();
  const decided = await reviewDecision(request("/api/review/decide", "POST", { verificationId: seeded.verificationId, decision: "issue_with_limitations", caseToken: seeded.caseToken }, process.env.VERITY_REVIEWER_TOKEN));
  const decidedBody = await decided.json();
  assert.equal(decidedBody.outcome, "issue_with_limitations");
  assert.ok(decidedBody.credential.id.includes("."));
});

test("scripted run returns a signed review case token for the queue", async () => {
  setVerificationRunnerForTest(async () => ({ outcome: "human_review", trace: [], evidenceConfidence: 0.5, integrityRisk: "moderate" }));
  const response = await startVerification(request("/api/verification/start", "POST", { personaId: "sample-c", consent: true }, process.env.VERITY_STUDENT_TOKEN));
  const result = await response.json();
  assert.ok(result.reviewCaseToken);
  const queueResponse = await fetchQueueWithTokens([result.reviewCaseToken]);
  assert.ok(queueResponse.cases.some((entry) => entry.verificationId === result.verificationId));
});

test("demo sessions authorize student and employer but never reviewer", async () => {
  const student = makeDemoSession("student");
  const verifier = makeDemoSession("verifier");
  assert.ok(student && verifier);
  assert.ok(roleAuth(request("/api/verification/start", "POST", {}, student), "student")?.startsWith("student-"));
  assert.ok(roleAuth(request("/api/credential/verify", "GET", undefined, verifier), "verifier")?.startsWith("verifier-"));
  assert.equal(roleAuth(request("/api/review/queue", "GET", undefined, student), "reviewer"), undefined);
  assert.equal(roleAuth(request("/api/verification/start", "POST", {}, verifier), "student"), undefined);
  assert.equal(roleAuth(request("/api/verification/start", "POST", {}, student + "x"), "student"), undefined);
});

test("name revoke is enforced: old signed disclosure token stops revealing", async () => {
  const credential = await seedDemoCredential();
  apiState.credentials.set(credential.id, credential);
  apiState.credentialOwners.set(credential.id, "student-demo");
  apiState.identities.set(credential.pseudonymousSubject, { pseudonymousSubject: credential.pseudonymousSubject, displayName: "Aarav Sharma (sample)" });
  const grant = await createGrant(request("/api/disclosure/grant", "POST", { credentialId: credential.id, verifierId: "viewer-revoke", expiresAt: new Date(Date.now() + 86400000).toISOString() }, process.env.VERITY_STUDENT_TOKEN));
  assert.equal(grant.status, 200);
  const { disclosureToken } = await grant.json();
  const url = `http://localhost/api/credential/verify?credentialId=${credential.id}&discloseIdentity=true&verifierId=viewer-revoke&disclosureToken=${encodeURIComponent(disclosureToken)}`;
  const before = await (await verifyCredential(new Request(url, { headers: auth(process.env.VERITY_VERIFIER_TOKEN) }))).json();
  assert.equal(before.identity.displayName, "Aarav Sharma (sample)");
  const revoked = await revokeGrant(request("/api/disclosure/revoke", "POST", { credentialId: credential.id }, process.env.VERITY_STUDENT_TOKEN));
  assert.equal(revoked.status, 200);
  const after = await (await verifyCredential(new Request(url, { headers: auth(process.env.VERITY_VERIFIER_TOKEN) }))).json();
  assert.equal("identity" in after, false);
  // Even with in-memory grants wiped (fresh instance), token alone hides.
  apiState.grants.clear();
  const fresh = await (await verifyCredential(new Request(url, { headers: auth(process.env.VERITY_VERIFIER_TOKEN) }))).json();
  assert.equal("identity" in fresh, false);
});

test("reviewer-issued card is owned by the case student, never student-demo", async () => {
  const caseToken = await makeReviewCaseToken({ verificationId: "case-owner-1", personaId: "sample-c", displayName: "Owner Student", subject: "acct-owner-1", reasons: [], evidenceReferences: [], synthetic: true });
  const decided = await reviewDecision(request("/api/review/decide", "POST", { verificationId: "case-owner-1", decision: "issue_with_limitations", caseToken }, process.env.VERITY_REVIEWER_TOKEN));
  assert.equal(decided.status, 200);
  const body = await decided.json();
  assert.equal(apiState.credentialOwners.get(body.credential.credentialId), "acct-owner-1");
  const blind = await (await verifyCredential(new Request(`http://localhost/api/credential/verify?credentialId=${encodeURIComponent(body.credential.id)}`, { headers: auth(process.env.VERITY_VERIFIER_TOKEN) }))).json();
  assert.equal(blind.credential.pseudonymousSubject, "acct-owner-1");
});

test("reviewer cannot issue when the case owner is unknown", async () => {
  const caseToken = await makeReviewCaseToken({ verificationId: "case-owner-unknown", personaId: "sample-c", displayName: "No Owner", reasons: [], evidenceReferences: [], synthetic: true });
  const decided = await reviewDecision(request("/api/review/decide", "POST", { verificationId: "case-owner-unknown", decision: "issue_with_limitations", caseToken }, process.env.VERITY_REVIEWER_TOKEN));
  assert.equal(decided.status, 409);
});

test("trace is owner-only for students", async () => {
  apiState.verifications.set("trace-own", { id: "trace-own", subject: "student-demo", persona: "sample-a", displayName: "T", outcome: "human_review", trace: [], reasons: [], evidenceReferences: [] });
  const own = await trace(new Request("http://localhost/api/trace?verificationId=trace-own", { headers: auth(process.env.VERITY_STUDENT_TOKEN) }));
  assert.equal(own.status, 200);
  const demo = makeDemoSession("student");
  const other = await trace(new Request("http://localhost/api/trace?verificationId=trace-own", { headers: auth(demo) }));
  assert.equal(other.status, 404);
});

test("RAG citations are validated against the retrieved pack", () => {
  const pack = "[E1] (code) repo/a.ts — A\nexcerpt\n---\n[E2] (commit) repo — B\nexcerpt";
  assert.equal(validateCitations("Real [E1] and [E2], invented [E9] and [E0].", pack), "Real [E1] and [E2], invented and .");
  assert.deepEqual(validateEvidenceReferences(["[E1]", "E7", "activity:x"], pack), ["[E1]", "activity:x"]);
  assert.equal(validateCitations("No pack [E1].", undefined), "No pack .");
});

test("daily check usage shows 20 and enforces the same limit", async () => {
  assert.equal(DAILY_CHECK_LIMIT, 20);
  const subject = `usage-test-${Date.now()}`;
  const before = await peekCheckUsage(subject);
  assert.deepEqual([before.limit, before.used, before.remaining], [20, 0, 20]);
  // Peeking never consumes.
  assert.equal((await peekCheckUsage(subject)).remaining, 20);
  for (let i = 1; i <= 20; i += 1) {
    const { allowed, usage } = await consumeCheckUsage(subject);
    assert.equal(allowed, true);
    assert.equal(usage.remaining, 20 - i);
  }
  const blocked = await consumeCheckUsage(subject);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.usage.remaining, 0);
  // The usage endpoint is student-only and read-only.
  const unauth = await usageRoute(new Request("http://localhost/api/usage"));
  assert.equal(unauth.status, 401);
  const ok = await usageRoute(new Request("http://localhost/api/usage", { headers: auth(process.env.VERITY_STUDENT_TOKEN) }));
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.usage.limit, 20);
  assert.equal(body.usage.remaining, 20 - body.usage.used);
});

test("edited sample card breaks the seal, distinct from not found", async () => {
  const sample = await (await sampleCard(request("/api/credential/sample?edited=1", "GET", undefined, process.env.VERITY_VERIFIER_TOKEN))).json();
  assert.equal(sample.edited, true);
  const checked = await (await verifyCredential(new Request(`http://localhost/api/credential/verify?credentialId=${encodeURIComponent(sample.credentialId)}`, { headers: auth(process.env.VERITY_VERIFIER_TOKEN) }))).json();
  assert.equal(checked.valid, false);
  assert.equal(checked.reason, "signature_mismatch");
  assert.equal(checked.credential.workScore, 0.99);
  assert.equal(checked.credential.confidence.score, 0.88);
  const missing = await verifyCredential(new Request("http://localhost/api/credential/verify?credentialId=nope", { headers: auth(process.env.VERITY_VERIFIER_TOKEN) }));
  assert.equal(missing.status, 404);
});
