import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Solution Studio — Enterprise RFP & Architecture Workbench",
  description:
    "Executive B2B Solution Architect workspace: Multi-source KAK/TOR/Email ingestion, Dynamic Multi-User RAG, Rupiah TCO/ROI modeling, and PPTX/PDF/XLSX deliverables.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="font-sans antialiased overflow-hidden h-screen">
        {children}
      </body>
    </html>
  );
}
