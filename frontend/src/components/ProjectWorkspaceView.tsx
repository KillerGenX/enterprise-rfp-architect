"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Download,
  Check,
  RefreshCw,
  Loader2,
  SlidersHorizontal,
  Upload,
  StickyNote,
  Trash2,
  Copy,
  RotateCcw,
  Plus,
  ShieldCheck,
  HelpCircle,
  FileSpreadsheet,
} from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, Tooltip, Cell } from "recharts";
import type {
  CurrencyCode,
  ExecutionMode,
  OutputLanguage,
  ProjectRecord,
  SuiteSyncData,
} from "@/lib/types";
import { api, companyMonogram, downloadFile, formatMoney, type StreamProgressEvent } from "@/lib/api";
import LiveProposalDeckPreview from "./LiveProposalDeckPreview";
import { MermaidDiagram } from "./MermaidDiagram";

interface ProjectWorkspaceViewProps {
  project: ProjectRecord;
  catalogSkus?: SuiteSyncData["rate_card"];
  token: string | null;
  isDemo?: boolean;
  isDark?: boolean;
  hasByokKey?: boolean;
  activeModelLabel?: string;
  onOpenVault?: () => void;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  notify: (type: "success" | "error" | "info", msg: string) => void;
}

type WorkspaceTab = "overview" | "deck" | "compliance" | "aanwijzing";
type BottomTab = "plan" | "requirements";

interface BoqBuilderRow {
  uid: string;
  treatment: string;
  solution_name: string;
  matched_sku: string;
  pricing_source: "catalog" | "ai_estimate";
  billing_model: string;
  unit_count: number;
  unit_label: string;
  otcM: number;
  mrcM: number;
  marginPct: number;
  sizing_assumption: string;
  rationale: string;
}

const BAR_COLORS = ["#10B981", "#2563EB", "#4F46E5", "#F59E0B", "#0D9488", "#E11D48"];
const TREATMENT_OPTIONS = ["Connectivity", "Cloud & DC", "ICT Service", "License Software", "Hardware / CPE"];
const BILLING_OPTIONS = ["OTC+MRC", "MRC (OpEx)", "ARC", "One-Time", "Man-Day"];
const DURATION_PRESETS = [
  { label: "1 Yr", months: 12 },
  { label: "2 Yr", months: 24 },
  { label: "3 Yr", months: 36 },
  { label: "4 Yr", months: 48 },
  { label: "5 Yr", months: 60 },
];
const STREAM_STEPS: Array<{ id: string; label: string }> = [
  { id: "intake", label: "Sources" },
  { id: "extractor", label: "Agent 1 · Extract" },
  { id: "architect", label: "Agent 2 · Architect & BoQ" },
  { id: "redteam", label: "Agent 3 · Red-Team & Aanwijzing" },
  { id: "deck", label: "Agent 4 · Deck" },
];

function buildInitialRows(project: ProjectRecord): BoqBuilderRow[] {
  const items = project.analysis?.boq_items || [];
  return items.map((b, idx) => ({
    uid: `${project.analysis?.run_id || "r"}-${idx}-${b.matched_sku}`,
    treatment: TREATMENT_OPTIONS.includes(b.treatment) ? b.treatment : "ICT Service",
    solution_name: b.solution_name,
    matched_sku: b.matched_sku || `SKU-${idx + 1}`,
    pricing_source: b.pricing_source === "catalog" ? "catalog" : "ai_estimate",
    billing_model: BILLING_OPTIONS.includes(b.billing_model) ? b.billing_model : "OTC+MRC",
    unit_count: b.unit_count > 0 ? b.unit_count : 1,
    unit_label: b.unit_label || "Unit",
    otcM: Math.round(((b.unit_otc_idr || 0) / 1_000_000) * 10) / 10,
    mrcM: Math.round(((b.unit_monthly_idr || 0) / 1_000_000) * 10) / 10,
    marginPct: Math.round((b.gross_margin_pct ?? (1 - (b.delivery_cost_ratio ?? 0.58)) * 100) * 10) / 10,
    sizing_assumption: b.sizing_assumption || "",
    rationale: b.rationale || "",
  }));
}

function bidPill(rec?: string): { bg: string; fg: string; label: string } {
  if (rec === "Strong Bid") return { bg: "var(--status-ok-bg)", fg: "var(--status-ok)", label: "Strong Bid" };
  if (rec === "Conditional Bid") return { bg: "var(--status-warn-bg)", fg: "var(--status-warn)", label: "Conditional Bid" };
  if (rec === "Clarify First") return { bg: "var(--status-danger-bg)", fg: "var(--status-danger)", label: "Clarify First" };
  return { bg: "var(--bg-subtle)", fg: "var(--text-muted)", label: "Draft" };
}

function marginPill(status: string): { backgroundColor: string; color: string } {
  if (status === "Healthy") return { backgroundColor: "var(--status-ok-bg)", color: "var(--status-ok)" };
  if (status === "Tight") return { backgroundColor: "var(--status-warn-bg)", color: "var(--status-warn)" };
  return { backgroundColor: "var(--status-danger-bg)", color: "var(--status-danger)" };
}

function scoreColor(score: number): string {
  if (score >= 78) return "#10B981";
  if (score >= 62) return "#F59E0B";
  return "#E11D48";
}

