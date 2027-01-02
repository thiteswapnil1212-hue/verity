import Link from "next/link";

export default function NotFound() {
  return (
    <main className="not-found">
      <p className="hint">Verity · Proof over Profiles</p>
      <h1>This page does not exist.</h1>
      <p>The link may be old or mistyped. Your proof card link still works — open it exactly as the student sent it.</p>
      <div className="row" style={{ marginTop: 22 }}>
        <Link className="lp-cta big" href="/">Go to Verity home</Link>
        <Link className="lp-cta ghost big" href="/app?tab=employer">Verify a card</Link>
      </div>
    </main>
  );
}
