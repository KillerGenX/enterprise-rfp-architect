"use client";

import React, { useMemo, useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
  LabelList,
  ReferenceLine,
} from "recharts";
import {
  Plus,
  Trash2,
  RotateCcw,
  Check,
  Loader2,
  Search,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Database,
  AlertCircle,
  Pencil,
} from "lucide-react";
import type {
  CurrencyCode,
  ProjectRecord,
  RfpAnalysisResult,
  SuiteSyncData,
} from "@/lib/types";
import {
  AnimatedNumber,
  EXECUTIVE_SPRING,
  SlideOverDrawer,
} from "@/components/ui/MotionPrimitives";

export interface BoqBuilderRow {
  uid: string;
  treatment: string;
  solution_name: string;
  matched_sku: string;
  pricing_source: "catalog" | "ai_estimate";
  billing_model: string;
  currency?: CurrencyCode;
  unit_count: number;
  unit_label: string;
  otcM: number;
  mrcM: number;
  unitCogsM?: number;
  marginPct: number;
  sizing_assumption: string;
  rationale: string;
}

export const TREATMENT_OPTIONS = [
  "Connectivity",
  "Cloud & DC",
  "ICT Service",
  "License Software",
  "Hardware / CPE",
];

export const BILLING_OPTIONS = [
  "OTC+MRC",
  "MRC (OpEx)",
  "ARC",
  "One-Time",
  "Man-Day",
];

const DURATION_PRESETS = [
  { label: "1 Yr", months: 12 },
  { label: "2 Yr", months: 24 },
  { label: "3 Yr", months: 36 },
  { label: "4 Yr", months: 48 },
  { label: "5 Yr", months: 60 },
];

interface DealDeskSimulatorProps {
  project: ProjectRecord;
  analysis: RfpAnalysisResult;
  catalogSkus: SuiteSyncData["rate_card"];
  currency: CurrencyCode;
  contractMonths: number;
  discountPct: number;
  onContractMonthsChange: (months: number) => void;
  onDiscountPctChange: (pct: number) => void;
  rows: BoqBuilderRow[];
  onRowsChange: React.Dispatch<React.SetStateAction<BoqBuilderRow[]>>;
  saving: boolean;
  dirty: boolean;
  onSave: () => Promise<void>;
  onReset: () => void;
  ppnPct?: number;
  usdFxRate?: number;
  onPpnPctChange?: (v: number) => void;
  onUsdFxRateChange?: (v: number) => void;
}

interface WaterfallDatum {
  name: string;
  base: number;
  delta: number;
  displayValue: number;
  color: string;
  isNegative?: boolean;
  rawIdr: number;
}

interface ComputedBoqRow extends BoqBuilderRow {
  units: number;
  isOneTime: boolean;
  effOtcIdr: number;
  effMrcIdr: number;
  lineIdr: number;
  lineCostIdr: number;
  clampedMargin: number;
  costRatio: number;
  hasManualCogs: boolean;
}

function formatDisplayMoney(
  idr: number,
  currency: CurrencyCode,
  fxRate: number
): string {
  const safe = Number.isFinite(idr) ? idr : 0;
  if (safe === 0) return currency === "USD" ? "USD 0" : "Rp 0";
  const sign = safe < 0 ? "−" : "";
  const abs = Math.abs(safe);
  if (currency === "USD") {
    const usd = abs / Math.max(1000, fxRate);
    if (usd >= 1_000_000) return `${sign}USD ${(usd / 1_000_000).toFixed(2)}M`;
    if (usd >= 1_000) return `${sign}USD ${(usd / 1_000).toFixed(1)}K`;
    return `${sign}USD ${Math.round(usd).toLocaleString("en-US")}`;
  }
  if (abs >= 1_000_000_000) return `${sign}Rp ${(abs / 1_000_000_000).toFixed(2)} M`;
  if (abs >= 1_000_000) return `${sign}Rp ${(abs / 1_000_000).toFixed(1).replace(/\.0$/, "")} Jt`;
  return `${sign}Rp ${Math.round(abs).toLocaleString("id-ID")}`;
}

function formatExactMoney(
  idr: number,
  currency: CurrencyCode,
  fxRate: number
): string {
  const safe = Number.isFinite(idr) ? idr : 0;
  const sign = safe < 0 ? "−" : "";
  const abs = Math.abs(safe);
  if (currency === "USD") {
    const usd = Math.round(abs / Math.max(1000, fxRate));
    return `${sign}USD ${usd.toLocaleString("en-US")}`;
  }
  return `${sign}Rp ${Math.round(abs).toLocaleString("id-ID")}`;
}

function compactAmount(
  idr: number,
  currency: CurrencyCode,
  fxRate: number
): string {
  const abs = Math.abs(idr);
  if (currency === "USD") {
    const usd = abs / Math.max(1000, fxRate);
    if (usd >= 1_000_000) return `$${(usd / 1_000_000).toFixed(2)}M`;
    if (usd >= 1_000) return `$${Math.round(usd / 1_000)}K`;
    return `$${Math.round(usd)}`;
  }
  if (abs >= 1_000_000_000) return `${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${Math.round(abs / 1_000_000)}M`;
  return `${Math.round(abs / 1_000)}K`;
}

function marginSemantic(pct: number): {
  label: string;
  fg: string;
  bg: string;
  bar: string;
} {
  if (pct >= 30) {
    return {
      label: "Healthy",
      fg: "var(--status-ok)",
      bg: "var(--status-ok-bg)",
      bar: "var(--status-ok)",
    };
  }
  if (pct >= 18) {
    return {
      label: "Tight",
      fg: "var(--status-warn)",
      bg: "var(--status-warn-bg)",
      bar: "var(--status-warn)",
    };
  }
  return {
    label: "Approval needed",
    fg: "var(--status-danger)",
    bg: "var(--status-danger-bg)",
    bar: "var(--status-danger)",
  };
}

