"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Building2,
  Cpu,
  Database,
  FileSpreadsheet,
  FileText,
  FileUp,
  KeyRound,
  Layers,
  LogIn,
  LogOut,
  Mail,
  Moon,
  Presentation,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import {
  analyzeRFP,
  exportDeliverable,
  fetchSampleRFPs,
  formatMoney,
  getApiBaseUrl,
  ingestDocuments,
} from "@/lib/api";
import { getSupabaseClient } from "@/lib/supabase";
import type {
  AuthSession,
  CurrencyCode,
  IngestedSourceSummary,
  OutputLanguage,
  SampleRFPSummary,
  SolutionBlueprintResponse,
  TCOBreakdown,
} from "@/lib/types";
import { AuthModal } from "@/components/AuthModal";
import { KnowledgeBasePanel } from "@/components/KnowledgeBasePanel";
import { MermaidDiagram } from "@/components/MermaidDiagram";
import { SecurityVaultPanel } from "@/components/SecurityVaultPanel";
import { TCOSimulatorPanel } from "@/components/TCOSimulatorPanel";

type AppView = "workspace" | "knowledge" | "settings";
type DossierTab = "overview" | "grounding" | "commercials" | "risks";

const FALLBACK_SAMPLE: SampleRFPSummary = {
  sample_id: "kak_bank_hybrid_cloud_id",
  title: "KAK Bank Nusantara — Hybrid Cloud, SD-WAN & Zero-Trust",
  filename: "kak_bank_hybrid_cloud_id.md",
  input_type: "kak",
  language: "id",
  content: `# KAK — Modernisasi Hybrid Cloud, SD-WAN & Zero-Trust PT Bank Nusantara Digital

- **Instansi / Klien (Fiktif):** PT Bank Nusantara Digital Tbk
- **Narahubung (PII Sintetis):** Budi Santoso (budi.santoso@banknusantara.example.com, +62-812-3456-7890)
- **Pagu Anggaran 3 Tahun (Ceiling):** Rp 12 Miliar

## Ruang Lingkup & Persyaratan Teknis
1. **Konektivitas Multi-Cabang (SD-WAN):** Mengganti jalur MPLS lama di 25 cabang regional dengan Managed SD-WAN dual-link (Fiber + 5G).
2. **Sovereign Hybrid Cloud & DRC:** Infrastruktur Hybrid Cloud dalam negeri sesuai PP 71/2019 & OJK, RPO < 15 menit, RTO < 1 jam.
3. **Keamanan Siber Zero-Trust & SOC 24/7:** ZTNA untuk 500 karyawan internal dan Managed SOC 24/7 sesuai ISO 27001 & UU PDP.
4. **Pilot Private AI Kebijakan Kredit:** Infrastruktur Private LLM dalam negeri tanpa mengirim data keluar Indonesia.`,
};

