"use client";
import { useEffect, useState, type CSSProperties } from "react";

type Json = Record<string, unknown>;
const personas = [
  ["persona-genuine", "Genuine worker", "Consistent synthetic work record"],
  ["persona-edited", "Edited record", "Record with edit provenance"],
  ["persona-scripted", "Scripted activity", "Compressed, repetitive pattern"],
  ["persona-padded", "Padded hours", "Hours without corresponding work"],
  ["persona-irregular_genuine", "Irregular genuine", "Genuine work with gaps"],
  ["persona-sync_mismatch", "Sync mismatch", "Sources disagree"],
] as const;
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
  const tokenField = (role: keyof typeof tokens, label: string) => (
    <div><label htmlFor={`${role}-token`}>{label}</label>
      <input id={`${role}-token`} type="password" autoComplete="off" value={tokens[role]}
        onChange={(e) => setTokens({ ...tokens, [role]: e.target.value })} placeholder="Demo role token from server environment" />
      <p className="hint">Stored only in this page session. Never sent anywhere except this app&apos;s API.</p></div>
  );

  function rememberReviewCase(data: Json) {
    if (typeof data.reviewCaseToken !== "string") return;
    try {
      const existing = JSON.parse(localStorage.getItem("verity-review-cases") ?? "[]") as string[];
      localStorage.setItem("verity-review-cases", JSON.stringify([...new Set([...existing, data.reviewCaseToken])].slice(-20)));
    } catch { /* page-session only */ }
  }
  async function start() {
    if (!tokens.student) throw new Error("Enter the student demo token first.");
    const data = await api("/api/verification/start", tokens.student, { method: "POST", body: JSON.stringify({ personaId: persona }) });
    setRun(data); rememberReviewCase(data); setChallenge(obj(data.challenge).token ? obj(data.challenge) : null); setExplanation("");
    setNotice(data.outcome === "challenge_required" ? "Evidence collected. Integrity checks completed. Live challenge is ready." : `Captain decision: ${text(data.outcome).replaceAll("_", " ")}.`);
  }
  async function submitChallenge() {
    if (!run || !challenge) return;
    if (explanation.trim().length < 20) throw new Error("Explain your approach in at least 20 characters.");
    const op = text(challenge.operation);
    const submission: Json = { operation: op, explanation: explanation.trim() };
    if (op === "sum_values_above_threshold") submission.threshold = Number(params.threshold);
    else { submission.lower = Number(params.lower); submission.upper = Number(params.upper); }
    const data = await api("/api/challenge/submit", tokens.student, { method: "POST", body: JSON.stringify({ token: challenge.token, verificationId: run.verificationId, submission }) });
    rememberReviewCase(data);
    setRun({ ...run, outcome: data.finalDecision, trace: data.trace, credential: data.credential, metrics: obj(data.metrics).skillEvidence ? data.metrics : run.metrics });
    if (obj(data.challenge).token) { setChallenge(obj(data.challenge)); setExplanation(""); setNotice("Assessment requested a different task. New challenge issued; no credential yet."); }
    else {
      setChallenge(null);
      const cred = obj(data.credential);
      if (cred.id) { setCredentialId(text(cred.id)); setIdentityToken(text(cred.identityToken)); setDisclosureToken(""); setNotice("Credential issued and signed on the server. Identity remains hidden until you grant disclosure."); }
      else setNotice(`Final decision: ${text(data.finalDecision).replaceAll("_", " ")}.`);
    }
  }
  async function loadVerify(disclose = false) {
    if (!tokens.verifier) throw new Error("Enter the verifier demo token first.");
    if (!credentialId.trim()) throw new Error("Enter a credential ID.");
    const q = new URLSearchParams({ credentialId: credentialId.trim(), discloseIdentity: disclose ? "true" : "false", verifierId: "employer-demo", ...(disclose && disclosureToken ? { disclosureToken } : {}) });
    setVerify(await api(`/api/credential/verify?${q}`, tokens.verifier));
  }
  async function grant() {
    if (!tokens.student) throw new Error("Enter the student demo token first.");
    const granted = await api("/api/disclosure/grant", tokens.student, { method: "POST", body: JSON.stringify({ credentialId, verifierId: "employer-demo", expiresAt: new Date(Date.now() + 86400000).toISOString(), ...(identityToken ? { identityToken } : {}) }) });
    if (typeof granted.disclosureToken === "string") setDisclosureToken(granted.disclosureToken);
    setNotice("Identity disclosure granted to employer-demo for 24 hours.");
    const q = new URLSearchParams({ credentialId: credentialId.trim(), discloseIdentity: "true", verifierId: "employer-demo", ...(typeof granted.disclosureToken === "string" ? { disclosureToken: granted.disclosureToken } : {}) });
    if (tokens.verifier) setVerify(await api(`/api/credential/verify?${q}`, tokens.verifier));
  }

  const metricsObj = obj(run?.metrics), skill = obj(metricsObj.skillEvidence), confidence = obj(metricsObj.evidenceConfidence), integrity = obj(run?.integrity);
  const parameters = arr(skill.parameters), trace = arr(run?.trace), evidence = arr(run?.evidence);
  const maxTasks = Math.max(1, ...evidence.map((e) => Number(e.tasks) || 0));

  return <div className="shell">
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">{icon("M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10z M9 11.5l2 2 4-4.5")}</div>
        <div><div className="brand-name">VERITY</div><div className="brand-tag">Proof over Profiles</div></div>
      </div>
      <div className="side-label">Portals</div>
      <nav className="tabs" aria-label="Portals">
        {[["student", "Student"], ["employer", "Employer"], ["reviewer", "Reviewer"], ["metrics", "Evaluation"]].map(([id, label]) =>
          <button key={id} aria-selected={tab === id} onClick={() => setTab(id)}>{icon(portalIcons[id])}{label}</button>)}
      </nav>
      <div className="side-foot">
        <span className="synthetic"><span className={`dot ${status && obj(status.llm).configured ? "on" : ""}`} />Synthetic prototype data{status ? ` · LLM ${obj(status.llm).configured ? "configured" : "not configured"}` : ""}</span>
        <p className="side-note">Skill evidence, evidence confidence and integrity risk are always reported separately. Nobody is auto-rejected.</p>
      </div>
    </aside>
    <div className="main">
    <main className="wrap">
      <section className="hero"><p className="eyebrow">Privacy-first skill verification</p>
        <h1>Your skills, supported by verifiable evidence.</h1>
        <p>Verity turns work activity into a signed, privacy-first skill record. Uncertain cases go to a human reviewer. Nobody is auto-rejected.</p></section>
      {error && <div className="notice bad" role="alert">{error}</div>}
      {notice && <div className="notice ok" role="status">{notice}</div>}

      {tab === "student" && <div className="grid">
        <section className="panel" aria-labelledby="start-h"><h2 id="start-h">Start verification</h2>
          <p className="sub">Choose a synthetic persona. Records are simulated Rings-style data, clearly labelled synthetic.</p>
          <div className="personas">{personas.map(([id, label, desc]) =>
            <button key={id} className="persona" aria-pressed={persona === id} onClick={() => setPersona(id)}><b>{label}</b><span>{desc}</span></button>)}</div>
          {tokenField("student", "Student token")}
          <button className="btn" disabled={!!busy} onClick={() => act("start", start)}>{busy === "start" ? <><span className="spinner" />Running agents…</> : "Run verification"}</button>
        </section>
        <div>
          {!run && <div className="empty"><b>No verification run yet</b>Select a persona and run verification to see real agent decisions, the evidence timeline and the signed proof card.</div>}
          {run && <>
            <section className="panel"><div className="row between"><h2>Verification result</h2><span className="mono">{text(run.verificationId)}</span></div>
              <p className="sub">Outcome <span className="outcome">{text(run.outcome).replaceAll("_", " ")}</span> · Synthetic evidence</p>
              <div className="kpis">
                <div className="kpi"><small>Skill evidence</small><strong>{pct(skill.aggregateScore)}</strong><span>Deterministic parameters</span></div>
                <div className="kpi blue"><small>Evidence confidence</small><strong>{pct(confidence.score)}</strong><span>{text(confidence.band)} band</span></div>
                <div className={`kpi ${text(integrity.risk) === "low" ? "" : text(integrity.risk) === "high" ? "red" : "amber"}`}><small>Integrity risk</small><strong style={{ textTransform: "capitalize" }}>{text(integrity.risk)}</strong><span>{arr(integrity.reasonCodes).length ? text(integrity.reasonCodes) : "No deterministic flag"}</span></div>
              </div>
              <h3>Evidence timeline — tasks per day</h3>
              <div className="chart">
                <div className="timeline" role="img" aria-label={`${evidence.length} synthetic daily evidence records`}>
                  {evidence.map((e, i) => <i key={i} className={Number(e.tasks) > 0 ? "active" : ""} style={{ height: `${Math.max(4, (Number(e.tasks) / maxTasks) * 100)}%`, animationDelay: `${i * 22}ms` }} title={`${text(e.date)}: ${text(e.tasks)} tasks`} />)}
                </div>
                <div className="chart-axis"><span>{text(evidence[0]?.date)}</span><span>{evidence.length} days of synthetic evidence</span><span>{text(evidence[evidence.length - 1]?.date)}</span></div>
              </div>
              <h3>Six skill parameters</h3>
              <table><thead><tr><th>Parameter</th><th>Score</th><th>Confidence</th><th>Role</th></tr></thead>
                <tbody>{parameters.map((p) => <tr key={text(p.parameter)}><td style={{ textTransform: "capitalize" }}>{text(p.parameter).replaceAll("_", " ")}</td>
                  <td className="score-cell"><div className="bar"><i className={Number(p.score) >= 0.7 ? "" : Number(p.score) >= 0.45 ? "mid" : "low"} style={{ "--w": pct(p.score) } as CSSProperties} /></div>{pct(p.score)}</td>
                  <td>{pct(obj(p.confidence).score)}</td><td>{p.contributesToSkillEvidence ? <span className="badge">Counts toward skill</span> : <span className="badge grey">Confidence only</span>}</td></tr>)}</tbody></table>
            </section>
            {challenge && <section className="panel" aria-labelledby="ch-h"><div className="row between"><h2 id="ch-h">Live challenge</h2>
              <span className={`timer ${seconds <= 30 ? "urgent" : ""}`} aria-live="polite"><span className="dot" />{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span></div>
              <p>{text(challenge.prompt)}</p>
              <p className="sub">Visible examples: {arr(challenge.visibleTests).map((t) => `${JSON.stringify(t.input)} → ${text(t.expected)}`).join(" · ")}</p>
              {text(challenge.operation) === "sum_values_above_threshold"
                ? <><label htmlFor="threshold">Threshold</label><input id="threshold" inputMode="numeric" value={params.threshold} onChange={(e) => setParams({ ...params, threshold: e.target.value })} /></>
                : <div className="row"><div style={{ flex: 1 }}><label htmlFor="lower">Lower bound</label><input id="lower" inputMode="numeric" value={params.lower} onChange={(e) => setParams({ ...params, lower: e.target.value })} /></div>
                  <div style={{ flex: 1 }}><label htmlFor="upper">Upper bound</label><input id="upper" inputMode="numeric" value={params.upper} onChange={(e) => setParams({ ...params, upper: e.target.value })} /></div></div>}
              <label htmlFor="explanation">Explain your approach</label>
              <textarea id="explanation" value={explanation} onChange={(e) => setExplanation(e.target.value)} placeholder="What happens with edge cases such as empty input?" />
              <p className="hint">Hidden tests run on the server. Your explanation goes to the Assessment Agent.</p>
              <button className="btn" disabled={!!busy || seconds === 0} onClick={() => act("challenge", submitChallenge)}>{seconds === 0 ? "Time expired — run verification again" : busy === "challenge" ? <><span className="spinner" />Scoring…</> : "Submit challenge"}</button>
            </section>}
            {obj(run.credential).id && <section className="card">
              <div className="seal" aria-hidden="true"><div><b>VERIFIED</b><br /><span>SIGNED RECORD</span></div></div>
              <h3>Signed proof card</h3><p className="card-sub">Server-signed skill record. Identity stays hidden until you grant disclosure.</p>
              <dl className="dl"><dt>Credential token</dt><dd className="mono">{text(obj(run.credential).id).slice(0, 42)}… (signed, self-contained)</dd>
                <dt>Identity</dt><dd>Hidden from employers until you grant disclosure</dd>
                <dt>Signature</dt><dd className="mono">{text(obj(run.credential).signature).slice(0, 32)}…</dd></dl>
              <div className="row"><button className="btn secondary" onClick={() => setTab("employer")}>Verify as employer</button>
                <button className="btn" disabled={!!busy} onClick={() => act("grant", grant)}>Reveal identity to employer-demo</button></div>
              {tokenField("verifier", "Verifier token (for reveal check)")}
            </section>}
            <section className="panel"><h2>Agent trace</h2><p className="sub">Actual Captain and agent events from this run, in order.</p>
              <ol className="trace">{trace.map((t, i) => <li key={text(t.id)} style={{ animationDelay: `${i * 90}ms` }}><time>{new Date(text(t.occurredAt)).toLocaleTimeString()}</time>
                <div><b>{text(t.actor).replaceAll("_", " ")}</b> — {text(t.event).replaceAll("_", " ")}
                  <p>{Object.entries(obj(t.details)).map(([k, v]) => `${k}: ${text(v)}`).join(" · ")}</p></div></li>)}</ol>
            </section>
          </>}
        </div>
      </div>}

      {tab === "employer" && <section className="panel" style={{ maxWidth: 760 }}><h2>Verify a credential</h2>
        <p className="sub">Blind by default. Identity appears only when the student granted disclosure to employer-demo.</p>
        {tokenField("verifier", "Verifier token")}
        <label htmlFor="cred">Credential ID or signed credential token</label>
        <input id="cred" value={credentialId} onChange={(e) => setCredentialId(e.target.value)} />
        <div className="row"><button className="btn" disabled={!!busy} onClick={() => act("verify", () => loadVerify(false))}>Verify blind</button>
          <button className="btn secondary" disabled={!!busy} onClick={() => act("verify2", () => loadVerify(true))}>Verify with disclosure</button></div>
        {verify && <div style={{ marginTop: 20 }}>
          <div className={`notice ${verify.valid ? "ok" : "bad"}`}><b>{verify.valid ? "Credential is valid and unaltered." : "Credential did not verify."}</b> {text(verify.reason)}</div>
          <dl className="dl">
            <dt>Skill</dt><dd>{text(obj(verify.credential).skill)}</dd>
            <dt>Evidence period</dt><dd>{text(obj(obj(verify.credential).evidencePeriod).start)} to {text(obj(obj(verify.credential).evidencePeriod).end)}</dd>
            <dt>Confidence</dt><dd>{pct(obj(obj(verify.credential).confidence).score)}</dd>
            <dt>Integrity status</dt><dd style={{ textTransform: "capitalize" }}>{text(obj(verify.credential).integrityStatus)}</dd>
            <dt>Identity</dt><dd>{obj(verify.identity).displayName ? text(obj(verify.identity).displayName) : "Hidden — student has not disclosed it to you"}</dd>
            <dt>Fields disclosed</dt><dd className="mono">{Array.isArray(verify.fieldsDisclosed) ? verify.fieldsDisclosed.join(", ") : "—"}</dd>
          </dl>
          <h3>Summary</h3><p>{text(obj(obj(verify.summaries).en).summary)}</p><p>{text(obj(obj(verify.summaries).hi).summary)}</p>
          <h3>What this proves</h3><ul className="proves">{(Array.isArray(obj(obj(verify.summaries).en).proves) ? obj(obj(verify.summaries).en).proves as string[] : []).map((x) => <li key={x}>{x}</li>)}</ul>
          <h3>What this does not prove</h3><ul className="proves">{(Array.isArray(obj(obj(verify.summaries).en).doesNotProve) ? obj(obj(verify.summaries).en).doesNotProve as string[] : []).map((x) => <li key={x}>{x}</li>)}</ul>
        </div>}
      </section>}

      {tab === "reviewer" && <section className="panel"><h2>Human review queue</h2>
        <p className="sub">Uncertain and flagged cases wait here, including seeded synthetic cases and cases from your student runs in this browser. Reviewers see reason codes and evidence references.</p>
        <div style={{ maxWidth: 420 }}>{tokenField("reviewer", "Reviewer token")}</div>
        <button className="btn" disabled={!!busy} onClick={() => act("queue", async () => {
          if (!tokens.reviewer) throw new Error("Enter the reviewer demo token first.");
          let caseTokens: string[] = [];
          try { caseTokens = JSON.parse(localStorage.getItem("verity-review-cases") ?? "[]") as string[]; } catch { caseTokens = []; }
          setQueue(arr((await api("/api/review/queue", tokens.reviewer, { method: "POST", body: JSON.stringify({ caseTokens }) })).cases));
        })}>Load queue</button>
        {queue !== null && (queue.length === 0 ? <div className="empty" style={{ marginTop: 16 }}>Queue is empty. Run a scripted or padded persona as a student to create a review case.</div>
          : <table style={{ marginTop: 16 }}><thead><tr><th>Verification</th><th>Reasons</th><th>Evidence</th><th>Decision</th></tr></thead>
            <tbody>{queue.map((c) => <tr key={text(c.verificationId)}><td className="mono">{text(c.verificationId).slice(0, 8)}…</td>
              <td>{text(c.displayName)}{c.seeded ? " · seeded synthetic" : ""}<br />{Array.isArray(c.reasons) ? [...new Set(c.reasons as string[])].join(", ") : "—"}</td>
              <td>{Array.isArray(c.evidenceReferences) ? `${c.evidenceReferences.length} records` : "—"}</td>
              <td><div className="row">
                <button className="btn small" disabled={!!busy} onClick={() => act("decide", async () => {
                  const d = await api("/api/review/decide", tokens.reviewer, { method: "POST", body: JSON.stringify({ verificationId: c.verificationId, decision: "issue_with_limitations", caseToken: c.caseToken }) });
                  setNotice(`Reviewer decision recorded. Outcome: ${text(d.outcome).replaceAll("_", " ")}.`); setQueue(queue.filter((x) => x.verificationId !== c.verificationId));
                })}>Issue with limitations</button>
                <button className="btn small secondary" disabled={!!busy} onClick={() => act("decide2", async () => {
                  await api("/api/review/decide", tokens.reviewer, { method: "POST", body: JSON.stringify({ verificationId: c.verificationId, decision: "continue_review", caseToken: c.caseToken }) });
                  setNotice("Case kept in review. Audit trace updated.");
                })}>Keep in review</button></div></td></tr>)}</tbody></table>)}
      </section>}

      {tab === "metrics" && <section className="panel"><h2>Synthetic evaluation</h2>
        <p className="sub">Held-out synthetic cases only. These are not real-world performance claims.</p>
        <div style={{ maxWidth: 420 }}>{tokenField("reviewer", "Reviewer token")}</div>
        <button className="btn" disabled={!!busy} onClick={() => act("metrics", async () => {
          if (!tokens.reviewer) throw new Error("Enter the reviewer demo token first.");
          setMetrics(await api("/api/metrics", tokens.reviewer));
        })}>Load evaluation</button>
        {metrics && <div className="kpis wide" style={{ marginTop: 20 }}>
          <div className="kpi"><small>Cases</small><strong>{text(metrics.cases)}</strong><span>Held-out synthetic</span></div>
          <div className="kpi"><small>Precision</small><strong>{pct(metrics.precision)}</strong><span>Flagged cases correct</span></div>
          <div className="kpi blue"><small>Recall</small><strong>{pct(metrics.recall)}</strong><span>Manipulated cases caught</span></div>
          <div className="kpi amber"><small>False positives</small><strong>{pct(metrics.falsePositiveRate)}</strong><span>Genuine cases flagged</span></div>
          <div className="kpi red"><small>False negatives</small><strong>{pct(metrics.falseNegativeRate)}</strong><span>Manipulated cases missed</span></div>
          <div className="kpi blue"><small>Blind fields</small><strong>{Array.isArray(metrics.fieldsDisclosedInBlindVerify) ? metrics.fieldsDisclosedInBlindVerify.length : "—"}</strong><span>Identity not included</span></div>
        </div>}
        {metrics && <p className="hint" style={{ marginTop: 14 }}>{text(obj(metrics.verificationTime).note)}</p>}
      </section>}
    </main>
    <footer className="footer">Verity · Proof over Profiles</footer>
    </div>
  </div>;
}
