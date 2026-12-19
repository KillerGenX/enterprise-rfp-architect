"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  BookmarkCheck,
  Building2,
  CheckCircle2,
  Cpu,
  Download,
  FileText,
  KeyRound,
  Layers,
  LogIn,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  analyzeRFP,
  exportBlueprintMarkdown,
  fetchSampleRFPs,
  getApiBaseUrl,
} from "@/lib/api";
import {
  getSupabaseClient,
  isSupabaseConfigured,
  saveBlueprintToSupabase,
} from "@/lib/supabase";
import type {
  SampleRFPSummary,
  SolutionBlueprintResponse,
  TCOBreakdown,
} from "@/lib/types";
import { AuthModal } from "@/components/AuthModal";
import { MermaidDiagram } from "@/components/MermaidDiagram";
import { TCOSimulatorPanel } from "@/components/TCOSimulatorPanel";

type ActiveTab = "architecture" | "rag" | "tco" | "risks";

const FALLBACK_SAMPLES: SampleRFPSummary[] = [
  {
    sample_id: "fintech_hybrid_cloud_rfp",
    title: "Nusantara Digital Bank — Hybrid Cloud, SD-WAN & Zero-Trust",
    filename: "fintech_hybrid_cloud_rfp.md",
    content: `# Synthetic RFP #1: Nusantara Digital Bank — Hybrid Cloud, SD-WAN & Zero-Trust Modernization

- **Client (Fictitious):** PT Bank Nusantara Digital Tbk
- **Primary Contact (Synthetic PII):** Budi Santoso (budi.santoso@banknusantara.example.com, +62-812-3456-7890)
- **Indicative 3-Year Budget Ceiling:** USD 750,000

## Functional & Technical Requirements
1. **Multi-Branch Connectivity:** Replace legacy MPLS across 25 regional branches with managed SD-WAN supporting dual-link failover.
2. **Sovereign Hybrid Cloud & DR:** Deploy in-country sovereign cloud with strict data residency, RPO < 15 minutes, and RTO < 1 hour.
3. **Cybersecurity & Compliance:** Implement Zero-Trust Network Access (ZTNA) for 500 internal employees and 24/7 managed SOC aligned with ISO 27001.
4. **Private AI Pilot:** In-country private LLM knowledge assistant with zero external data retention.`,
  },
];

