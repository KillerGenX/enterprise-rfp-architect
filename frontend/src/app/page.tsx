"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Cpu,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  FileUp,
  KeyRound,
  Layers,
  LogIn,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Presentation,
  ShieldCheck,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import {
  analyzeRFP,
  createProject,
  deleteProject,
  exportDeliverable,
  formatMoney,
  ingestDocuments,
  listProjects,
  updateProject,
} from "@/lib/api";
import { getSupabaseClient, syncProjectToSupabase } from "@/lib/supabase";
import type {
  AuthSession,
  CurrencyCode,
  OutputLanguage,
  ProjectRecord,
  TCOBreakdown,
} from "@/lib/types";
import { AuthModal } from "@/components/AuthModal";
import { KnowledgeBasePanel } from "@/components/KnowledgeBasePanel";
import { MermaidDiagram } from "@/components/MermaidDiagram";
import { SecurityVaultPanel } from "@/components/SecurityVaultPanel";
import { TCOSimulatorPanel } from "@/components/TCOSimulatorPanel";

type AppView = "workspace" | "knowledge" | "settings";
type DossierTab = "brief" | "matrix" | "financials" | "risks";

export default function SolutionStudioApp() {
  const [view, setView] = useState<AppView>("workspace");
  const [isDark, setIsDark] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(true);

  // Auth Session (Real Supabase Auth + Demo Sandbox)
  const [session, setSession] = useState<AuthSession | null>(null);
  const [authOpen, setAuthOpen] = useState(false);

  // Persistent Per-Project History
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [newProjectModal, setNewProjectModal] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newType, setNewType] = useState<"kak" | "tor" | "email_thread" | "rfp">("kak");
  const [newLang, setNewLang] = useState<OutputLanguage>("id");
  const [newCurrency, setNewCurrency] = useState<CurrencyCode>("IDR");

  // Active Project Working State
  const [briefText, setBriefText] = useState("");
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [mode, setMode] = useState<"demo" | "live">("demo");
  const [outputLanguage, setOutputLanguage] = useState<OutputLanguage>("id");
  const [currency, setCurrency] = useState<CurrencyCode>("IDR");
  const [dossierTab, setDossierTab] = useState<DossierTab>("brief");

  const [running, setRunning] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cloudSyncNote, setCloudSyncNote] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeProject = projects.find((p) => p.id === activeProjectId) || null;

  // Theme init
  useEffect(() => {
    const saved = window.localStorage.getItem("studio-theme");
    const dark =
      saved === "dark" ||
      (!saved && window.matchMedia("(prefers-color-scheme: dark)").matches);
    setIsDark(dark);
    document.documentElement.classList.toggle("dark", dark);
  }, []);

  const toggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle("dark", next);
      window.localStorage.setItem("studio-theme", next ? "dark" : "light");
      return next;
    });
  };

  // Restore Supabase Auth session on load
  useEffect(() => {
    const sb = getSupabaseClient();
    if (!sb) return;
    sb.auth.getSession().then(({ data }) => {
      if (data.session?.user) {
        setSession({
          userId: data.session.user.id,
          email: data.session.user.email || "architect@enterprise.id",
          accessToken: data.session.access_token,
          authType: "supabase",
        });
      }
    });
  }, []);

  // Load projects whenever auth session changes
  const refreshProjects = useCallback(
    async (selectId?: string) => {
      try {
        const list = await listProjects(session);
        setProjects(list);
        const target =
          (selectId && list.find((p) => p.id === selectId)) ||
          list.find((p) => p.id === activeProjectId) ||
          list[0] ||
          null;
        if (target) {
          setActiveProjectId(target.id);
          setBriefText(target.brief_text);
          setOutputLanguage(target.output_language);
          setCurrency(target.currency);
        } else {
          setActiveProjectId(null);
          setBriefText("");
        }
      } catch {
        // backend offline
      }
    },
    [session, activeProjectId]
  );

  useEffect(() => {
    void refreshProjects();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  const selectProject = (proj: ProjectRecord) => {
    setView("workspace");
    setActiveProjectId(proj.id);
    setBriefText(proj.brief_text);
    setOutputLanguage(proj.output_language);
    setCurrency(proj.currency);
    setPendingFiles([]);
    setError(null);
    setDossierTab("brief");
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setError(null);
    try {
      const created = await createProject(
        {
          title: newTitle.trim(),
          input_type: newType,
          output_language: newLang,
          currency: newCurrency,
        },
        session
      );
      if (session?.authType === "supabase") {
        void syncProjectToSupabase(session.userId, created);
      }
      setNewTitle("");
      setNewProjectModal(false);
      setView("workspace");
      await refreshProjects(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create project");
    }
  };

  const handleDeleteProject = async (e: React.MouseEvent, pid: string) => {
    e.stopPropagation();
    await deleteProject(pid, session);
    await refreshProjects();
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files || []);
    if (picked.length > 0) setPendingFiles((prev) => [...prev, ...picked]);
    e.target.value = "";
  };

  const handleRunAnalysis = async () => {
    if (mode === "live" && !session) {
      setAuthOpen(true);
      return;
    }
    setRunning(true);
    setError(null);
    setCloudSyncNote(null);

    try {
      // Ensure we always have an active project thread
      let targetProj = activeProject;
      if (!targetProj) {
        targetProj = await createProject(
          {
            title: "Untitled Enterprise Scoping",
            input_type: "kak",
            output_language: outputLanguage,
            currency,
            brief_text: briefText,
          },
          session
        );
      }

      let combinedText = briefText;
      let mergedSources = targetProj.sources || [];

      if (pendingFiles.length > 0) {
        const ingested = await ingestDocuments(briefText, pendingFiles);
        combinedText = ingested.sanitized_text;
        mergedSources = [...mergedSources, ...ingested.sources];
        setBriefText(combinedText);
        setPendingFiles([]);
      }

      const bp = await analyzeRFP(
        {
          rfp_text: combinedText,
          input_sources: mergedSources,
          output_language: outputLanguage,
          currency,
          mode,
          top_k: 4,
          discount_pct: 5,
        },
        session
      );

      const saved = await updateProject(
        targetProj.id,
        {
          output_language: outputLanguage,
          currency,
          brief_text: combinedText,
          sources: mergedSources,
          blueprint: bp,
          client_label: bp.client_label,
        },
        session
      );

      if (session?.authType === "supabase") {
        const sync = await syncProjectToSupabase(session.userId, saved);
        setCloudSyncNote(
          sync.synced
            ? "Synced to Supabase RLS"
            : "Saved locally (run docs/supabase_schema.sql in Supabase SQL Editor for cloud sync)"
        );
      }

      setProjects((prev) => {
        const exists = prev.some((p) => p.id === saved.id);
        return exists ? prev.map((p) => (p.id === saved.id ? saved : p)) : [saved, ...prev];
      });
      setActiveProjectId(saved.id);
      setDossierTab("brief");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Analysis failed");
    } finally {
      setRunning(false);
    }
  };

  const handleTcoUpdated = async (updatedTco: TCOBreakdown) => {
    if (!activeProject || !activeProject.blueprint) return;
    const nextBp = { ...activeProject.blueprint, tco_financials: updatedTco };
    const saved = await updateProject(activeProject.id, { blueprint: nextBp }, session);
    setProjects((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
    if (session?.authType === "supabase") {
      void syncProjectToSupabase(session.userId, saved);
    }
  };

  const handleExport = async (fmt: "pptx" | "pdf" | "xlsx" | "markdown") => {
    if (!activeProject?.blueprint) return;
    setExporting(fmt);
    try {
      const { blob, filename } = await exportDeliverable(activeProject.blueprint, fmt);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Export ${fmt} failed`);
    } finally {
      setExporting(null);
    }
  };

  const handleSignOut = async () => {
    const sb = getSupabaseClient();
    if (sb) await sb.auth.signOut();
    setSession(null);
    setMode("demo");
  };

  const bp = activeProject?.blueprint || null;

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#FAF9F6] dark:bg-[#090B0E] text-[#111315] dark:text-[#F2F3F5]">
      {/* ===================================================================== */}
      {/* PANE 1: LINEAR-STYLE FIXED LEFT RAIL (Project History + Platform)     */}
      {/* ===================================================================== */}
      <aside className="w-[248px] shrink-0 hidden md:flex flex-col border-r border-[#E6E4DE] dark:border-[#1D222B] bg-[#F5F4F0] dark:bg-[#0B0D12]">
        {/* Brand + New Project CTA */}
        <div className="h-12 px-3.5 border-b border-[#E6E4DE] dark:border-[#1D222B] flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <div className="h-6 w-6 rounded-md bg-teal-600 text-white flex items-center justify-center shrink-0">
              <Layers className="h-3.5 w-3.5" />
            </div>
            <span className="text-xs font-semibold tracking-tight truncate">
              Solution Studio
            </span>
          </div>
          <button
            type="button"
            onClick={() => setNewProjectModal(true)}
            title="New KAK / TOR Project"
            className="inline-flex items-center gap-1 rounded-md border border-[#E6E4DE] dark:border-[#1D222B] bg-white dark:bg-[#12161E] px-2 py-1 text-[11px] font-medium hover:border-teal-600 transition"
          >
            <Plus className="h-3 w-3" /> New
          </button>
        </div>

        {/* Scrollable Project Thread History */}
        <div className="flex-1 overflow-y-auto px-2 py-3 space-y-0.5">
          <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#5C6270] dark:text-[#8C95A6] flex items-center justify-between">
            <span>Projects ({projects.length})</span>
            <span className="font-mono text-[9px]">{session ? "RLS" : "DEMO"}</span>
          </div>

          {projects.map((p) => {
            const selected = view === "workspace" && p.id === activeProjectId;
            return (
              <div
                key={p.id}
                onClick={() => selectProject(p)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === "Enter" && selectProject(p)}
                className={`group flex items-start justify-between gap-2 rounded-md px-2.5 py-2 cursor-pointer transition ${
                  selected
                    ? "bg-white dark:bg-[#141923] shadow-[0_1px_2px_rgba(0,0,0,0.04)] border border-[#E6E4DE] dark:border-[#242B38]"
                    : "border border-transparent hover:bg-black/[0.03] dark:hover:bg-white/[0.03]"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                        p.blueprint ? "bg-teal-600 dark:bg-teal-400" : "bg-stone-300 dark:bg-zinc-600"
                      }`}
                    />
                    <span className="text-xs font-medium truncate">{p.title}</span>
                  </div>
                  <div className="mt-0.5 pl-3 flex items-center gap-1.5 text-[10px] font-mono text-[#5C6270] dark:text-[#8C95A6]">
                    <span className="uppercase">{p.input_type.replace("_thread", "")}</span>
                    <span>·</span>
                    <span>
                      {p.net_tco ? formatMoney(p.net_tco, p.currency, true) : "Draft"}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => void handleDeleteProject(e, p.id)}
                  className="opacity-0 group-hover:opacity-100 p-0.5 text-[#5C6270] hover:text-rose-600 dark:hover:text-rose-400 transition"
                  aria-label="Delete project"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            );
          })}

          {projects.length === 0 && (
            <button
              type="button"
              onClick={() => setNewProjectModal(true)}
              className="w-full rounded-md border border-dashed border-[#D6D3CB] dark:border-[#242B38] p-3 text-center text-xs text-[#5C6270] dark:text-[#8C95A6] hover:border-teal-600"
            >
              + Create first KAK / TOR project
            </button>
          )}
        </div>

        {/* Platform Navigation & Theme/Auth Footer */}
        <div className="border-t border-[#E6E4DE] dark:border-[#1D222B] p-2 space-y-0.5">
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#5C6270] dark:text-[#8C95A6]">
            Platform
          </div>
          <button
            type="button"
            onClick={() => setView("knowledge")}
            className={`w-full flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
              view === "knowledge"
                ? "bg-white dark:bg-[#141923] text-teal-700 dark:text-teal-400 border border-[#E6E4DE] dark:border-[#242B38]"
                : "text-[#5C6270] dark:text-[#8C95A6] hover:bg-black/[0.03] dark:hover:bg-white/[0.03]"
            }`}
          >
            <Database className="h-3.5 w-3.5" />
            Knowledge Base (RAG)
          </button>
          <button
            type="button"
            onClick={() => setView("settings")}
            className={`w-full flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
              view === "settings"
                ? "bg-white dark:bg-[#141923] text-teal-700 dark:text-teal-400 border border-[#E6E4DE] dark:border-[#242B38]"
                : "text-[#5C6270] dark:text-[#8C95A6] hover:bg-black/[0.03] dark:hover:bg-white/[0.03]"
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
            BYOK Vault
          </button>
        </div>

        <div className="border-t border-[#E6E4DE] dark:border-[#1D222B] p-2.5 flex items-center justify-between gap-2">
          {session ? (
            <div className="flex items-center justify-between w-full gap-2 min-w-0">
              <div className="min-w-0">
                <div className="text-[11px] font-medium truncate">{session.email}</div>
                <div className="text-[9px] font-mono text-teal-700 dark:text-teal-400 uppercase">
                  {session.authType === "supabase" ? "Supabase Auth" : "Local Auth"}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="p-1.5 rounded-md hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
                  title="Toggle Light / Dark Mode"
                >
                  {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="p-1.5 rounded-md hover:bg-black/[0.04] dark:hover:bg-white/[0.05] text-[#5C6270] hover:text-rose-600"
                  title="Sign out"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between w-full gap-2">
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md bg-stone-900 dark:bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-white hover:opacity-90 transition"
              >
                <LogIn className="h-3.5 w-3.5 text-teal-400" />
                Sign In
              </button>
              <button
                type="button"
                onClick={toggleTheme}
                className="p-1.5 rounded-md border border-[#E6E4DE] dark:border-[#1D222B] hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
                title="Toggle Light / Dark Mode"
              >
                {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* ===================================================================== */}
      {/* MAIN REGION (Workspace Split-Screen | Dify RAG | Stripe BYOK Vault)   */}
      {/* ===================================================================== */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {view === "knowledge" && (
          <KnowledgeBasePanel session={session} onOpenAuth={() => setAuthOpen(true)} />
        )}

        {view === "settings" && (
          <SecurityVaultPanel session={session} onOpenAuth={() => setAuthOpen(true)} />
        )}

        {view === "workspace" && (
          <div className="flex-1 flex overflow-hidden">
            {/* =============================================================== */}
            {/* PANE 2: NOTEBOOKLM / HEBBIA SOURCES & SCOPING PANE (Collapsible)*/}
            {/* =============================================================== */}
            {sourcesOpen && (
              <section className="w-full md:w-[356px] shrink-0 flex flex-col border-r border-[#E6E4DE] dark:border-[#1D222B] bg-[#FAF9F6] dark:bg-[#0B0D12] overflow-hidden">
                <div className="h-12 shrink-0 px-4 border-b border-[#E6E4DE] dark:border-[#1D222B] flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">
                      {activeProject?.title || "New Scoping Project"}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSourcesOpen(false)}
                    className="p-1 text-[#5C6270] hover:text-[#111315] dark:text-[#8C95A6] dark:hover:text-white"
                    title="Hide Sources Pane (Full Screen Dossier)"
                  >
                    <PanelLeftClose className="h-4 w-4" />
                  </button>
                </div>

                {/* Attached Sources List + Upload */}
                <div className="px-4 py-3 border-b border-[#E6E4DE] dark:border-[#1D222B] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#5C6270] dark:text-[#8C95A6]">
                      Sources ({(activeProject?.sources.length || 0) + pendingFiles.length})
                    </span>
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
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline"
                    >
                      <FileUp className="h-3 w-3" /> + Add PDF / DOCX
                    </button>
                  </div>

                  <div className="space-y-1 max-h-28 overflow-y-auto">
                    {activeProject?.sources.map((src, i) => (
                      <div
                        key={`${src.filename}-${i}`}
                        className="flex items-center justify-between text-[11px] px-2 py-1 rounded bg-white dark:bg-[#12161E] border border-[#E6E4DE] dark:border-[#1D222B]"
                      >
                        <span className="truncate font-medium">{src.filename}</span>
                        <span className="font-mono text-[10px] text-[#5C6270] dark:text-[#8C95A6] shrink-0 ml-2">
                          {src.page_count}p
                        </span>
                      </div>
                    ))}
                    {pendingFiles.map((f, i) => (
                      <div
                        key={`${f.name}-${i}`}
                        className="flex items-center justify-between text-[11px] px-2 py-1 rounded bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300"
                      >
                        <span className="truncate font-medium">{f.name} (new)</span>
                        <button
                          type="button"
                          onClick={() => setPendingFiles((p) => p.filter((_, idx) => idx !== i))}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Full-Height Monospace Brief / Email Thread Editor */}
                <div className="flex-1 flex flex-col p-4 overflow-hidden">
                  <label className="text-[10px] font-semibold uppercase tracking-wider text-[#5C6270] dark:text-[#8C95A6] mb-1.5">
                    KAK / TOR / Email Thread / Notes
                  </label>
                  <textarea
                    value={briefText}
                    onChange={(e) => setBriefText(e.target.value)}
                    placeholder="Paste KAK, TOR, messy email thread, or meeting notes..."
                    className="flex-1 w-full resize-none rounded-md border border-[#E6E4DE] dark:border-[#1D222B] bg-white dark:bg-[#0E1116] p-3 text-xs font-mono leading-relaxed focus:outline-none focus:border-teal-600"
                  />
                </div>

                {/* Sticky Bottom Controls & Run CTA */}
                <div className="shrink-0 p-4 border-t border-[#E6E4DE] dark:border-[#1D222B] bg-white dark:bg-[#0E1116] space-y-3">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="inline-flex rounded border border-[#E6E4DE] dark:border-[#1D222B] p-0.5">
                      <button
                        type="button"
                        onClick={() => setMode("demo")}
                        className={`px-2 py-0.5 rounded font-medium ${
                          mode === "demo"
                            ? "bg-teal-600 text-white"
                            : "text-[#5C6270] dark:text-[#8C95A6]"
                        }`}
                      >
                        Demo
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMode("live");
                          if (!session) setAuthOpen(true);
                        }}
                        className={`px-2 py-0.5 rounded font-medium ${
                          mode === "live"
                            ? "bg-stone-900 dark:bg-teal-600 text-white"
                            : "text-[#5C6270] dark:text-[#8C95A6]"
                        }`}
                      >
                        Live
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <select
                        value={outputLanguage}
                        onChange={(e) => setOutputLanguage(e.target.value as OutputLanguage)}
                        className="rounded border border-[#E6E4DE] dark:border-[#1D222B] bg-transparent px-1.5 py-0.5 text-[11px] font-mono"
                      >
                        <option value="id">ID</option>
                        <option value="en">EN</option>
                      </select>
                      <select
                        value={currency}
                        onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                        className="rounded border border-[#E6E4DE] dark:border-[#1D222B] bg-transparent px-1.5 py-0.5 text-[11px] font-mono"
                      >
                        <option value="IDR">IDR</option>
                        <option value="USD">USD</option>
                      </select>
                    </div>
                  </div>

                  {error && (
                    <p className="text-[11px] text-rose-600 dark:text-rose-400">{error}</p>
                  )}

                  <button
                    type="button"
                    disabled={running || (briefText.trim().length < 20 && pendingFiles.length === 0)}
                    onClick={handleRunAnalysis}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-teal-600 hover:bg-teal-700 py-2 text-xs font-semibold text-white disabled:opacity-40 transition"
                  >
                    <Cpu className={`h-3.5 w-3.5 ${running ? "animate-spin" : ""}`} />
                    {running ? "Synthesizing..." : "Run Analysis"}
                  </button>

                  <div className="flex items-center justify-between text-[10px] text-[#5C6270] dark:text-[#8C95A6]">
                    <span className="inline-flex items-center gap-1">
                      <ShieldCheck className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                      PII Guardrail Active
                    </span>
                    {cloudSyncNote && <span className="truncate max-w-[170px]">{cloudSyncNote}</span>}
                  </div>
                </div>
              </section>
            )}

            {/* =============================================================== */}
            {/* PANE 3: EXECUTIVE DOSSIER & DELIVERABLES (Full-Height Scroll)   */}
            {/* =============================================================== */}
            <section className="flex-1 flex flex-col min-w-0 overflow-hidden bg-white dark:bg-[#0E1116]">
              {/* Linear Minimal Tab Strip + Export Actions */}
              <header className="h-12 shrink-0 px-5 border-b border-[#E6E4DE] dark:border-[#1D222B] flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 overflow-x-auto">
                  {!sourcesOpen && (
                    <button
                      type="button"
                      onClick={() => setSourcesOpen(true)}
                      className="p-1 text-[#5C6270] hover:text-[#111315] dark:text-[#8C95A6] dark:hover:text-white shrink-0"
                      title="Show Sources Pane"
                    >
                      <PanelLeftOpen className="h-4 w-4" />
                    </button>
                  )}

                  {bp ? (
                    <div className="flex items-center gap-1">
                      {(
                        [
                          ["brief", "Brief & Topology"],
                          ["matrix", `Matrix & RAG (${bp.matched_services.length + bp.kb_citations.length})`],
                          ["financials", `Financials (${bp.currency})`],
                          ["risks", "Risks & Discovery"],
                        ] as const
                      ).map(([tabId, label]) => (
                        <button
                          key={tabId}
                          type="button"
                          onClick={() => setDossierTab(tabId)}
                          className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition ${
                            dossierTab === tabId
                              ? "bg-[#F5F4F0] dark:bg-[#181D26] text-[#111315] dark:text-white"
                              : "text-[#5C6270] dark:text-[#8C95A6] hover:text-[#111315] dark:hover:text-zinc-200"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className="text-xs font-medium text-[#5C6270] dark:text-[#8C95A6]">
                      Executive Dossier
                    </span>
                  )}
                </div>

                {/* Compact Export Bar */}
                {bp && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleExport("pptx")}
                      disabled={exporting !== null}
                      className="inline-flex items-center gap-1 rounded-md bg-teal-600 hover:bg-teal-700 px-2.5 py-1 text-[11px] font-medium text-white transition"
                    >
                      <Presentation className="h-3.5 w-3.5" />
                      {exporting === "pptx" ? "..." : "PPTX"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExport("pdf")}
                      disabled={exporting !== null}
                      className="inline-flex items-center gap-1 rounded-md border border-[#E6E4DE] dark:border-[#1D222B] px-2.5 py-1 text-[11px] font-medium hover:bg-stone-50 dark:hover:bg-zinc-800 transition"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      {exporting === "pdf" ? "..." : "PDF"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExport("xlsx")}
                      disabled={exporting !== null}
                      className="inline-flex items-center gap-1 rounded-md border border-[#E6E4DE] dark:border-[#1D222B] px-2.5 py-1 text-[11px] font-medium hover:bg-stone-50 dark:hover:bg-zinc-800 transition"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      {exporting === "xlsx" ? "..." : "XLSX"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExport("markdown")}
                      disabled={exporting !== null}
                      title="Export Markdown"
                      className="p-1.5 rounded-md border border-[#E6E4DE] dark:border-[#1D222B] text-[#5C6270] hover:text-[#111315] dark:hover:text-white"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </header>

              {/* Scrollable Dossier Body */}
              <div className="flex-1 overflow-y-auto">
                {!bp ? (
                  <div className="h-full flex flex-col items-center justify-center p-10 text-center">
                    <div className="h-10 w-10 rounded-lg border border-[#E6E4DE] dark:border-[#1D222B] flex items-center justify-center mb-4">
                      <Layers className="h-5 w-5 text-teal-600 dark:text-teal-400" />
                    </div>
                    <h2 className="text-base font-semibold tracking-tight">
                      {activeProject ? activeProject.title : "Ready for Enterprise Solutioning"}
                    </h2>
                    <p className="text-xs text-[#5C6270] dark:text-[#8C95A6] mt-1.5 max-w-md leading-relaxed">
                      Review the KAK/TOR sources or attach PDF/DOCX files on the left pane, then click{" "}
                      <span className="font-semibold text-[#111315] dark:text-white">Run Analysis</span>{" "}
                      to synthesize an architecture blueprint, Rupiah TCO model, and boardroom deliverables.
                    </p>
                    <button
                      type="button"
                      disabled={running || (briefText.trim().length < 20 && pendingFiles.length === 0)}
                      onClick={handleRunAnalysis}
                      className="mt-5 inline-flex items-center gap-2 rounded-md bg-teal-600 hover:bg-teal-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-40 transition"
                    >
                      <Cpu className={`h-3.5 w-3.5 ${running ? "animate-spin" : ""}`} />
                      {running ? "Synthesizing..." : "Run Analysis Now"}
                    </button>
                  </div>
                ) : (
                  <>
                    {/* TAB 1: BRIEF & TOPOLOGY */}
                    {dossierTab === "brief" && (
                      <div className="divide-y divide-[#E6E4DE] dark:divide-[#1D222B]">
                        {/* Stripe-Style Continuous KPI Bar */}
                        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E6E4DE] dark:divide-[#1D222B]">
                          <div className="px-6 py-4">
                            <div className="text-[11px] text-[#5C6270] dark:text-[#8C95A6]">
                              Net {bp.tco_financials.contract_months}m TCO
                            </div>
                            <div className="mt-1 text-lg font-semibold font-mono tabular-nums">
                              {formatMoney(bp.tco_financials.net_contract_tco, bp.currency, true)}
                            </div>
                          </div>
                          <div className="px-6 py-4">
                            <div className="text-[11px] text-[#5C6270] dark:text-[#8C95A6]">
                              Est. Client ROI
                            </div>
                            <div className="mt-1 text-lg font-semibold font-mono text-teal-700 dark:text-teal-400 tabular-nums">
                              {bp.tco_financials.client_roi_pct.toFixed(1)}%
                            </div>
                          </div>
                          <div className="px-6 py-4">
                            <div className="text-[11px] text-[#5C6270] dark:text-[#8C95A6]">
                              Provider Margin
                            </div>
                            <div className="mt-1 text-lg font-semibold font-mono tabular-nums">
                              {bp.tco_financials.provider_gross_margin_pct.toFixed(1)}%
                            </div>
                          </div>
                          <div className="px-6 py-4">
                            <div className="text-[11px] text-[#5C6270] dark:text-[#8C95A6]">
                              PII Guardrail
                            </div>
                            <div className="mt-1 text-lg font-semibold font-mono tabular-nums">
                              {bp.pii_report.total_redactions} masked
                            </div>
                          </div>
                        </div>

                        {/* Editorial Executive Summary */}
                        <div className="px-6 py-6 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="font-mono text-[11px] text-[#5C6270] dark:text-[#8C95A6]">
                                {bp.blueprint_id} · {bp.mode_used.toUpperCase()} · {bp.output_language.toUpperCase()}
                              </span>
                              <h2 className="text-lg font-semibold tracking-tight mt-0.5">
                                {bp.client_label}
                              </h2>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {bp.compliance_frameworks.slice(0, 4).map((fw) => (
                                <span
                                  key={fw}
                                  className="text-[11px] px-2 py-0.5 rounded border border-[#E6E4DE] dark:border-[#1D222B] text-[#5C6270] dark:text-[#8C95A6]"
                                >
                                  {fw}
                                </span>
                              ))}
                            </div>
                          </div>
                          <p className="text-sm leading-relaxed text-[#2C313A] dark:text-[#D4D8E0] max-w-4xl">
                            {bp.executive_summary}
                          </p>
                          {bp.llm_notes && (
                            <p className="text-xs text-[#5C6270] dark:text-[#8C95A6]">
                              {bp.llm_notes}
                            </p>
                          )}
                        </div>

                        {/* Topology */}
                        <div className="px-6 py-6">
                          <MermaidDiagram chart={bp.mermaid_architecture} isDark={isDark} />
                        </div>

                        {/* Linear Flat ADR List */}
                        <div className="px-6 py-6 space-y-3">
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5C6270] dark:text-[#8C95A6]">
                            Architecture Decision Records
                          </h3>
                          <div className="divide-y divide-[#E6E4DE] dark:divide-[#1D222B] border-t border-b border-[#E6E4DE] dark:border-[#1D222B]">
                            {bp.architecture_decisions.map((adr) => (
                              <div key={adr.adr_id} className="py-3.5 grid grid-cols-1 md:grid-cols-12 gap-2 text-xs">
                                <div className="md:col-span-4 font-semibold flex items-start gap-2">
                                  <span className="font-mono text-[11px] text-teal-700 dark:text-teal-400">
                                    {adr.adr_id}
                                  </span>
                                  <span>{adr.title}</span>
                                </div>
                                <div className="md:col-span-5 text-[#2C313A] dark:text-[#C5CBD6]">
                                  {adr.decision}
                                </div>
                                <div className="md:col-span-3 text-[#5C6270] dark:text-[#8C95A6]">
                                  {adr.trade_off}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* TAB 2: HEBBIA-STYLE MATRIX & GROUNDED RAG */}
                    {dossierTab === "matrix" && (
                      <div className="divide-y divide-[#E6E4DE] dark:divide-[#1D222B]">
                        {bp.kb_citations.length > 0 && (
                          <div className="px-6 py-5 space-y-3 bg-teal-50/40 dark:bg-teal-950/10">
                            <h3 className="text-xs font-semibold text-teal-800 dark:text-teal-300">
                              Custom Knowledge Base Citations ({bp.kb_citations.length})
                            </h3>
                            <div className="divide-y divide-teal-200/60 dark:divide-teal-900/50">
                              {bp.kb_citations.map((h) => (
                                <div key={h.chunk_id} className="py-2.5 text-xs space-y-1">
                                  <div className="flex justify-between font-mono text-[11px]">
                                    <span className="font-semibold text-teal-700 dark:text-teal-400">
                                      {h.filename} · Hal {h.page_number}
                                    </span>
                                    <span className="text-[#5C6270] dark:text-[#8C95A6]">
                                      RRF {h.hybrid_rrf_score.toFixed(4)}
                                    </span>
                                  </div>
                                  <p className="text-[#5C6270] dark:text-[#C5CBD6]">{h.snippet}</p>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="overflow-x-auto">
                          <div className="px-6 py-3 border-b border-[#E6E4DE] dark:border-[#1D222B]">
                            <h3 className="text-xs font-semibold">
                              Grounded Service Catalog Mapping (Hybrid BM25 + Vector RRF)
                            </h3>
                          </div>
                          <table className="w-full text-left text-xs">
                            <thead className="border-b border-[#E6E4DE] dark:border-[#1D222B] text-[11px] text-[#5C6270] dark:text-[#8C95A6]">
                              <tr>
                                <th className="px-6 py-2.5 font-medium">SKU</th>
                                <th className="px-4 py-2.5 font-medium">Service</th>
                                <th className="px-4 py-2.5 font-medium text-right">Qty</th>
                                <th className="px-4 py-2.5 font-medium text-right">SLA</th>
                                <th className="px-6 py-2.5 font-medium text-right">Hybrid RRF</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E6E4DE]/70 dark:divide-[#1D222B]/80">
                              {bp.matched_services.map((svc) => (
                                <tr key={svc.service_id}>
                                  <td className="px-6 py-3 font-mono text-[11px] text-teal-700 dark:text-teal-400">
                                    {svc.service_id}
                                  </td>
                                  <td className="px-4 py-3">
                                    <div className="font-medium">{svc.name}</div>
                                    <div className="text-[11px] text-[#5C6270] dark:text-[#8C95A6]">
                                      {svc.rationale}
                                    </div>
                                  </td>
                                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                                    {svc.recommended_quantity}x
                                  </td>
                                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                                    {svc.sla_uptime_pct}%
                                  </td>
                                  <td className="px-6 py-3 text-right font-mono font-semibold tabular-nums">
                                    {svc.hybrid_rrf_score.toFixed(4)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        <div className="overflow-x-auto">
                          <div className="px-6 py-3 border-b border-[#E6E4DE] dark:border-[#1D222B]">
                            <h3 className="text-xs font-semibold">
                              Clause-by-Clause Requirements Matrix
                            </h3>
                          </div>
                          <table className="w-full text-left text-xs">
                            <thead className="border-b border-[#E6E4DE] dark:border-[#1D222B] text-[11px] text-[#5C6270] dark:text-[#8C95A6]">
                              <tr>
                                <th className="px-6 py-2.5 font-medium">ID</th>
                                <th className="px-4 py-2.5 font-medium">Domain</th>
                                <th className="px-4 py-2.5 font-medium">Priority</th>
                                <th className="px-6 py-2.5 font-medium">Requirement Summary</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E6E4DE]/70 dark:divide-[#1D222B]/80">
                              {bp.requirements.map((req) => (
                                <tr key={req.req_id}>
                                  <td className="px-6 py-3 font-mono font-medium">{req.req_id}</td>
                                  <td className="px-4 py-3 font-medium">{req.domain}</td>
                                  <td className="px-4 py-3">
                                    <span
                                      className={`font-mono text-[11px] font-medium ${
                                        req.priority === "Must-Have"
                                          ? "text-rose-600 dark:text-rose-400"
                                          : "text-amber-600 dark:text-amber-400"
                                      }`}
                                    >
                                      {req.priority}
                                    </span>
                                  </td>
                                  <td className="px-6 py-3 text-[#2C313A] dark:text-[#C5CBD6]">
                                    {req.summary}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* TAB 3: STRIPE FINANCIALS & INTERACTIVE TCO */}
                    {dossierTab === "financials" && (
                      <TCOSimulatorPanel
                        key={`${bp.blueprint_id}-${bp.currency}`}
                        initialTco={bp.tco_financials}
                        outputLanguage={bp.output_language}
                        isDark={isDark}
                        onTcoUpdated={(t) => void handleTcoUpdated(t)}
                      />
                    )}

                    {/* TAB 4: RISKS & DISCOVERY */}
                    {dossierTab === "risks" && (
                      <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#E6E4DE] dark:divide-[#1D222B]">
                        <div className="px-6 py-5 space-y-3">
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5C6270] dark:text-[#8C95A6]">
                            Risk Register & Mitigation
                          </h3>
                          <div className="divide-y divide-[#E6E4DE] dark:divide-[#1D222B]">
                            {bp.risk_register.map((risk) => (
                              <div key={risk.risk_id} className="py-3.5 space-y-1 text-xs">
                                <div className="flex items-center justify-between">
                                  <span className="font-semibold">
                                    {risk.risk_id} · {risk.category}
                                  </span>
                                  <span
                                    className={`font-mono text-[11px] font-semibold ${
                                      risk.severity === "High"
                                        ? "text-rose-600 dark:text-rose-400"
                                        : risk.severity === "Medium"
                                        ? "text-amber-600 dark:text-amber-400"
                                        : "text-teal-700 dark:text-teal-400"
                                    }`}
                                  >
                                    {risk.severity}
                                  </span>
                                </div>
                                <p className="text-[#2C313A] dark:text-[#C5CBD6]">{risk.description}</p>
                                <p className="text-[11px] text-[#5C6270] dark:text-[#8C95A6]">
                                  Mitigation: {risk.mitigation}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="px-6 py-5 space-y-3">
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5C6270] dark:text-[#8C95A6]">
                            Client Discovery Workshop Agenda
                          </h3>
                          <ol className="divide-y divide-[#E6E4DE] dark:divide-[#1D222B]">
                            {bp.discovery_questions.map((q, idx) => (
                              <li key={idx} className="py-3.5 flex items-start gap-3 text-xs leading-relaxed">
                                <span className="font-mono text-[11px] text-teal-700 dark:text-teal-400 font-semibold">
                                  0{idx + 1}
                                </span>
                                <span className="text-[#2C313A] dark:text-[#D4D8E0]">{q}</span>
                              </li>
                            ))}
                          </ol>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </section>
          </div>
        )}
      </div>

      {/* New Project Modal (Linear Quick-Create Style) */}
      {newProjectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <form
            onSubmit={handleCreateProject}
            className="w-full max-w-md rounded-xl border border-[#E6E4DE] dark:border-[#1D222B] bg-white dark:bg-[#0E1116] shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-[#E6E4DE] dark:border-[#1D222B] flex items-center justify-between">
              <h2 className="text-xs font-semibold">New Solution Project Thread</h2>
              <button
                type="button"
                onClick={() => setNewProjectModal(false)}
                className="text-[#5C6270] hover:text-[#111315] dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-[11px] font-medium text-[#5C6270] dark:text-[#8C95A6] mb-1">
                  Project Name (KAK / TOR / Deal)
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. KAK Hybrid Cloud & SOC — PT Energi BUMN"
                  className="w-full rounded-md border border-[#E6E4DE] dark:border-[#1D222B] bg-transparent px-3 py-2 text-xs focus:outline-none focus:border-teal-600"
                />
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] text-[#5C6270] dark:text-[#8C95A6] mb-1">
                    Input Type
                  </label>
                  <select
                    value={newType}
                    onChange={(e) =>
                      setNewType(e.target.value as "kak" | "tor" | "email_thread" | "rfp")
                    }
                    className="w-full rounded-md border border-[#E6E4DE] dark:border-[#1D222B] bg-transparent px-2 py-1.5 text-xs"
                  >
                    <option value="kak">KAK</option>
                    <option value="tor">TOR</option>
                    <option value="email_thread">Email</option>
                    <option value="rfp">RFP</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[#5C6270] dark:text-[#8C95A6] mb-1">
                    Output Lang
                  </label>
                  <select
                    value={newLang}
                    onChange={(e) => setNewLang(e.target.value as OutputLanguage)}
                    className="w-full rounded-md border border-[#E6E4DE] dark:border-[#1D222B] bg-transparent px-2 py-1.5 text-xs"
                  >
                    <option value="id">Indonesia</option>
                    <option value="en">English</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[#5C6270] dark:text-[#8C95A6] mb-1">
                    Currency
                  </label>
                  <select
                    value={newCurrency}
                    onChange={(e) => setNewCurrency(e.target.value as CurrencyCode)}
                    className="w-full rounded-md border border-[#E6E4DE] dark:border-[#1D222B] bg-transparent px-2 py-1.5 text-xs"
                  >
                    <option value="IDR">IDR (Rp)</option>
                    <option value="USD">USD ($)</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setNewProjectModal(false)}
                  className="rounded-md border border-[#E6E4DE] dark:border-[#1D222B] px-3 py-1.5 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-teal-600 hover:bg-teal-700 px-4 py-1.5 text-xs font-medium text-white"
                >
                  Create Project
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={(s) => setSession(s)}
      />
    </div>
  );
}
