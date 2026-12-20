"use client";

import React, { useMemo, useState } from "react";
import {
  ShieldAlert,
  ShieldCheck,
  Search,
  Copy,
  Check,
  X,
  ChevronRight,
  FileText,
  BookOpen,
} from "lucide-react";
import type {
  ComplianceItem,
  EvidenceCitation,
  RfpAnalysisResult,
} from "@/lib/types";
import { MermaidDiagram } from "@/components/MermaidDiagram";
import { SlideOverDrawer } from "@/components/ui/MotionPrimitives";

interface ComplianceMatrixViewProps {
  analysis: RfpAnalysisResult;
  isDark?: boolean;
  notify?: (type: "success" | "error" | "info", msg: string) => void;
}

const LEVELS: Array<ComplianceItem["mandatory_level"]> = [
  "Mandatory (Gugur)",
  "Preferred",
  "Optional",
];

function statusStyle(status: ComplianceItem["status"]): {
  bg: string;
  fg: string;
  solid: string;
  label: string;
} {
  if (status === "Comply") {
    return {
      bg: "var(--status-ok-bg)",
      fg: "var(--status-ok)",
      solid: "var(--status-ok)",
      label: "Comply",
    };
  }
  if (status === "Partial") {
    return {
      bg: "var(--status-warn-bg)",
      fg: "var(--status-warn)",
      solid: "var(--status-warn)",
      label: "Partial",
    };
  }
  return {
    bg: "var(--status-danger-bg)",
    fg: "var(--status-danger)",
    solid: "var(--status-danger)",
    label: "Gap",
  };
}

function levelShort(level: ComplianceItem["mandatory_level"]): string {
  if (level === "Mandatory (Gugur)") return "Mandatory";
  return level;
}

function extractEvidenceCode(source: string, idx: number): string {
  if (!source) return `E${idx + 1}`;
  const match = source.match(/\b(E\d+|DOC-\d+|KAK-\d+|TOR-\d+|REF-\d+)\b/i);
  return match ? match[1].toUpperCase() : `E${idx + 1}`;
}

function sourceTypeMeta(sourceType?: string): {
  label: string;
  bg: string;
  fg: string;
  isKb: boolean;
} {
  const norm = (sourceType || "").toLowerCase();
  if (norm.includes("kb") || norm.includes("knowledge") || norm.includes("profile") || norm.includes("catalog")) {
    return {
      label: "KB",
      bg: "var(--status-ok-bg)",
      fg: "var(--status-ok)",
      isKb: true,
    };
  }
  if (norm.includes("tender") || norm.includes("rfp") || norm.includes("kak") || norm.includes("tor") || !norm) {
    return {
      label: "Tender",
      bg: "var(--status-info-bg)",
      fg: "var(--status-info)",
      isKb: false,
    };
  }
  return {
    label: sourceType || "Tender",
    bg: "var(--bg-surface)",
    fg: "var(--text-secondary)",
    isKb: false,
  };
}

function citationBadgeLabel(citations: EvidenceCitation[]): string {
  if (citations.length === 1) {
    return citations[0]?.cite_id || "E1";
  }
  const first = citations[0]?.cite_id || "E1";
  return `${first} · ${citations.length}`;
}

