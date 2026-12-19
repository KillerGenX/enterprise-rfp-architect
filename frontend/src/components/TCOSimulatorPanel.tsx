"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Minus,
  Plus,
  RefreshCw,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatMoney, simulateTCO } from "@/lib/api";
import type { OutputLanguage, TCOBreakdown } from "@/lib/types";

interface TCOSimulatorPanelProps {
  initialTco: TCOBreakdown;
  outputLanguage: OutputLanguage;
  isDark: boolean;
  onTcoUpdated: (updated: TCOBreakdown) => void;
}

export function TCOSimulatorPanel({
  initialTco,
  outputLanguage,
  isDark,
  onTcoUpdated,
}: TCOSimulatorPanelProps) {
  const [tco, setTco] = useState<TCOBreakdown>(initialTco);
  const [quantities, setQuantities] = useState<Record<string, number>>(() =>
    Object.fromEntries(initialTco.line_items.map((l) => [l.service_id, l.quantity]))
  );
  const [discountPct, setDiscountPct] = useState(initialTco.discount_pct);
  const [contractMonths, setContractMonths] = useState(initialTco.contract_months);
  const [annualSavings, setAnnualSavings] = useState(
    Math.round(initialTco.estimated_annual_client_savings)
  );
  const [budgetCeiling, setBudgetCeiling] = useState<string>(
    initialTco.budget_ceiling ? String(Math.round(initialTco.budget_ceiling)) : ""
  );
  const [simulating, setSimulating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cur = tco.currency;
  const savingsMin = cur === "IDR" ? 500_000_000 : 50_000;
  const savingsMax = cur === "IDR" ? 20_000_000_000 : 1_200_000;
  const savingsStep = cur === "IDR" ? 250_000_000 : 10_000;

  const runSimulation = async (
    nextQuantities: Record<string, number>,
    nextDiscount: number,
    nextMonths: number,
    nextSavings: number,
    nextBudgetStr: string
  ) => {
    setSimulating(true);
    setError(null);
    try {
      const parsedBudget =
        nextBudgetStr.trim() === "" ? null : Math.max(0, Number(nextBudgetStr));
      const updated = await simulateTCO({
        items: Object.entries(nextQuantities).map(([service_id, quantity]) => ({
          service_id,
          quantity,
        })),
        currency: cur,
        output_language: outputLanguage,
        usd_to_idr_rate: tco.usd_to_idr_rate,
        contract_months: nextMonths,
        discount_pct: nextDiscount,
        estimated_annual_client_savings: nextSavings,
        budget_ceiling: Number.isNaN(parsedBudget) ? null : parsedBudget,
      });
      setTco(updated);
      onTcoUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to recalculate TCO");
    } finally {
      setSimulating(false);
    }
  };

  const adjustQty = (serviceId: string, delta: number) => {
    const next = {
      ...quantities,
      [serviceId]: Math.max(1, Math.min(250, (quantities[serviceId] || 1) + delta)),
    };
    setQuantities(next);
    void runSimulation(next, discountPct, contractMonths, annualSavings, budgetCeiling);
  };

  const scale = cur === "IDR" ? 1_000_000_000 : 1_000;
  const unitSuffix = cur === "IDR" ? "M Rp" : "k USD";
  const chartData = [
    {
      period: outputLanguage === "id" ? "Tahun 1" : "Year 1",
      Spend: Number((tco.year_1_cost / scale).toFixed(2)),
      Savings: Number((tco.estimated_annual_client_savings / scale).toFixed(2)),
    },
    {
      period: outputLanguage === "id" ? "Tahun 2" : "Year 2",
      Spend: Number((tco.year_2_cost / scale).toFixed(2)),
      Savings: Number((tco.estimated_annual_client_savings / scale).toFixed(2)),
    },
    {
      period: outputLanguage === "id" ? "Tahun 3" : "Year 3",
      Spend: Number((tco.year_3_cost / scale).toFixed(2)),
      Savings: Number((tco.estimated_annual_client_savings / scale).toFixed(2)),
    },
  ];

  return (
    <div className="space-y-5">
      {/* Executive Financial Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-stone-500 dark:text-zinc-400">
            Net TCO ({tco.contract_months}m · {cur})
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 dark:text-zinc-100 tabular-nums">
            {formatMoney(tco.net_contract_tco, cur, true)}
          </p>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-zinc-400 tabular-nums">
            CAPEX {formatMoney(tco.total_capex, cur, true)} ·{" "}
            {formatMoney(tco.total_monthly_opex, cur, true)}/mo
          </p>
        </div>

        <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-stone-500 dark:text-zinc-400">
            Provider Gross Margin
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-teal-700 dark:text-teal-400 tabular-nums">
            {tco.provider_gross_margin_pct.toFixed(1)}%
          </p>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-zinc-400 tabular-nums">
            {formatMoney(tco.provider_gross_margin, cur, true)} gross profit
          </p>
        </div>

        <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-stone-500 dark:text-zinc-400">
            Estimated Client ROI
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-stone-900 dark:text-zinc-100 tabular-nums">
            {tco.client_roi_pct.toFixed(1)}%
          </p>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-zinc-400 tabular-nums">
            Payback: {tco.payback_months ? `${tco.payback_months} mo` : "Beyond term"}
          </p>
        </div>

        <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] p-4">
          <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-stone-500 dark:text-zinc-400">
            <span>Budget Fit</span>
            {tco.within_budget === false ? (
              <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            )}
          </div>
          <p
            className={`mt-2 text-lg font-semibold ${
              tco.within_budget === false
                ? "text-amber-600 dark:text-amber-400"
                : "text-teal-700 dark:text-teal-400"
            }`}
          >
            {tco.budget_ceiling === null
              ? "No Ceiling"
              : tco.within_budget
              ? "Within Ceiling"
              : "Above Ceiling"}
          </p>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-zinc-400 tabular-nums">
            {tco.budget_variance !== null
              ? `Var: ${tco.budget_variance >= 0 ? "+" : ""}${formatMoney(
                  tco.budget_variance,
                  cur,
                  true
                )}`
              : "Set client cap below"}
          </p>
        </div>
      </div>

      {/* Deal Levers + Interactive Recharts BarChart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-700 dark:text-zinc-300">
              Commercial Levers ({cur})
            </h3>
            {simulating && (
              <span className="inline-flex items-center gap-1 text-[11px] text-teal-600 dark:text-teal-400">
                <RefreshCw className="h-3 w-3 animate-spin" /> Updating
              </span>
            )}
          </div>

          {error && (
            <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
          )}

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-stone-600 dark:text-zinc-400">Discount</span>
              <span className="font-semibold tabular-nums">
                {discountPct}% (-{formatMoney(tco.discount_amount, cur, true)})
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={30}
              step={1}
              value={discountPct}
              onChange={(e) => {
                const v = Number(e.target.value);
                setDiscountPct(v);
                void runSimulation(quantities, v, contractMonths, annualSavings, budgetCeiling);
              }}
              className="w-full accent-teal-600"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-stone-600 dark:text-zinc-400">Contract Term</span>
              <span className="font-semibold tabular-nums">{contractMonths} months</span>
            </div>
            <input
              type="range"
              min={12}
              max={60}
              step={12}
              value={contractMonths}
              onChange={(e) => {
                const v = Number(e.target.value);
                setContractMonths(v);
                void runSimulation(quantities, discountPct, v, annualSavings, budgetCeiling);
              }}
              className="w-full accent-teal-600"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-stone-600 dark:text-zinc-400">
                Est. Annual Client Savings
              </span>
              <span className="font-semibold tabular-nums">
                {formatMoney(annualSavings, cur, true)} / yr
              </span>
            </div>
            <input
              type="range"
              min={savingsMin}
              max={savingsMax}
              step={savingsStep}
              value={Math.min(savingsMax, Math.max(savingsMin, annualSavings))}
              onChange={(e) => {
                const v = Number(e.target.value);
                setAnnualSavings(v);
                void runSimulation(quantities, discountPct, contractMonths, v, budgetCeiling);
              }}
              className="w-full accent-teal-600"
            />
          </div>

          <div>
            <label className="block text-xs text-stone-600 dark:text-zinc-400 mb-1">
              Client Budget Ceiling ({cur})
            </label>
            <div className="flex gap-2">
              <input
                type="number"
                value={budgetCeiling}
                onChange={(e) => setBudgetCeiling(e.target.value)}
                placeholder={cur === "IDR" ? "12000000000" : "750000"}
                className="flex-1 rounded-lg border border-stone-200 dark:border-zinc-700 bg-stone-50 dark:bg-zinc-900 px-3 py-1.5 text-xs tabular-nums focus:outline-none focus:ring-1 focus:ring-teal-600"
              />
              <button
                type="button"
                onClick={() =>
                  void runSimulation(
                    quantities,
                    discountPct,
                    contractMonths,
                    annualSavings,
                    budgetCeiling
                  )
                }
                className="rounded-lg bg-stone-900 dark:bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 transition"
              >
                Apply
              </button>
            </div>
          </div>
        </div>

        {/* Recharts Cashflow vs Value Chart */}
        <div className="lg:col-span-7 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-700 dark:text-zinc-300">
                3-Year Cashflow vs Annual Value ({unitSuffix})
              </h3>
              <p className="text-[11px] text-stone-500 dark:text-zinc-400 mt-0.5">
                Teal: Client Annual Spend (CAPEX + OPEX) · Slate: Est. Annual Savings
              </p>
            </div>
            <span className="text-xs font-semibold tabular-nums text-teal-700 dark:text-teal-400">
              Net Value: {formatMoney(tco.contract_client_net_benefit, cur, true)}
            </span>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} barGap={6}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={isDark ? "#232833" : "#e7e5e0"}
                  vertical={false}
                />
                <XAxis
                  dataKey="period"
                  tick={{ fill: isDark ? "#9aa2b1" : "#525866", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: isDark ? "#9aa2b1" : "#525866", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: isDark ? "#12151B" : "#ffffff",
                    borderColor: isDark ? "#232833" : "#e7e5e0",
                    borderRadius: "10px",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="Spend" fill="#0d9488" radius={[5, 5, 0, 0]} />
                <Bar
                  dataKey="Savings"
                  fill={isDark ? "#475569" : "#94a3b8"}
                  radius={[5, 5, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Itemized BOM Table */}
      <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] overflow-hidden">
        <div className="px-4 py-3 border-b border-stone-200/80 dark:border-zinc-800 bg-stone-50/70 dark:bg-[#161A22]">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-600 dark:text-zinc-300">
            Itemized Bill of Materials & Unit Sizing
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-stone-200 dark:border-zinc-800 text-[11px] uppercase tracking-wider text-stone-500 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-2.5">Service SKU</th>
                <th className="px-4 py-2.5 text-center">Qty</th>
                <th className="px-4 py-2.5 text-right">One-Time CAPEX</th>
                <th className="px-4 py-2.5 text-right">Monthly OPEX</th>
                <th className="px-4 py-2.5 text-right">Term TCO</th>
                <th className="px-4 py-2.5 text-right">Margin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-zinc-800/80">
              {tco.line_items.map((item) => (
                <tr
                  key={item.service_id}
                  className="hover:bg-stone-50/60 dark:hover:bg-zinc-800/30"
                >
                  <td className="px-4 py-3">
                    <div className="font-medium text-stone-900 dark:text-zinc-100">
                      {item.name}
                    </div>
                    <div className="text-[11px] text-stone-500 dark:text-zinc-400">
                      <code className="font-mono">{item.service_id}</code> · {item.unit}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <div className="inline-flex items-center gap-1.5 rounded-md border border-stone-200 dark:border-zinc-700 bg-stone-50 dark:bg-zinc-900 px-1.5 py-0.5">
                      <button
                        type="button"
                        onClick={() => adjustQty(item.service_id, -1)}
                        className="p-0.5 text-stone-500 hover:text-stone-900 dark:hover:text-white"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-6 text-center font-semibold tabular-nums">
                        {quantities[item.service_id] ?? item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => adjustQty(item.service_id, 1)}
                        className="p-0.5 text-stone-500 hover:text-stone-900 dark:hover:text-white"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-stone-600 dark:text-zinc-300">
                    {formatMoney(item.one_time_capex, cur, true)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-stone-600 dark:text-zinc-300">
                    {formatMoney(item.monthly_opex, cur, true)}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">
                    {formatMoney(item.contract_tco, cur, true)}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                    {item.gross_margin_pct.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
