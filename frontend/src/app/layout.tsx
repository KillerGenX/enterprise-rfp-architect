import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "RFP Architect — Enterprise Solution & Bid Copilot",
  description:
    "Applied AI Enterprise RFP, KAK & TOR Architect: Multi-agent extraction, Mandatory Compliance Matrix, Aanwijzing Q&A, Flexible BoQ Deal Desk, & Consulting Deliverables.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased selection:bg-emerald-500/20">{children}</body>
    </html>
  );
}
