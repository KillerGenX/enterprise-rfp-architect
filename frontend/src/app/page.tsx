"use client";

import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  Boxes,
  CheckCircle2,
  Database,
  FolderKanban,
  KeyRound,
  LogIn,
  LogOut,
  Moon,
  PanelLeft,
  Sun,
  X,
  Zap,
} from "lucide-react";
import {
  analyzeRFP,
  createProject,
  deleteProject,
  exportDeliverable,
  ingestDocuments,
  listCatalog,
  listProjects,
  updateProject,
} from "@/lib/api";
import { getSupabaseClient, syncProjectToSupabase } from "@/lib/supabase";
import type {
  AuthSession,
  CurrencyCode,
  OutputLanguage,
  ProjectRecord,
  ServiceCatalogItem,
  TCOBreakdown,
} from "@/lib/types";
import { AuthModal } from "@/components/AuthModal";
import { KnowledgeBasePanel } from "@/components/KnowledgeBasePanel";
import { ProjectsHubView } from "@/components/ProjectsHubView";
import { ProjectWorkspaceView } from "@/components/ProjectWorkspaceView";
import { RateCardCatalogView } from "@/components/RateCardCatalogView";
import { SecurityVaultPanel } from "@/components/SecurityVaultPanel";
import { TactileButton } from "@/components/ui/MotionPrimitives";

type NavSection = "projects" | "catalog" | "knowledge" | "vault";
type SidebarMode = "expanded" | "collapsed" | "hover";

