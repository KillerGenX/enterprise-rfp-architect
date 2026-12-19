"use client";

import React, { useState } from "react";
import { ChevronLeft, ChevronRight, Download, StickyNote } from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, Tooltip, Cell } from "recharts";
import type { RfpSlide } from "@/lib/types";

interface LiveProposalDeckPreviewProps {
  projectTitle: string;
  slides: RfpSlide[];
  onDownloadPptx: () => void;
}

const BAR_COLORS = ["#10B981", "#2563EB", "#4F46E5", "#F59E0B", "#0D9488", "#E11D48"];

export default function LiveProposalDeckPreview({
  projectTitle,
  slides,
  onDownloadPptx,
}: LiveProposalDeckPreviewProps) {
  const [idx, setIdx] = useState(0);
  const [showNotes, setShowNotes] = useState(false);

  if (!slides || slides.length === 0) {
    return (
      <div className="surface-card p-10 text-center text-[13px] text-[var(--text-muted)]">
        Run analysis first to generate the 8-slide Executive Proposal Deck.
      </div>
    );
  }

  const safeIdx = Math.min(idx, slides.length - 1);
  const slide = slides[safeIdx];
  const vd = slide.visual_data || {};
  const isDarkSlide = slide.layout === "cover" || slide.layout === "next_steps";

  const chartBars = Array.isArray(vd.chart_bars)
    ? (vd.chart_bars as Array<{ label: string; value: number; unit?: string }>)
    : [];
  const kpiStrip = Array.isArray(vd.kpi_strip) ? (vd.kpi_strip as Array<{ label: string; value: string }>) : [];
  const coverKpis = Array.isArray(vd.cover_kpis) ? (vd.cover_kpis as Array<{ label: string; value: string }>) : [];
  const compRows = Array.isArray(vd.rows)
    ? (vd.rows as Array<{ clause_id: string; mandatory_level: string; status: string; requirement: string }>)
    : [];
  const archCols = Array.isArray(vd.columns)
    ? (vd.columns as Array<{ short_label: string; solution: string; value_str: string; billing: string; rationale: string }>)
    : [];
  const milestones = Array.isArray(vd.milestones)
    ? (vd.milestones as Array<{ phase: string; milestone: string; owner: string; deliverable: string; success_kpi: string }>)
    : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIdx((v) => Math.max(0, v - 1))}
            disabled={safeIdx === 0}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="tabular-nums font-mono text-[12.5px] font-medium text-[var(--text-secondary)]">
            Slide {safeIdx + 1} / {slides.length}
          </span>
          <button
            type="button"
            onClick={() => setIdx((v) => Math.min(slides.length - 1, v + 1))}
            disabled={safeIdx === slides.length - 1}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowNotes((v) => !v)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--text-secondary)]"
          >
            <StickyNote className="h-3.5 w-3.5" />
            {showNotes ? "Hide notes" : "Speaker notes"}
          </button>
          <button
            type="button"
            onClick={onDownloadPptx}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#10B981] px-3.5 text-[12px] font-medium text-white hover:bg-[#059669]"
          >
            <Download className="h-3.5 w-3.5" />
            Download PPTX
          </button>
        </div>
      </div>

      {/* 16:9 Consulting Slide Canvas */}
      <div
        className={`relative aspect-[16/9] w-full overflow-hidden rounded-2xl border p-7 shadow-md flex flex-col justify-between ${
          isDarkSlide
            ? "border-slate-800 bg-[#0B1220] text-white"
            : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
        }`}
      >
        {/* Top Accent Strip */}
        <div className="absolute inset-x-0 top-0 h-1 bg-[#10B981]" />

        {/* Slide Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#10B981]">
              {projectTitle} · Slide {slide.slide_number}
            </div>
            <h3 className="mt-1 text-[20px] font-semibold leading-snug tracking-[-0.02em] sm:text-[22px]">
              {slide.title}
            </h3>
            {slide.subtitle && (
              <p className={`mt-1 text-[12.5px] ${isDarkSlide ? "text-slate-300" : "text-[var(--text-muted)]"}`}>
                {slide.subtitle}
              </p>
            )}
          </div>
          {slide.key_metric_value && (
            <div
              className={`shrink-0 rounded-xl px-3.5 py-2 text-right ${
                isDarkSlide ? "bg-white/10" : "bg-[var(--accent-soft)]"
              }`}
            >
              <div className={`text-[10px] font-medium ${isDarkSlide ? "text-slate-300" : "text-[var(--text-muted)]"}`}>
                {slide.key_metric_label}
              </div>
              <div className="tabular-nums font-mono text-[16px] font-semibold text-[#10B981]">
                {slide.key_metric_value}
              </div>
            </div>
          )}
        </div>

        {/* Slide Body by Layout */}
        <div className="my-auto py-3">
          {slide.layout === "cover" && coverKpis.length > 0 ? (
            <div className="grid grid-cols-3 gap-3 pt-4">
              {coverKpis.map((k, i) => (
                <div key={i} className="rounded-xl border border-slate-700/80 bg-slate-900/80 p-4">
                  <div className="text-[11px] uppercase tracking-wide text-slate-400">{k.label}</div>
                  <div className="mt-1.5 tabular-nums font-mono text-[18px] font-semibold text-emerald-400">{k.value}</div>
                </div>
              ))}
            </div>
          ) : slide.layout === "commercial_boq" && chartBars.length > 0 ? (
            <div className="grid grid-cols-12 gap-4 items-center">
              <div className="col-span-6 space-y-2">
                {kpiStrip.length > 0 && (
                  <div className="grid grid-cols-3 gap-2">
                    {kpiStrip.map((k, i) => (
                      <div key={i} className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-app)] p-2">
                        <div className="text-[10px] text-[var(--text-muted)]">{k.label}</div>
                        <div className="mt-0.5 tabular-nums font-mono text-[12px] font-semibold">{k.value}</div>
                      </div>
                    ))}
                  </div>
                )}
                <ul className="space-y-1.5 text-[12px] text-[var(--text-secondary)]">
                  {slide.bullets.slice(0, 4).map((b, i) => (
                    <li key={i} className="truncate">• {b}</li>
                  ))}
                </ul>
              </div>
              <div className="col-span-6 h-[175px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartBars}>
                    <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: "var(--text-muted)", fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="value" radius={[5, 5, 0, 0]} maxBarSize={36}>
                      {chartBars.map((_, i) => (
                        <Cell key={i} fill={BAR_COLORS[i % BAR_COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : slide.layout === "compliance_matrix" && compRows.length > 0 ? (
            <div className="grid grid-cols-2 gap-2.5">
              {compRows.slice(0, 4).map((c, i) => (
                <div key={i} className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-app)] p-3 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold">{c.clause_id} · {c.mandatory_level}</span>
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                      style={{
                        backgroundColor: c.status === "Comply" ? "var(--status-ok-bg)" : c.status === "Partial" ? "var(--status-warn-bg)" : "var(--status-danger-bg)",
                        color: c.status === "Comply" ? "var(--status-ok)" : c.status === "Partial" ? "var(--status-warn)" : "var(--status-danger)",
                      }}
                    >
                      {c.status}
                    </span>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-[var(--text-secondary)]">{c.requirement}</p>
                </div>
              ))}
            </div>
          ) : slide.layout === "architecture" && archCols.length > 0 ? (
            <div className="grid grid-cols-3 gap-3">
              {archCols.slice(0, 3).map((col, i) => (
                <div key={i} className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-app)] p-3.5 text-[12px]">
                  <div className="font-mono text-[10.5px] font-semibold text-[#10B981]">{col.short_label}</div>
                  <div className="mt-1 font-semibold leading-snug">{col.solution}</div>
                  <div className="mt-1.5 font-mono text-[12.5px] font-semibold text-[var(--text-primary)]">{col.value_str}</div>
                  <p className="mt-1 line-clamp-2 text-[11.5px] text-[var(--text-muted)]">{col.rationale}</p>
                </div>
              ))}
            </div>
          ) : slide.layout === "timeline" && milestones.length > 0 ? (
            <div className="grid grid-cols-3 gap-3">
              {milestones.slice(0, 3).map((m, i) => (
                <div key={i} className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-app)] p-3.5 text-[12px]">
                  <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--accent-strong)]">
                    {m.phase}
                  </span>
                  <div className="mt-2 font-semibold">{m.milestone}</div>
                  <p className="mt-1 line-clamp-2 text-[11.5px] text-[var(--text-secondary)]">{m.deliverable}</p>
                </div>
              ))}
            </div>
          ) : (
            <ul className={`space-y-2 text-[13px] ${isDarkSlide ? "text-slate-200" : "text-[var(--text-secondary)]"}`}>
              {slide.bullets.slice(0, 5).map((b, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#10B981]" />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className={`flex items-center justify-between text-[10.5px] ${isDarkSlide ? "text-slate-400" : "text-[var(--text-muted)]"}`}>
          <span>RFP Architect · Executive Technical &amp; Commercial Proposal</span>
          <span className="font-mono">{slide.slide_number} / {slides.length}</span>
        </div>
      </div>

      {/* Slide Filmstrip Thumbnails */}
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
        {slides.map((s, i) => (
          <button
            key={s.slide_number}
            type="button"
            onClick={() => setIdx(i)}
            className={`rounded-lg border p-2 text-left transition-all ${
              i === safeIdx
                ? "border-[#10B981] bg-[var(--accent-soft)]"
                : "border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
            }`}
          >
            <div className="font-mono text-[10px] font-semibold text-[var(--text-muted)]">0{s.slide_number}</div>
            <div className="mt-0.5 truncate text-[11px] font-medium">{s.title}</div>
          </button>
        ))}
      </div>

      {showNotes && slide.speaker_notes && (
        <div className="surface-card p-4 text-[12.5px] text-[var(--text-secondary)]">
          <div className="font-semibold text-[var(--text-primary)]">Speaker Notes (Slide {slide.slide_number})</div>
          <p className="mt-1 leading-relaxed">{slide.speaker_notes}</p>
        </div>
      )}
    </div>
  );
}
