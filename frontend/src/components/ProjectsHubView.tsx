"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Search,
  Plus,
  Trash2,
  Loader2,
  Upload,
  FileText,
  X,
  ArrowUpRight,
  ArrowRight,
  ArrowLeft,
  Compass,
  List,
  LayoutGrid,
  Crosshair,
  AlertCircle,
  Paperclip,
  ChevronDown,
  RotateCcw,
} from "lucide-react";
import {
  ResponsiveContainer,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  ZAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from "recharts";
import type {
  CurrencyCode,
  ExecutionMode,
  InputType,
  OutputLanguage,
  PortfolioMetrics,
  ProjectRecord,
} from "@/lib/types";
import { companyMonogram, formatMoney, type StreamProgressEvent } from "@/lib/api";
import {
  AnimatedNumber,
  FocusStage,
  SegmentedControl,
  LivePipelineRail,
  EXECUTIVE_SPRING,
  FOCUS_EASE,
} from "@/components/ui/MotionPrimitives";

interface ProjectsHubViewProps {
  projects: ProjectRecord[];
  metrics: PortfolioMetrics;
  loading: boolean;
  isDemo: boolean;
  hasByokKey: boolean;
  activeModelLabel?: string;
  onOpenVault?: () => void;
  onSelectProject: (projectId: string) => void;
  onQuickLaunch: (
    payload: {
      title: string;
      client_label?: string;
      brief_text?: string;
      input_type: InputType;
      execution_mode: ExecutionMode;
      output_language: OutputLanguage;
      currency: CurrencyCode;
      contract_months: number;
      discount_pct?: number;
      files?: File[];
    },
    onStreamEvent?: (evt: StreamProgressEvent) => void,
  ) => Promise<void>;
  onShredLaunch?: (payload: {
    title: string;
    client_label?: string;
    brief_text?: string;
    input_type: InputType;
    output_language: OutputLanguage;
    currency: CurrencyCode;
    execution_mode: ExecutionMode;
    files?: File[];
  }) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  externalLaunchOpen?: boolean;
  onExternalLaunchHandled?: () => void;
}

type HubViewMode = "matrix" | "table" | "cards";
type StatusFilter = "all" | "strong" | "conditional" | "draft" | "handoff";
type SortOrder = "latest" | "tco_desc" | "readiness_desc";

interface ScatterDatum {
  id: string;
  title: string;
  client: string;
  readiness: number;
  tcoBillions: number;
  tcoRaw: number;
  currency: CurrencyCode;
  margin: number;
  recommendation: string;
  isHandoff: boolean;
  fill: string;
}

const STARTER_PRESETS: Array<{
  label: string;
  title: string;
  client: string;
  inputType: InputType;
  brief: string;
}> = [
  {
    label: "KAK Bank Hybrid Cloud",
    title: "KAK Bank Mandiri — Sovereign Cloud & SD-WAN 50 Cabang",
    client: "PT Bank Mandiri (Persero) Tbk",
    inputType: "kak",
    brief:
      "KAK Modernisasi 50 cabang SD-WAN SLA 99.95%, Sovereign Cloud Tier-III Indonesia patuh POJK & UU PDP, Managed SOC 24x7, kontrak 36 bulan dalam Rupiah.",
  },
  {
    label: "TOR Mining Private 5G",
    title: "TOR Tambang — Private LTE/5G & Industrial IoT Telemetry",
    client: "PT Energi Tambang Nusantara",
    inputType: "kak",
    brief:
      "TOR jaringan Private 5G untuk 4 zona pit tambang, 45 unit rugged CPE IP67, integrasi telemetri truk & keamanan OT, SLA 99.95%, kontrak 36 bulan.",
  },
  {
    label: "Email Scoping 30 Gerai",
    title: "Thread Email — Managed Wi-Fi & SD-WAN 30 Gerai Ritel",
    client: "PT Ritel Nusantara Jaya",
    inputType: "email_thread",
    brief:
      "From: IT Manager\nSubject: Permintaan Penawaran SD-WAN & Managed Security 30 Gerai\nKami butuh koneksi redundan 30 gerai, firewall terkelola, pembayaran 100% OpEx bulanan 24 bulan.",
  },
];

const CONTRACT_OPTIONS = [12, 24, 36, 48, 60];

const ACCEPTED_EXTENSIONS = ".pdf,.docx,.pptx,.xlsx,.xlsm,.csv,.txt,.md,.eml";

function bidStatusMeta(rec?: string): { bg: string; fg: string; dot: string; label: string } {
  if (rec === "Strong Bid") {
    return {
      bg: "var(--status-ok-bg)",
      fg: "var(--status-ok)",
      dot: "var(--status-ok)",
      label: "Strong Bid",
    };
  }
  if (rec === "Conditional Bid") {
    return {
      bg: "var(--status-warn-bg)",
      fg: "var(--status-warn)",
      dot: "var(--status-warn)",
      label: "Conditional",
    };
  }
  if (rec === "Clarify First") {
    return {
      bg: "var(--status-danger-bg)",
      fg: "var(--status-danger)",
      dot: "var(--status-danger)",
      label: "Clarify First",
    };
  }
  return {
    bg: "var(--bg-subtle)",
    fg: "var(--text-muted)",
    dot: "var(--text-muted)",
    label: "Draft",
  };
}

function readinessDotColor(score: number | null): string {
  if (score === null) return "var(--text-muted)";
  if (score >= 78) return "var(--status-ok)";
  if (score >= 62) return "var(--status-warn)";
  return "var(--status-danger)";
}

function outcomeMeta(status?: string): { bg: string; fg: string; label: string } | null {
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

function formatInputType(raw: string): string {
  if (raw === "email_thread") return "Email";
  if (raw === "handoff") return "Handoff";
  return raw.toUpperCase();
}

function ScatterTooltipCard({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: ScatterDatum }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const d = payload[0]?.payload;
  if (!d) return null;
  const meta = bidStatusMeta(d.recommendation);

  return (
    <div className="glass-panel min-w-[240px] max-w-[300px] rounded-[12px] p-3.5 text-[12px]">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-medium text-[var(--text-muted)]">{d.client}</div>
          <div className="mt-0.5 line-clamp-2 text-[13px] font-semibold leading-snug text-[var(--text-primary)]">
            {d.title}
          </div>
        </div>
        <span
          className="mt-1 h-2 w-2 shrink-0 rounded-full"
          style={{ backgroundColor: meta.dot }}
        />
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[var(--border-hairline)] pt-2.5">
        <div>
          <div className="text-[11px] text-[var(--text-muted)]">Net TCO</div>
          <div className="mt-0.5 font-mono text-[11.5px] font-semibold tabular-nums text-[var(--text-primary)]">
            {formatMoney(d.tcoRaw, d.currency)}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[var(--text-muted)]">Readiness</div>
          <div className="mt-0.5 font-mono text-[11.5px] font-semibold tabular-nums text-[var(--text-primary)]">
            {d.readiness}/100
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[var(--text-muted)]">Margin</div>
          <div className="mt-0.5 font-mono text-[11.5px] font-semibold tabular-nums text-[var(--text-primary)]">
            {d.margin.toFixed(1)}%
          </div>
        </div>
      </div>

      <div className="mt-2.5 flex items-center justify-between border-t border-[var(--border-hairline)] pt-2 text-[11px]">
        <span className="text-[var(--text-secondary)]">
          {meta.label}
          {d.isHandoff ? " · Handoff" : ""}
        </span>
        <span className="font-medium text-[var(--text-primary)]">Click to open</span>
      </div>
    </div>
  );
}

interface CustomDotProps {
  cx?: number;
  cy?: number;
  r?: number;
  payload?: ScatterDatum;
  onSelect: (id: string) => void;
  hoveredId: string | null;
  onHover: (id: string | null) => void;
}

function PortfolioBubble({
  cx,
  cy,
  payload,
  onSelect,
  hoveredId,
  onHover,
}: CustomDotProps) {
  if (typeof cx !== "number" || typeof cy !== "number" || !payload) return null;
  const isHovered = hoveredId === payload.id;
  // Scale radius smoothly from margin percentage (range ~7px to ~18px)
  const baseRadius = Math.max(7, Math.min(18, 6 + (payload.margin || 18) * 0.28));
  const radius = isHovered ? baseRadius + 2 : baseRadius;

  return (
    <g
      className="cursor-pointer"
      onClick={() => onSelect(payload.id)}
      onMouseEnter={() => onHover(payload.id)}
      onMouseLeave={() => onHover(null)}
      role="button"
      tabIndex={0}
      aria-label={`Open ${payload.title}`}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(payload.id);
        }
      }}
    >
      {payload.isHandoff && (
        <circle
          cx={cx}
          cy={cy}
          r={radius + 4.5}
          fill="none"
          stroke="var(--text-primary)"
          strokeOpacity={isHovered ? 0.55 : 0.28}
          strokeWidth={1.25}
          strokeDasharray="3 2.5"
        />
      )}
      <circle
        cx={cx}
        cy={cy}
        r={radius}
        fill={payload.fill}
        fillOpacity={isHovered ? 0.92 : 0.72}
        stroke="var(--bg-surface)"
        strokeWidth={isHovered ? 2.2 : 1.5}
        style={{ transition: "r 160ms ease, fill-opacity 160ms ease" }}
      />
    </g>
  );
}

