"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Briefcase,
  Check,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  History,
  Loader2,
  Lock,
  MessageSquare,
  Plus,
  Presentation,
  RefreshCw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Trophy,
  Upload,
  X,
} from "lucide-react";
import type {
  CurrencyCode,
  EvidenceCitation,
  ExecutionMode,
  OutputLanguage,
  ProjectRecord,
  SuiteSyncData,
} from "@/lib/types";
import {
  api,
  companyMonogram,
  downloadFile,
  type StreamProgressEvent,
} from "@/lib/api";
import LiveProposalDeckPreview from "./LiveProposalDeckPreview";
import DealDeskSimulator, {
  type BoqBuilderRow,
  BILLING_OPTIONS,
  TREATMENT_OPTIONS,
} from "./workspace/DealDeskSimulator";
import ComplianceMatrixView from "./workspace/ComplianceMatrixView";
import AanwijzingWarRoom from "./workspace/AanwijzingWarRoom";
import {
  AnimatedNumber,
  EXECUTIVE_SPRING,
  FocusStage,
  LivePipelineRail,
  SegmentedControl,
  SlideOverDrawer,
} from "@/components/ui/MotionPrimitives";

export type CanonicalWorkspaceTab = "intake" | "discuss" | "solution" | "dealdesk" | "export";
export type LegacyWorkspaceTab = "overview" | "compliance" | "aanwijzing" | "deck";
export type WorkspaceTab = CanonicalWorkspaceTab | LegacyWorkspaceTab;

type SolutionSubTab = "compliance" | "aanwijzing";

interface QaTurn {
  id: string;
  question: string;
  answer: string;
  citations: EvidenceCitation[];
  provider: string;
}

interface PendingDiscussionMsg {
  msg_id: string;
  role: "user";
  content: string;
}

export interface ProjectWorkspaceViewProps {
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
  externalTab?: WorkspaceTab | null;
  onExternalTabHandled?: () => void;
  externalCurrency?: CurrencyCode | null;
  onExternalCurrencyHandled?: () => void;
}

const DEFAULT_QA_PROMPTS = [
  "Apa syarat wajib (gugur) dalam tender ini?",
  "Berapa durasi kontrak & target SLA utama?",
  "Apakah ada ketentuan denda atau keamanan data?",
];

const DEFAULT_DISCUSS_REPLIES = [
  "Fokus ke OpEx bulanan tanpa OTC besar",
  "Prioritaskan kepatuhan keamanan & SLA tinggi",
  "Tampilkan opsi pricing agresif untuk menang tender",
];

function resolveCanonicalTab(
  tab: WorkspaceTab,
): { step: CanonicalWorkspaceTab; sub?: SolutionSubTab } {
  if (tab === "overview") return { step: "dealdesk" };
  if (tab === "compliance") return { step: "solution", sub: "compliance" };
  if (tab === "aanwijzing") return { step: "solution", sub: "aanwijzing" };
  if (tab === "deck") return { step: "export" };
  return { step: tab };
}

function defaultStepForProject(project: ProjectRecord): CanonicalWorkspaceTab {
  if (project.analysis) return "dealdesk";
  if (
    project.shred_summary ||
    project.current_stage === "SHREDDED" ||
    (project.discussion && project.discussion.length > 0)
  ) {
    return "discuss";
  }
  return "intake";
}

function buildInitialRows(project: ProjectRecord): BoqBuilderRow[] {
  const items = project.analysis?.boq_items || [];
  return items.map((b, idx) => ({
    uid: `${project.analysis?.run_id || "r"}-${idx}-${b.matched_sku}`,
    treatment: TREATMENT_OPTIONS.includes(b.treatment)
      ? b.treatment
      : "ICT Service",
    solution_name: b.solution_name,
    matched_sku: b.matched_sku || `SKU-${idx + 1}`,
    pricing_source: b.pricing_source === "catalog" ? "catalog" : "ai_estimate",
    billing_model: BILLING_OPTIONS.includes(b.billing_model)
      ? b.billing_model
      : "OTC+MRC",
    unit_count: b.unit_count > 0 ? b.unit_count : 1,
    unit_label: b.unit_label || "Unit",
    otcM: Math.round(((b.unit_otc_idr || 0) / 1_000_000) * 10) / 10,
    mrcM: Math.round(((b.unit_monthly_idr || 0) / 1_000_000) * 10) / 10,
    marginPct:
      Math.round(
        (b.gross_margin_pct ?? (1 - (b.delivery_cost_ratio ?? 0.58)) * 100) * 10,
      ) / 10,
    sizing_assumption: b.sizing_assumption || "",
    rationale: b.rationale || "",
  }));
}

function bidPill(rec?: string): { bg: string; fg: string; label: string } {
  if (rec === "Strong Bid") {
    return { bg: "var(--status-ok-bg)", fg: "var(--status-ok)", label: "Strong Bid" };
  }
  if (rec === "Conditional Bid") {
    return { bg: "var(--status-warn-bg)", fg: "var(--status-warn)", label: "Conditional" };
  }
  if (rec === "Clarify First") {
    return { bg: "var(--status-danger-bg)", fg: "var(--status-danger)", label: "Clarify First" };
  }
  return { bg: "var(--bg-subtle)", fg: "var(--text-muted)", label: "Draft" };
}

function outcomePill(status?: string): { bg: string; fg: string; label: string } | null {
  const norm = (status || "").trim().toLowerCase();
  if (!norm) return null;
  if (norm === "won" || norm === "win") {
    return { bg: "var(--status-ok-bg)", fg: "var(--status-ok)", label: "Won" };
  }
  if (norm === "lost" || norm === "loss") {
    return { bg: "var(--status-danger-bg)", fg: "var(--status-danger)", label: "Lost" };
  }
  if (norm === "no_bid" || norm === "no-bid") {
    return { bg: "var(--bg-subtle)", fg: "var(--text-muted)", label: "No-Bid" };
  }
  return null;
}

function goNoGoMeta(verdict?: string, score?: number): { bg: string; fg: string; label: string } {
  const v = (verdict || "").toLowerCase();
  if (v.includes("no-go") || v.includes("no go") || (score !== undefined && score < 50)) {
    return { bg: "var(--status-danger-bg)", fg: "var(--status-danger)", label: verdict || "No-Go" };
  }
  if (v.includes("conditional") || v.includes("clarify") || (score !== undefined && score < 75)) {
    return { bg: "var(--status-warn-bg)", fg: "var(--status-warn)", label: verdict || "Conditional" };
  }
  if (verdict || score !== undefined) {
    return { bg: "var(--status-ok-bg)", fg: "var(--status-ok)", label: verdict || "Go" };
  }
  return { bg: "var(--bg-subtle)", fg: "var(--text-muted)", label: "Pending" };
}

