"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  CheckCircle2,
  Cpu,
  Download,
  FileSpreadsheet,
  FileText,
  FileUp,
  Layers,
  Minus,
  Plus,
  Presentation,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatMoney, simulateTCO } from "@/lib/api";
import type {
  CurrencyCode,
  OutputLanguage,
  ProjectRecord,
  TCOBreakdown,
} from "@/lib/types";
import { LiveSlideDeckPreview } from "@/components/LiveSlideDeckPreview";
import { MermaidDiagram } from "@/components/MermaidDiagram";
import {
  BentoCard,
  DisclosureRow,
  PillTabs,
  TactileButton,
} from "@/components/ui/MotionPrimitives";

type StudioTab = "sources" | "overview" | "architecture" | "financials" | "export";

const TREAT_COLORS = ["#10B981", "#0EA5E9", "#8B5CF6", "#F59E0B", "#64748B"];

interface ProjectWorkspaceViewProps {
  project: ProjectRecord;
  isDark: boolean;
  isAuthenticated: boolean;
  running: boolean;
  exportingFmt: string | null;
  error: string | null;
  onBack: () => void;
  onOpenAuth: () => void;
  onRunAnalysis: (params: {
    briefText: string;
    files: File[];
    mode: "demo" | "live";
    outputLanguage: OutputLanguage;
    currency: CurrencyCode;
  }) => Promise<void>;
  onTcoUpdated: (tco: TCOBreakdown) => void;
  onExport: (fmt: "pptx" | "pdf" | "xlsx" | "markdown") => void;
}

