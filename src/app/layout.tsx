import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Deposition Contradiction Detector — Impeachment Brief",
  description:
    "Separates direct and inferential contradictions across witness depositions with deterministic, auditable confidence scoring.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased selection:bg-amber-100/90 selection:text-slate-900">
        {children}
      </body>
    </html>
  );
}
