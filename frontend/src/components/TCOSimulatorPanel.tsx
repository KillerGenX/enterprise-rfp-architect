"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  DollarSign,
  Minus,
  Plus,
  RefreshCw,
  TrendingUp,
} from "lucide-react";
import { simulateTCO } from "@/lib/api";
import type { TCOBreakdown } from "@/lib/types";

interface TCOSimulatorPanelProps {
  initialTco: TCOBreakdown;
  onTcoUpdated: (updated: TCOBreakdown) => void;
}

const fmtUsd = (val: number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(val);

export function TCOSimulatorPanel({
  initialTco,
  onTcoUpdated,
}: TCOSimulatorPanelProps) {
  const [tco, setTco] = useState<TCOBreakdown>(initialTco);
  const [quantities, setQuantities] = useState<Record<string, number>>(() =>
    Object.fromEntries(initialTco.line_items.map((l) => [l.service_id, l.quantity]))
  );
  const [discountPct, setDiscountPct] = useState(initialTco.discount_pct);
  const [contractMonths, setContractMonths] = useState(initialTco.contract_months);
  const [annualSavings, setAnnualSavings] = useState(
    Math.round(initialTco.estimated_annual_client_savings_usd)
  );
  const [budgetCeiling, setBudgetCeiling] = useState<string>(
    initialTco.budget_ceiling_usd ? String(Math.round(initialTco.budget_ceiling_usd)) : ""
  );
  const [simulating, setSimulating] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        contract_months: nextMonths,
        discount_pct: nextDiscount,
        estimated_annual_client_savings_usd: nextSavings,
        budget_ceiling_usd: Number.isNaN(parsedBudget) ? null : parsedBudget,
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

  const maxYearly = Math.max(
    1,
    tco.year_1_cost_usd,
    tco.year_2_cost_usd,
    tco.year_3_cost_usd
  );

  return (
    <div className="space-y-6">
      {/* Executive Financial KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Net {tco.contract_months}m Client TCO</span>
            <DollarSign className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {fmtUsd(tco.net_three_year_tco_usd)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            CAPEX {fmtUsd(tco.total_capex_usd)} + {fmtUsd(tco.total_monthly_opex_usd)}/mo
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Provider Gross Margin</span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-emerald-700 tabular-nums">
            {tco.provider_gross_margin_pct.toFixed(1)}%
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {fmtUsd(tco.provider_gross_margin_usd)} gross profit
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Client 3-Year ROI</span>
            <TrendingUp className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-indigo-700 tabular-nums">
            {tco.client_roi_pct.toFixed(1)}%
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            Payback:{" "}
            {tco.payback_months ? `${tco.payback_months} months` : "Beyond term"}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Budget Fit Status</span>
            {tco.within_budget === false ? (
              <AlertTriangle className="h-4 w-4 text-amber-600" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            )}
          </div>
          {tco.budget_ceiling_usd !== null ? (
            <>
              <p
                className={`mt-2 text-lg font-bold ${
                  tco.within_budget ? "text-emerald-700" : "text-amber-700"
                }`}
              >
                {tco.within_budget ? "Within Ceiling" : "Exceeds Ceiling"}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                Variance: {tco.budget_variance_usd !== null && tco.budget_variance_usd >= 0 ? "+" : ""}
                {tco.budget_variance_usd !== null ? fmtUsd(tco.budget_variance_usd) : "-"}
              </p>
            </>
          ) : (
            <>
              <p className="mt-2 text-lg font-bold text-slate-700">No Cap Set</p>
              <p className="mt-1 text-xs text-slate-500">
                Enter a ceiling below to test fit
              </p>
            </>
          )}
        </div>
      </div>

      {/* Interactive Commercial Sliders + Year 1-3 Cashflow */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Interactive Deal Levers
            </h3>
            {simulating && (
              <span className="inline-flex items-center gap-1 text-xs text-indigo-600">
                <RefreshCw className="h-3 w-3 animate-spin" /> Recalculating...
              </span>
            )}
          </div>

          {error && (
            <p className="text-xs text-rose-600 bg-rose-50 px-3 py-2 rounded-lg">
              {error}
            </p>
          )}

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-600 font-medium">Commercial Discount</span>
              <span className="font-semibold text-slate-900 tabular-nums">
                {discountPct.toFixed(0)}% (-{fmtUsd(tco.discount_amount_usd)})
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
              className="w-full accent-indigo-600"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-600 font-medium">Contract Term</span>
              <span className="font-semibold text-slate-900 tabular-nums">
                {contractMonths} months
              </span>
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
              className="w-full accent-indigo-600"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-600 font-medium">
                Estimated Annual Client Savings
              </span>
              <span className="font-semibold text-slate-900 tabular-nums">
                {fmtUsd(annualSavings)} / yr
              </span>
            </div>
            <input
              type="range"
              min={50000}
              max={1000000}
              step={10000}
              value={annualSavings}
              onChange={(e) => {
                const v = Number(e.target.value);
                setAnnualSavings(v);
                void runSimulation(quantities, discountPct, contractMonths, v, budgetCeiling);
              }}
              className="w-full accent-indigo-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Client Budget Ceiling (USD)
            </label>
            <div className="flex gap-2">
              <input
                type="number"
                value={budgetCeiling}
                placeholder="e.g. 750000"
                onChange={(e) => setBudgetCeiling(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 tabular-nums"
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
                className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 transition"
              >
                Apply
              </button>
            </div>
          </div>
        </div>

        {/* Yearly Cashflow Distribution */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Projected Client Cashflow (Year 1 – Year 3)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Year 1 includes one-time implementation CAPEX + 12 months OPEX (net of discount).
            </p>
          </div>

          <div className="mt-6 space-y-4">
            {[
              { label: "Year 1 (CAPEX + OPEX)", amount: tco.year_1_cost_usd, color: "bg-indigo-600" },
              { label: "Year 2 (Recurring OPEX)", amount: tco.year_2_cost_usd, color: "bg-indigo-500" },
              { label: "Year 3 (Recurring OPEX)", amount: tco.year_3_cost_usd, color: "bg-indigo-400" },
            ].map((row) => (
              <div key={row.label}>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-slate-700">{row.label}</span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {fmtUsd(row.amount)}
                  </span>
                </div>
                <div className="h-3 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${row.color} transition-all duration-300`}
                    style={{ width: `${Math.min(100, (row.amount / maxYearly) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-slate-500">3-Year Client Net Value Benefit</span>
            <span
              className={`font-bold tabular-nums ${
                tco.three_year_client_net_benefit_usd >= 0
                  ? "text-emerald-700"
                  : "text-rose-600"
              }`}
            >
              {tco.three_year_client_net_benefit_usd >= 0 ? "+" : ""}
              {fmtUsd(tco.three_year_client_net_benefit_usd)}
            </span>
          </div>
        </div>
      </div>

      {/* Itemized Bill of Materials with Live Quantity Steppers */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/70">
          <h3 className="text-sm font-semibold text-slate-900">
            Itemized Bill of Materials & Unit Sizing
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500 uppercase tracking-wider bg-slate-50/40">
              <tr>
                <th className="px-4 py-3">Service SKU</th>
                <th className="px-4 py-3 text-center">Units</th>
                <th className="px-4 py-3 text-right">One-Time CAPEX</th>
                <th className="px-4 py-3 text-right">Monthly OPEX</th>
                <th className="px-4 py-3 text-right">Term Gross TCO</th>
                <th className="px-4 py-3 text-right">SKU Margin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tco.line_items.map((item) => (
                <tr key={item.service_id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{item.name}</div>
                    <div className="text-slate-500">
                      <code className="text-[11px] bg-slate-100 px-1.5 py-0.5 rounded">
                        {item.service_id}
                      </code>{" "}
                      · {item.unit}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-1.5 py-1">
                      <button
                        type="button"
                        onClick={() => adjustQty(item.service_id, -1)}
                        className="p-0.5 text-slate-600 hover:text-slate-900"
                        aria-label={`Decrease quantity for ${item.service_id}`}
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-7 text-center font-semibold text-slate-900 tabular-nums">
                        {quantities[item.service_id] ?? item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => adjustQty(item.service_id, 1)}
                        className="p-0.5 text-slate-600 hover:text-slate-900"
                        aria-label={`Increase quantity for ${item.service_id}`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                    {fmtUsd(item.one_time_capex_usd)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                    {fmtUsd(item.monthly_opex_usd)}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                    {fmtUsd(item.three_year_tco_usd)}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums text-emerald-700">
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
