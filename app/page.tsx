"use client";
import { useEffect, useState } from "react";
import { ShieldCheck, UserCheck, Languages, FileSearch, ScanSearch, MessagesSquare, Route } from "lucide-react";
const Logo = () => (
  <span className="lp-logo" aria-hidden="true" style={{ display: "inline-grid", placeItems: "center", width: 38, height: 38, borderRadius: 10, background: "#101613" }}>
    <svg width="24" height="24" viewBox="0 0 64 64"><path d="M32 6l19 6.5V30c0 13-8 22.3-19 27C21 52.3 13 43 13 30V12.5z" fill="none" stroke="#f2f5f7" strokeWidth="4" /><path d="M21.5 32.5l7.5 7.5L44 24.5" fill="none" stroke="#a3e635" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /></svg>
  </span>
);

const timeline = [18,42,12,55,30,8,64,38,72,22,48,90,34,58,14,76,44,26,82,52,18,68,40,95,30,60,16,74,46,66];

const steps = [
  ["1", "Connect your GitHub work", "Enter your GitHub username and give permission. We read only public activity from the last 90 days — never your password."],
  ["2", "Answer 5 questions", "Five short questions about your own project. They show the work is really yours."],
  ["3", "Get your proof card", "Share it with any recruiter. They can check it in under a minute."],
] as const;

const faqs = [
  ["Is this an AI detector?", "No. We do not catch AI. Using AI is not cheating here. We prove you did the work and understand it."],
  ["Will recruiters see my name and college?", "Not at first. They see your work first. You share your name only if you want to."],
  ["What if I study irregularly?", "That is fine. It does not lower your skill. If we are unsure, a person reviews your case. Nobody is rejected automatically."],
  ["What work can I connect?", "Your public GitHub work today — it is Verity's work-record source. You give permission first, and recruiters never see your username. Rings records were not provided to us; if they become available, the same agents and proof card will check that record instead."],
  ["Can I enter someone else's GitHub username?", "Please do not — enter your own. Today we read that public work directly and do not separately prove the username is yours; we state that limit openly instead of hiding it. Your card is bound to your Verity account, and the 5 live questions about that exact work are what a borrowed username cannot answer for you. GitHub sign-in to prove ownership is the next step."],
] as const;

