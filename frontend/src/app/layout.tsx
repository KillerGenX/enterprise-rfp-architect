import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Enterprise RFP & Solution Architect Copilot",
  description:
    "Applied AI workbench transforming enterprise RFPs into grounded solution architectures, Hybrid RAG service mappings, and 3-Year TCO/ROI financial models.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased min-h-screen">{children}</body>
    </html>
  );
}
