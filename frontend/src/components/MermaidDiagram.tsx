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
                primaryColor: "#16202a",
                primaryTextColor: "#f4f4f6",
                primaryBorderColor: "#14b8a6",
                lineColor: "#64748b",
                secondaryColor: "#12151b",
                tertiaryColor: "#181c24",
                clusterBkg: "#0f1318",
                clusterBorder: "#232833",
                fontFamily: "ui-sans-serif, system-ui, sans-serif",
              }
            : {
                primaryColor: "#f0fdfa",
                primaryTextColor: "#111315",
                primaryBorderColor: "#0d9488",
                lineColor: "#64748b",
                secondaryColor: "#ffffff",
                tertiaryColor: "#faf9f6",
                clusterBkg: "#faf9f6",
                clusterBorder: "#e7e5e0",
                fontFamily: "ui-sans-serif, system-ui, sans-serif",
              },
          flowchart: {
            curve: "basis",
            padding: 16,
            useMaxWidth: true,
          },
        });
        const { svg: renderedSvg } = await mermaid.render(
          `arch-${uniqueId}-${isDark ? "d" : "l"}`,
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
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-stone-200/80 dark:border-zinc-800 bg-stone-50/70 dark:bg-[#161A22]">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-zinc-400">
          Reference Topology (Mermaid)
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowSource((p) => !p)}
            className="inline-flex items-center gap-1.5 rounded-md border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-stone-700 dark:text-zinc-300 hover:bg-stone-50 dark:hover:bg-zinc-800 transition"
          >
            <Code2 className="h-3.5 w-3.5" />
            {showSource ? "Diagram" : "Source"}
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-md border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-stone-700 dark:text-zinc-300 hover:bg-stone-50 dark:hover:bg-zinc-800 transition"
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
        <div className="p-4 bg-zinc-950 text-zinc-200 overflow-x-auto">
          {error && <p className="text-xs text-amber-400 mb-2">{error}</p>}
          <pre className="text-xs font-mono leading-relaxed whitespace-pre">
            {chart}
          </pre>
        </div>
      ) : (
        <div className="p-6 overflow-x-auto flex justify-center min-h-[210px] items-center">
          {svg ? (
            <div
              className="w-full flex justify-center [&_svg]:max-w-full [&_svg]:h-auto"
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          ) : (
            <span className="text-xs text-stone-400 dark:text-zinc-500">
              Rendering architecture topology...
            </span>
          )}
        </div>
      )}
    </div>
  );
}
