"use client";

import { useMemo, useState } from "react";
import {
  CheckCircle2,
  FileSpreadsheet,
  FileUp,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  clearCatalog,
  deleteCatalogItem,
  formatMoney,
  importCatalogSource,
  seedStarterCatalog,
  upsertCatalogItem,
} from "@/lib/api";
import { syncCatalogItemToSupabase } from "@/lib/supabase";
import type {
  AuthSession,
  BillingModel,
  ProductTreatment,
  ServiceCatalogItem,
} from "@/lib/types";
import { BentoCard, TactileButton } from "@/components/ui/MotionPrimitives";

interface RateCardCatalogViewProps {
  items: ServiceCatalogItem[];
  session: AuthSession | null;
  onRefresh: () => Promise<void>;
}

const TREATMENTS: ProductTreatment[] = [
  "Connectivity",
  "Cloud & DC",
  "ICT Service",
  "License Software",
  "Hardware / CPE",
];

const TREATMENT_BADGES: Record<ProductTreatment, string> = {
  Connectivity: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
  "Cloud & DC": "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800",
  "ICT Service": "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-800",
  "License Software": "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
  "Hardware / CPE": "bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700",
};

const EMPTY_SKU: ServiceCatalogItem = {
  service_id: "",
  name: "",
  name_id: "",
  category: "Connectivity",
  category_id: "Connectivity",
  treatment: "Connectivity",
  billing_model: "OTC+MRC",
  description: "",
  description_id: "",
  compliance: ["ISO 27001"],
  sla_uptime_pct: 99.9,
  unit: "Cabang / Bulan",
  unit_id: "Cabang / Bulan",
  default_qty: 1,
  monthly_opex_usd: 0,
  one_time_capex_usd: 0,
  annual_price_usd: 0,
  monthly_opex_idr: 0,
  one_time_capex_idr: 0,
  annual_price_idr: 0,
  delivery_cost_ratio: 0.55,
  keywords: [],
};

