"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";

type Json = Record<string, unknown>;
const mainPersonas = [
  ["sample-a", "Genuine work", "Steady practice, mistakes fixed over 30 days"],
  ["sample-d", "Padded work", "Long hours logged, almost no finished work"],
  ["sample-c", "Fake / machine work", "Same pattern repeated every day"],
] as const;
const morePersonas = [
  ["sample-b", "Edited record", "Hours quietly changed after the fact"],
  ["sample-e", "Irregular genuine", "Quiet days, then focused catch-up sessions"],
  ["sample-f", "Conflicting sources", "Work record and witness disagree"],
] as const;
const reasonText = (code: string) => ({
  activity_pattern_compression: "Same pattern repeated every day",
  hours_without_corresponding_work: "Many hours, very little finished work",
  record_edit_metadata: "Record was edited after the fact",
  cross_source_mismatch: "Witness source disagrees",
  insufficient_evidence: "Not enough evidence yet",
} as Record<string, string>)[code] ?? code.replaceAll("_", " ");
const trustText = (v: unknown) => ({ low: "No concerns", moderate: "Needs a closer look", high: "Concerns found" } as Record<string,string>)[text(v)] ?? "No concerns";
const statusText = (v: unknown) => ({ issue: "Your card is ready", issue_with_limitations: "Your card is ready, with a note", challenge_required: "5 questions about your work remain", human_review: "A person will review this", insufficient_evidence: "Not enough work to check yet" } as Record<string,string>)[text(v)] ?? "In progress";
const areaText = (v: unknown) => ({ consistency: "Steady effort", depth_of_work: "Depth of work", error_and_correction: "Mistakes corrected", ownership: "Ownership", live_challenge: "Live answers", recency: "Recent work" } as Record<string,string>)[text(v)] ?? text(v).replaceAll("_", " ");
const agentName = (actor: unknown) => ({ evidence: "Agent 1 · Evidence", integrity: "Agent 2 · Integrity", assessment: "Agent 3 · Assessment", captain: "Captain", human_reviewer: "Human reviewer" } as Record<string,string>)[text(actor)] ?? "Check";
// Who actually answered this agent: a real AI model, or the built-in
// rules when every model was busy. Always say which — never pretend.
const agentSource = (t: Json | undefined) => {
  if (!t) return "";
  const d = obj(t.details);
  if (text(t.event) === "llm_unavailable") return "Built-in rules — AI models were busy, so fixed rules decided. No AI claim here.";
  if (d.provider) return "Checked by an AI agent";
  return "";
};
const recommendationText = (v: unknown) => ({ proceed: "Said: enough work, go ahead.", collect_more: "Said: more work evidence is needed.", clear: "Said: no machine pattern, clear.", deeper_check: "Said: look closer before deciding.", pass: "Said: live answer matches the work.", retry_different_task: "Said: answer was unclear, ask a different question.", human_review: "Said: send this to a person." } as Record<string,string>)[text(v)] ?? "";
const traceText = (t: Json) => {
  const actor = agentName(t.actor);
  const event = text(t.event);
  const source = agentSource(t);
  if (event === "llm_unavailable") return { title: actor, body: source };
  const label = ({ evidence_recommendation: "Your work record is complete enough to check.", integrity_recommendation: "Trust signals checked.", assessment_recommendation: "Live answers reviewed.", challenge_evaluated: "Live answers scored.", review_decision: "Reviewer decision recorded." } as Record<string,string>)[event] ?? event.replaceAll("_", " ");
  const said = recommendationText(obj(t.details).recommendation);
  return { title: actor, body: [label, said, source].filter(Boolean).join(" ") };
};
const fmtDate = (v: unknown) => { const d = new Date(text(v)); return Number.isNaN(d.getTime()) ? text(v) : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); };
const pct = (v: unknown) => typeof v === "number" ? `${Math.round(v * 100)}%` : "—";
// Metrics keep one decimal everywhere, matching the landing numbers.
const pct1 = (v: unknown) => typeof v === "number" ? `${(Math.round(v * 1000) / 10).toFixed(1)}%` : "—";
// Cards sealed before the rename say "Confidence" in their reasons;
// show the current name so the card never contradicts its own label.
const scoreReasonText = (r: string) => r.replace(/\bConfidence is\b/g, "Record completeness is").replace(/\bconfidence is\b/g, "record completeness is");
const text = (v: unknown) => typeof v === "string" ? v : v == null ? "—" : String(v);
const arr = (v: unknown): Json[] => Array.isArray(v) ? v.filter((x): x is Json => !!x && typeof x === "object") : [];
const obj = (v: unknown): Json => v && typeof v === "object" && !Array.isArray(v) ? v as Json : {};
const icon = (path: string) => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>
);
const GithubMark = () => (
  <svg className="gh-mark" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.55v-2.17c-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.03 1.75 2.69 1.25 3.34.95.1-.74.4-1.25.72-1.53-2.55-.29-5.23-1.28-5.23-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.38-5.25 1.28.41.36.78 1.06 0 2.14v3.17c0 .31.21.67.8.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z"/></svg>
);
const ShieldMark = ({ bad = false }: { bad?: boolean }) => (
  <span className={`verdict-icon ${bad ? "bad" : "good"}`} aria-hidden="true">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10z" />{bad ? <path d="M9.5 9.5l5 5M14.5 9.5l-5 5" /> : <path d="M9 11.5l2 2 4-4.5" />}</svg>
  </span>
);
const VerifiedBadge = () => (
  <span className="verified-badge"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10z" /><path d="M9 11.5l2 2 4-4.5" /></svg>Verity checked</span>
);
const portalIcons: Record<string, string> = {
  account: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  recruiter: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.3-4.3",
  student: "M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10z M9 11.5l2 2 4-4.5",
  employer: "M3 7V5a2 2 0 0 1 2-2h2 M17 3h2a2 2 0 0 1 2 2v2 M21 17v2a2 2 0 0 1-2 2h-2 M7 21H5a2 2 0 0 1-2-2v-2 M7 12h10",
  reviewer: "M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10z M9 11.5l2 2 4-4.5",
  metrics: "M4 20V10 M10 20V4 M16 20v-7 M22 20H2",
};

// Recruiter 5-second scan: evidence level with a plain anchor, how it was
// checked, and the strongest / weakest parameters — label + score only,
// never repo names, usernames or raw evidence text.
const levelText = (v: unknown) => typeof v !== "number" ? "Evidence checked — see scores below"
  : v >= 0.8 ? "Strong evidence — sustained work, explained live"
  : v >= 0.65 ? "Solid evidence — real work, explained live"
  : v >= 0.5 ? "Developing evidence — work seen, thinner record"
  : "Limited evidence — small record, probe in interview";
const paramVerdict = (p: Json) => text(p.evidence).startsWith("NOT OBSERVED") ? "Not seen"
  : typeof p.score !== "number" ? "—"
  : p.score >= 0.75 ? "Strong" : p.score >= 0.5 ? "Okay" : p.score >= 0.3 ? "Weak" : "Very weak";
const methodText = (cred: Json) => arr(cred.parameters).length > 0
  ? "90-day work record · 12 parameters · 5 viva questions answered"
  : "30-day sample record · 1 live question answered";
function CardFront({ cred, nameLabel }: { cred: Json; nameLabel: string }) {
  const params = arr(cred.parameters).filter((p) => typeof p.score === "number");
  const sorted = [...params].sort((a, b) => Number(b.score) - Number(a.score));
  const strongest = sorted.filter((p) => Number(p.score) >= 0.6).slice(0, 3);
  const probe = sorted.filter((p) => Number(p.score) < 0.6).slice(-2).reverse();
  return <>
    <div className="card-front-strip" aria-label="Card at a glance">
      <span className="status-pill">Valid until {fmtDate(cred.expiresAt)}</span>
      <span>{levelText(cred.workScore)}</span>
      <span>{nameLabel}</span>
    </div>
    <div className="kpis card-kpis">
      <div className="kpi"><small>Work</small><strong>{pct(cred.workScore)}</strong><span>{levelText(cred.workScore).split(" — ")[0]}</span></div>
      <div className="kpi blue"><small>Record completeness</small><strong>{pct(obj(cred.confidence).score)}</strong><span>How complete the record is — not trust</span></div>
      <div className="kpi amber kpi-trust"><small>Trust check</small><strong>{trustText(cred.integrityStatus)}</strong><span>Copy / automation check</span></div>
    </div>
    <p className="card-method"><b>How checked:</b> {methodText(cred)} · Issued by {text(cred.issuer)} on {fmtDate(cred.issuedAt)}</p>
    {params.length > 0 && <div className="evidence-cols">
      <div><h4>Strongest evidence</h4>{strongest.length ? <ul className="proves">{strongest.map((p) => <li key={text(p.label)}>{text(p.label)} — {pct(p.score)}</li>)}</ul> : <p className="hint">No parameter scored strongly yet — see detail below.</p>}</div>
      <div><h4>Probe in interview</h4>{probe.length ? <ul className="proves">{probe.map((p) => <li key={text(p.label)}>{text(p.label)} — {pct(p.score)}</li>)}</ul> : <p className="hint">No weak parameter. Ask about the strongest work above.</p>}</div>
    </div>}
  </>;
}

