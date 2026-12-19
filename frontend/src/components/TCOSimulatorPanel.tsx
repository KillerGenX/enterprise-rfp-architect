"use client";

import { useState } from "react";
import { Minus, Plus, RefreshCw } from "lucide-react";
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
  const unitSuffix = cur === "IDR" ? "Miliar Rp" : "k USD";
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
    <div className="divide-y divide-[#E6E4DE] dark:divide-[#1D222B]">
      {/* Stripe-Style Continuous KPI Metric Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E6E4DE] dark:divide-[#1D222B]">
        <div className="px-6 py-4">
          <div className="text-[11px] font-medium text-[#5C6270] dark:text-[#8C95A6]">
            Net {tco.contract_months}m TCO ({cur})
          </div>
          <div className="mt-1 text-xl font-semibold tracking-tight tabular-nums">
            {formatMoney(tco.net_contract_tco, cur, true)}
          </div>
          <div className="mt-0.5 text-[11px] text-[#5C6270] dark:text-[#8C95A6] tabular-nums">
            CAPEX {formatMoney(tco.total_capex, cur, true)} · {formatMoney(tco.total_monthly_opex, cur, true)}/mo
          </div>
        </div>

        <div className="px-6 py-4">
          <div className="text-[11px] font-medium text-[#5C6270] dark:text-[#8C95A6]">
            Provider Gross Margin
          </div>
          <div className="mt-1 text-xl font-semibold tracking-tight text-teal-700 dark:text-teal-400 tabular-nums">
            {tco.provider_gross_margin_pct.toFixed(1)}%
          </div>
          <div className="mt-0.5 text-[11px] text-[#5C6270] dark:text-[#8C95A6] tabular-nums">
            {formatMoney(tco.provider_gross_margin, cur, true)} profit
          </div>
        </div>

        <div className="px-6 py-4">
          <div className="text-[11px] font-medium text-[#5C6270] dark:text-[#8C95A6]">
            Client 3-Year ROI
          </div>
          <div className="mt-1 text-xl font-semibold tracking-tight tabular-nums">
            {tco.client_roi_pct.toFixed(1)}%
          </div>
          <div className="mt-0.5 text-[11px] text-[#5C6270] dark:text-[#8C95A6] tabular-nums">
            Payback {tco.payback_months ? `${tco.payback_months} mo` : "> term"}
          </div>
        </div>

        <div className="px-6 py-4">
          <div className="text-[11px] font-medium text-[#5C6270] dark:text-[#8C95A6]">
            Budget Ceiling Fit
          </div>
          <div
            className={`mt-1 text-base font-semibold ${
              tco.within_budget === false
                ? "text-amber-600 dark:text-amber-400"
                : "text-teal-700 dark:text-teal-400"
            }`}
          >
            {tco.budget_ceiling === null
              ? "No cap set"
              : tco.within_budget
              ? "Within budget"
              : "Above ceiling"}
          </div>
          <div className="mt-0.5 text-[11px] text-[#5C6270] dark:text-[#8C95A6] tabular-nums">
            {tco.budget_variance !== null
              ? `${tco.budget_variance >= 0 ? "+" : ""}${formatMoney(tco.budget_variance, cur, true)}`
              : "Optional cap below"}
          </div>
        </div>
      </div>

      {/* Stripe-Style 2-Col Levers + Recharts Cashflow */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#E6E4DE] dark:divide-[#1D222B]">
        <div className="lg:col-span-5 px-6 py-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold">Deal Assumptions</h3>
            {simulating && (
              <span className="inline-flex items-center gap-1 text-[11px] text-teal-600 dark:text-teal-400">
                <RefreshCw className="h-3 w-3 animate-spin" /> Syncing
              </span>
            )}
          </div>

          <div className="space-y-3.5">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-[#5C6270] dark:text-[#8C95A6]">Discount</span>
                <span className="font-mono font-medium tabular-nums">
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
                className="w-full accent-teal-600 h-1.5"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-[#5C6270] dark:text-[#8C95A6]">Contract Term</span>
                <span className="font-mono font-medium tabular-nums">{contractMonths} mo</span>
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
                className="w-full accent-teal-600 h-1.5"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-[#5C6270] dark:text-[#8C95A6]">Annual Client Savings</span>
                <span className="font-mono font-medium tabular-nums">
                  {formatMoney(annualSavings, cur, true)}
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
                className="w-full accent-teal-600 h-1.5"
              />
            </div>

            <div>
              <label className="block text-xs text-[#5C6270] dark:text-[#8C95A6] mb-1">
                Client Budget Ceiling ({cur})
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  value={budgetCeiling}
                  onChange={(e) => setBudgetCeiling(e.target.value)}
                  className="flex-1 rounded-md border border-[#E6E4DE] dark:border-[#1D222B] bg-white dark:bg-[#090B0E] px-2.5 py-1.5 text-xs font-mono tabular-nums focus:outline-none focus:border-teal-600"
                />
                <button
                  type="button"
                  onClick={() =>
                    void runSimulation(quantities, discountPct, contractMonths, annualSavings, budgetCeiling)
                  }
                  className="rounded-md border border-[#E6E4DE] dark:border-[#1D222B] px-3 py-1.5 text-xs font-medium hover:bg-stone-100 dark:hover:bg-zinc-800 transition"
                >
                  Apply
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 px-6 py-5 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-xs font-semibold">
                Cashflow vs Value Projection ({unitSuffix})
              </h3>
              <p className="text-[11px] text-[#5C6270] dark:text-[#8C95A6]">
                Annual client outlay (Teal) vs estimated operational savings (Slate)
              </p>
            </div>
            <span className="font-mono text-xs font-medium text-teal-700 dark:text-teal-400">
              Net Benefit: {formatMoney(tco.contract_client_net_benefit, cur, true)}
            </span>
          </div>

          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} barGap={8}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={isDark ? "#1D222B" : "#E6E4DE"}
                  vertical={false}
                />
                <XAxis
                  dataKey="period"
                  tick={{ fill: isDark ? "#8C95A6" : "#5C6270", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: isDark ? "#8C95A6" : "#5C6270", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: isDark ? "#0E1116" : "#FFFFFF",
                    borderColor: isDark ? "#1D222B" : "#E6E4DE",
                    borderRadius: "8px",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="Spend" fill="#0D9488" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Savings" fill={isDark ? "#3F4756" : "#CBD5E1"} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Stripe-Style Flat BOM Ledger Table */}
      <div className="overflow-x-auto">
        <div className="px-6 py-3 flex items-center justify-between border-b border-[#E6E4DE] dark:border-[#1D222B]">
          <h3 className="text-xs font-semibold">Bill of Materials Ledger</h3>
          <span className="text-[11px] text-[#5C6270] dark:text-[#8C95A6]">
            Adjust quantities to simulate sizing
          </span>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#E6E4DE] dark:border-[#1D222B] text-[11px] text-[#5C6270] dark:text-[#8C95A6]">
            <tr>
              <th className="px-6 py-2.5 font-medium">Service SKU</th>
              <th className="px-4 py-2.5 font-medium text-center">Qty</th>
              <th className="px-4 py-2.5 font-medium text-right">CAPEX</th>
              <th className="px-4 py-2.5 font-medium text-right">Monthly OPEX</th>
              <th className="px-4 py-2.5 font-medium text-right">Term TCO</th>
              <th className="px-6 py-2.5 font-medium text-right">Margin</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E6E4DE]/70 dark:divide-[#1D222B]/80">
            {tco.line_items.map((item) => (
              <tr key={item.service_id} className="hover:bg-stone-50/70 dark:hover:bg-white/[0.02]">
                <td className="px-6 py-3">
                  <div className="font-medium">{item.name}</div>
                  <div className="text-[11px] font-mono text-[#5C6270] dark:text-[#8C95A6]">
                    {item.service_id} · {item.unit}
                  </div>
                </td>
                <td className="px-4 py-3 text-center">
                  <div className="inline-flex items-center gap-1 rounded border border-[#E6E4DE] dark:border-[#1D222B] px-1 py-0.5">
                    <button
                      type="button"
                      onClick={() => adjustQty(item.service_id, -1)}
                      className="p-0.5 text-[#5C6270] hover:text-[#111315] dark:hover:text-white"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="w-6 text-center font-mono font-medium tabular-nums">
                      {quantities[item.service_id] ?? item.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => adjustQty(item.service_id, 1)}
                      className="p-0.5 text-[#5C6270] hover:text-[#111315] dark:hover:text-white"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-[#5C6270] dark:text-[#8C95A6]">
                  {formatMoney(item.one_time_capex, cur, true)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-[#5C6270] dark:text-[#8C95A6]">
                  {formatMoney(item.monthly_opex, cur, true)}
                </td>
                <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                  {formatMoney(item.contract_tco, cur, true)}
                </td>
                <td className="px-6 py-3 text-right font-mono font-medium tabular-nums text-teal-700 dark:text-teal-400">
                  {item.gross_margin_pct.toFixed(1)}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
