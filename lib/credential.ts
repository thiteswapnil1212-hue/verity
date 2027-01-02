import "server-only";

import {
  CredentialSchema,
  IdentityClaimSchema,
  IdentityDisclosureGrantSchema,
  type Credential,
  type IdentityClaim,
  type IdentityDisclosureGrant,
} from "./contracts.ts";

export type CredentialPayload = Omit<Credential, "signature">;

export type CredentialVerification = {
  valid: boolean;
  reason: "valid" | "invalid_shape" | "signature_mismatch" | "expired" | "not_yet_valid" | "revoked";
};

export type IdentityGrantLookup = (
  pseudonymousSubject: string,
  verifierId: string,
) => IdentityDisclosureGrant | undefined;

export type CredentialSummary = {
  language: "en" | "hi";
  summary: string;
  proves: readonly string[];
  doesNotProve: readonly string[];
};

function signingSecret(): string {
  const runtime = globalThis as typeof globalThis & {
    process?: { env?: Record<string, string | undefined> };
  };
  const secret = runtime.process?.env?.VERITY_SIGNING_SECRET;
  if (secret === undefined || secret.length < 32) {
    throw new Error("VERITY_SIGNING_SECRET must be configured with at least 32 characters.");
  }
  return secret;
}

function encodeBase64Url(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

function decodeBase64Url(value: string): ArrayBuffer | undefined {
  try {
    const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const binary = atob(padded);
    const buffer = new ArrayBuffer(binary.length);
    const bytes = new Uint8Array(buffer);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return buffer;
  } catch {
    return undefined;
  }
}

async function signingKey(): Promise<CryptoKey> {
  const bytes = new TextEncoder().encode(signingSecret());
  return crypto.subtle.importKey("raw", bytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

function canonicalPayload(payload: CredentialPayload): string {
  return JSON.stringify({
    id: payload.id,
    issuer: payload.issuer,
    pseudonymousSubject: payload.pseudonymousSubject,
    skill: payload.skill,
    // Only present on newer cards; omitting it keeps older signatures valid.
    ...(payload.workScore === undefined ? {} : { workScore: payload.workScore }),
    ...(payload.parameters === undefined ? {} : { parameters: payload.parameters }),
    ...(payload.scoreReasons === undefined ? {} : { scoreReasons: payload.scoreReasons }),
    evidencePeriod: { start: payload.evidencePeriod.start, end: payload.evidencePeriod.end },
    confidence: {
      score: payload.confidence.score,
      band: payload.confidence.band,
      factors: [...payload.confidence.factors],
    },
    integrityStatus: payload.integrityStatus,
    issuedAt: payload.issuedAt,
    expiresAt: payload.expiresAt,
    version: payload.version,
  });
}

export async function signCredential(payload: CredentialPayload): Promise<Credential> {
  const validated = CredentialSchema.omit({ signature: true }).parse(payload);
  if (validated.evidencePeriod.end < validated.evidencePeriod.start) {
    throw new Error("The credential evidence period is invalid.");
  }
  const signature = await crypto.subtle.sign(
    "HMAC",
    await signingKey(),
    new TextEncoder().encode(canonicalPayload(validated)),
  );
  return CredentialSchema.parse({ ...validated, signature: encodeBase64Url(new Uint8Array(signature)) });
}

export async function issueCredential(
  input: Omit<CredentialPayload, "id" | "issuedAt" | "version"> & { issuedAt?: string; version?: string },
): Promise<Credential> {
  return signCredential({
    ...input,
    id: crypto.randomUUID(),
    issuedAt: input.issuedAt ?? new Date().toISOString(),
    version: input.version ?? "verity-credential-v1",
  });
}

export async function verifyCredential(
  candidate: unknown,
  now: Date,
  status: "active" | "revoked" = "active",
): Promise<CredentialVerification> {
  const parsed = CredentialSchema.safeParse(candidate);
  if (!parsed.success) return { valid: false, reason: "invalid_shape" };
  const credential = parsed.data;
  if (status === "revoked") return { valid: false, reason: "revoked" };
  if (!Number.isFinite(now.getTime())) throw new Error("The verification time is invalid.");
  if (Date.parse(credential.issuedAt) > now.getTime()) return { valid: false, reason: "not_yet_valid" };
  if (credential.expiresAt !== null && Date.parse(credential.expiresAt) <= now.getTime()) {
    return { valid: false, reason: "expired" };
  }

  const signatureBytes = decodeBase64Url(credential.signature);
  const isValid = signatureBytes !== undefined && await crypto.subtle.verify(
    "HMAC",
    await signingKey(),
    signatureBytes,
    new TextEncoder().encode(canonicalPayload({
      id: credential.id,
      issuer: credential.issuer,
      pseudonymousSubject: credential.pseudonymousSubject,
      skill: credential.skill,
      ...(credential.workScore === undefined ? {} : { workScore: credential.workScore }),
      ...(credential.parameters === undefined ? {} : { parameters: credential.parameters }),
      ...(credential.scoreReasons === undefined ? {} : { scoreReasons: credential.scoreReasons }),
      evidencePeriod: credential.evidencePeriod,
      confidence: credential.confidence,
      integrityStatus: credential.integrityStatus,
      issuedAt: credential.issuedAt,
      expiresAt: credential.expiresAt,
      version: credential.version,
    })),
  );
  return isValid
    ? { valid: true, reason: "valid" }
    : { valid: false, reason: "signature_mismatch" };
}

export async function discloseIdentity(
  identityCandidate: unknown,
  credential: Credential,
  verifierId: string,
  lookupGrant: IdentityGrantLookup,
  now: Date,
): Promise<IdentityClaim | undefined> {
  const identity = IdentityClaimSchema.safeParse(identityCandidate);
  const grantCandidate = lookupGrant(credential.pseudonymousSubject, verifierId);
  const grant = IdentityDisclosureGrantSchema.safeParse(grantCandidate);
  if (!identity.success || !grant.success || !Number.isFinite(now.getTime())) return undefined;
  if (!(await verifyCredential(credential, now)).valid) return undefined;
  if (identity.data.pseudonymousSubject !== credential.pseudonymousSubject) return undefined;
  if (grant.data.pseudonymousSubject !== credential.pseudonymousSubject || grant.data.verifierId !== verifierId) {
    return undefined;
  }
  if (grant.data.revokedAt !== null || Date.parse(grant.data.expiresAt) <= now.getTime()) return undefined;
  return identity.data;
}

const fmtSummaryDate = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
};

export function credentialSummary(credential: Credential, language: "en" | "hi"): CredentialSummary {
  if (language === "hi") {
    return {
      language,
      summary: `यह कार्ड ${fmtSummaryDate(credential.evidencePeriod.start)} से ${fmtSummaryDate(credential.evidencePeriod.end)} तक के ${credential.skill} कार्य का सत्यापित सार है। नाम तभी दिखेगा जब विद्यार्थी स्वयं अनुमति दे।`,
      proves: ["दर्ज साक्ष्य अवधि में प्रस्तुत कौशल-साक्ष्य का सार", "दर्ज विश्वास स्तर और अखंडता स्थिति"],
      doesNotProve: ["व्यक्ति की पहचान अपने आप नहीं बताता", "भविष्य के प्रदर्शन या हर संदर्भ में क्षमता की गारंटी नहीं देता", "साक्ष्य की स्वतंत्र पुष्टि का विकल्प नहीं है"],
    };
  }
  return {
    language,
    summary: `This card summarizes verified ${credential.skill} work from ${fmtSummaryDate(credential.evidencePeriod.start)} to ${fmtSummaryDate(credential.evidencePeriod.end)}. The name is shown only if the student chooses to reveal it.`,
    proves: ["What work was done, and when", "How complete the record is, and whether anything looked automated or edited"],
    doesNotProve: ["Who the person is, by itself", "Future performance or ability in every situation", "Every tool the student used — we checked the records given to us"],
  };
}

// --- Stateless signed tokens -------------------------------------------------
// Serverless instances do not share memory, so anything a later request must
// verify travels as an HMAC-signed token instead of a server-side lookup.
// The payload is readable (not encrypted): never put identity or secrets in
// a credential token. Identity travels only in its own disclosure token,
// which the student grants to one named verifier.
export type StatelessTokenPayload = Record<string, unknown> & { kind: string; expiresAt?: string };

export async function signStatelessToken(payload: StatelessTokenPayload): Promise<string> {
  const body = encodeBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign("HMAC", await signingKey(), new TextEncoder().encode(body));
  return `${body}.${encodeBase64Url(new Uint8Array(signature))}`;
}

export async function verifyStatelessToken(token: string, kind: string, now = new Date()): Promise<StatelessTokenPayload | undefined> {
  const [body, signature, ...rest] = token.split(".");
  if (!body || !signature || rest.length > 0) return undefined;
  const signatureBytes = decodeBase64Url(signature);
  if (signatureBytes === undefined) return undefined;
  const valid = await crypto.subtle.verify("HMAC", await signingKey(), signatureBytes, new TextEncoder().encode(body));
  if (!valid) return undefined;
  const payloadBytes = decodeBase64Url(body);
  if (payloadBytes === undefined) return undefined;
  let payload: unknown;
  try { payload = JSON.parse(new TextDecoder().decode(payloadBytes)); } catch { return undefined; }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return undefined;
  const record = payload as StatelessTokenPayload;
  if (record.kind !== kind) return undefined;
  if (record.expiresAt !== undefined && Date.parse(record.expiresAt) <= now.getTime()) return undefined;
  return record;
}

export async function encodeCredentialToken(credential: Credential): Promise<string> {
  return signStatelessToken({ kind: "credential", credential });
}

export async function decodeCredentialToken(token: string): Promise<Credential | undefined> {
  if (!token.includes(".")) return undefined;
  const payload = await verifyStatelessToken(token, "credential");
  if (!payload) return undefined;
  const parsed = CredentialSchema.safeParse(payload.credential);
  return parsed.success ? parsed.data : undefined;
}

/** Read a credential token WITHOUT trusting it. Only for reporting an
 *  edited card as changed — never for disclosure or issuance. */
export function peekCredentialToken(token: string): Credential | undefined {
  const [body, signature, ...rest] = token.split(".");
  if (!body || !signature || rest.length > 0) return undefined;
  const payloadBytes = decodeBase64Url(body);
  if (payloadBytes === undefined) return undefined;
  try {
    const payload = JSON.parse(new TextDecoder().decode(payloadBytes)) as { kind?: string; credential?: unknown };
    if (payload.kind !== "credential") return undefined;
    const parsed = CredentialSchema.safeParse(payload.credential);
    return parsed.success ? parsed.data : undefined;
  } catch { return undefined; }
}