// Downloadable card: draw the same front a recruiter sees onto a canvas,
// then save as PNG image or a one-page PDF (JPEG embedded, no dependency).
// Name label is whatever the viewer may see — hidden stays hidden.
async function downloadCard(cred: Json, nameLabel: string, format: "png" | "pdf") {
  const W = 1200, H = 760, c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d"); if (!x) return;
  const ink = "#101613", muted = "#5b665e", lime = "#8fce2e", paper = "#f8f7f2";
  x.fillStyle = paper; x.fillRect(0, 0, W, H);
  x.fillStyle = ink; x.fillRect(0, 0, W, 14);
  x.strokeStyle = ink; x.lineWidth = 5; x.beginPath();
  x.moveTo(82, 42); x.lineTo(108, 51); x.lineTo(108, 74); x.quadraticCurveTo(108, 96, 82, 106); x.quadraticCurveTo(56, 96, 56, 74); x.lineTo(56, 51); x.closePath(); x.stroke();
  x.strokeStyle = "#65a30d"; x.lineWidth = 7; x.lineCap = "round"; x.lineJoin = "round"; x.beginPath();
  x.moveTo(68, 74); x.lineTo(78, 84); x.lineTo(97, 62); x.stroke();
  x.fillStyle = ink; x.font = "700 34px Satoshi, sans-serif"; x.fillText("Verity — proof card", 128, 84);
  x.font = "600 22px Satoshi, sans-serif"; x.fillStyle = muted;
  x.fillText(`Valid until ${fmtDate(cred.expiresAt)} · ${nameLabel}`, 56, 122);
  x.fillStyle = ink; x.font = "700 52px Satoshi, sans-serif"; x.fillText(text(cred.skill), 56, 196);
  x.font = "600 26px Satoshi, sans-serif"; x.fillStyle = "#2f5d1e"; x.fillText(levelText(cred.workScore), 56, 240);
  const cols: [string, string, string][] = [
    ["WORK", pct(cred.workScore), levelText(cred.workScore).split(" — ")[0]],
    ["RECORD COMPLETENESS", pct(obj(cred.confidence).score), "Complete record — not trust"],
    ["TRUST CHECK", trustText(cred.integrityStatus), "Copy / automation check"],
  ];
  cols.forEach(([label, value, note], i) => {
    const bx = 56 + i * 368;
    x.strokeStyle = "#d8d5c9"; x.lineWidth = 2; x.strokeRect(bx, 280, 340, 150);
    x.fillStyle = lime; x.fillRect(bx, 280, 340, 6);
    x.fillStyle = muted; x.font = "700 19px Satoshi, sans-serif"; x.fillText(label, bx + 24, 326);
    x.fillStyle = ink; x.font = "700 44px Satoshi, sans-serif"; x.fillText(value, bx + 24, 380);
    x.fillStyle = muted; x.font = "500 20px Satoshi, sans-serif"; x.fillText(note, bx + 24, 412);
  });
  x.fillStyle = ink; x.font = "600 23px Satoshi, sans-serif";
  x.fillText(`How checked: ${methodText(cred)}`, 56, 492);
  x.font = "500 23px Satoshi, sans-serif"; x.fillStyle = muted;
  x.fillText(`Work period ${fmtDate(obj(cred.evidencePeriod).start)} to ${fmtDate(obj(cred.evidencePeriod).end)} · Issued by ${text(cred.issuer)} on ${fmtDate(cred.issuedAt)}`, 56, 532);
  const params = arr(cred.parameters).filter((p) => typeof p.score === "number").sort((a, b) => Number(b.score) - Number(a.score));
  const strongest = params.filter((p) => Number(p.score) >= 0.6).slice(0, 3);
  const probe = params.filter((p) => Number(p.score) < 0.6).slice(-2).reverse();
  x.fillStyle = ink; x.font = "700 24px Satoshi, sans-serif"; x.fillText("Strongest evidence", 56, 592);
  x.fillText("Probe in interview", 640, 592);
  x.font = "500 22px Satoshi, sans-serif"; x.fillStyle = muted;
  (strongest.length ? strongest : []).forEach((p, i) => x.fillText(`${text(p.label)} — ${pct(p.score)}`, 56, 632 + i * 34));
  if (!strongest.length) x.fillText("See card detail online", 56, 632);
  (probe.length ? probe : []).forEach((p, i) => x.fillText(`${text(p.label)} — ${pct(p.score)}`, 640, 632 + i * 34));
  if (!probe.length) x.fillText("No weak parameter", 640, 632);
  const save = (blob: Blob, name: string) => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
  if (format === "png") { c.toBlob((b) => b && save(b, "verity-proof-card.png"), "image/png"); return; }
  const jpeg = c.toDataURL("image/jpeg", 0.92).split(",")[1];
  const bytes = atob(jpeg); const img = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) img[i] = bytes.charCodeAt(i);
  const enc = new TextEncoder();
  const objects: Uint8Array[] = [
    enc.encode("1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n"),
    enc.encode("2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n"),
    enc.encode("3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 842 533]/Resources<</XObject<</Im 4 0 R>>>>/Contents 5 0 R>>endobj\n"),
    enc.encode(`4 0 obj<</Type/XObject/Subtype/Image/Width ${W}/Height ${H}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${img.length}>>stream\n`),
    enc.encode("\nendstream endobj\n"),
    enc.encode("5 0 obj<</Length 32>>stream\nq 842 0 0 533 0 0 cm /Im Do Q\nendstream endobj\n"),
  ];
  const header = enc.encode("%PDF-1.4\n");
  const offsets: number[] = []; let pos = header.length;
  const parts: Uint8Array[] = [header];
  // objects[3] is the image header, followed by raw JPEG, then objects[4]
  const sequence = [objects[0], objects[1], objects[2], objects[3], img, objects[4], objects[5]];
  const objectStarts = new Set([objects[0], objects[1], objects[2], objects[3], objects[5]]);
  for (const part of sequence) {
    if (objectStarts.has(part)) offsets.push(pos);
    parts.push(part); pos += part.length;
  }
  let xref = "xref\n0 6\n0000000000 65535 f \n";
  for (const off of offsets) xref += `${String(off).padStart(10, "0")} 00000 n \n`;
  parts.push(enc.encode(`${xref}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${pos}\n%%EOF`));
  save(new Blob(parts as BlobPart[], { type: "application/pdf" }), "verity-proof-card.pdf");
}

async function api(path: string, token: string, init: RequestInit = {}): Promise<Json> {
  const res = await fetch(path, { ...init, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(init.headers ?? {}) } });
  const data = await res.json().catch(() => ({})) as Json;
  if (!res.ok) throw new Error(text(obj(data.error).message) || `Request failed (${res.status})`);
  return data;
}

