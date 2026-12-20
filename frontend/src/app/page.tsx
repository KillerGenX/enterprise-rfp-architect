"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  FileText,
  Layers,
  KeyRound,
  Sun,
  Moon,
  LogIn,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Check,
  AlertCircle,
  Info,
  Search,
  ChevronRight,
} from "lucide-react";
import { getSupabaseClient } from "@/lib/supabase";
import { api, downloadFile } from "@/lib/api";
import type {
  CurrencyCode,
  ExecutionMode,
  InputType,
  OutputLanguage,
  PortfolioMetrics,
  ProjectRecord,
  SuiteSyncData,
  ToastItem,
  VaultSummary,
} from "@/lib/types";
import AuthModal from "@/components/AuthModal";
import ProjectsHubView from "@/components/ProjectsHubView";
import ProjectWorkspaceView, { type WorkspaceTab } from "@/components/ProjectWorkspaceView";
import SharedSuiteSyncView from "@/components/SharedSuiteSyncView";
import ByokVaultView from "@/components/ByokVaultView";
import CommandPalette, { type CommandWorkspaceTab } from "@/components/CommandPalette";
import { EXECUTIVE_SPRING, FocusStage } from "@/components/ui/MotionPrimitives";

type NavSection = "projects" | "suite" | "vault";

interface ShredLaunchPayload {
  title: string;
  client_label?: string;
  brief_text?: string;
  input_type: InputType;
  execution_mode: ExecutionMode;
  output_language: OutputLanguage;
  currency: CurrencyCode;
  files?: File[];
}

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