function parsePersonaCritique(raw?: Record<string, unknown>): Array<{
  persona: string;
  verdict: string;
  score: string | null;
  summary: string;
  points: string[];
}> {
  if (!raw || typeof raw !== "object") return [];
  const labelMap: Record<string, string> = {
    procurement: "Procurement",
    cio: "CIO",
    cfo: "CFO",
    technical: "CIO",
    finance: "CFO",
  };
  const out: Array<{
    persona: string;
    verdict: string;
    score: string | null;
    summary: string;
    points: string[];
  }> = [];

  for (const [k, val] of Object.entries(raw)) {
    if (!val) continue;
    const persona = labelMap[k.toLowerCase()] || k.replace(/_/g, " ");
    if (typeof val === "string") {
      out.push({ persona, verdict: "", score: null, summary: val, points: [] });
    } else if (typeof val === "object" && !Array.isArray(val)) {
      const obj = val as Record<string, unknown>;
      const verdict = String(obj.verdict || obj.stance || obj.status || "").trim();
      const scoreRaw = obj.score;
      const score =
        typeof scoreRaw === "number" || (typeof scoreRaw === "string" && scoreRaw.trim())
          ? String(scoreRaw)
          : null;
      const summary = String(
        obj.summary || obj.critique || obj.feedback || obj.assessment || "",
      ).trim();
      const listRaw = obj.points || obj.concerns || obj.recommendations || obj.questions || obj.key_points;
      const points = Array.isArray(listRaw)
        ? listRaw.map((item) => String(item)).filter(Boolean).slice(0, 4)
        : [];
      if (summary || points.length > 0 || verdict) {
        out.push({ persona, verdict, score, summary, points });
      }
    }
  }
  return out;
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
  externalTab = null,
  onExternalTabHandled,
  externalCurrency = null,
  onExternalCurrencyHandled,
}: ProjectWorkspaceViewProps) {
  const analysis = project.analysis;
  const execMode: ExecutionMode = isDemo ? "free_python" : "live_byok";

  // 5-step guided navigation
  const [activeTab, setActiveTab] = useState<CanonicalWorkspaceTab>(() =>
    defaultStepForProject(project),
  );
  const [solutionSubTab, setSolutionSubTab] = useState<SolutionSubTab>("compliance");

  // Controls
  const [lang, setLang] = useState<OutputLanguage>(project.output_language || "id");
  const [currency, setCurrency] = useState<CurrencyCode>(project.currency || "IDR");
  const [traceOpen, setTraceOpen] = useState(false);
  const [steerOpen, setSteerOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [outcomeMenuOpen, setOutcomeMenuOpen] = useState(false);
  const [exportingKey, setExportingKey] = useState<string | null>(null);

  // Outcome state
  const [outcomeDraft, setOutcomeDraft] = useState<string>(project.outcome_status || "won");
  const [outcomeReason, setOutcomeReason] = useState<string>(project.outcome_reason || "");
  const [savingOutcome, setSavingOutcome] = useState(false);

  // Live SSE Run State
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [runElapsed, setRunElapsed] = useState(0);
  const [activeStep, setActiveStep] = useState<string | null>(null);
  const [streamEvents, setStreamEvents] = useState<StreamProgressEvent[]>([]);

  // Commercial BoQ Builder State
  const [contractMonths, setContractMonths] = useState<number>(
    analysis?.contract_months || 36,
  );
  const [discountPct, setDiscountPct] = useState<number>(
    analysis?.discount_pct || 0,
  );
  const [ppnPct, setPpnPct] = useState<number>(
    project.ppn_pct ?? analysis?.ppn_pct ?? 11,
  );
  const [usdFxRate, setUsdFxRate] = useState<number>(
    project.usd_fx_rate ?? analysis?.usd_fx_rate ?? 16000,
  );
  const [builderRows, setBuilderRows] = useState<BoqBuilderRow[]>(() =>
    buildInitialRows(project),
  );
  const [builderDirty, setBuilderDirty] = useState(false);
  const [savingBoq, setSavingBoq] = useState(false);

  // Step 1: Sources & Grounded Q&A
  const [qaTurns, setQaTurns] = useState<QaTurn[]>([]);
  const [qaInput, setQaInput] = useState("");
  const [askingQa, setAskingQa] = useState(false);
  const [activeCitation, setActiveCitation] = useState<{ turnId: string; citeId: string } | null>(null);
  const [intakeNoteTitle, setIntakeNoteTitle] = useState("Email / Addendum Note");
  const [intakeNoteBody, setIntakeNoteBody] = useState("");
  const intakeUploadRef = useRef<HTMLInputElement>(null);

  // Step 2: AI Discussion
  const [discussInput, setDiscussInput] = useState("");
  const [discussing, setDiscussing] = useState(false);
  const [pendingUserMsg, setPendingUserMsg] = useState<PendingDiscussionMsg | null>(null);
  const [latestQuickReplies, setLatestQuickReplies] = useState<string[]>([]);
  const discussEndRef = useRef<HTMLDivElement>(null);

  // Drawer Context & Steering State
  const [architectNote, setArchitectNote] = useState("");
  const [drawerNoteTitle, setDrawerNoteTitle] = useState("Email / Field Note");
  const [drawerNoteBody, setDrawerNoteBody] = useState("");
  const [ingesting, setIngesting] = useState(false);
  const drawerUploadRef = useRef<HTMLInputElement>(null);

  const exportMenuRef = useRef<HTMLDivElement>(null);
  const outcomeMenuRef = useRef<HTMLDivElement>(null);
  const lastProjectIdRef = useRef<string>(project.id);

  // Reset tab & transient chat only when switching to a different project
  useEffect(() => {
    if (lastProjectIdRef.current !== project.id) {
      lastProjectIdRef.current = project.id;
      setActiveTab(defaultStepForProject(project));
      setSolutionSubTab("compliance");
      setQaTurns([]);
      setActiveCitation(null);
      setLatestQuickReplies([]);
      setPendingUserMsg(null);
      setTraceOpen(false);
      setOutcomeDraft(project.outcome_status || "won");
      setOutcomeReason(project.outcome_reason || "");
    }
  }, [project]);

  // Sync BoQ rows & settings when analysis updates or project switches
  useEffect(() => {
    setContractMonths(project.analysis?.contract_months || 36);
    setDiscountPct(project.analysis?.discount_pct || 0);
    setPpnPct(project.ppn_pct ?? project.analysis?.ppn_pct ?? 11);
    setUsdFxRate(project.usd_fx_rate ?? project.analysis?.usd_fx_rate ?? 16000);
    setBuilderRows(buildInitialRows(project));
    setBuilderDirty(false);
  }, [
    project.id,
    project.ppn_pct,
    project.usd_fx_rate,
    project.analysis?.run_id,
    project.analysis?.updated_at,
  ]);

  // Sync language/outcome metadata on refresh
  useEffect(() => {
    setLang(project.output_language || "id");
    setOutcomeDraft(project.outcome_status || "won");
    setOutcomeReason(project.outcome_reason || "");
  }, [project.output_language, project.outcome_status, project.outcome_reason]);

  // Global Ctrl+K external tab sync (supports both v6 and legacy tab names)
  useEffect(() => {
    if (externalTab) {
      const mapped = resolveCanonicalTab(externalTab);
      setActiveTab(mapped.step);
      if (mapped.sub) setSolutionSubTab(mapped.sub);
      onExternalTabHandled?.();
    }
  }, [externalTab, onExternalTabHandled]);

  // Global Ctrl+K external currency sync
  useEffect(() => {
    if (externalCurrency) {
      setCurrency(externalCurrency);
      onExternalCurrencyHandled?.();
    }
  }, [externalCurrency, onExternalCurrencyHandled]);

  // Close popovers on click outside / Escape
  useEffect(() => {
    if (!exportMenuOpen && !outcomeMenuOpen) return;
    const onPointer = (e: MouseEvent) => {
      if (
        exportMenuOpen &&
        exportMenuRef.current &&
        !exportMenuRef.current.contains(e.target as Node)
      ) {
        setExportMenuOpen(false);
      }
      if (
        outcomeMenuOpen &&
        outcomeMenuRef.current &&
        !outcomeMenuRef.current.contains(e.target as Node)
      ) {
        setOutcomeMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setExportMenuOpen(false);
        setOutcomeMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [exportMenuOpen, outcomeMenuOpen]);

  // Auto-scroll discussion chat when turns update
  useEffect(() => {
    if (activeTab === "discuss") {
      discussEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [activeTab, project.discussion?.length, pendingUserMsg]);

  const handleRowsChange: React.Dispatch<React.SetStateAction<BoqBuilderRow[]>> = (
    updater,
  ) => {
    setBuilderRows(updater);
    setBuilderDirty(true);
  };

  const handleContractMonthsChange = (months: number) => {
    setContractMonths(Math.max(1, Math.min(120, Math.round(months) || 12)));
    setBuilderDirty(true);
  };

  const handleDiscountPctChange = (pct: number) => {
    setDiscountPct(Math.max(0, Math.min(45, Number(pct) || 0)));
    setBuilderDirty(true);
  };

  const handlePpnPctChange = (pct: number) => {
    setPpnPct(Math.max(0, Math.min(20, Number(pct) || 0)));
    setBuilderDirty(true);
  };

  const handleUsdFxRateChange = (rate: number) => {
    setUsdFxRate(Math.max(1000, Number(rate) || 16000));
    setBuilderDirty(true);
  };

  const handleResetBoq = () => {
    setContractMonths(analysis?.contract_months || 36);
    setDiscountPct(analysis?.discount_pct || 0);
    setPpnPct(project.ppn_pct ?? analysis?.ppn_pct ?? 11);
    setUsdFxRate(project.usd_fx_rate ?? analysis?.usd_fx_rate ?? 16000);
    setBuilderRows(buildInitialRows(project));
    setBuilderDirty(false);
  };

  const handleRunAnalysis = async (customNote = "", moveToSolution = false) => {
    setRunning(true);
    setRunError(null);
    setRunElapsed(0);
    setActiveStep("intake");
    setStreamEvents([
      {
        type: "progress",
        step: "intake",
        status: "running",
        message: `Starting multi-agent RFP analysis for ${project.title}`,
        elapsed_s: 0,
      },
    ]);
    setSteerOpen(false);
    setTraceOpen(true);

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
            setActiveStep(evt.step);
            setStreamEvents((prev) => [...prev.slice(-40), evt]);
          }
        },
      );
      if (customNote) setArchitectNote("");
      await onRefresh();
      setTraceOpen(false);
      if (moveToSolution) setActiveTab("solution");
      notify(
        "success",
        `Analysis v${res.analysis.version} ready (${res.analysis.llm_provider_used} · Readiness ${res.analysis.bid_readiness_score}/100).`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Analysis failed";
      setRunError(msg);
      notify("error", msg);
    } finally {
      setRunning(false);
      setActiveStep(null);
    }
  };

  const handleSaveBoq = async () => {
    if (!analysis || builderRows.length === 0) return;
    setSavingBoq(true);
    try {
      const effMonths = Math.max(1, Math.min(120, Math.round(contractMonths || 36)));
      const effDisc = Math.max(0, Math.min(45, Number(discountPct) || 0));
      const effPpn = Math.max(0, Math.min(20, Number(ppnPct) || 0));
      const effFx = Math.max(1000, Number(usdFxRate) || 16000);

      const items = builderRows.map((row) => {
        const units = Math.max(0.5, Number(row.unit_count) || 1);
        const isOneTime =
          row.billing_model.toLowerCase().includes("one-time") ||
          row.billing_model.toLowerCase().includes("man-day");
        const effOtcIdr = Math.max(0, (Number(row.otcM) || 0) * 1_000_000);
        const effMrcIdr = isOneTime ? 0 : Math.max(0, (Number(row.mrcM) || 0) * 1_000_000);
        const clampedMargin = Math.max(5, Math.min(90, Number(row.marginPct) || 38));
        const costRatio = Math.max(0.05, Math.min(0.95, 1 - clampedMargin / 100));

        return {
          treatment: row.treatment,
          solution_name: row.solution_name.trim() || row.treatment,
          matched_sku: row.matched_sku.trim() || "CUSTOM",
          pricing_source: row.pricing_source,
          billing_model: row.billing_model,
          currency: currency,
          unit_count: units,
          unit_label: row.unit_label.trim() || "Unit",
          unit_otc_idr: effOtcIdr,
          unit_monthly_idr: effMrcIdr,
          delivery_cost_ratio: costRatio,
          sizing_assumption: row.sizing_assumption,
          rationale: row.rationale,
        };
      });

      await api.saveBoqBuilder(
        project.id,
        {
          contract_months: effMonths,
          discount_pct: effDisc,
          ppn_pct: effPpn,
          usd_fx_rate: effFx,
          items,
        },
        token,
      );
      await onRefresh();
      setBuilderDirty(false);
      const durationLabel = effMonths % 12 === 0 ? `${effMonths / 12} yr` : `${effMonths} mo`;
      notify(
        "success",
        `BoQ (${durationLabel}, discount ${effDisc}%, PPN ${effPpn}%) saved to all exports.`,
      );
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
      notify(
        "success",
        `Uploaded ${res.files_processed.join(", ")}. Re-run analysis to incorporate updates.`,
      );
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Upload failed");
    } finally {
      setIngesting(false);
      if (drawerUploadRef.current) drawerUploadRef.current.value = "";
      if (intakeUploadRef.current) intakeUploadRef.current.value = "";
    }
  };

  const handleAddNote = async (title: string, body: string): Promise<boolean> => {
    if (body.trim().length < 10) {
      notify("error", "Enter at least 10 characters.");
      return false;
    }
    setIngesting(true);
    try {
      await api.addProjectNote(
        project.id,
        title.trim() || "Scope Note",
        body.trim(),
        token,
      );
      await onRefresh();
      notify("success", "Note saved to project brief and AI memory.");
      return true;
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Failed to save note");
      return false;
    } finally {
      setIngesting(false);
    }
  };

  const handleAskTender = async (questionText?: string) => {
    const q = (questionText ?? qaInput).trim();
    if (q.length < 3 || askingQa) return;
    setAskingQa(true);
    if (!questionText) setQaInput("");
    try {
      const res = await api.askTender(
        project.id,
        { question: q, execution_mode: execMode, top_k: 6 },
        token,
      );
      const turnId = `qa-${Date.now()}`;
      setQaTurns((prev) => [
        ...prev,
        {
          id: turnId,
          question: res.question || q,
          answer: res.answer,
          citations: res.citations || [],
          provider: res.provider_used || "local-rag",
        },
      ]);
      if (res.citations && res.citations.length > 0) {
        setActiveCitation({ turnId, citeId: res.citations[0].cite_id || "0" });
      }
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Gagal bertanya ke dokumen tender.");
    } finally {
      setAskingQa(false);
    }
  };

  const handleDiscussSend = async (msgText?: string) => {
    const text = (msgText ?? discussInput).trim();
    if (!text || discussing) return;
    setDiscussing(true);
    if (!msgText) setDiscussInput("");
    setPendingUserMsg({ msg_id: `tmp-${Date.now()}`, role: "user", content: text });
    try {
      const res = await api.discussProject(
        project.id,
        { message: text, execution_mode: execMode },
        token,
      );
      setLatestQuickReplies(res.reply?.quick_replies || []);
      await onRefresh();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Diskusi AI gagal.");
    } finally {
      setPendingUserMsg(null);
      setDiscussing(false);
    }
  };

  const handleSaveOutcome = async () => {
    setSavingOutcome(true);
    try {
      await api.recordProjectOutcome(
        project.id,
        { outcome_status: outcomeDraft, outcome_reason: outcomeReason.trim() },
        token,
      );
      await onRefresh();
      setOutcomeMenuOpen(false);
      notify("success", `Tender marked as ${outcomeDraft.toUpperCase()}. Saved to AI memory.`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Failed to save outcome");
    } finally {
      setSavingOutcome(false);
    }
  };

  const handleExport = async (
    fmt: "pdf" | "docx" | "pptx" | "xlsx",
    mode: "client" | "internal",
  ) => {
    const key = `${fmt}-${mode}`;
    setExportingKey(key);
    setExportMenuOpen(false);
    try {
      const safe = (project.client_label || project.title)
        .replace(/[^a-zA-Z0-9_-]/g, "_")
        .slice(0, 36);
      const suffix = mode === "internal" ? "Internal_CFO" : "Client_Safe";
      await downloadFile(
        `/api/v1/projects/${project.id}/export/${fmt}?mode=${mode}`,
        `RFP_${safe}_${suffix}.${fmt}`,
        token,
      );
      notify(
        "success",
        `Downloaded ${fmt.toUpperCase()} (${mode === "internal" ? "Internal CFO" : "Client-Safe"}).`,
      );
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Export failed");
    } finally {
      setExportingKey(null);
    }
  };

  const bp = bidPill(analysis?.bid_recommendation);
  const om = outcomePill(project.outcome_status);
  const shred = project.shred_summary || null;
  const gng = goNoGoMeta(shred?.go_no_go_verdict, shred?.go_no_go_score);
  const personaCritiques = useMemo(
    () => parsePersonaCritique(analysis?.three_persona_critique),
    [analysis?.three_persona_critique],
  );
  const discussionTurns = project.discussion || [];
  const lastAssistantQuickReplies = useMemo(() => {
    if (latestQuickReplies.length > 0) return latestQuickReplies;
    for (let i = discussionTurns.length - 1; i >= 0; i -= 1) {
      const t = discussionTurns[i];
      if (t.role === "assistant" && Array.isArray(t.quick_replies) && t.quick_replies.length > 0) {
        return t.quick_replies;
      }
    }
    return DEFAULT_DISCUSS_REPLIES;
  }, [discussionTurns, latestQuickReplies]);

  const stepOptions = useMemo(
    () => [
      {
        id: "intake" as CanonicalWorkspaceTab,
        label: "1. Bahan & Tanya",
        badge: project.sources.length > 0 ? project.sources.length : undefined,
      },
      {
        id: "discuss" as CanonicalWorkspaceTab,
        label: "2. Bedah & Diskusi",
        badge:
          shred?.go_no_go_score !== undefined
            ? `${Math.round(shred.go_no_go_score)}`
            : undefined,
      },
      {
        id: "solution" as CanonicalWorkspaceTab,
        label: "3. Solusi & Risiko",
        badge: analysis?.compliance_matrix?.length || undefined,
      },
      {
        id: "dealdesk" as CanonicalWorkspaceTab,
        label: "4. Deal Desk",
      },
      {
        id: "export" as CanonicalWorkspaceTab,
        label: "5. Pitch & Export",
        badge: analysis?.slides?.length || undefined,
      },
    ],
    [
      project.sources.length,
      shred?.go_no_go_score,
      analysis?.compliance_matrix?.length,
      analysis?.slides?.length,
    ],
  );

  const clientExportItems: Array<{
    fmt: "pdf" | "docx" | "pptx" | "xlsx";
    label: string;
    meta: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { fmt: "pdf", label: "PDF Proposal", meta: "Client executive brief", icon: FileText },
    { fmt: "docx", label: "Word Proposal (.docx)", meta: "Editable narrative doc", icon: BookOpen },
    { fmt: "pptx", label: "Pitch Deck (.pptx)", meta: "Client-ready slides", icon: Presentation },
    { fmt: "xlsx", label: "BoQ Excel (.xlsx)", meta: "Price schedule only", icon: FileSpreadsheet },
  ];

  const internalExportItems: Array<{
    fmt: "pdf" | "pptx" | "xlsx";
    label: string;
    meta: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { fmt: "pdf", label: "Internal PDF", meta: "With risks & critiques", icon: Lock },
    { fmt: "pptx", label: "Internal Deck (.pptx)", meta: "Speaker notes & margins", icon: Presentation },
    { fmt: "xlsx", label: "CFO P&L Model (.xlsx)", meta: "COGS, margin & PPN", icon: FileSpreadsheet },
  ];

  const renderAnalysisEmptyState = (title: string, subtitle: string) => (
    <div className="surface-card px-6 py-16 text-center">
      <h2 className="text-[15.5px] font-semibold tracking-tight text-[var(--text-primary)]">
        {title}
      </h2>
      <p className="mx-auto mt-1.5 max-w-[460px] text-[13px] text-[var(--text-muted)]">
        {subtitle}
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
        <button
          type="button"
          onClick={() => handleRunAnalysis("", true)}
          disabled={running}
          className="btn-primary inline-flex h-9 items-center gap-2 rounded-[9px] px-4 text-[12.5px] font-medium cursor-pointer"
        >
          {running ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4" />
          )}
          <span>Bangun Solusi &amp; Harga</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("discuss")}
          className="btn-secondary inline-flex h-9 items-center gap-1.5 rounded-[9px] px-3.5 text-[12.5px] font-medium cursor-pointer"
        >
          <MessageSquare className="h-3.5 w-3.5" />
          <span>Bedah &amp; Diskusi dulu</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-[calc(100vh-56px)]">
      {/* Compact Sticky Header */}
      <header className="sticky top-14 z-20 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-6 py-2.5">
          {/* Left: Back, Monogram, Title + Status dot pill */}
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to projects"
              className="btn-secondary flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
            </button>

            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bg-subtle)] font-mono text-[11px] font-semibold text-[var(--text-primary)]">
              {companyMonogram(project.client_label || project.title)}
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-[14.5px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                  {project.title}
                </h1>
                <span
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium"
                  style={{ backgroundColor: bp.bg, color: bp.fg }}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: bp.fg }}
                  />
                  {bp.label}
                </span>
                {om && (
                  <span
                    className="hidden shrink-0 items-center rounded-full px-2 py-0.5 text-[10.5px] font-medium sm:inline-flex"
                    style={{ backgroundColor: om.bg, color: om.fg }}
                  >
                    {om.label}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 text-[11.5px] text-[var(--text-muted)]">
                <span className="truncate">
                  {project.client_label || analysis?.detected_industry || "Enterprise RFP"}
                </span>
                {analysis && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[10.5px] text-[var(--text-secondary)]">
                      v{analysis.version} · {analysis.llm_provider_used}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Right: Trace, Language, Win/Loss, Steer & Re-run, Export */}
          <div className="flex flex-wrap items-center gap-1.5">
            {!isDemo && !hasByokKey && (
              <button
                type="button"
                onClick={onOpenVault}
                className="inline-flex h-8 items-center rounded-[8px] bg-[var(--status-warn-bg)] px-2.5 text-[11.5px] font-medium text-[var(--status-warn)] cursor-pointer"
                title={activeModelLabel}
              >
                Add API key
              </button>
            )}

            {/* Expandable Trace Toggle */}
            {(running || analysis) && (
              <button
                type="button"
                onClick={() => setTraceOpen((v) => !v)}
                aria-expanded={traceOpen}
                className={`inline-flex h-8 items-center gap-1.5 rounded-[8px] border px-2.5 text-[12px] font-medium transition-colors cursor-pointer ${
                  traceOpen || running
                    ? "border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                    : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                }`}
                title="Toggle live agent trace"
              >
                {running ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-strong)]" />
                ) : (
                  <Activity className="h-3.5 w-3.5 text-[var(--accent-strong)]" />
                )}
                <span>Trace</span>
              </button>
            )}

            {/* Custom Language Select (no giant native Windows arrow) */}
            <div className="relative">
              <select
                value={lang}
                onChange={(e) => setLang(e.target.value as OutputLanguage)}
                aria-label="Output language"
                className="input-field h-8 appearance-none pl-2.5 pr-6 font-mono text-[11.5px] font-medium text-[var(--text-secondary)] cursor-pointer"
              >
                <option value="id">ID</option>
                <option value="en">EN</option>
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-1.5 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--text-muted)]"
                strokeWidth={2}
              />
            </div>

            {/* Win/Loss Outcome Popover */}
            <div className="relative" ref={outcomeMenuRef}>
              <button
                type="button"
                onClick={() => {
                  setExportMenuOpen(false);
                  setOutcomeMenuOpen((v) => !v);
                }}
                className="btn-secondary inline-flex h-8 items-center gap-1.5 rounded-[8px] px-2.5 text-[12px] font-medium cursor-pointer"
              >
                <Trophy className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <span className="hidden sm:inline">{om ? om.label : "Win/Loss"}</span>
              </button>

              <AnimatePresence>
                {outcomeMenuOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.14 }}
                    className="glass-panel absolute right-0 top-10 z-40 w-[280px] rounded-[12px] p-3.5"
                  >
                    <div className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                      Record tender outcome
                    </div>
                    <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                      Teaches AI memory for future similar bids.
                    </p>

                    <div className="mt-3 grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: "won", label: "Won" },
                          { id: "lost", label: "Lost" },
                          { id: "no_bid", label: "No-Bid" },
                        ] as const
                      ).map((opt) => {
                        const active = outcomeDraft.toLowerCase() === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setOutcomeDraft(opt.id)}
                            className={`h-8 rounded-[8px] border text-[12px] font-medium transition-colors cursor-pointer ${
                              active
                                ? "border-[var(--cta-bg)] bg-[var(--cta-bg)] text-[var(--cta-fg)]"
                                : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>

                    <textarea
                      rows={2}
                      value={outcomeReason}
                      onChange={(e) => setOutcomeReason(e.target.value)}
                      placeholder="Short win/loss reason (price, SLA, compliance)..."
                      className="input-field mt-2.5 w-full resize-none px-2.5 py-2 text-[12px]"
                    />

                    <div className="mt-2.5 flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setOutcomeMenuOpen(false)}
                        className="btn-secondary h-7 rounded-[7px] px-2.5 text-[11.5px] font-medium cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveOutcome}
                        disabled={savingOutcome}
                        className="btn-primary inline-flex h-7 items-center gap-1 rounded-[7px] px-3 text-[11.5px] font-medium cursor-pointer"
                      >
                        {savingOutcome && <Loader2 className="h-3 w-3 animate-spin" />}
                        Save
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Steer & Re-run Drawer Trigger */}
            <button
              type="button"
              onClick={() => setSteerOpen(true)}
              disabled={running}
              className="btn-secondary inline-flex h-8 items-center gap-1.5 rounded-[8px] px-2.5 text-[12px] font-medium cursor-pointer"
            >
              {running ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <SlidersHorizontal className="h-3.5 w-3.5" />
              )}
              <span className="hidden md:inline">Steer &amp; Re-run</span>
            </button>

            {/* Single Grouped Export Dropdown */}
            {analysis && (
              <div className="relative" ref={exportMenuRef}>
                <button
                  type="button"
                  onClick={() => {
                    setOutcomeMenuOpen(false);
                    setExportMenuOpen((v) => !v);
                  }}
                  disabled={Boolean(exportingKey)}
                  className="btn-primary inline-flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-[12px] font-medium cursor-pointer"
                >
                  {exportingKey ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  <span>Export</span>
                  <ChevronDown className="h-3 w-3 opacity-80" strokeWidth={2} />
                </button>

                <AnimatePresence>
                  {exportMenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.98 }}
                      transition={{ duration: 0.14 }}
                      className="glass-panel absolute right-0 top-10 z-40 w-[264px] rounded-[12px] py-1.5"
                    >
                      <div className="px-3 pb-1 pt-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">
                            Client-Safe Pack
                          </span>
                          <span className="text-[10.5px] text-[var(--accent-strong)]">
                            Safe to send
                          </span>
                        </div>
                      </div>
                      {clientExportItems.map((item) => {
                        const Icon = item.icon;
                        return (
                          <button
                            key={`c-${item.fmt}`}
                            type="button"
                            onClick={() => handleExport(item.fmt, "client")}
                            className="flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-[var(--bg-subtle)] cursor-pointer"
                          >
                            <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                            <div className="min-w-0 flex-1">
                              <div className="text-[12px] font-medium text-[var(--text-primary)]">
                                {item.label}
                              </div>
                              <div className="text-[10.5px] text-[var(--text-muted)]">
                                {item.meta}
                              </div>
                            </div>
                          </button>
                        );
                      })}

                      <div className="my-1.5 border-t border-[var(--border-hairline)]" />

                      <div className="px-3 pb-1 pt-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">
                            Internal CFO Pack
                          </span>
                          <span className="text-[10.5px] text-[var(--status-warn)]">
                            Confidential
                          </span>
                        </div>
                      </div>
                      {internalExportItems.map((item) => {
                        const Icon = item.icon;
                        return (
                          <button
                            key={`i-${item.fmt}`}
                            type="button"
                            onClick={() => handleExport(item.fmt, "internal")}
                            className="flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-[var(--bg-subtle)] cursor-pointer"
                          >
                            <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                            <div className="min-w-0 flex-1">
                              <div className="text-[12px] font-medium text-[var(--text-primary)]">
                                {item.label}
                              </div>
                              <div className="text-[10.5px] text-[var(--text-muted)]">
                                {item.meta}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Full-Width Canvas */}
      <main className="mx-auto max-w-[1440px] space-y-5 px-6 py-5">
        {/* Expandable Trace Rail — ONLY visible when streaming or clicked */}
        <AnimatePresence>
          {(running || traceOpen) && (running || analysis) && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <LivePipelineRail
                isStreaming={running}
                streamEvents={streamEvents}
                activeStep={activeStep}
                elapsedSeconds={runElapsed}
                nodeTraces={analysis?.node_traces || []}
                revisionCount={analysis?.revision_count || 0}
                piiRedactedCount={analysis?.pii_redacted_count || 0}
                memorySourcesUsed={analysis?.memory_sources_used || []}
                llmProviderUsed={analysis?.llm_provider_used}
                bidReadinessScore={analysis?.bid_readiness_score ?? null}
                compactPostRun={false}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {runError && !running && (
          <div className="flex items-start justify-between gap-3 rounded-[12px] bg-[var(--status-danger-bg)] px-4 py-3 text-[12.5px] text-[var(--status-danger)]">
            <div>
              <strong className="font-semibold">Live AI analysis failed:</strong>{" "}
              {runError}
            </div>
            <button
              type="button"
              onClick={() => setRunError(null)}
              className="shrink-0 text-[12px] font-medium underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* 5-Step Guided Horizontal Stepper + Quiet Currency Switch */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="overflow-x-auto pb-0.5">
            <SegmentedControl<CanonicalWorkspaceTab>
              layoutGroup="ws-step"
              value={activeTab}
              onChange={setActiveTab}
              options={stepOptions}
            />
          </div>

          <SegmentedControl<CurrencyCode>
            layoutGroup="ws-cur"
            size="sm"
            value={currency}
            onChange={setCurrency}
            options={[
              { id: "IDR", label: "IDR" },
              { id: "USD", label: "USD" },
            ]}
          />
        </div>

        {/* Active Step Canvas */}
        <AnimatePresence mode="wait">
          <FocusStage stageKey={activeTab}>
            {/* ============================================================= */}
            {/* STEP 1: BAHAN & TANYA (Sources + Grounded Tender Q&A)         */}
            {/* ============================================================= */}
            {activeTab === "intake" && (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_1.15fr]">
                {/* Left: Sources List + Upload & Notes */}
                <section className="surface-card flex flex-col overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-5 py-4">
                    <div>
                      <h2 className="text-[14.5px] font-semibold tracking-tight text-[var(--text-primary)]">
                        Sumber dokumen tender
                      </h2>
                      <p className="text-[12px] text-[var(--text-muted)] tabular-nums">
                        {project.sources.length} source{project.sources.length === 1 ? "" : "s"}
                        {project.chunk_count ? ` · ${project.chunk_count} indexed chunks` : ""}
                        {project.ocr_pages_count ? ` · ${project.ocr_pages_count} OCR pages` : ""}
                      </p>
                    </div>
                    <div>
                      <input
                        ref={intakeUploadRef}
                        type="file"
                        multiple
                        accept=".pdf,.docx,.pptx,.xlsx,.csv,.txt,.md,.eml"
                        onChange={(e) => handleUploadSources(e.target.files)}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => intakeUploadRef.current?.click()}
                        disabled={ingesting}
                        className="btn-secondary inline-flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-[12px] font-medium cursor-pointer"
                      >
                        {ingesting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Upload className="h-3.5 w-3.5" />
                        )}
                        <span>Upload</span>
                      </button>
                    </div>
                  </div>

                  {project.sources.length > 0 ? (
                    <div className="divide-y divide-[var(--border-hairline)]">
                      {project.sources.map((s, idx) => {
                        const ocrCount =
                          (s as { ocr_pages_count?: number; ocr_pages?: number }).ocr_pages_count ??
                          s.ocr_pages ??
                          0;
                        return (
                          <div key={`${s.filename || "src"}-${idx}`} className="px-5 py-3.5">
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex min-w-0 items-start gap-2.5">
                                <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                                <div className="min-w-0">
                                  <div className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                                    {s.filename || s.title || `Source ${idx + 1}`}
                                  </div>
                                  {s.excerpt && (
                                    <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-[var(--text-muted)]">
                                      {s.excerpt}
                                    </p>
                                  )}
                                </div>
                              </div>
                              <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                                {s.page_count ? (
                                  <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10.5px] tabular-nums text-[var(--text-secondary)]">
                                    {s.page_count} hal
                                  </span>
                                ) : null}
                                {ocrCount > 0 ? (
                                  <span
                                    className="rounded-full px-2 py-0.5 font-mono text-[10.5px] tabular-nums font-medium"
                                    style={{
                                      backgroundColor: "var(--accent-soft)",
                                      color: "var(--accent-strong)",
                                    }}
                                  >
                                    OCR {ocrCount}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="px-5 py-10 text-center text-[12.5px] text-[var(--text-muted)]">
                      No attached files yet. Upload a KAK, TOR, PDF, or addendum above.
                    </div>
                  )}

                  {/* Add Scope Note */}
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const ok = await handleAddNote(intakeNoteTitle, intakeNoteBody);
                      if (ok) setIntakeNoteBody("");
                    }}
                    className="mt-auto border-t border-[var(--border-hairline)] bg-[var(--bg-app)]/50 px-5 py-4 space-y-2.5"
                  >
                    <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                      Tambah catatan / addendum email
                    </div>
                    <input
                      type="text"
                      value={intakeNoteTitle}
                      onChange={(e) => setIntakeNoteTitle(e.target.value)}
                      placeholder="Judul catatan"
                      className="input-field h-8 w-full px-3 text-[12px]"
                    />
                    <textarea
                      rows={2}
                      value={intakeNoteBody}
                      onChange={(e) => setIntakeNoteBody(e.target.value)}
                      placeholder="Tempel klarifikasi email, hasil aanwijzing, atau revisi scope..."
                      className="input-field w-full resize-none px-3 py-2 text-[12px]"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="submit"
                        disabled={ingesting || intakeNoteBody.trim().length < 10}
                        className="btn-secondary inline-flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-[12px] font-medium cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Save note</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab("discuss")}
                        className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent-strong)] hover:underline cursor-pointer"
                      >
                        <span>Lanjut ke Bedah &amp; Diskusi</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </form>
                </section>

                {/* Right: Tanya Dokumen Tender Ini (Grounded Citation Q&A) */}
                <section className="surface-card flex min-h-[460px] flex-col overflow-hidden">
                  <div className="border-b border-[var(--border-hairline)] px-5 py-4">
                    <h2 className="text-[14.5px] font-semibold tracking-tight text-[var(--text-primary)]">
                      Tanya Dokumen Tender Ini
                    </h2>
                    <p className="text-[12px] text-[var(--text-muted)]">
                      Grounded answers with clickable page citations directly from uploaded sources.
                    </p>
                  </div>

                  <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
                    {qaTurns.length === 0 ? (
                      <div className="space-y-4 py-6">
                        <div className="text-[12.5px] text-[var(--text-muted)]">
                          Ask a specific question about clauses, SLA, penalty terms, or hardware counts:
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {DEFAULT_QA_PROMPTS.map((prompt) => (
                            <button
                              key={prompt}
                              type="button"
                              onClick={() => handleAskTender(prompt)}
                              disabled={askingQa}
                              className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 px-3 py-1.5 text-left text-[12px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              {prompt}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      qaTurns.map((turn) => {
                        const selectedCite =
                          activeCitation && activeCitation.turnId === turn.id
                            ? turn.citations.find(
                                (c, idx) => (c.cite_id || String(idx)) === activeCitation.citeId,
                              )
                            : null;
                        return (
                          <div key={turn.id} className="space-y-2.5 border-b border-[var(--border-hairline)] pb-4 last:border-b-0 last:pb-0">
                            <div className="flex justify-end">
                              <div className="max-w-[85%] rounded-[12px] bg-[var(--cta-bg)] px-3.5 py-2 text-[12.5px] text-[var(--cta-fg)]">
                                {turn.question}
                              </div>
                            </div>
                            <div className="space-y-2">
                              <div className="surface-recessed px-3.5 py-3 text-[12.5px] leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap">
                                {turn.answer}
                              </div>
                              {turn.citations.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {turn.citations.map((c, idx) => {
                                    const cid = c.cite_id || String(idx);
                                    const active =
                                      activeCitation?.turnId === turn.id &&
                                      activeCitation?.citeId === cid;
                                    return (
                                      <button
                                        key={`${turn.id}-${cid}-${idx}`}
                                        type="button"
                                        onClick={() =>
                                          setActiveCitation(
                                            active ? null : { turnId: turn.id, citeId: cid },
                                          )
                                        }
                                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium tabular-nums transition-colors cursor-pointer ${
                                          active
                                            ? "bg-[var(--accent-strong)] text-white"
                                            : "bg-[var(--accent-soft)] text-[var(--accent-strong)] hover:opacity-85"
                                        }`}
                                      >
                                        <span>Hal {c.page_number || 1}</span>
                                        {c.filename && (
                                          <span className="max-w-[110px] truncate opacity-80">
                                            · {c.filename}
                                          </span>
                                        )}
                                      </button>
                                    );
                                  })}
                                  <span className="ml-auto font-mono text-[10.5px] text-[var(--text-muted)]">
                                    {turn.provider}
                                  </span>
                                </div>
                              )}
                              {selectedCite && (
                                <div className="rounded-[10px] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-[12px]">
                                  <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[var(--text-secondary)]">
                                    <span className="truncate">
                                      {selectedCite.filename} · Halaman {selectedCite.page_number}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => setActiveCitation(null)}
                                      className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                                      aria-label="Close citation preview"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  </div>
                                  <p className="mt-1 leading-relaxed text-[var(--text-muted)]">
                                    {selectedCite.excerpt}
                                  </p>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}

                    {askingQa && (
                      <div className="inline-flex items-center gap-2 text-[12px] text-[var(--text-muted)]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Searching tender passages &amp; citing pages...</span>
                      </div>
                    )}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleAskTender();
                    }}
                    className="flex items-center gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-app)]/50 px-4 py-3"
                  >
                    <input
                      type="text"
                      value={qaInput}
                      onChange={(e) => setQaInput(e.target.value)}
                      placeholder="Tanyakan klausul, SLA, perangkat, atau penalti..."
                      className="input-field h-9 flex-1 px-3 text-[12.5px]"
                    />
                    <button
                      type="submit"
                      disabled={askingQa || qaInput.trim().length < 3}
                      className="btn-primary inline-flex h-9 items-center gap-1.5 rounded-[9px] px-3.5 text-[12px] font-medium cursor-pointer"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Tanya</span>
                    </button>
                  </form>
                </section>
              </div>
            )}

            {/* ============================================================= */}
            {/* STEP 2: BEDAH & DISKUSI (Go/No-Go Scorecard + AI Chat)        */}
            {/* ============================================================= */}
            {activeTab === "discuss" && (
              <>
                {!shred && discussionTurns.length === 0 ? (
                  <div className="surface-card px-6 py-16 text-center">
                    <h2 className="text-[15.5px] font-semibold tracking-tight text-[var(--text-primary)]">
                      Ready to shred &amp; discuss this tender
                    </h2>
                    <p className="mx-auto mt-1.5 max-w-[480px] text-[13px] text-[var(--text-muted)]">
                      Start an interactive strategy discussion to align win themes, commercial posture, and OpEx/CapEx constraints before running the full multi-agent architecture and BoQ pipeline.
                    </p>
                    <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          handleDiscussSend(
                            "Tolong bedah poin wajib, risiko utama, dan rekomendasi strategi Go/No-Go untuk tender ini.",
                          )
                        }
                        disabled={discussing || running}
                        className="btn-primary inline-flex h-9 items-center gap-2 rounded-[9px] px-4 text-[12.5px] font-medium cursor-pointer"
                      >
                        {discussing ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <MessageSquare className="h-4 w-4" />
                        )}
                        <span>Bedah &amp; Diskusi dengan AI</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRunAnalysis("", true)}
                        disabled={running}
                        className="btn-secondary inline-flex h-9 items-center gap-1.5 rounded-[9px] px-4 text-[12.5px] font-medium cursor-pointer"
                      >
                        <span>Bangun Solusi &amp; Harga</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-5 lg:grid-cols-[0.95fr_1.15fr]">
                    {/* Left: Go/No-Go Scorecard */}
                    <section className="surface-card flex flex-col overflow-hidden">
                      <div className="flex items-start justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-4">
                        <div>
                          <h2 className="text-[14.5px] font-semibold tracking-tight text-[var(--text-primary)]">
                            Go / No-Go Scorecard
                          </h2>
                          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                            {shred?.detected_industry || analysis?.detected_industry || "Enterprise"}
                            {shred?.detected_contract_months
                              ? ` · ${shred.detected_contract_months} months`
                              : ""}
                          </p>
                        </div>
                        <div className="flex items-center gap-2.5">
                          {typeof shred?.go_no_go_score === "number" && (
                            <span className="font-mono text-[24px] font-semibold leading-none tracking-tight text-[var(--text-primary)] tabular-nums">
                              <AnimatedNumber
                                value={shred.go_no_go_score}
                                format={(n) => String(Math.round(n))}
                              />
                            </span>
                          )}
                          <span
                            className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11.5px] font-medium"
                            style={{ backgroundColor: gng.bg, color: gng.fg }}
                          >
                            {gng.label}
                          </span>
                        </div>
                      </div>

                      <div className="divide-y divide-[var(--border-hairline)]">
                        {/* Mandatory Clauses */}
                        <div className="px-5 py-4">
                          <div className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                            Mandatory clauses ({shred?.mandatory_clauses?.length || 0})
                          </div>
                          {shred?.mandatory_clauses && shred.mandatory_clauses.length > 0 ? (
                            <ul className="mt-2.5 space-y-2">
                              {shred.mandatory_clauses.map((mc, idx) => (
                                <li
                                  key={idx}
                                  className="flex items-start justify-between gap-2.5 text-[12.5px] leading-snug text-[var(--text-secondary)]"
                                >
                                  <span className="flex min-w-0 items-start gap-2">
                                    <span
                                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                                      style={{
                                        backgroundColor:
                                          (mc.risk || "").toLowerCase().includes("high")
                                            ? "var(--status-danger)"
                                            : "var(--status-warn)",
                                      }}
                                    />
                                    <span>{mc.clause}</span>
                                  </span>
                                  {mc.source_page ? (
                                    <span className="shrink-0 rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10.5px] tabular-nums text-[var(--text-muted)]">
                                      Hal {mc.source_page}
                                    </span>
                                  ) : null}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="mt-1.5 text-[12px] text-[var(--text-muted)]">
                              Run full analysis or ask in discussion to surface mandatory pass/fail items.
                            </p>
                          )}
                        </div>

                        {/* Scope Highlights */}
                        <div className="px-5 py-4">
                          <div className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                            Scope highlights
                          </div>
                          {shred?.scope_highlights && shred.scope_highlights.length > 0 ? (
                            <ul className="mt-2 space-y-1.5 text-[12.5px] text-[var(--text-secondary)]">
                              {shred.scope_highlights.map((item, idx) => (
                                <li key={idx} className="flex items-start gap-2">
                                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-strong)]" />
                                  <span>{item}</span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="mt-1.5 text-[12px] text-[var(--text-muted)]">
                              {project.brief_text.slice(0, 220) || "No scope summary yet."}
                            </p>
                          )}
                        </div>

                        {/* Key Risks */}
                        {shred?.key_risks && shred.key_risks.length > 0 && (
                          <div className="px-5 py-4">
                            <div className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                              Key risks
                            </div>
                            <ul className="mt-2 space-y-1.5 text-[12.5px] text-[var(--text-secondary)]">
                              {shred.key_risks.map((risk, idx) => (
                                <li key={idx} className="flex items-start gap-2">
                                  <span
                                    className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                                    style={{ backgroundColor: "var(--status-danger)" }}
                                  />
                                  <span>{risk}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    </section>

                    {/* Right: Interactive AI Discussion Chat */}
                    <section className="surface-card flex min-h-[500px] flex-col overflow-hidden">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-5 py-4">
                        <div>
                          <h2 className="text-[14.5px] font-semibold tracking-tight text-[var(--text-primary)]">
                            Diskusi Strategi AI
                          </h2>
                          <p className="text-[12px] text-[var(--text-muted)]">
                            Align pricing posture, delivery risks, and preferences before solutioning.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRunAnalysis("", true)}
                          disabled={running}
                          className="btn-primary inline-flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-[12px] font-medium cursor-pointer"
                        >
                          {running ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : null}
                          <span>Bangun Solusi &amp; Harga</span>
                          {!running && <ArrowRight className="h-3.5 w-3.5" />}
                        </button>
                      </div>

                      <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4 max-h-[420px]">
                        {discussionTurns.map((turn, idx) => {
                          const isUser = turn.role === "user";
                          return (
                            <div
                              key={turn.msg_id || `turn-${idx}`}
                              className={`flex ${isUser ? "justify-end" : "justify-start"}`}
                            >
                              <div
                                className={`max-w-[86%] rounded-[12px] px-3.5 py-2.5 text-[12.5px] leading-relaxed whitespace-pre-wrap ${
                                  isUser
                                    ? "bg-[var(--cta-bg)] text-[var(--cta-fg)]"
                                    : "surface-recessed text-[var(--text-primary)]"
                                }`}
                              >
                                {turn.content}
                              </div>
                            </div>
                          );
                        })}

                        {pendingUserMsg && (
                          <div className="flex justify-end">
                            <div className="max-w-[86%] rounded-[12px] bg-[var(--cta-bg)] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-[var(--cta-fg)] opacity-85">
                              {pendingUserMsg.content}
                            </div>
                          </div>
                        )}

                        {discussing && (
                          <div className="inline-flex items-center gap-2 text-[12px] text-[var(--text-muted)]">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>AI architect is thinking...</span>
                          </div>
                        )}
                        <div ref={discussEndRef} />
                      </div>

                      {/* Quick-Reply Chips + Input */}
                      <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-app)]/50 px-4 py-3 space-y-2.5">
                        {lastAssistantQuickReplies.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {lastAssistantQuickReplies.slice(0, 4).map((chip) => (
                              <button
                                key={chip}
                                type="button"
                                onClick={() => handleDiscussSend(chip)}
                                disabled={discussing}
                                className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                {chip}
                              </button>
                            ))}
                          </div>
                        )}

                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            handleDiscussSend();
                          }}
                          className="flex items-center gap-2"
                        >
                          <input
                            type="text"
                            value={discussInput}
                            onChange={(e) => setDiscussInput(e.target.value)}
                            placeholder="Berikan arahan strategi, target margin, atau batasan teknis..."
                            className="input-field h-9 flex-1 px-3 text-[12.5px]"
                          />
                          <button
                            type="submit"
                            disabled={discussing || !discussInput.trim()}
                            className="btn-secondary inline-flex h-9 items-center gap-1.5 rounded-[9px] px-3.5 text-[12px] font-medium cursor-pointer"
                          >
                            <Send className="h-3.5 w-3.5" />
                            <span>Send</span>
                          </button>
                        </form>
                      </div>
                    </section>
                  </div>
                )}
              </>
            )}

            {/* ============================================================= */}
            {/* STEP 3: SOLUSI & RISIKO                                       */}
            {/* ============================================================= */}
            {activeTab === "solution" && (
              <>
                {!analysis ? (
                  renderAnalysisEmptyState(
                    "No solution architecture generated yet",
                    "Run the multi-agent pipeline to generate the compliance heatmap, architecture ADR diagram, Aanwijzing questions, risk register, and implementation plan.",
                  )
                ) : (
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <SegmentedControl<SolutionSubTab>
                        layoutGroup="sol-sub"
                        size="sm"
                        value={solutionSubTab}
                        onChange={setSolutionSubTab}
                        options={[
                          {
                            id: "compliance",
                            label: "Compliance & Arsitektur",
                            badge: analysis.compliance_matrix?.length || undefined,
                          },
                          {
                            id: "aanwijzing",
                            label: "Aanwijzing & Risiko 4×3",
                            badge: analysis.aanwijzing_questions?.length || undefined,
                          },
                        ]}
                      />
                      <button
                        type="button"
                        onClick={() => setActiveTab("dealdesk")}
                        className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent-strong)] hover:underline cursor-pointer"
                      >
                        <span>Lanjut ke Deal Desk</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {solutionSubTab === "compliance" ? (
                      <ComplianceMatrixView
                        analysis={analysis}
                        isDark={isDark}
                        notify={notify}
                      />
                    ) : (
                      <AanwijzingWarRoom
                        project={project}
                        analysis={analysis}
                        ingesting={ingesting}
                        onUploadFiles={handleUploadSources}
                        onAddNote={handleAddNote}
                        notify={notify}
                      />
                    )}

                    {/* Implementation Plan Strip (moved cleanly out of Deal Desk) */}
                    {analysis.implementation_plan && analysis.implementation_plan.length > 0 && (
                      <section className="surface-card overflow-hidden">
                        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-3.5">
                          <h2 className="text-[14px] font-semibold tracking-tight text-[var(--text-primary)]">
                            Implementation plan
                          </h2>
                          <span className="font-mono text-[11.5px] tabular-nums text-[var(--text-muted)]">
                            {analysis.implementation_plan.length} phases
                          </span>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full border-collapse text-left text-[12.5px]">
                            <thead>
                              <tr className="border-b border-[var(--border-hairline)] text-[11.5px] font-medium text-[var(--text-muted)]">
                                <th className="px-5 py-2.5">Phase</th>
                                <th className="px-4 py-2.5">Milestone</th>
                                <th className="px-4 py-2.5">Owner</th>
                                <th className="px-4 py-2.5">Deliverable</th>
                                <th className="px-5 py-2.5">Success KPI</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--border-hairline)]">
                              {analysis.implementation_plan.map((phase, idx) => (
                                <tr key={`${phase.phase}-${idx}`}>
                                  <td className="px-5 py-3 font-mono text-[12px] font-medium text-[var(--text-primary)] whitespace-nowrap">
                                    {phase.phase}
                                  </td>
                                  <td className="px-4 py-3 text-[var(--text-primary)]">
                                    {phase.milestone}
                                  </td>
                                  <td className="px-4 py-3 text-[var(--text-secondary)] whitespace-nowrap">
                                    {phase.owner}
                                  </td>
                                  <td className="px-4 py-3 text-[var(--text-secondary)]">
                                    {phase.deliverable}
                                  </td>
                                  <td className="px-5 py-3 text-[var(--text-muted)]">
                                    {phase.success_kpi}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </section>
                    )}

                    {/* 3-Persona Critique (Procurement · CIO · CFO) */}
                    {personaCritiques.length > 0 && (
                      <section className="surface-card overflow-hidden">
                        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-3.5">
                          <div className="flex items-center gap-2">
                            <ShieldCheck className="h-4 w-4 text-[var(--accent-strong)]" />
                            <h2 className="text-[14px] font-semibold tracking-tight text-[var(--text-primary)]">
                              3-persona red-team critique
                            </h2>
                          </div>
                          <span className="text-[11.5px] text-[var(--text-muted)]">
                            Procurement · CIO · CFO
                          </span>
                        </div>
                        <div className="grid grid-cols-1 divide-y divide-[var(--border-hairline)] md:grid-cols-3 md:divide-x md:divide-y-0">
                          {personaCritiques.map((c, idx) => (
                            <div key={`${c.persona}-${idx}`} className="p-5 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                                  {c.persona}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  {c.score && (
                                    <span className="font-mono text-[11.5px] font-semibold tabular-nums text-[var(--text-primary)]">
                                      {c.score}
                                    </span>
                                  )}
                                  {c.verdict && (
                                    <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
                                      {c.verdict}
                                    </span>
                                  )}
                                </div>
                              </div>
                              {c.summary && (
                                <p className="text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                                  {c.summary}
                                </p>
                              )}
                              {c.points.length > 0 && (
                                <ul className="space-y-1 pt-1 text-[12px] text-[var(--text-muted)]">
                                  {c.points.map((pt, pIdx) => (
                                    <li key={pIdx} className="flex items-start gap-2">
                                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[var(--border-strong)]" />
                                      <span>{pt}</span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    {/* Precedent Projects Strip */}
                    {analysis.precedent_projects && analysis.precedent_projects.length > 0 && (
                      <section className="surface-card overflow-hidden">
                        <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] px-5 py-3.5">
                          <History className="h-4 w-4 text-[var(--text-muted)]" />
                          <h2 className="text-[14px] font-semibold tracking-tight text-[var(--text-primary)]">
                            Precedent projects
                          </h2>
                        </div>
                        <div className="divide-y divide-[var(--border-hairline)]">
                          {analysis.precedent_projects.map((pp, idx) => {
                            const pm = outcomePill(pp.outcome_status);
                            return (
                              <div
                                key={`${pp.id || "prec"}-${idx}`}
                                className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[12.5px]"
                              >
                                <div className="flex min-w-0 items-center gap-2.5">
                                  <Briefcase className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                                  <span className="truncate font-medium text-[var(--text-primary)]">
                                    {pp.title || pp.client_label || `Precedent #${idx + 1}`}
                                  </span>
                                  {pp.client_label && pp.title && (
                                    <span className="hidden truncate text-[var(--text-muted)] sm:inline">
                                      · {pp.client_label}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2">
                                  {typeof pp.similarity === "number" && (
                                    <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                                      {Math.round(
                                        pp.similarity <= 1 ? pp.similarity * 100 : pp.similarity,
                                      )}
                                      % match
                                    </span>
                                  )}
                                  {pm && (
                                    <span
                                      className="rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                                      style={{ backgroundColor: pm.bg, color: pm.fg }}
                                    >
                                      {pm.label}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    )}
                  </div>
                )}
              </>
            )}

            {/* ============================================================= */}
            {/* STEP 4: DEAL DESK                                             */}
            {/* ============================================================= */}
            {activeTab === "dealdesk" && (
              <>
                {!analysis ? (
                  renderAnalysisEmptyState(
                    "No commercial BoQ generated yet",
                    "Run the multi-agent pipeline to size the BoQ against your rate card, model margins, PPN, and multi-year OpEx scenarios.",
                  )
                ) : (
                  <DealDeskSimulator
                    project={project}
                    analysis={analysis}
                    catalogSkus={catalogSkus}
                    currency={currency}
                    contractMonths={contractMonths}
                    discountPct={discountPct}
                    ppnPct={ppnPct}
                    usdFxRate={usdFxRate}
                    onContractMonthsChange={handleContractMonthsChange}
                    onDiscountPctChange={handleDiscountPctChange}
                    onPpnPctChange={handlePpnPctChange}
                    onUsdFxRateChange={handleUsdFxRateChange}
                    rows={builderRows}
                    onRowsChange={handleRowsChange}
                    saving={savingBoq}
                    dirty={builderDirty}
                    onSave={handleSaveBoq}
                    onReset={handleResetBoq}
                  />
                )}
              </>
            )}

            {/* ============================================================= */}
            {/* STEP 5: PITCH & EXPORT                                        */}
            {/* ============================================================= */}
            {activeTab === "export" && (
              <>
                {!analysis ? (
                  renderAnalysisEmptyState(
                    "No pitch deck or deliverables ready yet",
                    "Build your solution and commercial BoQ first to unlock the live deck preview and Client-Safe / Internal CFO export packs.",
                  )
                ) : (
                  <div className="space-y-5">
                    {/* 2-Card Download Panel: Client-Safe Pack vs Internal CFO Pack */}
                    <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      {/* Client-Safe Pack */}
                      <div className="surface-card overflow-hidden">
                        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-3.5">
                          <div>
                            <h2 className="text-[14px] font-semibold tracking-tight text-[var(--text-primary)]">
                              Client-Safe Pack
                            </h2>
                            <p className="text-[11.5px] text-[var(--text-muted)]">
                              Safe to share externally with customer procurement.
                            </p>
                          </div>
                          <span
                            className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                            style={{
                              backgroundColor: "var(--accent-soft)",
                              color: "var(--accent-strong)",
                            }}
                          >
                            Safe to send
                          </span>
                        </div>
                        <div className="divide-y divide-[var(--border-hairline)]">
                          {clientExportItems.map((item) => {
                            const Icon = item.icon;
                            const isLoading = exportingKey === `${item.fmt}-client`;
                            return (
                              <button
                                key={`panel-c-${item.fmt}`}
                                type="button"
                                onClick={() => handleExport(item.fmt, "client")}
                                disabled={Boolean(exportingKey)}
                                className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-[var(--bg-subtle)]/55 cursor-pointer"
                              >
                                <div className="flex min-w-0 items-center gap-3">
                                  <Icon className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                                  <div className="min-w-0">
                                    <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                                      {item.label}
                                    </div>
                                    <div className="text-[11px] text-[var(--text-muted)]">
                                      {item.meta}
                                    </div>
                                  </div>
                                </div>
                                {isLoading ? (
                                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--accent-strong)]" />
                                ) : (
                                  <Download className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Internal CFO Pack */}
                      <div className="surface-card overflow-hidden">
                        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-3.5">
                          <div>
                            <h2 className="text-[14px] font-semibold tracking-tight text-[var(--text-primary)]">
                              Internal CFO Pack
                            </h2>
                            <p className="text-[11.5px] text-[var(--text-muted)]">
                              Includes unit COGS, gross margins, PPN &amp; red-team risks.
                            </p>
                          </div>
                          <span
                            className="rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                            style={{
                              backgroundColor: "var(--status-warn-bg)",
                              color: "var(--status-warn)",
                            }}
                          >
                            Confidential
                          </span>
                        </div>
                        <div className="divide-y divide-[var(--border-hairline)]">
                          {internalExportItems.map((item) => {
                            const Icon = item.icon;
                            const isLoading = exportingKey === `${item.fmt}-internal`;
                            return (
                              <button
                                key={`panel-i-${item.fmt}`}
                                type="button"
                                onClick={() => handleExport(item.fmt, "internal")}
                                disabled={Boolean(exportingKey)}
                                className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-[var(--bg-subtle)]/55 cursor-pointer"
                              >
                                <div className="flex min-w-0 items-center gap-3">
                                  <Icon className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                                  <div className="min-w-0">
                                    <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                                      {item.label}
                                    </div>
                                    <div className="text-[11px] text-[var(--text-muted)]">
                                      {item.meta}
                                    </div>
                                  </div>
                                </div>
                                {isLoading ? (
                                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--status-warn)]" />
                                ) : (
                                  <Download className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </section>

                    <LiveProposalDeckPreview
                      projectTitle={project.title}
                      slides={analysis.slides}
                      analysis={analysis}
                      onDownloadPptx={() => handleExport("pptx", "client")}
                    />
                  </div>
                )}
              </>
            )}
          </FocusStage>
        </AnimatePresence>
      </main>

      {/* Steer & Re-run Slide-Over Drawer */}
      <SlideOverDrawer
        open={steerOpen}
        onClose={() => setSteerOpen(false)}
        title="Steer & re-run analysis"
        subtitle="Provide architectural guidance, manage context sources, or trigger a fresh live SSE pass."
        widthClass="max-w-[460px]"
        footer={
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => handleRunAnalysis("")}
              disabled={running}
              className="btn-secondary inline-flex h-9 items-center gap-1.5 rounded-[8px] px-3.5 text-[12.5px] font-medium cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {analysis ? "Re-run current brief" : "Run analysis"}
            </button>
            <button
              type="button"
              onClick={() => handleRunAnalysis(architectNote)}
              disabled={running || !architectNote.trim()}
              className="btn-primary inline-flex h-9 items-center gap-1.5 rounded-[8px] px-4 text-[12.5px] font-medium cursor-pointer"
            >
              {running ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Re-generate with note
            </button>
          </div>
        }
      >
        <div className="space-y-6">
          <div>
            <label
              htmlFor="steer-note-input"
              className="block text-[12.5px] font-medium text-[var(--text-primary)]"
            >
              Steering directive for AI architect
            </label>
            <textarea
              id="steer-note-input"
              rows={4}
              value={architectNote}
              onChange={(e) => setArchitectNote(e.target.value)}
              placeholder='e.g. "Shift to 100% OpEx 60-month term with zero OTC, include Managed SOC Tier 2, prioritize Tier-3 DC redundancy."'
              className="input-field mt-2 w-full p-3 text-[12.5px] leading-relaxed"
            />
            <p className="mt-1.5 text-[11.5px] text-[var(--text-muted)] tabular-nums">
              Uses current currency ({currency}), language ({lang.toUpperCase()}), term ({contractMonths} mo), discount ({discountPct}%), and PPN ({ppnPct}%).
            </p>
          </div>

          <div className="border-t border-[var(--border-hairline)] pt-5">
            <div className="flex items-center justify-between">
              <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
                Project context
              </span>
              <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-muted)]">
                {project.input_type}
              </span>
            </div>
            <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
              {analysis?.client_profile_summary ||
                project.brief_text.slice(0, 280) ||
                "Upload a KAK/TOR document or add scope notes below."}
            </p>
            <div className="mt-3 grid grid-cols-2 gap-3 text-[12px]">
              <div className="surface-recessed px-3 py-2">
                <div className="text-[11px] text-[var(--text-muted)]">Industry</div>
                <div className="mt-0.5 font-medium text-[var(--text-primary)]">
                  {analysis?.detected_industry || shred?.detected_industry || "—"}
                </div>
              </div>
              <div className="surface-recessed px-3 py-2">
                <div className="text-[11px] text-[var(--text-muted)]">Contract term</div>
                <div className="mt-0.5 font-mono font-medium text-[var(--text-primary)] tabular-nums">
                  {contractMonths} months
                </div>
              </div>
            </div>
          </div>

          <div className="border-t border-[var(--border-hairline)] pt-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
                Context sources ({project.sources.length})
              </span>
              <div>
                <input
                  ref={drawerUploadRef}
                  type="file"
                  multiple
                  accept=".pdf,.docx,.pptx,.xlsx,.csv,.txt,.md,.eml"
                  onChange={(e) => handleUploadSources(e.target.files)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => drawerUploadRef.current?.click()}
                  disabled={ingesting}
                  className="btn-secondary inline-flex h-7 items-center gap-1.5 rounded-[7px] px-2.5 text-[11.5px] font-medium cursor-pointer"
                >
                  {ingesting ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Upload className="h-3 w-3" />
                  )}
                  Upload
                </button>
              </div>
            </div>

            {project.sources.length > 0 ? (
              <div className="mt-2.5 divide-y divide-[var(--border-hairline)] rounded-[10px] border border-[var(--border-hairline)]">
                {project.sources.map((s, i) => (
                  <div key={i} className="flex items-start gap-2.5 px-3 py-2.5">
                    <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                    <div className="min-w-0">
                      <div className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                        {s.filename || s.title || `Source #${i + 1}`}
                      </div>
                      <div className="font-mono text-[10.5px] text-[var(--text-muted)]">
                        {s.source_type || "doc"}
                        {s.page_count ? ` · ${s.page_count} hal` : ""}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-[12px] text-[var(--text-muted)]">
                No documents attached yet.
              </p>
            )}
          </div>

          <div className="border-t border-[var(--border-hairline)] pt-5">
            <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
              Architect notes
            </span>

            {analysis?.architect_notes && analysis.architect_notes.length > 0 && (
              <ul className="mt-2 space-y-1.5 text-[12px] text-[var(--text-secondary)]">
                {analysis.architect_notes.map((n, i) => (
                  <li
                    key={i}
                    className="rounded-[8px] bg-[var(--bg-subtle)] px-3 py-2 leading-relaxed"
                  >
                    {n}
                  </li>
                ))}
              </ul>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await handleAddNote(drawerNoteTitle, drawerNoteBody);
                if (ok) setDrawerNoteBody("");
              }}
              className="mt-3 space-y-2"
            >
              <input
                type="text"
                value={drawerNoteTitle}
                onChange={(e) => setDrawerNoteTitle(e.target.value)}
                placeholder="Note title"
                className="input-field h-8 w-full px-3 text-[12px]"
              />
              <textarea
                rows={2}
                value={drawerNoteBody}
                onChange={(e) => setDrawerNoteBody(e.target.value)}
                placeholder="Append email addendum or tender note..."
                className="input-field w-full p-2.5 text-[12px]"
              />
              <button
                type="submit"
                disabled={ingesting || drawerNoteBody.trim().length < 10}
                className="btn-secondary inline-flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-[12px] font-medium cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Save note to brief
              </button>
            </form>
          </div>
        </div>
      </SlideOverDrawer>
    </div>
  );
}
