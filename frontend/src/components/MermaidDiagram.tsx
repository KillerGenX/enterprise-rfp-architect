"use client";

import { useEffect, useId, useState } from "react";
import { Check, Code2, Copy } from "lucide-react";

interface MermaidDiagramProps {
  chart: string;
  isDark?: boolean;
}

export function MermaidDiagram({ chart, isDark = false }: MermaidDiagramProps) {
  const uniqueId = useId().replace(/:/g, "");
  const [svg, setSvg] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function renderChart() {
      try {
        setError(null);
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({
          startOnLoad: false,
          theme: "base",
          securityLevel: "strict",
          themeVariables: isDark
            ? {
                primaryColor: "#131922",
                primaryTextColor: "#f2f3f5",
                primaryBorderColor: "#14b8a6",
                lineColor: "#525b6e",
                secondaryColor: "#0e1116",
                tertiaryColor: "#141820",
                clusterBkg: "#0b0d12",
                clusterBorder: "#1d222b",
                fontFamily: "var(--font-sans), ui-sans-serif, system-ui, sans-serif",
              }
            : {
                primaryColor: "#f0fdfa",
                primaryTextColor: "#111315",
                primaryBorderColor: "#0d9488",
                lineColor: "#64748b",
                secondaryColor: "#ffffff",
                tertiaryColor: "#faf9f6",
                clusterBkg: "#faf9f6",
                clusterBorder: "#e6e4de",
                fontFamily: "var(--font-sans), ui-sans-serif, system-ui, sans-serif",
              },
          flowchart: { curve: "basis", padding: 18, useMaxWidth: true },
        });
        const { svg: renderedSvg } = await mermaid.render(
          `topo-${uniqueId}-${isDark ? "d" : "l"}`,
          chart
        );
        if (!cancelled) setSvg(renderedSvg);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Mermaid render failed");
        }
      }
    }

    if (chart.trim()) renderChart();
    return () => {
      cancelled = true;
    };
  }, [chart, uniqueId, isDark]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(chart);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div className="border border-[#E6E4DE] dark:border-[#1D222B] rounded-lg bg-white dark:bg-[#0E1116] overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2 border-b border-[#E6E4DE] dark:border-[#1D222B]">
        <span className="text-[11px] font-medium text-[#5C6270] dark:text-[#8C95A6]">
          System Topology · Mermaid
        </span>
        <div className="flex items-center gap-3 text-[11px]">
          <button
            type="button"
            onClick={() => setShowSource((p) => !p)}
            className="inline-flex items-center gap-1 text-[#5C6270] dark:text-[#8C95A6] hover:text-[#111315] dark:hover:text-white transition"
          >
            <Code2 className="h-3.5 w-3.5" />
            {showSource ? "Diagram" : "Code"}
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 text-[#5C6270] dark:text-[#8C95A6] hover:text-[#111315] dark:hover:text-white transition"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy
              </>
            )}
          </button>
        </div>
      </div>

      {showSource || error ? (
        <pre className="p-4 text-[11px] font-mono leading-relaxed bg-[#090B0E] text-zinc-300 overflow-x-auto">
          {chart}
        </pre>
      ) : (
        <div className="p-6 overflow-x-auto flex justify-center items-center min-h-[220px]">
          {svg ? (
            <div
              className="w-full flex justify-center [&_svg]:max-w-full [&_svg]:h-auto"
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          ) : (
            <span className="text-xs text-[#5C6270] dark:text-[#8C95A6]">
              Rendering topology...
            </span>
          )}
        </div>
      )}
    </div>
  );
}