export default function Landing() {
  const [account, setAccount] = useState<{role?:string;name?:string}|null>(null);
  const [checked, setChecked] = useState(false);
  const [metrics, setMetrics] = useState<Record<string, unknown> | null>(null);
  useEffect(() => { fetch("/api/metrics").then((r) => r.json()).then(setMetrics).catch(() => {}); }, []);
  useEffect(()=>{ fetch("/api/auth/me").then(r=>r.json()).then(d=>{ const a=d?.account; if(a?.id) setAccount({role:a.role,name:a.displayName}); }).catch(()=>{}).finally(()=>setChecked(true)); },[]);
  const ctaHref = account?.role==="recruiter" ? "/app?tab=recruiter" : account ? "/app?tab=account" : "/app?tab=account";
  const ctaLabel = !checked ? "Start verification" : account?.role==="recruiter" ? "Find students" : account ? "Open my profile" : "Start verification";
  const heroLabel = !checked ? "Check the work" : account?.role==="recruiter" ? "Find verified students" : account ? "Continue — my profile" : "Check the work";
  return (
    <div className="lp">
      <header className="lp-nav">
        <a className="lp-brand" href="/" aria-label="Verity home"><Logo /><span>Verity</span></a>
        <nav aria-label="Landing">
          <a href="#demo">See it decide</a>
          <a href="#results">Results</a>
          <a href="#how">How it works</a>
          <a href="#employer">For recruiters</a>
          <a href="#privacy">Privacy</a>
          <a href="#faq">FAQ</a>
        </nav>
        <a className="lp-nav-verify" href="/app?tab=employer">Verify a card</a>
        <a className="lp-cta" href={ctaHref}>{ctaLabel}</a>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-hero-copy">
            
            <h1>Is that resume<br />telling the truth?</h1>
            <p className="lp-lede">Ninety days of real GitHub work. Five questions only the person who did it can answer. One proof card a recruiter can trust — your name stays hidden until you reveal it.</p>
            <div className="lp-actions">
              <a className="lp-cta big" href={ctaHref}>{heroLabel}</a>
            </div>
            <ul className="lp-hero-points">
              <li className="flex items-center gap-2"><ShieldCheck size={16} aria-hidden />No password sharing</li>
              <li className="flex items-center gap-2"><UserCheck size={16} aria-hidden />Never auto-rejected</li>
              <li className="flex items-center gap-2"><Languages size={16} aria-hidden />English + Hindi summary</li>
            </ul>
            <div className="lp-hero-info">
              <div><b className="flex items-center gap-2"><FileSearch size={16} aria-hidden />Agent 1 · Evidence</b><span>Is there enough real work to judge?</span></div>
              <div><b className="flex items-center gap-2"><ScanSearch size={16} aria-hidden />Agent 2 · Integrity</b><span>Copied, padded, or machine-made?</span></div>
              <div><b className="flex items-center gap-2"><MessagesSquare size={16} aria-hidden />Agent 3 · Assessment</b><span>Five questions from your own commits.</span></div>
              <div><b className="flex items-center gap-2"><Route size={16} aria-hidden />Captain decides</b><span>Card, more questions, or a human. Never auto-rejected.</span></div>
            </div>
          </div>

          <figure className="lp-window" aria-label="Verity proof card">
            <figcaption className="lp-window-bar"><span className="lp-issuer"><ShieldCheck size={16} aria-hidden />Issued by Verity</span><em>example · name hidden</em></figcaption>
            <div className="lp-window-body">
              <div className="lp-window-head">
                <div><small>Python programming</small><strong>90 days of GitHub work</strong></div>
                <span className="lp-verdict">Proof card issued</span>
              </div>
              <div className="lp-timeline" aria-hidden="true">
                {timeline.map((h, i) => <i key={i} style={{ height: `${h}%` }} className={i % 5 === 4 ? "dim" : ""} />)}
              </div>
              <div className="lp-axis"><span>Day 1</span><span>Practice, tasks, mistakes fixed</span><span>Day 90</span></div>
              <div className="lp-scores">
                <div><small>Your work</small><strong>83%</strong><span>How well you did</span></div>
                <div><small>Record completeness</small><strong>88%</strong><span>How complete — not trust</span></div>
                <div><small>Trust check</small><strong>No concerns</strong><span>Nothing looks fake</span></div>
              </div>
              <div className="lp-params" aria-label="The 12 work parameters"><span>Steady work</span><span>Clear commits</span><span>Mistakes fixed</span><span>Work with others</span><span>Finished projects</span><span>Recent work</span><span>Range</span><span>Steady pieces</span><span>Fix speed</span><span>Outside work</span><span>Human timing</span><span>Growth</span></div>
              <p className="hint">12 parameters, each with evidence and a reason on the card · 5 viva questions · QR check</p><div className="lp-window-foot">
                <span><b>Name hidden</b> — work first</span>
                <span className="lp-signed">Checked · genuine and unchanged</span>
              </div>
            </div>
          </figure>
        </section>

        <section className="lp-compare" aria-label="The problem">
          <div className="lp-wrap lp-story">
            
            <h2>A resume is only a claim.</h2>
            <p className="lp-big">Anyone can write “Python — expert”. Nobody can check it quickly. So college name and marks decide who gets noticed. Good students get missed.</p>
            <div className="lp-versus lp-cases">
              <div className="good"><p className="lp-case-tag">Real work</p><h3>Steady practice, mistakes fixed</h3><p>Three AI agents agree the work is real. Five questions about her own project confirm it is hers.</p><p className="lp-case-result">Captain: proof card issued ✓</p></div>
              <div className="flagged"><p className="lp-case-tag warn">Machine-looking work</p><h3>Same pattern, every single day</h3><p>Agent 2 · Integrity flags it. The student is not rejected — a person reviews the case.</p><p className="lp-case-result warn">Captain: human review, not rejection</p></div>
            </div>
          </div>
        </section>

        <section id="demo" className="lp-section">
          <div className="lp-wrap lp-story">
            <h2>See it decide. One click each.</h2>
            <p className="lp-big">Three labelled sample records, checked live by the same three agents. Genuine goes to one live question and then a card. Padded and fake are flagged for a person — never auto-rejected.</p>
            <div className="lp-versus lp-cases">
              <div className="good"><p className="lp-case-tag">Genuine</p><h3>Steady practice, mistakes fixed</h3><p>30 days of real-looking work. Answer one live question and the proof card is issued.</p><p className="lp-case-result"><a href="/app?tab=student&case=genuine">Run genuine case →</a></p></div>
              <div className="flagged"><p className="lp-case-tag warn">Padded</p><h3>Long hours, little finished work</h3><p>Hours are inflated but tasks are not. Agent 2 flags it and a person reviews.</p><p className="lp-case-result warn"><a href="/app?tab=student&case=padded">Run padded case →</a></p></div>
              <div className="flagged"><p className="lp-case-tag warn">Fake / machine</p><h3>Same pattern every single day</h3><p>Automated-looking activity. Flagged for human review, not rejected.</p><p className="lp-case-result warn"><a href="/app?tab=student&case=fake">Run fake case →</a></p></div>
            </div>
            <p className="lp-big">Edited card? <a href="/app?tab=employer">Open the example card, then raise its score to 99%</a> — the seal breaks and verification says changed, not missing.</p>
          </div>
        </section>

        <section id="results" className="lp-section">
          <div className="lp-wrap lp-story">
            <h2>Measured, not claimed.</h2>
            <p className="lp-big">300 labelled sample cases — genuine, irregular, shared-device, automated, padded, edited, copied. Synthetic data, reported openly. <a href="/app?tab=metrics">Full results →</a></p>
            {metrics ? <div className="lp-sees">
              <div><strong>{Math.round(Number(metrics.precision) * 1000) / 10}% precision</strong><span>Flagged cases that were really manipulated</span></div>
              <div><strong>{Math.round(Number(metrics.recall) * 100)}% recall</strong><span>Fake records caught; copied work is hardest</span></div>
              <div><strong>{Math.round(Number(metrics.falsePositiveRate) * 100)}% false positives</strong><span>Genuine work wrongly flagged — sent to a person</span></div>
              <div><strong>{Math.round(Number(metrics.humanReviewRate) * 100)}% human review</strong><span>Uncertain cases, never auto-rejected</span></div>
            </div> : <p className="lp-big">Loading the 300-case results…</p>}
          </div>
        </section>

        <section id="how" className="lp-section">
          <div className="lp-wrap lp-story">
            
            <h2>Three simple steps.</h2>
            <ol className="lp-steps3">
              {steps.map(([n, title, body]) => (
                <li key={n}><span>{n}</span><h3>{title}</h3><p>{body}</p></li>
              ))}
            </ol>
            <p className="lp-big">We check steady effort. We check mistakes you fixed. If something looks automated or copied, a person reviews it. You are never rejected automatically.</p>
            <a className="lp-cta big" href={ctaHref}>{ctaLabel}</a>
          </div>
        </section>

        <section id="employer" className="lp-checks">
          <div className="lp-wrap lp-story">
            
            <h2>See the work first. The name later.</h2>
            <p className="lp-big light">You see the skill. You see how much work was checked. You see if anything looks fake. The summary is in English and Hindi. Checking a card takes under a minute.</p>
            <div className="lp-sees">
              <div><strong>Skill</strong><span>Python programming — 83%</span></div>
              <div><strong>Work period</strong><span>90 days of public GitHub work</span></div>
              <div><strong>Name</strong><span>Hidden, until the student shares it</span></div>
            </div>
            <a className="lp-cta big" href="/app?tab=employer">Verify a card</a>
          </div>
        </section>

        <section id="privacy" className="lp-audience">
          <div className="lp-wrap lp-story">
            
            <h2>You control what is shared.</h2>
            <div className="lp-privacy">
              <div><h3>Your permission first</h3><p>We check only the work you choose to share.</p></div>
              <div><h3>Name hidden by default</h3><p>Share it with one employer, only when you are ready.</p></div>
              <div><h3>Honest limits</h3><p>The seal proves the card is genuine. The checked work supports the skill. We say both clearly.</p></div>
            </div>
            <p className="lp-method dark">Honest limits: copied work is still the hardest to catch. Uncertain cases go to a person — never an automatic rejection.</p>
          </div>
        </section>

        <section id="faq" className="lp-faq2">
          <div className="lp-wrap lp-faq-grid">
            <div>
              
              <h2>Simple answers.</h2>
              <p className="lp-faq-side">Connect your GitHub work and get your proof card.</p>
              <a className="lp-link" href={ctaHref}>{ctaLabel} →</a>
            </div>
            <div>
              {faqs.map(([q, a]) => (
                <details key={q}><summary>{q}</summary><p>{a}</p></details>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-final2">
          <div className="lp-wrap">
            <h2>Show your work.<br />Get proof recruiters can trust.</h2>
            <div className="lp-actions center">
              <a className="lp-cta big" href={ctaHref}>{ctaLabel}</a>
              <a className="lp-cta ghost big" href="/app?tab=employer">Verify a card</a>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-footer2">
        <div className="lp-wrap lp-footer-grid">
          <div>
            <a className="lp-brand" href="/" aria-label="Verity home"><Logo /><span>Verity</span></a>
            <p>We don&apos;t catch AI. We prove hard work.</p>
          </div>
          <nav aria-label="Product">
            <h3>Product</h3>
            <a href="#how">How it works</a>
            <a href="#employer">For recruiters</a>
            <a href={ctaHref}>{ctaLabel}</a>
          </nav>
          <nav aria-label="Trust">
            <h3>Trust</h3>
            <a href="/privacy">Privacy</a>
            <a href="/terms">Terms</a>
            <a href="https://github.com/thiteswapnil1212-hue/verity/issues" target="_blank" rel="noreferrer">Contact</a>
            <a href="#faq">FAQ</a>
            <a href="/app?tab=employer">Verify a card</a>
          </nav>
        </div>
        <div className="lp-wrap lp-footer-base"><span>Verity · Proof over Profiles</span><span>Work first · Name hidden</span></div>
      </footer>
    </div>
  );
}
