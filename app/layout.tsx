import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "Verity — Proof over Profiles", description: "Verified, privacy-first skill records built from real work. Synthetic prototype data." };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