export default function EnterpriseStudioRoot() {
  const [nav, setNav] = useState<NavSection>("projects");
  const [sidebarMode, setSidebarMode] = useState<SidebarMode>("expanded");
  const [sidebarHovered, setSidebarHovered] = useState(false);
  const [sidebarControlOpen, setSidebarControlOpen] = useState(false);
  const [isDark, setIsDark] = useState(false);

  // Multi-user Auth
  const [session, setSession] = useState<AuthSession | null>(null);
  const [authOpen, setAuthOpen] = useState(false);

  // Domain Data
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<ServiceCatalogItem[]>([]);

  // New Project Modal
  const [newProjModal, setNewProjModal] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newClient, setNewClient] = useState("");
  const [newType, setNewType] = useState<"kak" | "tor" | "email_thread" | "rfp">("kak");
  const [newLang, setNewLang] = useState<OutputLanguage>("id");
  const [newCurrency, setNewCurrency] = useState<CurrencyCode>("IDR");

  // Execution State & Global Toast Feedback
  const [running, setRunning] = useState(false);
  const [exportingFmt, setExportingFmt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ id: number; tone: "ok" | "err"; text: string } | null>(null);

  const notify = useCallback((text: string, tone: "ok" | "err" = "ok") => {
    const id = Date.now();
    setToast({ id, tone, text });
    setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 3400);
  }, []);

  const isSidebarExpanded =
    sidebarMode === "expanded" || (sidebarMode === "hover" && sidebarHovered);
  const activeProject = projects.find((p) => p.id === activeProjectId) || null;

  // Theme Init
  useEffect(() => {
    const saved = window.localStorage.getItem("supabase-studio-theme");
    const dark = saved === "dark";
    setIsDark(dark);
    document.documentElement.classList.toggle("dark", dark);
  }, []);

  const toggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle("dark", next);
      window.localStorage.setItem("supabase-studio-theme", next ? "dark" : "light");
      notify(next ? "Switched to Dark Mode" : "Switched to Light Mode");
      return next;
    });
  };

  // Restore Supabase Session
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

  const refreshAll = useCallback(async () => {
    try {
      const [projList, catList] = await Promise.all([
        listProjects(session),
        listCatalog(session),
      ]);
      setProjects(projList);
      setCatalog(catList);
    } catch {
      // backend offline
    }
  }, [session]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    try {
      const created = await createProject(
        {
          title: newTitle.trim(),
          client_label: newClient.trim(),
          input_type: newType,
          output_language: newLang,
          currency: newCurrency,
        },
        session
      );
      let syncNote = "";
      if (session?.authType === "supabase") {
        const res = await syncProjectToSupabase(session.userId, created);
        syncNote = res.synced ? " (Synced to Supabase RLS)" : "";
      }
      setProjects((prev) => [created, ...prev]);
      setActiveProjectId(created.id);
      setNav("projects");
      setNewTitle("");
      setNewClient("");
      setNewProjModal(false);
      notify(`Created project "${created.title}"${syncNote}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to create project", "err");
    }
  };

  const handleDeleteProject = async (id: string, title: string) => {
    try {
      await deleteProject(id, session);
      setProjects((prev) => prev.filter((p) => p.id !== id));
      if (activeProjectId === id) setActiveProjectId(null);
      notify(`Deleted project "${title}"`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to delete project", "err");
    }
  };

  const handleRunAnalysis = async (params: {
    briefText: string;
    files: File[];
    mode: "demo" | "live";
    outputLanguage: OutputLanguage;
    currency: CurrencyCode;
  }) => {
    if (!activeProject) return;
    setRunning(true);
    setError(null);
    try {
      let text = params.briefText;
      let sources = activeProject.sources || [];
      if (params.files.length > 0) {
        const ingested = await ingestDocuments(text, params.files);
        text = ingested.sanitized_text;
        sources = [...sources, ...ingested.sources];
      }

      const bp = await analyzeRFP(
        {
          rfp_text: text,
          client_name: activeProject.client_label || undefined,
          input_sources: sources,
          output_language: params.outputLanguage,
          currency: params.currency,
          mode: params.mode,
          top_k: 4,
          discount_pct: 5,
        },
        session
      );

      const saved = await updateProject(
        activeProject.id,
        {
          output_language: params.outputLanguage,
          currency: params.currency,
          brief_text: text,
          sources,
          blueprint: bp,
          client_label: bp.client_label,
        },
        session
      );

      if (session?.authType === "supabase") {
        void syncProjectToSupabase(session.userId, saved);
      }
      setProjects((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
      notify(
        `Blueprint ${bp.blueprint_id} ready · ${bp.matched_services.length} SKUs & ${bp.pii_report.total_redactions} PII masked`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Analysis failed";
      setError(msg);
      notify(msg, "err");
    } finally {
      setRunning(false);
    }
  };

  const handleTcoUpdated = async (updatedTco: TCOBreakdown) => {
    if (!activeProject?.blueprint) return;
    const nextBp = { ...activeProject.blueprint, tco_financials: updatedTco };
    const saved = await updateProject(activeProject.id, { blueprint: nextBp }, session);
    setProjects((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
    if (session?.authType === "supabase") {
      void syncProjectToSupabase(session.userId, saved);
    }
  };

  const handleExport = async (fmt: "pptx" | "pdf" | "xlsx" | "markdown") => {
    if (!activeProject?.blueprint) return;
    setExportingFmt(fmt);
    try {
      const { blob, filename } = await exportDeliverable(activeProject.blueprint, fmt);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      notify(`Downloaded ${filename}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Export failed";
      setError(msg);
      notify(msg, "err");
    } finally {
      setExportingFmt(null);
    }
  };

  const handleSignOut = async () => {
    const sb = getSupabaseClient();
    if (sb) await sb.auth.signOut();
    setSession(null);
    setActiveProjectId(null);
    notify("Signed out — switched to Free Demo Sandbox");
  };

  const navItems: { id: NavSection; label: string; icon: typeof FolderKanban; badge?: number }[] = [
    { id: "projects", label: "Projects", icon: FolderKanban, badge: projects.length },
    { id: "catalog", label: "Rate Card & Catalog", icon: Boxes, badge: catalog.length },
    { id: "knowledge", label: "Knowledge Base", icon: Database },
    { id: "vault", label: "BYOK Vault", icon: KeyRound },
  ];

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#F8F9FA] dark:bg-[#121212] text-zinc-900 dark:text-zinc-100">
      {/* ===================================================================== */}
      {/* PERSISTENT SUPABASE-STYLE COLLAPSIBLE LEFT SIDEBAR                    */}
      {/* ===================================================================== */}
      <motion.aside
        animate={{ width: isSidebarExpanded ? 244 : 68 }}
        transition={{ type: "spring", stiffness: 360, damping: 32 }}
        onMouseEnter={() => setSidebarHovered(true)}
        onMouseLeave={() => setSidebarHovered(false)}
        className="shrink-0 hidden md:flex flex-col border-r border-zinc-200 dark:border-[#262626] bg-white dark:bg-[#181818] relative z-20"
      >
        {/* Brand Header */}
        <div className="h-14 px-4 border-b border-zinc-200/80 dark:border-[#262626] flex items-center gap-3 overflow-hidden">
          <div className="h-8 w-8 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Zap className="h-4 w-4 fill-current" />
          </div>
          {isSidebarExpanded && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="min-w-0"
            >
              <div className="text-sm font-bold tracking-tight truncate">
                Solution Studio
              </div>
              <div className="text-[10px] font-mono text-zinc-400">
                ENTERPRISE SUITE
              </div>
            </motion.div>
          )}
        </div>

        {/* Navigation Links (Only Center Content Changes!) */}
        <nav className="flex-1 p-3 space-y-1.5 overflow-hidden">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = nav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setNav(item.id);
                  if (item.id === "projects") setActiveProjectId(null);
                }}
                title={item.label}
                className={`relative w-full flex items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? "text-zinc-900 dark:text-white"
                    : "text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-zinc-50 dark:hover:bg-[#222]"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="sidebar-active-pill"
                    transition={{ type: "spring", stiffness: 400, damping: 32 }}
                    className="absolute inset-0 rounded-xl bg-zinc-100 dark:bg-[#252525] border border-zinc-200/80 dark:border-[#333]"
                  />
                )}
                <span className="relative z-10 flex items-center gap-3 min-w-0">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? "text-emerald-600 dark:text-emerald-400" : ""
                    }`}
                  />
                  {isSidebarExpanded && <span className="truncate">{item.label}</span>}
                </span>
                {isSidebarExpanded && item.badge !== undefined && (
                  <span className="relative z-10 rounded-full bg-white dark:bg-[#1C1C1C] border border-zinc-200 dark:border-[#333] px-2 py-0.2 text-[10px] font-mono text-zinc-600 dark:text-zinc-300">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Supabase Sidebar Control Popover */}
        <div className="p-3 pb-12 border-t border-zinc-200/80 dark:border-[#262626] relative">
          <button
            type="button"
            onClick={() => setSidebarControlOpen((p) => !p)}
            className="w-full flex items-center gap-3 rounded-xl px-3 py-2 text-xs text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-[#242424] transition cursor-pointer"
            title="Sidebar control"
          >
            <PanelLeft className="h-4 w-4 shrink-0" />
            {isSidebarExpanded && <span>Sidebar control</span>}
          </button>

          <AnimatePresence>
            {sidebarControlOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                className="absolute bottom-14 left-3 w-44 rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-white dark:bg-[#1C1C1C] shadow-xl p-1.5 z-50 text-xs"
              >
                <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Sidebar control
                </div>
                {(
                  [
                    ["expanded", "Expanded"],
                    ["collapsed", "Collapsed"],
                    ["hover", "Expand on hover"],
                  ] as const
                ).map(([m, lbl]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setSidebarMode(m);
                      setSidebarControlOpen(false);
                    }}
                    className="w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-zinc-100 dark:hover:bg-[#262626] cursor-pointer"
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        sidebarMode === m ? "bg-emerald-500" : "bg-transparent"
                      }`}
                    />
                    <span className={sidebarMode === m ? "font-semibold" : "text-zinc-500"}>
                      {lbl}
                    </span>
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.aside>

      {/* ===================================================================== */}
      {/* RIGHT MAIN SHELL (Top Global Bar + Dynamic Center Content Canvas)     */}
      {/* ===================================================================== */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Clean Supabase-Style Top Header */}
        <header className="h-14 shrink-0 px-6 border-b border-zinc-200 dark:border-[#262626] bg-white dark:bg-[#181818] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-zinc-900 dark:text-zinc-100">
              {session ? session.email.split("@")[0] : "Enterprise Sandbox"}
            </span>
            <span className="rounded-full border border-zinc-200 dark:border-[#333] px-2 py-0.5 text-[10px] font-mono font-semibold text-zinc-500">
              {session ? "LIVE RLS" : "FREE DEMO"}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleTheme}
              className="h-9 w-9 rounded-full border border-zinc-200 dark:border-[#2E2E2E] flex items-center justify-center text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-[#242424] transition cursor-pointer"
              title="Toggle Light / Dark Mode"
            >
              {isDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
            </button>

            {session ? (
              <TactileButton variant="outline" size="sm" pill onClick={handleSignOut}>
                <LogOut className="h-3.5 w-3.5" /> Sign Out
              </TactileButton>
            ) : (
              <TactileButton variant="dark" size="sm" pill onClick={() => setAuthOpen(true)}>
                <LogIn className="h-3.5 w-3.5 text-emerald-400" /> Sign In
              </TactileButton>
            )}
          </div>
        </header>

        {/* Scrollable Dynamic Center Canvas */}
        <main className="flex-1 overflow-y-auto px-6 sm:px-8 lg:px-10 py-8">
          <div className="max-w-7xl mx-auto">
            <AnimatePresence mode="wait">
              <motion.div
                key={`${nav}-${activeProjectId || "hub"}`}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.18 }}
              >
                {nav === "projects" && !activeProject && (
                  <ProjectsHubView
                    projects={projects}
                    catalogCount={catalog.length}
                    isDark={isDark}
                    onSelectProject={(p) => setActiveProjectId(p.id)}
                    onOpenNewProject={() => setNewProjModal(true)}
                    onDeleteProject={(id, title) => void handleDeleteProject(id, title)}
                  />
                )}

                {nav === "projects" && activeProject && (
                  <ProjectWorkspaceView
                    key={activeProject.id}
                    project={activeProject}
                    isDark={isDark}
                    isAuthenticated={Boolean(session)}
                    running={running}
                    exportingFmt={exportingFmt}
                    error={error}
                    onBack={() => setActiveProjectId(null)}
                    onOpenAuth={() => setAuthOpen(true)}
                    onRunAnalysis={handleRunAnalysis}
                    onTcoUpdated={(t) => void handleTcoUpdated(t)}
                    onExport={(f) => void handleExport(f)}
                  />
                )}

                {nav === "catalog" && (
                  <RateCardCatalogView
                    items={catalog}
                    session={session}
                    onRefresh={refreshAll}
                  />
                )}

                {nav === "knowledge" && (
                  <KnowledgeBasePanel
                    session={session}
                    onOpenAuth={() => setAuthOpen(true)}
                  />
                )}

                {nav === "vault" && (
                  <SecurityVaultPanel
                    session={session}
                    onOpenAuth={() => setAuthOpen(true)}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>

      {/* Create New Project Modal */}
      {newProjModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <motion.form
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            onSubmit={handleCreateProject}
            className="w-full max-w-md rounded-2xl border border-zinc-200 dark:border-[#2E2E2E] bg-white dark:bg-[#1C1C1C] shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-zinc-200 dark:border-[#2A2A2A] flex items-center justify-between">
              <h2 className="text-sm font-semibold">Create New Project</h2>
              <button
                type="button"
                onClick={() => setNewProjModal(false)}
                className="text-zinc-400 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <div>
                <label className="block text-zinc-500 mb-1">Project Title *</label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. KAK Sovereign Cloud & SD-WAN Bank BUMN"
                  className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-transparent px-3.5 py-2.5 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">Client Name (Optional)</label>
                <input
                  type="text"
                  value={newClient}
                  onChange={(e) => setNewClient(e.target.value)}
                  placeholder="e.g. PT Bank Nusantara Tbk"
                  className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-transparent px-3.5 py-2.5 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-zinc-500 mb-1">Type</label>
                  <select
                    value={newType}
                    onChange={(e) =>
                      setNewType(e.target.value as "kak" | "tor" | "email_thread" | "rfp")
                    }
                    className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-white dark:bg-[#1C1C1C] px-2.5 py-2"
                  >
                    <option value="kak">KAK</option>
                    <option value="tor">TOR</option>
                    <option value="email_thread">Email</option>
                    <option value="rfp">RFP</option>
                  </select>
                </div>
                <div>
                  <label className="block text-zinc-500 mb-1">Language</label>
                  <select
                    value={newLang}
                    onChange={(e) => setNewLang(e.target.value as OutputLanguage)}
                    className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-white dark:bg-[#1C1C1C] px-2.5 py-2"
                  >
                    <option value="id">Indonesia</option>
                    <option value="en">English</option>
                  </select>
                </div>
                <div>
                  <label className="block text-zinc-500 mb-1">Currency</label>
                  <select
                    value={newCurrency}
                    onChange={(e) => setNewCurrency(e.target.value as CurrencyCode)}
                    className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-white dark:bg-[#1C1C1C] px-2.5 py-2"
                  >
                    <option value="IDR">IDR (Rp)</option>
                    <option value="USD">USD ($)</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <TactileButton
                  type="button"
                  variant="outline"
                  onClick={() => setNewProjModal(false)}
                >
                  Cancel
                </TactileButton>
                <TactileButton type="submit" variant="emerald">
                  Create Project
                </TactileButton>
              </div>
            </div>
          </motion.form>
        </div>
      )}

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={(s) => {
          setSession(s);
          notify(`Signed in as ${s.email} (LIVE RLS)`);
        }}
      />

      {/* Floating Animated Global Toast Feedback */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            className={`fixed bottom-5 right-5 z-50 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-medium shadow-xl backdrop-blur-md ${
              toast.tone === "err"
                ? "border-rose-300 bg-rose-50/95 text-rose-800 dark:border-rose-800 dark:bg-rose-950/95 dark:text-rose-200"
                : "border-emerald-300 bg-white/95 text-zinc-900 dark:border-emerald-800 dark:bg-[#1C1C1C]/95 dark:text-zinc-100"
            }`}
          >
            {toast.tone === "err" ? (
              <AlertCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            )}
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="ml-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