export default function ComplianceMatrixView({
  analysis,
  isDark = false,
  notify,
}: ComplianceMatrixViewProps) {
  const matrix = analysis.compliance_matrix || [];

  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [levelFilter, setLevelFilter] = useState<ComplianceItem["mandatory_level"] | null>(null);
  const [bidBreakersOnly, setBidBreakersOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedClause, setSelectedClause] = useState<ComplianceItem | null>(null);
  const [copiedMitigation, setCopiedMitigation] = useState(false);

  const categories = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const item of matrix) {
      const cat = item.category || "General";
      if (!seen.has(cat)) {
        seen.add(cat);
        list.push(cat);
      }
    }
    return list;
  }, [matrix]);

  const bidBreakerCount = useMemo(
    () =>
      matrix.filter(
        (c) => c.mandatory_level === "Mandatory (Gugur)" && c.status !== "Comply"
      ).length,
    [matrix]
  );

  const complyCount = useMemo(
    () => matrix.filter((c) => c.status === "Comply").length,
    [matrix]
  );

  const partialCount = useMemo(
    () => matrix.filter((c) => c.status === "Partial").length,
    [matrix]
  );

  const gapCount = useMemo(
    () => matrix.filter((c) => c.status === "Gap").length,
    [matrix]
  );

  const heatmap = useMemo(() => {
    const map: Record<string, Record<string, ComplianceItem[]>> = {};
    for (const level of LEVELS) {
      map[level] = {};
      for (const cat of categories) {
        map[level][cat] = [];
      }
    }
    for (const item of matrix) {
      const cat = item.category || "General";
      if (map[item.mandatory_level]?.[cat]) {
        map[item.mandatory_level][cat].push(item);
      }
    }
    return map;
  }, [matrix, categories]);

  const hasActiveFilter = Boolean(
    categoryFilter || levelFilter || bidBreakersOnly || searchQuery.trim()
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return matrix.filter((c) => {
      if (bidBreakersOnly) {
        if (c.mandatory_level !== "Mandatory (Gugur)" || c.status === "Comply") {
          return false;
        }
      }
      if (levelFilter && c.mandatory_level !== levelFilter) return false;
      if (categoryFilter && (c.category || "General") !== categoryFilter) return false;
      if (q) {
        const citationMatch = (c.evidence_citations || []).some(
          (cit) =>
            (cit.cite_id || "").toLowerCase().includes(q) ||
            (cit.filename || "").toLowerCase().includes(q) ||
            (cit.excerpt || "").toLowerCase().includes(q)
        );
        return (
          c.clause_id.toLowerCase().includes(q) ||
          c.requirement.toLowerCase().includes(q) ||
          c.category.toLowerCase().includes(q) ||
          (c.evidence_source || "").toLowerCase().includes(q) ||
          citationMatch
        );
      }
      return true;
    });
  }, [matrix, bidBreakersOnly, levelFilter, categoryFilter, searchQuery]);

  const clearFilters = () => {
    setCategoryFilter(null);
    setLevelFilter(null);
    setBidBreakersOnly(false);
    setSearchQuery("");
  };

  const handleToggleBidBreakers = () => {
    setCategoryFilter(null);
    setLevelFilter(null);
    setBidBreakersOnly((v) => !v);
  };

  const handleCopyMitigation = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMitigation(true);
      notify?.("success", "Mitigation note copied to clipboard.");
      setTimeout(() => setCopiedMitigation(false), 1800);
    } catch {
      notify?.("error", "Clipboard unavailable.");
    }
  };

  const selectedIndex = selectedClause
    ? matrix.findIndex((c) => c.clause_id === selectedClause.clause_id)
    : -1;

  return (
    <div className="space-y-5">
      {/* Compliance Matrix Surface */}
      <div className="surface-card overflow-hidden">
        {/* Header + Bid-Breaker Callout Pill */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
              Clause compliance matrix
            </h2>
            <div className="flex items-center gap-2.5 text-[11.5px] tabular-nums text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-[2px]" style={{ backgroundColor: "var(--status-ok)" }} />
                {complyCount} comply
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-[2px]" style={{ backgroundColor: "var(--status-warn)" }} />
                {partialCount} partial
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-[2px]" style={{ backgroundColor: "var(--status-danger)" }} />
                {gapCount} gap
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleToggleBidBreakers}
            className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium cursor-pointer transition-colors"
            style={{
              backgroundColor:
                bidBreakerCount > 0 ? "var(--status-danger-bg)" : "var(--status-ok-bg)",
              color: bidBreakerCount > 0 ? "var(--status-danger)" : "var(--status-ok)",
              outline: bidBreakersOnly
                ? `2px solid ${bidBreakerCount > 0 ? "var(--status-danger)" : "var(--status-ok)"}`
                : "none",
              outlineOffset: "1px",
            }}
          >
            {bidBreakerCount > 0 ? (
              <ShieldAlert className="h-3.5 w-3.5" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )}
            <span className="tabular-nums">
              {bidBreakerCount > 0
                ? `${bidBreakerCount} mandatory bid-breaker${bidBreakerCount === 1 ? "" : "s"}`
                : "0 mandatory gaps"}
            </span>
          </button>
        </div>

        {/* Mandatory (Gugur) x Category Micro-Heatmap Strip */}
        {categories.length > 0 && (
          <div className="overflow-x-auto border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/35 px-5 py-3.5">
            <div className="min-w-[520px]">
              <table className="w-full border-collapse text-[11.5px]">
                <thead>
                  <tr>
                    <th className="w-[150px] pb-2 pr-3 text-left font-medium text-[var(--text-muted)]">
                      Level × category
                    </th>
                    {categories.map((cat) => {
                      const active = categoryFilter === cat;
                      return (
                        <th key={cat} className="pb-2 px-1.5 text-left font-normal">
                          <button
                            type="button"
                            onClick={() => {
                              setBidBreakersOnly(false);
                              setCategoryFilter(active ? null : cat);
                            }}
                            className={`rounded-md px-2 py-0.5 text-[11.5px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                              active
                                ? "bg-[var(--cta-bg)] text-[var(--cta-fg)]"
                                : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            {cat}
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {LEVELS.map((level) => {
                    const activeLevel = levelFilter === level;
                    const rowTotal = categories.reduce(
                      (acc, cat) => acc + (heatmap[level]?.[cat]?.length || 0),
                      0
                    );
                    if (rowTotal === 0) return null;
                    return (
                      <tr key={level}>
                        <td className="py-2 pr-3">
                          <button
                            type="button"
                            onClick={() => {
                              setBidBreakersOnly(false);
                              setLevelFilter(activeLevel ? null : level);
                            }}
                            className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11.5px] font-medium cursor-pointer transition-colors ${
                              activeLevel
                                ? "bg-[var(--cta-bg)] text-[var(--cta-fg)]"
                                : level === "Mandatory (Gugur)"
                                ? "text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                                : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                            }`}
                          >
                            <span>{level}</span>
                            <span className="font-mono text-[10.5px] opacity-70 tabular-nums">
                              {rowTotal}
                            </span>
                          </button>
                        </td>
                        {categories.map((cat) => {
                          const items = heatmap[level]?.[cat] || [];
                          return (
                            <td key={cat} className="py-2 px-3">
                              {items.length === 0 ? (
                                <span className="text-[11px] text-[var(--text-muted)] opacity-40">
                                  —
                                </span>
                              ) : (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {items.map((item) => {
                                    const st = statusStyle(item.status);
                                    return (
                                      <button
                                        key={item.clause_id}
                                        type="button"
                                        onClick={() => setSelectedClause(item)}
                                        title={`${item.clause_id} · ${item.status} — ${item.requirement}`}
                                        aria-label={`Inspect clause ${item.clause_id} (${item.status})`}
                                        className="h-[10px] w-[10px] rounded-[2px] cursor-pointer transition-transform hover:scale-125"
                                        style={{ backgroundColor: st.solid }}
                                      />
                                    );
                                  })}
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Filter & Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-hairline)] px-5 py-2.5">
          <div className="relative min-w-[220px] flex-1 max-w-[360px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search clause ID, requirement, E1 citation..."
              className="input-field h-8 w-full pl-8 pr-3 text-[12.5px]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            {categoryFilter && (
              <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-subtle)] px-2 py-1 text-[var(--text-secondary)]">
                {categoryFilter}
                <button
                  type="button"
                  onClick={() => setCategoryFilter(null)}
                  className="hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
            {levelFilter && (
              <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-subtle)] px-2 py-1 text-[var(--text-secondary)]">
                {levelShort(levelFilter)}
                <button
                  type="button"
                  onClick={() => setLevelFilter(null)}
                  className="hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
            {hasActiveFilter && (
              <button
                type="button"
                onClick={clearFilters}
                className="font-medium text-[var(--accent-strong)] hover:underline cursor-pointer"
              >
                Clear filters
              </button>
            )}
            <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
              {filteredRows.length}/{matrix.length}
            </span>
          </div>
        </div>

        {/* Scannable Compliance Table */}
        <div className="hidden grid-cols-12 items-center gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/30 px-5 py-2 text-[11.5px] font-medium text-[var(--text-muted)] md:grid">
          <div className="col-span-2">Clause ID</div>
          <div className="col-span-2">Category</div>
          <div className="col-span-5">Requirement</div>
          <div className="col-span-1">Level</div>
          <div className="col-span-2 text-right">Status</div>
        </div>

        {filteredRows.length === 0 ? (
          <div className="px-5 py-10 text-center text-[13px] text-[var(--text-muted)]">
            No compliance clauses match the active filter.
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {filteredRows.map((c) => {
              const st = statusStyle(c.status);
              const isMandatory = c.mandatory_level === "Mandatory (Gugur)";
              const citations = c.evidence_citations || [];
              const hasPage = c.source_page != null;
              return (
                <button
                  key={c.clause_id}
                  type="button"
                  onClick={() => setSelectedClause(c)}
                  className="group grid w-full grid-cols-1 gap-2 px-5 py-3 text-left hover:bg-[var(--bg-subtle)]/50 cursor-pointer transition-colors md:grid-cols-12 md:items-center md:gap-3"
                >
                  <div className="flex flex-wrap items-center gap-1.5 md:col-span-2">
                    <span className="font-mono text-[12px] font-semibold text-[var(--text-primary)] tabular-nums">
                      {c.clause_id}
                    </span>
                  </div>

                  <div className="truncate text-[12px] text-[var(--text-secondary)] md:col-span-2">
                    {c.category}
                  </div>

                  <div className="min-w-0 md:col-span-5">
                    <p className="line-clamp-2 text-[12.5px] leading-snug text-[var(--text-primary)]">
                      {c.requirement}
                    </p>
                    {(hasPage || citations.length > 0) && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {hasPage && (
                          <span className="inline-flex items-center rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--text-secondary)]">
                            Hal {c.source_page}
                          </span>
                        )}
                        {citations.length > 0 && (
                          <span
                            className="inline-flex items-center gap-1 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--accent-strong)]"
                            title={`${citations.length} verifiable evidence citation${citations.length === 1 ? "" : "s"}`}
                          >
                            <FileText className="h-2.5 w-2.5" />
                            {citationBadgeLabel(citations)}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="md:col-span-1">
                    <span
                      className={`text-[11.5px] font-medium ${
                        isMandatory
                          ? "text-[var(--text-primary)]"
                          : "text-[var(--text-muted)]"
                      }`}
                    >
                      {levelShort(c.mandatory_level)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 md:col-span-2 md:justify-end">
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                      style={{ backgroundColor: st.bg, color: st.fg }}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: st.fg }}
                      />
                      {st.label}
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)] opacity-0 transition-opacity group-hover:opacity-100" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Architecture Blueprint & ADRs */}
      <div className="surface-card overflow-hidden">
        <div className="border-b border-[var(--border-hairline)] px-5 py-4">
          <h2 className="text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
            Architecture blueprint
          </h2>
          {analysis.architecture_overview && (
            <p className="mt-1.5 max-w-[88ch] text-[13px] leading-relaxed text-[var(--text-secondary)]">
              {analysis.architecture_overview}
            </p>
          )}
        </div>

        {analysis.mermaid_diagram && (
          <div className="border-b border-[var(--border-hairline)] p-5">
            <MermaidDiagram chart={analysis.mermaid_diagram} isDark={isDark} />
          </div>
        )}

        {analysis.architecture_decisions.length > 0 && (
          <div className="grid grid-cols-1 divide-y divide-[var(--border-hairline)] md:grid-cols-3 md:divide-x md:divide-y-0">
            {analysis.architecture_decisions.map((adr) => (
              <div key={adr.adr_id} className="flex flex-col justify-between px-5 py-4">
                <div>
                  <span className="font-mono text-[11px] font-semibold text-[var(--accent-strong)]">
                    {adr.adr_id}
                  </span>
                  <h3 className="mt-1.5 text-[13.5px] font-semibold text-[var(--text-primary)]">
                    {adr.title}
                  </h3>
                  <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                    {adr.decision}
                  </p>
                </div>
                <div className="mt-3 space-y-1.5 border-t border-[var(--border-hairline)] pt-2.5 text-[11.5px] text-[var(--text-muted)]">
                  <div>
                    <span className="font-medium text-[var(--text-secondary)]">Rationale: </span>
                    {adr.rationale}
                  </div>
                  {adr.trade_off && (
                    <div>
                      <span className="font-medium text-[var(--text-secondary)]">Trade-off: </span>
                      {adr.trade_off}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Clause Inspector Slide-Over Drawer */}
      <SlideOverDrawer
        open={Boolean(selectedClause)}
        onClose={() => {
          setSelectedClause(null);
          setCopiedMitigation(false);
        }}
        title={selectedClause ? `Clause ${selectedClause.clause_id}` : ""}
        subtitle={selectedClause?.category}
        widthClass="max-w-[480px]"
      >
        {selectedClause && (() => {
          const st = statusStyle(selectedClause.status);
          const citations = selectedClause.evidence_citations || [];
          const evidenceCode = extractEvidenceCode(
            selectedClause.evidence_source,
            Math.max(0, selectedIndex)
          );
          return (
            <div className="space-y-5">
              {/* Status, Level & Source Page Meta */}
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium"
                  style={{ backgroundColor: st.bg, color: st.fg }}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: st.fg }}
                  />
                  {st.label}
                </span>
                <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)]">
                  {selectedClause.mandatory_level}
                </span>
                {selectedClause.source_page != null && (
                  <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 font-mono text-[11px] font-medium tabular-nums text-[var(--text-secondary)]">
                    Hal {selectedClause.source_page}
                  </span>
                )}
              </div>

              {/* Full Requirement Text */}
              <div className="border-t border-[var(--border-hairline)] pt-4">
                <div className="text-[12px] font-medium text-[var(--text-muted)]">
                  Requirement
                </div>
                <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--text-primary)]">
                  {selectedClause.requirement}
                </p>
              </div>

              {/* Verifiable Evidence Citations (v6.0) */}
              <div className="border-t border-[var(--border-hairline)] pt-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[var(--text-muted)]">
                    Evidence citations
                  </span>
                  {citations.length > 0 && (
                    <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      {citations.length} verified
                    </span>
                  )}
                </div>

                {citations.length > 0 ? (
                  <div className="mt-2.5 space-y-2.5">
                    {citations.map((cit, idx) => {
                      const srcMeta = sourceTypeMeta(cit.source_type);
                      return (
                        <div
                          key={`${cit.cite_id || "E"}-${cit.chunk_id || idx}`}
                          className="surface-recessed space-y-2 px-3.5 py-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="shrink-0 rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--accent-strong)]">
                                {cit.cite_id || `E${idx + 1}`}
                              </span>
                              <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                                {cit.filename || "Source document"}
                              </span>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              {cit.page_number != null && (
                                <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10.5px] tabular-nums text-[var(--text-secondary)]">
                                  Hal {cit.page_number}
                                </span>
                              )}
                              <span
                                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium"
                                style={{
                                  backgroundColor: srcMeta.bg,
                                  color: srcMeta.fg,
                                }}
                              >
                                {srcMeta.isKb ? (
                                  <BookOpen className="h-2.5 w-2.5" />
                                ) : (
                                  <FileText className="h-2.5 w-2.5" />
                                )}
                                {srcMeta.label}
                              </span>
                            </div>
                          </div>

                          {cit.excerpt && (
                            <blockquote className="rounded-lg bg-[var(--bg-surface)]/75 px-3 py-2 text-[12px] italic leading-relaxed text-[var(--text-secondary)]">
                              &ldquo;{cit.excerpt}&rdquo;
                            </blockquote>
                          )}
                        </div>
                      );
                    })}
                    {selectedClause.evidence_source && (
                      <p className="pt-0.5 text-[11.5px] text-[var(--text-muted)]">
                        Summary ref: {selectedClause.evidence_source}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="surface-recessed mt-2 flex items-start gap-2.5 px-3.5 py-2.5">
                    <span className="shrink-0 rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--accent-strong)]">
                      {evidenceCode}
                    </span>
                    <span className="text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                      {selectedClause.evidence_source || "No evidence citation recorded."}
                    </span>
                  </div>
                )}
              </div>

              {/* Mitigation Note */}
              <div className="border-t border-[var(--border-hairline)] pt-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[var(--text-muted)]">
                    Mitigation note
                  </span>
                  {selectedClause.mitigation_note && (
                    <button
                      type="button"
                      onClick={() => handleCopyMitigation(selectedClause.mitigation_note)}
                      className="btn-secondary inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11.5px] font-medium cursor-pointer"
                    >
                      {copiedMitigation ? (
                        <Check className="h-3 w-3 text-[var(--status-ok)]" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedMitigation ? "Copied" : "Copy note"}
                    </button>
                  )}
                </div>
                <p className="mt-2 rounded-xl bg-[var(--bg-subtle)] px-3.5 py-3 text-[12.5px] leading-relaxed text-[var(--text-primary)]">
                  {selectedClause.mitigation_note || "No mitigation action required."}
                </p>
              </div>
            </div>
          );
        })()}
      </SlideOverDrawer>
    </div>
  );
}
