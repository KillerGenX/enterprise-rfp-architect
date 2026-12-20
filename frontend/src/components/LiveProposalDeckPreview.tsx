"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Maximize2,
  Minimize2,
  ShieldCheck,
  StickyNote,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { RfpAnalysisResult, RfpSlide } from "@/lib/types";
import {
  EXECUTIVE_SPRING,
  FOCUS_EASE,
  SegmentedControl,
} from "@/components/ui/MotionPrimitives";

interface LiveProposalDeckPreviewProps {
  projectTitle: string;
  slides: RfpSlide[];
  onDownloadPptx: () => void;
  analysis?: RfpAnalysisResult | null;
}

type AudienceMode = "client" | "internal";

interface ChartBarDatum {
  label: string;
  value: number;
  unit?: string;
}

interface KpiItem {
  label: string;
  value: string;
}

interface ComplianceRow {
  clause_id: string;
  mandatory_level: string;
  status: string;
  requirement: string;
}

interface ArchColumn {
  short_label: string;
  solution: string;
  value_str: string;
  billing: string;
  rationale: string;
}

interface MilestoneRow {
  phase: string;
  milestone: string;
  owner: string;
  deliverable: string;
  success_kpi: string;
}

const SLIDE_BAR_PALETTE = [
  "#059669",
  "#18181B",
  "#52525B",
  "#047857",
  "#B45309",
  "#78716C",
];

const INTERNAL_SENSITIVE_PATTERN =
  /\b(margin|gross[\s_-]*margin|delivery[\s_-]*cost|cost[\s_-]*ratio|guardrail|ai[\s_-]*estimate|cogs|markup)\b/i;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function isSensitiveForClient(text: string | undefined | null): boolean {
  if (!text) return false;
  return INTERNAL_SENSITIVE_PATTERN.test(text);
}

function formatTooltipValue(val: unknown, unit?: string): string {
  const num =
    typeof val === "number"
      ? val
      : typeof val === "string"
        ? Number(val)
        : Array.isArray(val)
          ? Number(val[0])
          : NaN;
  if (!Number.isFinite(num)) return String(val ?? "");
  const formatted = num.toLocaleString("en-US", {
    maximumFractionDigits: Math.abs(num) >= 100 ? 0 : 2,
  });
  return unit ? `${formatted} ${unit}` : formatted;
}

function layoutLabel(layout: RfpSlide["layout"]): string {
  switch (layout) {
    case "cover":
      return "Cover";
    case "scope_summary":
      return "Scope";
    case "compliance_matrix":
      return "Compliance";
    case "architecture":
      return "Architecture";
    case "commercial_boq":
      return "Commercial";
    case "aanwijzing_risks":
      return "Risks";
    case "timeline":
      return "Roadmap";
    case "next_steps":
      return "Next steps";
    default:
      return "Slide";
  }
}

