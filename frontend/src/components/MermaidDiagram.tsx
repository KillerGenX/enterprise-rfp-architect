"use client";

import { type CSSProperties, useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, Code2, Copy, Minus, Plus, RotateCcw } from "lucide-react";

interface MermaidDiagramProps {
  chart: string;
  isDark?: boolean;
}

const ZOOM_MIN = 0.6;
const ZOOM_MAX = 2.0;
const ZOOM_STEP = 0.15;

export function MermaidDiagram({ chart, isDark }: MermaidDiagramProps) {
  const uniqueId = useId().replace(/:/g, "");
  const renderCounterRef = useRef(0);
  const [svg, setSvg] = useState<string>("");
  const [naturalWidth, setNaturalWidth] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [copied, setCopied] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [docDark, setDocDark] = useState(false);

  // Respect explicit isDark prop when provided; otherwise follow document.documentElement.classList("dark")
  useEffect(() => {
    if (typeof isDark === "boolean") return;
    if (typeof document === "undefined") return;

    const root = document.documentElement;
    const sync = () => setDocDark(root.classList.contains("dark"));
    sync();

    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, [isDark]);

  const resolvedDark = typeof isDark === "boolean" ? isDark : docDark;

  useEffect(() => {
    let cancelled = false;
    const currentRun = ++renderCounterRef.current;

    async function renderChart() {
      try {
        setError(null);
        const mermaid = (await import("mermaid")).default;

        const themeVariables = resolvedDark
          ? {
              fontFamily: "var(--font-sans), ui-sans-serif, system-ui, -apple-system, sans-serif",
              fontSize: "13px",
              background: "transparent",
              mainBkg: "#191816",
              primaryColor: "#191816",
              primaryTextColor: "#FAFAF9",
              primaryBorderColor: "#34D399",
              secondaryColor: "#23211E",
              secondaryTextColor: "#FAFAF9",
              secondaryBorderColor: "#3F3F46",
              tertiaryColor: "#23211E",
              tertiaryTextColor: "#FAFAF9",
              tertiaryBorderColor: "#3F3F46",
              nodeBorder: "#3F3F46",
              lineColor: "#A8A29E",
              textColor: "#FAFAF9",
              titleColor: "#FAFAF9",
              clusterBkg: "#23211E",
              clusterBorder: "#3F3F46",
              edgeLabelBackground: "#191816",
              actorBkg: "#191816",
              actorBorder: "#3F3F46",
              actorTextColor: "#FAFAF9",
              signalColor: "#A8A29E",
              signalTextColor: "#FAFAF9",
            }
          : {
              fontFamily: "var(--font-sans), ui-sans-serif, system-ui, -apple-system, sans-serif",
              fontSize: "13px",
              background: "transparent",
              mainBkg: "#FFFFFF",
              primaryColor: "#FFFFFF",
              primaryTextColor: "#18181B",
              primaryBorderColor: "#059669",
              secondaryColor: "#F5F3EE",
              secondaryTextColor: "#18181B",
              secondaryBorderColor: "#D4D4D8",
              tertiaryColor: "#F5F3EE",
              tertiaryTextColor: "#18181B",
              tertiaryBorderColor: "#D4D4D8",
              nodeBorder: "#D4D4D8",
              lineColor: "#52525B",
              textColor: "#18181B",
              titleColor: "#18181B",
              clusterBkg: "#F5F3EE",
              clusterBorder: "#D4D4D8",
              edgeLabelBackground: "#FFFFFF",
              actorBkg: "#FFFFFF",
              actorBorder: "#D4D4D8",
              actorTextColor: "#18181B",
              signalColor: "#52525B",
              signalTextColor: "#18181B",
            };

        const accent = resolvedDark ? "#34D399" : "#059669";
        const nodeBg = resolvedDark ? "#191816" : "#FFFFFF";
        const surface = resolvedDark ? "#23211E" : "#F5F3EE";
        const border = resolvedDark ? "#3F3F46" : "#D4D4D8";
        const text = resolvedDark ? "#FAFAF9" : "#18181B";
        const line = resolvedDark ? "#A8A29E" : "#52525B";

        mermaid.initialize({
          startOnLoad: false,
          theme: "base",
          securityLevel: "strict",
          themeVariables,
          flowchart: {
            curve: "basis",
            padding: 18,
            useMaxWidth: true,
            nodeSpacing: 46,
            rankSpacing: 52,
          },
          themeCSS: `
            .node rect, .node circle, .node ellipse, .node polygon, .node path {
              fill: ${nodeBg};
              stroke: ${border};
              stroke-width: 1.25px;
              rx: 8px;
              ry: 8px;
            }
            .node.default > rect:first-child {
              stroke: ${border};
            }
            .cluster rect {
              fill: ${surface} !important;
              stroke: ${border} !important;
              stroke-width: 1px !important;
              rx: 10px;
              ry: 10px;
            }
            .edgePath .path {
              stroke: ${line} !important;
              stroke-width: 1.35px !important;
            }
            .arrowheadPath {
              fill: ${accent} !important;
              stroke: ${accent} !important;
            }
            .edgeLabel {
              background-color: ${nodeBg} !important;
              color: ${text} !important;
              font-size: 11px !important;
              padding: 2px 6px !important;
              border-radius: 6px !important;
            }
            .label text, span.nodeLabel, .cluster-label span {
              color: ${text} !important;
              fill: ${text} !important;
            }
          `,
        });

        const renderId = `topo-${uniqueId}-${resolvedDark ? "d" : "l"}-${currentRun}`;
        const { svg: renderedSvg } = await mermaid.render(renderId, chart);
        if (!cancelled) {
          setSvg(renderedSvg);
          const vbMatch = renderedSvg.match(/viewBox="[\d.\s-]+\s+[\d.\s-]+\s+([\d.]+)\s+([\d.]+)"/i);
          if (vbMatch && vbMatch[1]) {
            const parsedW = parseFloat(vbMatch[1]);
            setNaturalWidth(Number.isFinite(parsedW) && parsedW > 0 ? parsedW : null);
          } else {
            setNaturalWidth(null);
          }
        }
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
  }, [chart, uniqueId, resolvedDark]);

  const zoomPct = Math.round(zoom * 100);

  const canvasStyle = useMemo<CSSProperties>(() => {
    if (zoom === 1) {
      return { width: "100%" };
    }
    if (naturalWidth) {
      const scaled = Math.max(240, Math.round(naturalWidth * zoom));
      return { width: `${scaled}px`, minWidth: `${scaled}px` };
    }
    return { width: `${zoomPct}%`, minWidth: `${zoomPct}%` };
  }, [zoom, zoomPct, naturalWidth]);

  const handleZoomIn = () => setZoom((z) => Math.min(ZOOM_MAX, Number((z + ZOOM_STEP).toFixed(2))));
  const handleZoomOut = () => setZoom((z) => Math.max(ZOOM_MIN, Number((z - ZOOM_STEP).toFixed(2))));
  const handleZoomReset = () => setZoom(1);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(chart);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="surface-card overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[var(--border-hairline)]">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="h-2 w-2 rounded-full shrink-0"
            style={{ backgroundColor: "var(--accent)" }}
            aria-hidden="true"
          />
          <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
            System topology
          </span>
          <span className="text-[11.5px] text-[var(--text-muted)]">Mermaid</span>
        </div>

        <div className="flex items-center gap-1.5">
          {!showSource && !error && (
            <div className="inline-flex items-center gap-0.5 rounded-lg bg-[var(--bg-subtle)] px-1 py-0.5">
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={zoom <= ZOOM_MIN}
                aria-label="Zoom out diagram"
                className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleZoomReset}
                title="Reset zoom to 100%"
                aria-label="Reset zoom"
                className="min-w-[44px] px-1.5 py-0.5 rounded-md font-mono text-[11px] font-medium tabular-nums text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
              >
                {zoomPct}%
              </button>
              <button
                type="button"
                onClick={handleZoomIn}
                disabled={zoom >= ZOOM_MAX}
                aria-label="Zoom in diagram"
                className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleZoomReset}
                disabled={zoom === 1}
                aria-label="Reset diagram view"
                className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            </div>
          )}

          <span className="mx-1 h-4 w-px bg-[var(--border-hairline)]" aria-hidden="true" />

          <button
            type="button"
            onClick={() => setShowSource((p) => !p)}
            className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium cursor-pointer transition-colors ${
              showSource
                ? "bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            {showSource ? "Diagram" : "Source"}
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} />
                <span style={{ color: "var(--accent-strong)" }}>Copied</span>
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

      {/* Body */}
      {showSource || error ? (
        <div>
          {error && (
            <div
              className="px-4 py-2 text-[12px] border-b border-[var(--border-hairline)]"
              style={{
                backgroundColor: "var(--status-warn-bg)",
                color: "var(--status-warn)",
              }}
            >
              Diagram preview unavailable ({error}). Showing Mermaid source below.
            </div>
          )}
          <pre className="p-4 text-[11.5px] font-mono leading-relaxed bg-[var(--bg-subtle)] text-[var(--text-primary)] overflow-x-auto">
            {chart}
          </pre>
        </div>
      ) : (
        <div
          className="relative overflow-auto p-6 min-h-[240px] flex items-center"
          style={{
            backgroundColor: "var(--bg-surface)",
          }}
        >
          {svg ? (
            <div
              style={canvasStyle}
              className={`mx-auto flex justify-center transition-[width] duration-150 ${
                zoom === 1
                  ? "[&_svg]:max-w-full [&_svg]:h-auto"
                  : "[&_svg]:w-full [&_svg]:h-auto [&_svg]:!max-w-none"
              }`}
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          ) : (
            <div className="w-full flex items-center justify-center py-10 text-[12.5px] text-[var(--text-muted)]">
              Rendering system topology...
            </div>
          )}
        </div>
      )}
    </div>
  );
}