function bidTone(rec?: string): { fg: string; bg: string; label: string } {
  if (rec === "Strong Bid") {
    return { fg: "var(--status-ok)", bg: "var(--status-ok-bg)", label: "Strong Bid" };
  }
  if (rec === "Conditional Bid") {
    return { fg: "var(--status-warn)", bg: "var(--status-warn-bg)", label: "Conditional Bid" };
  }
  if (rec === "Clarify First") {
    return { fg: "var(--status-danger)", bg: "var(--status-danger-bg)", label: "Clarify First" };
  }
  return { fg: "var(--text-muted)", bg: "var(--bg-subtle)", label: "Draft" };
}

function CustomSelect({
  label,
  value,
  options,
  onChange,
  ariaLabel,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (next: string) => void;
  ariaLabel?: string;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-[12px] font-medium text-[var(--text-muted)]">
        {label}
      </span>
      <div className="relative">
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={ariaLabel || label}
          className="input-field h-9 w-full appearance-none pl-3 pr-8 text-[13px] font-medium text-[var(--text-primary)] cursor-pointer"
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--text-muted)]"
          strokeWidth={2}
        />
      </div>
    </label>
  );
}

export default function DealDeskSimulator({
  project,
  analysis,
  catalogSkus,
  currency,
  contractMonths,
  discountPct,
  onContractMonthsChange,
  onDiscountPctChange,
  rows,
  onRowsChange,
  saving,
  dirty,
  onSave,
  onReset,
  ppnPct,
  usdFxRate,
  onPpnPctChange,
  onUsdFxRateChange,
}: DealDeskSimulatorProps) {
  const [localPpnPct, setLocalPpnPct] = useState<number>(
    ppnPct ?? analysis.ppn_pct ?? project.ppn_pct ?? 11
  );
  const [localFxRate, setLocalFxRate] = useState<number>(
    usdFxRate ?? analysis.usd_fx_rate ?? project.usd_fx_rate ?? 16_000
  );
  const [showBrief, setShowBrief] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [skuSearch, setSkuSearch] = useState("");
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  const effPpnPct = Math.max(
    0,
    Math.min(25, Number(ppnPct !== undefined ? ppnPct : localPpnPct) || 0)
  );
  const effFxRate = Math.max(
    1000,
    Number(usdFxRate !== undefined ? usdFxRate : localFxRate) || 16_000
  );
  const ppnEnabled = effPpnPct > 0;

  const setPpnPct = (next: number) => {
    const clamped = Math.max(0, Math.min(25, next));
    if (onPpnPctChange) {
      onPpnPctChange(clamped);
    } else {
      setLocalPpnPct(clamped);
    }
  };

  const setFxRate = (next: number) => {
    const clamped = Math.max(1000, Math.min(100_000, Math.round(next || 16_000)));
    if (onUsdFxRateChange) {
      onUsdFxRateChange(clamped);
    } else {
      setLocalFxRate(clamped);
    }
  };

  useEffect(() => {
    if (!pickerOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    };
    window.addEventListener("mousedown", onOutside);
    return () => window.removeEventListener("mousedown", onOutside);
  }, [pickerOpen]);

  // Exact Rupiah derived commercial model (no rounding to -5 distortion)
  const sim = useMemo(() => {
    const effMonths = Math.max(1, Math.min(120, Math.round(contractMonths || 36)));
    const effDisc = Math.max(0, Math.min(45, Number(discountPct) || 0));

    let totalOtc = 0;
    let totalMrc = 0;
    let grossTco = 0;
    let totalCost = 0;
    let catalogValueIdr = 0;
    let estimateValueIdr = 0;
    let catalogCount = 0;
    let estimateCount = 0;

    const computedRows: ComputedBoqRow[] = rows.map((row) => {
      const units = Math.max(0.5, Number(row.unit_count) || 1);
      const isOneTime =
        row.billing_model.toLowerCase().includes("one-time") ||
        row.billing_model.toLowerCase().includes("man-day");
      const effOtcIdr = Math.max(0, Math.round((Number(row.otcM) || 0) * 1_000_000));
      const effMrcIdr = isOneTime
        ? 0
        : Math.max(0, Math.round((Number(row.mrcM) || 0) * 1_000_000));
      const lineOtcIdr = Math.round(effOtcIdr * units);
      const lineMrcTermIdr = Math.round(effMrcIdr * effMonths * units);
      const lineIdr = lineOtcIdr + lineMrcTermIdr;

      const hasManualCogs =
        row.unitCogsM !== undefined &&
        row.unitCogsM !== null &&
        Number.isFinite(row.unitCogsM) &&
        row.unitCogsM >= 0;

      let lineCostIdr: number;
      let clampedMargin: number;
      let costRatio: number;

      if (hasManualCogs) {
        lineCostIdr = Math.round((Number(row.unitCogsM) || 0) * 1_000_000 * units);
        const derivedMargin =
          lineIdr > 0 ? ((lineIdr - lineCostIdr) / lineIdr) * 100 : 0;
        clampedMargin = Math.round(derivedMargin * 10) / 10;
        costRatio = lineIdr > 0 ? lineCostIdr / lineIdr : 0;
      } else {
        clampedMargin = Math.max(5, Math.min(90, Number(row.marginPct) || 38));
        costRatio = Math.max(0.05, Math.min(0.95, 1 - clampedMargin / 100));
        lineCostIdr = Math.round(lineIdr * costRatio);
      }

      totalOtc += lineOtcIdr;
      totalMrc += Math.round(effMrcIdr * units);
      grossTco += lineIdr;
      totalCost += lineCostIdr;

      if (row.pricing_source === "catalog") {
        catalogValueIdr += lineIdr;
        catalogCount += 1;
      } else {
        estimateValueIdr += lineIdr;
        estimateCount += 1;
      }

      return {
        ...row,
        units,
        isOneTime,
        effOtcIdr,
        effMrcIdr,
        lineIdr,
        lineCostIdr,
        clampedMargin,
        costRatio,
        hasManualCogs,
      };
    });

    const totalMrcTerm = Math.max(0, grossTco - totalOtc);
    const discountIdr = Math.round(grossTco * (effDisc / 100));
    const netTcoIdr = Math.max(0, grossTco - discountIdr);
    const ppnIdr = Math.round(netTcoIdr * (effPpnPct / 100));
    const grandTotalIdr = netTcoIdr + ppnIdr;
    const blendedMarginPct =
      netTcoIdr > 0
        ? Math.round(((netTcoIdr - totalCost) / netTcoIdr) * 1000) / 10
        : 0;
    const catalogSharePct =
      grossTco > 0 ? Math.round((catalogValueIdr / grossTco) * 100) : 0;
    const durationLabel =
      effMonths % 12 === 0 ? `${effMonths / 12}-year` : `${effMonths}-month`;
    const durationShort =
      effMonths % 12 === 0 ? `${effMonths / 12} yr` : `${effMonths} mo`;

    const divisor = currency === "IDR" ? 1_000_000_000 : effFxRate * 1_000;
    const scale = (idr: number) => Number((idr / divisor).toFixed(3));

    const waterfall: WaterfallDatum[] = [
      {
        name: "OTC build",
        base: 0,
        delta: scale(totalOtc),
        displayValue: totalOtc,
        color: "var(--chart-1)",
        rawIdr: totalOtc,
      },
      {
        name: `MRC ×${effMonths}m`,
        base: scale(totalOtc),
        delta: scale(totalMrcTerm),
        displayValue: totalMrcTerm,
        color: "var(--chart-2)",
        rawIdr: totalMrcTerm,
      },
      {
        name: "Gross",
        base: 0,
        delta: scale(grossTco),
        displayValue: grossTco,
        color: "var(--chart-5)",
        rawIdr: grossTco,
      },
      {
        name: "−Disc",
        base: scale(netTcoIdr),
        delta: scale(discountIdr),
        displayValue: discountIdr,
        color: "var(--chart-6)",
        isNegative: true,
        rawIdr: discountIdr,
      },
      {
        name: "Net TCO",
        base: 0,
        delta: scale(netTcoIdr),
        displayValue: netTcoIdr,
        color: "var(--accent)",
        rawIdr: netTcoIdr,
      },
    ];

    return {
      rows: computedRows,
      effMonths,
      effDisc,
      totalOtc,
      totalMrc,
      totalMrcTerm,
      grossTco,
      discountIdr,
      netTcoIdr,
      ppnIdr,
      grandTotalIdr,
      totalCost,
      blendedMarginPct,
      guardrail: marginSemantic(blendedMarginPct),
      catalogValueIdr,
      estimateValueIdr,
      catalogSharePct,
      catalogCount,
      estimateCount,
      durationLabel,
      durationShort,
      waterfall,
    };
  }, [rows, contractMonths, discountPct, currency, effPpnPct, effFxRate]);

  const filteredSkus = useMemo(() => {
    const q = skuSearch.trim().toLowerCase();
    if (!q) return catalogSkus;
    return catalogSkus.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.service_id.toLowerCase().includes(q) ||
        s.treatment.toLowerCase().includes(q)
    );
  }, [catalogSkus, skuSearch]);

  const updateRow = (uid: string, patch: Partial<BoqBuilderRow>) => {
    onRowsChange((prev) =>
      prev.map((r) => (r.uid === uid ? { ...r, ...patch } : r))
    );
  };

  const removeRow = (uid: string) => {
    if (rows.length <= 1) return;
    onRowsChange((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.uid !== uid)));
    if (editingUid === uid) setEditingUid(null);
  };

  const addCatalogSku = (sku: SuiteSyncData["rate_card"][number]) => {
    onRowsChange((prev) => [
      ...prev,
      {
        uid: `cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        treatment: TREATMENT_OPTIONS.includes(sku.treatment)
          ? sku.treatment
          : "ICT Service",
        solution_name: sku.name,
        matched_sku: sku.service_id,
        pricing_source: "catalog",
        billing_model: BILLING_OPTIONS.includes(sku.billing_model)
          ? sku.billing_model
          : "OTC+MRC",
        currency: sku.currency || "IDR",
        unit_count: 1,
        unit_label: sku.uom || "Unit",
        otcM: Math.round(((sku.otc_idr || 0) / 1_000_000) * 100) / 100,
        mrcM: Math.round(((sku.mrc_idr || 0) / 1_000_000) * 100) / 100,
        marginPct: sku.margin_pct || 38,
        sizing_assumption: `From catalog (${sku.service_id}) · ${sku.uom || "Unit"}`,
        rationale: sku.notes || "Added from company rate card catalog.",
      },
    ]);
    setPickerOpen(false);
    setSkuSearch("");
  };

  const addCustomRow = () => {
    const n = rows.length + 1;
    const uid = `custom-${Date.now()}-${n}`;
    onRowsChange((prev) => [
      ...prev,
      {
        uid,
        treatment: "ICT Service",
        solution_name: `Custom line item #${n}`,
        matched_sku: `CUSTOM-0${n}`,
        pricing_source: "ai_estimate",
        billing_model: "OTC+MRC",
        currency: "IDR",
        unit_count: 1,
        unit_label: "Lot",
        otcM: 50,
        mrcM: 15,
        marginPct: 38,
        sizing_assumption: "Custom item added by Solution Architect",
        rationale: "Addresses specific RFP / KAK requirement.",
      },
    ]);
    setEditingUid(uid);
  };

  const editingRow = useMemo(
    () => sim.rows.find((r) => r.uid === editingUid) || null,
    [sim.rows, editingUid]
  );

  const needlePct = Math.max(0, Math.min(100, (sim.blendedMarginPct / 60) * 100));
  const bp = bidTone(analysis.bid_recommendation);
  const score = analysis.bid_readiness_score ?? 0;

  return (
    <div className="space-y-5">
      {/* 2-Column Spacious Financial Instrument Header */}
      <div className="surface-card overflow-hidden">
        <div className="grid grid-cols-1 divide-y divide-[var(--border-hairline)] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          {/* Left Column: Hero Net Contract Value + Waterfall Chart */}
          <div className="flex flex-col justify-between gap-5 px-6 py-5 lg:col-span-7">
            <div>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-[12.5px] font-medium text-[var(--text-muted)]">
                    <span>Net {sim.durationLabel} contract value (DPP)</span>
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums"
                      style={{ backgroundColor: bp.bg, color: bp.fg }}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: bp.fg }}
                      />
                      {bp.label} · {Math.round(score)}
                    </span>
                  </div>
                  <AnimatedNumber
                    value={sim.netTcoIdr}
                    format={(v) => formatDisplayMoney(v, currency, effFxRate)}
                    className="mt-1.5 block text-[34px] font-semibold leading-none tracking-[-0.03em] text-[var(--text-primary)]"
                  />
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-[var(--text-muted)] tabular-nums">
                    <span>
                      PPN {effPpnPct}%:{" "}
                      <span className="font-mono text-[var(--text-secondary)]">
                        {formatDisplayMoney(sim.ppnIdr, currency, effFxRate)}
                      </span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Grand Total Incl. PPN:{" "}
                      <span className="font-mono font-medium text-[var(--text-primary)]">
                        {formatDisplayMoney(sim.grandTotalIdr, currency, effFxRate)}
                      </span>
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowBrief((v) => !v)}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                >
                  {showBrief ? "Hide brief" : "Executive brief"}
                  {showBrief ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            {/* Clean Contract Value Waterfall Chart */}
            <div className="border-t border-[var(--border-hairline)] pt-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
                  Contract value waterfall
                </span>
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  {currency === "IDR" ? "IDR billions" : `USD thousands @ ${effFxRate.toLocaleString("id-ID")}`}
                </span>
              </div>

              <div className="mt-2.5 h-[182px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={sim.waterfall}
                    margin={{ top: 22, right: 8, left: 8, bottom: 2 }}
                    barCategoryGap="24%"
                  >
                    <XAxis
                      dataKey="name"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: "var(--text-muted)", fontSize: 11 }}
                      interval={0}
                    />
                    <YAxis hide domain={[0, "dataMax + 0.15"]} />
                    <ReferenceLine y={0} stroke="var(--border-hairline)" />
                    <Tooltip
                      cursor={{ fill: "var(--bg-subtle)", opacity: 0.45 }}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const datum = payload[0]?.payload as WaterfallDatum | undefined;
                        if (!datum) return null;
                        return (
                          <div className="glass-panel rounded-lg px-3 py-2 text-[12px]">
                            <div className="font-medium text-[var(--text-primary)]">
                              {datum.name}
                            </div>
                            <div className="mt-0.5 font-mono tabular-nums text-[var(--text-secondary)]">
                              {datum.isNegative ? "−" : ""}
                              {formatExactMoney(datum.rawIdr, currency, effFxRate)}
                            </div>
                          </div>
                        );
                      }}
                      formatter={(val: unknown) => String(val ?? "")}
                    />
                    <Bar
                      dataKey="base"
                      stackId="wf"
                      fill="transparent"
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="delta"
                      stackId="wf"
                      radius={[5, 5, 2, 2]}
                      isAnimationActive={false}
                    >
                      {sim.waterfall.map((entry, idx) => (
                        <Cell key={idx} fill={entry.color} />
                      ))}
                      <LabelList
                        dataKey="rawIdr"
                        position="top"
                        formatter={(val: unknown) => {
                          const num = typeof val === "number" ? val : Number(val) || 0;
                          return compactAmount(num, currency, effFxRate);
                        }}
                        style={{
                          fill: "var(--text-secondary)",
                          fontSize: 10.5,
                          fontFamily:
                            "ui-monospace, SFMono-Regular, Menlo, monospace",
                        }}
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Right Column: Margin Guardrail + Pricing Grounding + Compact Controls */}
          <div className="flex flex-col justify-between gap-5 px-6 py-5 lg:col-span-5">
            {/* Calibrated Margin Guardrail Ruler (0%–60%) */}
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[12.5px] font-medium text-[var(--text-muted)]">
                    Margin guardrail
                  </div>
                  <AnimatedNumber
                    value={sim.blendedMarginPct}
                    format={(n) => `${n.toFixed(1)}%`}
                    className="mt-1 block text-[30px] font-semibold leading-none tracking-[-0.03em] text-[var(--text-primary)]"
                  />
                </div>
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: sim.guardrail.bg,
                    color: sim.guardrail.fg,
                  }}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: sim.guardrail.fg }}
                  />
                  {sim.guardrail.label}
                </span>
              </div>

              <div className="mt-4">
                <div className="relative flex h-6 items-center">
                  <div className="flex h-2.5 w-full overflow-hidden rounded-full border border-[var(--border-hairline)]">
                    <div
                      className="h-full"
                      style={{ width: "30%", backgroundColor: "var(--status-danger-bg)" }}
                    />
                    <div
                      className="h-full border-x border-[var(--border-hairline)]"
                      style={{ width: "20%", backgroundColor: "var(--status-warn-bg)" }}
                    />
                    <div
                      className="h-full"
                      style={{ width: "50%", backgroundColor: "var(--status-ok-bg)" }}
                    />
                  </div>
                  <motion.div
                    className="pointer-events-none absolute top-0 bottom-0 flex flex-col items-center"
                    initial={false}
                    animate={{ left: `${needlePct}%` }}
                    transition={EXECUTIVE_SPRING}
                    style={{ transform: "translateX(-50%)" }}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full border-2 border-[var(--bg-surface)]"
                      style={{ backgroundColor: "var(--cta-bg)" }}
                    />
                    <span
                      className="h-3.5 w-[2px] -mt-0.5 rounded-full"
                      style={{ backgroundColor: "var(--cta-bg)" }}
                    />
                  </motion.div>
                </div>
                <div className="mt-1.5 flex text-[10.5px] font-medium tabular-nums">
                  <div className="text-[var(--status-danger)]" style={{ width: "30%" }}>
                    &lt;18% Approval
                  </div>
                  <div className="text-center text-[var(--status-warn)]" style={{ width: "20%" }}>
                    18–29% Tight
                  </div>
                  <div className="text-right text-[var(--status-ok)]" style={{ width: "50%" }}>
                    ≥30% Healthy
                  </div>
                </div>
              </div>
            </div>

            {/* Pricing Grounding Bar */}
            <div className="border-t border-[var(--border-hairline)] pt-4">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-medium text-[var(--text-primary)]">
                  Pricing grounding
                </span>
                <span className="font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                  {sim.catalogSharePct}% catalog
                </span>
              </div>
              <div className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                <motion.div
                  className="h-full"
                  style={{ backgroundColor: "var(--accent)" }}
                  initial={false}
                  animate={{ width: `${sim.catalogSharePct}%` }}
                  transition={EXECUTIVE_SPRING}
                />
                <motion.div
                  className="h-full"
                  style={{ backgroundColor: "var(--status-warn)" }}
                  initial={false}
                  animate={{ width: `${Math.max(0, 100 - sim.catalogSharePct)}%` }}
                  transition={EXECUTIVE_SPRING}
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />
                  Rate card ({sim.catalogCount})
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[var(--status-warn)]" />
                  AI est. ({sim.estimateCount})
                </span>
              </div>
            </div>

            {/* Compact Deal Levers */}
            <div className="space-y-3.5 border-t border-[var(--border-hairline)] pt-4">
              {/* Tenor */}
              <div>
                <div className="flex items-center justify-between text-[11.5px] text-[var(--text-muted)]">
                  <span>Tenor</span>
                  <span className="font-mono tabular-nums text-[var(--text-primary)]">
                    {sim.effMonths} mo
                  </span>
                </div>
                <div className="mt-1.5 grid grid-cols-5 gap-1">
                  {DURATION_PRESETS.map((p) => {
                    const active = sim.effMonths === p.months;
                    return (
                      <button
                        key={p.months}
                        type="button"
                        onClick={() => onContractMonthsChange(p.months)}
                        className={`h-7 rounded-md font-mono text-[11px] font-medium cursor-pointer transition-colors ${
                          active
                            ? "bg-[var(--cta-bg)] text-[var(--cta-fg)]"
                            : "bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Discount Slider */}
              <div>
                <div className="flex items-center justify-between text-[11.5px]">
                  <span className="text-[var(--text-muted)]">Discount</span>
                  <div className="flex items-center gap-0.5">
                    <input
                      type="number"
                      min={0}
                      max={45}
                      step={0.5}
                      value={discountPct}
                      onChange={(e) =>
                        onDiscountPctChange(
                          Math.max(0, Math.min(45, Number(e.target.value) || 0))
                        )
                      }
                      aria-label="Discount percentage"
                      className="w-11 rounded bg-transparent px-1 py-0.5 text-right font-mono text-[12px] font-semibold text-[var(--text-primary)] tabular-nums hover:bg-[var(--bg-subtle)]"
                    />
                    <span className="font-mono text-[11px] text-[var(--text-muted)]">%</span>
                  </div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={35}
                  step={0.5}
                  value={Math.min(35, discountPct)}
                  onChange={(e) => onDiscountPctChange(Number(e.target.value))}
                  className="precision-slider mt-1.5 w-full"
                  aria-label="Commercial discount slider"
                />
              </div>

              {/* PPN 11% Toggle & FX USD Compact Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
                <button
                  type="button"
                  role="switch"
                  aria-checked={ppnEnabled}
                  onClick={() => setPpnPct(ppnEnabled ? 0 : 11)}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[11.5px] font-medium cursor-pointer transition-colors ${
                    ppnEnabled
                      ? "bg-[var(--accent-soft)] text-[var(--accent-strong)]"
                      : "bg-[var(--bg-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{
                      backgroundColor: ppnEnabled
                        ? "var(--accent)"
                        : "var(--text-muted)",
                    }}
                  />
                  <span className="tabular-nums">
                    PPN {ppnEnabled ? `${effPpnPct}%` : "off"}
                  </span>
                </button>

                <label className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[var(--bg-subtle)] px-2.5 text-[11.5px] text-[var(--text-muted)]">
                  <span>FX USD</span>
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">Rp</span>
                  <input
                    type="number"
                    min={1000}
                    max={100000}
                    step={100}
                    value={effFxRate}
                    onChange={(e) => setFxRate(Number(e.target.value))}
                    aria-label="USD to IDR exchange rate"
                    className="w-[62px] bg-transparent text-right font-mono text-[11.5px] font-semibold text-[var(--text-primary)] tabular-nums"
                  />
                </label>
              </div>
            </div>
          </div>
        </div>

        {/* Collapsible Executive Brief */}
        <AnimatePresence initial={false}>
          {showBrief && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40"
            >
              <div className="space-y-3 px-6 py-4">
                <p className="max-w-[88ch] text-[13px] leading-relaxed text-[var(--text-secondary)]">
                  {analysis.executive_summary}
                </p>
                {analysis.memory_sources_used.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-[var(--text-muted)]">
                    <span>Grounded in</span>
                    {analysis.memory_sources_used.map((src) => (
                      <span
                        key={src}
                        className="rounded-md bg-[var(--bg-surface)] px-2 py-0.5 text-[var(--text-secondary)]"
                      >
                        {src}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Stripe-Style Clean Read-Only BoQ Table */}
      <div className="surface-card overflow-visible">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
              Commercial BoQ
            </h2>
            <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
              {sim.rows.length} lines · {sim.durationShort}
            </span>
            {dirty && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--status-warn-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--status-warn)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-warn)]" />
                Unsaved changes
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* + From catalog popover */}
            <div ref={pickerRef} className="relative">
              <button
                type="button"
                onClick={() => setPickerOpen((v) => !v)}
                className="btn-secondary inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium cursor-pointer"
              >
                <Database className="h-3.5 w-3.5 text-[var(--accent)]" />
                + From catalog
                <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {catalogSkus.length}
                </span>
              </button>

              <AnimatePresence>
                {pickerOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.14 }}
                    className="glass-panel absolute right-0 top-10 z-30 w-[360px] max-w-[90vw] rounded-xl p-2"
                  >
                    <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] px-2 pb-2 pt-1">
                      <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                      <input
                        type="text"
                        value={skuSearch}
                        onChange={(e) => setSkuSearch(e.target.value)}
                        placeholder="Search rate card SKU or service..."
                        className="w-full bg-transparent text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                        autoFocus
                      />
                    </div>

                    {filteredSkus.length === 0 ? (
                      <div className="px-3 py-6 text-center text-[12px] text-[var(--text-muted)]">
                        {catalogSkus.length === 0
                          ? "No catalog SKUs synced yet. Import your rate card under Company Suite."
                          : "No matching SKUs found."}
                      </div>
                    ) : (
                      <div className="mt-1 max-h-[260px] divide-y divide-[var(--border-hairline)] overflow-y-auto">
                        {filteredSkus.map((sku) => (
                          <button
                            key={sku.service_id}
                            type="button"
                            onClick={() => addCatalogSku(sku)}
                            className="flex w-full items-start justify-between gap-3 rounded-lg px-2.5 py-2.5 text-left hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                                {sku.name}
                              </div>
                              <div className="mt-0.5 font-mono text-[10.5px] text-[var(--text-muted)]">
                                {sku.service_id} · {sku.treatment}
                              </div>
                            </div>
                            <div className="shrink-0 text-right font-mono text-[11px] tabular-nums text-[var(--accent-strong)]">
                              <div>OTC {(sku.otc_idr / 1e6).toFixed(0)}M</div>
                              <div className="text-[var(--text-muted)]">
                                MRC {(sku.mrc_idr / 1e6).toFixed(1)}M
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <button
              type="button"
              onClick={addCustomRow}
              className="btn-secondary inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Custom line
            </button>

            {dirty && (
              <button
                type="button"
                onClick={onReset}
                className="btn-secondary inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-[12px] font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            )}

            <button
              type="button"
              onClick={onSave}
              disabled={saving || !dirty}
              className="btn-primary inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-[12px] font-medium cursor-pointer"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              Save BoQ
            </button>
          </div>
        </div>

        {/* 6 Crisp Scannable Column Headers */}
        <div className="hidden grid-cols-12 items-center gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/35 px-5 py-2.5 text-[11.5px] font-medium text-[var(--text-muted)] md:grid">
          <div className="col-span-4">Solusi &amp; SKU</div>
          <div className="col-span-1 text-right">Qty</div>
          <div className="col-span-2 text-right">OTC</div>
          <div className="col-span-2 text-right">MRC / bln</div>
          <div className="col-span-1 text-right">Margin</div>
          <div className="col-span-2 text-right">Total</div>
        </div>

        {/* Clickable Read-Only Rows */}
        <div className="divide-y divide-[var(--border-hairline)]">
          {sim.rows.map((row) => {
            const isCatalog = row.pricing_source === "catalog";
            const mTone = marginSemantic(row.clampedMargin);
            const isEditing = editingUid === row.uid;
            const rowCurrency = row.currency || "IDR";

            return (
              <button
                key={row.uid}
                type="button"
                onClick={() => setEditingUid(row.uid)}
                className={`group grid w-full grid-cols-1 gap-2 px-5 py-3.5 text-left transition-colors cursor-pointer md:grid-cols-12 md:items-center md:gap-3 ${
                  isEditing
                    ? "bg-[var(--accent-soft)]/60"
                    : "hover:bg-[var(--bg-subtle)]/55"
                }`}
              >
                {/* Solusi & SKU */}
                <div className="min-w-0 md:col-span-4">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                      {row.solution_name}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--text-muted)]">
                    <span className="font-mono text-[10.5px] text-[var(--text-secondary)]">
                      {row.matched_sku}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{row.treatment}</span>
                    {rowCurrency === "USD" && (
                      <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.25 font-mono text-[10px] text-[var(--text-secondary)]">
                        USD
                      </span>
                    )}
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.25 text-[10.5px] font-medium"
                      style={{
                        backgroundColor: isCatalog
                          ? "var(--status-ok-bg)"
                          : "var(--status-warn-bg)",
                        color: isCatalog ? "var(--status-ok)" : "var(--status-warn)",
                      }}
                    >
                      {isCatalog ? "Catalog" : "AI est."}
                    </span>
                  </div>
                </div>

                {/* Qty */}
                <div className="flex items-center justify-between text-[12.5px] tabular-nums md:col-span-1 md:justify-end">
                  <span className="text-[11.5px] text-[var(--text-muted)] md:hidden">
                    Qty
                  </span>
                  <span className="font-mono text-[var(--text-primary)]">
                    {row.units}{" "}
                    <span className="font-sans text-[11px] text-[var(--text-muted)]">
                      {row.unit_label}
                    </span>
                  </span>
                </div>

                {/* OTC */}
                <div className="flex items-center justify-between text-[12.5px] tabular-nums md:col-span-2 md:justify-end">
                  <span className="text-[11.5px] text-[var(--text-muted)] md:hidden">
                    OTC
                  </span>
                  <span className="font-mono text-[var(--text-secondary)]">
                    {row.effOtcIdr > 0
                      ? formatDisplayMoney(row.effOtcIdr, currency, effFxRate)
                      : "—"}
                  </span>
                </div>

                {/* MRC / bln */}
                <div className="flex items-center justify-between text-[12.5px] tabular-nums md:col-span-2 md:justify-end">
                  <span className="text-[11.5px] text-[var(--text-muted)] md:hidden">
                    MRC / bln
                  </span>
                  <span className="font-mono text-[var(--text-secondary)]">
                    {row.isOneTime || row.effMrcIdr === 0
                      ? "—"
                      : formatDisplayMoney(row.effMrcIdr, currency, effFxRate)}
                  </span>
                </div>

                {/* Margin */}
                <div className="flex items-center justify-between text-[12.5px] tabular-nums md:col-span-1 md:justify-end">
                  <span className="text-[11.5px] text-[var(--text-muted)] md:hidden">
                    Margin
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-mono text-[12px] font-medium text-[var(--text-primary)]">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: mTone.bar }}
                    />
                    {row.clampedMargin.toFixed(row.clampedMargin % 1 === 0 ? 0 : 1)}%
                  </span>
                </div>

                {/* Total + Subtle Hover Edit Cue */}
                <div className="flex items-center justify-between gap-2 md:col-span-2 md:justify-end">
                  <span className="text-[11.5px] text-[var(--text-muted)] md:hidden">
                    Total
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)] opacity-0 transition-opacity group-hover:opacity-100">
                      <Pencil className="h-2.5 w-2.5" />
                      Edit
                    </span>
                    <span className="font-mono text-[13px] font-semibold tabular-nums text-[var(--text-primary)]">
                      {formatDisplayMoney(row.lineIdr, currency, effFxRate)}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Clean Totals Footer Row */}
        <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-5 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[12px] tabular-nums">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[var(--text-muted)]">
              <span>
                Subtotal (DPP){" "}
                <strong className="font-mono font-medium text-[var(--text-primary)]">
                  {formatExactMoney(sim.grossTco, currency, effFxRate)}
                </strong>
              </span>
              <span>
                Discount ({sim.effDisc.toFixed(sim.effDisc % 1 === 0 ? 0 : 1)}%){" "}
                <strong className="font-mono font-medium text-[var(--text-secondary)]">
                  {sim.discountIdr > 0
                    ? `−${formatExactMoney(sim.discountIdr, currency, effFxRate)}`
                    : formatExactMoney(0, currency, effFxRate)}
                </strong>
              </span>
              <span>
                PPN {effPpnPct}%{" "}
                <strong className="font-mono font-medium text-[var(--text-secondary)]">
                  {formatExactMoney(sim.ppnIdr, currency, effFxRate)}
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              {sim.blendedMarginPct < 18 && (
                <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--status-danger)]">
                  <AlertCircle className="h-3.5 w-3.5" />
                  Below 18% guardrail
                </span>
              )}
              <span className="text-[var(--text-muted)]">Grand Total</span>
              <span className="font-mono text-[14.5px] font-semibold text-[var(--accent-strong)]">
                {formatExactMoney(sim.grandTotalIdr, currency, effFxRate)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* SlideOverDrawer Row Editor */}
      <SlideOverDrawer
        open={Boolean(editingRow)}
        onClose={() => setEditingUid(null)}
        title={editingRow ? editingRow.solution_name : "Edit line item"}
        subtitle={
          editingRow
            ? `${editingRow.matched_sku} · ${editingRow.treatment}`
            : undefined
        }
        widthClass="max-w-[460px]"
        footer={
          editingRow && (
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => removeRow(editingRow.uid)}
                disabled={sim.rows.length <= 1}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[12.5px] font-medium text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)] disabled:opacity-35 cursor-pointer transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete line
              </button>
              <button
                type="button"
                onClick={() => setEditingUid(null)}
                className="btn-primary inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-[12.5px] font-medium cursor-pointer"
              >
                Done
              </button>
            </div>
          )
        }
      >
        {editingRow && (() => {
          const isCatalog = editingRow.pricing_source === "catalog";
          const mTone = marginSemantic(editingRow.clampedMargin);
          const maxRange = Math.max(20, Math.ceil(editingRow.units * 3));
          const step = editingRow.units < 5 ? 0.5 : 1;
          const unitCogsDisplay = editingRow.hasManualCogs
            ? editingRow.unitCogsM ?? 0
            : Math.round((editingRow.lineCostIdr / Math.max(0.5, editingRow.units) / 1_000_000) * 100) / 100;

          return (
            <div className="space-y-5">
              {/* Live Line Summary */}
              <div className="surface-recessed grid grid-cols-3 gap-3 px-4 py-3 text-[11.5px] tabular-nums">
                <div>
                  <div className="text-[var(--text-muted)]">Line total</div>
                  <div className="mt-0.5 font-mono text-[13px] font-semibold text-[var(--text-primary)]">
                    {formatDisplayMoney(editingRow.lineIdr, currency, effFxRate)}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)]">Line COGS</div>
                  <div className="mt-0.5 font-mono text-[13px] font-medium text-[var(--text-secondary)]">
                    {formatDisplayMoney(editingRow.lineCostIdr, currency, effFxRate)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[var(--text-muted)]">Margin</div>
                  <div
                    className="mt-0.5 inline-flex items-center justify-end gap-1 font-mono text-[13px] font-semibold"
                    style={{ color: mTone.fg }}
                  >
                    {editingRow.clampedMargin.toFixed(1)}%
                  </div>
                </div>
              </div>

              {/* Solution Name + SKU + Pricing Source */}
              <div className="space-y-3">
                <label className="block space-y-1.5">
                  <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                    Solution name
                  </span>
                  <input
                    type="text"
                    value={editingRow.solution_name}
                    onChange={(e) =>
                      updateRow(editingRow.uid, { solution_name: e.target.value })
                    }
                    className="input-field h-9 w-full px-3 text-[13px] text-[var(--text-primary)]"
                  />
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1.5">
                    <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                      SKU
                    </span>
                    <input
                      type="text"
                      value={editingRow.matched_sku}
                      onChange={(e) =>
                        updateRow(editingRow.uid, { matched_sku: e.target.value })
                      }
                      className="input-field h-9 w-full px-3 font-mono text-[12.5px] text-[var(--text-primary)]"
                    />
                  </label>

                  <div className="space-y-1.5">
                    <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                      Pricing source
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateRow(editingRow.uid, {
                          pricing_source: isCatalog ? "ai_estimate" : "catalog",
                        })
                      }
                      className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-[10px] px-3 text-[12px] font-medium cursor-pointer transition-colors"
                      style={{
                        backgroundColor: isCatalog
                          ? "var(--status-ok-bg)"
                          : "var(--status-warn-bg)",
                        color: isCatalog
                          ? "var(--status-ok)"
                          : "var(--status-warn)",
                      }}
                    >
                      {isCatalog ? (
                        <Database className="h-3.5 w-3.5" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      {isCatalog ? "Catalog" : "AI est."}
                    </button>
                  </div>
                </div>
              </div>

              {/* Treatment, Billing Model & Currency Custom Selects */}
              <div className="grid grid-cols-3 gap-2.5 border-t border-[var(--border-hairline)] pt-4">
                <CustomSelect
                  label="Treatment"
                  value={editingRow.treatment}
                  options={TREATMENT_OPTIONS.map((t) => ({ value: t, label: t }))}
                  onChange={(val) => updateRow(editingRow.uid, { treatment: val })}
                />
                <CustomSelect
                  label="Billing model"
                  value={editingRow.billing_model}
                  options={BILLING_OPTIONS.map((b) => ({ value: b, label: b }))}
                  onChange={(val) =>
                    updateRow(editingRow.uid, { billing_model: val })
                  }
                />
                <CustomSelect
                  label="Currency"
                  value={editingRow.currency || "IDR"}
                  options={[
                    { value: "IDR", label: "IDR" },
                    { value: "USD", label: "USD" },
                  ]}
                  onChange={(val) =>
                    updateRow(editingRow.uid, {
                      currency: val as CurrencyCode,
                    })
                  }
                />
              </div>

              {/* Qty Slider + Numeric + Unit Label */}
              <div className="space-y-2.5 border-t border-[var(--border-hairline)] pt-4">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-medium text-[var(--text-muted)]">
                    Quantity &amp; unit
                  </span>
                  <span className="font-mono text-[11.5px] tabular-nums text-[var(--text-secondary)]">
                    {editingRow.units} {editingRow.unit_label}
                  </span>
                </div>
                <input
                  type="range"
                  min={step}
                  max={maxRange}
                  step={step}
                  value={Math.min(maxRange, editingRow.units)}
                  onChange={(e) =>
                    updateRow(editingRow.uid, {
                      unit_count: Number(e.target.value),
                    })
                  }
                  className="precision-slider w-full"
                  aria-label="Quantity slider"
                />
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <input
                    type="number"
                    min={0.5}
                    max={5000}
                    step={step}
                    value={editingRow.units}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (v > 0) updateRow(editingRow.uid, { unit_count: v });
                    }}
                    aria-label="Quantity value"
                    className="input-field h-9 w-full px-3 text-right font-mono text-[13px] tabular-nums"
                  />
                  <input
                    type="text"
                    value={editingRow.unit_label}
                    onChange={(e) =>
                      updateRow(editingRow.uid, { unit_label: e.target.value })
                    }
                    placeholder="Lot, Site, Unit..."
                    aria-label="Unit label"
                    className="input-field h-9 w-full px-3 text-[13px] text-[var(--text-primary)]"
                  />
                </div>
              </div>

              {/* Pricing: OTC, MRC, Margin % & Unit COGS */}
              <div className="space-y-3 border-t border-[var(--border-hairline)] pt-4">
                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1.5">
                    <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                      OTC (Jt)
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      value={editingRow.otcM}
                      onChange={(e) =>
                        updateRow(editingRow.uid, {
                          otcM: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="input-field h-9 w-full px-3 text-right font-mono text-[13px] tabular-nums"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                      MRC (Jt)
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      value={editingRow.isOneTime ? 0 : editingRow.mrcM}
                      disabled={editingRow.isOneTime}
                      onChange={(e) =>
                        updateRow(editingRow.uid, {
                          mrcM: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="input-field h-9 w-full px-3 text-right font-mono text-[13px] tabular-nums disabled:opacity-45"
                    />
                  </label>
                </div>

                {editingRow.currency === "USD" && (
                  <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    Prices stored in IDR millions (Jt). FX ref: Rp{" "}
                    {effFxRate.toLocaleString("id-ID")} / USD.
                  </p>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1.5">
                    <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                      Margin %
                    </span>
                    <input
                      type="number"
                      min={5}
                      max={90}
                      step={0.5}
                      value={editingRow.hasManualCogs ? editingRow.clampedMargin : editingRow.marginPct}
                      onChange={(e) =>
                        updateRow(editingRow.uid, {
                          marginPct: Math.max(
                            5,
                            Math.min(90, Number(e.target.value) || 35)
                          ),
                          unitCogsM: undefined,
                        })
                      }
                      className="input-field h-9 w-full px-3 text-right font-mono text-[13px] tabular-nums"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                      Unit COGS (Jt)
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      value={unitCogsDisplay}
                      onChange={(e) =>
                        updateRow(editingRow.uid, {
                          unitCogsM: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="input-field h-9 w-full px-3 text-right font-mono text-[13px] tabular-nums"
                    />
                  </label>
                </div>
              </div>

              {/* Sizing Assumption & Rationale */}
              <div className="space-y-3 border-t border-[var(--border-hairline)] pt-4">
                <label className="block space-y-1.5">
                  <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                    Sizing assumption
                  </span>
                  <textarea
                    rows={2}
                    value={editingRow.sizing_assumption}
                    onChange={(e) =>
                      updateRow(editingRow.uid, {
                        sizing_assumption: e.target.value,
                      })
                    }
                    className="input-field w-full resize-none px-3 py-2 text-[12.5px] leading-relaxed text-[var(--text-primary)]"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                    Rationale
                  </span>
                  <textarea
                    rows={3}
                    value={editingRow.rationale}
                    onChange={(e) =>
                      updateRow(editingRow.uid, { rationale: e.target.value })
                    }
                    className="input-field w-full resize-none px-3 py-2 text-[12.5px] leading-relaxed text-[var(--text-primary)]"
                  />
                </label>
              </div>
            </div>
          );
        })()}
      </SlideOverDrawer>
    </div>
  );
}
