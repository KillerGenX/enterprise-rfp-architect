"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, Download, Presentation } from "lucide-react";
import { formatMoney } from "@/lib/api";
import type { SolutionBlueprintResponse } from "@/lib/types";
import { TactileButton } from "@/components/ui/MotionPrimitives";

interface LiveSlideDeckPreviewProps {
  blueprint: SolutionBlueprintResponse;
  onDownloadPptx: () => void;
  downloading: boolean;
}

const SLIDE_LABELS_ID = [
  "Cover",
  "Ringkasan & KPI",
  "Kebutuhan KAK",
  "Solusi & RAG",
  "TCO & Treatment",
  "ADR & Risiko",
  "Next Steps",
];

const SLIDE_LABELS_EN = [
  "Cover",
  "Executive KPIs",
  "Requirements",
  "Architecture",
  "Financials",
  "ADR & Risks",
  "Next Steps",
];

export function LiveSlideDeckPreview({
  blueprint,
  onDownloadPptx,
  downloading,
}: LiveSlideDeckPreviewProps) {
  const [slideIdx, setSlideIdx] = useState(0);
  const [direction, setDirection] = useState(1);

  const isId = blueprint.output_language === "id";
  const labels = isId ? SLIDE_LABELS_ID : SLIDE_LABELS_EN;
  const tco = blueprint.tco_financials;
  const cur = tco.currency;

  const go = (next: number) => {
    const clamped = (next + 7) % 7;
    setDirection(clamped >= slideIdx ? 1 : -1);
    setSlideIdx(clamped);
  };

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center">
            <Presentation className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Live Interactive Pitch Deck Preview
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Slide {slideIdx + 1} of 7 · {labels[slideIdx]}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <TactileButton
            variant="outline"
            size="sm"
            pill
            onClick={() => go(slideIdx - 1)}
          >
            <ChevronLeft className="h-3.5 w-3.5" /> Prev
          </TactileButton>
          <TactileButton
            variant="outline"
            size="sm"
            pill
            onClick={() => go(slideIdx + 1)}
          >
            Next <ChevronRight className="h-3.5 w-3.5" />
          </TactileButton>
          <TactileButton
            variant="emerald"
            size="sm"
            pill
            disabled={downloading}
            onClick={onDownloadPptx}
          >
            <Download className="h-3.5 w-3.5" />
            {downloading ? "Generating..." : "Download .pptx"}
          </TactileButton>
        </div>
      </div>

      {/* 16:9 Widescreen Slide Stage */}
      <div className="relative aspect-[16/9] w-full rounded-2xl border border-zinc-200 dark:border-[#2E2E2E] overflow-hidden shadow-lg bg-[#0F1419]">
        <AnimatePresence mode="wait" custom={direction}>
          <motion.div
            key={slideIdx}
            custom={direction}
            initial={{ opacity: 0, x: direction * 28 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -direction * 28 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className="absolute inset-0 flex flex-col"
          >
            {/* SLIDE 1: EXECUTIVE COVER */}
            {slideIdx === 0 && (
              <div className="h-full w-full bg-[#0D1117] text-white p-8 sm:p-12 flex flex-col justify-between relative">
                <div className="absolute left-0 top-0 bottom-0 w-2.5 bg-emerald-500" />
                <div className="flex items-center justify-between text-xs font-mono text-emerald-400">
                  <span>{isId ? "USULAN ARSITEKTUR SOLUSI ENTERPRISE" : "ENTERPRISE SOLUTION PROPOSAL"}</span>
                  <span className="text-zinc-400">{blueprint.blueprint_id}</span>
                </div>
                <div className="space-y-4 max-w-3xl">
                  <h2 className="text-2xl sm:text-4xl font-bold tracking-tight leading-tight">
                    {blueprint.client_label}
                  </h2>
                  <p className="text-sm sm:text-base text-zinc-300">
                    {blueprint.matched_services.length} {isId ? "Layanan Terintegrasi" : "Core Services"} ·{" "}
                    {isId ? "Estimasi TCO" : "Net TCO"} {tco.contract_months} {isId ? "Bln" : "Mo"}:{" "}
                    <span className="text-emerald-400 font-semibold">
                      {formatMoney(tco.net_contract_tco, cur, true)}
                    </span>
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {blueprint.compliance_frameworks.slice(0, 4).map((fw) => (
                    <span
                      key={fw}
                      className="rounded-full bg-white/10 border border-white/10 px-3 py-1 text-[11px] text-zinc-200"
                    >
                      {fw}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* SLIDE 2: EXECUTIVE KPIs */}
            {slideIdx === 1 && (
              <div className="h-full w-full bg-[#FAFAFA] text-zinc-900 p-7 sm:p-10 flex flex-col justify-between">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-600">
                    01 / {isId ? "Ringkasan Eksekutif" : "Executive Summary"}
                  </div>
                  <h3 className="text-xl sm:text-2xl font-bold mt-1">
                    {isId ? "Proposisi Nilai & Ringkasan Komersial" : "Value Proposition & Financial Snapshot"}
                  </h3>
                </div>
                <div className="grid grid-cols-4 gap-3 my-4">
                  {[
                    [isId ? `Net TCO (${tco.contract_months} Bln)` : "Net TCO", formatMoney(tco.net_contract_tco, cur, true)],
                    [isId ? "ROI Klien 3 Thn" : "Client ROI", `${tco.client_roi_pct.toFixed(1)}%`],
                    ["Payback", `${tco.payback_months || "-"} ${isId ? "Bln" : "Mo"}`],
                    ["Blended Margin", `${tco.provider_gross_margin_pct.toFixed(1)}%`],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-xl bg-white border border-zinc-200 p-3.5 shadow-2xs">
                      <div className="text-[10px] font-semibold uppercase text-zinc-500">{k}</div>
                      <div className="text-base sm:text-xl font-bold text-zinc-900 mt-1 tabular-nums">{v}</div>
                    </div>
                  ))}
                </div>
                <div className="rounded-xl bg-white border border-zinc-200 p-4 text-xs sm:text-sm text-zinc-700 leading-relaxed line-clamp-4">
                  {blueprint.executive_summary}
                </div>
              </div>
            )}

            {/* SLIDE 3: REQUIREMENTS */}
            {slideIdx === 2 && (
              <div className="h-full w-full bg-[#FAFAFA] text-zinc-900 p-7 sm:p-10 flex flex-col">
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-600">
                  02 / {isId ? "Pemetaan Kebutuhan" : "Requirement Mapping"}
                </div>
                <h3 className="text-xl font-bold mt-1 mb-4">
                  {isId ? "Persyaratan Utama KAK / TOR / Brief" : "Extracted Client Requirements"}
                </h3>
                <div className="space-y-2 overflow-hidden flex-1">
                  {blueprint.requirements.slice(0, 4).map((r) => (
                    <div
                      key={r.req_id}
                      className="rounded-xl bg-white border border-zinc-200 px-4 py-2.5 flex items-center justify-between gap-4"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-[11px] font-bold text-emerald-700 mr-2">
                          {r.req_id}
                        </span>
                        <span className="text-xs font-semibold text-zinc-900">{r.domain}</span>
                        <p className="text-[11px] text-zinc-600 truncate mt-0.5">{r.summary}</p>
                      </div>
                      <span className="shrink-0 rounded-full bg-zinc-900 text-white px-2.5 py-0.5 text-[10px] font-semibold">
                        {r.priority}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* SLIDE 4: SELECTED SERVICES */}
            {slideIdx === 3 && (
              <div className="h-full w-full bg-[#FAFAFA] text-zinc-900 p-7 sm:p-10 flex flex-col">
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-600">
                  03 / {isId ? "Komponen Solusi" : "Solution Building Blocks"}
                </div>
                <h3 className="text-xl font-bold mt-1 mb-4">
                  {isId ? "Arsitektur Layanan Terpilih (Hybrid RAG)" : "Grounded Catalog Recommendations"}
                </h3>
                <div className="grid grid-cols-2 gap-3 flex-1">
                  {blueprint.matched_services.slice(0, 4).map((s) => (
                    <div key={s.service_id} className="rounded-xl bg-white border border-zinc-200 p-4 flex flex-col justify-between">
                      <div>
                        <div className="flex justify-between text-[10px] font-mono text-emerald-700 font-semibold">
                          <span>{s.service_id}</span>
                          <span>SLA {s.sla_uptime_pct}%</span>
                        </div>
                        <div className="text-sm font-bold text-zinc-900 mt-1 line-clamp-1">{s.name}</div>
                        <p className="text-[11px] text-zinc-600 mt-1 line-clamp-2">{s.rationale}</p>
                      </div>
                      <div className="text-[11px] font-semibold text-zinc-800 pt-2 border-t border-zinc-100">
                        Qty: {s.recommended_quantity}x ({s.unit})
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* SLIDE 5: TREATMENT TCO BREAKDOWN */}
            {slideIdx === 4 && (
              <div className="h-full w-full bg-[#FAFAFA] text-zinc-900 p-7 sm:p-10 flex flex-col justify-between">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-600">
                    04 / {isId ? "Simulasi Finansial & Treatment" : "Commercial P&L & Cashflow"}
                  </div>
                  <h3 className="text-xl font-bold mt-1">
                    {isId ? "Komposisi Nilai Deal per Commercial Treatment" : "Deal Composition by Treatment"} ({cur})
                  </h3>
                </div>
                <div className="grid grid-cols-2 gap-5 my-auto">
                  <div className="space-y-3">
                    {tco.treatment_breakdown.map((tb) => (
                      <div key={tb.treatment} className="space-y-1">
                        <div className="flex justify-between text-xs font-semibold">
                          <span>{tb.treatment}</span>
                          <span className="font-mono">{tb.share_pct}% · Margin {tb.gross_margin_pct.toFixed(0)}%</span>
                        </div>
                        <div className="h-2.5 w-full rounded-full bg-zinc-200 overflow-hidden">
                          <div className="h-full rounded-full bg-emerald-600" style={{ width: `${tb.share_pct}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="rounded-xl bg-zinc-900 text-white p-5 flex flex-col justify-between">
                    <div className="text-xs text-zinc-400">{isId ? "Arus Kas Tahunan (Net Diskon)" : "Yearly Cashflow (Net)"}</div>
                    <div className="space-y-2 font-mono text-xs">
                      <div className="flex justify-between"><span>Tahun 1</span><span className="text-emerald-400 font-bold">{formatMoney(tco.year_1_cost, cur, true)}</span></div>
                      <div className="flex justify-between"><span>Tahun 2</span><span>{formatMoney(tco.year_2_cost, cur, true)}</span></div>
                      <div className="flex justify-between"><span>Tahun 3</span><span>{formatMoney(tco.year_3_cost, cur, true)}</span></div>
                    </div>
                    <div className="pt-3 border-t border-white/10 flex justify-between text-sm font-bold">
                      <span>NET TCO</span>
                      <span className="text-emerald-400">{formatMoney(tco.net_contract_tco, cur, true)}</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* SLIDE 6: ADRs & RISKS */}
            {slideIdx === 5 && (
              <div className="h-full w-full bg-[#FAFAFA] text-zinc-900 p-7 sm:p-10 flex flex-col">
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-600">
                  05 / {isId ? "Tata Kelola & Mitigasi Risiko" : "Governance & Risk Register"}
                </div>
                <h3 className="text-xl font-bold mt-1 mb-4">
                  {isId ? "Keputusan Arsitektur & Risiko Kunci" : "Key ADRs & Risk Mitigation"}
                </h3>
                <div className="grid grid-cols-2 gap-4 flex-1 overflow-hidden">
                  <div className="space-y-2">
                    {blueprint.architecture_decisions.slice(0, 3).map((a) => (
                      <div key={a.adr_id} className="rounded-xl bg-white border border-zinc-200 p-3">
                        <div className="text-xs font-bold text-emerald-700">{a.adr_id} · {a.title}</div>
                        <p className="text-[11px] text-zinc-600 mt-0.5 line-clamp-2">{a.decision}</p>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-2">
                    {blueprint.risk_register.slice(0, 3).map((r) => (
                      <div key={r.risk_id} className="rounded-xl bg-white border border-zinc-200 p-3">
                        <div className="flex justify-between text-xs font-bold">
                          <span>{r.risk_id} · {r.category}</span>
                          <span className={r.severity === "High" ? "text-rose-600" : "text-amber-600"}>{r.severity}</span>
                        </div>
                        <p className="text-[11px] text-zinc-600 mt-0.5 line-clamp-2">{r.mitigation}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* SLIDE 7: NEXT STEPS */}
            {slideIdx === 6 && (
              <div className="h-full w-full bg-[#0D1117] text-white p-8 sm:p-10 flex flex-col justify-between">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                    06 / {isId ? "Agenda Discovery & Langkah Selanjutnya" : "Discovery Workshop & Next Steps"}
                  </div>
                  <h3 className="text-xl sm:text-2xl font-bold mt-1">
                    {isId ? "Klarifikasi Teknis & Komersial Sebelum Final Bid" : "Priority Discovery Questions"}
                  </h3>
                </div>
                <div className="space-y-2.5 my-4">
                  {blueprint.discovery_questions.slice(0, 4).map((q, idx) => (
                    <div key={idx} className="flex items-start gap-3 rounded-xl bg-white/5 border border-white/10 px-4 py-2.5 text-xs text-zinc-200">
                      <span className="font-mono font-bold text-emerald-400">0{idx + 1}</span>
                      <span className="line-clamp-2">{q}</span>
                    </div>
                  ))}
                </div>
                <div className="text-[11px] text-zinc-400 font-mono">
                  Ready to export as editable 16:9 PowerPoint (.pptx) with native charts & speaker notes.
                </div>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Interactive Slide Thumbnail Strip */}
      <div className="grid grid-cols-7 gap-2">
        {labels.map((lbl, idx) => (
          <button
            key={lbl}
            type="button"
            onClick={() => go(idx)}
            className={`rounded-xl border px-2 py-2 text-left transition cursor-pointer ${
              idx === slideIdx
                ? "border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 shadow-2xs"
                : "border-zinc-200 dark:border-[#2A2A2A] bg-white dark:bg-[#1C1C1C] text-zinc-500 dark:text-zinc-400 hover:border-zinc-300 dark:hover:border-zinc-700"
            }`}
          >
            <div className="font-mono text-[10px] font-bold">0{idx + 1}</div>
            <div className="text-[10px] font-medium truncate mt-0.5">{lbl}</div>
          </button>
        ))}
      </div>
    </div>
  );
}