export default function EnterpriseRFPWorkbench() {
  const [samples, setSamples] = useState<SampleRFPSummary[]>(FALLBACK_SAMPLES);
  const [selectedSampleId, setSelectedSampleId] = useState<string>(
    FALLBACK_SAMPLES[0].sample_id
  );
  const [rfpText, setRfpText] = useState<string>(FALLBACK_SAMPLES[0].content);
  const [mode, setMode] = useState<"demo" | "live">("demo");
  const [llmProvider, setLlmProvider] = useState<"gemini" | "openai">("gemini");
  const [apiKeyOverride, setApiKeyOverride] = useState<string>("");
  const [discountPct, setDiscountPct] = useState<number>(5);

  const [blueprint, setBlueprint] = useState<SolutionBlueprintResponse | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>("architecture");
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchSampleRFPs()
      .then((list) => {
        if (!active) return;
        setBackendOnline(true);
        if (list.length > 0) {
          setSamples(list);
          setSelectedSampleId(list[0].sample_id);
          setRfpText(list[0].content);
        }
      })
      .catch(() => {
        if (active) setBackendOnline(false);
      });

    const sb = getSupabaseClient();
    if (sb) {
      sb.auth.getUser().then(({ data }) => {
        if (active && data.user) {
          setUserEmail(data.user.email || "Authenticated Architect");
          setUserId(data.user.id);
        }
      });
    }
    return () => {
      active = false;
    };
  }, []);

  const handleAnalyze = async () => {
    setLoading(true);
    setError(null);
    setSavedToast(null);
    try {
      const result = await analyzeRFP({
        rfp_text: rfpText,
        mode,
        llm_provider: mode === "live" ? llmProvider : undefined,
        api_key_override: mode === "live" ? apiKeyOverride.trim() || undefined : undefined,
        top_k: 4,
        discount_pct: discountPct,
      });
      setBlueprint(result);
      setBackendOnline(true);
      setActiveTab("architecture");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to synthesize RFP blueprint");
    } finally {
      setLoading(false);
    }
  };

  const handleExportMarkdown = async () => {
    if (!blueprint) return;
    setExporting(true);
    try {
      const md = await exportBlueprintMarkdown(blueprint);
      const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${blueprint.blueprint_id.toLowerCase()}-solution-blueprint.md`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed");
    } finally {
      setExporting(false);
    }
  };

  const handleSaveToSupabase = async () => {
    if (!blueprint) return;
    if (!userId) {
      setAuthModalOpen(true);
      return;
    }
    setSaving(true);
    setSavedToast(null);
    try {
      await saveBlueprintToSupabase(userId, blueprint);
      setSavedToast(`Saved ${blueprint.blueprint_id} to private Supabase workspace (RLS).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save to Supabase");
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    const sb = getSupabaseClient();
    if (sb) await sb.auth.signOut();
    setUserEmail(null);
    setUserId(null);
  };

  const handleTcoUpdated = (updated: TCOBreakdown) => {
    setBlueprint((prev) => (prev ? { ...prev, tco_financials: updated } : prev));
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Executive Dark Header */}
      <header className="bg-[#0B1220] text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center">
              <Layers className="h-5 w-5 text-indigo-400" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold tracking-tight">
                Enterprise RFP & Solution Architect Copilot
              </h1>
              <p className="text-xs text-slate-400">
                Applied AI Workbench · Hybrid RAG · PII Guardrails · 3-Year TCO/ROI Engine
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium border ${
                mode === "demo"
                  ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/30"
                  : "bg-indigo-500/10 text-indigo-300 border-indigo-500/30"
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {mode === "demo" ? "Zero-Cost Demo Mode" : `Live LLM (${llmProvider})`}
            </span>

            {userEmail ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-300 hidden sm:inline">
                  {userEmail}
                </span>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition"
                >
                  <LogOut className="h-3.5 w-3.5" /> Sign Out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition"
              >
                <LogIn className="h-3.5 w-3.5 text-emerald-400" />
                {isSupabaseConfigured ? "Supabase Sign In" : "Workspace Auth"}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {backendOnline === false && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">FastAPI backend not reachable at {getApiBaseUrl()}.</span>{" "}
              Start it locally with{" "}
              <code className="bg-amber-100 px-1.5 py-0.5 rounded font-mono">
                uvicorn app.main:app --reload --port 8000
              </code>{" "}
              inside <code className="font-mono">backend/</code>, or point{" "}
              <code className="font-mono">NEXT_PUBLIC_API_URL</code> to your Hugging Face Spaces container.
            </div>
          </div>
        )}

        {/* Input & Execution Control Card */}
        <section className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-indigo-600" />
              <h2 className="text-sm font-semibold text-slate-900">
                1. Client RFP / Discovery Brief Input
              </h2>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs text-slate-500">Synthetic Samples:</span>
              {samples.map((sample) => (
                <button
                  key={sample.sample_id}
                  type="button"
                  onClick={() => {
                    setSelectedSampleId(sample.sample_id);
                    setRfpText(sample.content);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium border transition ${
                    selectedSampleId === sample.sample_id
                      ? "bg-indigo-600 text-white border-indigo-600"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {sample.sample_id.includes("fintech")
                    ? "Bank Hybrid Cloud + SD-WAN"
                    : sample.sample_id.includes("mining")
                    ? "Mining Private 5G + Edge AI"
                    : sample.title.slice(0, 28)}
                </button>
              ))}
            </div>
          </div>

          <div className="p-5 grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 space-y-2">
              <textarea
                rows={9}
                value={rfpText}
                onChange={(e) => setRfpText(e.target.value)}
                placeholder="Paste client RFP requirements, SLA targets, site counts, and budget ceiling..."
                className="w-full rounded-xl border border-slate-300 bg-slate-50/40 p-3.5 text-sm font-mono text-slate-800 leading-relaxed focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                Pre-LLM PII Redaction Guardrail automatically strips emails, phones, IPv4s, and IDs before analysis.
              </p>
            </div>

            {/* Dual-Mode Controls */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 flex flex-col justify-between space-y-4">
              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Execution Mode
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setMode("demo")}
                      className={`rounded-lg py-2 text-xs font-semibold border transition ${
                        mode === "demo"
                          ? "bg-emerald-600 text-white border-emerald-600"
                          : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      Demo Mode (Free)
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode("live")}
                      className={`rounded-lg py-2 text-xs font-semibold border transition ${
                        mode === "live"
                          ? "bg-indigo-600 text-white border-indigo-600"
                          : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      Live LLM Mode
                    </button>
                  </div>
                </div>

                {mode === "live" && (
                  <div className="space-y-2.5 pt-1 border-t border-slate-200">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Provider
                      </label>
                      <select
                        value={llmProvider}
                        onChange={(e) =>
                          setLlmProvider(e.target.value as "gemini" | "openai")
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                      >
                        <option value="gemini">Google Gemini (gemini-2.5-flash)</option>
                        <option value="openai">OpenAI / Compatible (gpt-4o-mini)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        API Key (Optional BYOK if not set on backend)
                      </label>
                      <div className="relative">
                        <KeyRound className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                        <input
                          type="password"
                          value={apiKeyOverride}
                          onChange={(e) => setApiKeyOverride(e.target.value)}
                          placeholder="AIza... or sk-..."
                          className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-slate-700">Initial Discount</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {discountPct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={25}
                    value={discountPct}
                    onChange={(e) => setDiscountPct(Number(e.target.value))}
                    className="w-full accent-indigo-600"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={loading || rfpText.trim().length < 20}
                onClick={handleAnalyze}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 transition"
              >
                <Cpu className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
                {loading
                  ? "Synthesizing Blueprint..."
                  : "Generate Solution Blueprint"}
              </button>
            </div>
          </div>

          {error && (
            <div className="mx-5 mb-5 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs text-rose-800 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </section>

        {/* Blueprint Output Section */}
        {blueprint && (
          <section className="space-y-5">
            {/* Guardrail + Export Action Bar */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 text-white px-3 py-1.5 text-xs font-semibold">
                  <Building2 className="h-3.5 w-3.5 text-indigo-400" />
                  {blueprint.client_label}
                </div>
                <span className="text-xs font-mono text-slate-500">
                  {blueprint.blueprint_id}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
                    blueprint.pii_report.pii_detected
                      ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                      : "bg-slate-100 text-slate-700"
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  PII Guardrail: {blueprint.pii_report.total_redactions} redacted
                  {blueprint.pii_report.pii_detected &&
                    ` (${Object.entries(blueprint.pii_report.redactions_by_type)
                      .map(([k, v]) => `${k}: ${v}`)
                      .join(", ")})`}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {isSupabaseConfigured && (
                  <button
                    type="button"
                    onClick={handleSaveToSupabase}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition"
                  >
                    <BookmarkCheck className="h-3.5 w-3.5 text-emerald-600" />
                    {saving ? "Saving..." : "Save to Supabase"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleExportMarkdown}
                  disabled={exporting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 transition"
                >
                  <Download className="h-3.5 w-3.5" />
                  {exporting ? "Exporting..." : "Export Markdown (.md)"}
                </button>
              </div>
            </div>

            {savedToast && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                {savedToast}
              </div>
            )}

            {/* Navigation Tabs */}
            <div className="flex items-center gap-2 border-b border-slate-200 overflow-x-auto">
              {(
                [
                  ["architecture", "Executive & Architecture"],
                  ["rag", `Hybrid RAG Citations (${blueprint.matched_services.length})`],
                  ["tco", "Interactive TCO & ROI Simulator"],
                  ["risks", `Risks (${blueprint.risk_register.length}) & Discovery`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={`px-4 py-2.5 text-xs sm:text-sm font-semibold border-b-2 whitespace-nowrap transition ${
                    activeTab === key
                      ? "border-indigo-600 text-indigo-700"
                      : "border-transparent text-slate-500 hover:text-slate-900"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Tab 1: Executive Summary + Mermaid Architecture + ADRs */}
            {activeTab === "architecture" && (
              <div className="space-y-5">
                <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Executive Solution Summary
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {blueprint.compliance_frameworks.map((fw) => (
                        <span
                          key={fw}
                          className="rounded-full bg-indigo-50 border border-indigo-100 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700"
                        >
                          {fw}
                        </span>
                      ))}
                    </div>
                  </div>
                  <p className="text-sm text-slate-700 leading-relaxed">
                    {blueprint.executive_summary}
                  </p>
                  {blueprint.llm_notes && (
                    <p className="text-xs text-slate-500 bg-slate-50 border border-slate-100 rounded-lg px-3 py-2">
                      {blueprint.llm_notes}
                    </p>
                  )}
                </div>

                <MermaidDiagram chart={blueprint.mermaid_architecture} />

                <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Architecture Decision Records (ADRs)
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {blueprint.architecture_decisions.map((adr) => (
                      <div
                        key={adr.adr_id}
                        className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-1.5"
                      >
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            {adr.adr_id}
                          </span>
                          <h4 className="text-xs font-semibold text-slate-900">
                            {adr.title}
                          </h4>
                        </div>
                        <p className="text-xs text-slate-700">{adr.decision}</p>
                        <p className="text-[11px] text-slate-500">
                          <span className="font-semibold">Trade-off:</span> {adr.trade_off}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Tab 2: Hybrid RAG Citations & Extracted Requirements */}
            {activeTab === "rag" && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {blueprint.matched_services.map((svc) => (
                    <div
                      key={svc.service_id}
                      className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-[11px] font-mono bg-slate-100 text-slate-700 px-2 py-0.5 rounded">
                            {svc.service_id}
                          </span>
                          <h4 className="mt-1 text-sm font-semibold text-slate-900">
                            {svc.name}
                          </h4>
                        </div>
                        <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 shrink-0">
                          SLA {svc.sla_uptime_pct}%
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {svc.rationale}
                      </p>
                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-[11px]">
                        <div>
                          <span className="text-slate-400 block">BM25 Score</span>
                          <span className="font-semibold text-slate-800 tabular-nums">
                            {svc.bm25_score.toFixed(2)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Semantic Cos</span>
                          <span className="font-semibold text-slate-800 tabular-nums">
                            {svc.semantic_score.toFixed(3)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Hybrid RRF</span>
                          <span className="font-semibold text-indigo-700 tabular-nums">
                            {svc.hybrid_rrf_score.toFixed(4)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/70">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Extracted Requirements & Compliance Matrix
                    </h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500 uppercase tracking-wider">
                        <tr>
                          <th className="px-4 py-3">ID</th>
                          <th className="px-4 py-3">Domain</th>
                          <th className="px-4 py-3">Priority</th>
                          <th className="px-4 py-3">Requirement Summary</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {blueprint.requirements.map((req) => (
                          <tr key={req.req_id}>
                            <td className="px-4 py-3 font-mono font-semibold text-slate-700">
                              {req.req_id}
                            </td>
                            <td className="px-4 py-3 font-medium text-slate-900">
                              {req.domain}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                  req.priority === "Must-Have"
                                    ? "bg-rose-50 text-rose-700"
                                    : "bg-amber-50 text-amber-700"
                                }`}
                              >
                                {req.priority}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-slate-600">{req.summary}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* Tab 3: Interactive TCO / ROI / Margin Simulator */}
            {activeTab === "tco" && (
              <TCOSimulatorPanel
                key={blueprint.blueprint_id}
                initialTco={blueprint.tco_financials}
                onTcoUpdated={handleTcoUpdated}
              />
            )}

            {/* Tab 4: Risk Register & Discovery Questions */}
            {activeTab === "risks" && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-amber-600" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      Technical, Compliance & Commercial Risk Register
                    </h3>
                  </div>
                  <div className="space-y-3">
                    {blueprint.risk_register.map((risk) => (
                      <div
                        key={risk.risk_id}
                        className="rounded-xl border border-slate-200 p-3.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-900">
                            {risk.risk_id} · {risk.category}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              risk.severity === "High"
                                ? "bg-rose-50 text-rose-700"
                                : risk.severity === "Medium"
                                ? "bg-amber-50 text-amber-700"
                                : "bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {risk.severity}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700">{risk.description}</p>
                        <p className="text-[11px] text-slate-500">
                          <span className="font-semibold text-slate-700">Mitigation:</span>{" "}
                          {risk.mitigation}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Recommended Client Discovery Questions
                  </h3>
                  <p className="text-xs text-slate-500">
                    Use these targeted prompts during technical & commercial workshops to close sizing gaps.
                  </p>
                  <ul className="space-y-2.5 pt-1">
                    {blueprint.discovery_questions.map((q, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2.5 rounded-lg bg-slate-50 border border-slate-100 p-3 text-xs text-slate-700 leading-relaxed"
                      >
                        <span className="h-5 w-5 rounded-full bg-indigo-100 text-indigo-700 font-bold text-[11px] flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span>{q}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </section>
        )}
      </main>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(email, uid) => {
          setUserEmail(email);
          setUserId(uid);
        }}
      />
    </div>
  );
}