export default function ProjectsHubView({
  projects,
  metrics,
  loading,
  isDemo,
  hasByokKey,
  activeModelLabel,
  onOpenVault,
  onSelectProject,
  onQuickLaunch,
  onShredLaunch,
  onDeleteProject,
  externalLaunchOpen,
  onExternalLaunchHandled,
}: ProjectsHubViewProps) {
  // View & toolbar state (smart default: Scatter Matrix when scored deals exist, else Table)
  const [viewMode, setViewMode] = useState<HubViewMode>(() =>
    projects.some((p) => p.analysis != null) ? "matrix" : "table",
  );
  const userToggledViewRef = useRef(false);
  useEffect(() => {
    if (userToggledViewRef.current) return;
    if (projects.some((p) => p.analysis != null)) {
      setViewMode("matrix");
    }
  }, [projects]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortOrder, setSortOrder] = useState<SortOrder>("latest");
  const [hoveredBubbleId, setHoveredBubbleId] = useState<string | null>(null);

  // 2-step Launch Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2>(1);
  const [title, setTitle] = useState("");
  const [clientLabel, setClientLabel] = useState("");
  const [briefText, setBriefText] = useState("");
  const [inputType, setInputType] = useState<InputType>("rfp");
  const [contractMonths, setContractMonths] = useState(36);
  const [discountPct, setDiscountPct] = useState(0);
  const [language, setLanguage] = useState<OutputLanguage>("id");
  const [currency, setCurrency] = useState<CurrencyCode>("IDR");
  const [files, setFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  // Streaming / shredding state
  const [launching, setLaunching] = useState(false);
  const [shredding, setShredding] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const isBusy = launching || shredding;
  const [liveElapsed, setLiveElapsed] = useState(0);
  const [activeStep, setActiveStep] = useState<string | null>(null);
  const [streamEvents, setStreamEvents] = useState<StreamProgressEvent[]>([]);

  const fileRef = useRef<HTMLInputElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);

  const execMode: ExecutionMode = isDemo ? "free_python" : "live_byok";

  const openWizard = useCallback(() => {
    setLaunchError(null);
    if (!launching) {
      setWizardStep(1);
    }
    setModalOpen(true);
  }, [launching]);

  const closeWizard = useCallback(() => {
    if (isBusy) return;
    setModalOpen(false);
    setLaunchError(null);
  }, [isBusy]);

  // Global Ctrl+K trigger integration
  useEffect(() => {
    if (externalLaunchOpen) {
      openWizard();
      onExternalLaunchHandled?.();
    }
  }, [externalLaunchOpen, openWizard, onExternalLaunchHandled]);

  // Escape key closes modal when idle
  useEffect(() => {
    if (!modalOpen || isBusy) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeWizard();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalOpen, isBusy, closeWizard]);

  // Focus title input when Step 1 opens
  useEffect(() => {
    if (modalOpen && wizardStep === 1 && !launching) {
      const id = window.setTimeout(() => titleInputRef.current?.focus(), 60);
      return () => window.clearTimeout(id);
    }
  }, [modalOpen, wizardStep, launching]);

  // Elapsed timer while SSE streams
  useEffect(() => {
    if (!launching) return;
    const t0 = Date.now();
    const timer = window.setInterval(() => {
      setLiveElapsed(Math.round((Date.now() - t0) / 100) / 10);
    }, 250);
    return () => window.clearInterval(timer);
  }, [launching]);

  const addFiles = (incoming: FileList | File[]) => {
    const arr = Array.from(incoming);
    if (arr.length === 0) return;
    setFiles((prev) => [...prev, ...arr]);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer?.files?.length) {
      addFiles(e.dataTransfer.files);
    }
  };

  const handleNextStep = () => {
    if (!title.trim() && files.length === 0 && !briefText.trim()) {
      titleInputRef.current?.focus();
      return;
    }
    setLaunchError(null);
    setWizardStep(2);
  };

  const handleShredLaunch = async () => {
    if (isBusy) return;
    if (!onShredLaunch) {
      await handleLaunch();
      return;
    }
    const effTitle =
      title.trim() ||
      files[0]?.name.replace(/\.[^.]+$/, "") ||
      "New Enterprise RFP";

    setShredding(true);
    setLaunchError(null);
    try {
      await onShredLaunch({
        title: effTitle,
        client_label: clientLabel.trim() || effTitle,
        brief_text: briefText.trim(),
        input_type: inputType,
        output_language: language,
        currency,
        execution_mode: execMode,
        files,
      });
      setTitle("");
      setClientLabel("");
      setBriefText("");
      setFiles([]);
      setDiscountPct(0);
      setWizardStep(1);
      setModalOpen(false);
    } catch (err) {
      setLaunchError(err instanceof Error ? err.message : "Gagal membedah dokumen tender.");
      setWizardStep(2);
    } finally {
      setShredding(false);
    }
  };

  const handleLaunch = async () => {
    if (isBusy) return;
    const effTitle =
      title.trim() ||
      files[0]?.name.replace(/\.[^.]+$/, "") ||
      "New Enterprise RFP";

    setLaunching(true);
    setLaunchError(null);
    setLiveElapsed(0);
    setActiveStep("intake");
    setStreamEvents([
      {
        type: "progress",
        step: "intake",
        status: "running",
        message: `Starting multi-agent analysis for "${effTitle}"...`,
        elapsed_s: 0,
      },
    ]);

    try {
      await onQuickLaunch(
        {
          title: effTitle,
          client_label: clientLabel.trim() || effTitle,
          brief_text: briefText.trim(),
          input_type: inputType,
          execution_mode: execMode,
          output_language: language,
          currency,
          contract_months: contractMonths,
          discount_pct: discountPct > 0 ? discountPct : undefined,
          files,
        },
        (evt) => {
          if (evt.elapsed_s !== undefined) setLiveElapsed(evt.elapsed_s);
          if (evt.type === "progress" && evt.step) {
            setActiveStep(evt.status === "done" ? null : evt.step);
            setStreamEvents((prev) => [...prev, evt]);
          }
        },
      );
      setTitle("");
      setClientLabel("");
      setBriefText("");
      setFiles([]);
      setDiscountPct(0);
      setWizardStep(1);
      setModalOpen(false);
    } catch (err) {
      setLaunchError(err instanceof Error ? err.message : "Live AI RFP analysis failed.");
      setWizardStep(2);
    } finally {
      setLaunching(false);
      setActiveStep(null);
    }
  };

  // Filtered & sorted projects
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = projects.filter((p) => {
      const matchesQ =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.client_label.toLowerCase().includes(q) ||
        (p.analysis?.detected_industry || "").toLowerCase().includes(q);
      if (!matchesQ) return false;
      if (statusFilter === "strong") return p.analysis?.bid_recommendation === "Strong Bid";
      if (statusFilter === "conditional") {
        return (
          p.analysis?.bid_recommendation === "Conditional Bid" ||
          p.analysis?.bid_recommendation === "Clarify First"
        );
      }
      if (statusFilter === "handoff") return p.source_origin === "accountpilot_handoff";
      if (statusFilter === "draft") return !p.analysis;
      return true;
    });

    const sorted = [...list];
    if (sortOrder === "tco_desc") {
      sorted.sort((a, b) => {
        const va = a.analysis?.net_tco_idr ?? a.net_tco ?? 0;
        const vb = b.analysis?.net_tco_idr ?? b.net_tco ?? 0;
        return vb - va;
      });
    } else if (sortOrder === "readiness_desc") {
      sorted.sort((a, b) => {
        const ra = a.analysis?.bid_readiness_score ?? -1;
        const rb = b.analysis?.bid_readiness_score ?? -1;
        return rb - ra;
      });
    } else {
      sorted.sort(
        (a, b) =>
          new Date(b.updated_at || b.created_at).getTime() -
          new Date(a.updated_at || a.created_at).getTime(),
      );
    }
    return sorted;
  }, [projects, search, statusFilter, sortOrder]);

  // Scatter matrix data
  const scatterData = useMemo<ScatterDatum[]>(() => {
    return filtered
      .filter((p) => p.analysis !== null)
      .map((p) => {
        const a = p.analysis!;
        const tcoRaw = a.net_tco_idr ?? p.net_tco ?? 0;
        const meta = bidStatusMeta(a.bid_recommendation);
        return {
          id: p.id,
          title: p.title,
          client: p.client_label || a.detected_industry || "Enterprise",
          readiness: Math.max(0, Math.min(100, a.bid_readiness_score)),
          tcoBillions: Number((tcoRaw / 1_000_000_000).toFixed(2)),
          tcoRaw,
          currency: p.currency,
          margin: a.blended_margin_pct,
          recommendation: a.bid_recommendation,
          isHandoff: p.source_origin === "accountpilot_handoff",
          fill: meta.dot,
        };
      });
  }, [filtered]);

  const unanalyzedFilteredCount = useMemo(
    () => filtered.filter((p) => !p.analysis).length,
    [filtered],
  );

  const hasActiveFilters = search.trim() !== "" || statusFilter !== "all";
  const resetFilters = () => {
    setSearch("");
    setStatusFilter("all");
  };

  return (
    <div className="space-y-6">
      {/* Top Command Center Header */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1.5">
          <h1 className="text-[26px] font-semibold tracking-[-0.03em] text-[var(--text-primary)] leading-tight">
            RFP Command Center
          </h1>

          {/* Quiet active model status dot */}
          {isDemo ? (
            <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-muted)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--text-muted)]/60" />
              Demo Sandbox
            </span>
          ) : hasByokKey ? (
            <button
              type="button"
              onClick={onOpenVault}
              className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[12px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
              title="Open AI Key Vault"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-ok)]" />
              <span>Live AI</span>
              <span className="text-[var(--text-muted)]">·</span>
              <span className="font-mono text-[11.5px]">{activeModelLabel || "BYOK"}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenVault}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--status-warn-bg)] px-2.5 py-0.5 text-[12px] font-medium text-[var(--status-warn)] transition-opacity hover:opacity-85 cursor-pointer"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-warn)]" />
              API key missing — Configure
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={openWizard}
          className="btn-primary inline-flex h-10 items-center gap-2 rounded-[10px] px-4 text-[13px] font-medium cursor-pointer"
        >
          <Plus className="h-4 w-4" strokeWidth={2} />
          <span>Analisis RFP Baru</span>
        </button>
      </header>

      {/* Asymmetric Portfolio Metric Strip — Single hairline-divided surface */}
      <section
        aria-label="Portfolio summary metrics"
        className="surface-card grid grid-cols-1 divide-y divide-[var(--border-hairline)] sm:grid-cols-2 lg:grid-cols-[1.45fr_1fr_0.9fr_1.15fr] lg:divide-x lg:divide-y-0"
      >
        {/* 1. Total Pipeline Value */}
        <div className="px-5 py-4 sm:px-6 sm:py-5">
          <div className="text-[12.5px] font-medium text-[var(--text-muted)]">
            Total pipeline value
          </div>
          <div className="mt-1.5 text-[28px] font-semibold leading-none tracking-[-0.03em] text-[var(--text-primary)] tabular-nums">
            <AnimatedNumber
              value={metrics.total_net_tco_idr || 0}
              format={(n) => formatMoney(Math.round(n), "IDR")}
            />
          </div>
          <div className="mt-2 text-[11.5px] text-[var(--text-muted)]">
            Net contract value across active portfolio
          </div>
        </div>

        {/* 2. Avg Bid Readiness */}
        <div className="px-5 py-4 sm:px-6 sm:py-5">
          <div className="text-[12.5px] font-medium text-[var(--text-muted)]">
            Avg bid readiness
          </div>
          <div className="mt-1.5 flex items-center gap-2.5">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: readinessDotColor(metrics.avg_bid_readiness) }}
            />
            {metrics.avg_bid_readiness !== null ? (
              <div className="flex items-baseline gap-1 text-[28px] font-semibold leading-none tracking-[-0.03em] text-[var(--text-primary)] tabular-nums">
                <AnimatedNumber
                  value={metrics.avg_bid_readiness}
                  format={(n) => String(Math.round(n))}
                />
                <span className="font-mono text-[13px] font-normal text-[var(--text-muted)]">
                  /100
                </span>
              </div>
            ) : (
              <span className="text-[28px] font-semibold leading-none text-[var(--text-muted)]">
                —
              </span>
            )}
          </div>
          <div className="mt-2 text-[11.5px] text-[var(--text-muted)]">
            Revision threshold at 78
          </div>
        </div>

        {/* 3. Blended Margin */}
        <div className="px-5 py-4 sm:px-6 sm:py-5">
          <div className="text-[12.5px] font-medium text-[var(--text-muted)]">
            Blended margin
          </div>
          <div className="mt-1.5 text-[28px] font-semibold leading-none tracking-[-0.03em] text-[var(--text-primary)] tabular-nums">
            {metrics.avg_margin_pct !== null ? (
              <AnimatedNumber
                value={metrics.avg_margin_pct}
                format={(n) => `${n.toFixed(1)}%`}
              />
            ) : (
              <span className="text-[var(--text-muted)]">—</span>
            )}
          </div>
          <div className="mt-2 text-[11.5px] text-[var(--text-muted)]">
            Weighted across analyzed bids
          </div>
        </div>

        {/* 4. Active Tenders */}
        <div className="px-5 py-4 sm:px-6 sm:py-5">
          <div className="text-[12.5px] font-medium text-[var(--text-muted)]">
            Active tenders
          </div>
          <div className="mt-1.5 flex items-baseline gap-2.5 text-[28px] font-semibold leading-none tracking-[-0.03em] text-[var(--text-primary)] tabular-nums">
            <AnimatedNumber
              value={metrics.total_projects}
              format={(n) => String(Math.round(n))}
            />
            {metrics.handoff_count > 0 && (
              <span className="text-[11.5px] font-normal text-[var(--text-muted)] tabular-nums">
                {metrics.handoff_count} handoff
              </span>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-[var(--text-secondary)] tabular-nums">
            <span>
              <span className="font-medium text-[var(--status-ok)]">{metrics.strong_bid_count}</span>{" "}
              Strong
            </span>
            <span className="text-[var(--border-strong)]">/</span>
            <span>
              <span className="font-medium text-[var(--status-warn)]">{metrics.conditional_count}</span>{" "}
              Conditional
            </span>
            <span className="text-[var(--border-strong)]">/</span>
            <span>
              <span className="font-medium text-[var(--text-muted)]">{metrics.draft_count}</span>{" "}
              Draft
            </span>
          </div>
        </div>
      </section>

      {/* Main Portfolio Workspace */}
      {loading ? (
        <div className="surface-card flex items-center justify-center py-20 text-[13px] text-[var(--text-muted)]">
          <Loader2 className="mr-2.5 h-4 w-4 animate-spin" />
          Loading RFP portfolio...
        </div>
      ) : projects.length === 0 ? (
        <div className="surface-card flex flex-col items-center justify-center px-6 py-20 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
            <Compass className="h-5 w-5" strokeWidth={1.6} />
          </div>
          <h2 className="mt-4 text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">
            No tenders in your command center
          </h2>
          <p className="mt-1.5 max-w-md text-[13px] text-[var(--text-muted)]">
            Upload a KAK, TOR, RFP document, or paste an email thread to run the multi-agent architecture, BoQ pricing, and red-team review.
          </p>
          <button
            type="button"
            onClick={openWizard}
            className="btn-primary mt-6 inline-flex h-10 items-center gap-2 rounded-[10px] px-4 text-[13px] font-medium cursor-pointer"
          >
            <Plus className="h-4 w-4" strokeWidth={2} />
            <span>Analisis RFP Baru</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3.5">
          {/* Toolbar: Search + Status Filters + Sort + View Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
                  strokeWidth={1.75}
                />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search client or tender..."
                  className="input-field h-9 w-52 pl-8 pr-3 text-[12.5px] sm:w-60"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: "all", label: "All" },
                    { id: "strong", label: "Strong Bid" },
                    { id: "conditional", label: "Conditional" },
                    { id: "draft", label: "Draft" },
                    { id: "handoff", label: "Handoff" },
                  ] as const
                ).map((f) => {
                  const active = statusFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setStatusFilter(f.id)}
                      className={`h-8 rounded-[8px] px-2.5 text-[12px] font-medium transition-colors cursor-pointer ${
                        active
                          ? "bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                          : "text-[var(--text-muted)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/50"
                      }`}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              {/* Sort selector */}
              <div className="relative">
                <select
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                  aria-label="Sort tenders"
                  className="input-field h-9 appearance-none pl-3 pr-8 text-[12.5px] font-medium text-[var(--text-secondary)] cursor-pointer"
                >
                  <option value="latest">Latest</option>
                  <option value="tco_desc">Highest TCO</option>
                  <option value="readiness_desc">Readiness</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              </div>

              <SegmentedControl<HubViewMode>
                layoutGroup="hub-view"
                size="sm"
                value={viewMode}
                onChange={(next) => {
                  userToggledViewRef.current = true;
                  setViewMode(next);
                }}
                options={[
                  {
                    id: "matrix",
                    label: "Scatter Matrix",
                    icon: <Crosshair className="h-3.5 w-3.5" strokeWidth={1.75} />,
                  },
                  {
                    id: "table",
                    label: "Table",
                    icon: <List className="h-3.5 w-3.5" strokeWidth={1.75} />,
                  },
                  {
                    id: "cards",
                    label: "Cards",
                    icon: <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.75} />,
                  },
                ]}
              />
            </div>
          </div>

          {/* Active View Canvas */}
          <AnimatePresence mode="wait">
            {filtered.length === 0 ? (
              <FocusStage stageKey="empty-filter" className="surface-card px-6 py-14 text-center">
                <div className="text-[14px] font-semibold text-[var(--text-primary)]">
                  No tenders match your current filters
                </div>
                <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">
                  Try clearing the search query or selecting a different status filter.
                </p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="btn-secondary mt-4 inline-flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-[12px] font-medium cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset filters
                  </button>
                )}
              </FocusStage>
            ) : viewMode === "matrix" ? (
              <FocusStage stageKey="matrix" className="surface-card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-5 py-3.5">
                  <div>
                    <h2 className="text-[14px] font-semibold tracking-tight text-[var(--text-primary)]">
                      Deal priority matrix
                    </h2>
                    <p className="text-[12px] text-[var(--text-muted)]">
                      Bid readiness versus Net TCO (Miliar IDR). Click any tender to open its workspace.
                    </p>
                  </div>
                  {unanalyzedFilteredCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setViewMode("table")}
                      className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] cursor-pointer tabular-nums"
                    >
                      {unanalyzedFilteredCount} unscored draft{unanalyzedFilteredCount > 1 ? "s" : ""} in Table
                    </button>
                  )}
                </div>

                {scatterData.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
                    <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
                      No scored tenders match this view
                    </p>
                    <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">
                      Draft tenders appear in the Table or Cards view until analysis completes.
                    </p>
                    <button
                      type="button"
                      onClick={() => setViewMode("table")}
                      className="btn-secondary mt-4 h-8 rounded-[8px] px-3 text-[12px] font-medium cursor-pointer"
                    >
                      Switch to Table
                    </button>
                  </div>
                ) : (
                  <div className="px-4 pt-5 pb-2 sm:px-6">
                    <div className="h-[360px] w-full sm:h-[400px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <ScatterChart margin={{ top: 20, right: 24, bottom: 20, left: 6 }}>
                          <CartesianGrid
                            stroke="var(--border-hairline)"
                            strokeDasharray="3 3"
                          />
                          <XAxis
                            type="number"
                            dataKey="readiness"
                            name="Bid Readiness"
                            domain={[0, 100]}
                            tickCount={6}
                            axisLine={{ stroke: "var(--border-hairline)" }}
                            tickLine={false}
                            tick={{ fill: "var(--text-muted)", fontSize: 11 }}
                            label={{
                              value: "Bid Readiness (0–100)",
                              position: "insideBottom",
                              offset: -12,
                              fill: "var(--text-muted)",
                              fontSize: 11.5,
                            }}
                          />
                          <YAxis
                            type="number"
                            dataKey="tcoBillions"
                            name="Net TCO"
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: "var(--text-muted)", fontSize: 11 }}
                            tickFormatter={(val: unknown) => {
                              const num = Number(val);
                              if (!Number.isFinite(num)) return "";
                              return num === 0 ? "0" : num >= 10 ? `${num.toFixed(0)}` : `${num.toFixed(1)}`;
                            }}
                            label={{
                              value: "Net TCO (Miliar IDR)",
                              angle: -90,
                              position: "insideLeft",
                              offset: 8,
                              style: { textAnchor: "middle" },
                              fill: "var(--text-muted)",
                              fontSize: 11.5,
                            }}
                          />
                          <ZAxis
                            type="number"
                            dataKey="margin"
                            range={[80, 420]}
                            name="Margin"
                          />
                          <ReferenceLine
                            x={78}
                            stroke="var(--border-strong)"
                            strokeDasharray="5 4"
                            strokeWidth={1.25}
                            label={{
                              value: "Revision threshold 78",
                              position: "top",
                              fill: "var(--text-secondary)",
                              fontSize: 11,
                            }}
                          />
                          <Tooltip
                            cursor={{ stroke: "var(--border-strong)", strokeDasharray: "3 3" }}
                            formatter={(val: unknown) =>
                              typeof val === "number" ? val.toLocaleString("en-US") : String(val ?? "")
                            }
                            content={<ScatterTooltipCard />}
                          />
                          <Scatter
                            data={scatterData}
                            isAnimationActive={true}
                            animationDuration={450}
                            shape={(props: unknown) => {
                              const dotProps = props as {
                                cx?: number;
                                cy?: number;
                                r?: number;
                                payload?: ScatterDatum;
                              };
                              return (
                                <PortfolioBubble
                                  cx={dotProps.cx}
                                  cy={dotProps.cy}
                                  r={dotProps.r}
                                  payload={dotProps.payload}
                                  onSelect={onSelectProject}
                                  hoveredId={hoveredBubbleId}
                                  onHover={setHoveredBubbleId}
                                />
                              );
                            }}
                          />
                        </ScatterChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {/* Subtle Legend Strip */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] bg-[var(--bg-app)]/50 px-5 py-2.5 text-[11.5px] text-[var(--text-secondary)]">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-[var(--status-ok)]" />
                      Strong Bid
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-[var(--status-warn)]" />
                      Conditional
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-[var(--status-danger)]" />
                      Clarify First
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-[var(--text-muted)]" />
                      Draft
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full border border-dashed border-[var(--text-primary)]/50">
                        <span className="h-1.5 w-1.5 rounded-full bg-[var(--text-secondary)]" />
                      </span>
                      Handoff
                    </span>
                  </div>
                  <span className="text-[var(--text-muted)]">
                    Bubble size reflects blended margin %
                  </span>
                </div>
              </FocusStage>
            ) : viewMode === "table" ? (
              <FocusStage stageKey="table" className="surface-card overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-[var(--border-hairline)] text-[11.5px] font-medium text-[var(--text-muted)]">
                        <th className="px-5 py-3">Tender &amp; Client</th>
                        <th className="px-4 py-3">Readiness</th>
                        <th className="px-4 py-3 text-right">Margin</th>
                        <th className="px-4 py-3 text-right">Net TCO</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="w-[88px] px-4 py-3 text-right" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-hairline)]">
                      {filtered.map((p) => {
                        const meta = bidStatusMeta(p.analysis?.bid_recommendation);
                        const tcoVal = p.analysis?.net_tco_idr ?? p.net_tco ?? 0;
                        const readiness = p.analysis?.bid_readiness_score ?? null;
                        return (
                          <tr
                            key={p.id}
                            onClick={() => onSelectProject(p.id)}
                            className="group min-h-[56px] cursor-pointer transition-colors hover:bg-[var(--bg-subtle)]/55"
                          >
                            <td className="px-5 py-3.5">
                              <div className="flex items-center gap-3">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] font-mono text-[11px] font-semibold text-[var(--text-secondary)]">
                                  {companyMonogram(p.client_label || p.title)}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="truncate font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-strong)] transition-colors">
                                      {p.title}
                                    </span>
                                    {p.source_origin === "accountpilot_handoff" && (
                                      <span className="shrink-0 rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
                                        Handoff
                                      </span>
                                    )}
                                    {(() => {
                                      const om = outcomeMeta(p.outcome_status);
                                      if (!om) return null;
                                      return (
                                        <span
                                          className="shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                                          style={{ backgroundColor: om.bg, color: om.fg }}
                                        >
                                          {om.label}
                                        </span>
                                      );
                                    })()}
                                  </div>
                                  <div className="mt-0.5 truncate text-[12px] text-[var(--text-muted)]">
                                    {p.client_label || p.analysis?.detected_industry || "Enterprise"}
                                    {" · "}
                                    {formatInputType(p.input_type)}
                                    {" · "}
                                    <span className="tabular-nums">{p.sources.length}</span>{" "}
                                    source{p.sources.length === 1 ? "" : "s"}
                                  </div>
                                </div>
                              </div>
                            </td>

                            <td className="px-4 py-3.5">
                              {readiness !== null ? (
                                <div className="flex items-center gap-2.5">
                                  <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                                    <div
                                      className="h-full rounded-full transition-all duration-300"
                                      style={{
                                        width: `${Math.max(4, Math.min(100, readiness))}%`,
                                        backgroundColor: readinessDotColor(readiness),
                                      }}
                                    />
                                  </div>
                                  <span className="font-mono text-[12px] font-medium tabular-nums text-[var(--text-primary)]">
                                    {readiness}
                                  </span>
                                </div>
                              ) : (
                                <span className="font-mono text-[12px] text-[var(--text-muted)]">—</span>
                              )}
                            </td>

                            <td className="px-4 py-3.5 text-right font-mono text-[12.5px] tabular-nums text-[var(--text-secondary)]">
                              {p.analysis ? `${p.analysis.blended_margin_pct.toFixed(1)}%` : "—"}
                            </td>

                            <td className="px-4 py-3.5 text-right font-mono text-[13px] font-medium tabular-nums text-[var(--text-primary)]">
                              {tcoVal > 0 ? formatMoney(tcoVal, p.currency) : "—"}
                            </td>

                            <td className="px-4 py-3.5">
                              <span
                                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium whitespace-nowrap"
                                style={{ backgroundColor: meta.bg, color: meta.fg }}
                              >
                                <span
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{ backgroundColor: meta.dot }}
                                />
                                {meta.label}
                              </span>
                            </td>

                            <td
                              className="px-4 py-3.5 text-right"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => onDeleteProject(p.id)}
                                  aria-label={`Delete ${p.title}`}
                                  title="Delete tender"
                                  className="rounded-[7px] p-1.5 text-[var(--text-muted)] opacity-0 transition-all hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)] focus:opacity-100 group-hover:opacity-100 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                                <ArrowUpRight className="h-4 w-4 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--text-primary)]" />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </FocusStage>
            ) : (
              <FocusStage
                stageKey="cards"
                className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
              >
                {filtered.map((p) => {
                  const meta = bidStatusMeta(p.analysis?.bid_recommendation);
                  const tcoVal = p.analysis?.net_tco_idr ?? p.net_tco ?? 0;
                  const readiness = p.analysis?.bid_readiness_score ?? null;
                  return (
                    <article
                      key={p.id}
                      onClick={() => onSelectProject(p.id)}
                      className="surface-card group flex cursor-pointer flex-col justify-between p-5 transition-all hover:border-[var(--border-strong)]"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] font-mono text-[11px] font-semibold text-[var(--text-secondary)]">
                              {companyMonogram(p.client_label || p.title)}
                            </div>
                            <div className="min-w-0">
                              <div className="truncate text-[13.5px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent-strong)] transition-colors">
                                {p.title}
                              </div>
                              <div className="truncate text-[12px] text-[var(--text-muted)]">
                                {p.client_label || "Enterprise"}
                                {p.source_origin === "accountpilot_handoff" ? " · Handoff" : ""}
                              </div>
                            </div>
                          </div>
                          <ArrowUpRight className="h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--text-primary)]" />
                        </div>

                        <div className="mt-5 flex items-baseline justify-between gap-2">
                          <div>
                            <div className="text-[11.5px] text-[var(--text-muted)]">Net TCO</div>
                            <div className="mt-0.5 font-mono text-[18px] font-semibold tracking-tight tabular-nums text-[var(--text-primary)]">
                              {tcoVal > 0 ? formatMoney(tcoVal, p.currency) : "—"}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(() => {
                              const om = outcomeMeta(p.outcome_status);
                              if (!om) return null;
                              return (
                                <span
                                  className="inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-medium whitespace-nowrap"
                                  style={{ backgroundColor: om.bg, color: om.fg }}
                                >
                                  {om.label}
                                </span>
                              );
                            })()}
                            <span
                              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap"
                              style={{ backgroundColor: meta.bg, color: meta.fg }}
                            >
                              <span
                                className="h-1.5 w-1.5 rounded-full"
                                style={{ backgroundColor: meta.dot }}
                              />
                              {meta.label}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 flex items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-3.5">
                        <div className="flex flex-1 items-center gap-2.5">
                          <span className="text-[11.5px] text-[var(--text-muted)]">Readiness</span>
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{
                                width: readiness !== null ? `${Math.max(4, Math.min(100, readiness))}%` : "0%",
                                backgroundColor: readinessDotColor(readiness),
                              }}
                            />
                          </div>
                          <span className="font-mono text-[11.5px] font-medium tabular-nums text-[var(--text-primary)]">
                            {readiness !== null ? readiness : "—"}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteProject(p.id);
                          }}
                          aria-label={`Delete ${p.title}`}
                          title="Delete tender"
                          className="rounded-[7px] p-1 text-[var(--text-muted)] opacity-0 transition-all hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)] focus:opacity-100 group-hover:opacity-100 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </FocusStage>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* 2-Step Launch Modal Wizard */}
      <AnimatePresence>
        {modalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={closeWizard}
              className="absolute inset-0"
              style={{ backgroundColor: "var(--scrim)", backdropFilter: "blur(4px)" }}
            />

            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="New RFP analysis wizard"
              initial={{ opacity: 0, scale: 0.97, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 10 }}
              transition={EXECUTIVE_SPRING}
              className="glass-panel relative z-10 flex max-h-[90vh] w-full max-w-[640px] flex-col overflow-hidden rounded-[18px]"
            >
              {/* Modal Header */}
              <div className="flex items-start justify-between gap-4 border-b border-[var(--border-hairline)] px-6 py-4">
                <div>
                  <h2 className="text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">
                    {launching
                      ? "Running multi-agent analysis"
                      : shredding
                        ? "Membedah dokumen tender"
                        : "Analisis RFP Baru"}
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                    {launching
                      ? "Four specialized agents are extracting clauses, sizing architecture, reviewing risks, and building the deck."
                      : shredding
                        ? "Extracting pages, indexing citations, and preparing Go/No-Go scorecard for discussion."
                        : wizardStep === 1
                          ? "Step 1 of 2 — Provide the tender brief and supporting documents."
                          : "Step 2 of 2 — Choose commercial baseline and launch mode."}
                  </p>
                </div>
                {!isBusy && (
                  <button
                    type="button"
                    onClick={closeWizard}
                    aria-label="Close modal"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              {/* Hairline 2-step progress indicator */}
              {!isBusy && (
                <div className="grid grid-cols-2 border-b border-[var(--border-hairline)]">
                  <div
                    className="h-[2px] transition-colors duration-200"
                    style={{ backgroundColor: "var(--cta-bg)" }}
                  />
                  <div
                    className="h-[2px] transition-colors duration-200"
                    style={{
                      backgroundColor: wizardStep === 2 ? "var(--cta-bg)" : "transparent",
                    }}
                  />
                </div>
              )}

              {/* Modal Body */}
              <div className="flex-1 overflow-y-auto px-6 py-5">
                <AnimatePresence mode="wait">
                  {shredding ? (
                    <FocusStage stageKey="wizard-shredding" className="py-10 text-center space-y-3">
                      <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-strong)]">
                        <Loader2 className="h-5 w-5 animate-spin" />
                      </div>
                      <div className="text-[14px] font-semibold text-[var(--text-primary)]">
                        Membedah dokumen &amp; membangun ringkasan Go/No-Go...
                      </div>
                      <p className="mx-auto max-w-sm text-[12.5px] text-[var(--text-muted)]">
                        Extracting pages, running Vision OCR if needed, indexing citations for grounded Q&amp;A, and preparing AI discussion prompts.
                      </p>
                    </FocusStage>
                  ) : launching ? (
                    <FocusStage stageKey="wizard-streaming" className="space-y-4">
                      <LivePipelineRail
                        isStreaming={true}
                        streamEvents={streamEvents}
                        activeStep={activeStep}
                        elapsedSeconds={liveElapsed}
                        compactPostRun={false}
                      />

                      {/* Live stream log feed */}
                      <div className="surface-recessed divide-y divide-[var(--border-hairline)] overflow-hidden">
                        {streamEvents
                          .filter((e) => e.message)
                          .slice(-5)
                          .map((evt, idx) => (
                            <div
                              key={`${evt.step || "ev"}-${idx}`}
                              className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-[12px]"
                            >
                              <div className="min-w-0 text-[var(--text-secondary)]">
                                <span className="font-medium text-[var(--text-primary)]">
                                  {evt.message}
                                </span>
                                {evt.detail && (
                                  <span className="text-[var(--text-muted)]"> — {evt.detail}</span>
                                )}
                              </div>
                              <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                                {(evt.elapsed_s ?? liveElapsed).toFixed(1)}s
                              </span>
                            </div>
                          ))}
                      </div>
                    </FocusStage>
                  ) : wizardStep === 1 ? (
                    <FocusStage stageKey="wizard-step-1" className="space-y-4">
                      {/* Starter Preset Chips */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="mr-1 text-[11.5px] text-[var(--text-muted)]">Templates:</span>
                        {STARTER_PRESETS.map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => {
                              setTitle(preset.title);
                              setClientLabel(preset.client);
                              setInputType(preset.inputType);
                              setBriefText(preset.brief);
                            }}
                            className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>

                      {/* Title & Client */}
                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                        <div className="sm:col-span-2">
                          <label
                            htmlFor="rfp-title"
                            className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
                          >
                            Tender title
                          </label>
                          <input
                            id="rfp-title"
                            ref={titleInputRef}
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            placeholder="e.g., Sovereign Cloud & SD-WAN 50 Cabang"
                            className="input-field h-10 w-full px-3 text-[13.5px]"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="rfp-client"
                            className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
                          >
                            Client name
                          </label>
                          <input
                            id="rfp-client"
                            value={clientLabel}
                            onChange={(e) => setClientLabel(e.target.value)}
                            placeholder="e.g., PT Bank Mandiri Tbk"
                            className="input-field h-10 w-full px-3 text-[13px]"
                          />
                        </div>

                        <div>
                          <span className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                            Input type
                          </span>
                          <div className="flex items-center gap-1.5">
                            {(
                              [
                                { id: "rfp", label: "RFP / Tender" },
                                { id: "kak", label: "KAK / TOR" },
                                { id: "email_thread", label: "Email Thread" },
                              ] as const
                            ).map((opt) => {
                              const active = inputType === opt.id || (opt.id === "kak" && inputType === "tor");
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => setInputType(opt.id)}
                                  className={`h-10 flex-1 rounded-[9px] border px-2 text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                                    active
                                      ? "border-[var(--cta-bg)] bg-[var(--cta-bg)] text-[var(--cta-fg)]"
                                      : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      {/* Brief Textarea */}
                      <div>
                        <label
                          htmlFor="rfp-brief"
                          className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
                        >
                          Scope, KAK/TOR excerpt, or email thread
                        </label>
                        <textarea
                          id="rfp-brief"
                          rows={4}
                          value={briefText}
                          onChange={(e) => setBriefText(e.target.value)}
                          placeholder="Paste requirements, SLA targets, regulatory clauses, or scoping notes..."
                          className="input-field w-full resize-none px-3 py-2.5 text-[13px] leading-relaxed"
                        />
                      </div>

                      {/* Drag-and-Drop Multi-File Uploader */}
                      <div>
                        <input
                          ref={fileRef}
                          type="file"
                          multiple
                          accept={ACCEPTED_EXTENSIONS}
                          onChange={(e) => {
                            if (e.target.files) addFiles(e.target.files);
                            e.target.value = "";
                          }}
                          className="hidden"
                        />
                        <div
                          onDragOver={(e) => {
                            e.preventDefault();
                            setIsDragging(true);
                          }}
                          onDragLeave={() => setIsDragging(false)}
                          onDrop={handleDrop}
                          onClick={() => fileRef.current?.click()}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              fileRef.current?.click();
                            }
                          }}
                          className={`flex cursor-pointer flex-col items-center justify-center rounded-[12px] border border-dashed px-4 py-5 text-center transition-colors ${
                            isDragging
                              ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                              : "border-[var(--border-strong)] bg-[var(--bg-subtle)]/50 hover:bg-[var(--bg-subtle)]"
                          }`}
                        >
                          <Upload className="h-4 w-4 text-[var(--text-secondary)]" strokeWidth={1.75} />
                          <div className="mt-2 text-[12.5px] font-medium text-[var(--text-primary)]">
                            Drop documents here or click to browse
                          </div>
                          <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                            Supports PDF, DOCX, PPTX, XLSX, CSV, TXT, and MD
                          </div>
                        </div>

                        {files.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {files.map((f, idx) => (
                              <span
                                key={`${f.name}-${idx}`}
                                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 text-[11.5px] text-[var(--text-primary)]"
                              >
                                <FileText className="h-3 w-3 text-[var(--text-muted)]" />
                                <span className="max-w-[200px] truncate">{f.name}</span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setFiles((prev) => prev.filter((_, i) => i !== idx));
                                  }}
                                  aria-label={`Remove ${f.name}`}
                                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </FocusStage>
                  ) : (
                    <FocusStage stageKey="wizard-step-2" className="space-y-5">
                      {/* Contract Duration */}
                      <div>
                        <span className="mb-2 block text-[12.5px] font-medium text-[var(--text-secondary)]">
                          Contract duration
                        </span>
                        <div className="grid grid-cols-5 gap-2">
                          {CONTRACT_OPTIONS.map((months) => {
                            const active = contractMonths === months;
                            return (
                              <button
                                key={months}
                                type="button"
                                onClick={() => setContractMonths(months)}
                                className={`flex h-11 flex-col items-center justify-center rounded-[10px] border transition-colors cursor-pointer ${
                                  active
                                    ? "border-[var(--cta-bg)] bg-[var(--cta-bg)] text-[var(--cta-fg)]"
                                    : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                                }`}
                              >
                                <span className="font-mono text-[13px] font-semibold tabular-nums leading-none">
                                  {months}m
                                </span>
                                <span
                                  className={`mt-0.5 text-[10px] ${
                                    active ? "opacity-80" : "text-[var(--text-muted)]"
                                  }`}
                                >
                                  {months / 12 === 1 ? "1 yr" : `${months / 12} yr`}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Discount Slider */}
                      <div className="surface-recessed px-4 py-3.5">
                        <div className="flex items-center justify-between">
                          <label
                            htmlFor="rfp-discount"
                            className="text-[12.5px] font-medium text-[var(--text-secondary)]"
                          >
                            Commercial discount
                          </label>
                          <span className="font-mono text-[14px] font-semibold tabular-nums text-[var(--text-primary)]">
                            {discountPct}%
                          </span>
                        </div>
                        <input
                          id="rfp-discount"
                          type="range"
                          min={0}
                          max={35}
                          step={1}
                          value={discountPct}
                          onChange={(e) => setDiscountPct(Number(e.target.value))}
                          className="precision-slider mt-3 w-full"
                        />
                        <div className="mt-1.5 flex justify-between font-mono text-[10.5px] tabular-nums text-[var(--text-muted)]">
                          <span>0%</span>
                          <span>15%</span>
                          <span>35%</span>
                        </div>
                      </div>

                      {/* Language & Currency */}
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div>
                          <span className="mb-2 block text-[12.5px] font-medium text-[var(--text-secondary)]">
                            Output language
                          </span>
                          <SegmentedControl<OutputLanguage>
                            layoutGroup="wizard-lang"
                            value={language}
                            onChange={setLanguage}
                            className="w-full justify-between"
                            options={[
                              { id: "id", label: "Indonesian (ID)" },
                              { id: "en", label: "English (EN)" },
                            ]}
                          />
                        </div>
                        <div>
                          <span className="mb-2 block text-[12.5px] font-medium text-[var(--text-secondary)]">
                            Reporting currency
                          </span>
                          <SegmentedControl<CurrencyCode>
                            layoutGroup="wizard-currency"
                            value={currency}
                            onChange={setCurrency}
                            className="w-full justify-between"
                            options={[
                              { id: "IDR", label: "IDR (Rupiah)" },
                              { id: "USD", label: "USD ($)" },
                            ]}
                          />
                        </div>
                      </div>

                      {/* Summary Line + Quiet Engine Note */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-4 text-[12px]">
                        <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                          <Paperclip className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                          <span className="truncate max-w-[260px]">
                            {title.trim() || files[0]?.name || "Untitled RFP"}
                          </span>
                          {files.length > 0 && (
                            <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                              ({files.length} file{files.length > 1 ? "s" : ""})
                            </span>
                          )}
                        </div>

                        <div className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{
                              backgroundColor: isDemo
                                ? "var(--text-muted)"
                                : hasByokKey
                                  ? "var(--status-ok)"
                                  : "var(--status-warn)",
                            }}
                          />
                          {isDemo ? (
                            <span>Engine: Demo Sandbox</span>
                          ) : hasByokKey ? (
                            <span>
                              Engine: Live AI ·{" "}
                              <span className="font-mono text-[11.5px]">
                                {activeModelLabel || "BYOK"}
                              </span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={onOpenVault}
                              className="font-medium text-[var(--status-warn)] underline cursor-pointer"
                            >
                              Configure API key
                            </button>
                          )}
                        </div>
                      </div>

                      {launchError && (
                        <motion.div
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.2, ease: FOCUS_EASE }}
                          className="flex items-start gap-2.5 rounded-[10px] px-3.5 py-2.5 text-[12.5px]"
                          style={{
                            backgroundColor: "var(--status-danger-bg)",
                            color: "var(--status-danger)",
                          }}
                        >
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <span className="font-semibold">Analysis failed: </span>
                            {launchError}
                          </div>
                        </motion.div>
                      )}
                    </FocusStage>
                  )}
                </AnimatePresence>
              </div>

              {/* Modal Footer */}
              {!launching && (
                <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]/75 px-6 py-3.5">
                  {wizardStep === 1 ? (
                    <>
                      <button
                        type="button"
                        onClick={closeWizard}
                        className="btn-secondary h-9 rounded-[9px] px-3.5 text-[12.5px] font-medium cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleNextStep}
                        className="btn-primary inline-flex h-9 items-center gap-1.5 rounded-[9px] px-4 text-[12.5px] font-medium cursor-pointer"
                      >
                        <span>Continue</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setWizardStep(1)}
                        disabled={shredding}
                        className="btn-secondary inline-flex h-9 items-center gap-1.5 rounded-[9px] px-3.5 text-[12.5px] font-medium cursor-pointer"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        <span>Back</span>
                      </button>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleLaunch}
                          disabled={shredding}
                          className="btn-secondary inline-flex h-9 items-center gap-1.5 rounded-[9px] px-3.5 text-[12.5px] font-medium cursor-pointer"
                        >
                          <span>Auto-Run Langsung</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleShredLaunch}
                          disabled={shredding}
                          className="btn-primary inline-flex h-9 items-center gap-2 rounded-[9px] px-4 text-[12.5px] font-medium cursor-pointer"
                        >
                          {shredding ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : null}
                          <span>{shredding ? "Membedah..." : "Bedah & Diskusi AI"}</span>
                          {!shredding && <ArrowRight className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
