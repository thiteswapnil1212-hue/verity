import Link from "next/link";

export const metadata = { title: "Privacy — Verity" };

export default function Privacy() {
  return (
    <main className="legal">
      <p className="hint"><Link href="/">Verity</Link> · Proof over Profiles</p>
      <h1>Privacy, in plain words.</h1>
      <p>Verity checks work you choose to share and issues a proof card. Your name stays hidden from recruiters until you reveal it.</p>
      <h2>What we read</h2>
      <ul>
        <li>Only with your permission: your public GitHub activity from the last 90 days, plus README, code, commits and pull requests from your main public projects, so agents judge real work instead of counts alone.</li>
        <li>Your account name, email, skill and GitHub username, so your profile and card persist.</li>
        <li>Your answers to the live questions about your own work.</li>
      </ul>
      <h2>What recruiters see</h2>
      <p>Skill, scores with reasons, work period, evidence parameters and whether anything looked copied or automated. They do not see your name, college, GitHub username, repo names or file paths. Your name is shared only when you approve a request, for 24 hours, and you can stop sharing at any time. A screenshot taken after you reveal your name cannot be taken back — reveal late, when a recruiter is serious.</p>
      <h2>What we never collect</h2>
      <p>No GitHub password, no photo, no date of birth, no address, no phone number on the card, and no private repositories. Private work needs your own GitHub sign-in consent, which Verity does not ask for today.</p>
      <h2>Honest limits</h2>
      <p>The card seal proves the card is genuine and unchanged. The checked work supports the skill; it is not a guarantee of future performance. Uncertain cases go to a person — nobody is rejected automatically.</p>
      <h2 id="contact">Contact</h2>
      <p>Questions or a correction request: open an issue on the public <a href="https://github.com/thiteswapnil1212-hue/verity/issues" target="_blank" rel="noreferrer">Verity GitHub repository</a>. Do not post passwords, keys or private work there.</p>
    </main>
  );
}