export function RateCardCatalogView({
  items,
  session,
  onRefresh,
}: RateCardCatalogViewProps) {
  const [filterTreatment, setFilterTreatment] = useState<string>("All");
  const [editModal, setEditModal] = useState<ServiceCatalogItem | null>(null);
  const [importModal, setImportModal] = useState(false);

  // Import state
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importText, setImportText] = useState("");
  const [previewItems, setPreviewItems] = useState<ServiceCatalogItem[]>([]);
  const [importing, setImporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (filterTreatment === "All") return items;
    return items.filter((i) => i.treatment === filterTreatment);
  }, [items, filterTreatment]);

  const handleSaveSku = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModal) return;
    setSaving(true);
    setError(null);
    try {
      const payload: ServiceCatalogItem = {
        ...editModal,
        service_id:
          editModal.service_id.trim() ||
          `SKU-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
        name_id: editModal.name_id.trim() || editModal.name.trim(),
        category: editModal.treatment,
        category_id: editModal.treatment,
        unit_id: editModal.unit_id.trim() || editModal.unit.trim(),
        monthly_opex_usd: Math.round((editModal.monthly_opex_idr / 16000) * 100) / 100,
        one_time_capex_usd: Math.round((editModal.one_time_capex_idr / 16000) * 100) / 100,
        annual_price_usd: Math.round((editModal.annual_price_idr / 16000) * 100) / 100,
      };
      await upsertCatalogItem(payload, session);
      if (session?.authType === "supabase") {
        void syncCatalogItemToSupabase(session.userId, payload);
      }
      setEditModal(null);
      setToast(`Saved SKU ${payload.service_id} (${payload.treatment}).`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save SKU");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (skuId: string) => {
    await deleteCatalogItem(skuId, session);
    setToast(`Removed ${skuId} from catalog.`);
    await onRefresh();
  };

  const handleParseImport = async () => {
    setImporting(true);
    setError(null);
    try {
      const parsed = await importCatalogSource(
        { file: importFile, pastedText: importText, autoSave: false },
        session
      );
      setPreviewItems(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Extraction failed");
    } finally {
      setImporting(false);
    }
  };

  const handleApproveImport = async () => {
    setSaving(true);
    try {
      for (const item of previewItems) {
        await upsertCatalogItem(item, session);
        if (session?.authType === "supabase") {
          void syncCatalogItemToSupabase(session.userId, item);
        }
      }
      setToast(`Imported ${previewItems.length} SKUs into your Product Catalog.`);
      setImportModal(false);
      setImportFile(null);
      setImportText("");
      setPreviewItems([]);
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-7">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Rate Card & Product Catalog
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            Separate commercial treatments across Connectivity, Cloud & DC, ICT Service, License Software, and Hardware. Import from Excel, CSV, PDF quotations, or edit manually.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <TactileButton
            variant="outline"
            onClick={() => {
              setImportModal(true);
              setPreviewItems([]);
              setError(null);
            }}
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            Import Pricelist / Quotation
          </TactileButton>
          <TactileButton
            variant="emerald"
            onClick={() => setEditModal({ ...EMPTY_SKU })}
          >
            <Plus className="h-4 w-4" /> Add Manual SKU
          </TactileButton>
        </div>
      </div>

      {toast && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4" /> {toast}
        </div>
      )}

      {/* 5 Commercial Treatment Filter Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
        <BentoCard
          interactive
          onClick={() => setFilterTreatment("All")}
          className={`p-4 ${
            filterTreatment === "All"
              ? "ring-2 ring-emerald-500 border-emerald-500"
              : ""
          }`}
        >
          <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
            All Treatments
          </div>
          <div className="text-2xl font-bold mt-1 tabular-nums">{items.length}</div>
          <div className="text-[10px] text-zinc-400 mt-0.5">Active SKUs</div>
        </BentoCard>

        {TREATMENTS.map((t) => {
          const subset = items.filter((i) => i.treatment === t);
          const avgMargin = subset.length
            ? (subset.reduce((a, b) => a + (1 - b.delivery_cost_ratio) * 100, 0) /
                subset.length)
            : 0;
          return (
            <BentoCard
              key={t}
              interactive
              onClick={() => setFilterTreatment(t)}
              className={`p-4 ${
                filterTreatment === t
                  ? "ring-2 ring-emerald-500 border-emerald-500"
                  : ""
              }`}
            >
              <div className="text-[11px] font-semibold truncate">{t}</div>
              <div className="text-2xl font-bold mt-1 tabular-nums">{subset.length}</div>
              <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono mt-0.5">
                Avg {avgMargin.toFixed(0)}% margin
              </div>
            </BentoCard>
          );
        })}
      </div>

      {/* Breathable Rate Card Table or Clean Private Empty State */}
      {items.length === 0 ? (
        <BentoCard className="p-14 flex flex-col items-center justify-center text-center">
          <div className="h-12 w-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 flex items-center justify-center mb-4">
            <FileSpreadsheet className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
          </div>
          <h3 className="text-base font-semibold">Your Private Product Catalog is Empty</h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 max-w-md">
            Start cleanly with your own pricelist (Excel/CSV), vendor quotation (PDF/DOCX), manual SKUs, or optionally load 8 starter templates.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <TactileButton
              variant="emerald"
              onClick={() => {
                setImportModal(true);
                setPreviewItems([]);
              }}
            >
              <FileSpreadsheet className="h-4 w-4" /> Import Pricelist / Quotation
            </TactileButton>
            <TactileButton variant="outline" onClick={() => setEditModal({ ...EMPTY_SKU })}>
              <Plus className="h-4 w-4" /> Add Manual SKU
            </TactileButton>
            <TactileButton
              variant="ghost"
              onClick={async () => {
                await seedStarterCatalog(session);
                setToast("Loaded 8 starter enterprise SKUs.");
                await onRefresh();
              }}
            >
              Load 8 Starter Templates
            </TactileButton>
          </div>
        </BentoCard>
      ) : (
      <BentoCard className="overflow-hidden">
        <div className="px-6 py-3 border-b border-zinc-100 dark:border-[#262626] flex items-center justify-between">
          <span className="text-xs font-medium text-zinc-500">
            Showing {filtered.length} of {items.length} SKUs
          </span>
          <button
            type="button"
            onClick={async () => {
              await clearCatalog(session);
              setToast("Cleared all SKUs from your catalog.");
              await onRefresh();
            }}
            className="text-[11px] text-zinc-400 hover:text-rose-500 transition cursor-pointer"
          >
            Clear all SKUs
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-200 dark:border-[#2A2A2A] bg-zinc-50/70 dark:bg-[#171717] text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              <tr>
                <th className="px-6 py-3.5 font-semibold">SKU & Product</th>
                <th className="px-4 py-3.5 font-semibold">Treatment</th>
                <th className="px-4 py-3.5 font-semibold">Billing</th>
                <th className="px-4 py-3.5 font-semibold">UoM / Qty</th>
                <th className="px-4 py-3.5 font-semibold text-right">OTC / CAPEX (Rp)</th>
                <th className="px-4 py-3.5 font-semibold text-right">MRC / ARC (Rp)</th>
                <th className="px-4 py-3.5 font-semibold text-right">Margin</th>
                <th className="px-6 py-3.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-[#262626]">
              {filtered.map((item) => {
                const marginPct = (1 - item.delivery_cost_ratio) * 100;
                const recurringVal =
                  item.billing_model === "ARC"
                    ? item.annual_price_idr
                    : item.monthly_opex_idr;
                return (
                  <tr
                    key={item.service_id}
                    className="hover:bg-zinc-50/70 dark:hover:bg-[#222222] transition-colors"
                  >
                    <td className="px-6 py-4">
                      <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        {item.name_id || item.name}
                      </div>
                      <div className="text-[11px] font-mono text-zinc-400 mt-0.5">
                        {item.service_id} · SLA {item.sla_uptime_pct}%
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                          TREATMENT_BADGES[item.treatment]
                        }`}
                      >
                        {item.treatment}
                      </span>
                    </td>
                    <td className="px-4 py-4 font-mono text-[11px] font-semibold">
                      {item.billing_model}
                    </td>
                    <td className="px-4 py-4 text-zinc-600 dark:text-zinc-300">
                      {item.unit_id || item.unit}{" "}
                      <span className="font-mono text-zinc-400">(x{item.default_qty})</span>
                    </td>
                    <td className="px-4 py-4 text-right font-mono tabular-nums">
                      {item.one_time_capex_idr > 0
                        ? formatMoney(item.one_time_capex_idr, "IDR", true)
                        : "—"}
                    </td>
                    <td className="px-4 py-4 text-right font-mono font-semibold tabular-nums">
                      {recurringVal > 0
                        ? `${formatMoney(recurringVal, "IDR", true)}${
                            item.billing_model === "ARC" ? "/thn" : "/bln"
                          }`
                        : "—"}
                    </td>
                    <td className="px-4 py-4 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {marginPct.toFixed(0)}%
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setEditModal({ ...item })}
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-white cursor-pointer"
                          title="Edit SKU"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(item.service_id)}
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 cursor-pointer"
                          title="Delete SKU"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </BentoCard>
      )}

      {/* Manual Add / Edit SKU Modal */}
      {editModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <form
            onSubmit={handleSaveSku}
            className="w-full max-w-xl rounded-2xl border border-zinc-200 dark:border-[#2E2E2E] bg-white dark:bg-[#1C1C1C] shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-zinc-200 dark:border-[#2A2A2A] flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {editModal.service_id ? `Edit SKU · ${editModal.service_id}` : "Add Manual Product SKU"}
              </h3>
              <button type="button" onClick={() => setEditModal(null)} className="text-zinc-400 hover:text-zinc-900 dark:hover:text-white cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block text-zinc-500 mb-1">SKU Code</label>
                <input
                  type="text"
                  value={editModal.service_id}
                  onChange={(e) => setEditModal({ ...editModal, service_id: e.target.value })}
                  placeholder="e.g. CONN-DIA-1G"
                  className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-transparent px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">Product / Service Name *</label>
                <input
                  type="text"
                  required
                  value={editModal.name}
                  onChange={(e) => setEditModal({ ...editModal, name: e.target.value, name_id: e.target.value })}
                  placeholder="e.g. Dedicated Internet 1 Gbps"
                  className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-transparent px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">Commercial Treatment</label>
                <select
                  value={editModal.treatment}
                  onChange={(e) => setEditModal({ ...editModal, treatment: e.target.value as ProductTreatment })}
                  className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-white dark:bg-[#1C1C1C] px-3 py-2"
                >
                  {TREATMENTS.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">Billing Model</label>
                <select
                  value={editModal.billing_model}
                  onChange={(e) => setEditModal({ ...editModal, billing_model: e.target.value as BillingModel })}
                  className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-white dark:bg-[#1C1C1C] px-3 py-2"
                >
                  <option value="OTC+MRC">OTC + MRC (Monthly)</option>
                  <option value="ARC">ARC (Annual License)</option>
                  <option value="One-Time">One-Time (CAPEX / Project)</option>
                  <option value="Man-Day">Man-Day (Professional Service)</option>
                </select>
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">UoM (Unit of Measure)</label>
                <input
                  type="text"
                  value={editModal.unit}
                  onChange={(e) => setEditModal({ ...editModal, unit: e.target.value, unit_id: e.target.value })}
                  placeholder="Link / Bulan, User / Tahun, Man-Day"
                  className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-transparent px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">Default Qty</label>
                <input
                  type="number"
                  min={1}
                  value={editModal.default_qty}
                  onChange={(e) => setEditModal({ ...editModal, default_qty: Math.max(1, Number(e.target.value)) })}
                  className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-transparent px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">OTC / One-Time Price (Rp)</label>
                <input
                  type="number"
                  min={0}
                  value={editModal.one_time_capex_idr}
                  onChange={(e) => setEditModal({ ...editModal, one_time_capex_idr: Number(e.target.value) })}
                  className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-transparent px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block text-zinc-500 mb-1">
                  {editModal.billing_model === "ARC" ? "ARC Annual Price (Rp/thn)" : "MRC Monthly Price (Rp/bln)"}
                </label>
                <input
                  type="number"
                  min={0}
                  value={editModal.billing_model === "ARC" ? editModal.annual_price_idr : editModal.monthly_opex_idr}
                  onChange={(e) =>
                    editModal.billing_model === "ARC"
                      ? setEditModal({ ...editModal, annual_price_idr: Number(e.target.value) })
                      : setEditModal({ ...editModal, monthly_opex_idr: Number(e.target.value) })
                  }
                  className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-transparent px-3 py-2 font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <div className="flex justify-between mb-1">
                  <span className="text-zinc-500">Target Gross Margin</span>
                  <span className="font-mono font-semibold text-emerald-600">
                    {((1 - editModal.delivery_cost_ratio) * 100).toFixed(0)}% (COGS {(editModal.delivery_cost_ratio * 100).toFixed(0)}%)
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={70}
                  value={Math.round((1 - editModal.delivery_cost_ratio) * 100)}
                  onChange={(e) => setEditModal({ ...editModal, delivery_cost_ratio: Number((1 - Number(e.target.value) / 100).toFixed(2)) })}
                  className="w-full accent-emerald-600"
                />
              </div>
            </div>
            <div className="px-6 py-4 border-t border-zinc-200 dark:border-[#2A2A2A] flex justify-end gap-2">
              <TactileButton type="button" variant="outline" onClick={() => setEditModal(null)}>
                Cancel
              </TactileButton>
              <TactileButton type="submit" variant="emerald" disabled={saving}>
                {saving ? "Saving..." : "Save SKU"}
              </TactileButton>
            </div>
          </form>
        </div>
      )}

      {/* Multi-Source Import Pricelist / Quotation Modal */}
      {importModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-2xl rounded-2xl border border-zinc-200 dark:border-[#2E2E2E] bg-white dark:bg-[#1C1C1C] shadow-2xl overflow-hidden max-h-[88vh] flex flex-col">
            <div className="px-6 py-4 border-b border-zinc-200 dark:border-[#2A2A2A] flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold">
                  Import Pricelist / Vendor Quotation
                </h3>
                <p className="text-[11px] text-zinc-500">
                  Upload Excel (.xlsx), CSV, PDF/DOCX quotation, or paste pricing lines directly. Auto-classifies Connectivity, Cloud & DC, ICT Service & License Software.
                </p>
              </div>
              <button type="button" onClick={() => setImportModal(false)} className="text-zinc-400 hover:text-zinc-900 dark:hover:text-white cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto flex-1">
              {error && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300">
                  {error}
                </div>
              )}

              <label className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-zinc-300 dark:border-[#333] hover:border-emerald-500 p-6 cursor-pointer transition bg-zinc-50/50 dark:bg-[#161616]">
                <FileUp className="h-6 w-6 text-emerald-600 mb-2" />
                <span className="text-xs font-semibold">
                  {importFile ? importFile.name : "Drop or select .xlsx, .csv, .pdf, or .docx quotation"}
                </span>
                <input
                  type="file"
                  accept=".xlsx,.csv,.pdf,.docx,.txt"
                  onChange={(e) => setImportFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </label>

              <div>
                <label className="block text-xs font-medium text-zinc-500 mb-1.5">
                  Or paste vendor quotation / pricelist text:
                </label>
                <textarea
                  rows={4}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder={"1. Metro Ethernet 1 Gbps - Rp 18.000.000 / link\n2. Lisensi Software Firewall Enterprise - Rp 85.000.000 / tahun\n3. Jasa Migrasi Core Cloud (15 Man-Day) - Rp 12.000.000 / man-day"}
                  className="w-full rounded-xl border border-zinc-200 dark:border-[#2E2E2E] bg-transparent p-3 text-xs font-mono focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex justify-end">
                <TactileButton
                  variant="dark"
                  disabled={importing || (!importFile && !importText.trim())}
                  onClick={handleParseImport}
                >
                  {importing ? "Extracting SKUs..." : "Extract & Preview Items"}
                </TactileButton>
              </div>

              {previewItems.length > 0 && (
                <div className="rounded-xl border border-zinc-200 dark:border-[#2E2E2E] overflow-hidden">
                  <div className="px-4 py-2 bg-zinc-50 dark:bg-[#161616] text-xs font-semibold">
                    Extracted Preview ({previewItems.length} items)
                  </div>
                  <div className="divide-y divide-zinc-100 dark:divide-[#262626] max-h-48 overflow-y-auto">
                    {previewItems.map((it) => (
                      <div key={it.service_id} className="px-4 py-2.5 flex items-center justify-between text-xs gap-3">
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{it.name}</div>
                          <div className="text-[10px] font-mono text-zinc-500">
                            {it.treatment} · {it.billing_model} · {it.unit} (x{it.default_qty})
                          </div>
                        </div>
                        <div className="font-mono font-bold text-emerald-600 shrink-0">
                          {formatMoney(
                            it.annual_price_idr || it.monthly_opex_idr || it.one_time_capex_idr,
                            "IDR",
                            true
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-zinc-200 dark:border-[#2A2A2A] flex justify-end gap-2">
              <TactileButton variant="outline" onClick={() => setImportModal(false)}>
                Close
              </TactileButton>
              <TactileButton
                variant="emerald"
                disabled={saving || previewItems.length === 0}
                onClick={handleApproveImport}
              >
                {saving ? "Saving..." : `Approve & Save (${previewItems.length})`}
              </TactileButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
