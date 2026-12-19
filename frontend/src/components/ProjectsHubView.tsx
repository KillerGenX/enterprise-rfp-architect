"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  ArrowRight,
  Paperclip,
  LayoutGrid,
  List,
  Trash2,
  Loader2,
  FileText,
  X,
  Check,
  ArrowUpRight,
  Sparkles,
} from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, Tooltip, Cell } from "recharts";
import type {
  CurrencyCode,
  ExecutionMode,
  InputType,
  OutputLanguage,
  PortfolioMetrics,
  ProjectRecord,
} from "@/lib/types";
import { companyMonogram, formatMoney, type StreamProgressEvent } from "@/lib/api";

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
  onDeleteProject: (projectId: string) => Promise<void>;
}

const STREAM_STEPS: Array<{ id: string; label: string }> = [
  { id: "intake", label: "Sources" },
  { id: "extractor", label: "Agent 1 · Extract" },
  { id: "architect", label: "Agent 2 · Architect & BoQ" },
  { id: "redteam", label: "Agent 3 · Red-Team & Aanwijzing" },
  { id: "deck", label: "Agent 4 · Deck" },
];

const BAR_COLORS = ["#10B981", "#2563EB", "#4F46E5", "#F59E0B", "#0D9488", "#E11D48"];

function monogramTone(text: string): { bg: string; fg: string } {
  const low = text.toLowerCase();
  if (low.includes("bank") || low.includes("fin")) return { bg: "rgba(37, 99, 235, 0.12)", fg: "#2563EB" };
  if (low.includes("mining") || low.includes("energi") || low.includes("borneo")) return { bg: "rgba(217, 119, 6, 0.14)", fg: "#D97706" };
  if (low.includes("manufactur") || low.includes("pulp") || low.includes("april")) return { bg: "rgba(16, 185, 129, 0.14)", fg: "#059669" };
  return { bg: "rgba(79, 70, 229, 0.12)", fg: "#4F46E5" };
}

function bidPill(rec?: string): { bg: string; fg: string; label: string } {
  if (rec === "Strong Bid") return { bg: "var(--status-ok-bg)", fg: "var(--status-ok)", label: "Strong Bid" };
  if (rec === "Conditional Bid") return { bg: "var(--status-warn-bg)", fg: "var(--status-warn)", label: "Conditional" };
  if (rec === "Clarify First") return { bg: "var(--status-danger-bg)", fg: "var(--status-danger)", label: "Clarify First" };
  return { bg: "var(--bg-subtle)", fg: "var(--text-muted)", label: "Draft" };
}