export default function Home() {
  const [tab, setTab] = useState(() => { if (typeof window === "undefined") return "student"; const t = new URLSearchParams(window.location.search).get("tab"); return t && ["account","student","recruiter","employer"].includes(t) ? t : "student"; });
  const [tokens, setTokens] = useState({ student: "", reviewer: "", verifier: "" });
  const [persona, setPersona] = useState<string>("");
  const [run, setRun] = useState<Json | null>(null);
  const [challenge, setChallenge] = useState<Json | null>(null);
  const [viva, setViva] = useState<Json | null>(null);
  const [vivaTurns, setVivaTurns] = useState<Json[]>([]);
  const [vivaAnswer, setVivaAnswer] = useState("");
  const [seconds, setSeconds] = useState(120);
  const [explanation, setExplanation] = useState("");
  const [credentialId, setCredentialId] = useState("");
  const [identityToken, setIdentityToken] = useState("");
  const [disclosureToken, setDisclosureToken] = useState("");
  const [cardViews, setCardViews] = useState<Json[] | null>(null);
  const [verify, setVerify] = useState<Json | null>(null);
  const [queue, setQueue] = useState<Json[] | null>(null);
  const [metrics, setMetrics] = useState<Json | null>(null);
  const [status, setStatus] = useState<Json | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<{ message: string; scope: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [consent, setConsent] = useState(false);
  const [studentName, setStudentName] = useState("");
  const [githubUsername, setGithubUsername] = useState("");
  const [sharedCard, setSharedCard] = useState("");
  const [pasteCard, setPasteCard] = useState("");
  const [isExample, setIsExample] = useState(false);
  const [scoreNote, setScoreNote] = useState("");
  const [confirm, setConfirm] = useState<{ title: string; body: string; action: string; danger?: boolean; run: () => void } | null>(null);
  const [timerReady, setTimerReady] = useState(false);
  const [workStep, setWorkStep] = useState(0);
  const [account, setAccount] = useState<Json | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [me, setMe] = useState<Json | null>(null);
  const [authForm, setAuthForm] = useState({ email: "", password: "", name: "", company: "", role: "student", mode: "register" });
  const [searchSkill, setSearchSkill] = useState("");
  const [searchLevel, setSearchLevel] = useState("");
  const [profiles, setProfiles] = useState<Json[] | null>(null);
  const [searchMeta, setSearchMeta] = useState<Json | null>(null);
  const [visibleProfiles, setVisibleProfiles] = useState(12);
  const [usage, setUsage] = useState<Json | null>(null);
  const [pendingCase, setPendingCase] = useState("");
  const caseRan = useRef(false);
  const challengeRef = useRef<HTMLElement | null>(null);

  useEffect(() => { const params = new URLSearchParams(window.location.search); const tabParam = params.get("tab"); const valid = ["account","student","recruiter","employer","reviewer","metrics"];
    if (tabParam && valid.includes(tabParam)) setTab(tabParam);
    else if (tabParam) { params.set("tab", "student"); window.history.replaceState(null, "", `${window.location.pathname}?${params}`); setTab("student"); }
    const card = params.get("card"); if (card) { setCredentialId(card); setSharedCard(card); setTab("employer"); }
    const demoCase = params.get("case"); const caseMap: Record<string,string> = { genuine: "sample-a", padded: "sample-d", fake: "sample-c" };
    if (demoCase && caseMap[demoCase]) { setTab("student"); setPendingCase(caseMap[demoCase]); }
    try { const saved = JSON.parse(sessionStorage.getItem("verity-viva-resume") ?? "null") as Json | null;
      if (saved && obj(saved.viva).token && obj(saved.run).verificationId) { setRun(obj(saved.run)); setViva(obj(saved.viva)); setVivaTurns(arr(saved.turns)); setTab("student"); setNotice("Welcome back — your questions are right where you left them."); }
      else { const cardSaved = JSON.parse(sessionStorage.getItem("verity-card-resume") ?? "null") as Json | null;
        if (cardSaved && obj(obj(cardSaved.run).credential).id) { setRun(obj(cardSaved.run)); setCredentialId(text(cardSaved.credentialId)); setIdentityToken(text(cardSaved.identityToken)); if (!card) setTab("student"); }
        const form = JSON.parse(sessionStorage.getItem("verity-form") ?? "null") as Json | null;
        if (form) { if (typeof form.githubUsername === "string") setGithubUsername(form.githubUsername); if (typeof form.studentName === "string") setStudentName(form.studentName); } }
    } catch { /* fresh start */ }
  }, []);
  async function loadMe() { try { const d = await api("/api/auth/me", ""); setMe(d); setAccount(obj(d.account).id ? obj(d.account) : null);
    if (obj(d.account).role === "student") { setStudentName(typeof obj(d.account).displayName === "string" ? text(obj(d.account).displayName) : ""); setGithubUsername(typeof obj(d.account).githubUsername === "string" ? text(obj(d.account).githubUsername) : ""); } } finally { setAuthLoading(false); } }
  useEffect(() => { loadMe().catch(() => {}); }, []);
  useEffect(() => { api("/api/status", "").then(setStatus).catch(() => setStatus(null)); }, []);
  // Visible daily allowance, read from the same counter the server enforces.
  useEffect(() => { if (!tokens.student) return; api("/api/usage", tokens.student).then((d) => setUsage(obj(d.usage))).catch(() => setUsage(null)); }, [tokens.student, account?.id]);
  useEffect(() => { api("/api/session", "").then((d) => setTokens((t) => ({ ...t, student: text(d.student), verifier: text(d.verifier) }))).catch(() => setError({ message: "We could not start your session. Please refresh the page.", scope: "global" })); }, []);
  useEffect(() => {
    if (!sharedCard || !tokens.verifier) return;
    const card = sharedCard; setSharedCard("");
    act("verify", async () => { const q = new URLSearchParams({ credentialId: card, discloseIdentity: "false", verifierId: "employer-demo" }); setVerify(await api(`/api/credential/verify?${q}`, tokens.verifier)); }, "employer");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedCard, tokens.verifier]);
  useEffect(() => {
    if (!pendingCase || !tokens.student || caseRan.current) return;
    caseRan.current = true;
    const id = pendingCase; setPendingCase(""); setPersona(id); setGithubUsername(""); setConsent(true);
    act("start", () => start(id), "student");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingCase, tokens.student]);
  useEffect(() => {
    if (tab !== "metrics" || metrics) return;
    api("/api/metrics", "").then(setMetrics).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);
  useEffect(() => {
    if (!challenge) return;
    setSeconds(120); setTimerReady(false);
    // The clock never starts by itself. The student reads the warning
    // first and presses "I am ready" when they want the 2 minutes.
  }, [challenge]);
  useEffect(() => {
    if (busy !== "start" && busy !== "challenge" && busy !== "viva") { setWorkStep(0); return; }
    setWorkStep(0);
    const id = setInterval(() => setWorkStep((v) => Math.min(v + 1, 2)), 2600);
    return () => clearInterval(id);
  }, [busy]);
  useEffect(() => { try {
      if (viva && run) sessionStorage.setItem("verity-viva-resume", JSON.stringify({ run, viva, turns: vivaTurns }));
      else if (!viva && run) sessionStorage.removeItem("verity-viva-resume");
      if (run && obj(run.credential).id) sessionStorage.setItem("verity-card-resume", JSON.stringify({ run, credentialId, identityToken }));
    } catch { /* resume is best-effort */ } }, [viva, run, vivaTurns, credentialId, identityToken]);
  useEffect(() => { try { sessionStorage.setItem("verity-form", JSON.stringify({ githubUsername, studentName })); } catch { /* best-effort */ } }, [githubUsername, studentName]);
  const vivaRef = useRef<HTMLElement | null>(null);
  useEffect(() => { if (viva) vivaRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [viva?.question]);
  useEffect(() => {
    if (!challenge || !timerReady) return;
    const id = setInterval(() => setSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [challenge, timerReady]);

  async function act(name: string, fn: () => Promise<void>, scope = "global") {
    setBusy(name); setError(null); setNotice("");
    try { await fn(); } catch (e) { setError({ message: e instanceof Error ? e.message : "Something went wrong.", scope }); }
    finally { setBusy(""); }
  }
  function switchTab(id: string) { setTab(id); if (id === "account") loadMe().catch(() => {}); setError(null); setNotice("");
    const params = new URLSearchParams(window.location.search); params.set("tab", id);
    window.history.replaceState(null, "", `${window.location.pathname}?${params}`); }
  function selectPersona(id: string) {
    if (id === persona) return;
    setPersona(id); setGithubUsername(""); setRun(null); setChallenge(null); setViva(null); setVivaTurns([]); setVivaAnswer(""); setExplanation("");
    setCredentialId(""); setIdentityToken(""); setDisclosureToken(""); setVerify(null);
    setScoreNote(""); setError(null); setNotice("");
  }
  const errorBox = (scope: string) => error?.scope === scope ? (
    <div className="notice bad" role="alert"><span>{error.message}</span>
      <button type="button" className="notice-close" aria-label="Dismiss message" onClick={() => setError(null)}>×</button></div>
  ) : null;
  const reviewerAccess = (
    <div className="access">
      <label htmlFor="reviewer-token">Reviewer key</label>
      <input id="reviewer-token" type="password" autoComplete="off" value={tokens.reviewer}
        onChange={(e) => setTokens({ ...tokens, reviewer: e.target.value })} placeholder="Enter reviewer key" />
      <p className="hint">Reviewers only. Use the key issued by the Verity team.</p>
    </div>
  );

  function rememberReviewCase(data: Json) {
    if (typeof data.reviewCaseToken !== "string") return;
    try {
      const existing = JSON.parse(localStorage.getItem("verity-review-cases") ?? "[]") as string[];
      localStorage.setItem("verity-review-cases", JSON.stringify([...new Set([...existing, data.reviewCaseToken])].slice(-20)));
    } catch { /* page-session only */ }
  }
  async function start(casePersona = "") {
    if (!tokens.student) throw new Error("Your session is still starting. Try again in a moment.");
    const data = await api("/api/verification/start", tokens.student, { method: "POST", body: JSON.stringify(casePersona
      ? { personaId: casePersona, consent: true, displayName: "Sample student (example)", githubUsername: "" }
      : { personaId: persona || "sample-a", consent, displayName: studentName.trim(), githubUsername: githubUsername.trim() }) });
    setScoreNote(""); setRun(data); if (obj(data.usage).limit) setUsage(obj(data.usage)); rememberReviewCase(data); setChallenge(obj(data.challenge).token ? obj(data.challenge) : null); setExplanation("");
    setViva(obj(data.viva).token ? { ...obj(data.viva), step: 1 } : null); setVivaTurns([]); setVivaAnswer("");
    setNotice(data.outcome === "challenge_required" ? (obj(data.viva).token ? "Your work looks consistent. Now 5 short questions about your own project." : "Your work looks consistent. One live question remains.") : data.outcome === "human_review" ? "A person will review this. You have not been rejected." : `Result: ${text(data.outcome).replaceAll("_", " ")}.`);
  }
  async function submitChallenge() {
    if (!run || !challenge) return;
    if (explanation.trim().length < 20) throw new Error("Please explain your approach in a sentence or two.");
    const op = text(challenge.operation);
    const submission: Json = { operation: op, explanation: explanation.trim() };
    if (op === "sum_values_above_threshold") submission.threshold = 0;
    else { submission.lower = 0; submission.upper = 5; }
    const beforeScore = obj(obj(run.metrics).skillEvidence).aggregateScore;
    const data = await api("/api/challenge/submit", tokens.student, { method: "POST", body: JSON.stringify({ token: challenge.token, verificationId: run.verificationId, submission }) });
    const afterScore = obj(obj(data.metrics).skillEvidence).aggregateScore;
    if (typeof beforeScore === "number" && typeof afterScore === "number" && Math.round(beforeScore * 100) !== Math.round(afterScore * 100)) {
      setScoreNote(`Your work score moved from ${pct(beforeScore)} to ${pct(afterScore)} because your live answers are now included with the work record.`);
    }
    rememberReviewCase(data);
    setRun({ ...run, outcome: data.finalDecision, trace: data.trace, credential: data.credential, metrics: obj(data.metrics).skillEvidence ? data.metrics : run.metrics });
    if (obj(data.challenge).token) { setChallenge(obj(data.challenge)); setExplanation(""); setNotice("That answer was unclear, so here is a different task. No card has been issued yet."); }
    else {
      setChallenge(null);
      const cred = obj(data.credential);
      if (cred.id) { setCredentialId(text(cred.credentialId ?? cred.id)); setIdentityToken(text(cred.identityToken)); setDisclosureToken(""); setNotice("Your proof card is ready. Recruiters cannot see your name until you choose to share it."); loadMe().catch(() => {}); }
      else setNotice(data.finalDecision === "human_review" ? "A person will review this. You have not been rejected." : `Result: ${text(data.finalDecision).replaceAll("_", " ")}.`);
    }
  }
  async function submitViva() {
    if (!run || !viva) return;
    if (vivaAnswer.trim().length < 10) throw new Error("Answer in a line or two, in your own words.");
    const beforeScore = obj(obj(run.metrics).skillEvidence).aggregateScore;
    const turns = [...vivaTurns, { question: text(viva.question), answer: vivaAnswer.trim() }];
    const data = await api("/api/viva/answer", tokens.student, { method: "POST", body: JSON.stringify({ token: viva.token, verificationId: run.verificationId, turns }) });
    rememberReviewCase(data);
    if (obj(data.viva).question && !data.finalDecision) {
      setVivaTurns(turns); setVivaAnswer("");
      setViva({ ...viva, question: text(obj(data.viva).question), step: Number(obj(data.viva).step) || turns.length + 1 });
      return;
    }
    const afterScore = obj(obj(data.metrics).skillEvidence).aggregateScore;
    if (typeof beforeScore === "number" && typeof afterScore === "number" && Math.round(beforeScore * 100) !== Math.round(afterScore * 100)) {
      setScoreNote(`Your work score moved from ${pct(beforeScore)} to ${pct(afterScore)} because your 5 live answers are now included with the work record. The card below carries the final score and the reasons for it.`);
    }
    setRun({ ...run, outcome: data.finalDecision, trace: data.trace, credential: data.credential, metrics: obj(data.metrics).skillEvidence ? data.metrics : run.metrics });
    if (obj(data.viva).token) {
      setViva({ ...obj(data.viva), step: 1 }); setVivaTurns([]); setVivaAnswer("");
      setNotice("Those answers were unclear, so one more round of questions. No card has been issued yet.");
      return;
    }
    setViva(null); setVivaTurns([]); setVivaAnswer("");
    const cred = obj(data.credential);
    if (cred.id) { setCredentialId(text(cred.credentialId ?? cred.id)); setIdentityToken(text(cred.identityToken)); setDisclosureToken(""); setNotice("Your proof card is ready. Recruiters cannot see your name until you choose to share it."); loadMe().catch(() => {}); }
    else setNotice(data.finalDecision === "human_review" ? "A person will review this. You have not been rejected." : `Result: ${text(data.finalDecision).replaceAll("_", " ")}.`);
  }
  async function loadVerify(disclose = false, explicitId = "") { setIsExample(false); const cardId = explicitId || credentialId;
    if (!tokens.verifier) throw new Error("Your session is still starting. Try again in a moment.");
    setVerify(null);
    if (!cardId.trim()) throw new Error("Open the share link the student sent you first.");
    const q = new URLSearchParams({ credentialId: cardId.trim(), discloseIdentity: disclose ? "true" : "false", verifierId: "employer-demo", ...(disclose && disclosureToken ? { disclosureToken } : {}) });
    setVerify(await api(`/api/credential/verify?${q}`, tokens.verifier));
  }
  async function runSearch(skillValue: string, levelValue: string) {
    const q = new URLSearchParams({ skill: skillValue, ...(levelValue ? { level: levelValue } : {}) });
    const data = await api(`/api/recruiter/search?${q}`, "");
    setProfiles(arr(data.profiles));
    setSearchMeta(data);
    setVisibleProfiles(12);
  }
  async function grant() {
    if (!tokens.student) throw new Error("Your session is still starting. Try again in a moment.");
    const granted = await api("/api/disclosure/grant", tokens.student, { method: "POST", body: JSON.stringify({ credentialId, verifierId: "employer-demo", expiresAt: new Date(Date.now() + 86400000).toISOString(), ...(identityToken ? { identityToken } : {}) }) });
    if (typeof granted.disclosureToken === "string") setDisclosureToken(granted.disclosureToken);
    setVerify(null);
    setNotice("This recruiter can now see your name for 24 hours.");
    const q = new URLSearchParams({ credentialId: credentialId.trim(), discloseIdentity: "true", verifierId: "employer-demo", ...(typeof granted.disclosureToken === "string" ? { disclosureToken: granted.disclosureToken } : {}) });
    if (tokens.verifier) setVerify(await api(`/api/credential/verify?${q}`, tokens.verifier));
  }

  const step = obj(run?.credential).id ? 3 : run ? 1 : 0;
  const stepLabels = run?.outcome === "human_review" && !obj(run?.credential).id ? ["Share your work", "Human review", "Get your proof card"] : ["Share your work", "Answer about your work", "Get your proof card"];
  const metricsObj = obj(run?.metrics), skill = obj(metricsObj.skillEvidence), confidence = obj(metricsObj.evidenceConfidence), integrity = obj(run?.integrity);
  const parameters = arr(skill.parameters), trace = arr(run?.trace), evidence = arr(run?.evidence);
  const maxTasks = Math.max(1, ...evidence.map((e) => Number(e.tasks) || 0));
  const activeDays = evidence.filter((e) => Number(e.tasks) > 0).length;
  const integrityReasons = Array.isArray(integrity.reasonCodes) ? (integrity.reasonCodes as string[]) : [];
  const hasCard = !!obj(run?.credential).id;
  const captainText = hasCard ? "Proof card issued" : viva ? "5 questions about your project" : challenge ? "One live question first" : run?.outcome === "human_review" ? "A person will review this" : statusText(run?.outcome);
  const captainWhy = hasCard ? (activeDays < 5 ? "The work record is thin, so record is thin — but no machine pattern was found and the live answer proved ownership, so the card is issued with that limit shown." : "The work is real, no machine pattern was found, and the live answer proved ownership.")
    : viva ? "The work looks real so far. Five short questions about your own project prove it is really yours."
    : challenge ? "The work looks real so far. One quick live question proves it is really yours."
    : run?.outcome === "human_review" ? `Routed to human review because ${integrityReasons.length ? integrityReasons.map(reasonText).join("; ").toLowerCase() : "the agents did not agree enough to issue a card safely"}. This is not a rejection — a person sees the same evidence and decides next.`
    : "The Captain decides after the three agents speak.";
  const agentEvent = (actor: string) => [...trace].reverse().find((t) => text(t.actor) === actor && text(t.event) !== "challenge_evaluated");
  const agentLine = (actor: string) => {
    const t = agentEvent(actor);
    if (!t) return "";
    return [recommendationText(obj(t.details).recommendation), agentSource(t)].filter(Boolean).join(" ");
  };
  const checkers = [
    { name: "Agent 1 · Evidence — enough work?", warn: text(obj(agentEvent("evidence")?.details).recommendation) === "collect_more" || (!!run && activeDays < 5), waiting: !run, body: run ? `${activeDays} active day${activeDays === 1 ? "" : "s"} in the ${evidence.length}-day record${activeDays ? `: ${evidence.filter((e) => Number(e.tasks) > 0).slice(0, 6).map((e) => `${fmtDate(e.date)} (${text(e.tasks)} task${Number(e.tasks) === 1 ? "" : "s"})`).join(", ")}${activeDays > 6 ? ", and more" : ""}` : ""}. ${text(obj(agentEvent("evidence")?.details).recommendation) === "collect_more" ? "More work evidence is needed before this can be called enough." : activeDays < 5 ? (hasCard ? "That is thin evidence on its own — the card was issued only because the live answer proved ownership and no machine pattern was found." : "That is thin evidence — it is not treated as a machine pattern.") : "Enough work to check properly."}` : "Waiting for the work record.", source: agentLine("evidence") },
    { name: "Agent 2 · Integrity — copied or automated?", warn: !!run && (text(integrity.risk) !== "low" || ["deeper_check","human_review"].includes(text(obj(agentEvent("integrity")?.details).recommendation))), waiting: !run, body: !run ? "Waiting." : integrityReasons.length ? integrityReasons.map(reasonText).join(". ") + "." : ["deeper_check","human_review"].includes(text(obj(agentEvent("integrity")?.details).recommendation)) ? "A closer look is needed before this can be called clear." : "No copy or machine pattern found.", source: agentLine("integrity") },
    { name: "Agent 3 · Assessment — really yours?", warn: false, waiting: !hasCard && !agentEvent("assessment"), body: hasCard ? (run?.source === "github" ? "5 viva questions about their own project answered well — the work is really theirs." : "1 live question answered well — the sample work checks out.") : viva ? "Five questions about your own project, below. This agent judges your answers." : challenge ? "One live question remains, below. This agent judges your answer." : run?.outcome === "human_review" ? "Not reached — the Captain sent the case to a person first." : "Waiting for the live question.", source: agentLine("assessment") },
  ];
  const captainRoute = hasCard ? "card" : (challenge || viva) ? "question" : run?.outcome === "human_review" ? "review" : "";

  return <div className="shell">
    <header className="topbar">
      <a className="brand brand-link" href="/" aria-label="Verity home">
        <div className="brand-mark" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 64 64"><path d="M32 6l19 6.5V30c0 13-8 22.3-19 27C21 52.3 13 43 13 30V12.5z" fill="none" stroke="#c8d0d8" strokeWidth="4"/><path d="M21.5 32.5l7.5 7.5L44 24.5" fill="none" stroke="#a3e635" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round"/></svg></div>
        <div className="brand-name">Verity</div>
      </a>
      <nav className="topnav" aria-label="Main">
        <div className="nav-group" role="group" aria-label="Main screens">
          {(text(account?.role) === "recruiter"
            ? [["recruiter", "Find students"], ["employer", "Verify a card"], ["account", "My profile"]]
            : [["student", "My verification"], ["account", "My profile"], ["employer", "Verify a card"]]
          ).map(([id, label]) =>
            <button key={id} aria-selected={tab === id} onClick={() => switchTab(id)}>{icon(portalIcons[id])}{label}</button>)}
        </div>
      </nav>
      <div className="topbar-right">
        <span className="synthetic"><span className={`dot ${status && obj(status.llm).configured ? "on" : ""}`} />{githubUsername.trim() || run?.source === "github" ? "Real public GitHub work" : "Verified work records"}</span>
        <button className="account-btn" aria-selected={tab === "account"} onClick={() => switchTab("account")}>{icon(portalIcons.account)}{authLoading ? "Account" : account ? text(account.displayName) || "My profile" : "Sign in"}</button>
      </div>
    </header>
    <div className="main">
    <main className="wrap">
      {tab === "student" && <section className="hero">
        <h1>Check the work. Get <em>proof.</em></h1>
        <p>Three AI agents check 90 days of real work. The Captain decides — proof card or fair human review, never an auto-rejection.</p>
        <ol className="steps" aria-label="How it works">
          {stepLabels.map((label, i) =>
            <li key={label} className={step > i ? "done" : step === i ? "current" : ""}><span>{step > i ? "✓" : i + 1}</span>{label}</li>)}
        </ol></section>}
      {authLoading && <section className="panel skeleton-panel" aria-live="polite" aria-label="Loading"><div className="skeleton-line w40"/><div className="skeleton-line w70"/><div className="skeleton-grid"><div className="skeleton-box"/><div className="skeleton-box"/></div><p className="hint">Loading your account…</p></section>}
      {!authLoading && <>{errorBox("global")}
      {notice && <div className="notice ok" role="status"><span>{notice}</span><button type="button" className="notice-close" aria-label="Dismiss message" onClick={() => setNotice("")}>×</button></div>}

      {tab === "student" && <div className={`grid stage-${busy ? "working" : run ? "result" : "info"}`}>
        <section className="panel" aria-labelledby="start-h"><h2 id="start-h">Connect your work</h2>
          <p className="sub">Connect your real public GitHub work. Recruiters see the work, never your username.</p>
          <label htmlFor="github-username"><GithubMark />GitHub username <span className="hint">(coding work — recruiters never see it)</span></label>
          <input id="github-username" value={githubUsername} maxLength={39} onChange={(e) => { setGithubUsername(e.target.value); setPersona(""); }} placeholder="e.g. your-github-name" autoComplete="off" />
          <p className="hint">GitHub is Verity's work-record source today. Only your public work is read, with your permission: 90 days of activity plus your README, code, commits and pull requests, so agents judge the real work, not just counts.</p>
          <p className="hint"><b>Whose work is it?</b> Enter your own GitHub username. Today we read that public work directly and do not separately prove the username is yours — that limit is stated, not hidden. The card is bound to your Verity account, and the 5 live questions about that exact work are what a borrowed username cannot answer for you. GitHub sign-in to prove ownership is the next step.</p>
          <label htmlFor="student-name">Your name <span className="hint">(recruiters cannot see it until you reveal it)</span></label>
          <input id="student-name" value={studentName} maxLength={60} onChange={(e) => setStudentName(e.target.value)} placeholder="Your name" autoComplete="name" />
          <div className="demo-cases">
            <h3>See it decide — one click, sample cases</h3>
            <p className="hint">Labelled synthetic 30-day records, checked live by the same agents. Genuine goes to one live question, padded and fake are flagged for a person — never auto-rejected. Your real GitHub check above is the product; these only show the decisions.</p>
            <div className="personas">{mainPersonas.map(([id, label, desc]) =>
              <button key={id} type="button" className="persona" disabled={!!busy || !tokens.student} onClick={() => { selectPersona(id); setConsent(true); act("start", () => start(id), "student"); }}><span className="persona-copy"><b>{label}</b><span>{desc}</span><span className="hint">Run this case →</span></span></button>)}</div>
            <details className="more-cases"><summary>More sample cases</summary>
              <div className="personas">{morePersonas.map(([id, label, desc]) =>
                <button key={id} type="button" className="persona" disabled={!!busy || !tokens.student} onClick={() => { selectPersona(id); setConsent(true); act("start", () => start(id), "student"); }}><span className="persona-copy"><b>{label}</b><span>{desc}</span><span className="hint">Run this case →</span></span></button>)}</div>
            </details>
          </div>
          {!!obj(me?.card).credentialId && !hasCard && <div className="notice ok" role="status"><span><b>You are already verified.</b> Your current card shows Work {pct(obj(me?.card).workScore)}, valid until {fmtDate(obj(me?.card).expiresAt)}. Checking again only replaces it if a new card is issued — the old card and its score stay live until then, so a lower re-check never silently changes what recruiters see.</span></div>}
          <label className="consent"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> I agree to share this work history for verification. My name and GitHub username stay hidden until I choose to reveal my name.</label>
          <button className="btn big" disabled={!!busy || !tokens.student || !consent || (!githubUsername.trim() && !persona) || usage?.remaining === 0} onClick={() => act("start", start)}>{busy === "start" ? <><span className="spinner" />Checking your work…</> : persona ? "Check evaluation case" : "Check my GitHub work"}</button>
          {usage && typeof usage.remaining === "number" && <p className="usage-line" role="status"><span className={`usage-pill${usage.remaining === 0 ? " empty" : ""}`}>{usage.remaining} of {text(usage.limit)} checks left today</span>{usage.remaining === 0 ? " You have used all 20 checks for today. Your checks come back tomorrow." : " One check uses one of today's 20."}</p>}
          <p className="hint">{!githubUsername.trim() && !persona ? "Enter your GitHub username above to begin. " : !consent ? "Tick the permission box above to begin. " : ""}Takes about a minute. Nothing is shared without your permission.</p>
          <div className="flow-next"><h3>What happens next</h3><ol>
            <li><span>1</span><div><b>Agents check your work</b><p>90 days of public GitHub work, counted on 12 parameters.</p></div></li>
            <li><span>2</span><div><b>Answer 5 questions</b><p>Short questions about your own project. Each follows your answer.</p></div></li>
            <li><span>3</span><div><b>Share your proof card</b><p>Recruiters see the work first. Your name stays hidden until you reveal it.</p></div></li>
          </ol><p className="hint">Never auto-rejected. If anything looks unclear, a person reviews it.</p></div>
        </section>
        <div>
          {(busy === "start" || busy === "challenge" || busy === "viva") && <section className="panel working" aria-live="polite" aria-label="Agents working">
            <h2>{busy === "start" ? "Agents are checking your work…" : busy === "viva" ? "Agent 3 is reading your answer…" : "Agent 3 is judging your answer…"}</h2>
            <ol className="working-steps">
              {(busy === "start"
                ? [["Agent 1 · Evidence", "Reading your real work — README, code, commits and pull requests — plus 90 days of activity counted on 12 parameters."], ["Agent 2 · Integrity", "Looking for copied or automated patterns — same timing every day, padded work, repeated tasks."], ["Captain", "Reading both agents, then choosing the route — proof card, 5 questions, or fair human review. Never auto-reject."]]
                : [["Agent 3 · Assessment", "Comparing your answer with your actual project — does the explanation match the work?"], ["Captain", "Choosing the next step from Agent 3 — card, another question, or human review."]]
              ).map(([name, what], i, all) => { const state = i < Math.min(workStep, all.length - 1) ? "done" : i === Math.min(workStep, all.length - 1) ? "active" : "queued"; return <li key={name} className={state} aria-current={state === "active" ? "step" : undefined}><span className="working-dot" aria-hidden="true">{state === "done" ? "✓" : ""}</span><div><b>{name} <small className="work-state">{state === "done" ? "done" : state === "active" ? "working now" : "next"}</small></b><p>{what}{state === "active" && <span className="typing" aria-hidden="true"><i /><i /><i /></span>}</p></div></li>; })}
            </ol>
            {busy === "start" && githubUsername.trim() && <div className="rag-evidence" aria-label="Evidence being read"><span>Reading: README</span><span>Source code</span><span>Commits</span><span>Pull requests</span><span>90 days of activity</span></div>}
            <p className="hint" role="status">Step {Math.min(workStep + 1, busy === "start" ? 3 : 2)} of {busy === "start" ? 3 : 2} — this runs live, each agent answers in turn, then their decisions appear below. It can take up to a minute.</p>
          </section>}
          {!run && busy !== "start" && <section className="panel agents-preview" aria-label="Three AI agents"><h2>Three AI agents will speak here</h2><ol className="agent-preview-list"><li><span>1</span><div><b>Agent 1 · Evidence</b><p>Is there enough real work?</p></div></li><li><span>2</span><div><b>Agent 2 · Integrity</b><p>Does it look copied or automated?</p></div></li><li><span>3</span><div><b>Agent 3 · Assessment</b><p>Can you explain your own work live?</p></div></li></ol><p className="captain-preview"><b>Then the Captain chooses</b> — proof card, another question, or human review.</p></section>}
          {run && <>
            <section className="panel"><h2>What the three AI agents found</h2>
              <p className="sub"><b>{text(obj(run.persona).displayName)}</b> · {text(obj(run.persona).skill)} · {run.source === "github" ? "real public GitHub work, username hidden" : "sample work record"}</p>
              {!!obj(run.rag).chunks && <><p className="hint">Evidence read before judging: {text(obj(run.rag).chunks)} chunks from {text(obj(run.rag).documents)} of your public work documents, retrieved and cited for every agent and viva question. Repo names and file paths stay with you — recruiters never see them.</p>
              <div className="rag-evidence" aria-label="Evidence the agents read">
                {(Array.isArray(obj(run.rag).kindsObserved) ? obj(run.rag).kindsObserved as string[] : []).map((k) => <span key={k}>✓ {({ readme: "README", code: "Source code", commit: "Commits", pull_request: "Pull requests", repo: "Project record" } as Record<string,string>)[k] ?? k}</span>)}
                {(Array.isArray(obj(run.rag).kindsNotObserved) ? obj(run.rag).kindsNotObserved as string[] : []).map((k) => <span key={k} className="not-seen">Not observed: {({ readme: "README", code: "Source code", commit: "Commits", pull_request: "Pull requests", repo: "Project record" } as Record<string,string>)[k] ?? k}</span>)}
              </div></>}
              <div className={`captain ${run.outcome === "human_review" && !hasCard ? "review" : ""}`}><small>Captain · chooses the next step</small><strong>{captainText}</strong><p>{captainWhy}</p>
                <ol className="route" aria-label="Captain routing">{[["card", "Proof card"], ["question", "Another question"], ["review", "Human review"]].map(([id, label]) => <li key={id} className={captainRoute === id ? "chosen" : ""} aria-current={captainRoute === id ? "step" : undefined}>{captainRoute === id ? "→ " : ""}{label}</li>)}</ol>
                <p className="route-note">Why this route: {captainRoute === "card" ? "work evidence was enough, no machine pattern held up, and ownership was proved live." : captainRoute === "question" ? "work evidence looks real, but ownership is not proved yet — so questions come before any card." : captainRoute === "review" ? "a concern or disagreement needs a person before any card can be issued." : "the agents speak first, then the Captain picks one route."} The agents recommend. The Captain routes. Score and card rules stay fixed in code — an AI agent alone cannot issue a card.</p></div>
              <ol className="checkers">{checkers.map((c, i) => <li key={c.name} className={`${c.warn ? "warn" : ""} ${c.waiting ? "waiting" : ""}`} style={{ animationDelay: `${i * 160}ms` }}><span className="tick" aria-hidden="true">{c.waiting ? "…" : c.warn ? "!" : "✓"}</span><div><b>{c.name}</b><p>{c.body}</p>{c.source && <p className="agent-source">{c.source}</p>}</div></li>)}</ol>
              {run.outcome === "human_review" && !hasCard && <div className="next-steps" role="status"><h3>What happens next</h3>
                <ol><li><b>Wait for a person.</b> A reviewer looks at the same evidence the agents saw and decides. There is no fixed wait time yet — keep your reference below and check back here.</li>
                <li><b>Your reference:</b> <code>{text(run.verificationId).slice(0, 8)}</code> — quote it if you ask about this case.</li>
                <li><b>Share status:</b> no proof card exists yet, so there is nothing to share with a recruiter until the review finishes.</li>
                <li><b>Meanwhile:</b> more public work over the coming days makes the next check stronger. You have not been rejected.</li></ol></div>}
              <div className="kpis">
                <div className="kpi"><small>Work</small><strong>{pct(skill.aggregateScore)}</strong><span>Based on your activity</span></div>
                <div className="kpi blue"><small>Record completeness</small><strong>{pct(confidence.score)}</strong><span>{run.outcome === "human_review" ? "Complete records can still be fake — trust check decides" : "How complete the record is — not trust"}</span></div>
                <div className={`kpi kpi-trust ${text(integrity.risk) === "low" ? "" : text(integrity.risk) === "high" ? "red" : "amber"}`}><small>Concern</small><strong>{trustText(integrity.risk)}</strong><span>{Array.isArray(integrity.reasonCodes) && integrity.reasonCodes.length ? (integrity.reasonCodes as string[]).map(reasonText).join(" · ") : "No concerns found"}</span></div>
              </div>
              {Array.isArray(run.scoreReasons) && (run.scoreReasons as string[]).length > 0 && <div className="next-steps"><h3>Why these scores</h3><ul className="proves">{(run.scoreReasons as string[]).map((r) => <li key={r}>{scoreReasonText(r)}</li>)}</ul></div>}
              <p className="hint score-note">{scoreNote || "Work is how strong the activity looks. Record completeness is only how much record was seen — a complete record can still be fake. The trust check beside it says whether anything looked fake. A thin record can still be genuine."}</p>
              <details className="access"><summary>See the detail — activity and scores</summary>
              {arr(run.parameters).length > 0 && <><h3>12 work parameters — evidence and reasons</h3>
              <table><thead><tr><th>Parameter</th><th>Score</th><th>Evidence</th></tr></thead>
                <tbody>{arr(run.parameters).map((p) => <tr key={text(p.id)}><td>{text(p.label)}</td>
                  <td className="score-cell"><div className="bar"><i className={Number(p.score) >= 0.45 ? "" : Number(p.score) >= 0.3 ? "mid" : "low"} style={{ "--w": pct(p.score) } as CSSProperties} /></div>{pct(p.score)}</td>
                  <td>{text(p.evidence)}<br /><span className="hint">{text(p.reason)}</span></td></tr>)}</tbody></table></>}
              <h3>Your activity over time</h3>
              <p className="sub">{evidence.filter((e) => Number(e.tasks) > 0).length} active days · {evidence.reduce((n, e) => n + (Number(e.tasks) || 0), 0)} tasks finished · {run.source === "github" ? "public contributions counted" : `${evidence.reduce((n, e) => n + (Number(e.hours) || 0), 0)} hours of work`}. Each bar is one day; taller means more tasks finished.</p>
              <div className="chart">
                <div className="timeline" role="img" aria-label={`${evidence.length} days of activity`} >
                  {evidence.map((e, i) => <i key={i} className={Number(e.tasks) > 0 ? "active" : ""} style={{ height: `${Math.max(4, (Number(e.tasks) / maxTasks) * 100)}%`, animationDelay: `${i * 22}ms` }} title={`${fmtDate(e.date)}: ${text(e.tasks)} tasks, ${text(e.hours)} hours`} />)}
                </div>
                <div className="chart-axis"><span>{fmtDate(evidence[0]?.date)}</span><span>{evidence.length} days</span><span>{fmtDate(evidence[evidence.length - 1]?.date)}</span></div>
              </div>
              <h3>How your work was assessed</h3>
              <table><thead><tr><th>Area</th><th>Score</th><th>What it affects</th></tr></thead>
                <tbody>{parameters.map((p) => { const notYet = text(p.parameter) === "live_challenge" && !obj(run.credential).id && Number(p.score) === 0; return <tr key={text(p.parameter)}><td>{areaText(p.parameter)}</td>
                  <td className="score-cell">{notYet ? <span className="badge grey">Not yet</span> : <><div className="bar"><i className={Number(p.score) >= 0.45 ? "" : Number(p.score) >= 0.3 ? "mid" : "low"} style={{ "--w": pct(p.score) } as CSSProperties} /></div>{pct(p.score)}</>}</td>
                  <td>{p.contributesToSkillEvidence ? <span className="badge">Your work score</span> : <span className="badge grey">Completeness only</span>}</td></tr>; })}</tbody></table>
              </details>
            </section>
            {challenge && <section className="panel" aria-labelledby="ch-h" ref={challengeRef}><div className="row between"><h2 id="ch-h">One live question</h2>
              {timerReady
                ? <span className={`timer ${seconds <= 30 ? "urgent" : ""}`} aria-live="polite"><span className="dot" />{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>
                : <button type="button" className="btn small secondary" onClick={() => setTimerReady(true)}>I am ready — start timer</button>}</div>
              <p className="sub"><b>Timed:</b> you get 2 minutes, and the clock starts only when you press “I am ready — start timer” above. Read the task first. This short task shows the work is really yours — it is not an exam.</p>{errorBox("challenge")}<p>{text(challenge.prompt)}</p>
              <p className="sub">Worked examples: {arr(challenge.visibleTests).map((t) => `numbers ${(Array.isArray(t.input) ? t.input.join(", ") : text(t.input))} → answer ${text(t.expected)}`).join(" · ")}</p>
              <label htmlFor="explanation">Explain your approach</label>
              <textarea id="explanation" value={explanation} onChange={(e) => setExplanation(e.target.value)} placeholder="In your own words: how did you solve it?" />
              <p className="hint">Your answer is checked automatically. A short explanation helps us understand your thinking.</p>
              <button className="btn" disabled={!!busy || !timerReady || seconds === 0} onClick={() => act("challenge", submitChallenge, "challenge")}>{busy === "challenge" ? <><span className="spinner" />Checking…</> : "Submit answer"}</button>
            </section>}
            {viva && <section className="panel viva-panel" aria-labelledby="viva-h" ref={vivaRef}><div className="row between"><h2 id="viva-h">About your own work</h2>
              <span className="badge">Question {text(viva.step)} of {text(viva.total)}</span></div>
              <p className="sub">Five short questions about your own project{viva.project ? <> <b>{text(viva.project)}</b></> : ""}. Each next question follows from your answer. This is not an exam — the person who built it can answer in 2-3 lines.</p>
              {arr(run.parameters).length>0 && <div className="viva-params"><h3>What your work already shows</h3><ul>{arr(run.parameters).slice(0,6).map((p)=><li key={text(p.id)}><span>{text(p.label)}</span><b>{pct(p.score)}</b></li>)}</ul><p className="hint">These 12 work parameters and your 5 answers together decide the card. Score reasons will be printed on the card.</p></div>}
              {errorBox("viva")}
              {vivaTurns.length > 0 && <ol className="trace">{vivaTurns.map((t, i) => <li key={i}><time>Q{i + 1}</time><div><b>{text(t.question)}</b><p>{text(t.answer)}</p></div></li>)}</ol>}
              <p><b>{text(viva.question)}</b></p>
              <label htmlFor="viva-answer">Your answer</label>
              <textarea id="viva-answer" value={vivaAnswer} onChange={(e) => setVivaAnswer(e.target.value)} placeholder="In your own words…" />
              <button className="btn" disabled={!!busy} onClick={() => act("viva", submitViva, "viva")}>{busy === "viva" ? <><span className="spinner" />Agent 3 is reading…</> : Number(viva.step) >= Number(viva.total) ? "Submit last answer" : "Next question"}</button>
            </section>}
            {obj(run.credential).id && <section className="card">
              <div className="seal" aria-hidden="true"><div><b>VERIFIED</b><br /><span>CHECKED WORK</span></div></div>
              <h3>Your proof card</h3>
              <p className="can-do">Can do: {text(obj(run.credential).skill)} — proved by {activeDays} active day{activeDays === 1 ? "" : "s"} of real work and live answers about that work.</p>
              <p className="card-sub">Share this card with recruiters. They see your work first — your name only if you share it. No photo, no date of birth, no address, no phone — ever.</p>
              <CardFront cred={{ ...obj(run.credential), workScore: obj(run.credential).workScore ?? skill.aggregateScore }} nameLabel="Name hidden from recruiters" />
              <dl className="dl">
                <dt>Work period</dt><dd>{fmtDate(obj(obj(run.credential).evidencePeriod).start)} to {fmtDate(obj(obj(run.credential).evidencePeriod).end)}</dd>
                <dt>Why this score</dt><dd>{Array.isArray(obj(run.credential).scoreReasons) && (obj(run.credential).scoreReasons as string[]).length ? (obj(run.credential).scoreReasons as string[]).map(scoreReasonText).join(" ") : "Work, record completeness and trust are shown separately above."}</dd>
                <dt>Your name</dt><dd>{["Your name", ""].includes(text(obj(run.persona).displayName)) ? "Not added yet — add it in My profile when you are ready to reveal it." : text(obj(run.persona).displayName)} — <b>Name hidden</b> from recruiters. No college, no GitHub username, no repo names are shared.</dd>
                <dt>सारांश (Hindi)</dt><dd lang="hi">यह कार्ड आपके जाँचे गए कार्य का सार है। नाम तभी दिखेगा जब आप स्वयं अनुमति दें।</dd>
</dl>
              {arr(obj(run.credential).parameters).length > 0 && <details className="access"><summary>Card detail — 12 parameters and score reasons</summary>
                {Array.isArray(obj(run.credential).scoreReasons) && <ul className="proves">{(obj(run.credential).scoreReasons as string[]).map((r) => <li key={r}>{scoreReasonText(r)}</li>)}</ul>}
                <table><thead><tr><th>Parameter</th><th>Score</th><th>Evidence</th></tr></thead>
                <tbody>{arr(obj(run.credential).parameters).map((p) => <tr key={text(p.label)}><td>{text(p.label)}</td><td><b>{paramVerdict(p)}</b> · {pct(p.score)}</td><td>{text(p.evidence)}<br /><span className="hint">{text(p.reason)}</span></td></tr>)}</tbody></table>
                <h4>{run.source === "github" ? "Understanding (5 viva questions answered)" : "Understanding (1 live question answered)"}</h4><p>{checkers[2].body} {checkers[2].source}</p>
                <h4>Agent opinions</h4><ul className="proves">{checkers.map((c) => <li key={c.name}><b>{c.name}:</b> {c.body}</li>)}</ul>
                <h4>Source and how much was seen</h4><p>{run.source === "github" ? "Real public GitHub work (username and repo names never shared)" : "Labelled sample work record"} · {activeDays} active days seen in a {evidence.length}-day window · {evidence.reduce((n, e) => n + (Number(e.tasks) || 0), 0)} tasks counted. Work outside this source was not seen and is not claimed.</p>
                <p className="hint">Recruiters see this same detail. No repo names, no username, no name, no photo, no date of birth, no address, no phone.</p></details>}
              <div className="card-qr"><img src={`/api/credential/qr?card=${encodeURIComponent(text(obj(run.credential).credentialId ?? obj(run.credential).id))}`} alt="QR code that opens this proof card with your name hidden" width={120} height={120} /><p className="hint">Scan to check this card. The QR opens the same name-hidden share link — it carries no name, photo or contact details.</p></div>
              <label htmlFor="share-link">Your share link</label><input id="share-link" readOnly value={typeof window !== "undefined" ? `${window.location.origin}/app?tab=employer&card=${encodeURIComponent(text(obj(run.credential).credentialId ?? obj(run.credential).id))}` : ""} onFocus={(e) => e.target.select()} /><p className="hint">Send this link to a recruiter. It opens your card with your name hidden.</p><div className="card-actions"><button className="btn" onClick={() => act("copy", async () => { const link = `${window.location.origin}/app?tab=employer&card=${encodeURIComponent(text(obj(run.credential).credentialId ?? obj(run.credential).id))}`; if (navigator.share) { await navigator.share({ title: "My Verity proof card", text: "Check my verified work — my name stays hidden until I reveal it.", url: link }); setNotice("Share link ready. The employer just opens it — no code to type."); } else { await navigator.clipboard.writeText(link); setNotice("Share link copied. Send it to a recruiter — they just open it, no code to type."); } })}>Share link</button>
                <button className="btn secondary" onClick={() => { const id = text(obj(run.credential).credentialId ?? obj(run.credential).id); setCredentialId(id); switchTab("employer"); act("verify", () => loadVerify(false, id), "employer"); }}>See recruiter view</button>
                <button className="btn secondary" onClick={() => downloadCard({ ...obj(run.credential), workScore: obj(run.credential).workScore ?? skill.aggregateScore }, "Name hidden from recruiters", "png")}>Download image</button>
                <button className="btn secondary" onClick={() => downloadCard({ ...obj(run.credential), workScore: obj(run.credential).workScore ?? skill.aggregateScore }, "Name hidden from recruiters", "pdf")}>Download PDF</button>
                <span className="spacer" /><button className="btn text-btn" disabled={!!busy} onClick={() => setConfirm({ title: "Reveal your name?", body: "This one recruiter can see your name for 24 hours. Everyone else still sees only your work.", action: "Reveal my name", run: () => act("grant", grant) })}>Reveal my name</button>
                <button className="btn text-btn" disabled={!!busy} onClick={() => setConfirm({ title: "Stop sharing your name?", body: "Every name reveal ends now. Recruiters will again see only your work, with your name hidden.", action: "Stop sharing", run: () => act("stop", async () => { await api("/api/disclosure/revoke", tokens.student, { method: "POST", body: JSON.stringify({ credentialId, ...(identityToken ? { identityToken } : {}) }) }); setDisclosureToken(""); setNotice("Name sharing stopped. Recruiters now see only your work — name hidden."); }) })}>Stop sharing</button>
                <button className="btn text-btn" disabled={!!busy} onClick={() => act("views", async () => { const d = await api("/api/credential/audit", tokens.student, { method: "POST", body: JSON.stringify({ credentialId, ...(identityToken ? { identityToken } : {}) }) }); setCardViews(arr(d.events)); })}>Who saw my card</button>
                <button className="btn danger-outline" disabled={!!busy} onClick={() => setConfirm({ title: "Revoke this card?", body: "Recruiters will see this card as no longer valid. This cannot be undone.", action: "Revoke card", danger: true, run: () => act("revoke", async () => { await api("/api/credential/revoke", tokens.student, { method: "POST", body: JSON.stringify({ credentialId, ...(identityToken ? { identityToken } : {}) }) }); setNotice("This card has been revoked. Recruiters will see it as no longer valid."); }) })}>Revoke card</button></div>
              {cardViews !== null && <div className="next-steps"><h3>Who saw my card</h3>{cardViews.length === 0 ? <p className="hint">Nobody has opened your card yet.</p> : <><p className="hint">{cardViews.filter((v) => text(v.event) === "credential_verified").length} card check(s) · {cardViews.filter((v) => v.nameSeen).length} time(s) your name was seen. Latest first.</p><ul className="proves">{cardViews.map((v, i) => <li key={i}>{fmtDate(v.at)} {new Date(text(v.at)).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} — {text(v.event) === "credential_verified" ? (v.nameSeen ? "A recruiter checked your card and saw your name (you revealed it)." : "A recruiter checked your card. Name hidden.") : text(v.event) === "disclosure_granted" ? "You revealed your name for 24 hours." : text(v.event) === "disclosure_stopped" ? "You stopped name sharing." : text(v.event) === "credential_revoked" ? "You revoked this card." : "Card activity recorded."}</li>)}</ul></>}</div>}
            </section>}
            <section className="panel"><details className="access"><summary>How this decision was made</summary><p className="sub">Every check behind your result, in order.</p>
              <ol className="trace">{trace.map((t, i) => <li key={text(t.id)} style={{ animationDelay: `${i * 90}ms` }}><time>{new Date(text(t.occurredAt)).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</time>
                <div><b>{traceText(t).title}</b>
                  <p>{traceText(t).body}</p></div></li>)}</ol></details>
            </section>
          </>}
        </div>
      </div>}


      {tab === "account" && <section className="panel account-panel">
        {authLoading ? <div aria-live="polite"><h2>Loading your account…</h2><p className="sub"><span className="spinner" /> One moment — checking whether you are signed in.</p></div> : !account ? <>
          <div className="brand" aria-hidden="true"><div className="brand-mark"><svg width="26" height="26" viewBox="0 0 64 64"><path d="M32 6l19 6.5V30c0 13-8 22.3-19 27C21 52.3 13 43 13 30V12.5z" fill="none" stroke="#101613" strokeWidth="4"/><path d="M21.5 32.5l7.5 7.5L44 24.5" fill="none" stroke="#65a30d" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round"/></svg></div><div className="brand-name" style={{ color: "#101613" }}>Verity</div></div>
          <h2>{authForm.mode === "register" ? "Create your account" : "Sign in"}</h2>
          <p className="sub">Students keep their profile and proof card here. Recruiters search verified work without seeing names.</p>
          <div className="row" role="tablist" aria-label="Account type">
            {[["student", "I am a student"], ["recruiter", "I am a recruiter"]].map(([r, label]) =>
              <button key={r} className={`btn small ${authForm.role === r ? "" : "secondary"}`} aria-pressed={authForm.role === r} onClick={() => setAuthForm({ ...authForm, role: r })}>{label}</button>)}
          </div>
          <label htmlFor="auth-name">Your name</label>
          <input id="auth-name" value={authForm.name} maxLength={60} onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })} autoComplete="name" />
          {authForm.role === "recruiter" && <><label htmlFor="auth-company">Company</label>
          <input id="auth-company" value={authForm.company} maxLength={80} onChange={(e) => setAuthForm({ ...authForm, company: e.target.value })} autoComplete="organization" /></>}
          <label htmlFor="auth-email">Email</label>
          <input id="auth-email" type="email" value={authForm.email} maxLength={160} onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })} autoComplete="email" />
          <label htmlFor="auth-password">Password</label>
          <input id="auth-password" type="password" value={authForm.password} maxLength={200} onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })} autoComplete={authForm.mode === "register" ? "new-password" : "current-password"} />
          {errorBox("account")}
          <div className="row">
            <button className="btn" disabled={!!busy || !authForm.email || authForm.password.length < 8 || (authForm.mode === "register" && !authForm.name.trim())}
              onClick={() => act("auth", async () => { await api(`/api/auth/${authForm.mode}`, "", { method: "POST", body: JSON.stringify(authForm) }); await loadMe(); setNotice(authForm.role === "student" ? "Welcome. Connect your GitHub work to get your proof card." : "Welcome. Search verified students by skill — names stay hidden."); switchTab(authForm.role === "student" ? "student" : "recruiter"); }, "account")}>
              {authForm.mode === "register" ? "Create account" : "Sign in"}</button>
            <button className="btn secondary" onClick={() => setAuthForm({ ...authForm, mode: authForm.mode === "register" ? "login" : "register" })}>
              {authForm.mode === "register" ? "I already have an account" : "Create a new account"}</button>
          </div>
          <p className="hint">Password is stored hashed. Nobody sees your name in search until you approve it.</p>
        </> : <>
          <h2>{text(account.displayName)}</h2>
          <p className="sub">{text(account.email)} · {text(account.role) === "recruiter" ? `Recruiter${account.company ? ` · ${text(account.company)}` : ""}` : "Student"}</p>
          {errorBox("account")}
          {text(account.role) === "student" && <>
            <label htmlFor="profile-name">Name <span className="hint">(hidden from recruiters)</span></label>
            <input id="profile-name" value={studentName} maxLength={60} onChange={(e) => setStudentName(e.target.value)} />
            <label htmlFor="profile-github">GitHub username <span className="hint">(hidden from recruiters)</span></label>
            <input id="profile-github" value={githubUsername} maxLength={39} onChange={(e) => setGithubUsername(e.target.value)} />
            <label htmlFor="profile-skill-input">Skill</label>
            <input defaultValue={text(account.skill)} maxLength={60} id="profile-skill-input" />
            <div className="row">
              <button className="btn secondary" disabled={!!busy} onClick={() => act("profile", async () => { const skill = (document.getElementById("profile-skill-input") as HTMLInputElement)?.value ?? ""; await api("/api/profile", "", { method: "PATCH", body: JSON.stringify({ name: studentName, skill, githubUsername, company: "" }) }); await loadMe(); setNotice("Profile saved."); }, "account")}>Save profile</button>
              <button className="btn" onClick={() => switchTab("student")}>{obj(me?.card).credentialId ? "Re-check my work" : "Get my proof card"}</button>
            </div>
            {obj(me?.card).credentialId ? <div className="next-steps"><h3>My proof card<VerifiedBadge /></h3>
              <dl className="dl"><dt>Skill</dt><dd>{text(obj(me?.card).skill)}</dd>
              <dt>Work</dt><dd>{pct(obj(me?.card).workScore)}</dd>
              <dt>Record completeness</dt><dd>{pct(obj(me?.card).confidence)} · {trustText(obj(me?.card).integrityStatus)}</dd>
              <dt>Valid until</dt><dd>{fmtDate(obj(me?.card).expiresAt)}{obj(me?.card).revoked ? " · Revoked" : ""}</dd>
              <dt>Name</dt><dd><b>Name hidden</b> in search. Recruiters must ask, you decide.</dd></dl>
              {obj(me?.card).credentialId ? <div className="row"><button className="btn secondary" onClick={() => { setCredentialId(text(obj(me?.card).credentialId)); switchTab("employer"); act("verify", () => loadVerify(false, text(obj(me?.card).credentialId)), "employer"); }}>Preview as recruiter</button><button className="btn secondary" onClick={() => act("copy2", async () => { await navigator.clipboard.writeText(`${window.location.origin}/app?tab=employer&card=${encodeURIComponent(text(obj(me?.card).credentialId))}`); setNotice("Share link copied."); })}>Copy share link</button></div> : null}
            </div> : <div className="empty"><b>No proof card yet</b>Connect your GitHub work and answer 5 short questions about your project. Your card will stay here.</div>}
            <h3>Name requests</h3>
            {arr(me?.revealRequests).length === 0 ? <p className="hint">No recruiter has asked for your name yet.</p> :
              <ul className="proves">{arr(me?.revealRequests).map((r) => <li key={text(r.id)}>{text(r.company)} asked to see your name — {text(r.status)}.
                {text(r.status) === "pending" && <span className="row" style={{ display: "inline-flex", marginLeft: 8 }}>
                  <button className="btn small" disabled={!!busy} onClick={() => act("reveal", async () => { await api("/api/student/reveal-decision", "", { method: "POST", body: JSON.stringify({ requestId: r.id, approve: true }) }); await loadMe(); setNotice("Name shared with this recruiter for 24 hours."); }, "account")}>Approve</button>
                  <button className="btn small secondary" disabled={!!busy} onClick={() => act("reveal", async () => { await api("/api/student/reveal-decision", "", { method: "POST", body: JSON.stringify({ requestId: r.id, approve: false }) }); await loadMe(); setNotice("Request denied. Your name stays hidden."); }, "account")}>Deny</button></span>}
              </li>)}</ul>}
            <h3>Who saw my card</h3>
            {arr(me?.audit).length === 0 ? <p className="hint">Nobody has opened your card yet.</p> :
              <><p className="hint">{arr(me?.audit).filter((v) => text(v.event) === "credential_verified").length} card check(s) · {arr(me?.audit).filter((v) => v.nameSeen).length} time(s) your name was seen. Latest first.</p><ul className="proves">{arr(me?.audit).slice(0, 10).map((v, i) => <li key={i}>{fmtDate(v.at)} {new Date(text(v.at)).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} — {text(v.event) === "credential_verified" ? (v.nameSeen ? "Card checked, name seen (you approved)." : "Card checked. Name hidden.") : text(v.event) === "reveal_requested" ? "A recruiter asked for your name." : text(v.event).replaceAll("_", " ")}</li>)}</ul></>}
          </>}
          {text(account.role) === "recruiter" && <>
            <p className="sub">Search verified students by skill. Names stay hidden until a student approves your request.</p>
            <button className="btn" onClick={() => switchTab("recruiter")}>Find students</button>
            <h3>My shortlist</h3>
            {arr(me?.shortlist).length === 0 ? <p className="hint">No students shortlisted yet.</p> :
              <ul className="proves">{arr(me?.shortlist).map((pr) => <li key={text(pr.credentialId)}>{text(pr.skill)} · Work {pct(pr.workScore)} · {pr.revealedName ? text(pr.revealedName) : "Name hidden"}<VerifiedBadge /></li>)}</ul>}
          </>}
          <div className="row"><button className="btn secondary" disabled={!!busy} onClick={() => act("logout", async () => { await api("/api/auth/logout", "", { method: "POST", body: "{}" }); setAccount(null); setMe(null); setNotice("Signed out."); }, "account")}>Sign out</button></div>
        </>}
      </section>}

      {tab === "recruiter" && <section className="panel recruiter-panel">
        <h2>Find verified students</h2>
        <p className="sub">Search by skill only — no name, no college, no GitHub username. Judge the work first, then ask for the name.</p>
        {!account || text(account.role) !== "recruiter" ? <div className="empty"><b>Recruiter account needed</b>{account ? "You are signed in as a student. Sign out first, then create a recruiter account to search verified students." : "Create a recruiter account to search verified students."}
          <div className="gate-preview"><h3>Preview — what recruiters see</h3><dl className="dl"><dt>Skill</dt><dd>TypeScript programming · Name hidden</dd><dt>Work</dt><dd>77% · Record completeness 85% · No concerns</dd><dt>Next step</dt><dd>Shortlist first, then request the name. Student decides.</dd></dl></div><div className="row">{account
            ? <button className="btn" disabled={!!busy} onClick={() => act("logout", async () => { await api("/api/auth/logout", "", { method: "POST", body: "{}" }); setAccount(null); setMe(null); setAuthForm({ ...authForm, role: "recruiter", mode: "register" }); setNotice("Signed out. Now create your recruiter account."); switchTab("account"); }, "recruiter")}>Sign out and create recruiter account</button>
            : <button className="btn" onClick={() => { setAuthForm({ ...authForm, role: "recruiter", mode: "register" }); switchTab("account"); }}>Create recruiter account</button>}</div></div> : <>
        <div className="find-filters">
          <div><label htmlFor="search-skill">Skill</label>
          <input id="search-skill" value={searchSkill} maxLength={60} onChange={(e) => setSearchSkill(e.target.value)} placeholder="e.g. TypeScript, ts, pythn — short forms and small typos work" /></div>
          <div><label htmlFor="search-level">Evidence level</label>
          <select id="search-level" value={searchLevel} onChange={(e) => setSearchLevel(e.target.value)}>
            <option value="">Any level</option>
            <option value="strong">Strong — sustained work, explained live</option>
            <option value="solid">Solid — real work, explained live</option>
            <option value="developing">Developing — work seen, thinner record</option>
            <option value="limited">Limited — small record, probe in interview</option>
          </select></div>
        </div>
        <div className="row skill-chips" aria-label="Quick skill search">
          {["TypeScript", "Python", "React", "Java"].map((chip) => <button key={chip} type="button" className="btn small secondary" disabled={!!busy} onClick={() => { setSearchSkill(chip); act("search", () => runSearch(chip, searchLevel), "recruiter"); }}>{chip}</button>)}
        </div>
        {errorBox("recruiter")}
        <button className="btn" disabled={!!busy} onClick={() => act("search", () => runSearch(searchSkill, searchLevel), "recruiter")}>{busy === "search" ? "Searching…" : "Search students"}</button>
        <p className="hint">Real verified students come first. Sample profiles are labelled demo — they show how this section works and cannot be shortlisted.</p>
        {profiles !== null && (profiles.length === 0 ? <div className="empty" style={{ marginTop: 16 }}><b>No students match this search yet</b>
          <p>Try a wider skill, or any evidence level. Skills with students right now:</p>
          <div className="row skill-chips">{(Array.isArray(searchMeta?.suggestions) ? searchMeta.suggestions as string[] : []).map((chip) => <button key={chip} type="button" className="btn small secondary" disabled={!!busy} onClick={() => { setSearchSkill(chip); setSearchLevel(""); act("search", () => runSearch(chip, ""), "recruiter"); }}>{chip}</button>)}
          <button type="button" className="btn small" disabled={!!busy} onClick={() => { setSearchSkill(""); setSearchLevel(""); act("search", () => runSearch("", ""), "recruiter"); }}>Show everyone</button></div></div> :
          <div style={{ marginTop: 16 }}>
            <p className="hint">{Number(searchMeta?.realCount ?? 0)} real verified student(s) · {Number(searchMeta?.sampleCount ?? 0)} sample profile(s) — demo, not real students.{searchMeta?.realSearchAvailable === false ? " Real search is unavailable right now, so only samples are shown." : ""}</p>
            {profiles.slice(0, visibleProfiles).map((pr) => <div key={text(pr.credentialId)} className="next-steps find-card">
            <h3>{text(pr.skill)} {pr.revealedName ? `· ${text(pr.revealedName)}` : "· Name hidden"}{!pr.sample && <VerifiedBadge />}</h3>
            {pr.sample ? <p className="sample-badge">Sample profile — demo, not a real student</p> : <p className="sample-badge real-badge">Real verified student</p>}
            <p className="card-method"><b>{levelText(pr.workScore)}</b> · Work {pct(pr.workScore)} · Record completeness {pct(pr.confidence)} · {trustText(pr.integrityStatus)}</p>
            <div className="evidence-cols">
              <div><h4>Strongest evidence</h4>{arr(pr.strongest).length ? <ul className="proves">{arr(pr.strongest).map((x) => <li key={text(x.label)}>{text(x.label)} — {pct(x.score)}</li>)}</ul> : <p className="hint">No parameter scored strongly yet — check the card detail.</p>}</div>
              <div><h4>Probe in interview</h4>{arr(pr.probe).length ? <ul className="proves">{arr(pr.probe).map((x) => <li key={text(x.label)}>{text(x.label)} — {pct(x.score)}</li>)}</ul> : <p className="hint">No weak parameter. Ask about the strongest work.</p>}</div>
            </div>
            <dl className="dl"><dt>Work period</dt><dd>{fmtDate(obj(pr.evidencePeriod).start)} to {fmtDate(obj(pr.evidencePeriod).end)}</dd>
            <dt>Card valid until</dt><dd>{fmtDate(pr.expiresAt)}</dd></dl>
            {pr.sample ? <div className="row"><button className="btn small secondary" disabled>Sample — cannot shortlist</button><span className="hint">Real students can be shortlisted in one tap, then asked for their name.</span></div> :
            <div className="row">
              <button className="btn small secondary" disabled={!!busy} onClick={() => act("shortlist", async () => { await api("/api/recruiter/shortlist", "", { method: "POST", body: JSON.stringify({ credentialId: pr.credentialId, save: !pr.shortlisted }) }); setProfiles(profiles.map((x) => x.credentialId === pr.credentialId ? { ...x, shortlisted: !pr.shortlisted } : x)); setNotice(pr.shortlisted ? "Removed from shortlist." : "Saved to your shortlist."); }, "recruiter")}>{pr.shortlisted ? "Shortlisted ✓" : "Shortlist"}</button>
              {!pr.revealedName && <button className="btn small" disabled={!!busy || text(pr.revealStatus) === "pending"} onClick={() => act("askname", async () => { const d = await api("/api/recruiter/reveal-request", "", { method: "POST", body: JSON.stringify({ credentialId: pr.credentialId }) }); setProfiles(profiles.map((x) => x.credentialId === pr.credentialId ? { ...x, revealStatus: "pending" } : x)); setNotice(text(d.message)); }, "recruiter")}>{text(pr.revealStatus) === "pending" ? "Name requested — waiting" : text(pr.revealStatus) === "denied" ? "Ask again" : "Request name"}</button>}
              <button className="btn small secondary" disabled={!!busy} onClick={() => { setCredentialId(text(pr.credentialId)); switchTab("employer"); act("verify", async () => { const q = new URLSearchParams({ credentialId: text(pr.credentialId), discloseIdentity: "true", verifierId: text(account.id) }); setVerify(await api(`/api/credential/verify?${q}`, tokens.verifier)); }, "employer"); }}>Check card</button>
            </div>}</div>)}{profiles.length > visibleProfiles && <button type="button" className="btn secondary" onClick={() => setVisibleProfiles(visibleProfiles + 12)}>Show more students ({profiles.length - visibleProfiles} more)</button>}</div>)}
        </>}
      </section>}

      {tab === "employer" && <section className="panel verify-panel"><h2>Check a proof card</h2>
        <p className="sub">Open the share link the student sent you, scan their QR code, or paste the link below. You see verified work, not their name, unless they revealed it.</p>
        <div className="verify-group">
          <label htmlFor="paste-card">Paste share link or card code</label>
          <div className="row paste-row"><input id="paste-card" value={pasteCard} onChange={(e)=>setPasteCard(e.target.value)} placeholder="Paste the student share link here" />
          <button className="btn" disabled={!!busy || !pasteCard.trim()} onClick={() => act("verify", async () => { const raw=pasteCard.trim(); let id=raw; try{ const u=new URL(raw); id=u.searchParams.get("card")||raw; }catch{ const m=raw.match(/card=([^&\s]+)/); if(m) id=decodeURIComponent(m[1]); } setCredentialId(id); setIsExample(false); await loadVerify(false,id); }, "employer")}>Check pasted card</button></div>
          <p className="hint">Scanning the QR on an issued card opens this same check. Nothing else to type.</p>
          <div className="row">
            <button className="btn secondary" disabled={!!busy || !tokens.verifier} onClick={() => act("sample", async () => { const d = await api("/api/credential/sample", tokens.verifier); const id = text(d.credentialId); setCredentialId(id); setIsExample(true); setVerify(null); const q = new URLSearchParams({ credentialId: id, discloseIdentity: "false", verifierId: "employer-demo" }); setVerify(await api(`/api/credential/verify?${q}`, tokens.verifier)); setNotice("This is an example card. A real student's card checks the same way, with their name hidden."); }, "employer")}>{busy === "sample" ? "Opening example…" : isExample ? "Reload example card" : "Open example card"}</button>
            <button className="btn secondary" disabled={!!busy || !tokens.verifier} onClick={() => act("edited", async () => { const d = await api("/api/credential/sample?edited=1", tokens.verifier); const id = text(d.credentialId); setCredentialId(id); setIsExample(true); setVerify(null); const q = new URLSearchParams({ credentialId: id, discloseIdentity: "false", verifierId: "employer-demo" }); setVerify(await api(`/api/credential/verify?${q}`, tokens.verifier)); setNotice("This example card had its work score raised to 99% after sealing. Watch the seal fail — this is different from a card that is simply not found."); }, "employer")}>{busy === "edited" ? "Editing score…" : "Try an edited card — score raised to 99%"}</button>
            {credentialId && <button className="btn secondary" disabled={!!busy} onClick={() => act("verify", () => loadVerify(false), "employer")}>Check this card again</button>}
            {(credentialId || verify) && <button className="btn secondary" onClick={() => { setCredentialId(""); setVerify(null); setIsExample(false); setPasteCard(""); setNotice(""); }}>Clear — check another card</button>}
          </div>
          {!credentialId && <div className="empty"><b>No card opened yet</b>Paste a share link above, scan a QR code, or open the example card.</div>}
        </div>
        <div className="next-steps"><h3>What to do next</h3><ol>
          <li><b>Genuine card, name hidden:</b> judge the work first. Ask the student to reveal their name when you are ready to talk.</li>
          <li><b>Changed or revoked card:</b> do not trust it — ask the candidate for a fresh share link.</li>
          <li><b>No link yet:</b> ask the student to send their Verity share link. Never ask for their password or username.</li></ol></div>{errorBox("employer")}
        {verify && <div className={isExample ? "example-wrap" : ""} style={{ marginTop: 20 }}>
          {isExample && <p className="example-watermark" aria-label="Example card, not a real student">EXAMPLE — not a real student</p>}
          <p className={`verdict-line ${verify.valid ? "good" : "bad"}`}><ShieldMark bad={!verify.valid} />{verify.valid ? (obj(verify.identity).displayName ? `Genuine card. Name shared: ${text(obj(verify.identity).displayName)}` : "Genuine card. Name hidden.") : text(verify.reason) === "revoked" ? "This card was revoked." : "This card was changed. Do not trust it."}</p>
          {!!verify.valid && <><h3>Summary</h3><p>{text(obj(obj(verify.summaries).en).summary)}</p><h3>सारांश (Hindi)</h3><p lang="hi">{text(obj(obj(verify.summaries).hi).summary)}</p></>}
          <p className="sub">{verify.valid ? "The work below was checked. The name appears only if the student shares it with you." : text(verify.reason) === "signature_mismatch" ? "Seal broken: a score or word on this card was changed after Verity sealed it, so the signature no longer matches. This is not a missing card — it is a changed card. Ask the candidate for a fresh share link." : "One changed word breaks the seal. Ask the candidate for a fresh card."}</p>
          {!!verify.valid && <p className="can-do">Can do: {text(obj(verify.credential).skill)} — proved by checked work over the period below and live answers about that work. Name hidden unless the student shares it.</p>}
          {!!verify.valid && <CardFront cred={obj(verify.credential)} nameLabel={obj(verify.identity).displayName ? `Name shared: ${text(obj(verify.identity).displayName)}` : "Name hidden by the candidate"} />}
          <dl className="dl">
            <dt>Work period</dt><dd>{fmtDate(obj(obj(verify.credential).evidencePeriod).start)} to {fmtDate(obj(obj(verify.credential).evidencePeriod).end)}</dd>
            <dt>What you can see</dt><dd>Skill, evidence level, work period, record completeness and trust check{arr(obj(verify.credential).parameters).length > 0 ? ", with every parameter below" : ""}. Name: {obj(verify.identity).displayName ? "shared by the candidate" : "hidden"}. No college, no GitHub username, no repo names.</dd>
          </dl>
          {arr(obj(verify.credential).parameters).length > 0 && <><h3>Why these scores</h3>
          {Array.isArray(obj(verify.credential).scoreReasons) && <ul className="proves">{(obj(verify.credential).scoreReasons as string[]).map((r) => <li key={r}>{scoreReasonText(r)}</li>)}</ul>}
          <details className="access"><summary>12 work parameters — evidence and reasons</summary>
          <table><thead><tr><th>Parameter</th><th>Score</th><th>Evidence</th></tr></thead>
          <tbody>{arr(obj(verify.credential).parameters).map((p) => <tr key={text(p.label)}><td>{text(p.label)}</td><td><b>{paramVerdict(p)}</b> · {pct(p.score)}</td><td>{text(p.evidence)}<br /><span className="hint">{text(p.reason)}</span></td></tr>)}</tbody></table></details></>}
          {!!verify.valid && <div className="row"><button className="btn secondary" onClick={() => downloadCard(obj(verify.credential), obj(verify.identity).displayName ? `Name shared: ${text(obj(verify.identity).displayName)}` : "Name hidden by the candidate", "png")}>Download image</button><button className="btn secondary" onClick={() => downloadCard(obj(verify.credential), obj(verify.identity).displayName ? `Name shared: ${text(obj(verify.identity).displayName)}` : "Name hidden by the candidate", "pdf")}>Download PDF</button></div>}
          {!!verify.valid && credentialId && credentialId.length <= 200 && <div className="card-qr"><img src={`/api/credential/qr?card=${encodeURIComponent(credentialId)}`} alt="QR code that opens this proof card" width={110} height={110} /><p className="hint">This QR re-opens this same card check. It carries no name, photo or contact details.</p></div>}
          <h3>What this shows</h3><ul className="proves">{(Array.isArray(obj(obj(verify.summaries).en).proves) ? obj(obj(verify.summaries).en).proves as string[] : []).map((x) => <li key={x}>{x}</li>)}</ul>
          <h3>What this does not show</h3><ul className="proves">{(Array.isArray(obj(obj(verify.summaries).en).doesNotProve) ? obj(obj(verify.summaries).en).doesNotProve as string[] : []).map((x) => <li key={x}>{x}</li>)}</ul>
        </div>}
      </section>}

      {tab === "reviewer" && <section className="panel"><h2>Review queue</h2>
        <p className="sub">Cases that need a person's judgement wait here. Nobody is rejected automatically.</p>
        <div style={{ maxWidth: 420 }}>{reviewerAccess}</div>
        <button className="btn" disabled={!!busy || !tokens.reviewer} onClick={() => act("queue", async () => {
          if (!tokens.reviewer) throw new Error("Enter the reviewer key first.");
          let caseTokens: string[] = [];
          try { caseTokens = JSON.parse(localStorage.getItem("verity-review-cases") ?? "[]") as string[]; } catch { caseTokens = []; }
          setQueue(arr((await api("/api/review/queue", tokens.reviewer, { method: "POST", body: JSON.stringify({ caseTokens }) })).cases));
        }, "reviewer")}>Load cases</button>
        {errorBox("reviewer")}
        {queue === null && <div className="empty" style={{ marginTop: 16 }}><b>No cases loaded yet</b>Enter the reviewer key above, then load cases.</div>}
        {queue !== null && (queue.length === 0 ? <div className="empty" style={{ marginTop: 16 }}>No cases waiting. Flagged verifications will appear here.</div>
          : <table style={{ marginTop: 16 }}><thead><tr><th>Case</th><th>Why it is here</th><th>Work records</th><th>Decision</th></tr></thead>
            <tbody>{queue.map((c) => <tr key={text(c.verificationId)}><td>Case for review</td>
              <td>{text(c.displayName)}{c.seeded ? " · sample case" : ""}<br />{Array.isArray(c.reasons) ? [...new Set(c.reasons as string[])].map(reasonText).join(" · ") : "—"}</td>
              <td>{Array.isArray(c.evidenceReferences) ? `${c.evidenceReferences.length} days` : "—"}</td>
              <td><div className="row">
                <button className="btn small" disabled={!!busy} onClick={() => act("decide", async () => {
                  const d = await api("/api/review/decide", tokens.reviewer, { method: "POST", body: JSON.stringify({ verificationId: c.verificationId, decision: "issue_with_limitations", caseToken: c.caseToken }) });
                  setNotice("Decision saved. The student receives a proof card with a note."); setQueue(queue.filter((x) => x.verificationId !== c.verificationId));
                })}>Approve card</button>
                <button className="btn small secondary" disabled={!!busy} onClick={() => act("decide2", async () => {
                  await api("/api/review/decide", tokens.reviewer, { method: "POST", body: JSON.stringify({ verificationId: c.verificationId, decision: "continue_review", caseToken: c.caseToken }) });
                  setNotice("Case stays in review.");
                })}>Keep reviewing</button></div></td></tr>)}</tbody></table>)}
      </section>}

      {tab === "metrics" && <section className="panel"><h2>How we test — public results</h2>
        <p className="sub">How accurately Verity separates genuine work from manipulated records, measured on 300 labelled sample cases, including irregular schedules, shared devices, automated, inflated, edited and copied work. No key needed — these numbers are reported openly.</p>
        {errorBox("metrics")}
        {!metrics && <div className="empty" style={{ marginTop: 16 }}><b>Loading results…</b>Checking all 300 labelled cases on the server.</div>}
        {metrics && <div className="kpis wide" style={{ marginTop: 20 }}>
          <div className="kpi"><small>Cases</small><strong>{text(metrics.cases)}</strong><span>Sample cases</span></div>
          <div className="kpi"><small>Flag accuracy</small><strong>{pct1(metrics.precision)}</strong><span>Flagged cases that were right</span></div>
          <div className="kpi blue"><small>Fake records caught</small><strong>{pct1(metrics.recall)}</strong><span>Of all fake records</span></div>
          <div className="kpi amber"><small>Wrongly flagged</small><strong>{pct1(metrics.falsePositiveRate)}</strong><span>Genuine work flagged</span></div>
          <div className="kpi red"><small>Fake records missed</small><strong>{pct1(metrics.falseNegativeRate)}</strong><span>Uncertain ones go to a person</span></div>
          <div className="kpi"><small>Human review</small><strong>{pct1(metrics.humanReviewRate)}</strong><span>Sent to a person, never auto-rejected</span></div>
        </div>}
        {metrics && <><p className="hint" style={{ marginTop: 14 }}>{text(obj(metrics.verificationTime).note)}</p>
        <h3>By case type — flagged out of total</h3>
        <table><thead><tr><th>Case type</th><th>Flagged</th><th>Truth</th></tr></thead>
        <tbody>{Object.entries(obj(metrics.byLabel)).map(([label, v]) => { const row = obj(v); return <tr key={label}><td>{label.replaceAll("_", " ")}</td><td>{text(row.flagged)} of {text(row.cases)}</td><td>{row.manipulated ? "Manipulated" : "Genuine"}</td></tr>; })}</tbody></table>
        <p className="hint">Blind check shows: {(Array.isArray(metrics.fieldsDisclosedInBlindVerify) ? metrics.fieldsDisclosedInBlindVerify as string[] : []).join(", ")}. Never shown: {(Array.isArray(metrics.fieldsNeverDisclosedInBlindVerify) ? metrics.fieldsNeverDisclosedInBlindVerify as string[] : []).join(", ")}.</p>
        <p className="hint">Confusion: {text(obj(metrics.confusion).truePositives)} fake caught · {text(obj(metrics.confusion).falsePositives)} genuine wrongly flagged · {text(obj(metrics.confusion).trueNegatives)} genuine cleared · {text(obj(metrics.confusion).falseNegatives)} fake missed. Missed and uncertain cases go to a person, never an automatic rejection.</p></>}
      </section>}
    </>}</main>
    {confirm && <div className="modal-backdrop" role="presentation" onClick={() => setConfirm(null)}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="confirm-title">{confirm.title}</h2><p>{confirm.body}</p>
        <div className="row modal-actions">
          <button className="btn secondary" onClick={() => setConfirm(null)}>Cancel</button>
          <button className={`btn ${confirm.danger ? "danger-solid" : ""}`} onClick={() => { const run = confirm.run; setConfirm(null); run(); }}>{confirm.action}</button>
        </div>
      </div>
    </div>}
    <footer className="footer"><span>Verity · Proof over Profiles</span>
      <a href="/privacy">Privacy</a><a href="/terms">Terms</a>
      <a href="https://github.com/thiteswapnil1212-hue/verity/issues" target="_blank" rel="noreferrer">Contact</a>
      <button type="button" className="btn text-btn" onClick={() => switchTab("metrics")}>How we test</button>
      <button type="button" className="btn text-btn" onClick={() => switchTab("reviewer")}>Reviewer sign-in</button>
    </footer>
    </div>
  </div>;
}