async function invokeShredProject(
  payload: ShredLaunchPayload,
  token: string | null,
): Promise<{ project: ProjectRecord }> {
  const apiAny = api as unknown as {
    shredProject?: (p: ShredLaunchPayload, t?: string | null) => Promise<{ project: ProjectRecord }>;
  };
  if (typeof apiAny.shredProject === "function") {
    return apiAny.shredProject(payload, token);
  }
  const fd = new FormData();
  fd.append("title", payload.title);
  fd.append("client_label", payload.client_label || "");
  fd.append("brief_text", payload.brief_text || "");
  fd.append("input_type", payload.input_type);
  fd.append("execution_mode", payload.execution_mode);
  fd.append("output_language", payload.output_language);
  fd.append("currency", payload.currency);
  (payload.files || []).forEach((f) => fd.append("files", f));
  const headers: Record<string, string> = {};
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}/api/v1/projects/shred`, {
    method: "POST",
    headers,
    body: fd,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
    throw new Error(err.detail || `Tender shredding failed (${res.status})`);
  }
  return res.json();
}

function mapCommandTabToWorkspaceTab(tab: CommandWorkspaceTab): WorkspaceTab {
  switch (tab) {
    case "intake":
      return "intake";
    case "discuss":
      return "discuss";
    case "solution":
      return "solution";
    case "deal_desk":
      return "dealdesk";
    case "deck":
      return "export";
  }
}

const ProjectsHubWithShred = ProjectsHubView as React.ComponentType<
  React.ComponentProps<typeof ProjectsHubView> & {
    onShredLaunch?: (payload: ShredLaunchPayload) => Promise<void>;
  }
>;

export default function RfpArchitectApp() {
  const [darkMode, setDarkMode] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeNav, setActiveNav] = useState<NavSection>("projects");

  const [authToken, setAuthToken] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const lastUserIdRef = useRef<string | null>(null);

  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [metrics, setMetrics] = useState<PortfolioMetrics>({
    total_projects: 0,
    total_net_tco_idr: 0,
    avg_bid_readiness: null,
    avg_margin_pct: null,
    strong_bid_count: 0,
    conditional_count: 0,
    draft_count: 0,
    handoff_count: 0,
  });
  const [loadingProjects, setLoadingProjects] = useState(true);

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [detailProject, setDetailProject] = useState<ProjectRecord | null>(null);

  // Command Palette (Ctrl+K / Cmd+K) state & bridges
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [externalLaunchOpen, setExternalLaunchOpen] = useState(false);
  const [externalWsTab, setExternalWsTab] = useState<WorkspaceTab | null>(null);
  const [externalWsCurrency, setExternalWsCurrency] = useState<CurrencyCode | null>(null);

  const [suiteSyncData, setSuiteSyncData] = useState<SuiteSyncData | null>(null);
  const [syncLoading, setSyncLoading] = useState(false);
  const [vault, setVault] = useState<VaultSummary | null>(null);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const notify = useCallback((type: ToastItem["type"], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  // Theme initialization (Warm Light default)
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("rfp_architect_theme");
      if (saved === "dark") setDarkMode(true);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add("dark");
    else root.classList.remove("dark");
    try {
      window.localStorage.setItem("rfp_architect_theme", darkMode ? "dark" : "light");
    } catch {
      // ignore
    }
  }, [darkMode]);

  // Global Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Fixed Supabase Auth listener: NEVER kicks user out of active workspace on window-focus / tab-switch!
  useEffect(() => {
    const sb = getSupabaseClient();
    if (!sb) return;
    sb.auth.getSession().then(({ data }) => {
      if (data.session) {
        lastUserIdRef.current = data.session.user.id;
        setAuthToken(data.session.access_token);
        setUserEmail(data.session.user.email || "authenticated");
      }
    });
    const {
      data: { subscription },
    } = sb.auth.onAuthStateChange((event, session) => {
      const nextUid = session?.user?.id || null;
      const nextToken = session?.access_token || null;
      const nextEmail = session?.user?.email || null;
      const userChanged = nextUid !== lastUserIdRef.current;

      lastUserIdRef.current = nextUid;
      setAuthToken((prev) => (prev === nextToken ? prev : nextToken));
      setUserEmail((prev) => (prev === nextEmail ? prev : nextEmail));

      if (event === "SIGNED_OUT" || userChanged) {
        setSelectedProjectId(null);
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  const loadPortfolio = useCallback(async () => {
    setLoadingProjects(true);
    try {
      const [projRes, vaultRes] = await Promise.all([
        api.listProjects(authToken),
        api.getVault(authToken),
      ]);
      setProjects(projRes.projects);
      setMetrics(projRes.metrics);
      setVault(vaultRes);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Unable to reach backend");
    } finally {
      setLoadingProjects(false);
    }
  }, [authToken, notify]);

  const loadSuiteSync = useCallback(async () => {
    setSyncLoading(true);
    try {
      const res = await api.suiteSync(authToken);
      setSuiteSyncData(res);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "My Company sync failed");
    } finally {
      setSyncLoading(false);
    }
  }, [authToken, notify]);

  const loadProjectDetail = useCallback(
    async (pid: string) => {
      try {
        const res = await api.getProject(pid, authToken);
        setDetailProject(res.project);
      } catch (err) {
        notify("error", err instanceof Error ? err.message : "Could not load project");
        setSelectedProjectId(null);
      }
    },
    [authToken, notify],
  );

  useEffect(() => {
    loadPortfolio();
    loadSuiteSync();
  }, [loadPortfolio, loadSuiteSync]);

  useEffect(() => {
    if (selectedProjectId) loadProjectDetail(selectedProjectId);
    else setDetailProject(null);
  }, [selectedProjectId, loadProjectDetail]);

  const handleSignOut = async () => {
    const sb = getSupabaseClient();
    if (sb) await sb.auth.signOut();
    setAuthToken(null);
    setUserEmail(null);
    setSelectedProjectId(null);
    notify("info", "Signed out. Switched to demo sandbox.");
  };

  const handleCommandExport = async (fmt: "pdf" | "docx" | "pptx" | "xlsx") => {
    if (!detailProject) return;
    const safeName =
      detailProject.title.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 48) || "RFP_Proposal";
    try {
      await downloadFile(
        `/api/v1/projects/${detailProject.id}/export/${fmt}?mode=client`,
        `${safeName}.${fmt}`,
        authToken,
      );
      notify("success", `Exported ${safeName}.${fmt}`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : `Failed to export ${fmt.toUpperCase()}`);
    }
  };

  const isSidebarWide = !sidebarCollapsed;
  const inWorkspace = activeNav === "projects" && Boolean(selectedProjectId && detailProject);
  const hasByokKey = Boolean(
    vault?.has_gemini_key || vault?.has_vertex_key || vault?.has_openai_key,
  );
  const activeModelLabel =
    vault?.default_provider === "vertex"
      ? `vertex · ${vault.vertex_model || "gemini-2.5-flash"}`
      : vault?.default_provider === "openai"
        ? vault.openai_model || "openai"
        : vault?.gemini_model || "gemini";

  const navItems: Array<{
    id: NavSection;
    label: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    badge?: number;
  }> = [
    { id: "projects", label: "Command Center", icon: FileText, badge: projects.length },
    { id: "suite", label: "My Company", icon: Layers, badge: suiteSyncData?.rate_card_count },
    { id: "vault", label: "API Keys", icon: KeyRound },
  ];

  const activeBreadcrumb = inWorkspace
    ? detailProject?.client_label || detailProject?.title || "Workspace"
    : activeNav === "projects"
      ? "Command Center"
      : activeNav === "suite"
        ? "My Company"
        : "API Keys";

  return (
    <div className="flex min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Persistent Warm Recessed Sidebar */}
      <aside
        className={`sticky top-0 z-30 flex h-screen shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-sidebar)] transition-[width] duration-200 ${
          isSidebarWide ? "w-[228px]" : "w-[64px]"
        }`}
      >
        <div className="flex-1 overflow-y-auto">
          {/* Architectural Brand Mark + Top Collapse Toggle (clears bottom-left Next.js badge) */}
          <div
            className={`flex h-14 items-center border-b border-[var(--border-hairline)] ${
              isSidebarWide ? "justify-between px-3.5" : "justify-center px-2"
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setActiveNav("projects");
                setSelectedProjectId(null);
              }}
              className="flex items-center gap-2.5 min-w-0 cursor-pointer"
              title="RFP Architect"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--cta-bg)] text-[var(--cta-fg)] font-mono text-[11.5px] font-semibold tracking-tight transition-transform active:scale-95">
                RA
              </span>
              {isSidebarWide && (
                <span className="truncate text-[14.5px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                  RFP Architect
                </span>
              )}
            </button>
            {isSidebarWide && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
              >
                <PanelLeftClose className="h-4 w-4" strokeWidth={1.65} />
              </button>
            )}
          </div>

          {!isSidebarWide && (
            <div className="flex justify-center pt-2.5 px-2.5">
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                title="Expand sidebar"
                aria-label="Expand sidebar"
                className="flex h-8 w-full items-center justify-center rounded-[8px] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
              >
                <PanelLeftOpen className="h-4 w-4" strokeWidth={1.65} />
              </button>
            </div>
          )}

          {/* Primary Navigation with shared-layout spring indicator */}
          <nav className="space-y-0.5 p-2.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveNav(item.id);
                    if (item.id !== "projects") setSelectedProjectId(null);
                  }}
                  title={!isSidebarWide ? item.label : undefined}
                  className={`relative flex h-9 w-full items-center justify-between rounded-[9px] px-2.5 text-[13px] font-medium cursor-pointer transition-colors ${
                    active
                      ? "text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="sidebar-active-pill"
                      transition={EXECUTIVE_SPRING}
                      className="absolute inset-0 rounded-[9px] bg-[var(--bg-surface)] border border-[var(--border-hairline)]"
                      style={{ boxShadow: "0 1px 2px rgba(24,24,27,0.04)" }}
                    />
                  )}
                  <span className="relative z-10 flex min-w-0 items-center gap-2.5">
                    <Icon
                      className={`h-[16px] w-[16px] shrink-0 ${
                        active ? "text-[var(--accent-strong)]" : "text-[var(--text-muted)]"
                      }`}
                      strokeWidth={1.65}
                    />
                    {isSidebarWide && <span className="truncate">{item.label}</span>}
                  </span>
                  {isSidebarWide && item.badge !== undefined && (
                    <span className="relative z-10 font-mono tabular-nums text-[11px] text-[var(--text-muted)]">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Subtle Workspace Engine Status (Expanded Sidebar) */}
          {isSidebarWide && (
            <div className="mx-3 mt-3 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]/70 px-3 py-2.5">
              <div className="flex items-center gap-2 text-[11.5px] font-medium text-[var(--text-primary)]">
                <span
                  className="h-1.5 w-1.5 rounded-full shrink-0"
                  style={{
                    backgroundColor:
                      authToken && hasByokKey ? "var(--status-ok)" : "var(--text-muted)",
                  }}
                />
                <span className="truncate">
                  {authToken ? (hasByokKey ? "Live AI ready" : "Add API key") : "Demo sandbox"}
                </span>
              </div>
              <div className="mt-0.5 truncate font-mono text-[10.5px] text-[var(--text-muted)]">
                {authToken && hasByokKey ? activeModelLabel : "Local synthetic data"}
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-[var(--border-hairline)] bg-[var(--bg-app)]/85 px-6 backdrop-blur-md">
          {/* Quiet Breadcrumb */}
          <div className="flex items-center gap-2 min-w-0 text-[12.5px]">
            <button
              type="button"
              onClick={() => {
                setActiveNav("projects");
                setSelectedProjectId(null);
              }}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors shrink-0"
            >
              Workspace
            </button>
            <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)]/60 shrink-0" />
            <span className="font-medium text-[var(--text-primary)] truncate">
              {activeBreadcrumb}
            </span>
          </div>

          {/* Right Controls: Ctrl+K Trigger, Theme, User, Auth */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="hidden sm:inline-flex h-8 items-center gap-2.5 rounded-[9px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12px] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-secondary)] cursor-pointer transition-colors"
              title="Open Command Palette (Ctrl+K)"
            >
              <Search className="h-3.5 w-3.5" strokeWidth={1.65} />
              <span>Jump or run...</span>
              <kbd className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                Ctrl+K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setDarkMode((v) => !v)}
              title={darkMode ? "Switch to light mode" : "Switch to dark mode"}
              aria-label="Toggle color theme"
              className="btn-secondary flex h-8 w-8 items-center justify-center rounded-[9px] cursor-pointer"
            >
              {darkMode ? (
                <Sun className="h-[15px] w-[15px]" strokeWidth={1.65} />
              ) : (
                <Moon className="h-[15px] w-[15px]" strokeWidth={1.65} />
              )}
            </button>

            {authToken ? (
              <div className="flex items-center gap-2 pl-1">
                <span className="hidden md:inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)] max-w-[150px] truncate">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-ok)] shrink-0" />
                  <span className="truncate">{userEmail?.split("@")[0]}</span>
                </span>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="btn-secondary inline-flex h-8 items-center gap-1.5 rounded-[9px] px-3 text-[12px] font-medium cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" strokeWidth={1.65} />
                  Sign out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="btn-primary inline-flex h-8 items-center gap-1.5 rounded-[9px] px-3.5 text-[12px] font-medium cursor-pointer"
              >
                <LogIn className="h-3.5 w-3.5" strokeWidth={1.75} />
                Sign in
              </button>
            )}
          </div>
        </header>

        <main
          className={
            inWorkspace
              ? "flex-1"
              : "mx-auto w-full max-w-[1320px] flex-1 px-6 py-7"
          }
        >
          <AnimatePresence mode="wait">
            {activeNav === "projects" && !inWorkspace && (
              <FocusStage stageKey="view-projects">
                <ProjectsHubWithShred
                  projects={projects}
                  metrics={metrics}
                  loading={loadingProjects}
                  isDemo={!authToken}
                  hasByokKey={hasByokKey}
                  activeModelLabel={activeModelLabel}
                  externalLaunchOpen={externalLaunchOpen}
                  onExternalLaunchHandled={() => setExternalLaunchOpen(false)}
                  onOpenVault={() => setActiveNav("vault")}
                  onSelectProject={(pid) => setSelectedProjectId(pid)}
                  onShredLaunch={async (payload) => {
                    try {
                      const res = await invokeShredProject(payload, authToken);
                      await Promise.all([loadPortfolio(), loadSuiteSync()]);
                      setExternalWsTab(mapCommandTabToWorkspaceTab("discuss"));
                      setSelectedProjectId(res.project.id);
                      notify(
                        "success",
                        `${res.project.title} di-shred. Siap di Step 2 (Bedah & Diskusi).`,
                      );
                    } catch (err) {
                      notify(
                        "error",
                        err instanceof Error ? err.message : "Tender shredding failed",
                      );
                      await loadPortfolio();
                      throw err;
                    }
                  }}
                  onQuickLaunch={async (payload, onStreamEvent) => {
                    try {
                      const res =
                        payload.files && payload.files.length > 0
                          ? await api.launchProjectWithFiles(
                              { ...payload, files: payload.files },
                              authToken,
                            )
                          : await api.launchProjectStream(payload, authToken, (evt) =>
                              onStreamEvent?.(evt),
                            );
                      await Promise.all([loadPortfolio(), loadSuiteSync()]);
                      setSelectedProjectId(res.project.id);
                      notify(
                        "success",
                        `${res.project.title} analyzed (${res.analysis.llm_provider_used}).`,
                      );
                    } catch (err) {
                      notify(
                        "error",
                        err instanceof Error ? err.message : "RFP analysis failed",
                      );
                      await loadPortfolio();
                      throw err;
                    }
                  }}
                  onDeleteProject={async (pid) => {
                    await api.deleteProject(pid, authToken);
                    await loadPortfolio();
                    notify("info", "Project deleted.");
                  }}
                />
              </FocusStage>
            )}

            {inWorkspace && detailProject && (
              <FocusStage stageKey={`ws-${detailProject.id}`}>
                <ProjectWorkspaceView
                  project={detailProject}
                  catalogSkus={suiteSyncData?.rate_card || []}
                  token={authToken}
                  isDemo={!authToken}
                  isDark={darkMode}
                  hasByokKey={hasByokKey}
                  activeModelLabel={activeModelLabel}
                  externalTab={externalWsTab}
                  onExternalTabHandled={() => setExternalWsTab(null)}
                  externalCurrency={externalWsCurrency}
                  onExternalCurrencyHandled={() => setExternalWsCurrency(null)}
                  onOpenVault={() => setActiveNav("vault")}
                  onBack={() => {
                    setSelectedProjectId(null);
                    loadPortfolio();
                  }}
                  onRefresh={async () => {
                    if (selectedProjectId) await loadProjectDetail(selectedProjectId);
                    await Promise.all([loadPortfolio(), loadSuiteSync()]);
                  }}
                  notify={notify}
                />
              </FocusStage>
            )}

            {activeNav === "suite" && (
              <FocusStage stageKey="view-suite">
                <SharedSuiteSyncView
                  syncData={suiteSyncData}
                  loading={syncLoading}
                  token={authToken}
                  isDemo={!authToken}
                  hasByokKey={hasByokKey}
                  onOpenVault={() => setActiveNav("vault")}
                  onRefresh={loadSuiteSync}
                  notify={notify}
                />
              </FocusStage>
            )}

            {activeNav === "vault" && (
              <FocusStage stageKey="view-vault">
                <ByokVaultView
                  vault={vault}
                  isAuthenticated={Boolean(authToken)}
                  onOpenAuth={() => setAuthModalOpen(true)}
                  onScanModels={async (payload) => {
                    try {
                      const res = await api.scanVaultModels(payload, authToken);
                      notify(
                        "success",
                        `Found ${res.count} available ${payload.provider} models.`,
                      );
                      return { count: res.count, models: res.models };
                    } catch (err) {
                      notify(
                        "error",
                        err instanceof Error ? err.message : "Failed to scan models",
                      );
                      throw err;
                    }
                  }}
                  onSave={async (payload) => {
                    try {
                      const res = await api.saveVault(
                        payload as Parameters<typeof api.saveVault>[0],
                        authToken,
                      );
                      setVault(res);
                      notify("success", "API keys & model saved securely.");
                    } catch (err) {
                      notify(
                        "error",
                        err instanceof Error ? err.message : "Failed to save vault",
                      );
                    }
                  }}
                  onClear={async () => {
                    await api.clearVault(authToken);
                    await loadPortfolio();
                    notify("info", "API keys cleared.");
                  }}
                />
              </FocusStage>
            )}
          </AnimatePresence>
        </main>
      </div>

      {/* Global Ctrl+K Command Palette */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        projects={projects}
        activeProject={inWorkspace ? detailProject : null}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((v) => !v)}
        onNewRfp={() => {
          setActiveNav("projects");
          setSelectedProjectId(null);
          setExternalLaunchOpen(true);
        }}
        onNavigate={(nav) => {
          setActiveNav(nav);
          if (nav !== "projects") setSelectedProjectId(null);
        }}
        onSelectProject={(pid) => {
          setActiveNav("projects");
          setSelectedProjectId(pid);
        }}
        onWorkspaceTab={(t) => setExternalWsTab(mapCommandTabToWorkspaceTab(t))}
        onSwitchCurrency={(c) => setExternalWsCurrency(c)}
        onExport={handleCommandExport}
      />

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(email) => notify("success", `Signed in as ${email}.`)}
        notify={notify}
      />

      {/* Refined Frosted Toast Stack */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 10, scale: 0.97, filter: "blur(3px)" }}
              animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              transition={{ duration: 0.18 }}
              className="glass-panel flex max-w-sm items-center gap-2.5 rounded-[12px] px-3.5 py-2.5 text-[12.5px] text-[var(--text-primary)]"
            >
              {t.type === "success" && (
                <Check className="h-4 w-4 shrink-0 text-[var(--status-ok)]" />
              )}
              {t.type === "error" && (
                <AlertCircle className="h-4 w-4 shrink-0 text-[var(--status-danger)]" />
              )}
              {t.type === "info" && (
                <Info className="h-4 w-4 shrink-0 text-[var(--status-info)]" />
              )}
              <span>{t.message}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
