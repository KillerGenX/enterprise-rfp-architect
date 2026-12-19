"use client";

import { useEffect, useId, useState } from "react";
import { Check, Code2, Copy } from "lucide-react";

interface MermaidDiagramProps {
  chart: string;
}

export function MermaidDiagram({ chart }: MermaidDiagramProps) {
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
          themeVariables: {
            primaryColor: "#eef2ff",
            primaryTextColor: "#0f172a",
            primaryBorderColor: "#6366f1",
            lineColor: "#475569",
            secondaryColor: "#f0fdf4",
            tertiaryColor: "#f8fafc",
            fontFamily: "ui-sans-serif, system-ui, sans-serif",
          },
          flowchart: {
            curve: "basis",
            padding: 16,
            useMaxWidth: true,
          },
        });
        const { svg: renderedSvg } = await mermaid.render(
          `arch-diagram-${uniqueId}`,
          chart
        );
        if (!cancelled) {
          setSvg(renderedSvg);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Mermaid render failed");
        }
      }
    }

    if (chart.trim()) {
      renderChart();
    }
    return () => {
      cancelled = true;
    };
  }, [chart, uniqueId]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(chart);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-100 bg-slate-50/70">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
          Generated Reference Topology (Mermaid)
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSource((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
          >
            <Code2 className="h-3.5 w-3.5" />
            {showSource ? "View Diagram" : "View Source"}
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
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
        <div className="p-4 bg-slate-950 text-slate-100 overflow-x-auto">
          {error && (
            <p className="text-xs text-amber-300 mb-2">
              Diagram preview note: {error}
            </p>
          )}
          <pre className="text-xs font-mono leading-relaxed whitespace-pre">
            {chart}
          </pre>
        </div>
      ) : (
        <div className="p-6 overflow-x-auto flex justify-center bg-white min-h-[220px] items-center">
          {svg ? (
            <div
              className="w-full flex justify-center [&_svg]:max-w-full [&_svg]:h-auto"
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          ) : (
            <span className="text-xs text-slate-400">
              Rendering architecture topology...
            </span>
          )}
        </div>
      )}
    </div>
  );
}
