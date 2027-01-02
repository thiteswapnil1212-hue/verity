import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Verity — Proof over Profiles. Checked work, name hidden.";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 80, background: "#f8f7f2", color: "#101613", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 34, fontWeight: 700 }}>
          <div style={{ display: "flex", width: 64, height: 64, borderRadius: 16, background: "#101613", color: "#a3e635", alignItems: "center", justifyContent: "center", fontSize: 36 }}>✓</div>
          Verity
        </div>
        <div style={{ fontSize: 76, fontWeight: 700, lineHeight: 1.05, marginTop: 44 }}>Is that resume telling the truth?</div>
        <div style={{ fontSize: 32, color: "#3f4a44", marginTop: 28 }}>90 days of real work checked. Name hidden until the student reveals it.</div>
      </div>
    ),
    size,
  );
}
