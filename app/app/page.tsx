"use client";
import { useEffect, useState, type CSSProperties } from "react";

type Json = Record<string, unknown>;
const personas = [
  ["persona-genuine", "Aarav · Steady worker", "Practised Python most days for a month"],
  ["persona-edited", "Meera · Edited record", "A few days were changed later"],
  ["persona-scripted", "Rohan · Automated activity", "Same pattern every single day"],
  ["persona-padded", "Kavya · Inflated hours", "Long hours, almost no finished work"],
  ["persona-irregular_genuine", "Imran · Irregular schedule", "Real work around a part-time job"],
  ["persona-sync_mismatch", "Sana · Conflicting sources", "Records do not agree"],
] as const;
const reasonText = (code: string) => ({
  activity_pattern_compression: "Same pattern repeated every day",
  hours_without_corresponding_work: "Many hours, very little finished work",
  record_edit_metadata: "Record was edited after the fact",
  cross_source_mismatch: "Witness source disagrees",
  insufficient_evidence: "Not enough evidence yet",
} as Record<string, string>)[code] ?? code.replaceAll("_", " ");
const pct = (v: unknown) => typeof v === "number" ? `${Math.round(v * 100)}%` : "—";
const text = (v: unknown) => typeof v === "string" ? v : v == null ? "—" : String(v);
const arr = (v: unknown): Json[] => Array.isArray(v) ? v.filter((x): x is Json => !!x && typeof x === "object") : [];
const obj = (v: unknown): Json => v && typeof v === "object" && !Array.isArray(v) ? v as Json : {};
const icon = (path: string) => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>
);
const portalIcons: Record<string, string> = {
  student: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  employer: "M3 21h18 M5 21V7l7-4 7 4v14 M9 21v-6h6v6",
  reviewer: "M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10z M9 11.5l2 2 4-4.5",
  metrics: "M4 20V10 M10 20V4 M16 20v-7 M22 20H2",
};

async function api(path: string, token: string, init: RequestInit = {}): Promise<Json> {
  const res = await fetch(path, { ...init, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(init.headers ?? {}) } });
  const data = await res.json().catch(() => ({})) as Json;
  if (!res.ok) throw new Error(text(obj(data.error).message) || `Request failed (${res.status})`);
  return data;
}

