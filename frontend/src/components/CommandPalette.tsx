"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Search,
  Plus,
  FileText,
  Layers,
  KeyRound,
  Sun,
  Moon,
  ArrowRight,
  Download,
  DollarSign,
  Presentation,
  ShieldCheck,
  MessageSquareText,
  SlidersHorizontal,
  FolderOpen,
  FileType2,
} from "lucide-react";
import type { CurrencyCode, ProjectRecord } from "@/lib/types";
import { formatMoney } from "@/lib/api";
import { FOCUS_EASE } from "@/components/ui/MotionPrimitives";

export type CommandWorkspaceTab =
  | "intake"
  | "discuss"
  | "solution"
  | "deal_desk"
  | "deck";

interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  shortcut?: string;
  action: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  projects: ProjectRecord[];
  activeProject: ProjectRecord | null;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onNewRfp: () => void;
  onNavigate: (nav: "projects" | "suite" | "vault") => void;
  onSelectProject: (projectId: string) => void;
  onWorkspaceTab?: (tab: CommandWorkspaceTab) => void;
  onSwitchCurrency?: (currency: CurrencyCode) => void;
  onExport?: (fmt: "pdf" | "docx" | "pptx" | "xlsx") => void;
}

export default function CommandPalette({
  open,
  onClose,
  projects,
  activeProject,
  darkMode,
  onToggleDarkMode,
  onNewRfp,
  onNavigate,
  onSelectProject,
  onWorkspaceTab,
  onSwitchCurrency,
  onExport,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  const commands = useMemo<CommandItem[]>(() => {
    const items: CommandItem[] = [
      {
        id: "new-rfp",
        group: "Actions",
        label: "Analisis RFP Baru",
        hint: "Open 2-step launch wizard",
        icon: <Plus className="h-4 w-4" />,
        shortcut: "N",
        action: () => {
          onNewRfp();
          onClose();
        },
      },
      {
        id: "toggle-theme",
        group: "Actions",
        label: darkMode ? "Switch to Light Mode" : "Switch to Dark Mode",
        hint: darkMode ? "Warm archival ivory" : "Warm obsidian",
        icon: darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />,
        shortcut: "T",
        action: () => {
          onToggleDarkMode();
          onClose();
        },
      },
    ];

    if (activeProject && onWorkspaceTab) {
      items.push(
        {
          id: "tab-intake",
          group: `Active · ${activeProject.client_label || activeProject.title}`,
          label: "1. Bahan & Tanya",
          hint: "Upload sources, OCR pages & ask tender",
          icon: <FolderOpen className="h-4 w-4" />,
          action: () => {
            onWorkspaceTab("intake");
            onClose();
          },
        },
        {
          id: "tab-discuss",
          group: `Active · ${activeProject.client_label || activeProject.title}`,
          label: "2. Bedah & Diskusi",
          hint: "Shred summary, Go/No-Go & AI discussion",
          icon: <MessageSquareText className="h-4 w-4" />,
          action: () => {
            onWorkspaceTab("discuss");
            onClose();
          },
        },
        {
          id: "tab-solution",
          group: `Active · ${activeProject.client_label || activeProject.title}`,
          label: "3. Solusi & Risiko",
          hint: "Compliance heatmap, blueprint & risk matrix",
          icon: <ShieldCheck className="h-4 w-4" />,
          action: () => {
            onWorkspaceTab("solution");
            onClose();
          },
        },
        {
          id: "tab-deal-desk",
          group: `Active · ${activeProject.client_label || activeProject.title}`,
          label: "4. Deal Desk",
          hint: "Waterfall, margin ruler & live BoQ builder",
          icon: <SlidersHorizontal className="h-4 w-4" />,
          action: () => {
            onWorkspaceTab("deal_desk");
            onClose();
          },
        },
        {
          id: "tab-deck",
          group: `Active · ${activeProject.client_label || activeProject.title}`,
          label: "5. Pitch & Export",
          hint: "16:9 theater, client curtain & deliverables",
          icon: <Presentation className="h-4 w-4" />,
          action: () => {
            onWorkspaceTab("deck");
            onClose();
          },
        }
      );

      if (onSwitchCurrency) {
        items.push(
          {
            id: "cur-idr",
            group: `Active · ${activeProject.client_label || activeProject.title}`,
            label: "Display Currency: IDR (Rupiah)",
            icon: <DollarSign className="h-4 w-4" />,
            action: () => {
              onSwitchCurrency("IDR");
              onClose();
            },
          },
          {
            id: "cur-usd",
            group: `Active · ${activeProject.client_label || activeProject.title}`,
            label: "Display Currency: USD (Dollar)",
            icon: <DollarSign className="h-4 w-4" />,
            action: () => {
              onSwitchCurrency("USD");
              onClose();
            },
          }
        );
      }

      if (onExport && activeProject.analysis) {
        items.push(
          {
            id: "exp-pptx",
            group: "Export Deliverables",
            label: "Export Executive Pitch Deck (.pptx)",
            icon: <Download className="h-4 w-4" />,
            action: () => {
              onExport("pptx");
              onClose();
            },
          },
          {
            id: "exp-docx",
            group: "Export Deliverables",
            label: "Export Editable Word Proposal (.docx)",
            icon: <FileType2 className="h-4 w-4" />,
            action: () => {
              onExport("docx");
              onClose();
            },
          },
          {
            id: "exp-pdf",
            group: "Export Deliverables",
            label: "Export Proposal Document (.pdf)",
            icon: <Download className="h-4 w-4" />,
            action: () => {
              onExport("pdf");
              onClose();
            },
          },
          {
            id: "exp-xlsx",
            group: "Export Deliverables",
            label: "Export Live-Formula BoQ (.xlsx)",
            icon: <Download className="h-4 w-4" />,
            action: () => {
              onExport("xlsx");
              onClose();
            },
          }
        );
      }
    }

    items.push(
      {
        id: "nav-projects",
        group: "Navigation",
        label: "Command Center",
        hint: `${projects.length} projects`,
        icon: <FileText className="h-4 w-4" />,
        action: () => {
          onNavigate("projects");
          onClose();
        },
      },
      {
        id: "nav-suite",
        group: "Navigation",
        label: "My Company",
        hint: "Profile, RAG KB, Catalog & Memory",
        icon: <Layers className="h-4 w-4" />,
        action: () => {
          onNavigate("suite");
          onClose();
        },
      },
      {
        id: "nav-vault",
        group: "Navigation",
        label: "API Keys Vault",
        hint: "Vertex AI, Gemini & OpenAI",
        icon: <KeyRound className="h-4 w-4" />,
        action: () => {
          onNavigate("vault");
          onClose();
        },
      }
    );

    projects.slice(0, 12).forEach((p) => {
      items.push({
        id: `proj-${p.id}`,
        group: "Projects",
        label: p.title,
        hint: `${p.client_label || "Enterprise"}${p.net_tco ? ` · ${formatMoney(p.net_tco, p.currency)}` : ""}`,
        icon: <ArrowRight className="h-3.5 w-3.5" />,
        action: () => {
          onSelectProject(p.id);
          onClose();
        },
      });
    });

    return items;
  }, [
    projects,
    activeProject,
    darkMode,
    onToggleDarkMode,
    onNewRfp,
    onNavigate,
    onSelectProject,
    onWorkspaceTab,
    onSwitchCurrency,
    onExport,
    onClose,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        (c.hint || "").toLowerCase().includes(q) ||
        c.group.toLowerCase().includes(q)
    );
  }, [commands, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === "Enter" && filtered[activeIdx]) {
        e.preventDefault();
        filtered[activeIdx].action();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, filtered, activeIdx, onClose]);

  const grouped = useMemo(() => {
    const map = new Map<string, Array<{ item: CommandItem; flatIndex: number }>>();
    filtered.forEach((item, flatIndex) => {
      const arr = map.get(item.group) || [];
      arr.push({ item, flatIndex });
      map.set(item.group, arr);
    });
    return Array.from(map.entries());
  }, [filtered]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[70] flex items-start justify-center pt-[12vh] px-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="absolute inset-0"
            style={{ backgroundColor: "var(--scrim)", backdropFilter: "blur(6px)" }}
          />
          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.985, filter: "blur(4px)" }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: -8, scale: 0.985, filter: "blur(3px)" }}
            transition={{ duration: 0.2, ease: FOCUS_EASE }}
            className="relative z-10 w-full max-w-[580px] rounded-[18px] glass-panel overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
          >
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[var(--border-hairline)]">
              <Search className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Jump to project, view, export, or action..."
                className="flex-1 bg-transparent text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
              <kbd className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-muted)]">
                Esc
              </kbd>
            </div>

            <div className="max-h-[380px] overflow-y-auto p-2 space-y-2">
              {grouped.length === 0 ? (
                <div className="py-10 text-center text-[13px] text-[var(--text-muted)]">
                  No matching commands for &ldquo;{query}&rdquo;
                </div>
              ) : (
                grouped.map(([group, entries]) => (
                  <div key={group} className="space-y-0.5">
                    <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-[var(--text-muted)]">
                      {group}
                    </div>
                    {entries.map(({ item, flatIndex }) => {
                      const active = flatIndex === activeIdx;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onMouseEnter={() => setActiveIdx(flatIndex)}
                          onClick={item.action}
                          className={`w-full flex items-center justify-between gap-3 rounded-[10px] px-2.5 py-2 text-left cursor-pointer transition-colors ${
                            active
                              ? "bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                              : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/60"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`shrink-0 ${
                                active ? "text-[var(--accent-strong)]" : "text-[var(--text-muted)]"
                              }`}
                            >
                              {item.icon}
                            </span>
                            <div className="min-w-0">
                              <div className="text-[13px] font-medium truncate text-[var(--text-primary)]">
                                {item.label}
                              </div>
                              {item.hint && (
                                <div className="text-[11px] text-[var(--text-muted)] truncate">
                                  {item.hint}
                                </div>
                              )}
                            </div>
                          </div>
                          {item.shortcut && (
                            <kbd className="shrink-0 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                              {item.shortcut}
                            </kbd>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>

            <div className="flex items-center justify-between border-t border-[var(--border-hairline)] px-4 py-2 text-[11px] text-[var(--text-muted)] bg-[var(--bg-subtle)]/40">
              <span>Use ↑ ↓ to navigate · Enter to run</span>
              <span className="font-mono">Ctrl+K</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