export default function ProjectWorkspaceView({
  project,
  catalogSkus = [],
  token,
  isDemo = false,
  isDark = false,
  hasByokKey = false,
  activeModelLabel,
  onOpenVault,
  onBack,
  onRefresh,
  notify,
}: ProjectWorkspaceViewProps) {
  const analysis = project.analysis;
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("overview");
  const [bottomTab, setBottomTab] = useState<BottomTab>("plan");
  const [compFilter, setCompFilter] = useState<"all" | "mandatory" | "gaps">("all");
  const [showFullBrief, setShowFullBrief] = useState(false);

  const execMode: ExecutionMode = isDemo ? "free_python" : "live_byok";
  const [lang, setLang] = useState<OutputLanguage>(project.output_language || "id");
  const [currency, setCurrency] = useState<CurrencyCode>(project.currency || "IDR");

  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [runElapsed, setRunElapsed] = useState(0);
  const [runStepStates, setRunStepStates] = useState<Record<string, "running" | "done">>({});
  const [runLiveLogs, setRunLiveLogs] = useState<Array<{ msg: string; detail?: string; sec?: number }>>([]);

  const [contractMonths, setContractMonths] = useState<number>(analysis?.contract_months || 36);
  const [discountPct, setDiscountPct] = useState<number>(analysis?.discount_pct || 0);
  const [builderRows, setBuilderRows] = useState<BoqBuilderRow[]>(() => buildInitialRows(project));
  const [builderDirty, setBuilderDirty] = useState(false);
  const [catalogPickerOpen, setCatalogPickerOpen] = useState(false);
  const [savingBoq, setSavingBoq] = useState(false);

  const [architectNote, setArchitectNote] = useState("");
  const [noteTitle, setNoteTitle] = useState("Email / Field Note");
  const [noteBody, setNoteBody] = useState("");
  const [ingesting, setIngesting] = useState(false);
  const [copiedAwz, setCopiedAwz] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setContractMonths(project.analysis?.contract_months || 36);
    setDiscountPct(project.analysis?.discount_pct || 0);
    setBuilderRows(buildInitialRows(project));
    setBuilderDirty(false);
    setCatalogPickerOpen(false);
  }, [project.id, project.analysis?.run_id, project.analysis?.updated_at]);

  useEffect(() => {
    if (!running) return;
    const t0 = Date.now();
    const timer = setInterval(() => {
      setRunElapsed(Math.round((Date.now() - t0) / 100) / 10);
    }, 500);
    return () => clearInterval(timer);
  }, [running]);

  const boqPreview = useMemo(() => {
    if (!analysis) return null;
    const effMonths = Math.max(1, Math.min(120, Math.round(contractMonths || 36)));
    const effDisc = Math.max(0, Math.min(45, Number(discountPct) || 0));

    let totalOtc = 0;
    let totalMrc = 0;
    let grossTco = 0;
    let totalCost = 0;

    const rows = builderRows.map((row) => {
      const units = Math.max(0.5, Number(row.unit_count) || 1);
      const isOneTime =
        row.billing_model.toLowerCase().includes("one-time") || row.billing_model.toLowerCase().includes("man-day");
      const effOtcIdr = Math.max(0, (Number(row.otcM) || 0) * 1_000_000);
      const effMrcIdr = isOneTime ? 0 : Math.max(0, (Number(row.mrcM) || 0) * 1_000_000);
      const lineIdr = Math.max(1_000_000, Math.round((effOtcIdr + effMrcIdr * effMonths) * units / 100_000) * 100_000);
      const clampedMargin = Math.max(5, Math.min(90, Number(row.marginPct) || 38));
      const costRatio = Math.max(0.05, Math.min(0.95, 1 - clampedMargin / 100));

      totalOtc += effOtcIdr * units;
      totalMrc += effMrcIdr * units;
      grossTco += lineIdr;
      totalCost += lineIdr * costRatio;

      return { ...row, units, effOtcIdr, effMrcIdr, costRatio, lineIdr };
    });

    const discountIdr = Math.round((grossTco * (effDisc / 100)) / 100_000) * 100_000;
    const netTcoIdr = Math.max(1_000_000, grossTco - discountIdr);
    const blendedMargin = Math.round(((netTcoIdr - totalCost) / Math.max(1, netTcoIdr)) * 1000) / 10;
    const guardrail = blendedMargin >= 30 ? "Healthy" : blendedMargin >= 18 ? "Tight" : "Approval Needed";
    const durationShortId = effMonths % 12 === 0 ? `${effMonths / 12} Tahun` : `${effMonths} Bln`;
    const durationLabel = effMonths % 12 === 0 ? `${effMonths / 12}-year` : `${effMonths}-month`;

    const chartData = rows.map((r, i) => ({
      name: r.solution_name.trim().split(/\s+/).slice(0, 2).join(" ") || `Item ${i + 1}`,
      value: currency === "IDR" ? Number((r.lineIdr / 1_000_000_000).toFixed(2)) : Number((r.lineIdr / 16_000 / 1_000).toFixed(1)),
    }));

    return {
      rows,
      effMonths,
      effDisc,
      durationShortId,
      durationLabel,
      totalOtc,
      totalMrc,
      grossTco,
      discountIdr,
      netTcoIdr,
      blendedMargin,
      guardrail,
      chartData,
    };
  }, [analysis, builderRows, contractMonths, discountPct, currency]);

  const updateRow = (uid: string, patch: Partial<BoqBuilderRow>) => {
    setBuilderRows((prev) => prev.map((r) => (r.uid === uid ? { ...r, ...patch } : r)));
    setBuilderDirty(true);
  };

  const removeRow = (uid: string) => {
    setBuilderRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.uid !== uid)));
    setBuilderDirty(true);
  };

  const addCatalogSku = (sku: SuiteSyncData["rate_card"][number]) => {
    setBuilderRows((prev) => [
      ...prev,
      {
        uid: `cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        treatment: TREATMENT_OPTIONS.includes(sku.treatment) ? sku.treatment : "ICT Service",
        solution_name: sku.name,
        matched_sku: sku.service_id,
        pricing_source: "catalog",
        billing_model: BILLING_OPTIONS.includes(sku.billing_model) ? sku.billing_model : "OTC+MRC",
        unit_count: 1,
        unit_label: sku.uom || "Unit",
        otcM: Math.round(((sku.otc_idr || 0) / 1_000_000) * 10) / 10,
        mrcM: Math.round(((sku.mrc_idr || 0) / 1_000_000) * 10) / 10,
        marginPct: sku.margin_pct || 38,
        sizing_assumption: `Dari Katalog (${sku.service_id}) · ${sku.uom || "Unit"}`,
        rationale: sku.notes || "Ditambahkan dari Katalog Produk & Pricing perusahaan.",
      },
    ]);
    setCatalogPickerOpen(false);
    setBuilderDirty(true);
  };

  const addCustomRow = () => {
    const n = builderRows.length + 1;
    setBuilderRows((prev) => [
      ...prev,
      {
        uid: `custom-${Date.now()}-${n}`,
        treatment: "ICT Service",
        solution_name: `Custom BoQ Item #${n}`,
        matched_sku: `CUSTOM-0${n}`,
        pricing_source: "ai_estimate",
        billing_model: "OTC+MRC",
        unit_count: 1,
        unit_label: "Paket",
        otcM: 50,
        mrcM: 15,
        marginPct: 38,
        sizing_assumption: "Item kustom ditambahkan oleh Solution Architect",
        rationale: "Menjawab kebutuhan spesifik KAK/TOR klien.",
      },
    ]);
    setBuilderDirty(true);
  };

  const handleRunAnalysis = async (customNote = "") => {
    setRunning(true);
    setRunError(null);
    setRunElapsed(0);
    setRunStepStates({ intake: "running" });
    setRunLiveLogs([{ msg: `Memulai analisis multi-agent RFP untuk ${project.title}...`, sec: 0 }]);
    try {
      const res = await api.analyzeProjectStream(
        project.id,
        {
          execution_mode: execMode,
          output_language: lang,
          currency,
          contract_months: contractMonths,
          discount_pct: discountPct,
          architect_note: customNote.trim() || undefined,
        },
        token,
        (evt: StreamProgressEvent) => {
          if (evt.elapsed_s !== undefined) setRunElapsed(evt.elapsed_s);
          if (evt.type === "progress" && evt.step) {
            setRunStepStates((prev) => ({
              ...prev,
              [evt.step!]: evt.status === "done" ? "done" : "running",
            }));
            if (evt.message) {
              setRunLiveLogs((prev) => [...prev.slice(-6), { msg: evt.message || "", detail: evt.detail, sec: evt.elapsed_s }]);
            }
          }
        },
      );
      if (customNote) setArchitectNote("");
      await onRefresh();
      notify("success", `Analysis v${res.analysis.version} ready (${res.analysis.llm_provider_used} · Readiness ${res.analysis.bid_readiness_score}/100).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Analysis failed";
      setRunError(msg);
      notify("error", msg);
    } finally {
      setRunning(false);
    }
  };

  const handleSaveBoq = async () => {
    if (!analysis || !boqPreview || builderRows.length === 0) return;
    setSavingBoq(true);
    try {
      await api.saveBoqBuilder(
        project.id,
        {
          contract_months: boqPreview.effMonths,
          discount_pct: boqPreview.effDisc,
          items: boqPreview.rows.map((r) => ({
            treatment: r.treatment,
            solution_name: r.solution_name.trim() || r.treatment,
            matched_sku: r.matched_sku.trim() || "CUSTOM",
            pricing_source: r.pricing_source,
            billing_model: r.billing_model,
            unit_count: r.units,
            unit_label: r.unit_label.trim() || "Unit",
            unit_otc_idr: r.effOtcIdr,
            unit_monthly_idr: r.effMrcIdr,
            delivery_cost_ratio: r.costRatio,
            sizing_assumption: r.sizing_assumption,
            rationale: r.rationale,
          })),
        },
        token,
      );
      await onRefresh();
      setBuilderDirty(false);
      notify("success", `BoQ (${boqPreview.durationShortId}, Diskon ${boqPreview.effDisc}%) tersimpan ke Slides, PDF, Excel, & AI Memory.`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Save BoQ failed");
    } finally {
      setSavingBoq(false);
    }
  };

  const handleUploadSources = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setIngesting(true);
    try {
      const res = await api.uploadProjectSources(project.id, Array.from(fileList), token);
      await onRefresh();
      notify("success", `Uploaded ${res.files_processed.join(", ")}. Click Re-run to update analysis.`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Upload failed");
    } finally {
      setIngesting(false);
      if (uploadRef.current) uploadRef.current.value = "";
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (noteBody.trim().length < 10) {
      notify("error", "Enter at least 10 characters.");
      return;
    }
    setIngesting(true);
    try {
      await api.addProjectNote(project.id, noteTitle.trim() || "Scope Note", noteBody.trim(), token);
      setNoteBody("");
      await onRefresh();
      notify("success", "Note saved to project brief & AI Memory.");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Failed to save note");
    } finally {
      setIngesting(false);
    }
  };

  const handleCopyAanwijzing = async () => {
    if (!analysis?.aanwijzing_questions?.length) return;
    const text = analysis.aanwijzing_questions
      .map(
        (q, i) =>
          `${i + 1}. [${q.severity}] ${q.topic}\n   Pertanyaan: ${q.question_text}\n   Risiko: ${q.risk_reason}\n   Asumsi Pengaman: ${q.default_assumption}`,
      )
      .join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAwz(true);
      notify("success", "Daftar Pertanyaan Aanwijzing disalin ke clipboard.");
      setTimeout(() => setCopiedAwz(false), 1800);
    } catch {
      notify("error", "Clipboard unavailable.");
    }
  };

  const handleExport = async (fmt: "pdf" | "pptx" | "xlsx") => {
    try {
      const safe = (project.client_label || project.title).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 36);
      await downloadFile(`/api/v1/projects/${project.id}/export/${fmt}`, `RFP_${safe}.${fmt}`, token);
      notify("success", `Downloaded ${fmt.toUpperCase()} deliverable.`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Export failed");
    }
  };

  const bp = bidPill(analysis?.bid_recommendation);
  const score = analysis?.bid_readiness_score ?? 0;
  const rR = 36;
  const rC = 2 * Math.PI * rR;
  const rOff = rC * (1 - score / 100);

  const filteredCompliance = (analysis?.compliance_matrix || []).filter((c) => {
    if (compFilter === "mandatory") return c.mandatory_level === "Mandatory (Gugur)";
    if (compFilter === "gaps") return c.status === "Partial" || c.status === "Gap";
    return true;
  });

  const tabs: Array<{ id: WorkspaceTab; label: string; count?: number }> = [
    { id: "overview", label: "Overview & BoQ" },
    { id: "deck", label: "Proposal Deck", count: analysis?.slides?.length },
    { id: "compliance", label: "Compliance & Arch", count: analysis?.compliance_matrix?.length },
    { id: "aanwijzing", label: "Aanwijzing & Sources", count: analysis?.aanwijzing_questions?.length },
  ];

  return (
    <div className="min-h-[calc(100vh-56px)]">
      {/* Crisp Sticky Workspace Header */}
      <div className="sticky top-14 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-6 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
          </button>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] font-mono text-[12px] font-semibold text-[var(--accent-strong)]">
            {companyMonogram(project.client_label || project.title)}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-[15.5px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                {project.title}
              </h1>
              <span
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                style={{ backgroundColor: bp.bg, color: bp.fg }}
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: bp.fg }} />
                {bp.label}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-muted)]">
              <span className="truncate">{project.client_label || analysis?.detected_industry || "Enterprise RFP"}</span>
              {analysis && (
                <span className="rounded-full bg-[var(--status-ok-bg)] px-2 py-0.5 font-mono text-[10.5px] font-medium text-[var(--status-ok)]">
                  {analysis.llm_provider_used}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isDemo ? (
            <span className="hidden h-8 items-center rounded-lg bg-[var(--bg-subtle)] px-2.5 font-mono text-[11px] text-[var(--text-muted)] sm:inline-flex">
              Demo
            </span>
          ) : hasByokKey ? (
            <span className="hidden h-8 items-center gap-1.5 rounded-lg bg-[var(--status-ok-bg)] px-2.5 font-mono text-[11px] font-medium text-[var(--status-ok)] sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-ok)]" />
              {activeModelLabel || "Live AI"}
            </span>
          ) : (
            <button
              type="button"
              onClick={onOpenVault}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--status-warn-bg)] px-2.5 text-[11.5px] font-medium text-[var(--status-warn)]"
            >
              Add API Key
            </button>
          )}

          <select
            value={lang}
            onChange={(e) => setLang(e.target.value as OutputLanguage)}
            className="hidden h-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-app)] px-2 text-[12px] md:block"
          >
            <option value="id">ID</option>
            <option value="en">EN</option>
          </select>

          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
            className="hidden h-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-app)] px-2 text-[12px] md:block"
          >
            <option value="IDR">IDR</option>
            <option value="USD">USD</option>
          </select>

          <button
            type="button"
            onClick={() => handleRunAnalysis("")}
            disabled={running}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            {analysis ? "Re-run" : "Run"}
          </button>

          {analysis && (
            <>
              <button
                type="button"
                onClick={() => handleExport("pdf")}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
              >
                <Download className="h-3.5 w-3.5" />
                PDF
              </button>
              <button
                type="button"
                onClick={() => handleExport("pptx")}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
              >
                <Download className="h-3.5 w-3.5" />
                PPTX
              </button>
              <button
                type="button"
                onClick={() => handleExport("xlsx")}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#10B981] px-3 text-[12px] font-medium text-white shadow-xs hover:bg-[#059669]"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Excel BoQ
              </button>
            </>
          )}
        </div>
      </div>

      {/* Real-Time SSE Progress Banner */}
      {running && (
        <div className="mx-auto max-w-[1380px] px-6 pt-5">
          <div className="surface-card space-y-3 border-[#10B981]/30 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-4">
                {STREAM_STEPS.map((st) => {
                  const state = runStepStates[st.id];
                  const done = state === "done";
                  const active = state === "running";
                  return (
                    <div
                      key={st.id}
                      className={`flex items-center gap-1.5 text-[12px] ${
                        done ? "font-medium text-[var(--status-ok)]" : active ? "font-semibold text-[var(--text-primary)]" : "text-[var(--text-muted)]"
                      }`}
                    >
                      {done ? (
                        <Check className="h-3.5 w-3.5" strokeWidth={2.2} />
                      ) : active ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#10B981]" />
                      ) : (
                        <span className="h-1.5 w-1.5 rounded-full bg-[var(--border-strong)]" />
                      )}
                      <span>{st.label}</span>
                    </div>
                  );
                })}
              </div>
              <span className="tabular-nums rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                {runElapsed.toFixed(1)}s live
              </span>
            </div>
            <div className="space-y-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-app)] px-3 py-2 font-mono text-[11.5px]">
              {runLiveLogs.slice(-4).map((l, i) => (
                <div key={i} className="flex items-start justify-between gap-3">
                  <span className="text-[var(--text-secondary)]">
                    <span className="text-[var(--accent-strong)]">›</span> {l.msg}
                    {l.detail ? <span className="text-[var(--text-muted)]"> — {l.detail}</span> : null}
                  </span>
                  {l.sec !== undefined && <span className="shrink-0 tabular-nums text-[var(--text-muted)]">{l.sec.toFixed(1)}s</span>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {runError && !running && (
        <div className="mx-auto max-w-[1380px] px-6 pt-4">
          <div className="flex items-start justify-between gap-3 rounded-xl border border-rose-300/60 bg-rose-50 px-4 py-3 text-[12.5px] text-rose-900 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
            <div>
              <strong>Live AI Analysis gagal:</strong> {runError}
            </div>
            <button type="button" onClick={() => setRunError(null)} className="shrink-0 text-[12px] font-medium underline">
              Tutup
            </button>
          </div>
        </div>
      )}

      {/* Main 2-Column Split */}
      <div className="mx-auto grid max-w-[1380px] grid-cols-1 gap-6 px-6 py-6 lg:grid-cols-12">
        {/* LEFT MAIN COLUMN (8 cols) */}
        <div className="min-w-0 space-y-5 lg:col-span-8">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-1 shadow-2xs">
            {tabs.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[13px] font-medium transition-all ${
                    active ? "bg-[#10B981] text-white shadow-xs" : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  <span>{t.label}</span>
                  {t.count !== undefined && (
                    <span
                      className={`tabular-nums rounded-full px-1.5 py-0.5 font-mono text-[11px] ${
                        active ? "bg-white/20 text-white" : "bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                      }`}
                    >
                      {t.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {!analysis && activeTab !== "aanwijzing" && (
            <div className="surface-card px-6 py-14 text-center">
              <div className="text-[15px] font-semibold">No RFP analysis yet</div>
              <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                Run multi-agent analysis to extract mandatory clauses, compliance matrix, Aanwijzing Q&amp;A, BoQ pricing, and an 8-slide proposal deck.
              </p>
              <button
                type="button"
                onClick={() => handleRunAnalysis("")}
                disabled={running}
                className="mt-4 inline-flex h-9 items-center gap-2 rounded-lg bg-[#10B981] px-4 text-[13px] font-medium text-white hover:bg-[#059669]"
              >
                {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                Run RFP Analysis
              </button>
            </div>
          )}

          {/* TAB 1: OVERVIEW & FLEXIBLE COMMERCIAL BOQ BUILDER */}
          {activeTab === "overview" && analysis && boqPreview && (
            <div className="space-y-5">
              {/* Visual Hero Row */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
                <div className="surface-card flex flex-col justify-between p-5 md:col-span-7">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="text-[12.5px] font-medium text-[var(--text-muted)]">
                        Net {boqPreview.durationLabel} contract value
                      </div>
                      <div className="mt-1 tabular-nums text-[28px] font-semibold leading-tight tracking-[-0.03em] text-[var(--accent-strong)]">
                        {formatMoney(boqPreview.netTcoIdr, currency)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[12.5px] font-medium text-[var(--text-muted)]">Blended Gross Margin</div>
                      <div className="mt-1 flex items-center justify-end gap-2">
                        <span className="tabular-nums text-[20px] font-semibold">{boqPreview.blendedMargin.toFixed(1)}%</span>
                        <span
                          className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                          style={marginPill(boqPreview.guardrail)}
                        >
                          {boqPreview.guardrail}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="mt-4 flex items-center justify-between text-[12px] text-[var(--text-muted)]">
                    <span>
                      Gross {formatMoney(boqPreview.grossTco, currency)} · Discount {boqPreview.effDisc}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowFullBrief((v) => !v)}
                      className="font-medium text-[var(--accent-strong)] hover:underline"
                    >
                      {showFullBrief ? "Hide summary" : "Read executive summary"}
                    </button>
                  </div>
                  {showFullBrief && (
                    <p className="mt-3 border-t border-[var(--border-hairline)] pt-3 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                      {analysis.executive_summary}
                    </p>
                  )}
                </div>

                {/* Bid Readiness Radial Gauge */}
                <div className="surface-card flex flex-col justify-between p-5 md:col-span-5">
                  <div className="flex items-center justify-between">
                    <span className="text-[12.5px] font-medium text-[var(--text-muted)]">Bid Readiness</span>
                    <span className="text-[12px] font-medium" style={{ color: bp.fg }}>
                      {analysis.bid_recommendation}
                    </span>
                  </div>
                  <div className="mt-3 flex items-center gap-4">
                    <div className="relative flex h-[90px] w-[90px] shrink-0 items-center justify-center">
                      <svg width="90" height="90" viewBox="0 0 90 90" className="-rotate-90">
                        <circle cx="45" cy="45" r={rR} fill="none" stroke="var(--bg-subtle)" strokeWidth="8" />
                        <circle
                          cx="45"
                          cy="45"
                          r={rR}
                          fill="none"
                          stroke={scoreColor(score)}
                          strokeWidth="8"
                          strokeLinecap="round"
                          strokeDasharray={rC}
                          strokeDashoffset={rOff}
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center">
                        <span className="tabular-nums text-[20px] font-semibold leading-none">{score}</span>
                        <span className="text-[10.5px] text-[var(--text-muted)]">/100</span>
                      </div>
                    </div>
                    <div className="space-y-1.5 text-[12px] text-[var(--text-secondary)]">
                      <div>
                        Compliance:{" "}
                        <strong className="text-[var(--text-primary)]">
                          {analysis.compliance_matrix.filter((c) => c.status === "Comply").length}/{analysis.compliance_matrix.length}
                        </strong>{" "}
                        Comply
                      </div>
                      <div>
                        Aanwijzing:{" "}
                        <strong className="text-[var(--text-primary)]">{analysis.aanwijzing_questions.length}</strong>{" "}
                        clarifications
                      </div>
                      <div>
                        PII Masked: <strong className="text-[var(--text-primary)]">{analysis.pii_redacted_count}</strong>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {analysis.memory_sources_used.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2.5 text-[11.5px]">
                  <span className="font-medium text-[var(--text-muted)]">AI grounded in:</span>
                  {analysis.memory_sources_used.map((src) => (
                    <span key={src} className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[var(--text-secondary)]">
                      {src}
                    </span>
                  ))}
                </div>
              )}

              {/* FLEXIBLE COMMERCIAL BOQ & DEAL DESK BUILDER */}
              <div className="surface-card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <SlidersHorizontal className="h-4 w-4 text-[var(--accent-strong)]" />
                    <h2 className="text-[14px] font-semibold">Commercial BoQ &amp; Deal Desk Builder</h2>
                    <span className="text-[12px] text-[var(--text-muted)]">
                      {boqPreview.rows.length} item · {boqPreview.effMonths} bln
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <div className="inline-flex items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-app)] p-0.5">
                      {DURATION_PRESETS.map((p) => {
                        const active = boqPreview.effMonths === p.months;
                        return (
                          <button
                            key={p.months}
                            type="button"
                            onClick={() => {
                              setContractMonths(p.months);
                              setBuilderDirty(true);
                            }}
                            className={`rounded-md px-2 py-1 font-mono text-[11px] font-medium ${
                              active ? "bg-[#10B981] text-white" : "text-[var(--text-secondary)]"
                            }`}
                          >
                            {p.label}
                          </button>
                        );
                      })}
                    </div>
                    <label className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-app)] px-2 py-1 font-mono text-[11px] text-[var(--text-muted)]">
                      <input
                        type="number"
                        min={1}
                        max={120}
                        value={contractMonths}
                        onChange={(e) => {
                          setContractMonths(Math.max(1, Math.min(120, Number(e.target.value) || 12)));
                          setBuilderDirty(true);
                        }}
                        className="w-9 bg-transparent text-right text-[11.5px] font-medium text-[var(--text-primary)]"
                      />
                      <span>bln</span>
                    </label>
                    <label className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-app)] px-2 py-1 font-mono text-[11px] text-[var(--text-muted)]">
                      <span>Disc</span>
                      <input
                        type="number"
                        min={0}
                        max={45}
                        step={0.5}
                        value={discountPct}
                        onChange={(e) => {
                          setDiscountPct(Math.max(0, Math.min(45, Number(e.target.value) || 0)));
                          setBuilderDirty(true);
                        }}
                        className="w-10 bg-transparent text-right text-[11.5px] font-medium text-[var(--text-primary)]"
                      />
                      <span>%</span>
                    </label>
                  </div>
                </div>

                {/* Action Bar: Add from Catalog / Add Custom / Save BoQ */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-app)]/50 px-5 py-2.5">
                  <div className="relative flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCatalogPickerOpen((v) => !v)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium hover:border-[var(--accent)]"
                    >
                      <Plus className="h-3.5 w-3.5 text-[var(--accent-strong)]" />
                      From Catalog ({catalogSkus.length})
                    </button>
                    <button
                      type="button"
                      onClick={addCustomRow}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Custom Item
                    </button>

                    {catalogPickerOpen && (
                      <div className="absolute left-0 top-10 z-20 w-[340px] max-w-[85vw] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2 shadow-lg">
                        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-2 pb-1.5 text-[11.5px] font-medium text-[var(--text-muted)]">
                          <span>Pilih SKU dari My Company Catalog</span>
                          <button type="button" onClick={() => setCatalogPickerOpen(false)}>Close</button>
                        </div>
                        {catalogSkus.length === 0 ? (
                          <div className="px-2 py-4 text-center text-[12px] text-[var(--text-muted)]">
                            Belum ada SKU. Import pricelist di menu <strong>My Company</strong> terlebih dahulu.
                          </div>
                        ) : (
                          <div className="mt-1 max-h-[240px] space-y-1 overflow-y-auto">
                            {catalogSkus.map((sku) => (
                              <button
                                key={sku.service_id}
                                type="button"
                                onClick={() => addCatalogSku(sku)}
                                className="flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-[var(--bg-subtle)]"
                              >
                                <div className="min-w-0">
                                  <div className="truncate text-[12.5px] font-medium">{sku.name}</div>
                                  <div className="font-mono text-[10.5px] text-[var(--text-muted)]">
                                    {sku.treatment} · {sku.service_id}
                                  </div>
                                </div>
                                <div className="shrink-0 text-right font-mono text-[11px] text-[var(--accent-strong)]">
                                  <div>OTC {(sku.otc_idr / 1e6).toFixed(0)}Jt</div>
                                  <div>MRC {(sku.mrc_idr / 1e6).toFixed(1)}Jt</div>
                                </div>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {builderDirty && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setContractMonths(analysis.contract_months);
                          setDiscountPct(analysis.discount_pct);
                          setBuilderRows(buildInitialRows(project));
                          setBuilderDirty(false);
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[12px] text-[var(--text-secondary)]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Reset
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveBoq}
                        disabled={savingBoq}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#10B981] px-3.5 text-[12.5px] font-medium text-white shadow-xs hover:bg-[#059669]"
                      >
                        {savingBoq ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                        Save BoQ &amp; Teach AI
                      </button>
                    </div>
                  )}
                </div>

                {/* 4-KPI Commercial Strip */}
                <div className="grid grid-cols-2 divide-x divide-y divide-[var(--border-hairline)] border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] sm:grid-cols-4 sm:divide-y-0">
                  <div className="px-4 py-2.5">
                    <div className="text-[11px] text-[var(--text-muted)]">Total OTC (CapEx)</div>
                    <div className="mt-0.5 tabular-nums font-mono text-[13.5px] font-semibold">
                      {formatMoney(boqPreview.totalOtc, currency)}
                    </div>
                  </div>
                  <div className="px-4 py-2.5">
                    <div className="text-[11px] text-[var(--text-muted)]">Total MRC / bln</div>
                    <div className="mt-0.5 tabular-nums font-mono text-[13.5px] font-semibold">
                      {formatMoney(boqPreview.totalMrc, currency)}
                    </div>
                  </div>
                  <div className="px-4 py-2.5">
                    <div className="text-[11px] text-[var(--text-muted)]">Net Kontrak ({boqPreview.durationShortId})</div>
                    <div className="mt-0.5 tabular-nums font-mono text-[13.5px] font-semibold text-[var(--accent-strong)]">
                      {formatMoney(boqPreview.netTcoIdr, currency)}
                    </div>
                  </div>
                  <div className="px-4 py-2.5">
                    <div className="text-[11px] text-[var(--text-muted)]">Gross Margin</div>
                    <div className="mt-0.5 tabular-nums font-mono text-[13.5px] font-semibold">
                      {boqPreview.blendedMargin.toFixed(1)}%{" "}
                      <span className="text-[10.5px] font-normal text-[var(--text-muted)]">({boqPreview.guardrail})</span>
                    </div>
                  </div>
                </div>

                {/* BoQ Rows + Live Recharts Mix */}
                <div className="grid grid-cols-1 divide-y divide-[var(--border-hairline)] xl:grid-cols-12 xl:divide-x xl:divide-y-0">
                  <div className="divide-y divide-[var(--border-hairline)] xl:col-span-7">
                    {boqPreview.rows.map((row, idx) => {
                      const maxRange = Math.max(20, Math.ceil(row.units * 3));
                      const step = row.units < 5 ? 0.5 : 1;
                      const isCatalog = row.pricing_source === "catalog";
                      return (
                        <div key={row.uid} className="px-5 py-3.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: BAR_COLORS[idx % BAR_COLORS.length] }} />
                                <select
                                  value={row.treatment}
                                  onChange={(e) => updateRow(row.uid, { treatment: e.target.value })}
                                  className="h-6 rounded border border-[var(--border-hairline)] bg-[var(--bg-app)] px-1.5 text-[11.5px] font-medium"
                                >
                                  {TREATMENT_OPTIONS.map((t) => (
                                    <option key={t} value={t}>{t}</option>
                                  ))}
                                </select>
                                <span className="font-mono text-[11px] text-[var(--text-muted)]">{row.matched_sku}</span>
                                <span
                                  className="rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                                  style={{
                                    backgroundColor: isCatalog ? "var(--status-ok-bg)" : "var(--status-warn-bg)",
                                    color: isCatalog ? "var(--status-ok)" : "var(--status-warn)",
                                  }}
                                >
                                  {isCatalog ? "From catalog" : "AI estimate"}
                                </span>
                              </div>
                              <input
                                type="text"
                                value={row.solution_name}
                                onChange={(e) => updateRow(row.uid, { solution_name: e.target.value })}
                                className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-[13px] font-medium hover:border-[var(--border-hairline)] focus:border-[var(--accent)] focus:bg-[var(--bg-app)]"
                              />
                              {row.sizing_assumption && (
                                <div className="px-1 text-[11.5px] text-[var(--text-muted)]">{row.sizing_assumption}</div>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <div className="text-right tabular-nums text-[14px] font-semibold">
                                {formatMoney(row.lineIdr, currency)}
                              </div>
                              <button
                                type="button"
                                onClick={() => removeRow(row.uid)}
                                disabled={boqPreview.rows.length <= 1}
                                className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)] disabled:opacity-30"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="mt-2.5 flex items-center gap-2.5">
                            <input
                              type="range"
                              min={step}
                              max={maxRange}
                              step={step}
                              value={Math.min(maxRange, row.units)}
                              onChange={(e) => updateRow(row.uid, { unit_count: Number(e.target.value) })}
                              className="h-1.5 flex-1 accent-[#10B981]"
                            />
                            <input
                              type="number"
                              min={0.5}
                              max={5000}
                              step={step}
                              value={row.units}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                if (v > 0) updateRow(row.uid, { unit_count: v });
                              }}
                              className="h-7 w-16 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-app)] px-2 text-right tabular-nums font-mono text-[12px]"
                            />
                            <input
                              type="text"
                              value={row.unit_label}
                              onChange={(e) => updateRow(row.uid, { unit_label: e.target.value })}
                              className="h-7 w-24 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-app)] px-2 text-[11.5px]"
                            />
                          </div>

                          <div className="mt-2 flex flex-wrap items-center gap-3 text-[11.5px] text-[var(--text-muted)]">
                            <label className="inline-flex items-center gap-1">
                              <span>OTC (Jt):</span>
                              <input
                                type="number"
                                min={0}
                                step={1}
                                value={row.otcM}
                                onChange={(e) => updateRow(row.uid, { otcM: Math.max(0, Number(e.target.value) || 0) })}
                                className="h-6 w-18 rounded border border-[var(--border-hairline)] bg-[var(--bg-app)] px-1.5 text-right font-mono text-[11.5px] text-[var(--text-primary)]"
                              />
                            </label>
                            <label className="inline-flex items-center gap-1">
                              <span>MRC (Jt):</span>
                              <input
                                type="number"
                                min={0}
                                step={0.5}
                                value={row.mrcM}
                                onChange={(e) => updateRow(row.uid, { mrcM: Math.max(0, Number(e.target.value) || 0) })}
                                className="h-6 w-18 rounded border border-[var(--border-hairline)] bg-[var(--bg-app)] px-1.5 text-right font-mono text-[11.5px] text-[var(--text-primary)]"
                              />
                            </label>
                            <label className="inline-flex items-center gap-1">
                              <span>Margin%:</span>
                              <input
                                type="number"
                                min={5}
                                max={90}
                                step={1}
                                value={row.marginPct}
                                onChange={(e) => updateRow(row.uid, { marginPct: Math.max(5, Math.min(90, Number(e.target.value) || 35)) })}
                                className="h-6 w-14 rounded border border-[var(--border-hairline)] bg-[var(--bg-app)] px-1.5 text-right font-mono text-[11.5px] text-[var(--text-primary)]"
                              />
                            </label>
                            <select
                              value={row.billing_model}
                              onChange={(e) => updateRow(row.uid, { billing_model: e.target.value })}
                              className="h-6 rounded border border-[var(--border-hairline)] bg-[var(--bg-app)] px-1.5 font-mono text-[11px]"
                            >
                              {BILLING_OPTIONS.map((b) => (
                                <option key={b} value={b}>{b}</option>
                              ))}
                            </select>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-col justify-between p-5 xl:col-span-5">
                    <div className="flex items-center justify-between text-[12px] text-[var(--text-muted)]">
                      <span>BoQ Mix ({boqPreview.durationShortId})</span>
                      <span className="font-mono">{currency === "IDR" ? "Miliar IDR" : "K USD"}</span>
                    </div>
                    <div className="mt-3 h-[210px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={boqPreview.chartData}>
                          <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "var(--text-muted)", fontSize: 11 }} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: "var(--bg-surface)",
                              border: "1px solid var(--border-hairline)",
                              borderRadius: "8px",
                              fontSize: "12px",
                            }}
                          />
                          <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={42}>
                            {boqPreview.chartData.map((_, i) => (
                              <Cell key={i} fill={BAR_COLORS[i % BAR_COLORS.length]} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom Progressive Disclosure: Implementation Plan vs Extracted Requirements */}
              <div className="surface-card overflow-hidden">
                <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-3">
                  <div className="flex items-center gap-1 rounded-lg bg-[var(--bg-subtle)] p-0.5 text-[12.5px]">
                    <button
                      type="button"
                      onClick={() => setBottomTab("plan")}
                      className={`rounded-md px-3 py-1 font-medium ${bottomTab === "plan" ? "bg-[var(--bg-surface)] shadow-xs" : "text-[var(--text-muted)]"}`}
                    >
                      Implementation Plan
                    </button>
                    <button
                      type="button"
                      onClick={() => setBottomTab("requirements")}
                      className={`rounded-md px-3 py-1 font-medium ${bottomTab === "requirements" ? "bg-[var(--bg-surface)] shadow-xs" : "text-[var(--text-muted)]"}`}
                    >
                      Extracted Clauses ({analysis.requirements.length})
                    </button>
                  </div>
                </div>
                <div className="p-5">
                  {bottomTab === "plan" ? (
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      {analysis.implementation_plan.map((m, i) => (
                        <div key={i} className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-app)]/60 p-4">
                          <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--accent-strong)]">
                            {m.phase}
                          </span>
                          <div className="mt-2 font-semibold">{m.milestone}</div>
                          <div className="mt-0.5 text-[12px] text-[var(--text-muted)]">{m.owner}</div>
                          <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">{m.deliverable}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--border-hairline)]">
                      {analysis.requirements.map((r) => (
                        <div key={r.req_id} className="flex flex-wrap items-start justify-between gap-2 py-2.5 text-[12.5px]">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-semibold text-[var(--accent-strong)]">{r.req_id}</span>
                              <span className="text-[var(--text-muted)]">{r.domain}</span>
                              <span
                                className="rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                                style={{
                                  backgroundColor: r.priority.includes("Gugur") ? "var(--status-danger-bg)" : "var(--bg-subtle)",
                                  color: r.priority.includes("Gugur") ? "var(--status-danger)" : "var(--text-secondary)",
                                }}
                              >
                                {r.priority}
                              </span>
                            </div>
                            <p className="mt-1 text-[var(--text-secondary)]">{r.summary}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: 8-SLIDE PROPOSAL DECK STUDIO */}
          {activeTab === "deck" && analysis && (
            <LiveProposalDeckPreview
              projectTitle={project.title}
              slides={analysis.slides}
              onDownloadPptx={() => handleExport("pptx")}
            />
          )}

          {/* TAB 3: MANDATORY COMPLIANCE MATRIX & SYSTEM ARCHITECTURE */}
          {activeTab === "compliance" && analysis && (
            <div className="space-y-5">
              <div className="surface-card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-[var(--accent-strong)]" />
                    <h2 className="text-[14px] font-semibold">Mandatory Clause Compliance Matrix</h2>
                  </div>
                  <div className="flex items-center gap-1 rounded-lg bg-[var(--bg-subtle)] p-0.5 text-[12px]">
                    {(
                      [
                        { id: "all", label: "All" },
                        { id: "mandatory", label: "Mandatory (Gugur)" },
                        { id: "gaps", label: "Partial / Gaps" },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setCompFilter(f.id)}
                        className={`rounded-md px-2.5 py-1 font-medium ${compFilter === f.id ? "bg-[var(--bg-surface)] shadow-xs" : "text-[var(--text-muted)]"}`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="divide-y divide-[var(--border-hairline)]">
                  {filteredCompliance.map((c) => (
                    <div key={c.clause_id} className="grid grid-cols-1 gap-2 px-5 py-3.5 md:grid-cols-12 md:items-start">
                      <div className="md:col-span-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[12px] font-semibold">{c.clause_id}</span>
                          <span
                            className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                            style={{
                              backgroundColor: c.status === "Comply" ? "var(--status-ok-bg)" : c.status === "Partial" ? "var(--status-warn-bg)" : "var(--status-danger-bg)",
                              color: c.status === "Comply" ? "var(--status-ok)" : c.status === "Partial" ? "var(--status-warn)" : "var(--status-danger)",
                            }}
                          >
                            {c.status}
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] font-medium text-[var(--text-muted)]">{c.mandatory_level}</div>
                      </div>
                      <div className="md:col-span-5">
                        <div className="text-[13px] font-medium">{c.requirement}</div>
                        <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">{c.category}</div>
                      </div>
                      <div className="text-[12px] text-[var(--text-secondary)] md:col-span-4">
                        <div><strong>Bukti:</strong> {c.evidence_source || "—"}</div>
                        {c.mitigation_note && <div className="mt-1 text-[var(--text-muted)]">Mitigasi: {c.mitigation_note}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Mermaid Architecture Diagram + ADRs */}
              {analysis.mermaid_diagram && <MermaidDiagram chart={analysis.mermaid_diagram} isDark={isDark} />}

              {analysis.architecture_decisions.length > 0 && (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  {analysis.architecture_decisions.map((adr) => (
                    <div key={adr.adr_id} className="surface-card p-4">
                      <span className="font-mono text-[11px] font-semibold text-[var(--accent-strong)]">{adr.adr_id}</span>
                      <div className="mt-1 font-semibold">{adr.title}</div>
                      <p className="mt-2 text-[12.5px] text-[var(--text-secondary)]">{adr.decision}</p>
                      <p className="mt-2 border-t border-[var(--border-hairline)] pt-2 text-[11.5px] text-[var(--text-muted)]">
                        Alasan: {adr.rationale}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: AANWIJZING Q&A PACK, RISKS & SOURCES */}
          {activeTab === "aanwijzing" && (
            <div className="space-y-5">
              {analysis && analysis.aanwijzing_questions.length > 0 && (
                <div className="surface-card overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-5 py-3.5">
                    <div className="flex items-center gap-2">
                      <HelpCircle className="h-4 w-4 text-[var(--accent-strong)]" />
                      <h2 className="text-[14px] font-semibold">Aanwijzing (Pre-Bid Clarification) Q&amp;A Pack</h2>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyAanwijzing}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium hover:border-[var(--accent)]"
                    >
                      {copiedAwz ? <Check className="h-3.5 w-3.5 text-[#10B981]" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedAwz ? "Copied!" : "Copy All Questions"}
                    </button>
                  </div>
                  <div className="divide-y divide-[var(--border-hairline)]">
                    {analysis.aanwijzing_questions.map((q) => (
                      <div key={q.q_id} className="space-y-1.5 px-5 py-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11.5px] font-semibold text-[var(--accent-strong)]">{q.q_id}</span>
                          <span className="font-semibold text-[var(--text-primary)]">{q.topic}</span>
                          <span
                            className="rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                            style={{
                              backgroundColor: q.severity === "High" ? "var(--status-danger-bg)" : "var(--status-warn-bg)",
                              color: q.severity === "High" ? "var(--status-danger)" : "var(--status-warn)",
                            }}
                          >
                            {q.severity}
                          </span>
                        </div>
                        <p className="text-[13px] font-medium text-[var(--text-primary)]">“{q.question_text}”</p>
                        <div className="grid grid-cols-1 gap-2 pt-1 text-[12px] text-[var(--text-muted)] sm:grid-cols-2">
                          <div><strong>Risiko jika tak jelas:</strong> {q.risk_reason}</div>
                          <div><strong>Asumsi pengaman:</strong> {q.default_assumption}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Upload More Sources / Paste Note */}
              <div className="surface-card space-y-4 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[14px] font-semibold">Project KAK / TOR Sources ({project.sources.length})</h3>
                  <div>
                    <input
                      ref={uploadRef}
                      type="file"
                      multiple
                      accept=".pdf,.docx,.pptx,.xlsx,.xlsm,.csv,.txt,.md,.eml"
                      onChange={(e) => handleUploadSources(e.target.files)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => uploadRef.current?.click()}
                      disabled={ingesting}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium hover:border-[var(--accent)]"
                    >
                      {ingesting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                      Upload PDF / DOCX / XLSX / PPTX
                    </button>
                  </div>
                </div>

                {project.sources.length > 0 && (
                  <div className="divide-y divide-[var(--border-hairline)] rounded-lg border border-[var(--border-hairline)]">
                    {project.sources.map((s, i) => (
                      <div key={i} className="px-3.5 py-2.5 text-[12.5px]">
                        <div className="flex items-center gap-2 font-medium">
                          <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10.5px] uppercase text-[var(--text-muted)]">
                            {s.source_type || "doc"}
                          </span>
                          <span>{s.filename || s.title || `Source #${i + 1}`}</span>
                        </div>
                        {s.excerpt && <p className="mt-1 line-clamp-2 text-[12px] text-[var(--text-muted)]">{s.excerpt}</p>}
                      </div>
                    ))}
                  </div>
                )}

                <form onSubmit={handleAddNote} className="space-y-2 border-t border-[var(--border-hairline)] pt-4">
                  <div className="flex items-center gap-2 text-[12.5px] font-medium">
                    <StickyNote className="h-3.5 w-3.5 text-[var(--accent-strong)]" />
                    Add Additional Email / Clarification Note
                  </div>
                  <input
                    value={noteTitle}
                    onChange={(e) => setNoteTitle(e.target.value)}
                    placeholder="Note title"
                    className="h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-app)] px-3 text-[12.5px]"
                  />
                  <textarea
                    rows={3}
                    value={noteBody}
                    onChange={(e) => setNoteBody(e.target.value)}
                    placeholder="Paste Aanwijzing answers, addendum clauses, or email updates..."
                    className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-app)] p-2.5 text-[12.5px]"
                  />
                  <button
                    type="submit"
                    disabled={ingesting}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#10B981] px-3.5 text-[12px] font-medium text-white hover:bg-[#059669]"
                  >
                    Save Note to Brief
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT STICKY SIDEBAR (4 cols): Project Summary + Steer/Re-run with Architect Note + Agent Trace */}
        <div className="space-y-5 lg:col-span-4">
          <div className="surface-card space-y-3 p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-[13.5px] font-semibold">Project Context</h3>
              <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 font-mono text-[11px] uppercase text-[var(--text-muted)]">
                {project.input_type}
              </span>
            </div>
            <p className="text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
              {analysis?.client_profile_summary || project.brief_text.slice(0, 260) || "Upload a KAK/TOR or paste scope details to begin."}
            </p>
            <div className="grid grid-cols-2 gap-2.5 text-[12px]">
              <div className="rounded-lg bg-[var(--bg-app)] p-2.5">
                <div className="text-[11px] text-[var(--text-muted)]">Industry</div>
                <div className="mt-0.5 font-medium">{analysis?.detected_industry || "—"}</div>
              </div>
              <div className="rounded-lg bg-[var(--bg-app)] p-2.5">
                <div className="text-[11px] text-[var(--text-muted)]">Contract Term</div>
                <div className="mt-0.5 font-mono font-medium">{contractMonths} months</div>
              </div>
            </div>
          </div>

          <div className="surface-card space-y-3 p-5">
            <h3 className="text-[13.5px] font-semibold">Steer &amp; Re-run with Architect Note</h3>
            <textarea
              rows={3}
              value={architectNote}
              onChange={(e) => setArchitectNote(e.target.value)}
              placeholder='e.g. "Client requested 100% OpEx 60m with zero OTC, include Managed SOC"'
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-app)] p-2.5 text-[12.5px]"
            />
            <button
              type="button"
              onClick={() => handleRunAnalysis(architectNote)}
              disabled={running || !architectNote.trim()}
              className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-[#10B981] px-4 text-[13px] font-medium text-white hover:bg-[#059669] disabled:opacity-50"
            >
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              Re-generate with Note
            </button>
          </div>

          {analysis && analysis.node_traces.length > 0 && (
            <div className="surface-card space-y-2.5 p-5">
              <h3 className="text-[13px] font-semibold">Multi-Agent Execution Trace</h3>
              <div className="space-y-2">
                {analysis.node_traces.map((tr) => (
                  <div key={tr.node_id} className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-app)]/70 p-2.5 text-[12px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[var(--text-primary)]">{tr.node_name}</span>
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">{(tr.duration_ms / 1000).toFixed(1)}s</span>
                    </div>
                    <p className="mt-0.5 text-[11.5px] text-[var(--text-secondary)]">{tr.summary}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
