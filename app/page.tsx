const Logo = () => (
  <span className="lp-logo" aria-hidden="true">
    <svg width="24" height="24" viewBox="0 0 64 64"><path d="M32 6l19 6.5V30c0 13-8 22.3-19 27C21 52.3 13 43 13 30V12.5z" fill="none" stroke="#c8d0d8" strokeWidth="4" /><path d="M21.5 32.5l7.5 7.5L44 24.5" fill="none" stroke="#a3e635" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /></svg>
  </span>
);

const timeline = [22,34,28,46,38,52,44,60,48,66,54,72,58,80,64,76,68,88,72,84,78,92,82,96,86,90,98,88,94,100];

const checks = [
  ["Steady effort", "Work spread over days, not one suspicious burst the night before applying."],
  ["Real corrections", "Mistakes found and fixed — the pattern real learning leaves behind."],
  ["Ownership", "A two-minute live task and your own explanation of the work."],
  ["Honest flags", "Automated, padded, edited or copied patterns go to a person. Never an automatic rejection."],
] as const;

const faqs = [
  ["Is this an AI detector?", "No. We do not catch AI, and using AI is not treated as cheating. Verity proves sustained work and checks that you understand it."],
  ["What does the signature prove?", "That the card is genuine and has not been edited, and who issued it. It does not by itself prove skill — the checked work behind the card does that."],
  ["Will my name and college be shown?", "No. Employers first see only your verified work. You choose if, when, and to whom to reveal your name."],
  ["What if my schedule is irregular?", "Irregular work lowers confidence, not your skill score. Uncertain cases go to a person for review — nobody is rejected automatically."],
  ["How long does it take?", "A few minutes for you, including the short challenge. Under a minute for an employer to verify the card."],
  ["Is the data real?", "This demonstration uses clearly labelled sample work histories, including a steady worker, an automated profile and an edited record. No real personal data is used."],
] as const;

