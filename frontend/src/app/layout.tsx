import type { Metadata } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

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
    <html lang="en" className={`${plusJakarta.variable} ${jetbrainsMono.variable}`}>
      <body className="font-sans antialiased overflow-hidden h-screen">
        {children}
      </body>
    </html>
  );
}