/* -------------------------------------------------------------------------- */
/* Miniature structural layout skeleton for thumbnail filmstrip               */
/* -------------------------------------------------------------------------- */
function ThumbnailSkeleton({ layout }: { layout: RfpSlide["layout"] }) {
  const isDark = layout === "cover" || layout === "next_steps";
  const ink = isDark ? "bg-stone-200/75" : "bg-zinc-900/70";
  const muted = isDark ? "bg-stone-400/35" : "bg-zinc-400/35";
  const tile = isDark ? "bg-white/10" : "bg-[#F2EFE9]";
  const accent = isDark ? "bg-[#34D399]" : "bg-[#059669]";

  return (
    <div
      className={`relative aspect-[16/9] w-full overflow-hidden rounded-[6px] p-1.5 flex flex-col justify-between ${
        isDark ? "bg-[#18181B]" : "bg-white"
      }`}
      aria-hidden="true"
    >
      {/* Mini header line */}
      <div className="flex items-start justify-between gap-1">
        <div className="space-y-[2.5px] flex-1 min-w-0">
          <div className={`h-[2px] w-4 rounded-full ${accent}`} />
          <div className={`h-[3px] w-3/4 rounded-full ${ink}`} />
        </div>
        {!isDark && <div className={`h-2.5 w-4 rounded-[2px] shrink-0 ${tile}`} />}
      </div>

      {/* Layout-specific structural silhouette */}
      {layout === "cover" && (
        <div className="grid grid-cols-3 gap-1 pt-1">
          <div className={`h-3.5 rounded-[2px] ${tile}`} />
          <div className={`h-3.5 rounded-[2px] ${tile}`} />
          <div className={`h-3.5 rounded-[2px] ${tile}`} />
        </div>
      )}

      {layout === "scope_summary" && (
        <div className="grid grid-cols-5 gap-1 items-center flex-1 py-0.5">
          <div className="col-span-3 space-y-[3px]">
            <div className={`h-[2px] w-full rounded-full ${muted}`} />
            <div className={`h-[2px] w-5/6 rounded-full ${muted}`} />
            <div className={`h-[2px] w-4/5 rounded-full ${muted}`} />
          </div>
          <div className="col-span-2 flex flex-col gap-1">
            <div className={`h-2.5 rounded-[2px] ${tile}`} />
            <div className={`h-2.5 rounded-[2px] ${tile}`} />
          </div>
        </div>
      )}

      {layout === "compliance_matrix" && (
        <div className="grid grid-cols-2 gap-[3px] flex-1 py-0.5">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={`rounded-[2px] px-1 flex items-center justify-between ${tile}`}>
              <div className={`h-[2px] w-4 rounded-full ${muted}`} />
              <div className={`h-[3px] w-[3px] rounded-full ${accent}`} />
            </div>
          ))}
        </div>
      )}

      {layout === "architecture" && (
        <div className="grid grid-cols-3 gap-1 flex-1 py-0.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className={`rounded-[2px] p-1 flex flex-col justify-between ${tile}`}>
              <div className={`h-[2px] w-3 rounded-full ${accent}`} />
              <div className="space-y-[2px]">
                <div className={`h-[2px] w-full rounded-full ${muted}`} />
                <div className={`h-[2px] w-2/3 rounded-full ${muted}`} />
              </div>
            </div>
          ))}
        </div>
      )}

      {layout === "commercial_boq" && (
        <div className="grid grid-cols-2 gap-1 items-end flex-1 py-0.5">
          <div className="space-y-[3px] self-center">
            <div className={`h-2.5 w-full rounded-[2px] ${tile}`} />
            <div className={`h-[2px] w-5/6 rounded-full ${muted}`} />
            <div className={`h-[2px] w-3/4 rounded-full ${muted}`} />
          </div>
          <div className="flex items-end justify-between gap-[2px] h-full px-0.5 pt-1">
            <div className={`w-full h-[38%] rounded-t-[1px] ${muted}`} />
            <div className={`w-full h-[65%] rounded-t-[1px] ${ink}`} />
            <div className={`w-full h-[92%] rounded-t-[1px] ${accent}`} />
            <div className={`w-full h-[54%] rounded-t-[1px] ${muted}`} />
          </div>
        </div>
      )}

      {layout === "aanwijzing_risks" && (
        <div className="space-y-[3px] flex-1 flex flex-col justify-center py-0.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className={`h-[6px] rounded-[2px] px-1 flex items-center gap-1 ${tile}`}>
              <div
                className={`h-[3px] w-[3px] rounded-full shrink-0 ${
                  i === 0 ? "bg-amber-600" : i === 1 ? "bg-rose-600" : accent
                }`}
              />
              <div className={`h-[2px] flex-1 rounded-full ${muted}`} />
            </div>
          ))}
        </div>
      )}

      {layout === "timeline" && (
        <div className="flex flex-col justify-center flex-1 py-0.5 gap-1">
          <div className="relative flex items-center justify-between px-1">
            <div className={`absolute inset-x-1 h-[1px] ${muted}`} />
            {[0, 1, 2].map((i) => (
              <div key={i} className={`relative z-10 h-1.5 w-1.5 rounded-full ${accent}`} />
            ))}
          </div>
          <div className="grid grid-cols-3 gap-1">
            {[0, 1, 2].map((i) => (
              <div key={i} className={`h-3 rounded-[2px] ${tile}`} />
            ))}
          </div>
        </div>
      )}

      {layout === "next_steps" && (
        <div className="space-y-[3px] flex-1 flex flex-col justify-end py-0.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-1">
              <div className={`h-[3px] w-[3px] rounded-full shrink-0 ${accent}`} />
              <div className={`h-[2px] flex-1 rounded-full ${muted}`} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Individual 16:9 Architectural Slide Stage                                  */
/* -------------------------------------------------------------------------- */
function SlideCanvas({
  projectTitle,
  slide,
  totalSlides,
  audienceMode,
  analysis,
  isTheater = false,
}: {
  projectTitle: string;
  slide: RfpSlide;
  totalSlides: number;
  audienceMode: AudienceMode;
  analysis?: RfpAnalysisResult | null;
  isTheater?: boolean;
}) {
  const isClient = audienceMode === "client";
  const vd = slide.visual_data || {};
  const isDarkSlide = slide.layout === "cover" || slide.layout === "next_steps";

  const rawChartBars = Array.isArray(vd.chart_bars)
    ? (vd.chart_bars as ChartBarDatum[])
    : [];
  const rawKpiStrip = Array.isArray(vd.kpi_strip)
    ? (vd.kpi_strip as KpiItem[])
    : [];
  const rawCoverKpis = Array.isArray(vd.cover_kpis)
    ? (vd.cover_kpis as KpiItem[])
    : [];
  const compRows = Array.isArray(vd.rows) ? (vd.rows as ComplianceRow[]) : [];
  const archCols = Array.isArray(vd.columns) ? (vd.columns as ArchColumn[]) : [];
  const milestones = Array.isArray(vd.milestones)
    ? (vd.milestones as MilestoneRow[])
    : [];

  // Audience Privacy Curtain filtering (never mutates underlying slide data)
  const visibleBullets = useMemo(
    () =>
      isClient
        ? (slide.bullets || []).filter((b) => !isSensitiveForClient(b))
        : slide.bullets || [],
    [isClient, slide.bullets]
  );

  const visibleKpiStrip = useMemo(
    () =>
      isClient
        ? rawKpiStrip.filter(
            (k) => !isSensitiveForClient(k.label) && !isSensitiveForClient(k.value)
          )
        : rawKpiStrip,
    [isClient, rawKpiStrip]
  );

  const visibleCoverKpis = useMemo(
    () =>
      isClient
        ? rawCoverKpis.filter(
            (k) => !isSensitiveForClient(k.label) && !isSensitiveForClient(k.value)
          )
        : rawCoverKpis,
    [isClient, rawCoverKpis]
  );

  const visibleChartBars = useMemo(
    () =>
      isClient
        ? rawChartBars.filter((bar) => !isSensitiveForClient(bar.label))
        : rawChartBars,
    [isClient, rawChartBars]
  );

  const showKeyMetric = Boolean(
    slide.key_metric_value &&
      !(isClient && isSensitiveForClient(slide.key_metric_label))
  );

  const aiEstimateCount = useMemo(
    () =>
      analysis?.boq_items?.filter((item) => item.pricing_source === "ai_estimate")
        .length ?? 0,
    [analysis]
  );

  const highRiskCount = useMemo(
    () =>
      analysis?.risk_register?.filter((r) => r.severity === "High").length ?? 0,
    [analysis]
  );

  // Palette fixed to warm paper (#FFFFFF) for content slides and deep warm charcoal (#18181B) for cover / next_steps
  const inkPrimary = isDarkSlide ? "#FAFAF9" : "#18181B";
  const inkSecondary = isDarkSlide ? "#D6D3D1" : "#52525B";
  const inkMuted = isDarkSlide ? "#A8A29E" : "#71717A";
  const hairline = isDarkSlide ? "rgba(250,250,249,0.12)" : "rgba(24,24,27,0.09)";
  const recessed = isDarkSlide ? "rgba(250,250,249,0.06)" : "#F5F3EE";
  const accent = isDarkSlide ? "#34D399" : "#059669";

  const padClass = isTheater
    ? "p-7 sm:p-10 lg:p-12"
    : "p-5 sm:p-7 lg:p-8";

  return (
    <div
      className={`relative aspect-[16/9] w-full overflow-hidden rounded-[16px] flex flex-col justify-between select-text ${padClass}`}
      style={{
        backgroundColor: isDarkSlide ? "#18181B" : "#FFFFFF",
        color: inkPrimary,
        border: isDarkSlide
          ? "1px solid rgba(250,250,249,0.10)"
          : "1px solid rgba(24,24,27,0.10)",
        boxShadow: isTheater
          ? "0 32px 96px -24px rgba(0,0,0,0.72)"
          : "0 1px 2px rgba(24,24,27,0.04), 0 18px 42px -22px rgba(24,24,27,0.18)",
      }}
    >
      {/* Slide Top Metadata Row */}
      <div className="flex items-start justify-between gap-4 sm:gap-6 shrink-0">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-[11px] sm:text-[11.5px]">
            <span
              className="h-1.5 w-1.5 rounded-full shrink-0"
              style={{ backgroundColor: accent }}
              aria-hidden="true"
            />
            <span className="truncate font-medium" style={{ color: inkMuted }}>
              {projectTitle}
            </span>
            <span style={{ color: inkMuted }} aria-hidden="true">
              /
            </span>
            <span className="font-medium" style={{ color: accent }}>
              {layoutLabel(slide.layout)}
            </span>
            {isClient && slide.layout === "commercial_boq" && (
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                style={{
                  backgroundColor: "rgba(5,150,105,0.09)",
                  color: "#047857",
                }}
              >
                <ShieldCheck className="h-2.5 w-2.5" />
                Client-safe
              </span>
            )}
          </div>

          <h3
            className={`mt-1.5 font-semibold tracking-[-0.025em] leading-[1.15] ${
              slide.layout === "cover"
                ? isTheater
                  ? "text-[24px] sm:text-[34px] lg:text-[42px]"
                  : "text-[20px] sm:text-[26px] lg:text-[30px]"
                : isTheater
                  ? "text-[20px] sm:text-[26px] lg:text-[30px]"
                  : "text-[16px] sm:text-[20px] lg:text-[23px]"
            } line-clamp-2`}
            style={{ color: inkPrimary }}
          >
            {slide.title}
          </h3>

          {slide.subtitle && (
            <p
              className={`mt-1 line-clamp-2 ${
                isTheater
                  ? "text-[12.5px] sm:text-[14.5px]"
                  : "text-[11.5px] sm:text-[13px]"
              }`}
              style={{ color: inkSecondary }}
            >
              {slide.subtitle}
            </p>
          )}
        </div>

        {/* Oversized architectural key metric */}
        {showKeyMetric && slide.layout !== "cover" && (
          <div className="shrink-0 text-right pl-4" style={{ borderLeft: `1px solid ${hairline}` }}>
            <div
              className="text-[10px] sm:text-[11px] font-medium leading-tight"
              style={{ color: inkMuted }}
            >
              {slide.key_metric_label}
            </div>
            <div
              className={`mt-0.5 tabular-nums font-semibold tracking-[-0.03em] leading-none ${
                isTheater
                  ? "text-[22px] sm:text-[30px] lg:text-[34px]"
                  : "text-[18px] sm:text-[24px] lg:text-[27px]"
              }`}
              style={{ color: accent }}
            >
              {slide.key_metric_value}
            </div>
          </div>
        )}
      </div>

      {/* Main Layout Body */}
      <div className="flex-1 min-h-0 flex flex-col justify-center py-3 sm:py-4 overflow-hidden">
        {/* 1. COVER */}
        {slide.layout === "cover" && (
          <div className="flex flex-col justify-between h-full pt-2 sm:pt-4">
            <div className="flex flex-wrap items-end justify-between gap-4 my-auto">
              <div className="max-w-[68%] space-y-2">
                {showKeyMetric && (
                  <div>
                    <div className="text-[11px] sm:text-[12px]" style={{ color: inkMuted }}>
                      {slide.key_metric_label}
                    </div>
                    <div
                      className={`tabular-nums font-semibold tracking-[-0.035em] leading-[1.02] mt-0.5 ${
                        isTheater
                          ? "text-[34px] sm:text-[48px] lg:text-[58px]"
                          : "text-[28px] sm:text-[38px] lg:text-[44px]"
                      }`}
                      style={{ color: accent }}
                    >
                      {slide.key_metric_value}
                    </div>
                  </div>
                )}
                {!showKeyMetric && visibleBullets.length > 0 && (
                  <p
                    className="text-[13px] sm:text-[15px] leading-relaxed line-clamp-3"
                    style={{ color: inkSecondary }}
                  >
                    {visibleBullets[0]}
                  </p>
                )}
              </div>

              {!isClient && analysis?.seller_company_name && (
                <div className="text-right">
                  <div className="text-[10.5px]" style={{ color: inkMuted }}>
                    Prepared by
                  </div>
                  <div className="text-[12.5px] sm:text-[13.5px] font-medium" style={{ color: inkPrimary }}>
                    {analysis.seller_company_name}
                  </div>
                </div>
              )}
            </div>

            {visibleCoverKpis.length > 0 ? (
              <div
                className="grid grid-cols-3 gap-4 sm:gap-6 pt-3 sm:pt-4"
                style={{ borderTop: `1px solid ${hairline}` }}
              >
                {visibleCoverKpis.slice(0, 3).map((k, i) => (
                  <div key={i} className="min-w-0">
                    <div className="text-[10.5px] sm:text-[11.5px] truncate" style={{ color: inkMuted }}>
                      {k.label}
                    </div>
                    <div
                      className={`mt-1 tabular-nums font-semibold tracking-[-0.02em] truncate ${
                        isTheater ? "text-[18px] sm:text-[22px]" : "text-[14px] sm:text-[18px]"
                      }`}
                      style={{ color: inkPrimary }}
                    >
                      {k.value}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              visibleBullets.length > 0 && (
                <div
                  className="grid grid-cols-3 gap-4 pt-3"
                  style={{ borderTop: `1px solid ${hairline}` }}
                >
                  {visibleBullets.slice(0, 3).map((b, i) => (
                    <p
                      key={i}
                      className="text-[11px] sm:text-[12px] line-clamp-2 leading-snug"
                      style={{ color: inkSecondary }}
                    >
                      {b}
                    </p>
                  ))}
                </div>
              )
            )}
          </div>
        )}

        {/* 2. SCOPE SUMMARY */}
        {slide.layout === "scope_summary" && (
          <div className="grid grid-cols-12 gap-4 sm:gap-6 h-full items-center">
            <div className={visibleKpiStrip.length > 0 ? "col-span-7 space-y-2" : "col-span-12 grid grid-cols-2 gap-x-6 gap-y-2.5"}>
              {visibleBullets.slice(0, 6).map((b, i) => (
                <div
                  key={i}
                  className="flex items-start gap-2.5 pb-2"
                  style={{ borderBottom: `1px solid ${hairline}` }}
                >
                  <span
                    className="font-mono text-[10.5px] tabular-nums pt-[2px] shrink-0"
                    style={{ color: accent }}
                  >
                    {pad2(i + 1)}
                  </span>
                  <p
                    className={`leading-snug line-clamp-2 ${
                      isTheater ? "text-[13px] sm:text-[14.5px]" : "text-[11.5px] sm:text-[12.5px]"
                    }`}
                    style={{ color: inkSecondary }}
                  >
                    {b}
                  </p>
                </div>
              ))}
            </div>

            {visibleKpiStrip.length > 0 && (
              <div className="col-span-5 flex flex-col gap-2 sm:gap-2.5">
                {visibleKpiStrip.slice(0, 4).map((k, i) => (
                  <div
                    key={i}
                    className="rounded-[10px] px-3.5 py-2.5 sm:py-3 flex items-baseline justify-between gap-2"
                    style={{ backgroundColor: recessed }}
                  >
                    <span className="text-[11px] sm:text-[12px] truncate" style={{ color: inkMuted }}>
                      {k.label}
                    </span>
                    <span
                      className="tabular-nums font-semibold text-[13.5px] sm:text-[16px] shrink-0"
                      style={{ color: inkPrimary }}
                    >
                      {k.value}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 3. COMPLIANCE MATRIX */}
        {slide.layout === "compliance_matrix" && (
          compRows.length > 0 ? (
            <div className="w-full h-full flex flex-col justify-center">
              <div
                className="grid grid-cols-12 gap-2 pb-1.5 text-[10.5px] font-medium"
                style={{ color: inkMuted, borderBottom: `1px solid ${hairline}` }}
              >
                <span className="col-span-2">Clause</span>
                <span className="col-span-2">Level</span>
                <span className="col-span-6">Requirement</span>
                <span className="col-span-2 text-right">Status</span>
              </div>
              <div>
                {compRows.slice(0, 5).map((row, i) => {
                  const statusTone =
                    row.status === "Comply"
                      ? { bg: "rgba(5,150,105,0.10)", fg: "#047857" }
                      : row.status === "Partial"
                        ? { bg: "rgba(217,119,6,0.12)", fg: "#B45309" }
                        : { bg: "rgba(190,18,60,0.10)", fg: "#BE123C" };

                  return (
                    <div
                      key={i}
                      className="grid grid-cols-12 gap-2 py-2 sm:py-2.5 items-center text-[11px] sm:text-[12px]"
                      style={{
                        borderTop: i > 0 ? `1px solid ${hairline}` : undefined,
                      }}
                    >
                      <span className="col-span-2 font-mono font-medium truncate" style={{ color: inkPrimary }}>
                        {row.clause_id}
                      </span>
                      <span className="col-span-2 truncate" style={{ color: inkMuted }}>
                        {row.mandatory_level}
                      </span>
                      <span className="col-span-6 line-clamp-1" style={{ color: inkSecondary }}>
                        {row.requirement}
                      </span>
                      <div className="col-span-2 flex justify-end">
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap"
                          style={{ backgroundColor: statusTone.bg, color: statusTone.fg }}
                        >
                          {row.status}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {visibleBullets.slice(0, 6).map((b, i) => (
                <div
                  key={i}
                  className="rounded-[10px] px-3.5 py-2.5 text-[11.5px] sm:text-[12.5px] line-clamp-2"
                  style={{ backgroundColor: recessed, color: inkSecondary }}
                >
                  {b}
                </div>
              ))}
            </div>
          )
        )}

        {/* 4. ARCHITECTURE */}
        {slide.layout === "architecture" && (
          archCols.length > 0 ? (
            <div className="grid grid-cols-3 gap-3 sm:gap-4 h-full items-stretch py-1">
              {archCols.slice(0, 3).map((col, i) => (
                <div
                  key={i}
                  className="rounded-[12px] p-3.5 sm:p-4 flex flex-col justify-between min-w-0"
                  style={{ backgroundColor: recessed }}
                >
                  <div className="min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10.5px] font-medium tabular-nums" style={{ color: accent }}>
                        {pad2(i + 1)} · {col.short_label}
                      </span>
                    </div>
                    <div
                      className={`mt-1.5 font-semibold leading-snug line-clamp-2 ${
                        isTheater ? "text-[14px] sm:text-[16px]" : "text-[12.5px] sm:text-[14px]"
                      }`}
                      style={{ color: inkPrimary }}
                    >
                      {col.solution}
                    </div>
                    <p
                      className="mt-1.5 text-[11px] sm:text-[12px] leading-snug line-clamp-3"
                      style={{ color: inkSecondary }}
                    >
                      {col.rationale}
                    </p>
                  </div>

                  <div
                    className="mt-3 pt-2 flex items-baseline justify-between gap-2"
                    style={{ borderTop: `1px solid ${hairline}` }}
                  >
                    <span
                      className="tabular-nums font-semibold text-[12px] sm:text-[13.5px] truncate"
                      style={{ color: inkPrimary }}
                    >
                      {col.value_str}
                    </span>
                    <span className="text-[10px] shrink-0" style={{ color: inkMuted }}>
                      {col.billing}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-3">
              {visibleBullets.slice(0, 3).map((b, i) => (
                <div
                  key={i}
                  className="rounded-[12px] p-4 flex flex-col gap-1.5"
                  style={{ backgroundColor: recessed }}
                >
                  <span className="font-mono text-[10.5px] tabular-nums" style={{ color: accent }}>
                    Layer {pad2(i + 1)}
                  </span>
                  <p className="text-[12px] leading-snug line-clamp-4" style={{ color: inkSecondary }}>
                    {b}
                  </p>
                </div>
              ))}
            </div>
          )
        )}

        {/* 5. COMMERCIAL BOQ */}
        {slide.layout === "commercial_boq" && (
          <div className="grid grid-cols-12 gap-4 sm:gap-6 h-full items-center">
            <div className={visibleChartBars.length > 0 ? "col-span-6 space-y-2.5 sm:space-y-3" : "col-span-12 space-y-3"}>
              {visibleKpiStrip.length > 0 && (
                <div
                  className={`grid gap-2 ${
                    visibleKpiStrip.length >= 3
                      ? "grid-cols-3"
                      : visibleKpiStrip.length === 2
                        ? "grid-cols-2"
                        : "grid-cols-1"
                  }`}
                >
                  {visibleKpiStrip.slice(0, 3).map((k, i) => (
                    <div
                      key={i}
                      className="rounded-[9px] px-2.5 py-2 min-w-0"
                      style={{ backgroundColor: recessed }}
                    >
                      <div className="text-[10px] truncate" style={{ color: inkMuted }}>
                        {k.label}
                      </div>
                      <div
                        className="mt-0.5 tabular-nums font-semibold text-[11.5px] sm:text-[13px] truncate"
                        style={{ color: inkPrimary }}
                      >
                        {k.value}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <ul className="space-y-1.5 sm:space-y-2">
                {visibleBullets.slice(0, 4).map((b, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-2 text-[11px] sm:text-[12px] leading-snug"
                    style={{ color: inkSecondary }}
                  >
                    <span
                      className="mt-[6px] h-1 w-1 rounded-full shrink-0"
                      style={{ backgroundColor: accent }}
                      aria-hidden="true"
                    />
                    <span className="line-clamp-2">{b}</span>
                  </li>
                ))}
              </ul>

              {/* Internal Deal Desk overlays (strictly hidden in Client Pitch mode) */}
              {!isClient && analysis && (
                <div
                  className="flex flex-wrap items-center gap-1.5 pt-2"
                  style={{ borderTop: `1px solid ${hairline}` }}
                >
                  <span
                    className="rounded-full px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums"
                    style={{ backgroundColor: "rgba(5,150,105,0.10)", color: "#047857" }}
                  >
                    Margin {analysis.blended_margin_pct.toFixed(1)}%
                  </span>
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor:
                        analysis.margin_guardrail_status === "Healthy"
                          ? "rgba(5,150,105,0.10)"
                          : analysis.margin_guardrail_status === "Tight"
                            ? "rgba(217,119,6,0.12)"
                            : "rgba(190,18,60,0.10)",
                      color:
                        analysis.margin_guardrail_status === "Healthy"
                          ? "#047857"
                          : analysis.margin_guardrail_status === "Tight"
                            ? "#B45309"
                            : "#BE123C",
                    }}
                  >
                    Guardrail: {analysis.margin_guardrail_status}
                  </span>
                  {aiEstimateCount > 0 && (
                    <span
                      className="rounded-full px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums"
                      style={{ backgroundColor: "rgba(217,119,6,0.12)", color: "#B45309" }}
                    >
                      {aiEstimateCount} AI-estimated SKU{aiEstimateCount > 1 ? "s" : ""}
                    </span>
                  )}
                </div>
              )}
            </div>

            {visibleChartBars.length > 0 && (
              <div className="col-span-6 h-full min-h-[135px] max-h-[260px] flex flex-col justify-center">
                <div className="w-full h-full min-h-[135px]">
                  <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                    <BarChart
                      data={visibleChartBars}
                      margin={{ top: 8, right: 6, left: -12, bottom: 2 }}
                    >
                      <XAxis
                        dataKey="label"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: "#71717A", fontSize: 10.5 }}
                        interval={0}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        width={42}
                        tick={{ fill: "#A1A1AA", fontSize: 9.5 }}
                        tickFormatter={(v: unknown) => {
                          const n = typeof v === "number" ? v : Number(v);
                          if (!Number.isFinite(n)) return "";
                          if (Math.abs(n) >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`;
                          if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(0)}M`;
                          if (Math.abs(n) >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
                          return String(n);
                        }}
                      />
                      <Tooltip
                        cursor={{ fill: "rgba(24,24,27,0.04)" }}
                        contentStyle={{
                          backgroundColor: "#FFFFFF",
                          border: "1px solid rgba(24,24,27,0.12)",
                          borderRadius: 10,
                          fontSize: 11.5,
                          color: "#18181B",
                          boxShadow: "0 8px 24px -12px rgba(24,24,27,0.22)",
                        }}
                        labelStyle={{ color: "#52525B", fontWeight: 500, marginBottom: 2 }}
                        formatter={(val: unknown, _name: unknown, item: unknown) => {
                          const payload = (item as { payload?: ChartBarDatum } | undefined)?.payload;
                          return [formatTooltipValue(val, payload?.unit), "Value"];
                        }}
                      />
                      <Bar dataKey="value" radius={[5, 5, 0, 0]} maxBarSize={38}>
                        {visibleChartBars.map((_, i) => (
                          <Cell
                            key={i}
                            fill={SLIDE_BAR_PALETTE[i % SLIDE_BAR_PALETTE.length]}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 6. AANWIJZING & RISKS */}
        {slide.layout === "aanwijzing_risks" && (
          <div className="h-full flex flex-col justify-center space-y-2">
            {visibleBullets.slice(0, 5).map((b, i) => {
              const dotColor =
                i === 0 ? "#BE123C" : i === 1 ? "#B45309" : accent;
              return (
                <div
                  key={i}
                  className="flex items-start gap-3 rounded-[10px] px-3.5 py-2.5"
                  style={{ backgroundColor: recessed }}
                >
                  <span
                    className="mt-1.5 h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: dotColor }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p
                      className={`leading-snug line-clamp-2 ${
                        isTheater ? "text-[13px] sm:text-[14px]" : "text-[11.5px] sm:text-[12.5px]"
                      }`}
                      style={{ color: inkSecondary }}
                    >
                      {b}
                    </p>
                  </div>
                  <span className="font-mono text-[10px] tabular-nums shrink-0 pt-0.5" style={{ color: inkMuted }}>
                    {pad2(i + 1)}
                  </span>
                </div>
              );
            })}
            {!isClient && analysis && (highRiskCount > 0 || analysis.aanwijzing_questions.length > 0) && (
              <div className="flex flex-wrap items-center gap-2 pt-1 text-[10.5px]" style={{ color: inkMuted }}>
                {highRiskCount > 0 && (
                  <span className="inline-flex items-center gap-1 font-medium" style={{ color: "#BE123C" }}>
                    <AlertTriangle className="h-3 w-3" />
                    <span className="tabular-nums">{highRiskCount}</span> high-severity risk{highRiskCount > 1 ? "s" : ""} tracked
                  </span>
                )}
                {analysis.aanwijzing_questions.length > 0 && (
                  <span className="tabular-nums">
                    {analysis.aanwijzing_questions.length} clarification items queued
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* 7. TIMELINE */}
        {slide.layout === "timeline" && (
          milestones.length > 0 ? (
            <div className="w-full h-full flex flex-col justify-center gap-3 sm:gap-4">
              {/* Hairline progress rail with phase dots */}
              <div className="relative px-2">
                <div
                  className="absolute left-4 right-4 top-1/2 -translate-y-1/2 h-[1.5px]"
                  style={{ backgroundColor: hairline }}
                  aria-hidden="true"
                />
                <div
                  className={`relative grid gap-3 sm:gap-4 ${
                    milestones.length >= 4 ? "grid-cols-4" : "grid-cols-3"
                  }`}
                >
                  {milestones.slice(0, 4).map((_, i) => (
                    <div key={i} className="flex items-center">
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{
                          backgroundColor: accent,
                          boxShadow: "0 0 0 4px #FFFFFF",
                        }}
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div
                className={`grid gap-3 sm:gap-4 ${
                  milestones.length >= 4 ? "grid-cols-4" : "grid-cols-3"
                }`}
              >
                {milestones.slice(0, 4).map((m, i) => (
                  <div
                    key={i}
                    className="rounded-[11px] p-3 sm:p-3.5 flex flex-col justify-between min-w-0"
                    style={{ backgroundColor: recessed }}
                  >
                    <div>
                      <span
                        className="font-mono text-[10px] font-semibold"
                        style={{ color: accent }}
                      >
                        {m.phase}
                      </span>
                      <div
                        className="mt-1 font-semibold text-[12px] sm:text-[13px] leading-snug line-clamp-2"
                        style={{ color: inkPrimary }}
                      >
                        {m.milestone}
                      </div>
                      <p
                        className="mt-1 text-[10.5px] sm:text-[11.5px] leading-snug line-clamp-2"
                        style={{ color: inkSecondary }}
                      >
                        {m.deliverable}
                      </p>
                    </div>
                    <div
                      className="mt-2.5 pt-2 flex flex-col gap-0.5 text-[10px]"
                      style={{ borderTop: `1px solid ${hairline}`, color: inkMuted }}
                    >
                      <span className="truncate font-medium" style={{ color: inkSecondary }}>
                        {m.owner}
                      </span>
                      {m.success_kpi && (
                        <span className="truncate tabular-nums">{m.success_kpi}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-3">
              {visibleBullets.slice(0, 3).map((b, i) => (
                <div
                  key={i}
                  className="rounded-[11px] p-3.5"
                  style={{ backgroundColor: recessed }}
                >
                  <span className="font-mono text-[10.5px] tabular-nums" style={{ color: accent }}>
                    Phase {pad2(i + 1)}
                  </span>
                  <p className="mt-1.5 text-[12px] leading-snug line-clamp-3" style={{ color: inkSecondary }}>
                    {b}
                  </p>
                </div>
              ))}
            </div>
          )
        )}

        {/* 8. NEXT STEPS */}
        {slide.layout === "next_steps" && (
          <div className="h-full flex flex-col justify-center">
            <div className="space-y-1">
              {visibleBullets.slice(0, 5).map((b, i) => (
                <div
                  key={i}
                  className="flex items-center gap-3.5 py-2.5 sm:py-3"
                  style={{
                    borderTop: i === 0 ? `1px solid ${hairline}` : undefined,
                    borderBottom: `1px solid ${hairline}`,
                  }}
                >
                  <span
                    className="font-mono text-[11px] font-medium tabular-nums shrink-0 w-6"
                    style={{ color: accent }}
                  >
                    {pad2(i + 1)}
                  </span>
                  <span
                    className={`flex-1 leading-snug line-clamp-2 ${
                      isTheater ? "text-[14px] sm:text-[15.5px]" : "text-[12px] sm:text-[13.5px]"
                    }`}
                    style={{ color: inkPrimary }}
                  >
                    {b}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-60" style={{ color: accent }} />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Footer Hairline */}
      <div
        className="flex items-center justify-between pt-2.5 text-[10px] sm:text-[10.5px] shrink-0"
        style={{ borderTop: `1px solid ${hairline}`, color: inkMuted }}
      >
        <div className="flex items-center gap-2 truncate">
          <span className="truncate">RFP Architect · Executive technical &amp; commercial proposal</span>
          {!isClient && analysis && (
            <span
              className="hidden sm:inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium"
              style={{
                backgroundColor: isDarkSlide ? "rgba(250,250,249,0.08)" : "rgba(24,24,27,0.06)",
                color: inkSecondary,
              }}
            >
              Internal deal desk
            </span>
          )}
        </div>
        <span className="font-mono tabular-nums shrink-0 pl-3">
          {pad2(slide.slide_number)} / {pad2(totalSlides)}
        </span>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Main Studio Component                                                      */
/* -------------------------------------------------------------------------- */
export default function LiveProposalDeckPreview({
  projectTitle,
  slides,
  onDownloadPptx,
  analysis = null,
}: LiveProposalDeckPreviewProps) {
  const [idx, setIdx] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [audienceMode, setAudienceMode] = useState<AudienceMode>("client");
  const [theaterOpen, setTheaterOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const total = slides?.length ?? 0;
  const safeIdx = total > 0 ? Math.min(idx, total - 1) : 0;

  const goTo = useCallback(
    (nextIndex: number) => {
      if (total === 0) return;
      const clamped = Math.max(0, Math.min(total - 1, nextIndex));
      if (clamped === safeIdx) return;
      setDirection(clamped > safeIdx ? 1 : -1);
      setIdx(clamped);
    },
    [safeIdx, total]
  );

  const goPrev = useCallback(() => goTo(safeIdx - 1), [goTo, safeIdx]);
  const goNext = useCallback(() => goTo(safeIdx + 1), [goTo, safeIdx]);

  // Keyboard navigation (← / → arrows, F for Theater Mode, Esc to close)
  useEffect(() => {
    if (total === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (e.key === "Escape" && theaterOpen) {
        e.preventDefault();
        setTheaterOpen(false);
        return;
      }

      if (isTyping || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "ArrowRight") {
        e.preventDefault();
        goNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        goPrev();
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        setTheaterOpen((v) => !v);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [total, theaterOpen, goNext, goPrev]);

  // Lock body scroll in Theater Mode
  useEffect(() => {
    if (!theaterOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [theaterOpen]);

  if (!slides || slides.length === 0) {
    return (
      <div className="surface-card p-10 text-center text-[13px] text-[var(--text-muted)]">
        Run analysis first to generate the 8-slide Executive Proposal Deck.
      </div>
    );
  }

  const slide = slides[safeIdx];
  const isClient = audienceMode === "client";
  const aiEstimateCount =
    analysis?.boq_items?.filter((item) => item.pricing_source === "ai_estimate")
      .length ?? 0;

  return (
    <div ref={containerRef} className="space-y-4">
      {/* Top Studio Toolbar */}
      <div className="surface-card px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        {/* Slide Navigation + Counter + Hint */}
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={goPrev}
              disabled={safeIdx === 0}
              aria-label="Previous slide"
              className="btn-secondary flex h-8 w-8 items-center justify-center rounded-lg cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[84px] text-center font-mono text-[12px] font-medium tabular-nums text-[var(--text-primary)]">
              Slide {pad2(safeIdx + 1)} / {pad2(total)}
            </span>
            <button
              type="button"
              onClick={goNext}
              disabled={safeIdx === total - 1}
              aria-label="Next slide"
              className="btn-secondary flex h-8 w-8 items-center justify-center rounded-lg cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <span className="hidden xl:inline-flex items-center gap-1 pl-2 text-[11px] text-[var(--text-muted)]">
            <kbd className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
              ←
            </kbd>
            <kbd className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
              →
            </kbd>
            <span className="ml-0.5">navigate</span>
          </span>
        </div>

        {/* Audience Privacy Curtain */}
        <div className="flex flex-wrap items-center gap-2.5">
          <SegmentedControl<AudienceMode>
            layoutGroup="deck-audience"
            size="sm"
            value={audienceMode}
            onChange={setAudienceMode}
            options={[
              {
                id: "client",
                label: "Client Pitch",
                icon: <ShieldCheck className="h-3.5 w-3.5" />,
              },
              {
                id: "internal",
                label: "Internal Deal Desk",
                icon: <Eye className="h-3.5 w-3.5" />,
              },
            ]}
          />

          <AnimatePresence initial={false} mode="wait">
            {isClient ? (
              <motion.span
                key="client-safe-pill"
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.16, ease: FOCUS_EASE }}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium whitespace-nowrap"
                style={{
                  backgroundColor: "var(--accent-soft)",
                  color: "var(--accent-strong)",
                }}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Client-safe view
              </motion.span>
            ) : (
              <motion.span
                key="internal-pill"
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.16, ease: FOCUS_EASE }}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium whitespace-nowrap"
                style={{
                  backgroundColor: "var(--status-warn-bg)",
                  color: "var(--status-warn)",
                }}
              >
                <StickyNote className="h-3.5 w-3.5" />
                Internal notes on
              </motion.span>
            )}
          </AnimatePresence>
        </div>

        {/* Right Actions: Theater Mode + Export */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTheaterOpen(true)}
            className="btn-secondary inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium cursor-pointer"
            title="Enter Theater Mode (F)"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>Theater Mode</span>
            <kbd className="hidden sm:inline-block ml-0.5 rounded bg-[var(--bg-subtle)] px-1 py-0.25 font-mono text-[10px] text-[var(--text-muted)]">
              F
            </kbd>
          </button>

          <button
            type="button"
            onClick={onDownloadPptx}
            className="btn-primary inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-[12px] font-medium cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export .pptx</span>
          </button>
        </div>
      </div>

      {/* Main Studio Workspace: Left Miniature Filmstrip + Center Locked 16:9 Stage */}
      <div className="grid grid-cols-1 lg:grid-cols-[164px_minmax(0,1fr)] gap-4 items-start">
        {/* Miniature Visual Thumbnail Filmstrip */}
        <div className="flex lg:flex-col gap-2 overflow-x-auto lg:overflow-y-auto lg:max-h-[560px] pb-1 lg:pb-0 lg:pr-1 order-2 lg:order-1">
          {slides.map((s, i) => {
            const active = i === safeIdx;
            return (
              <button
                key={s.slide_number}
                type="button"
                onClick={() => goTo(i)}
                className={`relative group shrink-0 w-[138px] lg:w-full rounded-[10px] p-1.5 text-left cursor-pointer transition-colors ${
                  active
                    ? "bg-[var(--bg-surface)]"
                    : "bg-[var(--bg-subtle)]/70 hover:bg-[var(--bg-surface)]"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="deck-thumb-active"
                    transition={EXECUTIVE_SPRING}
                    className="pointer-events-none absolute inset-0 rounded-[10px]"
                    style={{
                      boxShadow: "0 0 0 1.5px var(--accent), 0 6px 18px -10px rgba(5,150,105,0.45)",
                    }}
                  />
                )}
                <div className="relative z-10">
                  <div className="rounded-[6px] overflow-hidden shadow-xs">
                    <ThumbnailSkeleton layout={s.layout} />
                  </div>
                  <div className="mt-1.5 flex items-center gap-1.5 px-0.5">
                    <span
                      className="font-mono text-[10px] font-semibold tabular-nums shrink-0"
                      style={{ color: active ? "var(--accent-strong)" : "var(--text-muted)" }}
                    >
                      {pad2(s.slide_number)}
                    </span>
                    <span
                      className={`truncate text-[10.5px] ${
                        active
                          ? "font-medium text-[var(--text-primary)]"
                          : "text-[var(--text-secondary)]"
                      }`}
                    >
                      {layoutLabel(s.layout)}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Center Boardroom Stage + Internal Deal Desk Panel */}
        <div className="space-y-3 order-1 lg:order-2 min-w-0">
          <div className="relative">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`slide-${slide.slide_number}-${audienceMode}`}
                initial={{ opacity: 0, x: direction * 18, filter: "blur(3px)" }}
                animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, x: direction * -14, filter: "blur(2px)" }}
                transition={{ duration: 0.24, ease: FOCUS_EASE }}
              >
                <SlideCanvas
                  projectTitle={projectTitle}
                  slide={slide}
                  totalSlides={total}
                  audienceMode={audienceMode}
                  analysis={analysis}
                />
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Internal Deal Desk Drawer / Speaker Notes (ONLY visible in Internal mode) */}
          <AnimatePresence initial={false}>
            {!isClient && (
              <motion.div
                key="deal-desk-panel"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2, ease: FOCUS_EASE }}
                className="surface-card overflow-hidden"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[var(--border-hairline)]">
                  <div className="flex items-center gap-2 text-[12.5px] font-medium text-[var(--text-primary)]">
                    <StickyNote className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                    <span>Speaker notes &amp; deal desk context</span>
                    <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      Slide {pad2(slide.slide_number)}
                    </span>
                  </div>

                  {analysis && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="rounded-full px-2 py-0.5 font-mono text-[10.5px] font-medium tabular-nums"
                        style={{
                          backgroundColor: "var(--bg-subtle)",
                          color: "var(--text-primary)",
                        }}
                      >
                        Readiness {analysis.bid_readiness_score}
                      </span>
                      <span
                        className="rounded-full px-2 py-0.5 font-mono text-[10.5px] font-medium tabular-nums"
                        style={{
                          backgroundColor: "var(--accent-soft)",
                          color: "var(--accent-strong)",
                        }}
                      >
                        Margin {analysis.blended_margin_pct.toFixed(1)}%
                      </span>
                      <span
                        className="rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                        style={{
                          backgroundColor:
                            analysis.margin_guardrail_status === "Healthy"
                              ? "var(--status-ok-bg)"
                              : analysis.margin_guardrail_status === "Tight"
                                ? "var(--status-warn-bg)"
                                : "var(--status-danger-bg)",
                          color:
                            analysis.margin_guardrail_status === "Healthy"
                              ? "var(--status-ok)"
                              : analysis.margin_guardrail_status === "Tight"
                                ? "var(--status-warn)"
                                : "var(--status-danger)",
                        }}
                      >
                        {analysis.margin_guardrail_status}
                      </span>
                      {aiEstimateCount > 0 && (
                        <span
                          className="rounded-full px-2 py-0.5 font-mono text-[10.5px] font-medium tabular-nums"
                          style={{
                            backgroundColor: "var(--status-warn-bg)",
                            color: "var(--status-warn)",
                          }}
                        >
                          {aiEstimateCount} ai_estimate
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="px-4 py-3.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                  {slide.speaker_notes ? (
                    <p>{slide.speaker_notes}</p>
                  ) : (
                    <p className="text-[var(--text-muted)]">
                      No speaker notes recorded for this slide.
                    </p>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Fullscreen Theater Mode Overlay */}
      <AnimatePresence>
        {theaterOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 flex flex-col justify-between bg-[#0C0C0B] text-[#FAFAF9]"
            role="dialog"
            aria-modal="true"
            aria-label="Boardroom presentation theater mode"
          >
            {/* Top floating minimal bar */}
            <div className="flex items-center justify-between gap-4 px-5 sm:px-8 py-4 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <span className="h-2 w-2 rounded-full bg-[#34D399] shrink-0" aria-hidden="true" />
                <span className="text-[13px] font-medium truncate text-[#FAFAF9]">
                  {projectTitle}
                </span>
                <span className="font-mono text-[12px] tabular-nums text-[#A8A29E] shrink-0">
                  {pad2(safeIdx + 1)} / {pad2(total)}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setAudienceMode((m) => (m === "client" ? "internal" : "client"))
                  }
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/15 px-3 text-[12px] font-medium text-[#FAFAF9] cursor-pointer transition-colors"
                >
                  {isClient ? (
                    <>
                      <ShieldCheck className="h-3.5 w-3.5 text-[#34D399]" />
                      <span>Client Pitch</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5 text-[#FBBF24]" />
                      <span>Internal Desk</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={onDownloadPptx}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#FAFAF9] hover:bg-[#E7E5E4] px-3 text-[12px] font-medium text-[#18181B] cursor-pointer transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Export .pptx</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTheaterOpen(false)}
                  aria-label="Exit Theater Mode"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/15 px-2.5 text-[12px] font-medium text-[#FAFAF9] cursor-pointer transition-colors"
                >
                  <Minimize2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Exit</span>
                  <X className="h-3.5 w-3.5 sm:hidden" />
                </button>
              </div>
            </div>

            {/* Center 16:9 Stage with side arrows */}
            <div className="relative flex-1 min-h-0 flex items-center justify-center px-4 sm:px-14 lg:px-20 py-2">
              <button
                type="button"
                onClick={goPrev}
                disabled={safeIdx === 0}
                aria-label="Previous slide"
                className="absolute left-3 sm:left-5 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-[#FAFAF9] hover:bg-white/20 disabled:opacity-20 disabled:cursor-not-allowed cursor-pointer transition-colors"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>

              <div
                className="w-full"
                style={{
                  maxWidth: "min(92vw, calc((100vh - 150px) * 16 / 9))",
                }}
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={`theater-slide-${slide.slide_number}-${audienceMode}`}
                    initial={{ opacity: 0, x: direction * 26, filter: "blur(4px)" }}
                    animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
                    exit={{ opacity: 0, x: direction * -22, filter: "blur(3px)" }}
                    transition={{ duration: 0.26, ease: FOCUS_EASE }}
                  >
                    <SlideCanvas
                      projectTitle={projectTitle}
                      slide={slide}
                      totalSlides={total}
                      audienceMode={audienceMode}
                      analysis={analysis}
                      isTheater
                    />
                  </motion.div>
                </AnimatePresence>
              </div>

              <button
                type="button"
                onClick={goNext}
                disabled={safeIdx === total - 1}
                aria-label="Next slide"
                className="absolute right-3 sm:right-5 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-[#FAFAF9] hover:bg-white/20 disabled:opacity-20 disabled:cursor-not-allowed cursor-pointer transition-colors"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>

            {/* Bottom Hairline Scrub Bar */}
            <div className="px-5 sm:px-8 pb-5 pt-3 shrink-0 space-y-2.5">
              <div className="mx-auto max-w-4xl">
                <div className="flex items-center gap-1.5">
                  {slides.map((s, i) => {
                    const active = i === safeIdx;
                    const passed = i < safeIdx;
                    return (
                      <button
                        key={s.slide_number}
                        type="button"
                        onClick={() => goTo(i)}
                        title={`Slide ${pad2(s.slide_number)}: ${s.title}`}
                        aria-label={`Go to slide ${s.slide_number}`}
                        className="group relative flex-1 py-2 cursor-pointer"
                      >
                        <div className="h-[2.5px] w-full rounded-full overflow-hidden bg-white/15">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: active || passed ? "100%" : "0%",
                              backgroundColor: active
                                ? "#34D399"
                                : passed
                                  ? "rgba(250,250,249,0.55)"
                                  : "transparent",
                            }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between text-[11px] text-[#A8A29E]">
                  <span className="truncate pr-4">
                    <span className="font-mono tabular-nums text-[#FAFAF9] mr-2">
                      {pad2(slide.slide_number)}
                    </span>
                    {slide.title}
                  </span>
                  <div className="hidden sm:flex items-center gap-2 shrink-0">
                    <span>
                      <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-[#FAFAF9]">
                        ← / →
                      </kbd>{" "}
                      navigate
                    </span>
                    <span>
                      <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-[#FAFAF9]">
                        Esc
                      </kbd>{" "}
                      exit
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
