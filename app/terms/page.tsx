import Link from "next/link";

export const metadata = { title: "Terms — Verity" };

export default function Terms() {
  return (
    <main className="legal">
      <p className="hint"><Link href="/">Verity</Link> · Proof over Profiles</p>
      <h1>Terms, in plain words.</h1>
      <h2>What Verity is</h2>
      <p>Verity checks a work record you share, asks live questions about that work, and issues a proof card a recruiter can verify. It is not an AI detector and using AI tools is not treated as cheating; we test whether you understand and own the work.</p>
      <h2>Your part</h2>
      <ul>
        <li>Enter your own GitHub username. Ownership is not separately verified today, and the card says so.</li>
        <li>Answer the live questions in your own words.</li>
        <li>Share your name only when you are ready; you control reveal, stop-sharing and revoking your card.</li>
      </ul>
      <h2>What the card proves</h2>
      <p>The seal proves the card was issued by Verity and has not been changed. Scores summarise the evidence that was seen, with reasons printed on the card. Work outside the shared record was not seen and is not claimed. A card is evidence for a hiring conversation, not a job guarantee.</p>
      <h2>Fairness</h2>
      <p>Irregular schedules lower record completeness, not skill. Anything uncertain goes to human review. Verity never rejects a student automatically.</p>
      <h2>Contact</h2>
      <p>Questions: open an issue on the public <a href="https://github.com/thiteswapnil1212-hue/verity/issues" target="_blank" rel="noreferrer">Verity GitHub repository</a>.</p>
    </main>
  );
}
