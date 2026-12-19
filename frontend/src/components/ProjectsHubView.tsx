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
  onDeleteProject: (id: string) => void;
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

  // Analytics computed live from user's projects
  const analyzedProjects = projects.filter((p) => p.blueprint !== null);
  const totalPipelineIdr = projects.reduce((sum, p) => {
    if (!p.net_tco) return sum;
    return sum + (p.currency === "USD" ? p.net_tco * 16000 : p.net_tco);
  }, 0);

  const avgMargin = analyzedProjects.length
    ? analyzedProjects.reduce(
        (acc, p) => acc + (p.blueprint?.tco_financials.provider_gross_margin_pct || 0),
        0
      ) / analyzedProjects.length
    : 42.4;

  const stageDonut = [
    { name: "Analyzed", value: analyzedProjects.length || 0 },
    { name: "Draft", value: Math.max(0, projects.length - analyzedProjects.length) },
  ].filter((d) => d.value > 0);
  if (stageDonut.length === 0) stageDonut.push({ name: "Empty", value: 1 });

  const typeCounts = projects.reduce<Record<string, number>>((acc, p) => {
    const key = p.input_type.replace("_thread", "").toUpperCase();
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  const typeDonut = Object.entries(typeCounts).map(([name, value]) => ({ name, value }));
  if (typeDonut.length === 0) typeDonut.push({ name: "KAK", value: 1 });

  const sparkBars = [38, 52, 46, 70, 62, 85, 78, 94];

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

      {/* Top 4 Visual Bento Cards (Fitshop Sparkline + Pepper Donut Rings) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
        {/* Card 1: Total Pipeline Value + Mini Bar Sparkline */}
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
                {projects.length} deals
              </span>
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
              {analyzedProjects.length} analyzed · {catalogCount} SKUs active
            </p>
          </div>
          <div className="mt-4 flex items-end gap-1.5 h-12">
            {sparkBars.map((h, i) => (
              <motion.div
                key={i}
                initial={{ height: 0 }}
                animate={{ height: `${h}%` }}
                transition={{ delay: i * 0.04, duration: 0.35 }}
                className="flex-1 rounded-t-md bg-emerald-500/85 dark:bg-emerald-400/80"
              />
            ))}
          </div>
        </BentoCard>

        {/* Card 2: Blended Gross Margin + Fitshop Split Bar */}
        <BentoCard className="p-5 flex flex-col justify-between">
          <div>
            <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Blended Gross Margin
            </div>
            <div className="mt-2 flex items-baseline gap-2.5">
              <span className="text-2xl font-bold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-100">
                {avgMargin.toFixed(1)}%
              </span>
              <span className="rounded-full bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 text-[10px] font-semibold">
                Healthy
              </span>
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
              Connectivity & ICT vs Reseller License
            </p>
          </div>
          <div className="mt-4 space-y-2">
            <div className="flex h-9 w-full rounded-xl overflow-hidden gap-1 text-[11px] font-bold text-white">
              <div className="bg-emerald-600 flex items-center justify-center w-[64%] rounded-l-xl">
                64% Core
              </div>
              <div className="bg-zinc-900 dark:bg-zinc-700 flex items-center justify-center w-[36%] rounded-r-xl">
                36% Lic
              </div>
            </div>
          </div>
        </BentoCard>

        {/* Card 3: Pepper-Style Deal Stages Donut */}
        <BentoCard className="p-5 flex flex-col justify-between">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Workspace Stages
          </div>
          <div className="mt-2 flex items-center gap-3">
            <div className="h-24 w-24 shrink-0 relative">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={stageDonut}
                    dataKey="value"
                    innerRadius={28}
                    outerRadius={42}
                    paddingAngle={3}
                    stroke="none"
                  >
                    {stageDonut.map((_, idx) => (
                      <Cell key={idx} fill={DONUT_COLORS[idx % DONUT_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: isDark ? "#1C1C1C" : "#FFFFFF",
                      borderColor: isDark ? "#2E2E2E" : "#E5E7EB",
                      borderRadius: "10px",
                      fontSize: "11px",
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-base font-bold tabular-nums">{projects.length}</span>
                <span className="text-[9px] text-zinc-400">Total</span>
              </div>
            </div>
            <div className="space-y-1.5 text-xs flex-1 min-w-0">
              {stageDonut.map((d, i) => (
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
              ))}
            </div>
          </div>
        </BentoCard>

        {/* Card 4: Pepper-Style Input Channels Donut */}
        <BentoCard className="p-5 flex flex-col justify-between">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Input Channels
          </div>
          <div className="mt-2 flex items-center gap-3">
            <div className="h-24 w-24 shrink-0 relative">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={typeDonut}
                    dataKey="value"
                    innerRadius={28}
                    outerRadius={42}
                    paddingAngle={3}
                    stroke="none"
                  >
                    {typeDonut.map((_, idx) => (
                      <Cell key={idx} fill={DONUT_COLORS[(idx + 1) % DONUT_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: isDark ? "#1C1C1C" : "#FFFFFF",
                      borderColor: isDark ? "#2E2E2E" : "#E5E7EB",
                      borderRadius: "10px",
                      fontSize: "11px",
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-base font-bold tabular-nums">{typeDonut.length}</span>
                <span className="text-[9px] text-zinc-400">Types</span>
              </div>
            </div>
            <div className="space-y-1.5 text-xs flex-1 min-w-0">
              {typeDonut.slice(0, 3).map((d, i) => (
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
              ))}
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

      {/* Empty State */}
      {filtered.length === 0 ? (
        <BentoCard className="p-14 flex flex-col items-center justify-center text-center">
          <div className="h-12 w-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center mb-4">
            <FolderKanban className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
          </div>
          <h3 className="text-base font-semibold">No projects found</h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 max-w-sm">
            Create your first KAK, TOR, or Email Scoping workspace to generate grounded solution blueprints and pitch decks.
          </p>
          <div className="mt-5">
            <TactileButton variant="emerald" onClick={onOpenNewProject}>
              <Plus className="h-4 w-4" /> New project
            </TactileButton>
          </div>
        </BentoCard>
      ) : layoutMode === "grid" ? (
        /* Supabase-Style Spacious Project Grid */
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
                    onDeleteProject(p.id);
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
        /* Pepper-Style Breathable Deals Table */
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
                          onDeleteProject(p.id);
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