export default function SolutionStudioApp() {
  const [view, setView] = useState<AppView>("workspace");
  const [isDark, setIsDark] = useState(false);

  // Global output controls (UI stays English; deliverables default to Bahasa Indonesia + IDR!)
  const [outputLanguage, setOutputLanguage] = useState<OutputLanguage>("id");
  const [currency, setCurrency] = useState<CurrencyCode>("IDR");
  const [mode, setMode] = useState<"demo" | "live">("demo");

  // Multi-user Auth Session
  const [session, setSession] = useState<AuthSession | null>(null);
  const [authOpen, setAuthOpen] = useState(false);

  // Multi-format intake state
  const [samples, setSamples] = useState<SampleRFPSummary[]>([FALLBACK_SAMPLE]);
  const [activeSampleId, setActiveSampleId] = useState<string>(FALLBACK_SAMPLE.sample_id);
  const [rfpText, setRfpText] = useState<string>(FALLBACK_SAMPLE.content);
  const [uploadedFiles, setUploadedFiles] = useState<File[]>([]);
  const [ingestedSources, setIngestedSources] = useState<IngestedSourceSummary[]>([]);
  const [discountPct, setDiscountPct] = useState<number>(5);

  // Blueprint output state
  const [blueprint, setBlueprint] = useState<SolutionBlueprintResponse | null>(null);
  const [dossierTab, setDossierTab] = useState<DossierTab>("overview");
  const [loading, setLoading] = useState(false);
  const [exportingFmt, setExportingFmt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Theme initialization
  useEffect(() => {
    const saved = window.localStorage.getItem("studio-theme");
    const prefersDark =
      saved === "dark" ||
      (!saved && window.matchMedia("(prefers-color-scheme: dark)").matches);
    setIsDark(prefersDark);
    document.documentElement.classList.toggle("dark", prefersDark);
  }, []);

  const toggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle("dark", next);
      window.localStorage.setItem("studio-theme", next ? "dark" : "light");
      return next;
    });
  };

  // Load samples & existing Supabase session
  useEffect(() => {
    let active = true;
    fetchSampleRFPs()
      .then((list) => {
        if (!active) return;
        setBackendOnline(true);
        if (list.length > 0) {
          setSamples(list);
          setActiveSampleId(list[0].sample_id);
          setRfpText(list[0].content);
        }
      })
      .catch(() => {
        if (active) setBackendOnline(false);
      });

    const sb = getSupabaseClient();
    if (sb) {
      sb.auth.getSession().then(({ data }) => {
        if (active && data.session?.user) {
          setSession({
            userId: data.session.user.id,
            email: data.session.user.email || "architect@enterprise.id",
            accessToken: data.session.access_token,
            authType: "supabase",
          });
        }
      });
    }
    return () => {
      active = false;
    };
  }, []);

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files || []);
    if (picked.length > 0) {
      setUploadedFiles((prev) => [...prev, ...picked]);
    }
    e.target.value = "";
  };

  const removeFile = (idx: number) => {
    setUploadedFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSynthesize = async () => {
    if (mode === "live" && !session) {
      setAuthOpen(true);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      let textToAnalyze = rfpText;
      let sourcesMeta: IngestedSourceSummary[] = [];

      // Run Multi-Format Document Ingestion whenever files are attached
      if (uploadedFiles.length > 0) {
        const ingested = await ingestDocuments(rfpText, uploadedFiles);
        textToAnalyze = ingested.sanitized_text;
        sourcesMeta = ingested.sources;
        setIngestedSources(ingested.sources);
      } else {
        setIngestedSources([]);
      }

      const result = await analyzeRFP(
        {
          rfp_text: textToAnalyze,
          input_sources: sourcesMeta,
          output_language: outputLanguage,
          currency,
          mode,
          top_k: 4,
          discount_pct: discountPct,
        },
        session
      );
      setBlueprint(result);
      setBackendOnline(true);
      setDossierTab("overview");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Synthesis failed");
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = async (format: "pptx" | "pdf" | "xlsx" | "markdown") => {
    if (!blueprint) return;
    setExportingFmt(format);
    setError(null);
    try {
      const { blob, filename } = await exportDeliverable(blueprint, format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Export ${format} failed`);
    } finally {
      setExportingFmt(null);
    }
  };

  const handleSignOut = async () => {
    const sb = getSupabaseClient();
    if (sb) await sb.auth.signOut();
    setSession(null);
    setMode("demo");
  };

  const handleTcoUpdated = (updated: TCOBreakdown) => {
    setBlueprint((prev) => (prev ? { ...prev, tco_financials: updated } : prev));
  };

  const sampleChipLabel = (s: SampleRFPSummary) => {
    if (s.input_type === "kak") return "KAK Bank (Rp 12M)";
    if (s.input_type === "tor") return "TOR Tambang 5G (Rp 18M)";
    if (s.input_type === "email_thread") return "Email Thread Ritel (Rp 14M)";
    return s.title.slice(0, 26);
  };

  return (
    <div className="min-h-screen flex bg-[#FAF9F6] dark:bg-[#0B0D10] text-[#111315] dark:text-[#F4F4F6]">
      {/* Slim Linear-Inspired Workspace Rail (Distinct Teal-Obsidian DNA) */}
      <aside className="w-60 shrink-0 hidden md:flex flex-col border-r border-stone-200 dark:border-zinc-800/90 bg-white dark:bg-[#0F1218]">
        <div className="px-4 py-4 border-b border-stone-200/80 dark:border-zinc-800/80 flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-lg bg-teal-600 text-white flex items-center justify-center shadow-xs">
            <Layers className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold tracking-tight truncate">
              Solution Studio
            </div>
            <div className="text-[10px] text-stone-500 dark:text-zinc-400 truncate">
              Enterprise RFP Architect v2.2
            </div>
          </div>
        </div>

        <nav className="flex-1 p-2.5 space-y-1">
          <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-stone-400 dark:text-zinc-500">
            Workspace
          </div>
          {(
            [
              ["workspace", "Solution Studio", Cpu],
              ["knowledge", "Knowledge Base (RAG)", Database],
              ["settings", "BYOK & Security Vault", KeyRound],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setView(id)}
              className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                view === id
                  ? "bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 border border-teal-200/70 dark:border-teal-800/60"
                  : "text-stone-600 dark:text-zinc-400 hover:bg-stone-100/80 dark:hover:bg-zinc-800/50"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </nav>

        {/* Bottom Identity & Theme Controls */}
        <div className="p-3 border-t border-stone-200/80 dark:border-zinc-800/80 space-y-2.5">
          <button
            type="button"
            onClick={toggleTheme}
            className="w-full flex items-center justify-between rounded-lg border border-stone-200 dark:border-zinc-800 px-3 py-1.5 text-xs text-stone-600 dark:text-zinc-300 hover:bg-stone-50 dark:hover:bg-zinc-800/60 transition"
          >
            <span>{isDark ? "Dark Obsidian" : "Warm Paper"}</span>
            {isDark ? (
              <Moon className="h-3.5 w-3.5 text-teal-400" />
            ) : (
              <Sun className="h-3.5 w-3.5 text-amber-500" />
            )}
          </button>

          {session ? (
            <div className="rounded-lg border border-stone-200 dark:border-zinc-800 p-2.5 space-y-1.5">
              <div className="text-[10px] uppercase tracking-wider font-semibold text-teal-700 dark:text-teal-400">
                Authenticated Workspace
              </div>
              <div className="text-xs font-mono truncate">{session.email}</div>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1 text-[11px] text-stone-500 hover:text-rose-600 dark:text-zinc-400"
              >
                <LogOut className="h-3 w-3" /> Sign Out
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-stone-900 dark:bg-zinc-800 px-3 py-2 text-xs font-semibold text-white hover:opacity-90 transition"
            >
              <LogIn className="h-3.5 w-3.5 text-teal-400" />
              Sign In (Live + BYOK)
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Contextual Command Bar */}
        <header className="sticky top-0 z-30 border-b border-stone-200 dark:border-zinc-800/90 bg-white/90 dark:bg-[#0F1218]/90 backdrop-blur-md">
          <div className="px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
            {/* Mobile view switcher + Breadcrumb */}
            <div className="flex items-center gap-3">
              <span className="text-sm font-semibold tracking-tight">
                {view === "workspace"
                  ? "Solution Studio"
                  : view === "knowledge"
                  ? "Knowledge Base (RAG)"
                  : "BYOK & Security Vault"}
              </span>
              <span className="hidden sm:inline-flex items-center gap-1 rounded-full border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/50 px-2.5 py-0.5 text-[11px] font-medium text-teal-800 dark:text-teal-300">
                <Sparkles className="h-3 w-3" />
                {mode === "demo" ? "Demo Sandbox" : "Live LLM Mode"}
              </span>
            </div>

            {/* Output Language + Currency + Theme (mobile) + Multi-Export */}
            <div className="flex items-center gap-2 flex-wrap">
              {/* Output Language Toggle */}
              <div className="inline-flex rounded-lg border border-stone-200 dark:border-zinc-800 p-0.5 bg-stone-50 dark:bg-zinc-900 text-[11px]">
                <button
                  type="button"
                  onClick={() => setOutputLanguage("id")}
                  className={`px-2 py-1 rounded-md font-semibold transition ${
                    outputLanguage === "id"
                      ? "bg-white dark:bg-zinc-800 text-teal-700 dark:text-teal-300 shadow-2xs"
                      : "text-stone-500 dark:text-zinc-400"
                  }`}
                >
                  Output: ID
                </button>
                <button
                  type="button"
                  onClick={() => setOutputLanguage("en")}
                  className={`px-2 py-1 rounded-md font-semibold transition ${
                    outputLanguage === "en"
                      ? "bg-white dark:bg-zinc-800 text-teal-700 dark:text-teal-300 shadow-2xs"
                      : "text-stone-500 dark:text-zinc-400"
                  }`}
                >
                  EN
                </button>
              </div>

              {/* Currency Toggle */}
              <div className="inline-flex rounded-lg border border-stone-200 dark:border-zinc-800 p-0.5 bg-stone-50 dark:bg-zinc-900 text-[11px]">
                <button
                  type="button"
                  onClick={() => setCurrency("IDR")}
                  className={`px-2 py-1 rounded-md font-semibold transition ${
                    currency === "IDR"
                      ? "bg-white dark:bg-zinc-800 text-teal-700 dark:text-teal-300 shadow-2xs"
                      : "text-stone-500 dark:text-zinc-400"
                  }`}
                >
                  IDR (Rp)
                </button>
                <button
                  type="button"
                  onClick={() => setCurrency("USD")}
                  className={`px-2 py-1 rounded-md font-semibold transition ${
                    currency === "USD"
                      ? "bg-white dark:bg-zinc-800 text-teal-700 dark:text-teal-300 shadow-2xs"
                      : "text-stone-500 dark:text-zinc-400"
                  }`}
                >
                  USD ($)
                </button>
              </div>

              <button
                type="button"
                onClick={toggleTheme}
                className="md:hidden p-1.5 rounded-lg border border-stone-200 dark:border-zinc-800"
                aria-label="Toggle theme"
              >
                {isDark ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
              </button>

              {/* Multi-Format Export Strip */}
              {blueprint && view === "workspace" && (
                <div className="flex items-center gap-1.5 pl-2 border-l border-stone-200 dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() => void handleDownload("pptx")}
                    disabled={exportingFmt !== null}
                    className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-700 disabled:opacity-50 transition"
                  >
                    <Presentation className="h-3.5 w-3.5" />
                    {exportingFmt === "pptx" ? "..." : "PPTX Deck"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownload("pdf")}
                    disabled={exportingFmt !== null}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-stone-50 dark:hover:bg-zinc-800 disabled:opacity-50 transition"
                  >
                    <FileText className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                    {exportingFmt === "pdf" ? "..." : "PDF"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownload("xlsx")}
                    disabled={exportingFmt !== null}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-stone-50 dark:hover:bg-zinc-800 disabled:opacity-50 transition"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    {exportingFmt === "xlsx" ? "..." : "Excel"}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Mobile Tab Bar */}
          <div className="flex md:hidden border-t border-stone-200 dark:border-zinc-800 px-3 py-1.5 gap-2 text-xs">
            {(
              [
                ["workspace", "Studio"],
                ["knowledge", "RAG Studio"],
                ["settings", "BYOK Vault"],
              ] as const
            ).map(([id, lbl]) => (
              <button
                key={id}
                type="button"
                onClick={() => setView(id)}
                className={`px-2.5 py-1 rounded-md font-medium ${
                  view === id
                    ? "bg-teal-600 text-white"
                    : "text-stone-600 dark:text-zinc-400"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </header>

        {/* Scrollable Workspace Content */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-6xl w-full mx-auto space-y-6">
          {backendOnline === false && (
            <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>
                Backend API offline at <code className="font-mono">{getApiBaseUrl()}</code>. Start FastAPI with{" "}
                <code className="font-mono">uvicorn app.main:app --port 8000</code>.
              </span>
            </div>
          )}

          {view === "knowledge" && (
            <KnowledgeBasePanel
              session={session}
              onOpenAuth={() => setAuthOpen(true)}
            />
          )}

          {view === "settings" && (
            <SecurityVaultPanel
              session={session}
              onOpenAuth={() => setAuthOpen(true)}
            />
          )}

          {view === "workspace" && (
            <>
              {/* Multi-Format Document & Brief Intake Card */}
              <section className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] overflow-hidden">
                <div className="px-5 py-3 border-b border-stone-200/80 dark:border-zinc-800 bg-stone-50/70 dark:bg-[#161A22] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                    <span className="text-xs font-semibold uppercase tracking-wider text-stone-700 dark:text-zinc-300">
                      Multi-Source Intake (PDF · DOCX · KAK/TOR · Email Thread)
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {samples.slice(0, 3).map((s) => (
                      <button
                        key={s.sample_id}
                        type="button"
                        onClick={() => {
                          setActiveSampleId(s.sample_id);
                          setRfpText(s.content);
                          setUploadedFiles([]);
                          setOutputLanguage(s.language);
                          setCurrency(s.language === "id" ? "IDR" : "USD");
                        }}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium border transition ${
                          activeSampleId === s.sample_id
                            ? "border-teal-600 bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300"
                            : "border-stone-200 dark:border-zinc-700 hover:bg-stone-100/70 dark:hover:bg-zinc-800"
                        }`}
                      >
                        {s.input_type === "email_thread" && (
                          <Mail className="h-3 w-3" />
                        )}
                        {sampleChipLabel(s)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
                  <div className="lg:col-span-8 space-y-3">
                    <textarea
                      rows={8}
                      value={rfpText}
                      onChange={(e) => setRfpText(e.target.value)}
                      placeholder="Tempelkan KAK, TOR, thread email klien, catatan meeting, atau ringkasan kebutuhan..."
                      className="w-full rounded-xl border border-stone-200 dark:border-zinc-800 bg-stone-50/50 dark:bg-[#0D1015] p-3.5 text-xs font-mono leading-relaxed focus:outline-none focus:ring-1 focus:ring-teal-600"
                    />

                    {/* Multi-file Drop/Attach Strip */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          ref={fileInputRef}
                          type="file"
                          multiple
                          accept=".pdf,.docx,.txt,.md,.eml"
                          onChange={handleFilePick}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-stone-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium hover:border-teal-600 dark:hover:border-teal-500 transition"
                        >
                          <FileUp className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                          Attach PDF / DOCX / KAK / TOR
                        </button>
                        {uploadedFiles.map((f, idx) => (
                          <span
                            key={`${f.name}-${idx}`}
                            className="inline-flex items-center gap-1.5 rounded-md bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 px-2 py-1 text-[11px] font-medium text-teal-800 dark:text-teal-300"
                          >
                            {f.name}
                            <button
                              type="button"
                              onClick={() => removeFile(idx)}
                              aria-label="Remove file"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                      <span className="text-[11px] text-stone-500 dark:text-zinc-400 inline-flex items-center gap-1">
                        <ShieldCheck className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                        Auto PII Redaction (Email, HP, IP, NPWP)
                      </span>
                    </div>
                  </div>

                  {/* Execution Mode & Action Rail */}
                  <div className="lg:col-span-4 rounded-xl border border-stone-200/80 dark:border-zinc-800 bg-stone-50/50 dark:bg-[#0E1117] p-4 flex flex-col justify-between space-y-4">
                    <div className="space-y-3.5">
                      <div>
                        <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-zinc-400 mb-1.5">
                          Execution Mode
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => setMode("demo")}
                            className={`rounded-lg py-2 text-xs font-semibold border transition ${
                              mode === "demo"
                                ? "bg-teal-600 text-white border-teal-600"
                                : "bg-white dark:bg-zinc-900 border-stone-200 dark:border-zinc-700"
                            }`}
                          >
                            Demo (Free)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMode("live");
                              if (!session) setAuthOpen(true);
                            }}
                            className={`rounded-lg py-2 text-xs font-semibold border transition ${
                              mode === "live"
                                ? "bg-stone-900 dark:bg-teal-600 text-white border-stone-900 dark:border-teal-600"
                                : "bg-white dark:bg-zinc-900 border-stone-200 dark:border-zinc-700"
                            }`}
                          >
                            Live (BYOK)
                          </button>
                        </div>
                        <p className="text-[11px] text-stone-500 dark:text-zinc-400 mt-1.5">
                          {mode === "demo"
                            ? "Instant deterministic demo with IDR/ID output & zero API spend."
                            : session
                            ? "Uses your AES-256 encrypted key from BYOK Vault + private RAG docs."
                            : "Sign in required to unlock encrypted BYOK Vault."}
                        </p>
                      </div>

                      <div>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="text-stone-600 dark:text-zinc-400">
                            Initial Discount
                          </span>
                          <span className="font-semibold tabular-nums">{discountPct}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={25}
                          value={discountPct}
                          onChange={(e) => setDiscountPct(Number(e.target.value))}
                          className="w-full accent-teal-600"
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={loading || (rfpText.trim().length < 20 && uploadedFiles.length === 0)}
                      onClick={handleSynthesize}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 hover:bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white shadow-xs disabled:opacity-50 transition"
                    >
                      <Cpu className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
                      {loading ? "Synthesizing Blueprint..." : "Generate Solution Blueprint"}
                    </button>
                  </div>
                </div>

                {error && (
                  <div className="mx-5 mb-4 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
                    {error}
                  </div>
                )}
              </section>

              {/* Executive Dossier Output */}
              {blueprint && (
                <section className="space-y-5">
                  {/* Dossier Meta Bar */}
                  <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 dark:bg-zinc-800 text-white px-2.5 py-1 text-xs font-semibold">
                        <Building2 className="h-3.5 w-3.5 text-teal-400" />
                        {blueprint.client_label}
                      </span>
                      <span className="font-mono text-[11px] text-stone-500 dark:text-zinc-400">
                        {blueprint.blueprint_id} · {blueprint.detected_input_mode}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 px-2.5 py-0.5 text-[11px] font-medium text-teal-800 dark:text-teal-300">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        PII Redacted: {blueprint.pii_report.total_redactions}
                      </span>
                      {ingestedSources.length > 0 && (
                        <span className="text-[11px] text-stone-500 dark:text-zinc-400">
                          Sources: {ingestedSources.map((s) => `${s.filename} (${s.page_count}p)`).join(", ")}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDownload("markdown")}
                      className="text-xs font-medium text-stone-500 hover:text-teal-700 dark:text-zinc-400 dark:hover:text-teal-300 underline"
                    >
                      Download .md
                    </button>
                  </div>

                  {/* Clean Linear-Style Tab Strip */}
                  <div className="flex items-center gap-1 border-b border-stone-200 dark:border-zinc-800 overflow-x-auto">
                    {(
                      [
                        ["overview", "Overview & Topology"],
                        [
                          "grounding",
                          `Grounding (${blueprint.matched_services.length} SKU · ${blueprint.kb_citations.length} KB)`,
                        ],
                        ["commercials", `Commercials & ROI (${blueprint.currency})`],
                        ["risks", `Risks (${blueprint.risk_register.length}) & Discovery`],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setDossierTab(id)}
                        className={`px-4 py-2 text-xs font-semibold border-b-2 whitespace-nowrap transition ${
                          dossierTab === id
                            ? "border-teal-600 text-teal-700 dark:text-teal-400"
                            : "border-transparent text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-zinc-200"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {/* Tab 1: Overview & Topology */}
                  {dossierTab === "overview" && (
                    <div className="space-y-5">
                      {/* Snapshot KPIs */}
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                        <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] p-4">
                          <div className="text-[11px] uppercase tracking-wider text-stone-500 dark:text-zinc-400">
                            Net 3Y TCO
                          </div>
                          <div className="mt-1.5 text-xl font-semibold tabular-nums">
                            {formatMoney(blueprint.tco_financials.net_contract_tco, blueprint.currency, true)}
                          </div>
                        </div>
                        <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] p-4">
                          <div className="text-[11px] uppercase tracking-wider text-stone-500 dark:text-zinc-400">
                            Client ROI
                          </div>
                          <div className="mt-1.5 text-xl font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                            {blueprint.tco_financials.client_roi_pct.toFixed(1)}%
                          </div>
                        </div>
                        <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] p-4">
                          <div className="text-[11px] uppercase tracking-wider text-stone-500 dark:text-zinc-400">
                            Payback
                          </div>
                          <div className="mt-1.5 text-xl font-semibold tabular-nums">
                            {blueprint.tco_financials.payback_months || "-"} mo
                          </div>
                        </div>
                        <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] p-4">
                          <div className="text-[11px] uppercase tracking-wider text-stone-500 dark:text-zinc-400">
                            Provider Margin
                          </div>
                          <div className="mt-1.5 text-xl font-semibold tabular-nums">
                            {blueprint.tco_financials.provider_gross_margin_pct.toFixed(1)}%
                          </div>
                        </div>
                      </div>

                      <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-zinc-400">
                            Executive Summary
                          </h3>
                          <div className="flex flex-wrap gap-1.5">
                            {blueprint.compliance_frameworks.map((fw) => (
                              <span
                                key={fw}
                                className="rounded-md bg-stone-100 dark:bg-zinc-800 px-2 py-0.5 text-[11px] font-medium text-stone-700 dark:text-zinc-300"
                              >
                                {fw}
                              </span>
                            ))}
                          </div>
                        </div>
                        <p className="text-sm leading-relaxed text-stone-800 dark:text-zinc-200">
                          {blueprint.executive_summary}
                        </p>
                        {blueprint.llm_notes && (
                          <p className="text-xs text-stone-500 dark:text-zinc-400 border-t border-stone-100 dark:border-zinc-800 pt-2.5">
                            {blueprint.llm_notes}
                          </p>
                        )}
                      </div>

                      <MermaidDiagram
                        chart={blueprint.mermaid_architecture}
                        isDark={isDark}
                      />

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                        {blueprint.architecture_decisions.map((adr) => (
                          <div
                            key={adr.adr_id}
                            className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] p-4 space-y-1.5"
                          >
                            <div className="flex items-center gap-2">
                              <span className="rounded bg-teal-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                {adr.adr_id}
                              </span>
                              <h4 className="text-xs font-semibold">{adr.title}</h4>
                            </div>
                            <p className="text-xs text-stone-600 dark:text-zinc-300 leading-relaxed">
                              {adr.decision}
                            </p>
                            <p className="text-[11px] text-stone-500 dark:text-zinc-400">
                              <span className="font-semibold">Trade-off:</span> {adr.trade_off}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Tab 2: Grounding (Custom KB Citations + Service Catalog + Matrix) */}
                  {dossierTab === "grounding" && (
                    <div className="space-y-5">
                      {blueprint.kb_citations.length > 0 && (
                        <div className="rounded-xl border border-teal-200 dark:border-teal-800/70 bg-teal-50/50 dark:bg-teal-950/20 p-4 space-y-3">
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-teal-800 dark:text-teal-300">
                            Cited from Your Custom Knowledge Base ({blueprint.kb_citations.length})
                          </h3>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {blueprint.kb_citations.map((hit) => (
                              <div
                                key={hit.chunk_id}
                                className="rounded-lg border border-teal-200/80 dark:border-teal-900 bg-white dark:bg-[#12151B] p-3 space-y-1"
                              >
                                <div className="flex justify-between text-[11px]">
                                  <span className="font-semibold text-teal-700 dark:text-teal-400">
                                    {hit.filename} · Hal {hit.page_number}
                                  </span>
                                  <span className="font-mono text-stone-400">
                                    RRF {hit.hybrid_rrf_score.toFixed(4)}
                                  </span>
                                </div>
                                <p className="text-xs text-stone-600 dark:text-zinc-300">
                                  {hit.snippet}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                        {blueprint.matched_services.map((svc) => (
                          <div
                            key={svc.service_id}
                            className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] p-4 space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 text-stone-600 dark:text-zinc-300">
                                  {svc.service_id}
                                </span>
                                <h4 className="mt-1 text-sm font-semibold">{svc.name}</h4>
                              </div>
                              <span className="rounded-full bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 px-2 py-0.5 text-[11px] font-semibold text-teal-800 dark:text-teal-300">
                                SLA {svc.sla_uptime_pct}%
                              </span>
                            </div>
                            <p className="text-xs text-stone-600 dark:text-zinc-400">
                              {svc.rationale}
                            </p>
                            <div className="flex items-center justify-between pt-2 border-t border-stone-100 dark:border-zinc-800 text-[11px] font-mono text-stone-500 dark:text-zinc-400">
                              <span>Qty: {svc.recommended_quantity}x</span>
                              <span>BM25 {svc.bm25_score.toFixed(2)}</span>
                              <span>Cos {svc.semantic_score.toFixed(3)}</span>
                              <span className="text-teal-700 dark:text-teal-400 font-semibold">
                                RRF {svc.hybrid_rrf_score.toFixed(4)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] overflow-hidden">
                        <div className="px-4 py-3 border-b border-stone-200/80 dark:border-zinc-800 bg-stone-50/70 dark:bg-[#161A22]">
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-600 dark:text-zinc-300">
                            Clause-by-Clause Requirements Matrix
                          </h3>
                        </div>
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-stone-200 dark:border-zinc-800 text-[11px] uppercase tracking-wider text-stone-500 dark:text-zinc-400">
                            <tr>
                              <th className="px-4 py-2.5">ID</th>
                              <th className="px-4 py-2.5">Domain</th>
                              <th className="px-4 py-2.5">Priority</th>
                              <th className="px-4 py-2.5">Requirement</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100 dark:divide-zinc-800/80">
                            {blueprint.requirements.map((req) => (
                              <tr key={req.req_id}>
                                <td className="px-4 py-2.5 font-mono font-semibold">
                                  {req.req_id}
                                </td>
                                <td className="px-4 py-2.5 font-medium">{req.domain}</td>
                                <td className="px-4 py-2.5">
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                      req.priority === "Must-Have"
                                        ? "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300"
                                        : "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300"
                                    }`}
                                  >
                                    {req.priority}
                                  </span>
                                </td>
                                <td className="px-4 py-2.5 text-stone-600 dark:text-zinc-300">
                                  {req.summary}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Tab 3: Commercials & ROI (Recharts + Interactive Sliders) */}
                  {dossierTab === "commercials" && (
                    <TCOSimulatorPanel
                      key={`${blueprint.blueprint_id}-${blueprint.currency}`}
                      initialTco={blueprint.tco_financials}
                      outputLanguage={blueprint.output_language}
                      isDark={isDark}
                      onTcoUpdated={handleTcoUpdated}
                    />
                  )}

                  {/* Tab 4: Risks & Discovery */}
                  {dossierTab === "risks" && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                      <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] p-5 space-y-3">
                        <div className="flex items-center gap-2">
                          <ShieldAlert className="h-4 w-4 text-amber-500" />
                          <h3 className="text-xs font-semibold uppercase tracking-wider">
                            Risk Register & Mitigation
                          </h3>
                        </div>
                        <div className="space-y-3">
                          {blueprint.risk_register.map((risk) => (
                            <div
                              key={risk.risk_id}
                              className="rounded-lg border border-stone-200 dark:border-zinc-800 p-3.5 space-y-1.5"
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-semibold">
                                  {risk.risk_id} · {risk.category}
                                </span>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                    risk.severity === "High"
                                      ? "bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300"
                                      : risk.severity === "Medium"
                                      ? "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300"
                                      : "bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300"
                                  }`}
                                >
                                  {risk.severity}
                                </span>
                              </div>
                              <p className="text-xs text-stone-700 dark:text-zinc-300">
                                {risk.description}
                              </p>
                              <p className="text-[11px] text-stone-500 dark:text-zinc-400">
                                <span className="font-semibold">Mitigation:</span>{" "}
                                {risk.mitigation}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] p-5 space-y-3">
                        <h3 className="text-xs font-semibold uppercase tracking-wider">
                          Client Discovery Workshop Checklist
                        </h3>
                        <ul className="space-y-2.5">
                          {blueprint.discovery_questions.map((q, idx) => (
                            <li
                              key={idx}
                              className="flex items-start gap-2.5 rounded-lg border border-stone-200/80 dark:border-zinc-800 bg-stone-50/50 dark:bg-[#0D1015] p-3 text-xs leading-relaxed"
                            >
                              <span className="h-5 w-5 rounded-full bg-teal-600/15 text-teal-700 dark:text-teal-400 font-bold text-[11px] flex items-center justify-center shrink-0">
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
            </>
          )}
        </main>
      </div>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={(newSession) => setSession(newSession)}
      />
    </div>
  );
}
