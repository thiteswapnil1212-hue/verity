const Logo = () => (
  <span className="lp-logo" aria-hidden="true">
    <svg width="26" height="26" viewBox="0 0 64 64"><path d="M32 6l19 6.5V30c0 13-8 22.3-19 27C21 52.3 13 43 13 30V12.5z" fill="none" stroke="#c8d0d8" strokeWidth="4" /><path d="M21.5 32.5l7.5 7.5L44 24.5" fill="none" stroke="#a3e635" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /></svg>
  </span>
);

const steps = [
  ["Connect your work", "You choose what to share. Verity reads your work history only with your permission — never your password."],
  ["We check it", "Agents look for steady, real effort and flag patterns that look automated, padded, edited or copied."],
  ["One quick challenge", "A short two-minute task shows the work is really yours. It is not an exam."],
  ["Share your proof card", "You get a signed card an employer can verify in under a minute. Your name stays hidden until you reveal it."],
] as const;

const faqs = [
  ["Is this an AI detector?", "No. We do not catch AI, and using AI is not treated as cheating. Verity proves sustained work and checks that you understand it."],
  ["What does the signature prove?", "That the card is genuine and has not been edited, and who issued it. It does not by itself prove skill — the checked work behind the card does that."],
  ["Will my name and college be shown?", "No. Employers first see only your verified work. You choose if, when, and to whom to reveal your name."],
  ["What if my schedule is irregular?", "Irregular work lowers confidence, not your skill score. Uncertain cases go to a person for review — nobody is rejected automatically."],
  ["How long does verification take?", "About a minute for you, and under a minute for an employer to check your card."],
  ["Is the data real?", "This demonstration uses clearly labelled sample work histories. No real personal data is used."],
] as const;

export default function Landing() {
  return (
    <div className="lp">
      <header className="lp-nav">
        <a className="lp-brand" href="/" aria-label="Verity home"><Logo /><span>Verity</span></a>
        <nav aria-label="Landing">
          <a href="#how">How it works</a>
          <a href="#students">For students</a>
          <a href="#employers">For employers</a>
          <a href="#faq">FAQ</a>
        </nav>
        <a className="lp-cta" href="/app">Start verification</a>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-hero-copy">
            <p className="lp-eyebrow"><span />Verified skill records</p>
            <h1>Proof over Profiles.</h1>
            <p className="lp-lede">Résumés say “trust me”. Verity shows the work. Connect your work, answer one quick check, and share a signed proof card employers can verify in under a minute — with your name hidden until you choose.</p>
            <div className="lp-actions">
              <a className="lp-cta big" href="/app">Start verification</a>
              <a className="lp-cta ghost big" href="/app">Verify a card</a>
            </div>
            <p className="lp-note">Sample data for demonstration · No real personal data · Nobody is rejected automatically</p>
          </div>
          <div className="lp-card" aria-label="Sample proof card preview">
            <div className="lp-seal" aria-hidden="true"><b>VERIFIED</b><span>SIGNED RECORD</span></div>
            <p className="lp-card-kicker">Proof card · sample</p>
            <h2>Python programming</h2>
            <dl>
              <div><dt>Work period</dt><dd>30 days of practice</dd></div>
              <div><dt>Confidence</dt><dd>88%</dd></div>
              <div><dt>Trust check</dt><dd>Low risk</dd></div>
              <div><dt>Name</dt><dd>Hidden until revealed</dd></div>
              <div><dt>Issued by</dt><dd>Verity</dd></div>
            </dl>
            <p className="lp-card-foot">Genuine and unchanged — checked in under a minute.</p>
          </div>
        </section>

        <section id="how" className="lp-section">
          <p className="lp-eyebrow dark"><span />How it works</p>
          <h2>From real work to trusted proof, in four steps.</h2>
          <ol className="lp-steps">
            {steps.map(([title, body], i) => (
              <li key={title}><span className="lp-step-num">{i + 1}</span><h3>{title}</h3><p>{body}</p></li>
            ))}
          </ol>
        </section>

        <section className="lp-split">
          <article id="students">
            <p className="lp-eyebrow dark"><span />For students</p>
            <h2>Your college name should not decide your worth.</h2>
            <p>If you did the work, you can prove it — even from a lesser-known college, even with an irregular schedule around a job or exams. You control exactly what is shared, and to whom.</p>
            <a className="lp-link" href="/app">Start your verification →</a>
          </article>
          <article id="employers">
            <p className="lp-eyebrow dark"><span />For employers</p>
            <h2>Check a card in under a minute.</h2>
            <p>See verified skill, confidence and trust checks separately — never one opaque score. The summary is in plain English and Hindi, and states clearly what the record does and does not prove.</p>
            <a className="lp-link" href="/app">Verify a proof card →</a>
          </article>
        </section>

        <section className="lp-trust">
          <p className="lp-eyebrow"><span />Trust &amp; privacy</p>
          <h2>Honest by design.</h2>
          <ul>
            <li><b>Consent first.</b> Evidence is collected only with your permission.</li>
            <li><b>Hidden by default.</b> Name and college stay hidden until you reveal them to one employer.</li>
            <li><b>Signature ≠ skill.</b> Signing proves the card is genuine and unedited. The checked work supports the skill.</li>
            <li><b>People decide hard cases.</b> Uncertain or flagged cases go to human review. Suspicious is not the same as fake.</li>
          </ul>
        </section>

        <section className="lp-section" aria-label="Measured quality">
          <p className="lp-eyebrow dark"><span />Measured, not claimed</p>
          <h2>Tested on 300 labelled sample cases.</h2>
          <div className="lp-metrics">
            <div><strong>94.4%</strong><span>Flag accuracy</span></div>
            <div><strong>4%</strong><span>Genuine work wrongly flagged</span></div>
            <div><strong>36%</strong><span>Sent to human review</span></div>
            <div><strong>0</strong><span>Automatic rejections</span></div>
          </div>
          <p className="lp-note dark">Synthetic evaluation including irregular, shared-device, scripted, padded, edited and copied work. Copied work is still the hardest to catch — we say so plainly.</p>
        </section>

        <section id="faq" className="lp-section lp-faq">
          <p className="lp-eyebrow dark"><span />FAQ</p>
          <h2>Questions, answered plainly.</h2>
          {faqs.map(([q, a]) => (
            <details key={q}><summary>{q}</summary><p>{a}</p></details>
          ))}
        </section>

        <section className="lp-final">
          <h2>Show your work.<br />Get proof employers can trust.</h2>
          <a className="lp-cta big" href="/app">Start verification</a>
        </section>
      </main>
      <footer className="lp-footer">Verity · Proof over Profiles</footer>
    </div>
  );
}