export function ProjectWorkspaceView({
  project,
  isDark,
  isAuthenticated,
  running,
  exportingFmt,
  error,
  onBack,
  onOpenAuth,
  onRunAnalysis,
  onTcoUpdated,
  onExport,
}: ProjectWorkspaceViewProps) {
  const bp = project.blueprint;
  const [tab, setTab] = useState<StudioTab>(bp ? "overview" : "sources");
  const [briefText, setBriefText] = useState(project.brief_text);
  const [files, setFiles] = useState<File[]>([]);
  const [mode, setMode] = useState<"demo" | "live">("demo");
  const [lang, setLang] = useState<OutputLanguage>(project.output_language);
  const [currency, setCurrency] = useState<CurrencyCode>(project.currency);

  // Interactive Financials state (always synced to latest blueprint — zero stale placeholders!)
  const [simulating, setSimulating] = useState(false);
  const [tcoSavedTick, setTcoSavedTick] = useState(false);
  const [discountPct, setDiscountPct] = useState(bp?.tco_financials.discount_pct ?? 5);
  const [contractMonths, setContractMonths] = useState(bp?.tco_financials.contract_months ?? 36);
  const [annualSavings, setAnnualSavings] = useState(
    Math.round(bp?.tco_financials.estimated_annual_client_savings ?? 0)
  );
  const [budgetCap, setBudgetCap] = useState(
    bp?.tco_financials.budget_ceiling ? String(Math.round(bp.tco_financials.budget_ceiling)) : ""
  );

  useEffect(() => {
    if (!bp) return;
    setDiscountPct(bp.tco_financials.discount_pct);
    setContractMonths(bp.tco_financials.contract_months);
    setAnnualSavings(Math.round(bp.tco_financials.estimated_annual_client_savings));
    setBudgetCap(
      bp.tco_financials.budget_ceiling ? String(Math.round(bp.tco_financials.budget_ceiling)) : ""
    );
  }, [bp?.blueprint_id]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleRun = async () => {
    if (mode === "live" && !isAuthenticated) {
      onOpenAuth();
      return;
    }
    await onRunAnalysis({
      briefText,
      files,
      mode,
      outputLanguage: lang,
      currency,
    });
    setFiles([]);
    setTab("overview");
  };

  const recalcTco = async (
    nextItems: { service_id: string; quantity: number }[],
    nextDisc: number,
    nextMonths: number,
    nextSav: number,
    nextCap: string
  ) => {
    if (!bp) return;
    setSimulating(true);
    try {
      const capNum = nextCap.trim() === "" ? null : Math.max(0, Number(nextCap));
      const updated = await simulateTCO({
        items: nextItems,
        currency: bp.currency,
        output_language: bp.output_language,
        usd_to_idr_rate: bp.tco_financials.usd_to_idr_rate,
        contract_months: nextMonths,
        discount_pct: nextDisc,
        estimated_annual_client_savings: nextSav,
        budget_ceiling: Number.isNaN(capNum) ? null : capNum,
      });
      onTcoUpdated(updated);
      setTcoSavedTick(true);
      setTimeout(() => setTcoSavedTick(false), 1800);
    } finally {
      setSimulating(false);
    }
  };

  const adjustSkuQty = (serviceId: string, delta: number) => {
    if (!bp) return;
    const next = bp.tco_financials.line_items.map((li) => ({
      service_id: li.service_id,
      quantity:
        li.service_id === serviceId
          ? Math.max(1, Math.min(250, li.quantity + delta))
          : li.quantity,
    }));
    void recalcTco(next, discountPct, contractMonths, annualSavings, budgetCap);
  };

  const tco = bp?.tco_financials;
  const cur = bp?.currency || currency;
  const scale = cur === "IDR" ? 1_000_000_000 : 1_000;
  const cashflowData = tco
    ? [
        {
          year: bp?.output_language === "id" ? "Tahun 1" : "Year 1",
          Spend: Number((tco.year_1_cost / scale).toFixed(2)),
          Savings: Number((tco.estimated_annual_client_savings / scale).toFixed(2)),
        },
        {
          year: bp?.output_language === "id" ? "Tahun 2" : "Year 2",
          Spend: Number((tco.year_2_cost / scale).toFixed(2)),
          Savings: Number((tco.estimated_annual_client_savings / scale).toFixed(2)),
        },
        {
          year: bp?.output_language === "id" ? "Tahun 3" : "Year 3",
          Spend: Number((tco.year_3_cost / scale).toFixed(2)),
          Savings: Number((tco.estimated_annual_client_savings / scale).toFixed(2)),
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      {/* Top Project Header + Back to Projects */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <TactileButton variant="outline" size="sm" pill onClick={onBack}>
            <ArrowLeft className="h-3.5 w-3.5" /> Projects
          </TactileButton>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight truncate">
                {project.title}
              </h1>
              <span className="rounded-full bg-zinc-100 dark:bg-[#262626] px-2.5 py-0.5 text-[10px] font-mono font-semibold uppercase">
                {project.input_type.replace("_thread", "")}
              </span>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {project.client_label || "Enterprise Client"} ·{" "}
              {bp ? `Blueprint ${bp.blueprint_id}` : "Draft Workspace"}
            </p>
          </div>
        </div>

        {/* Fitshop-Style Horizontal Pill Stepper (Opsi 2!) */}
        <PillTabs<StudioTab>
          layoutGroup="project-studio-tabs"
          active={tab}
          onChange={setTab}
          tabs={[
            { id: "sources", label: "1. Sources" },
            { id: "overview", label: "2. Overview & Slides" },
            { id: "architecture", label: "3. Architecture & RAG" },
            { id: "financials", label: `4. Financials (${cur})` },
            { id: "export", label: "5. Export" },
          ]}
        />
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-5 py-3 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Animated Single-Focus Tab Stage */}
      <AnimatePresence mode="wait">
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.16 }}
        >
          {/* =============================================================== */}
          {/* TAB 1: SOURCES (Clean Centered Dropzone + Brief Intake)         */}
          {/* =============================================================== */}
          {tab === "sources" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <BentoCard className="lg:col-span-8 p-6 space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-semibold">
                      Client Sources & Discovery Brief
                    </h2>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Drop PDF RFP/KAK/TOR, DOCX specs, or paste messy email threads below.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-3 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                    <ShieldCheck className="h-3.5 w-3.5" /> Auto PII Guardrail
                  </span>
                </div>

                {/* Modern Tactile Dropzone */}
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-2xl border-2 border-dashed border-zinc-200 dark:border-[#333] hover:border-emerald-500 dark:hover:border-emerald-500 bg-zinc-50/70 dark:bg-[#161616] p-6 text-center cursor-pointer transition-colors"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept=".pdf,.docx,.txt,.md,.eml"
                    onChange={(e) => {
                      const list = Array.from(e.target.files || []);
                      if (list.length > 0) setFiles((p) => [...p, ...list]);
                      e.target.value = "";
                    }}
                    className="hidden"
                  />
                  <FileUp className="h-6 w-6 text-emerald-600 dark:text-emerald-400 mx-auto mb-2" />
                  <p className="text-xs font-semibold">
                    Click to attach PDF (KAK / TOR / RFP), DOCX, or EML files
                  </p>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    Multi-file ingestion with automatic page indexing & PII redaction
                  </p>
                </div>

                {(project.sources.length > 0 || files.length > 0) && (
                  <div className="flex flex-wrap gap-2">
                    {project.sources.map((s, i) => (
                      <span
                        key={`${s.filename}-${i}`}
                        className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-[#2E2E2E] bg-zinc-50 dark:bg-[#222] px-3 py-1 text-xs font-medium"
                      >
                        <FileText className="h-3.5 w-3.5 text-emerald-600" />
                        {s.filename}
                        <span className="font-mono text-[10px] text-zinc-400">
                          {s.page_count}p
                        </span>
                      </span>
                    ))}
                    {files.map((f, i) => (
                      <span
                        key={`${f.name}-${i}`}
                        className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 px-3 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-300"
                      >
                        {f.name}
                        <button
                          type="button"
                          onClick={() => setFiles((p) => p.filter((_, idx) => idx !== i))}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-zinc-500 mb-1.5">
                    Brief, Email Thread, or KAK Excerpt
                  </label>
                  <textarea
                    rows={10}
                    value={briefText}
                    onChange={(e) => setBriefText(e.target.value)}
                    placeholder="Tempelkan KAK, TOR, thread email klien, atau catatan meeting..."
                    className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-zinc-50/40 dark:bg-[#151515] p-4 text-xs font-mono leading-relaxed focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </BentoCard>

              {/* Right Settings & Launch Bento */}
              <BentoCard className="lg:col-span-4 p-6 flex flex-col justify-between space-y-6">
                <div className="space-y-5">
                  <div>
                    <h3 className="text-sm font-semibold">Synthesis Configuration</h3>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      Choose output language, currency, and execution mode.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-medium text-zinc-500">
                      Execution Mode
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <TactileButton
                        variant={mode === "demo" ? "emerald" : "outline"}
                        onClick={() => setMode("demo")}
                      >
                        Demo (Free)
                      </TactileButton>
                      <TactileButton
                        variant={mode === "live" ? "dark" : "outline"}
                        onClick={() => {
                          setMode("live");
                          if (!isAuthenticated) onOpenAuth();
                        }}
                      >
                        Live (BYOK)
                      </TactileButton>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-zinc-500 mb-1.5">
                        Output Language
                      </label>
                      <select
                        value={lang}
                        onChange={(e) => setLang(e.target.value as OutputLanguage)}
                        className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-white dark:bg-[#1C1C1C] px-3 py-2 text-xs font-medium"
                      >
                        <option value="id">Bahasa Indonesia</option>
                        <option value="en">English</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-500 mb-1.5">
                        Currency
                      </label>
                      <select
                        value={currency}
                        onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                        className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-white dark:bg-[#1C1C1C] px-3 py-2 text-xs font-medium"
                      >
                        <option value="IDR">IDR (Rupiah)</option>
                        <option value="USD">USD ($)</option>
                      </select>
                    </div>
                  </div>

                  {running && (
                    <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-4 space-y-2 text-xs text-emerald-800 dark:text-emerald-300">
                      <div className="flex items-center gap-2 font-semibold">
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Running Enterprise Pipeline...
                      </div>
                      <p className="text-[11px] opacity-80">
                        PII Redaction → Hybrid RAG + Custom KB → 5-Treatment TCO → 7-Slide Deck
                      </p>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <TactileButton
                    variant="emerald"
                    size="lg"
                    pill
                    disabled={running || (briefText.trim().length < 20 && files.length === 0)}
                    onClick={() => void handleRun()}
                    className="w-full"
                  >
                    <Sparkles className="h-4 w-4" />
                    {running ? "Synthesizing..." : "Generate Solution Blueprint"}
                  </TactileButton>
                  {briefText.trim().length < 20 && files.length === 0 && (
                    <p className="text-[11px] text-center text-zinc-500">
                      Attach a PDF/DOCX or enter at least 20 characters of brief to run analysis.
                    </p>
                  )}
                </div>
              </BentoCard>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 2: OVERVIEW & LIVE 7-SLIDE INTERACTIVE PITCH DECK PREVIEW   */}
          {/* =============================================================== */}
          {tab === "overview" && (
            !bp ? (
              <BentoCard className="p-14 text-center space-y-3">
                <Cpu className="h-8 w-8 text-emerald-600 mx-auto" />
                <h3 className="text-base font-semibold">No blueprint generated yet</h3>
                <p className="text-xs text-zinc-500 max-w-md mx-auto">
                  Go to <strong>1. Sources</strong> to attach a KAK/TOR or run analysis on your brief.
                </p>
                <TactileButton variant="emerald" pill onClick={() => setTab("sources")}>
                  Open Sources
                </TactileButton>
              </BentoCard>
            ) : (
              <div className="space-y-6">
                {/* 4 Visual Bento KPI Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                  <BentoCard className="p-5">
                    <div className="text-xs font-medium text-zinc-500">
                      Net {bp.tco_financials.contract_months}m TCO
                    </div>
                    <div className="mt-2 text-2xl font-bold tabular-nums">
                      {formatMoney(bp.tco_financials.net_contract_tco, bp.currency, true)}
                    </div>
                    <div className="mt-1 text-[11px] text-zinc-500">
                      {bp.tco_financials.within_budget === false
                        ? "Above client ceiling"
                        : "Aligned with commercial target"}
                    </div>
                  </BentoCard>

                  <BentoCard className="p-5">
                    <div className="text-xs font-medium text-zinc-500">
                      Estimated Client ROI
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                      <span className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {bp.tco_financials.client_roi_pct.toFixed(1)}%
                      </span>
                      <span className="rounded-full bg-zinc-900 dark:bg-emerald-500/20 text-white dark:text-emerald-300 px-2 py-0.5 text-[10px] font-semibold">
                        {bp.tco_financials.payback_months || "-"} mo payback
                      </span>
                    </div>
                  </BentoCard>

                  <BentoCard className="p-5">
                    <div className="text-xs font-medium text-zinc-500">
                      Blended Gross Margin
                    </div>
                    <div className="mt-2 text-2xl font-bold tabular-nums">
                      {bp.tco_financials.provider_gross_margin_pct.toFixed(1)}%
                    </div>
                    <div className="mt-1 text-[11px] text-zinc-500 tabular-nums">
                      {formatMoney(bp.tco_financials.provider_gross_margin, bp.currency, true)} profit
                    </div>
                  </BentoCard>

                  <BentoCard className="p-5">
                    <div className="text-xs font-medium text-zinc-500">
                      Guardrail & Grounding
                    </div>
                    <div className="mt-2 text-2xl font-bold tabular-nums">
                      {bp.pii_report.total_redactions} PII
                    </div>
                    <div className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                      {bp.matched_services.length} SKUs · {bp.kb_citations.length} KB Citations
                    </div>
                  </BentoCard>
                </div>

                {/* Live Interactive 7-Slide Pitch Deck Carousel */}
                <BentoCard className="p-6">
                  <LiveSlideDeckPreview
                    blueprint={bp}
                    onDownloadPptx={() => onExport("pptx")}
                    downloading={exportingFmt === "pptx"}
                  />
                </BentoCard>
              </div>
            )
          )}

          {/* =============================================================== */}
          {/* TAB 3: ARCHITECTURE & PROGRESSIVE DISCLOSURE RAG / MATRIX       */}
          {/* =============================================================== */}
          {tab === "architecture" && (
            !bp ? (
              <BentoCard className="p-14 text-center">
                <TactileButton variant="emerald" pill onClick={() => setTab("sources")}>
                  Generate Blueprint First
                </TactileButton>
              </BentoCard>
            ) : (
              <div className="space-y-6">
                <BentoCard className="p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-semibold">Reference Solution Topology</h2>
                    <div className="flex flex-wrap gap-1.5">
                      {bp.compliance_frameworks.slice(0, 4).map((fw) => (
                        <span
                          key={fw}
                          className="rounded-full bg-zinc-100 dark:bg-[#262626] px-2.5 py-0.5 text-[11px] font-medium"
                        >
                          {fw}
                        </span>
                      ))}
                    </div>
                  </div>
                  <MermaidDiagram chart={bp.mermaid_architecture} isDark={isDark} />
                </BentoCard>

                {/* Progressive Disclosure Accordions (Clean 1-line summaries, expand on click!) */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <BentoCard className="overflow-hidden">
                    <div className="px-5 py-4 border-b border-zinc-100 dark:border-[#262626]">
                      <h3 className="text-sm font-semibold">
                        Requirements & Compliance ({bp.requirements.length})
                      </h3>
                      <p className="text-xs text-zinc-500">Click any item to expand details</p>
                    </div>
                    {bp.requirements.map((req) => (
                      <DisclosureRow
                        key={req.req_id}
                        badge={req.req_id}
                        badgeTone={req.priority === "Must-Have" ? "rose" : "amber"}
                        title={req.domain}
                        subtitle={req.summary}
                      >
                        <p>{req.summary}</p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {req.compliance_tags.map((t) => (
                            <span
                              key={t}
                              className="rounded-full bg-zinc-200/70 dark:bg-zinc-800 px-2 py-0.5 text-[10px] font-medium"
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      </DisclosureRow>
                    ))}
                  </BentoCard>

                  <BentoCard className="overflow-hidden">
                    <div className="px-5 py-4 border-b border-zinc-100 dark:border-[#262626]">
                      <h3 className="text-sm font-semibold">
                        Hybrid RAG Citations & ADRs ({bp.matched_services.length + bp.kb_citations.length})
                      </h3>
                      <p className="text-xs text-zinc-500">Grounded service SKUs & uploaded Knowledge Base</p>
                    </div>
                    {bp.kb_citations.map((h) => (
                      <DisclosureRow
                        key={h.chunk_id}
                        badge={`KB · p.${h.page_number}`}
                        badgeTone="emerald"
                        title={h.filename}
                        rightMeta={
                          <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                            RRF {h.hybrid_rrf_score.toFixed(4)}
                          </span>
                        }
                      >
                        {h.snippet}
                      </DisclosureRow>
                    ))}
                    {bp.matched_services.map((s) => (
                      <DisclosureRow
                        key={s.service_id}
                        badge={s.service_id}
                        badgeTone="neutral"
                        title={s.name}
                        subtitle={`Qty ${s.recommended_quantity}x · SLA ${s.sla_uptime_pct}%`}
                        rightMeta={
                          <span className="font-mono text-[11px] text-zinc-500">
                            RRF {s.hybrid_rrf_score.toFixed(4)}
                          </span>
                        }
                      >
                        {s.rationale}
                      </DisclosureRow>
                    ))}
                  </BentoCard>
                </div>

                {/* Risk Register & ADRs Progressive Disclosure */}
                <BentoCard className="overflow-hidden">
                  <div className="px-5 py-4 border-b border-zinc-100 dark:border-[#262626]">
                    <h3 className="text-sm font-semibold">
                      Architecture Decisions & Risk Register
                    </h3>
                  </div>
                  {bp.architecture_decisions.map((a) => (
                    <DisclosureRow
                      key={a.adr_id}
                      badge={a.adr_id}
                      badgeTone="emerald"
                      title={a.title}
                    >
                      <p className="font-medium text-zinc-800 dark:text-zinc-200">{a.decision}</p>
                      <p className="mt-1 text-zinc-500">Trade-off: {a.trade_off}</p>
                    </DisclosureRow>
                  ))}
                  {bp.risk_register.map((r) => (
                    <DisclosureRow
                      key={r.risk_id}
                      badge={r.severity}
                      badgeTone={r.severity === "High" ? "rose" : r.severity === "Medium" ? "amber" : "emerald"}
                      title={`${r.risk_id} · ${r.category}`}
                      subtitle={r.description}
                    >
                      <p>{r.description}</p>
                      <p className="mt-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                        Mitigation: {r.mitigation}
                      </p>
                    </DisclosureRow>
                  ))}
                </BentoCard>
              </div>
            )
          )}

          {/* =============================================================== */}
          {/* TAB 4: TREATMENT-AWARE FINANCIALS & DEAL DESK P&L               */}
          {/* =============================================================== */}
          {tab === "financials" && (
            !bp || !tco ? (
              <BentoCard className="p-14 text-center">
                <TactileButton variant="emerald" pill onClick={() => setTab("sources")}>
                  Generate Blueprint First
                </TactileButton>
              </BentoCard>
            ) : (
              <div className="space-y-6">
                {/* Top Visual Charts Row: Treatment Donut + 3Y Cashflow BarChart */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <BentoCard className="lg:col-span-5 p-6">
                    <h3 className="text-sm font-semibold">
                      Commercial Treatment P&L Mix
                    </h3>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      Connectivity vs Cloud & DC vs ICT Service vs License Software
                    </p>
                    <div className="mt-4 flex items-center gap-4">
                      <div className="h-44 w-44 shrink-0 relative">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie
                              data={tco.treatment_breakdown}
                              dataKey="gross_tco"
                              nameKey="treatment"
                              innerRadius={48}
                              outerRadius={72}
                              paddingAngle={3}
                              stroke="none"
                            >
                              {tco.treatment_breakdown.map((_, idx) => (
                                <Cell key={idx} fill={TREAT_COLORS[idx % TREAT_COLORS.length]} />
                              ))}
                            </Pie>
                            <Tooltip
                              formatter={(val) => formatMoney(Number(val), cur, true)}
                              contentStyle={{
                                backgroundColor: isDark ? "#1C1C1C" : "#FFFFFF",
                                borderColor: isDark ? "#2E2E2E" : "#E5E7EB",
                                borderRadius: "10px",
                                fontSize: "11px",
                              }}
                            />
                          </PieChart>
                        </ResponsiveContainer>
                        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                          <span className="text-sm font-bold tabular-nums">
                            {tco.provider_gross_margin_pct.toFixed(1)}%
                          </span>
                          <span className="text-[10px] text-zinc-400">Blended</span>
                        </div>
                      </div>
                      <div className="flex-1 space-y-2.5 text-xs">
                        {tco.treatment_breakdown.map((tb, i) => (
                          <div key={tb.treatment} className="space-y-0.5">
                            <div className="flex items-center justify-between">
                              <span className="inline-flex items-center gap-1.5 font-medium">
                                <span
                                  className="h-2.5 w-2.5 rounded-full"
                                  style={{ backgroundColor: TREAT_COLORS[i % TREAT_COLORS.length] }}
                                />
                                {tb.treatment}
                              </span>
                              <span className="font-mono font-bold">{tb.share_pct}%</span>
                            </div>
                            <div className="pl-4 flex justify-between text-[11px] text-zinc-500 font-mono">
                              <span>{formatMoney(tb.gross_tco, cur, true)}</span>
                              <span className="text-emerald-600 dark:text-emerald-400">
                                GM {tb.gross_margin_pct.toFixed(0)}%
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </BentoCard>

                  <BentoCard className="lg:col-span-7 p-6 flex flex-col justify-between">
                    <div className="flex items-center justify-between mb-3">
                      <div>
                        <h3 className="text-sm font-semibold">
                          3-Year Client Spend vs Operational Savings ({cur === "IDR" ? "Miliar Rp" : "k USD"})
                        </h3>
                        <p className="text-xs text-zinc-500">
                          Net 3Y Benefit: {formatMoney(tco.contract_client_net_benefit, cur, true)}
                        </p>
                      </div>
                      {simulating ? (
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-600">
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Updating...
                        </span>
                      ) : tcoSavedTick ? (
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Saved
                        </span>
                      ) : null}
                    </div>
                    <div className="h-48 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={cashflowData} barGap={10}>
                          <CartesianGrid strokeDasharray="3 3" stroke={isDark ? "#2A2A2A" : "#E5E7EB"} vertical={false} />
                          <XAxis dataKey="year" tick={{ fill: isDark ? "#A1A1AA" : "#6B7280", fontSize: 11 }} axisLine={false} tickLine={false} />
                          <YAxis tick={{ fill: isDark ? "#A1A1AA" : "#6B7280", fontSize: 11 }} axisLine={false} tickLine={false} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: isDark ? "#1C1C1C" : "#FFFFFF",
                              borderColor: isDark ? "#2E2E2E" : "#E5E7EB",
                              borderRadius: "12px",
                              fontSize: "12px",
                            }}
                          />
                          <Bar dataKey="Spend" fill="#10B981" radius={[6, 6, 0, 0]} />
                          <Bar dataKey="Savings" fill={isDark ? "#3F3F46" : "#18181B"} radius={[6, 6, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </BentoCard>
                </div>

                {/* Deal Levers Bar */}
                <BentoCard className="p-6 grid grid-cols-1 md:grid-cols-4 gap-5 text-xs">
                  <div>
                    <div className="flex justify-between mb-1.5">
                      <span className="text-zinc-500">Discount</span>
                      <span className="font-mono font-bold">{discountPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={30}
                      value={discountPct}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setDiscountPct(v);
                        void recalcTco(
                          tco.line_items.map((l) => ({ service_id: l.service_id, quantity: l.quantity })),
                          v,
                          contractMonths,
                          annualSavings,
                          budgetCap
                        );
                      }}
                      className="w-full accent-emerald-600"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between mb-1.5">
                      <span className="text-zinc-500">Contract Term</span>
                      <span className="font-mono font-bold">{contractMonths} mo</span>
                    </div>
                    <input
                      type="range"
                      min={12}
                      max={60}
                      step={12}
                      value={contractMonths}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setContractMonths(v);
                        void recalcTco(
                          tco.line_items.map((l) => ({ service_id: l.service_id, quantity: l.quantity })),
                          discountPct,
                          v,
                          annualSavings,
                          budgetCap
                        );
                      }}
                      className="w-full accent-emerald-600"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between mb-1.5">
                      <span className="text-zinc-500">Est. Annual Savings</span>
                      <span className="font-mono font-bold">{formatMoney(annualSavings, cur, true)}</span>
                    </div>
                    <input
                      type="range"
                      min={cur === "IDR" ? 500_000_000 : 50_000}
                      max={cur === "IDR" ? 20_000_000_000 : 1_200_000}
                      step={cur === "IDR" ? 250_000_000 : 10_000}
                      value={annualSavings}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setAnnualSavings(v);
                        void recalcTco(
                          tco.line_items.map((l) => ({ service_id: l.service_id, quantity: l.quantity })),
                          discountPct,
                          contractMonths,
                          v,
                          budgetCap
                        );
                      }}
                      className="w-full accent-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-500 mb-1.5">Client Ceiling ({cur})</label>
                    <div className="flex gap-1.5">
                      <input
                        type="number"
                        value={budgetCap}
                        onChange={(e) => setBudgetCap(e.target.value)}
                        className="flex-1 rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-transparent px-2.5 py-1.5 font-mono"
                      />
                      <TactileButton
                        variant="dark"
                        size="sm"
                        onClick={() =>
                          void recalcTco(
                            tco.line_items.map((l) => ({ service_id: l.service_id, quantity: l.quantity })),
                            discountPct,
                            contractMonths,
                            annualSavings,
                            budgetCap
                          )
                        }
                      >
                        Apply
                      </TactileButton>
                    </div>
                  </div>
                </BentoCard>

                {/* Treatment-Badged BOM Table */}
                <BentoCard className="overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-zinc-200 dark:border-[#2A2A2A] bg-zinc-50/70 dark:bg-[#171717] text-[11px] uppercase tracking-wider text-zinc-500">
                        <tr>
                          <th className="px-6 py-3.5 font-semibold">Service SKU</th>
                          <th className="px-4 py-3.5 font-semibold">Treatment / Billing</th>
                          <th className="px-4 py-3.5 font-semibold text-center">Qty</th>
                          <th className="px-4 py-3.5 font-semibold text-right">Term TCO</th>
                          <th className="px-6 py-3.5 font-semibold text-right">Margin</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 dark:divide-[#262626]">
                        {tco.line_items.map((li) => (
                          <tr key={li.service_id}>
                            <td className="px-6 py-4">
                              <div className="font-semibold text-sm">{li.name}</div>
                              <div className="font-mono text-[11px] text-zinc-400">
                                {li.service_id} · {li.unit}
                              </div>
                            </td>
                            <td className="px-4 py-4">
                              <span className="rounded-full bg-zinc-100 dark:bg-[#262626] px-2.5 py-0.5 text-[10px] font-semibold">
                                {li.treatment}
                              </span>
                              <span className="ml-2 font-mono text-[10px] text-zinc-500">
                                {li.billing_model}
                              </span>
                            </td>
                            <td className="px-4 py-4 text-center">
                              <div className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-[#2E2E2E] px-1.5 py-1">
                                <button
                                  type="button"
                                  onClick={() => adjustSkuQty(li.service_id, -1)}
                                  className="p-0.5 hover:text-emerald-600 cursor-pointer"
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </button>
                                <span className="w-7 text-center font-mono font-bold tabular-nums">
                                  {li.quantity}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => adjustSkuQty(li.service_id, 1)}
                                  className="p-0.5 hover:text-emerald-600 cursor-pointer"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                            <td className="px-4 py-4 text-right font-mono font-bold tabular-nums">
                              {formatMoney(li.contract_tco, cur, true)}
                            </td>
                            <td className="px-6 py-4 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                              {li.gross_margin_pct.toFixed(1)}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </BentoCard>
              </div>
            )
          )}

          {/* =============================================================== */}
          {/* TAB 5: EXECUTIVE DELIVERABLES EXPORT HUB                        */}
          {/* =============================================================== */}
          {tab === "export" && (
            !bp ? (
              <BentoCard className="p-14 text-center">
                <TactileButton variant="emerald" pill onClick={() => setTab("sources")}>
                  Generate Blueprint First
                </TactileButton>
              </BentoCard>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {[
                  {
                    fmt: "pptx" as const,
                    title: "Executive Pitch Deck (.pptx)",
                    desc: "7-slide editable 16:9 PowerPoint presentation with native Cashflow Chart, KPI cards, and presenter speaker notes.",
                    icon: Presentation,
                    accent: "text-emerald-600 dark:text-emerald-400",
                    primary: true,
                  },
                  {
                    fmt: "pdf" as const,
                    title: "Boardroom Proposal (.pdf)",
                    desc: "Formal A4 executive proposal ready for client submission, complete with compliance matrix and Rupiah BOM.",
                    icon: FileText,
                    accent: "text-rose-600 dark:text-rose-400",
                    primary: false,
                  },
                  {
                    fmt: "xlsx" as const,
                    title: "Deal Desk BOM & TCO (.xlsx)",
                    desc: "Editable Excel workbook with live =SUM() formulas, unit sizing, discount tier, and requirements register.",
                    icon: FileSpreadsheet,
                    accent: "text-sky-600 dark:text-sky-400",
                    primary: false,
                  },
                  {
                    fmt: "markdown" as const,
                    title: "Technical Architecture Spec (.md)",
                    desc: "Clean GitHub-flavored Markdown containing raw Mermaid topology, ADRs, and full citation trail.",
                    icon: Layers,
                    accent: "text-zinc-600 dark:text-zinc-300",
                    primary: false,
                  },
                ].map((card) => {
                  const Icon = card.icon;
                  return (
                    <BentoCard key={card.fmt} className="p-6 flex flex-col justify-between gap-5">
                      <div className="flex items-start gap-4">
                        <div className="h-12 w-12 rounded-2xl bg-zinc-100 dark:bg-[#262626] flex items-center justify-center shrink-0">
                          <Icon className={`h-6 w-6 ${card.accent}`} />
                        </div>
                        <div>
                          <h3 className="text-base font-semibold">{card.title}</h3>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                            {card.desc}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center justify-between pt-3 border-t border-zinc-100 dark:border-[#262626]">
                        <span className="inline-flex items-center gap-1 text-[11px] font-mono text-zinc-500">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                          {bp.output_language.toUpperCase()} · {bp.currency}
                        </span>
                        <TactileButton
                          variant={card.primary ? "emerald" : "dark"}
                          pill
                          disabled={exportingFmt !== null}
                          onClick={() => onExport(card.fmt)}
                        >
                          <Download className="h-3.5 w-3.5" />
                          {exportingFmt === card.fmt ? "Preparing..." : `Download .${card.fmt === "markdown" ? "md" : card.fmt}`}
                        </TactileButton>
                      </div>
                    </BentoCard>
                  );
                })}
              </div>
            )
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