export default function Home() {
  const [tab, setTab] = useState("student");
  const [tokens, setTokens] = useState({ student: "", reviewer: "", verifier: "" });
  const [persona, setPersona] = useState<string>("persona-genuine");
  const [run, setRun] = useState<Json | null>(null);
  const [challenge, setChallenge] = useState<Json | null>(null);
  const [seconds, setSeconds] = useState(120);
  const [explanation, setExplanation] = useState("");
  const [params, setParams] = useState({ threshold: "0", lower: "0", upper: "5" });
  const [credentialId, setCredentialId] = useState("demo-credential-v1");
  const [identityToken, setIdentityToken] = useState("");
  const [disclosureToken, setDisclosureToken] = useState("");
  const [verify, setVerify] = useState<Json | null>(null);
  const [queue, setQueue] = useState<Json[] | null>(null);
  const [metrics, setMetrics] = useState<Json | null>(null);
  const [status, setStatus] = useState<Json | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => { api("/api/status", "").then(setStatus).catch(() => setStatus(null)); }, []);
  useEffect(() => { api("/api/session", "").then((d) => setTokens((t) => ({ ...t, student: text(d.student), verifier: text(d.verifier) }))).catch(() => setError("We could not start your session. Please refresh the page.")); }, []);
  useEffect(() => {
    if (!challenge) return;
    setSeconds(120);
    const id = setInterval(() => setSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [challenge]);

  async function act(name: string, fn: () => Promise<void>) {
    setBusy(name); setError(""); setNotice("");
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "Something went wrong."); }
    finally { setBusy(""); }
  }
  const reviewerAccess = (
    <details className="access"><summary>Reviewer access</summary>
      <label htmlFor="reviewer-token">Reviewer key</label>
      <input id="reviewer-token" type="password" autoComplete="off" value={tokens.reviewer}
        onChange={(e) => setTokens({ ...tokens, reviewer: e.target.value })} placeholder="Enter reviewer key" />
    </details>
  );

  function rememberReviewCase(data: Json) {
    if (typeof data.reviewCaseToken !== "string") return;
    try {
      const existing = JSON.parse(localStorage.getItem("verity-review-cases") ?? "[]") as string[];
      localStorage.setItem("verity-review-cases", JSON.stringify([...new Set([...existing, data.reviewCaseToken])].slice(-20)));
    } catch { /* page-session only */ }
  }
  async function start() {
    if (!tokens.student) throw new Error("Your session is still starting. Try again in a moment.");
    const data = await api("/api/verification/start", tokens.student, { method: "POST", body: JSON.stringify({ personaId: persona }) });
    setRun(data); rememberReviewCase(data); setChallenge(obj(data.challenge).token ? obj(data.challenge) : null); setExplanation("");
    setNotice(data.outcome === "challenge_required" ? "Your work looks consistent. One quick check remains." : data.outcome === "human_review" ? "A person will review this. You have not been rejected." : `Result: ${text(data.outcome).replaceAll("_", " ")}.`);
  }
  async function submitChallenge() {
    if (!run || !challenge) return;
    if (explanation.trim().length < 20) throw new Error("Please explain your approach in a sentence or two.");
    const op = text(challenge.operation);
    const submission: Json = { operation: op, explanation: explanation.trim() };
    if (op === "sum_values_above_threshold") submission.threshold = Number(params.threshold);
    else { submission.lower = Number(params.lower); submission.upper = Number(params.upper); }
    const data = await api("/api/challenge/submit", tokens.student, { method: "POST", body: JSON.stringify({ token: challenge.token, verificationId: run.verificationId, submission }) });
    rememberReviewCase(data);
    setRun({ ...run, outcome: data.finalDecision, trace: data.trace, credential: data.credential, metrics: obj(data.metrics).skillEvidence ? data.metrics : run.metrics });
    if (obj(data.challenge).token) { setChallenge(obj(data.challenge)); setExplanation(""); setNotice("That answer was unclear, so here is a different task. No card has been issued yet."); }
    else {
      setChallenge(null);
      const cred = obj(data.credential);
      if (cred.id) { setCredentialId(text(cred.id)); setIdentityToken(text(cred.identityToken)); setDisclosureToken(""); setNotice("Your proof card is ready. Employers cannot see your name until you choose to share it."); }
      else setNotice(data.finalDecision === "human_review" ? "A person will review this. You have not been rejected." : `Result: ${text(data.finalDecision).replaceAll("_", " ")}.`);
    }
  }
  async function loadVerify(disclose = false) {
    if (!tokens.verifier) throw new Error("Your session is still starting. Try again in a moment.");
    if (!credentialId.trim()) throw new Error("Paste the proof card code first.");
    const q = new URLSearchParams({ credentialId: credentialId.trim(), discloseIdentity: disclose ? "true" : "false", verifierId: "employer-demo", ...(disclose && disclosureToken ? { disclosureToken } : {}) });
    setVerify(await api(`/api/credential/verify?${q}`, tokens.verifier));
  }
  async function grant() {
    if (!tokens.student) throw new Error("Your session is still starting. Try again in a moment.");
    const granted = await api("/api/disclosure/grant", tokens.student, { method: "POST", body: JSON.stringify({ credentialId, verifierId: "employer-demo", expiresAt: new Date(Date.now() + 86400000).toISOString(), ...(identityToken ? { identityToken } : {}) }) });
    if (typeof granted.disclosureToken === "string") setDisclosureToken(granted.disclosureToken);
    setNotice("This employer can now see your name for 24 hours.");
    const q = new URLSearchParams({ credentialId: credentialId.trim(), discloseIdentity: "true", verifierId: "employer-demo", ...(typeof granted.disclosureToken === "string" ? { disclosureToken: granted.disclosureToken } : {}) });
    if (tokens.verifier) setVerify(await api(`/api/credential/verify?${q}`, tokens.verifier));
  }

  const step = obj(run?.credential).id ? 4 : challenge ? 2 : run ? 1 : 0;
  const metricsObj = obj(run?.metrics), skill = obj(metricsObj.skillEvidence), confidence = obj(metricsObj.evidenceConfidence), integrity = obj(run?.integrity);
  const parameters = arr(skill.parameters), trace = arr(run?.trace), evidence = arr(run?.evidence);
  const maxTasks = Math.max(1, ...evidence.map((e) => Number(e.tasks) || 0));

  return <div className="shell">
    <aside className="sidebar">
      <a className="brand brand-link" href="/" aria-label="Verity home">
        <div className="brand-mark" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 64 64"><path d="M32 6l19 6.5V30c0 13-8 22.3-19 27C21 52.3 13 43 13 30V12.5z" fill="none" stroke="#c8d0d8" strokeWidth="4"/><path d="M21.5 32.5l7.5 7.5L44 24.5" fill="none" stroke="#a3e635" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round"/></svg></div>
        <div><div className="brand-name">Verity</div><div className="brand-tag">PROOF OVER PROFILES</div></div>
      </a>
      <div className="side-label">Menu</div>
      <nav className="tabs" aria-label="Main">
        {[["student", "My verification"], ["employer", "Verify a card"], ["reviewer", "Review queue"], ["metrics", "Quality"]].map(([id, label]) =>
          <button key={id} aria-selected={tab === id} onClick={() => setTab(id)}>{icon(portalIcons[id])}{label}</button>)}
      </nav>
      <div className="side-foot">
        <span className="synthetic"><span className={`dot ${status && obj(status.llm).configured ? "on" : ""}`} />Sample data for demonstration</span>
        <p className="side-note">Your work, our confidence, and trust checks are always shown separately. Nobody is rejected automatically.</p>
      </div>
    </aside>
    <div className="main">
    <main className="wrap">
      <section className="hero"><p className="eyebrow"><span className="eyebrow-line" />Verified skill records</p>
        <h1>Show your work.<br />Get a proof card <em>employers can trust.</em></h1>
        <p>Connect your work, answer one quick check, and share a signed card. Your name stays hidden until you choose to reveal it.</p>
        <ol className="steps" aria-label="How it works">
          {["Connect your work", "We check it", "One quick challenge", "Share your proof card"].map((label, i) =>
            <li key={label} className={step > i ? "done" : step === i ? "current" : ""}><span>{step > i ? "✓" : i + 1}</span>{label}</li>)}
        </ol></section>
      {error && <div className="notice bad" role="alert">{error}</div>}
      {notice && <div className="notice ok" role="status">{notice}</div>}

      {tab === "student" && <div className="grid">
        <section className="panel" aria-labelledby="start-h"><h2 id="start-h">Connect your work</h2>
          <p className="sub">Pick a sample work history to see how verification works. In the full product this connects to your real work tools.</p>
          <div className="personas">{personas.map(([id, label, desc]) =>
            <button key={id} className="persona" aria-pressed={persona === id} onClick={() => setPersona(id)}><b>{label}</b><span>{desc}</span></button>)}</div>
          <button className="btn big" disabled={!!busy || !tokens.student} onClick={() => act("start", start)}>{busy === "start" ? <><span className="spinner" />Checking your work…</> : "Start verification"}</button>
          <p className="hint">Takes about a minute. Nothing is shared without your permission.</p>
        </section>
        <div>
          {!run && <div className="empty"><b>Your result will appear here</b>Start verification to see your work summary, trust checks, and proof card.</div>}
          {run && <>
            <section className="panel"><div className="row between"><h2>Your work summary</h2><span className="mono">{text(run.verificationId)}</span></div>
              <p className="sub"><b>{text(obj(run.persona).displayName)}</b> · {text(obj(run.persona).skill)}<br />{text(obj(run.persona).story)}</p><p className="sub">Status <span className="outcome">{text(run.outcome).replaceAll("_", " ")}</span></p>
              <div className="kpis">
                <div className="kpi"><small>Your work</small><strong>{pct(skill.aggregateScore)}</strong><span>Based on your activity</span></div>
                <div className="kpi blue"><small>Confidence</small><strong>{pct(confidence.score)}</strong><span>{text(confidence.band)} confidence</span></div>
                <div className={`kpi ${text(integrity.risk) === "low" ? "" : text(integrity.risk) === "high" ? "red" : "amber"}`}><small>Trust check</small><strong style={{ textTransform: "capitalize" }}>{text(integrity.risk)}</strong><span>{Array.isArray(integrity.reasonCodes) && integrity.reasonCodes.length ? (integrity.reasonCodes as string[]).map(reasonText).join(" · ") : "No concerns found"}</span></div>
              </div>
              <h3>Your activity over time</h3>
              <p className="sub">{evidence.filter((e) => Number(e.tasks) > 0).length} active days · {evidence.reduce((n, e) => n + (Number(e.tasks) || 0), 0)} tasks finished · {evidence.reduce((n, e) => n + (Number(e.hours) || 0), 0)} hours of work. Each bar is one day; taller means more tasks finished.</p>
              <div className="chart">
                <div className="timeline" role="img" aria-label={`${evidence.length} days of activity`} >
                  {evidence.map((e, i) => <i key={i} className={Number(e.tasks) > 0 ? "active" : ""} style={{ height: `${Math.max(4, (Number(e.tasks) / maxTasks) * 100)}%`, animationDelay: `${i * 22}ms` }} title={`${text(e.date)}: ${text(e.tasks)} tasks, ${text(e.hours)} hours`} />)}
                </div>
                <div className="chart-axis"><span>{text(evidence[0]?.date)}</span><span>{evidence.length} days</span><span>{text(evidence[evidence.length - 1]?.date)}</span></div>
              </div>
              <h3>How your work was assessed</h3>
              <table><thead><tr><th>Area</th><th>Score</th><th>Confidence</th><th>Counts toward</th></tr></thead>
                <tbody>{parameters.map((p) => <tr key={text(p.parameter)}><td style={{ textTransform: "capitalize" }}>{text(p.parameter).replaceAll("_", " ")}</td>
                  <td className="score-cell"><div className="bar"><i className={Number(p.score) >= 0.7 ? "" : Number(p.score) >= 0.45 ? "mid" : "low"} style={{ "--w": pct(p.score) } as CSSProperties} /></div>{pct(p.score)}</td>
                  <td>{pct(obj(p.confidence).score)}</td><td>{p.contributesToSkillEvidence ? <span className="badge">Your work score</span> : <span className="badge grey">Confidence</span>}</td></tr>)}</tbody></table>
            </section>
            {challenge && <section className="panel" aria-labelledby="ch-h"><div className="row between"><h2 id="ch-h">One quick check</h2>
              <span className={`timer ${seconds <= 30 ? "urgent" : ""}`} aria-live="polite"><span className="dot" />{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span></div>
              <p className="sub">This short task shows the work is really yours. It is not an exam, and you have two minutes.</p><p>{text(challenge.prompt)}</p>
              <p className="sub">Examples: {arr(challenge.visibleTests).map((t) => `${JSON.stringify(t.input)} → ${text(t.expected)}`).join(" · ")}</p>
              {text(challenge.operation) === "sum_values_above_threshold"
                ? <><label htmlFor="threshold">Threshold</label><input id="threshold" inputMode="numeric" value={params.threshold} onChange={(e) => setParams({ ...params, threshold: e.target.value })} /></>
                : <div className="row"><div style={{ flex: 1 }}><label htmlFor="lower">Lower bound</label><input id="lower" inputMode="numeric" value={params.lower} onChange={(e) => setParams({ ...params, lower: e.target.value })} /></div>
                  <div style={{ flex: 1 }}><label htmlFor="upper">Upper bound</label><input id="upper" inputMode="numeric" value={params.upper} onChange={(e) => setParams({ ...params, upper: e.target.value })} /></div></div>}
              <label htmlFor="explanation">Explain your approach</label>
              <textarea id="explanation" value={explanation} onChange={(e) => setExplanation(e.target.value)} placeholder="What happens with edge cases such as empty input?" />
              <p className="hint">Your answer is checked automatically. A short explanation helps us understand your thinking.</p>
              <button className="btn" disabled={!!busy || seconds === 0} onClick={() => act("challenge", submitChallenge)}>{seconds === 0 ? "Time is up — start again" : busy === "challenge" ? <><span className="spinner" />Checking…</> : "Submit answer"}</button>
            </section>}
            {obj(run.credential).id && <section className="card">
              <div className="seal" aria-hidden="true"><div><b>VERIFIED</b><br /><span>SIGNED RECORD</span></div></div>
              <h3>Your proof card</h3><p className="card-sub">Share this card with employers. Your name stays hidden until you reveal it.</p>
              <dl className="dl">
                <dt>Skill</dt><dd>{text(obj(run.credential).skill)}</dd>
                <dt>Work period</dt><dd>{text(obj(obj(run.credential).evidencePeriod).start)} to {text(obj(obj(run.credential).evidencePeriod).end)}</dd>
                <dt>Confidence</dt><dd>{pct(obj(obj(run.credential).confidence).score)}</dd>
                <dt>Trust check</dt><dd style={{ textTransform: "capitalize" }}>{text(obj(run.credential).integrityStatus)}</dd>
                <dt>Issued by</dt><dd>{text(obj(run.credential).issuer)}</dd>
                <dt>Your name</dt><dd>Hidden until you reveal it</dd>
                <dt>Card code</dt><dd className="mono">{text(obj(run.credential).id).slice(0, 42)}…</dd>
                <dt>Verified seal</dt><dd className="mono">{text(obj(run.credential).signature).slice(0, 32)}…</dd></dl>
              <div className="row"><button className="btn" onClick={() => act("copy", async () => { await navigator.clipboard.writeText(text(obj(run.credential).id)); setNotice("Proof card code copied. Share it with an employer."); })}>Copy share code</button>
                <button className="btn secondary" onClick={() => setTab("employer")}>See employer view</button>
                <button className="btn secondary" disabled={!!busy} onClick={() => act("grant", grant)}>Reveal my name</button></div>
            </section>}
            <section className="panel"><details className="access"><summary>How this decision was made</summary><p className="sub">Every check behind your result, in order.</p>
              <ol className="trace">{trace.map((t, i) => <li key={text(t.id)} style={{ animationDelay: `${i * 90}ms` }}><time>{new Date(text(t.occurredAt)).toLocaleTimeString()}</time>
                <div><b>{text(t.actor).replaceAll("_", " ")}</b> — {text(t.event).replaceAll("_", " ")}
                  <p>{Object.entries(obj(t.details)).map(([k, v]) => `${k}: ${text(v)}`).join(" · ")}</p></div></li>)}</ol></details>
            </section>
          </>}
        </div>
      </div>}

      {tab === "employer" && <section className="panel" style={{ maxWidth: 760 }}><h2>Verify a proof card</h2>
        <p className="sub">Paste a candidate's proof card code. You will see their verified work, not their name, unless they chose to reveal it.</p>
        <label htmlFor="cred">Proof card code</label>
        <input id="cred" value={credentialId} onChange={(e) => setCredentialId(e.target.value)} placeholder="Paste the code the candidate shared" />
        <div className="row"><button className="btn" disabled={!!busy} onClick={() => act("verify", () => loadVerify(false))}>Verify card</button>
          <button className="btn secondary" disabled={!!busy} onClick={() => act("verify2", () => loadVerify(true))}>Verify with name</button></div>
        {verify && <div style={{ marginTop: 20 }}>
          <div className={`notice ${verify.valid ? "ok" : "bad"}`}><b>{verify.valid ? "This card is genuine and unchanged." : "This card could not be verified."}</b> {text(verify.reason)}</div>
          <dl className="dl">
            <dt>Skill</dt><dd>{text(obj(verify.credential).skill)}</dd>
            <dt>Work period</dt><dd>{text(obj(obj(verify.credential).evidencePeriod).start)} to {text(obj(obj(verify.credential).evidencePeriod).end)}</dd>
            <dt>Confidence</dt><dd>{pct(obj(obj(verify.credential).confidence).score)}</dd>
            <dt>Trust check</dt><dd style={{ textTransform: "capitalize" }}>{text(obj(verify.credential).integrityStatus)}</dd>
            <dt>Name</dt><dd>{obj(verify.identity).displayName ? text(obj(verify.identity).displayName) : "Hidden by the candidate"}</dd>
            <dt>Issued</dt><dd>{text(obj(verify.credential).issuedAt).slice(0, 10)} · valid until {text(obj(verify.credential).expiresAt).slice(0, 10)}</dd>
            <dt>What you can see</dt><dd className="mono">{Array.isArray(verify.fieldsDisclosed) ? verify.fieldsDisclosed.join(", ") : "—"}</dd>
          </dl>
          <h3>Summary</h3><p>{text(obj(obj(verify.summaries).en).summary)}</p><h3>सारांश (Hindi)</h3><p lang="hi">{text(obj(obj(verify.summaries).hi).summary)}</p>
          <h3>What this shows</h3><ul className="proves">{(Array.isArray(obj(obj(verify.summaries).en).proves) ? obj(obj(verify.summaries).en).proves as string[] : []).map((x) => <li key={x}>{x}</li>)}</ul>
          <h3>What this does not show</h3><ul className="proves">{(Array.isArray(obj(obj(verify.summaries).en).doesNotProve) ? obj(obj(verify.summaries).en).doesNotProve as string[] : []).map((x) => <li key={x}>{x}</li>)}</ul>
        </div>}
      </section>}

      {tab === "reviewer" && <section className="panel"><h2>Review queue</h2>
        <p className="sub">Cases that need a person's judgement wait here. Nobody is rejected automatically.</p>
        <div style={{ maxWidth: 420 }}>{reviewerAccess}</div>
        <button className="btn" disabled={!!busy} onClick={() => act("queue", async () => {
          if (!tokens.reviewer) throw new Error("Enter the reviewer key first.");
          let caseTokens: string[] = [];
          try { caseTokens = JSON.parse(localStorage.getItem("verity-review-cases") ?? "[]") as string[]; } catch { caseTokens = []; }
          setQueue(arr((await api("/api/review/queue", tokens.reviewer, { method: "POST", body: JSON.stringify({ caseTokens }) })).cases));
        })}>Load cases</button>
        {queue !== null && (queue.length === 0 ? <div className="empty" style={{ marginTop: 16 }}>No cases waiting. Flagged verifications will appear here.</div>
          : <table style={{ marginTop: 16 }}><thead><tr><th>Case</th><th>Why it is here</th><th>Work records</th><th>Decision</th></tr></thead>
            <tbody>{queue.map((c) => <tr key={text(c.verificationId)}><td className="mono">{text(c.verificationId).slice(0, 8)}…</td>
              <td>{text(c.displayName)}{c.seeded ? " · sample case" : ""}<br />{Array.isArray(c.reasons) ? [...new Set(c.reasons as string[])].map(reasonText).join(" · ") : "—"}</td>
              <td>{Array.isArray(c.evidenceReferences) ? `${c.evidenceReferences.length} days` : "—"}</td>
              <td><div className="row">
                <button className="btn small" disabled={!!busy} onClick={() => act("decide", async () => {
                  const d = await api("/api/review/decide", tokens.reviewer, { method: "POST", body: JSON.stringify({ verificationId: c.verificationId, decision: "issue_with_limitations", caseToken: c.caseToken }) });
                  setNotice("Decision saved. The student receives a proof card with a note."); setQueue(queue.filter((x) => x.verificationId !== c.verificationId));
                })}>Approve with note</button>
                <button className="btn small secondary" disabled={!!busy} onClick={() => act("decide2", async () => {
                  await api("/api/review/decide", tokens.reviewer, { method: "POST", body: JSON.stringify({ verificationId: c.verificationId, decision: "continue_review", caseToken: c.caseToken }) });
                  setNotice("Case stays in review.");
                })}>Keep reviewing</button></div></td></tr>)}</tbody></table>)}
      </section>}

      {tab === "metrics" && <section className="panel"><h2>Quality checks</h2>
        <p className="sub">How accurately Verity separates genuine work from manipulated records, measured on 300 labelled sample cases, including irregular, shared-device, scripted, padded, edited and copied work.</p>
        <div style={{ maxWidth: 420 }}>{reviewerAccess}</div>
        <button className="btn" disabled={!!busy} onClick={() => act("metrics", async () => {
          if (!tokens.reviewer) throw new Error("Enter the reviewer key first.");
          setMetrics(await api("/api/metrics", tokens.reviewer));
        })}>Load results</button>
        {metrics && <div className="kpis wide" style={{ marginTop: 20 }}>
          <div className="kpi"><small>Cases</small><strong>{text(metrics.cases)}</strong><span>Sample cases</span></div>
          <div className="kpi"><small>Flag accuracy</small><strong>{pct(metrics.precision)}</strong><span>Flagged cases that were right</span></div>
          <div className="kpi blue"><small>Caught</small><strong>{pct(metrics.recall)}</strong><span>Manipulated cases found</span></div>
          <div className="kpi amber"><small>Wrongly flagged</small><strong>{pct(metrics.falsePositiveRate)}</strong><span>Genuine work flagged</span></div>
          <div className="kpi red"><small>Missed</small><strong>{pct(metrics.falseNegativeRate)}</strong><span>Manipulated cases missed</span></div>
          <div className="kpi"><small>Human review</small><strong>{pct(metrics.humanReviewRate)}</strong><span>Sent to a person, never auto-rejected</span></div>
          <div className="kpi blue"><small>Shared fields</small><strong>{Array.isArray(metrics.fieldsDisclosedInBlindVerify) ? metrics.fieldsDisclosedInBlindVerify.length : "—"}</strong><span>Name never included</span></div>
        </div>}
        {metrics && <p className="hint" style={{ marginTop: 14 }}>{text(obj(metrics.verificationTime).note)}</p>}
      </section>}
    </main>
    <footer className="footer">Verity · Proof over Profiles</footer>
    </div>
  </div>;
}
