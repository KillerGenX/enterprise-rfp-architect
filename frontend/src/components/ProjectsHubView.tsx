"use client";

import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowUpRight,
  FolderKanban,
  LayoutGrid,
  List,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { formatMoney } from "@/lib/api";
import type { ProjectRecord } from "@/lib/types";
import { BentoCard, TactileButton } from "@/components/ui/MotionPrimitives";

interface ProjectsHubViewProps {
  projects: ProjectRecord[];
  catalogCount: number;
  isDark: boolean;
  onSelectProject: (proj: ProjectRecord) => void;
  onOpenNewProject: () => void;
  onDeleteProject: (id: string, title: string) => void;
}

const DONUT_COLORS = ["#10B981", "#3B82F6", "#F59E0B", "#8B5CF6", "#EC4899"];

export function ProjectsHubView({
  projects,
  catalogCount,
  isDark,
  onSelectProject,
  onOpenNewProject,
  onDeleteProject,
}: ProjectsHubViewProps) {
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [layoutMode, setLayoutMode] = useState<"grid" | "table">("grid");

  const filtered = useMemo(() => {
    return projects.filter((p) => {
      const matchesText =
        !search.trim() ||
        `${p.title} ${p.client_label} ${p.input_type}`
          .toLowerCase()
          .includes(search.toLowerCase());
      const matchesType = typeFilter === "all" || p.input_type === typeFilter;
      return matchesText && matchesType;
    });
  }, [projects, search, typeFilter]);

  // 100% REAL live calculations — ZERO hardcoded placeholder values!
  const analyzedProjects = projects.filter((p) => p.blueprint !== null);

  const projectValuesIdr = projects.map((p) => ({
    id: p.id,
    title: p.title,
    valueIdr: p.net_tco ? (p.currency === "USD" ? p.net_tco * 16000 : p.net_tco) : 0,
  }));

  const totalPipelineIdr = projectValuesIdr.reduce((sum, item) => sum + item.valueIdr, 0);
  const maxDealIdr = Math.max(1, ...projectValuesIdr.map((i) => i.valueIdr));

  const avgMargin: number | null = analyzedProjects.length
    ? analyzedProjects.reduce(
        (acc, p) => acc + (p.blueprint?.tco_financials.provider_gross_margin_pct || 0),
        0
      ) / analyzedProjects.length
    : null;

  // Real Core (Connectivity + Cloud & DC + ICT Service) vs Reseller (License Software + Hardware / CPE) split
  let coreTotal = 0;
  let resellerTotal = 0;
  for (const p of analyzedProjects) {
    for (const tb of p.blueprint?.tco_financials.treatment_breakdown || []) {
      if (tb.treatment === "License Software" || tb.treatment === "Hardware / CPE") {
        resellerTotal += tb.gross_tco;
      } else {
        coreTotal += tb.gross_tco;
      }
    }
  }
  const combinedTreatTotal = coreTotal + resellerTotal;
  const corePct = combinedTreatTotal > 0 ? Math.round((coreTotal / combinedTreatTotal) * 100) : null;
  const resellerPct = corePct !== null ? 100 - corePct : null;

  // Real Workspace Stages Donut
  const draftCount = projects.length - analyzedProjects.length;
  const stageDonut = [
    ...(analyzedProjects.length > 0 ? [{ name: "Pitch Ready", value: analyzedProjects.length }] : []),
    ...(draftCount > 0 ? [{ name: "Draft", value: draftCount }] : []),
  ];

  // Real Input Channels Donut
  const typeCounts = projects.reduce<Record<string, number>>((acc, p) => {
    const key = p.input_type.replace("_thread", "").toUpperCase();
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  const typeDonut = Object.entries(typeCounts).map(([name, value]) => ({ name, value }));

  const emptyRingColor = isDark ? "#2A2A2A" : "#E5E7EB";

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            Projects
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            Manage enterprise KAK, TOR, RFP, and email scoping workspaces in one place.
          </p>
        </div>
        <TactileButton variant="emerald" size="md" onClick={onOpenNewProject}>
          <Plus className="h-4 w-4" /> New project
        </TactileButton>
      </div>

      {/* Top 4 Visual Bento Cards — 100% Live Data (Honest Empty States when 0) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
        {/* Card 1: Total Pipeline Value + Real Per-Deal Bars */}
        <BentoCard className="p-5 flex flex-col justify-between">
          <div>
            <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Active Pipeline Value
            </div>
            <div className="mt-2 flex items-baseline gap-2.5">
              <span className="text-2xl font-bold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-100">
                {totalPipelineIdr > 0 ? formatMoney(totalPipelineIdr, "IDR", true) : "Rp 0"}
              </span>
              <span className="rounded-full bg-zinc-900 dark:bg-emerald-500/20 text-white dark:text-emerald-300 px-2 py-0.5 text-[10px] font-semibold">
                {projects.length} {projects.length === 1 ? "deal" : "deals"}
              </span>
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
              {analyzedProjects.length} analyzed · {catalogCount} SKUs active
            </p>
          </div>

          <div className="mt-4 flex items-end gap-1.5 h-12">
            {totalPipelineIdr === 0 ? (
              Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="flex-1 h-1.5 rounded-full bg-zinc-200 dark:bg-[#2A2A2A]"
                />
              ))
            ) : (
              projectValuesIdr.slice(0, 8).map((item, i) => {
                const pct = item.valueIdr > 0 ? Math.max(18, Math.round((item.valueIdr / maxDealIdr) * 100)) : 10;
                return (
                  <motion.div
                    key={item.id}
                    title={`${item.title}: ${formatMoney(item.valueIdr, "IDR", true)}`}
                    initial={{ height: 0 }}
                    animate={{ height: `${pct}%` }}
                    transition={{ delay: i * 0.04, duration: 0.3 }}
                    className={`flex-1 rounded-t-md ${
                      item.valueIdr > 0
                        ? "bg-emerald-500/90 dark:bg-emerald-400/85"
                        : "bg-zinc-200 dark:bg-[#2A2A2A]"
                    }`}
                  />
                );
              })
            )}
          </div>
        </BentoCard>

        {/* Card 2: Blended Gross Margin + Real Core vs Reseller Split */}
        <BentoCard className="p-5 flex flex-col justify-between">
          <div>
            <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Blended Gross Margin
            </div>
            <div className="mt-2 flex items-baseline gap-2.5">
              <span className="text-2xl font-bold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-100">
                {avgMargin !== null ? `${avgMargin.toFixed(1)}%` : "—"}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  avgMargin === null
                    ? "bg-zinc-100 dark:bg-[#262626] text-zinc-500 dark:text-zinc-400"
                    : avgMargin >= 35
                    ? "bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300"
                    : "bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-300"
                }`}
              >
                {avgMargin === null ? "No data" : avgMargin >= 35 ? "Healthy" : "Lean"}
              </span>
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
              Connectivity & ICT vs Reseller License
            </p>
          </div>

          <div className="mt-4">
            {corePct === null ? (
              <div className="h-9 w-full rounded-xl bg-zinc-100 dark:bg-[#242424] border border-dashed border-zinc-200 dark:border-[#333] flex items-center justify-center text-[11px] text-zinc-400">
                Analyze a project to view mix
              </div>
            ) : (
              <div className="flex h-9 w-full rounded-xl overflow-hidden gap-1 text-[11px] font-bold text-white">
                {corePct > 0 && (
                  <div
                    className="bg-emerald-600 flex items-center justify-center rounded-l-xl"
                    style={{ width: `${corePct}%` }}
                  >
                    {corePct >= 22 ? `${corePct}% Core` : `${corePct}%`}
                  </div>
                )}
                {(resellerPct ?? 0) > 0 && (
                  <div
                    className="bg-zinc-900 dark:bg-zinc-700 flex items-center justify-center rounded-r-xl"
                    style={{ width: `${resellerPct}%` }}
                  >
                    {(resellerPct ?? 0) >= 22 ? `${resellerPct}% Lic` : `${resellerPct}%`}
                  </div>
                )}
              </div>
            )}
          </div>
        </BentoCard>

        {/* Card 3: Workspace Stages Donut (Honest Empty Ring when 0) */}
        <BentoCard className="p-5 flex flex-col justify-between">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Workspace Stages
          </div>
          <div className="mt-2 flex items-center gap-3">
            <div className="h-24 w-24 shrink-0 relative">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={stageDonut.length > 0 ? stageDonut : [{ name: "None", value: 1 }]}
                    dataKey="value"
                    innerRadius={28}
                    outerRadius={42}
                    paddingAngle={stageDonut.length > 1 ? 3 : 0}
                    stroke="none"
                  >
                    {(stageDonut.length > 0 ? stageDonut : [{ name: "None", value: 1 }]).map(
                      (_, idx) => (
                        <Cell
                          key={idx}
                          fill={
                            stageDonut.length > 0
                              ? DONUT_COLORS[idx % DONUT_COLORS.length]
                              : emptyRingColor
                          }
                        />
                      )
                    )}
                  </Pie>
                  {stageDonut.length > 0 && (
                    <Tooltip
                      contentStyle={{
                        backgroundColor: isDark ? "#1C1C1C" : "#FFFFFF",
                        borderColor: isDark ? "#2E2E2E" : "#E5E7EB",
                        borderRadius: "10px",
                        fontSize: "11px",
                      }}
                    />
                  )}
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-base font-bold tabular-nums">{projects.length}</span>
                <span className="text-[9px] text-zinc-400">Total</span>
              </div>
            </div>

            <div className="space-y-1.5 text-xs flex-1 min-w-0">
              {stageDonut.length === 0 ? (
                <p className="text-[11px] text-zinc-400">No projects yet</p>
              ) : (
                stageDonut.map((d, i) => (
                  <div key={d.name} className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-zinc-600 dark:text-zinc-300 truncate">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: DONUT_COLORS[i % DONUT_COLORS.length] }}
                      />
                      {d.name}
                    </span>
                    <span className="font-mono font-semibold tabular-nums">{d.value}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </BentoCard>

        {/* Card 4: Input Channels Donut (Honest Empty Ring when 0) */}
        <BentoCard className="p-5 flex flex-col justify-between">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Input Channels
          </div>
          <div className="mt-2 flex items-center gap-3">
            <div className="h-24 w-24 shrink-0 relative">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={typeDonut.length > 0 ? typeDonut : [{ name: "None", value: 1 }]}
                    dataKey="value"
                    innerRadius={28}
                    outerRadius={42}
                    paddingAngle={typeDonut.length > 1 ? 3 : 0}
                    stroke="none"
                  >
                    {(typeDonut.length > 0 ? typeDonut : [{ name: "None", value: 1 }]).map(
                      (_, idx) => (
                        <Cell
                          key={idx}
                          fill={
                            typeDonut.length > 0
                              ? DONUT_COLORS[(idx + 1) % DONUT_COLORS.length]
                              : emptyRingColor
                          }
                        />
                      )
                    )}
                  </Pie>
                  {typeDonut.length > 0 && (
                    <Tooltip
                      contentStyle={{
                        backgroundColor: isDark ? "#1C1C1C" : "#FFFFFF",
                        borderColor: isDark ? "#2E2E2E" : "#E5E7EB",
                        borderRadius: "10px",
                        fontSize: "11px",
                      }}
                    />
                  )}
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-base font-bold tabular-nums">{typeDonut.length}</span>
                <span className="text-[9px] text-zinc-400">Types</span>
              </div>
            </div>

            <div className="space-y-1.5 text-xs flex-1 min-w-0">
              {typeDonut.length === 0 ? (
                <p className="text-[11px] text-zinc-400">No inputs yet</p>
              ) : (
                typeDonut.slice(0, 3).map((d, i) => (
                  <div key={d.name} className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-zinc-600 dark:text-zinc-300 truncate">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: DONUT_COLORS[(i + 1) % DONUT_COLORS.length] }}
                      />
                      {d.name}
                    </span>
                    <span className="font-mono font-semibold tabular-nums">{d.value}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </BentoCard>
      </div>

      {/* Supabase-Style Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-sm">
            <Search className="h-4 w-4 text-zinc-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search for a project..."
              className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-white dark:bg-[#1C1C1C] pl-9 pr-3 py-2 text-xs focus:outline-none focus:border-emerald-500 transition"
            />
          </div>

          <div className="inline-flex items-center rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-white dark:bg-[#1C1C1C] p-1 gap-0.5 text-xs">
            {[
              ["all", "All"],
              ["kak", "KAK"],
              ["tor", "TOR"],
              ["email_thread", "Email"],
              ["rfp", "RFP"],
            ].map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                onClick={() => setTypeFilter(val)}
                className={`rounded-lg px-2.5 py-1 font-medium transition cursor-pointer ${
                  typeFilter === val
                    ? "bg-zinc-900 dark:bg-emerald-500 text-white dark:text-zinc-950"
                    : "text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {/* Grid / Table Toggle */}
        <div className="inline-flex items-center rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-white dark:bg-[#1C1C1C] p-1">
          <button
            type="button"
            onClick={() => setLayoutMode("grid")}
            className={`p-1.5 rounded-lg transition cursor-pointer ${
              layoutMode === "grid"
                ? "bg-zinc-100 dark:bg-[#2A2A2A] text-zinc-900 dark:text-white"
                : "text-zinc-400"
            }`}
            title="Card Grid View"
          >
            <LayoutGrid className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setLayoutMode("table")}
            className={`p-1.5 rounded-lg transition cursor-pointer ${
              layoutMode === "table"
                ? "bg-zinc-100 dark:bg-[#2A2A2A] text-zinc-900 dark:text-white"
                : "text-zinc-400"
            }`}
            title="Deals Table View"
          >
            <List className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Empty State / Grid / Table */}
      {filtered.length === 0 ? (
        <BentoCard className="p-14 flex flex-col items-center justify-center text-center">
          <div className="h-12 w-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center mb-4">
            <FolderKanban className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
          </div>
          <h3 className="text-base font-semibold">
            {projects.length === 0 ? "Your workspace is ready" : "No matching projects"}
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 max-w-sm">
            {projects.length === 0
              ? "Create your first KAK, TOR, or Email Scoping workspace to generate grounded solution blueprints, live slide decks, and Rupiah TCO models."
              : "Try clearing your search or switching the channel filter."}
          </p>
          <div className="mt-5">
            <TactileButton variant="emerald" onClick={onOpenNewProject}>
              <Plus className="h-4 w-4" /> New project
            </TactileButton>
          </div>
        </BentoCard>
      ) : layoutMode === "grid" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filtered.map((p) => (
            <BentoCard
              key={p.id}
              interactive
              onClick={() => onSelectProject(p)}
              className="p-6 flex flex-col justify-between min-h-[176px] group"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-zinc-100 dark:bg-[#262626] border border-zinc-200 dark:border-[#333] px-2 py-0.5 text-[10px] font-mono font-semibold uppercase text-zinc-600 dark:text-zinc-300">
                      {p.input_type.replace("_thread", "")}
                    </span>
                    <span className="font-mono text-[10px] text-zinc-400">
                      {p.output_language.toUpperCase()} · {p.currency}
                    </span>
                  </div>
                  <h3 className="mt-2.5 text-base font-semibold text-zinc-900 dark:text-zinc-100 line-clamp-1 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                    {p.title}
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                    {p.client_label || "Enterprise Client"}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteProject(p.id, p.title);
                  }}
                  className="opacity-0 group-hover:opacity-100 p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                  aria-label="Delete project"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="mt-6 pt-4 border-t border-zinc-100 dark:border-[#262626] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      p.blueprint ? "bg-emerald-500" : "bg-amber-400"
                    }`}
                  />
                  <span className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
                    {p.blueprint ? "Pitch Ready" : "Draft"}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 font-mono text-xs font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                  {p.net_tco ? formatMoney(p.net_tco, p.currency, true) : "—"}
                  <ArrowUpRight className="h-3.5 w-3.5 text-zinc-400 group-hover:text-emerald-500 transition" />
                </div>
              </div>
            </BentoCard>
          ))}
        </div>
      ) : (
        <BentoCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 dark:border-[#2A2A2A] bg-zinc-50/70 dark:bg-[#171717] text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                <tr>
                  <th className="px-6 py-3.5 font-semibold">Project & Client</th>
                  <th className="px-4 py-3.5 font-semibold">Channel</th>
                  <th className="px-4 py-3.5 font-semibold text-right">Deal TCO</th>
                  <th className="px-4 py-3.5 font-semibold">Stage</th>
                  <th className="px-6 py-3.5 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-[#262626]">
                {filtered.map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => onSelectProject(p)}
                    className="hover:bg-zinc-50/80 dark:hover:bg-[#222222] cursor-pointer transition-colors"
                  >
                    <td className="px-6 py-4">
                      <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        {p.title}
                      </div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">
                        {p.client_label || "Enterprise Client"}
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <span className="rounded-full bg-zinc-100 dark:bg-[#2A2A2A] px-2.5 py-0.5 text-[10px] font-mono font-semibold uppercase">
                        {p.input_type.replace("_thread", "")}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-right font-mono font-bold text-sm tabular-nums">
                      {p.net_tco ? formatMoney(p.net_tco, p.currency, true) : "—"}
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          p.blueprint
                            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                            : "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            p.blueprint ? "bg-emerald-500" : "bg-amber-500"
                          }`}
                        />
                        {p.blueprint ? "Pitch Ready" : "Draft"}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteProject(p.id, p.title);
                        }}
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </BentoCard>
      )}
    </div>
  );
}