function scoreColor(score: number | null): string {
  if (score === null) return "var(--text-muted)";
  if (score >= 78) return "var(--status-ok)";
  if (score >= 62) return "var(--chart-amber)";
  return "var(--chart-rose)";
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
  onDeleteProject,
}: ProjectsHubViewProps) {
  const [title, setTitle] = useState("");
  const [clientLabel, setClientLabel] = useState("");
  const [briefText, setBriefText] = useState("");
  const [inputType, setInputType] = useState<InputType>("kak");
  const [language, setLanguage] = useState<OutputLanguage>("id");
  const [currency, setCurrency] = useState<CurrencyCode>("IDR");
  const [contractMonths, setContractMonths] = useState(36);
  const [files, setFiles] = useState<File[]>([]);
  const [showOptions, setShowOptions] = useState(false);

  const execMode: ExecutionMode = isDemo ? "free_python" : "live_byok";

  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [liveElapsed, setLiveElapsed] = useState(0);
  const [stepStates, setStepStates] = useState<Record<string, "running" | "done">>({});
  const [liveLogs, setLiveLogs] = useState<Array<{ msg: string; detail?: string; sec?: number }>>([]);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "strong" | "conditional" | "handoff" | "draft">("all");
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!launching) return;
    const t0 = Date.now();
    const timer = setInterval(() => {
      setLiveElapsed(Math.round((Date.now() - t0) / 100) / 10);
    }, 500);
    return () => clearInterval(timer);
  }, [launching]);

  const handleLaunch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() && files.length === 0) {
      inputRef.current?.focus();
      return;
    }
    if (launching) return;
    const effTitle = title.trim() || (files[0]?.name.replace(/\.[^.]+$/, "") || "New Enterprise RFP");
    setLaunching(true);
    setLaunchError(null);
    setLiveElapsed(0);
    setStepStates({ intake: "running" });
    setLiveLogs([{ msg: `Memulai analisis RFP/KAK live untuk "${effTitle}"...`, sec: 0 }]);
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
          files,
        },
        (evt) => {
          if (evt.elapsed_s !== undefined) setLiveElapsed(evt.elapsed_s);
          if (evt.type === "progress" && evt.step) {
            setStepStates((prev) => ({
              ...prev,
              [evt.step!]: evt.status === "done" ? "done" : "running",
            }));
            if (evt.message) {
              setLiveLogs((prev) => [
                ...prev.slice(-6),
                { msg: evt.message || "", detail: evt.detail, sec: evt.elapsed_s },
              ]);
            }
          }
        },
      );
      setTitle("");
      setClientLabel("");
      setBriefText("");
      setFiles([]);
      setShowOptions(false);
    } catch (err) {
      setLaunchError(err instanceof Error ? err.message : "Live AI RFP analysis failed.");
    } finally {
      setLaunching(false);
    }
  };

  const filtered = projects.filter((p) => {
    const q = search.trim().toLowerCase();
    const matchesQ =
      !q ||
      p.title.toLowerCase().includes(q) ||
      p.client_label.toLowerCase().includes(q) ||
      (p.analysis?.detected_industry || "").toLowerCase().includes(q);
    if (!matchesQ) return false;
    if (statusFilter === "strong") return p.analysis?.bid_recommendation === "Strong Bid";
    if (statusFilter === "conditional")
      return p.analysis?.bid_recommendation === "Conditional Bid" || p.analysis?.bid_recommendation === "Clarify First";
    if (statusFilter === "handoff") return p.source_origin === "accountpilot_handoff";
    if (statusFilter === "draft") return !p.analysis;
    return true;
  });

  const pipelineChartData = useMemo(
    () =>
      projects
        .filter((p) => (p.analysis?.net_tco_idr || p.net_tco || 0) > 0)
        .slice(0, 6)
        .map((p) => ({
          name: (p.client_label || p.title).replace(/^PT\s+/i, "").split(" ").slice(0, 2).join(" "),
          value: Number((((p.analysis?.net_tco_idr ?? p.net_tco) || 0) / 1_000_000_000).toFixed(2)),
          projectId: p.id,
        })),
    [projects],
  );

  const readiness = metrics.avg_bid_readiness ?? 0;
  const ringR = 40;
  const ringC = 2 * Math.PI * ringR;
  const ringDash = ringC * (1 - readiness / 100);

  const totalStages = Math.max(1, metrics.strong_bid_count + metrics.conditional_count + metrics.draft_count);
  const donutR = 34;
  const donutC = 2 * Math.PI * donutR;
  const segStrong = (metrics.strong_bid_count / totalStages) * donutC;
  const segCond = (metrics.conditional_count / totalStages) * donutC;
  const segDraft = (metrics.draft_count / totalStages) * donutC;

  const presets = [
    {
      label: "KAK Bank Hybrid Cloud",
      title: "KAK Bank Mandiri — Sovereign Cloud & SD-WAN 50 Cabang",
      client: "PT Bank Mandiri (Persero) Tbk",
      brief:
        "KAK Modernisasi 50 cabang SD-WAN SLA 99.95%, Sovereign Cloud Tier-III Indonesia patuh POJK & UU PDP, Managed SOC 24x7, kontrak 36 bulan dalam Rupiah.",
    },
    {
      label: "TOR Mining Private 5G",
      title: "TOR Tambang — Private LTE/5G & Industrial IoT Telemetry",
      client: "PT Energi Tambang Nusantara",
      brief:
        "TOR jaringan Private 5G untuk 4 zona pit tambang, 45 unit rugged CPE IP67, integrasi telemetri truk & keamanan OT, SLA 99.95%, kontrak 36 bulan.",
    },
    {
      label: "Email Scoping 30 Gerai",
      title: "Thread Email — Managed Wi-Fi & SD-WAN 30 Gerai Ritel",
      client: "PT Ritel Nusantara Jaya",
      brief:
        "From: IT Manager\nSubject: Permintaan Penawaran SD-WAN & Managed Security 30 Gerai\nKami butuh koneksi redundan 30 gerai, firewall terkelola, pembayaran 100% OpEx bulanan 24 bulan.",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Crisp Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[24px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]">RFP Projects</h1>
        <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1 text-[12px] text-[var(--text-secondary)]">
          <Sparkles className="h-3.5 w-3.5 text-[#10B981]" />
          <span>AccountPilot Handoffs</span>
          <span className="tabular-nums font-mono font-medium text-[var(--text-primary)]">{metrics.handoff_count}</span>
        </div>
      </div>

      {/* Signature 1-Box Multi-Input RFP Command Bar */}
      <form onSubmit={handleLaunch} className="surface-card overflow-hidden">
        <div className="flex flex-wrap items-center gap-2.5 p-3">
          <div className="relative min-w-[240px] flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
              strokeWidth={1.75}
            />
            <input
              ref={inputRef}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={launching}
              placeholder="Enter RFP / KAK / TOR project title or client... or attach PDF/DOCX/XLSX"
              className="h-10 w-full rounded-lg bg-transparent pl-10 pr-3 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
          </div>

          {isDemo ? (
            <span className="inline-flex h-9 items-center rounded-lg bg-[var(--bg-subtle)] px-3 font-mono text-[11.5px] text-[var(--text-muted)]">
              Demo sandbox
            </span>
          ) : hasByokKey ? (
            <span className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--status-ok-bg)] px-3 font-mono text-[11.5px] font-medium text-[var(--status-ok)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-ok)]" />
              Live AI · {activeModelLabel || "BYOK"}
            </span>
          ) : (
            <button
              type="button"
              onClick={onOpenVault}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--status-warn-bg)] px-3 text-[12px] font-medium text-[var(--status-warn)] hover:opacity-90"
            >
              Add API Key
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowOptions((v) => !v)}
            className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium transition-colors ${
              showOptions || files.length > 0 || briefText.trim()
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]"
                : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
            }`}
          >
            <Paperclip className="h-3.5 w-3.5" strokeWidth={1.75} />
            Brief &amp; Files
            {files.length > 0 && <span className="tabular-nums font-mono text-[11px]">({files.length})</span>}
          </button>

          <button
            type="submit"
            disabled={launching}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#10B981] px-5 text-[13.5px] font-medium text-white shadow-xs transition-colors hover:bg-[#059669] disabled:opacity-60"
          >
            {launching ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Analyzing
              </>
            ) : (
              <>
                Analyze RFP
                <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
              </>
            )}
          </button>
        </div>

        {/* Expandable Multi-Input Drawer (Paste KAK/TOR/Email + Upload PDF/DOCX/XLSX/PPTX) */}
        {showOptions && !launching && (
          <div className="grid grid-cols-1 gap-3 border-t border-[var(--border-hairline)] bg-[var(--bg-app)] p-3.5 md:grid-cols-12">
            <div className="md:col-span-4">
              <input
                value={clientLabel}
                onChange={(e) => setClientLabel(e.target.value)}
                placeholder="Client company name (optional)"
                className="h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[13px]"
              />
            </div>
            <div className="md:col-span-3">
              <select
                value={inputType}
                onChange={(e) => setInputType(e.target.value as InputType)}
                className="h-9 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[13px]"
              >
                <option value="kak">KAK (Kerangka Acuan Kerja)</option>
                <option value="tor">TOR (Terms of Reference)</option>
                <option value="rfp">RFP / Tender Document</option>
                <option value="email_thread">Email / WhatsApp Thread</option>
              </select>
            </div>
            <div className="flex gap-2 md:col-span-5">
              <select
                value={contractMonths}
                onChange={(e) => setContractMonths(Number(e.target.value))}
                className="h-9 flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[13px]"
              >
                <option value={12}>12 bln (1 Yr)</option>
                <option value={24}>24 bln (2 Yr)</option>
                <option value={36}>36 bln (3 Yr)</option>
                <option value={60}>60 bln (5 Yr)</option>
              </select>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as OutputLanguage)}
                className="h-9 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[13px]"
              >
                <option value="id">ID</option>
                <option value="en">EN</option>
              </select>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className="h-9 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[13px]"
              >
                <option value="IDR">IDR</option>
                <option value="USD">USD</option>
              </select>
            </div>
            <div className="md:col-span-12">
              <textarea
                rows={3}
                value={briefText}
                onChange={(e) => setBriefText(e.target.value)}
                placeholder="Paste KAK/TOR requirements, email thread, WhatsApp scoping notes, or key technical constraints..."
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 text-[13px]"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 md:col-span-12">
              <input
                ref={fileRef}
                type="file"
                multiple
                accept=".pdf,.docx,.pptx,.xlsx,.xlsm,.csv,.txt,.md,.eml"
                onChange={(e) => setFiles((prev) => [...prev, ...Array.from(e.target.files || [])])}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
              >
                <FileText className="h-3.5 w-3.5" strokeWidth={1.6} />
                Upload PDF / DOCX / PPTX / XLSX
              </button>
              {files.map((f, idx) => (
                <span
                  key={`${f.name}-${idx}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[12px]"
                >
                  {f.name}
                  <button
                    type="button"
                    onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Authentic Real-Time SSE Progress Feed OR Quick Try Chips */}
        {launching ? (
          <div className="space-y-3 border-t border-[var(--border-hairline)] bg-[var(--bg-app)] px-4 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-4">
                {STREAM_STEPS.map((st) => {
                  const state = stepStates[st.id];
                  const done = state === "done";
                  const active = state === "running";
                  return (
                    <div
                      key={st.id}
                      className={`flex items-center gap-1.5 text-[12px] ${
                        done
                          ? "font-medium text-[var(--status-ok)]"
                          : active
                            ? "font-semibold text-[var(--text-primary)]"
                            : "text-[var(--text-muted)]"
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
              <span className="tabular-nums rounded-full bg-[var(--bg-surface)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                {liveElapsed.toFixed(1)}s live
              </span>
            </div>
            <div className="space-y-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-[11.5px]">
              {liveLogs.slice(-4).map((l, i) => (
                <div key={i} className="flex items-start justify-between gap-3">
                  <span className="text-[var(--text-secondary)]">
                    <span className="text-[var(--accent-strong)]">›</span> {l.msg}
                    {l.detail ? <span className="text-[var(--text-muted)]"> — {l.detail}</span> : null}
                  </span>
                  {l.sec !== undefined && (
                    <span className="shrink-0 tabular-nums text-[var(--text-muted)]">{l.sec.toFixed(1)}s</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-app)]/60 px-3.5 py-2 text-[12px]">
            <span className="text-[var(--text-muted)]">Try</span>
            {presets.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setTitle(p.title);
                  setClientLabel(p.client);
                  setBriefText(p.brief);
                  setShowOptions(true);
                }}
                className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent-strong)]"
              >
                {p.label}
              </button>
            ))}
          </div>
        )}

        {launchError && !launching && (
          <div className="flex items-start justify-between gap-3 border-t border-rose-300/60 bg-rose-50 px-4 py-2.5 text-[12.5px] text-rose-900 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
            <div>
              <strong>Analisis RFP gagal:</strong> {launchError}
            </div>
            <button type="button" onClick={() => setLaunchError(null)} className="shrink-0 rounded p-0.5 opacity-70 hover:opacity-100">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </form>

      {/* Visual Analytics Trio (100% Live Data — Zero Placeholders) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Card 1: Pipeline Net TCO + Bar Chart */}
        <div className="surface-card flex flex-col justify-between p-5 lg:col-span-5">
          <div className="flex items-start justify-between">
            <div>
              <div className="text-[13px] font-medium text-[var(--text-muted)]">RFP pipeline value</div>
              <div className="mt-1 tabular-nums text-[28px] font-semibold leading-tight tracking-[-0.03em] text-[var(--text-primary)]">
                {formatMoney(metrics.total_net_tco_idr, "IDR")}
              </div>
            </div>
            <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[var(--accent-strong)]">
              Net TCO
            </span>
          </div>
          <div className="mt-4 h-[108px] w-full">
            {pipelineChartData.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-lg bg-[var(--bg-app)] text-[12px] text-[var(--text-muted)]">
                Analyze an RFP/KAK to visualize commercial value
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={pipelineChartData} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}>
                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "var(--text-muted)", fontSize: 11 }} />
                  <Tooltip
                    cursor={{ fill: "var(--bg-subtle)" }}
                    contentStyle={{
                      backgroundColor: "var(--bg-surface)",
                      border: "1px solid var(--border-hairline)",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                  <Bar dataKey="value" radius={[5, 5, 0, 0]} maxBarSize={36}>
                    {pipelineChartData.map((_, idx) => (
                      <Cell key={idx} fill={BAR_COLORS[idx % BAR_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Card 2: Avg Bid Readiness Radial Gauge + Margin */}
        <div className="surface-card flex flex-col justify-between p-5 lg:col-span-4">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-medium text-[var(--text-muted)]">Bid readiness</span>
            <span className="text-[12px] text-[var(--text-muted)]">Average</span>
          </div>
          <div className="mt-3 flex items-center gap-5">
            <div className="relative flex h-[96px] w-[96px] shrink-0 items-center justify-center">
              <svg width="96" height="96" viewBox="0 0 96 96" className="-rotate-90">
                <circle cx="48" cy="48" r={ringR} fill="none" stroke="var(--bg-subtle)" strokeWidth="8" />
                <circle
                  cx="48"
                  cy="48"
                  r={ringR}
                  fill="none"
                  stroke={scoreColor(metrics.avg_bid_readiness)}
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={ringC}
                  strokeDashoffset={metrics.avg_bid_readiness !== null ? ringDash : ringC}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="tabular-nums text-[22px] font-semibold leading-none">
                  {metrics.avg_bid_readiness ?? "—"}
                </span>
                <span className="text-[10.5px] text-[var(--text-muted)]">/ 100</span>
              </div>
            </div>
            <div className="flex-1 space-y-2 text-[12.5px]">
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-muted)]">Avg margin</span>
                <span className="tabular-nums font-mono font-medium">
                  {metrics.avg_margin_pct !== null ? `${metrics.avg_margin_pct.toFixed(1)}%` : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-muted)]">From App #2</span>
                <span className="tabular-nums font-mono font-medium">{metrics.handoff_count}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-muted)]">Total deals</span>
                <span className="tabular-nums font-mono font-medium">{metrics.total_projects}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Card 3: Bid Recommendation Stages Donut */}
        <div className="surface-card flex flex-col justify-between p-5 lg:col-span-3">
          <div className="text-[13px] font-medium text-[var(--text-muted)]">Bid status</div>
          <div className="mt-3 flex items-center gap-4">
            <div className="relative flex h-[86px] w-[86px] shrink-0 items-center justify-center">
              <svg width="86" height="86" viewBox="0 0 86 86" className="-rotate-90">
                <circle cx="43" cy="43" r={donutR} fill="none" stroke="var(--bg-subtle)" strokeWidth="8" />
                {metrics.strong_bid_count > 0 && (
                  <circle cx="43" cy="43" r={donutR} fill="none" stroke="#10B981" strokeWidth="8" strokeDasharray={`${segStrong} ${donutC}`} />
                )}
                {metrics.conditional_count > 0 && (
                  <circle
                    cx="43"
                    cy="43"
                    r={donutR}
                    fill="none"
                    stroke="#F59E0B"
                    strokeWidth="8"
                    strokeDasharray={`${segCond} ${donutC}`}
                    strokeDashoffset={-segStrong}
                  />
                )}
                {metrics.draft_count > 0 && (
                  <circle
                    cx="43"
                    cy="43"
                    r={donutR}
                    fill="none"
                    stroke="#2563EB"
                    strokeWidth="8"
                    strokeDasharray={`${segDraft} ${donutC}`}
                    strokeDashoffset={-(segStrong + segCond)}
                  />
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="tabular-nums text-[18px] font-semibold leading-none">{metrics.total_projects}</span>
                <span className="text-[10px] text-[var(--text-muted)]">Total</span>
              </div>
            </div>
            <div className="flex-1 space-y-1.5 text-[12px]">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <span className="h-2 w-2 rounded-full bg-[#10B981]" /> Strong Bid
                </span>
                <span className="tabular-nums font-mono font-medium">{metrics.strong_bid_count}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <span className="h-2 w-2 rounded-full bg-[#F59E0B]" /> Conditional
                </span>
                <span className="tabular-nums font-mono font-medium">{metrics.conditional_count}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <span className="h-2 w-2 rounded-full bg-[#2563EB]" /> Draft
                </span>
                <span className="tabular-nums font-mono font-medium">{metrics.draft_count}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Filter Toolbar + Projects Table / Grid */}
      <div className="surface-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter RFP projects..."
                className="h-8 w-52 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-app)] pl-8 pr-2.5 text-[12.5px]"
              />
            </div>
            {(
              [
                { id: "all", label: "All" },
                { id: "strong", label: "Strong Bid" },
                { id: "conditional", label: "Conditional" },
                { id: "handoff", label: "From AccountPilot" },
                { id: "draft", label: "Draft" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`h-8 rounded-lg px-2.5 text-[12px] font-medium transition-colors ${
                  statusFilter === f.id
                    ? "bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-app)] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`rounded-md p-1.5 ${viewMode === "table" ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs" : "text-[var(--text-muted)]"}`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              className={`rounded-md p-1.5 ${viewMode === "grid" ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs" : "text-[var(--text-muted)]"}`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-14 text-[13px] text-[var(--text-muted)]">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading RFP projects...
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <div className="text-[14px] font-semibold">No RFP projects yet</div>
            <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">
              Enter a KAK/TOR title, paste an email brief, or upload PDF/DOCX/XLSX above to generate a complete bid package.
            </p>
          </div>
        ) : viewMode === "table" ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-app)]/60 text-[11.5px] font-medium text-[var(--text-muted)]">
                  <th className="px-4 py-2.5">Project &amp; Client</th>
                  <th className="px-4 py-2.5">Input</th>
                  <th className="px-4 py-2.5 text-right">Net Contract</th>
                  <th className="px-4 py-2.5 text-right">Margin</th>
                  <th className="px-4 py-2.5 text-center">Readiness</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {filtered.map((p) => {
                  const tone = monogramTone(p.client_label || p.title);
                  const bp = bidPill(p.analysis?.bid_recommendation);
                  const tcoVal = p.analysis?.net_tco_idr ?? p.net_tco ?? 0;
                  return (
                    <tr key={p.id} className="transition-colors hover:bg-[var(--bg-app)]/50">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-mono text-[11.5px] font-semibold"
                            style={{ backgroundColor: tone.bg, color: tone.fg }}
                          >
                            {companyMonogram(p.client_label || p.title)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => onSelectProject(p.id)}
                                className="truncate font-semibold text-[var(--text-primary)] hover:text-[var(--accent-strong)]"
                              >
                                {p.title}
                              </button>
                              {p.source_origin === "accountpilot_handoff" && (
                                <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent-strong)]">
                                  From AccountPilot
                                </span>
                              )}
                            </div>
                            <div className="truncate text-[12px] text-[var(--text-muted)]">
                              {p.client_label || p.analysis?.detected_industry || "Enterprise"} · {p.sources.length} source(s)
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] uppercase text-[var(--text-secondary)]">
                          {p.input_type}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums font-mono font-medium">
                        {tcoVal > 0 ? formatMoney(tcoVal, p.currency) : "—"}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums font-mono text-[12.5px]">
                        {p.analysis ? `${p.analysis.blended_margin_pct.toFixed(1)}%` : "—"}
                      </td>
                      <td className="px-4 py-3 text-center tabular-nums font-mono font-semibold">
                        {p.analysis ? (
                          <span style={{ color: scoreColor(p.analysis.bid_readiness_score) }}>
                            {p.analysis.bid_readiness_score}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium"
                          style={{ backgroundColor: bp.bg, color: bp.fg }}
                        >
                          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: bp.fg }} />
                          {bp.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectProject(p.id)}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[12px] font-medium hover:border-[var(--accent)] hover:text-[var(--accent-strong)]"
                          >
                            Open
                            <ArrowUpRight className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteProject(p.id)}
                            className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 p-4 md:grid-cols-2 xl:grid-cols-3">
            {filtered.map((p) => {
              const tone = monogramTone(p.client_label || p.title);
              const bp = bidPill(p.analysis?.bid_recommendation);
              return (
                <div key={p.id} className="surface-card flex flex-col justify-between p-4">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-mono text-[11.5px] font-semibold"
                          style={{ backgroundColor: tone.bg, color: tone.fg }}
                        >
                          {companyMonogram(p.client_label || p.title)}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate font-semibold">{p.title}</div>
                          <div className="truncate text-[12px] text-[var(--text-muted)]">{p.client_label || "Enterprise"}</div>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ backgroundColor: bp.bg, color: bp.fg }}>
                        {bp.label}
                      </span>
                    </div>
                    <div className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-[var(--bg-app)] p-2.5 text-[11.5px]">
                      <div>
                        <div className="text-[var(--text-muted)]">Net TCO</div>
                        <div className="font-mono font-semibold">
                          {p.analysis ? formatMoney(p.analysis.net_tco_idr, p.currency) : "—"}
                        </div>
                      </div>
                      <div>
                        <div className="text-[var(--text-muted)]">Margin</div>
                        <div className="font-mono font-semibold">{p.analysis ? `${p.analysis.blended_margin_pct.toFixed(1)}%` : "—"}</div>
                      </div>
                      <div>
                        <div className="text-[var(--text-muted)]">Readiness</div>
                        <div className="font-mono font-semibold">{p.analysis ? `${p.analysis.bid_readiness_score}/100` : "—"}</div>
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => onSelectProject(p.id)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#10B981] px-3 text-[12px] font-medium text-white hover:bg-[#059669]"
                    >
                      Open Workspace
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteProject(p.id)}
                      className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
