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
  PanelLeft,
  Check,
  AlertCircle,
  Info,
  Sparkles,
} from "lucide-react";
import { getSupabaseClient } from "@/lib/supabase";
import { api } from "@/lib/api";
import type {
  PortfolioMetrics,
  ProjectRecord,
  SuiteSyncData,
  ToastItem,
  VaultSummary,
} from "@/lib/types";
import AuthModal from "@/components/AuthModal";
import ProjectsHubView from "@/components/ProjectsHubView";
import ProjectWorkspaceView from "@/components/ProjectWorkspaceView";
import SharedSuiteSyncView from "@/components/SharedSuiteSyncView";
import ByokVaultView from "@/components/ByokVaultView";

type NavSection = "projects" | "suite" | "vault";
type SidebarMode = "expanded" | "collapsed" | "hover";

export default function RfpArchitectApp() {
  const [darkMode, setDarkMode] = useState(false);
  const [sidebarMode, setSidebarMode] = useState<SidebarMode>("expanded");
  const [sidebarHovered, setSidebarHovered] = useState(false);
  const [sidebarMenuOpen, setSidebarMenuOpen] = useState(false);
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

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add("dark");
    else root.classList.remove("dark");
  }, [darkMode]);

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
      const [projRes, vaultRes] = await Promise.all([api.listProjects(authToken), api.getVault(authToken)]);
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

  const isSidebarWide = sidebarMode === "expanded" || (sidebarMode === "hover" && sidebarHovered);
  const inWorkspace = activeNav === "projects" && Boolean(selectedProjectId && detailProject);
  const hasByokKey = Boolean(vault?.has_gemini_key || vault?.has_vertex_key || vault?.has_openai_key);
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
    { id: "projects", label: "RFP Projects", icon: FileText, badge: projects.length },
    { id: "suite", label: "My Company", icon: Layers, badge: suiteSyncData?.rate_card_count },
    { id: "vault", label: "API Keys", icon: KeyRound },
  ];

  return (
    <div className="flex min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Persistent Collapsible Sidebar */}
      <aside
        onMouseEnter={() => sidebarMode === "hover" && setSidebarHovered(true)}
        onMouseLeave={() => sidebarMode === "hover" && setSidebarHovered(false)}
        className={`sticky top-0 z-30 flex h-screen shrink-0 flex-col justify-between border-r border-[var(--border-hairline)] bg-[var(--bg-sidebar)] transition-[width] duration-200 ${
          isSidebarWide ? "w-[224px]" : "w-[60px]"
        }`}
      >
        <div>
          <div className="flex h-14 items-center gap-2.5 border-b border-[var(--border-hairline)] px-3.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#10B981] text-white shadow-xs">
              <Sparkles className="h-4 w-4" strokeWidth={1.75} />
            </div>
            {isSidebarWide && (
              <span className="truncate text-[15px] font-semibold tracking-[-0.02em]">RFP Architect</span>
            )}
          </div>

          <nav className="space-y-1 p-2.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveNav(item.id);
                    if (item.id !== "projects") setSelectedProjectId(null);
                  }}
                  title={!isSidebarWide ? item.label : undefined}
                  className={`flex h-9 w-full items-center justify-between rounded-lg px-2.5 text-[13px] font-medium transition-colors ${
                    active
                      ? "bg-[var(--accent-soft)] text-[var(--accent-strong)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon className="h-[17px] w-[17px] shrink-0" strokeWidth={1.75} />
                    {isSidebarWide && <span className="truncate">{item.label}</span>}
                  </span>
                  {isSidebarWide && item.badge !== undefined && (
                    <span className="tabular-nums rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="relative border-t border-[var(--border-hairline)] p-2.5">
          <button
            type="button"
            onClick={() => setSidebarMenuOpen((v) => !v)}
            className="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-[12px] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <PanelLeft className="h-4 w-4 shrink-0" strokeWidth={1.6} />
            {isSidebarWide && <span>Sidebar</span>}
          </button>
          <AnimatePresence>
            {sidebarMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                className="surface-card absolute bottom-12 left-2.5 z-40 w-44 p-1.5"
              >
                {(
                  [
                    { id: "expanded", label: "Expanded" },
                    { id: "collapsed", label: "Collapsed" },
                    { id: "hover", label: "Expand on hover" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setSidebarMode(opt.id);
                      setSidebarMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[12.5px] ${
                      sidebarMode === opt.id
                        ? "bg-[var(--accent-soft)] font-medium text-[var(--accent-strong)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    <span>{opt.label}</span>
                    {sidebarMode === opt.id && <Check className="h-3.5 w-3.5" />}
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/90 px-6 backdrop-blur-md">
          <div className="flex items-center gap-2.5 text-[13px]">
            <span className="font-medium text-[var(--text-primary)]">
              {userEmail ? userEmail.split("@")[0] : "Demo Sandbox"}
            </span>
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: authToken ? "var(--status-ok-bg)" : "var(--bg-subtle)",
                color: authToken ? "var(--status-ok)" : "var(--text-muted)",
              }}
            >
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: authToken ? "var(--status-ok)" : "var(--text-muted)" }} />
              {authToken ? "Live" : "Demo"}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDarkMode((v) => !v)}
              title="Toggle theme"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
            >
              {darkMode ? <Sun className="h-4 w-4" strokeWidth={1.6} /> : <Moon className="h-4 w-4" strokeWidth={1.6} />}
            </button>

            {authToken ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[12.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
              >
                <LogOut className="h-3.5 w-3.5" strokeWidth={1.6} />
                Sign out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#10B981] px-3.5 text-[12.5px] font-medium text-white shadow-xs hover:bg-[#059669]"
              >
                <LogIn className="h-3.5 w-3.5" strokeWidth={1.75} />
                Sign in
              </button>
            )}
          </div>
        </header>

        <main className={inWorkspace ? "flex-1" : "mx-auto w-full max-w-[1280px] flex-1 px-6 py-7"}>
          {activeNav === "projects" && !inWorkspace && (
            <ProjectsHubView
              projects={projects}
              metrics={metrics}
              loading={loadingProjects}
              isDemo={!authToken}
              hasByokKey={hasByokKey}
              activeModelLabel={activeModelLabel}
              onOpenVault={() => setActiveNav("vault")}
              onSelectProject={(pid) => setSelectedProjectId(pid)}
              onQuickLaunch={async (payload, onStreamEvent) => {
                try {
                  const res =
                    payload.files && payload.files.length > 0
                      ? await api.launchProjectWithFiles({ ...payload, files: payload.files }, authToken)
                      : await api.launchProjectStream(payload, authToken, (evt) => onStreamEvent?.(evt));
                  await Promise.all([loadPortfolio(), loadSuiteSync()]);
                  setSelectedProjectId(res.project.id);
                  notify("success", `${res.project.title} analyzed (${res.analysis.llm_provider_used}).`);
                } catch (err) {
                  notify("error", err instanceof Error ? err.message : "RFP analysis failed");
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
          )}

          {inWorkspace && detailProject && (
            <ProjectWorkspaceView
              project={detailProject}
              catalogSkus={suiteSyncData?.rate_card || []}
              token={authToken}
              isDemo={!authToken}
              isDark={darkMode}
              hasByokKey={hasByokKey}
              activeModelLabel={activeModelLabel}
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
          )}

          {activeNav === "suite" && (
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
          )}

          {activeNav === "vault" && (
            <ByokVaultView
              vault={vault}
              isAuthenticated={Boolean(authToken)}
              onOpenAuth={() => setAuthModalOpen(true)}
              onScanModels={async (payload) => {
                try {
                  const res = await api.scanVaultModels(payload, authToken);
                  notify("success", `Found ${res.count} available ${payload.provider} models.`);
                  return { count: res.count, models: res.models };
                } catch (err) {
                  notify("error", err instanceof Error ? err.message : "Failed to scan models");
                  throw err;
                }
              }}
              onSave={async (payload) => {
                try {
                  const res = await api.saveVault(payload as Parameters<typeof api.saveVault>[0], authToken);
                  setVault(res);
                  notify("success", "API keys & model saved securely.");
                } catch (err) {
                  notify("error", err instanceof Error ? err.message : "Failed to save vault");
                }
              }}
              onClear={async () => {
                await api.clearVault(authToken);
                await loadPortfolio();
                notify("info", "API keys cleared.");
              }}
            />
          )}
        </main>
      </div>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(email) => notify("success", `Signed in as ${email}.`)}
        notify={notify}
      />

      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              className="surface-card flex max-w-sm items-center gap-2.5 px-3.5 py-2.5 text-[12.5px]"
            >
              {t.type === "success" && <Check className="h-4 w-4 shrink-0 text-[var(--status-ok)]" />}
              {t.type === "error" && <AlertCircle className="h-4 w-4 shrink-0 text-[var(--status-danger)]" />}
              {t.type === "info" && <Info className="h-4 w-4 shrink-0 text-[var(--chart-blue)]" />}
              <span>{t.message}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