export default function Landing() {
  return (
    <div className="lp">
      <header className="lp-nav">
        <a className="lp-brand" href="/" aria-label="Verity home"><Logo /><span>Verity</span></a>
        <nav aria-label="Landing">
          <a href="#how">How it works</a>
          <a href="#product">Product</a>
          <a href="#trust">Trust &amp; privacy</a>
          <a href="#faq">FAQ</a>
        </nav>
        <a className="lp-nav-verify" href="/app">Verify a card</a>
        <a className="lp-cta" href="/app">Start verification</a>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-hero-copy">
            <p className="lp-eyebrow"><span />Verified skill records</p>
            <h1>Proof over<br />Profiles.</h1>
            <p className="lp-lede">A résumé can claim anything. Verity checks the work behind the claim — thirty days of practice, mistakes corrected, one live task — and turns it into a signed card an employer can verify in under a minute. Your name stays hidden until you reveal it.</p>
            <div className="lp-actions">
              <a className="lp-cta big" href="/app">Start verification</a>
              <a className="lp-cta ghost big" href="#how">See how it works</a>
            </div>
            <ul className="lp-hero-points">
              <li>No password sharing</li>
              <li>Never auto-rejected</li>
              <li>English + Hindi summary</li>
            </ul>
          </div>

          <figure className="lp-window" aria-label="Verity product preview with sample data">
            <figcaption className="lp-window-bar"><i /><i /><i /><span>verity — my verification</span><em>sample data</em></figcaption>
            <div className="lp-window-body">
              <div className="lp-window-head">
                <div><small>PYTHON PROGRAMMING</small><strong>Aarav (sample) — 30 days of work</strong></div>
                <span className="lp-verdict">Proof card issued</span>
              </div>
              <div className="lp-timeline" aria-hidden="true">
                {timeline.map((h, i) => <i key={i} style={{ height: `${h}%` }} className={i % 5 === 4 ? "dim" : ""} />)}
              </div>
              <div className="lp-axis"><span>Day 1</span><span>Active days, tasks and corrections</span><span>Day 30</span></div>
              <div className="lp-scores">
                <div><small>SKILL EVIDENCE</small><strong>83%</strong><span>Depth, corrections, live task</span></div>
                <div><small>CONFIDENCE</small><strong>88%</strong><span>How complete the evidence is</span></div>
                <div><small>TRUST CHECK</small><strong>Low risk</strong><span>No automated pattern found</span></div>
              </div>
              <div className="lp-window-foot">
                <span><b>Name hidden</b> — employer sees the work first</span>
                <span className="lp-signed">Signed · genuine and unchanged</span>
              </div>
            </div>
          </figure>
        </section>

        <section className="lp-compare" aria-label="Resume compared with a proof card">
          <div className="lp-wrap">
            <div className="lp-compare-grid">
              <div>
                <p className="lp-eyebrow dark"><span />The problem</p>
                <h2>Hiring runs on claims nobody can check.</h2>
                <p>Marks and college names decide who gets noticed. A student from a lesser-known college who did the work every day for a month looks identical on paper to someone who padded a profile in a weekend.</p>
              </div>
              <table className="lp-table">
                <thead><tr><th scope="col"></th><th scope="col">Résumé</th><th scope="col">Verity card</th></tr></thead>
                <tbody>
                  <tr><th scope="row">Skill claim</th><td>Self-reported</td><td>Checked against real work</td></tr>
                  <tr><th scope="row">Edited later</th><td>Undetectable</td><td>Signature check fails</td></tr>
                  <tr><th scope="row">Name &amp; college</th><td>First thing seen</td><td>Hidden until you reveal</td></tr>
                  <tr><th scope="row">Time to verify</th><td>Days of screening</td><td>Under a minute</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section id="how" className="lp-section">
          <div className="lp-wrap">
            <p className="lp-eyebrow dark"><span />How it works</p>
            <h2>Four steps. No exam hall.</h2>
            <ol className="lp-steps2">
              <li><span>01</span><div><h3>Connect your work</h3><p>You choose what to share, with clear consent. Verity never asks for your password.</p></div></li>
              <li><span>02</span><div><h3>Agents check the evidence</h3><p>Evidence, integrity and assessment agents examine consistency, corrections and suspicious patterns. A captain decides what happens next — more evidence, a challenge, or human review.</p></div></li>
              <li><span>03</span><div><h3>One quick challenge</h3><p>A two-minute task, scored on the server, plus your explanation in your own words. It shows the work is really yours.</p></div></li>
              <li><span>04</span><div><h3>Share the signed card</h3><p>Employers verify it blind in under a minute. You reveal your name to one employer, only when you choose.</p></div></li>
            </ol>
          </div>
        </section>

        <section id="product" className="lp-checks">
          <div className="lp-wrap">
            <p className="lp-eyebrow"><span />What gets checked</p>
            <h2>Skill, confidence and trust — kept separate.</h2>
            <p className="lp-checks-lede">One opaque score hides everything that matters. Verity reports three different things, and shows its reasons.</p>
            <div className="lp-checks-grid">
              {checks.map(([title, body]) => (
                <article key={title}><h3>{title}</h3><p>{body}</p></article>
              ))}
            </div>
            <p className="lp-agent-note">Built with a LangGraph verification captain and three specialist agents. Metrics, challenge scoring and signing stay deterministic on the server — the language model never signs a card.</p>
          </div>
        </section>

        <section className="lp-audience">
          <div className="lp-wrap lp-audience-grid">
            <article>
              <p className="lp-eyebrow dark"><span />For students</p>
              <h2>Your college name should not decide your worth.</h2>
              <p>Irregular schedule around a job or exams? That lowers confidence, not your skill. Uncertain cases go to a person, with the exact reasons shown.</p>
              <a className="lp-link" href="/app">Start your verification →</a>
            </article>
            <article>
              <p className="lp-eyebrow dark"><span />For employers</p>
              <h2>Verify first. See the name after.</h2>
              <p>Skill evidence, confidence and trust checks side by side, with a plain summary in English and Hindi — including what the record does not prove.</p>
              <a className="lp-link" href="/app">Verify a proof card →</a>
            </article>
          </div>
        </section>

        <section id="trust" className="lp-trust2">
          <div className="lp-wrap">
            <p className="lp-eyebrow"><span />Trust &amp; privacy</p>
            <h2>Honest by design, including about itself.</h2>
            <div className="lp-trust-grid">
              <div><h3>Consent first</h3><p>Evidence is collected only with permission, and you control every disclosure.</p></div>
              <div><h3>Hidden by default</h3><p>Name and college stay hidden until you reveal them to one specific employer.</p></div>
              <div><h3>Signature ≠ skill</h3><p>Signing proves the card is genuine and unedited. The checked work supports the skill claim.</p></div>
              <div><h3>People decide hard cases</h3><p>Suspicious is not the same as fake. Flagged cases wait for human review.</p></div>
            </div>
            <div className="lp-metrics2">
              <div><strong>300</strong><span>labelled sample cases tested</span></div>
              <div><strong>94.4%</strong><span>of flags were correct</span></div>
              <div><strong>4%</strong><span>genuine work wrongly flagged</span></div>
              <div><strong>36%</strong><span>sent to human review instead</span></div>
            </div>
            <p className="lp-method">Synthetic evaluation: irregular, shared-device, scripted, padded, edited and copied work. Copied work is still the hardest to catch, and we publish that instead of a perfect score.</p>
          </div>
        </section>

        <section id="faq" className="lp-faq2">
          <div className="lp-wrap lp-faq-grid">
            <div>
              <p className="lp-eyebrow dark"><span />FAQ</p>
              <h2>Questions, answered plainly.</h2>
              <p className="lp-faq-side">Still unsure? Open the product and run a sample verification — it takes a few minutes and uses no real data.</p>
              <a className="lp-link" href="/app">Try the sample →</a>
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
            <h2>Show your work.<br />Get proof employers can trust.</h2>
            <div className="lp-actions center">
              <a className="lp-cta big" href="/app">Start verification</a>
              <a className="lp-cta ghost big" href="/app">Verify a card</a>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-footer2">
        <div className="lp-wrap lp-footer-grid">
          <div>
            <a className="lp-brand" href="/" aria-label="Verity home"><Logo /><span>Verity</span></a>
            <p>Verified, privacy-first skill records built from real work. We don&apos;t catch AI. We prove hard work.</p>
          </div>
          <nav aria-label="Product">
            <h3>Product</h3>
            <a href="#how">How it works</a>
            <a href="#product">What gets checked</a>
            <a href="/app">Start verification</a>
            <a href="/app">Verify a card</a>
          </nav>
          <nav aria-label="Trust">
            <h3>Trust</h3>
            <a href="#trust">Trust &amp; privacy</a>
            <a href="#faq">FAQ</a>
            <a href="#trust">Measured quality</a>
          </nav>
        </div>
        <div className="lp-wrap lp-footer-base"><span>Verity · Proof over Profiles</span><span>Sample data for demonstration · No real personal data</span></div>
      </footer>
    </div>
  );
}
