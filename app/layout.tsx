import type { Metadata, Viewport } from "next";
import { Inter, Space_Grotesk, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import MotionLayer from "./motion";
const inter = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const display = Space_Grotesk({ subsets: ["latin"], variable: "--font-display-fallback", display: "swap", weight: ["500","600","700"] });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap", weight: ["400","600"] });
export const metadata: Metadata = { title: "Verity — Proof over Profiles", description: "Verified, privacy-first skill records built from real work. Show your work, share a signed proof card, keep your name hidden until you choose.", applicationName: "Verity" };
export const viewport: Viewport = { themeColor: "#0b0e11" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${display.variable} ${mono.variable}`}>
      <head>
        {/* Clash Display by Indian Type Foundry, via Fontshare (free licence) */}
        <link rel="preconnect" href="https://api.fontshare.com" />
        <link rel="preconnect" href="https://cdn.fontshare.com" crossOrigin="anonymous" />
        <link href="https://api.fontshare.com/v2/css?f[]=clash-display@1&display=swap" rel="stylesheet" />
      </head>
      <body><MotionLayer />{children}</body>
    </html>
  );
}
