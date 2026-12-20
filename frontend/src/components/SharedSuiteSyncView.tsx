"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  RefreshCw,
  Save,
  Upload,
  Plus,
  Trash2,
  Loader2,
  FileText,
  Building2,
  Sparkles,
  Check,
  Copy,
  AlertCircle,
  Search,
  ClipboardPaste,
  BookOpen,
  Package,
  Brain,
  X,
  ArrowRight,
  Table2,
  FileUp,
  ChevronDown,
  Palette,
  Image as ImageIcon,
  Presentation,
  Pin,
  PinOff,
  ShieldCheck,
  MessageSquareQuote,
  Tag,
} from "lucide-react";
import type {
  CurrencyCode,
  EvidenceCitation,
  LearnedMemoryItem,
  SellerCompanyProfile,
  SuiteSyncData,
} from "@/lib/types";
import { api, formatMoney } from "@/lib/api";
import {
  FocusStage,
  SegmentedControl,
  FOCUS_EASE,
} from "@/components/ui/MotionPrimitives";

interface SharedSuiteSyncViewProps {
  syncData: SuiteSyncData | null;
  loading: boolean;
  token: string | null;
  isDemo?: boolean;
  hasByokKey?: boolean;
  onOpenVault?: () => void;
  onRefresh: () => void;
  notify: (type: "success" | "error" | "info", msg: string) => void;
}

interface SuggestedSku {
  service_id: string;
  name: string;
  treatment: string;
  billing_model: string;
  uom: string;
  otc_idr: number;
  mrc_idr: number;
  margin_pct: number;
  notes: string;
}

interface KbQaResponse {
  question: string;
  category: string;
  answer: string;
  citations: EvidenceCitation[];
  provider_used?: string;
}

type CompanyTab = "profile" | "kb" | "catalog" | "memory";
type CatalogMode = "table" | "import";
type MemoryFilter = "All" | "Pinned SOP" | "Edit-Diff" | "Win/Loss" | "Company" | "RFP";

const TREATMENT_OPTIONS = [
  "Connectivity",
  "Cloud & DC",
  "ICT Service",
  "License Software",
  "Hardware / CPE",
] as const;

const KB_CATEGORIES = [
  { value: "general", label: "General" },
  { value: "Company Profile", label: "Company Profile" },
  { value: "Product Spec & SLA", label: "Product Spec & SLA" },
  { value: "Sertifikat ISO/TKDN", label: "Sertifikat ISO/TKDN" },
  { value: "Case Study", label: "Case Study" },
  { value: "Legal", label: "Legal" },
] as const;

const MEMORY_FILTERS: MemoryFilter[] = [
  "All",
  "Pinned SOP",
  "Edit-Diff",
  "Win/Loss",
  "Company",
  "RFP",
];

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000").replace(
  /\/$/,
  ""
);

function authHeaders(token: string | null, isJson = true): HeadersInit {
  const h: Record<string, string> = {};
  if (isJson) h["Content-Type"] = "application/json";
  if (token) h["Authorization"] = `Bearer ${token}`;
  return h;
}

async function invokeUploadCompanyDocs(
  files: File[],
  token: string | null,
  category: string
): Promise<{ added: unknown[]; kb_count: number }> {
  const apiAny = api as unknown as {
    uploadCompanyDocs?: (
      f: File[],
      t?: string | null,
      cat?: string
    ) => Promise<{ added: unknown[]; kb_count: number }>;
  };
  if (typeof apiAny.uploadCompanyDocs === "function" && apiAny.uploadCompanyDocs.length >= 3) {
    return apiAny.uploadCompanyDocs(files, token, category);
  }
  const fd = new FormData();
  files.forEach((f) => fd.append("files", f));
  fd.append("category", category || "general");
  const res = await fetch(`${API_BASE}/api/v1/company/documents`, {
    method: "POST",
    headers: authHeaders(token, false),
    body: fd,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
    throw new Error(err.detail || "Document upload failed");
  }
  return res.json();
}

async function invokeUploadCompanyTemplate(
  file: File,
  token: string | null
): Promise<{ seller_profile: SellerCompanyProfile; template_filename: string }> {
  const apiAny = api as unknown as {
    uploadCompanyTemplate?: (
      f: File,
      t?: string | null
    ) => Promise<{ seller_profile: SellerCompanyProfile; template_filename: string }>;
  };
  if (typeof apiAny.uploadCompanyTemplate === "function") {
    return apiAny.uploadCompanyTemplate(file, token);
  }
  const fd = new FormData();
  fd.append("file", file);
  const res = await fetch(`${API_BASE}/api/v1/company/template`, {
    method: "POST",
    headers: authHeaders(token, false),
    body: fd,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
    throw new Error(err.detail || "Template upload failed");
  }
  return res.json();
}

async function invokeTestKbQa(
  payload: { question: string; category?: string },
  token: string | null
): Promise<KbQaResponse> {
  const apiAny = api as unknown as {
    testKbQa?: (
      p: { question: string; category?: string },
      t?: string | null
    ) => Promise<KbQaResponse>;
  };
  if (typeof apiAny.testKbQa === "function") {
    return apiAny.testKbQa(payload, token);
  }
  const res = await fetch(`${API_BASE}/api/v1/company/kb/qa`, {
    method: "POST",
    headers: authHeaders(token, true),
    body: JSON.stringify({
      question: payload.question,
      category: payload.category || "",
      top_k: 6,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
    throw new Error(err.detail || "RAG Q&A test failed");
  }
  return res.json();
}

async function invokePinMemory(
  memoryId: string,
  pinned: boolean,
  token: string | null
): Promise<{ memory: LearnedMemoryItem; pinned: boolean }> {
  const apiAny = api as unknown as {
    pinMemory?: (
      id: string,
      p: boolean,
      t?: string | null
    ) => Promise<{ memory: LearnedMemoryItem; pinned: boolean }>;
  };
  if (typeof apiAny.pinMemory === "function") {
    return apiAny.pinMemory(memoryId, pinned, token);
  }
  const res = await fetch(`${API_BASE}/api/v1/memory/${encodeURIComponent(memoryId)}/pin`, {
    method: "PUT",
    headers: authHeaders(token, true),
    body: JSON.stringify({ pinned }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
    throw new Error(err.detail || "Failed to update SOP pin");
  }
  return res.json();
}

const MIGRATION_SQL = `-- Run once in Supabase SQL Editor (enterprise-ai-suite)
create table if not exists public.seller_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  company_name text not null default '',
  business_unit text not null default '',
  payload_json jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.seller_profiles enable row level security;
drop policy if exists "Users manage own seller_profiles" on public.seller_profiles;
create policy "Users manage own seller_profiles"
  on public.seller_profiles for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.agent_memory (
  memory_id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  account_id text not null default '',
  company_name text not null default '',
  industry text not null default '',
  memory_type text not null default 'field_intel',
  summary text not null,
  detail_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.agent_memory enable row level security;
drop policy if exists "Users manage own agent_memory" on public.agent_memory;
create policy "Users manage own agent_memory"
  on public.agent_memory for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);`;

function syncStatusMeta(status?: string): { dot: string; label: string } {
  if (status === "supabase_live" || status === "local+supabase") {
    return { dot: "var(--status-ok)", label: "Synced to Supabase" };
  }
  if (status === "schema_missing") {
    return { dot: "var(--status-warn)", label: "Supabase SQL setup needed" };
  }
  if (status === "demo_sandbox") {
    return { dot: "var(--text-muted)", label: "Demo sandbox" };
  }
  return { dot: "var(--text-muted)", label: "Local database" };
}

function formatMemoryType(raw: string): string {
  const map: Record<string, string> = {
    edit_diff: "Edit-Diff",
    boq_correction: "Edit-Diff",
    win_loss: "Win/Loss",
    company_update: "Company",
    preference: "Company",
    rfp_document: "RFP",
    rfp_analysis: "RFP",
    field_intel: "RFP",
  };
  if (map[raw]) return map[raw];
  const cleaned = (raw || "note").replace(/_/g, " ").trim();
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function matchesMemoryFilter(m: LearnedMemoryItem, filter: MemoryFilter): boolean {
  if (filter === "All") return true;
  if (filter === "Pinned SOP") return Boolean(m.pinned);
  if (filter === "Edit-Diff") {
    return m.memory_type === "edit_diff" || m.memory_type === "boq_correction";
  }
  if (filter === "Win/Loss") return m.memory_type === "win_loss";
  if (filter === "Company") {
    return m.memory_type === "company_update" || m.memory_type === "preference";
  }
  if (filter === "RFP") {
    return (
      m.memory_type === "rfp_document" ||
      m.memory_type === "rfp_analysis" ||
      m.memory_type === "field_intel"
    );
  }
  return true;
}

function formatRelativeDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatSkuPrice(amount: number, currency?: CurrencyCode): string {
  const cur: CurrencyCode = currency === "USD" ? "USD" : "IDR";
  if (cur === "USD") {
    if (!Number.isFinite(amount) || amount <= 0) return "USD 0";
    if (amount >= 1_000_000) return `USD ${(amount / 1_000_000).toFixed(2)}M`;
    if (amount >= 1_000) return `USD ${(amount / 1_000).toFixed(1)}K`;
    return `USD ${Math.round(amount).toLocaleString("en-US")}`;
  }
  return formatMoney(amount, "IDR");
}

function isValidHexColor(val: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(val.trim());
}

/** Custom appearance-none select with crisp 12px Lucide ChevronDown */
function ExecutiveSelect({
  value,
  onChange,
  options,
  ariaLabel,
  className = "",
  selectClassName = "",
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<{ value: string; label: string }>;
  ariaLabel?: string;
  className?: string;
  selectClassName?: string;
  disabled?: boolean;
}) {
  return (
    <div className={`relative ${className}`}>
      <select
        aria-label={ariaLabel}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={`input-field w-full appearance-none pr-8 pl-3 text-[12.5px] cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${selectClassName}`}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--text-muted)]"
        strokeWidth={2}
      />
    </div>
  );
}

/** Clean interactive item list (no cramped scrolling textarea clipping lines) */
function EditableListField({
  label,
  helper,
  items,
  onChange,
  placeholder,
  addButtonLabel = "Add",
}: {
  label: string;
  helper?: string;
  items: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  addButtonLabel?: string;
}) {
  const [draft, setDraft] = useState("");

  const handleAdd = () => {
    const clean = draft.trim();
    if (!clean) return;
    if (items.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      setDraft("");
      return;
    }
    onChange([...items, clean]);
    setDraft("");
  };

  return (
    <div className="space-y-2.5">
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-[var(--text-secondary)]">
            {label}
          </span>
          <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
            {items.length}
          </span>
        </div>
        {helper && (
          <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">{helper}</p>
        )}
      </div>

      <div className="flex items-center gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleAdd();
            }
          }}
          placeholder={placeholder}
          className="input-field h-9 flex-1 px-3 text-[12.5px]"
        />
        <button
          type="button"
          onClick={handleAdd}
          disabled={!draft.trim()}
          className="btn-secondary inline-flex h-9 shrink-0 items-center gap-1 rounded-[9px] px-3 text-[12px] font-medium cursor-pointer disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          {addButtonLabel}
        </button>
      </div>

      {items.length === 0 ? (
        <div className="rounded-[10px] bg-[var(--bg-subtle)]/45 px-3 py-2.5 text-[12px] text-[var(--text-muted)]">
          No items added yet.
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-hairline)] rounded-[10px] bg-[var(--bg-subtle)]/40 px-3">
          {items.map((item, idx) => (
            <div
              key={`${item}-${idx}`}
              className="flex items-start justify-between gap-2.5 py-2 text-[12.5px]"
            >
              <span className="min-w-0 leading-snug text-[var(--text-primary)]">
                {item}
              </span>
              <button
                type="button"
                aria-label={`Remove ${item}`}
                onClick={() => onChange(items.filter((_, i) => i !== idx))}
                className="mt-0.5 shrink-0 rounded-[6px] p-0.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function SharedSuiteSyncView({
  syncData,
  loading,
  token,
  isDemo = false,
  hasByokKey = false,
  onOpenVault,
  onRefresh,
  notify,
}: SharedSuiteSyncViewProps) {
  const [tab, setTab] = useState<CompanyTab>("profile");
  const [catalogMode, setCatalogMode] = useState<CatalogMode>("table");
  const [treatmentFilter, setTreatmentFilter] = useState<string>("All");
  const [memoryFilter, setMemoryFilter] = useState<MemoryFilter>("All");

  // Smart Auto-Research state
  const [researchQuery, setResearchQuery] = useState("");
  const [researchWebsite, setResearchWebsite] = useState("");
  const [researching, setResearching] = useState(false);
  const [researchExpanded, setResearchExpanded] = useState(false);
  const [suggestedSkus, setSuggestedSkus] = useState<SuggestedSku[]>([]);
  const [selectedSkuIds, setSelectedSkuIds] = useState<Record<string, boolean>>({});
  const [addingSuggested, setAddingSuggested] = useState(false);
  const [showSql, setShowSql] = useState(false);

  // Editable Profile Form
  const [companyName, setCompanyName] = useState("");
  const [businessUnit, setBusinessUnit] = useState("");
  const [tagline, setTagline] = useState("");
  const [presenterTeam, setPresenterTeam] = useState("Tim Enterprise Solution");
  const [certifications, setCertifications] = useState("");
  const [coreOfferings, setCoreOfferings] = useState<string[]>([]);
  const [keyDifferentiators, setKeyDifferentiators] = useState<string[]>([]);
  const [proofPoints, setProofPoints] = useState<string[]>([]);
  const [proofDraft, setProofDraft] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  // Brand Kit state
  const [brandColor, setBrandColor] = useState("#059669");
  const [brandLogoDataUrl, setBrandLogoDataUrl] = useState("");
  const [templateFilename, setTemplateFilename] = useState("");
  const [uploadingTemplate, setUploadingTemplate] = useState(false);

  // Manual SKU drawer/panel
  const [skuOpen, setSkuOpen] = useState(false);
  const [skuName, setSkuName] = useState("");
  const [skuTreatment, setSkuTreatment] = useState<string>("Connectivity");
  const [skuBilling, setSkuBilling] = useState("OTC+MRC");
  const [skuCurrency, setSkuCurrency] = useState<CurrencyCode>("IDR");
  const [skuUom, setSkuUom] = useState("Site / Bulan");
  const [skuOtc, setSkuOtc] = useState("0");
  const [skuMrc, setSkuMrc] = useState("0");
  const [skuFloorMargin, setSkuFloorMargin] = useState("18");
  const [savingSku, setSavingSku] = useState(false);

  // KB upload + category state
  const [uploadCategory, setUploadCategory] = useState<string>("general");
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [isDraggingDoc, setIsDraggingDoc] = useState(false);

  // AI Quotation Importer
  const [extractingCatalog, setExtractingCatalog] = useState(false);
  const [isDraggingCatalog, setIsDraggingCatalog] = useState(false);
  const [pasteQuoteText, setPasteQuoteText] = useState("");
  const [extractedPreview, setExtractedPreview] = useState<{
    summary: string;
    source_name: string;
    model_used: string;
    items: Array<SuggestedSku & { checked: boolean }>;
  } | null>(null);
  const [savingExtracted, setSavingExtracted] = useState(false);

  // RAG Grounding Q&A Playground
  const [qaQuestion, setQaQuestion] = useState("");
  const [qaCategory, setQaCategory] = useState("");
  const [qaLoading, setQaLoading] = useState(false);
  const [qaResult, setQaResult] = useState<KbQaResponse | null>(null);

  // Pinning state
  const [pinningId, setPinningId] = useState<string | null>(null);

  const docInputRef = useRef<HTMLInputElement>(null);
  const anyCatalogInputRef = useRef<HTMLInputElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const templateInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const p = syncData?.seller_profile;
    if (!p) return;
    setCompanyName(p.company_name || "");
    setBusinessUnit(p.business_unit || "");
    setTagline(p.tagline || "");
    setPresenterTeam(p.presenter_team || "Tim Enterprise Solution");
    setCertifications(p.certifications_sla || "");
    setCoreOfferings(Array.isArray(p.core_offerings) ? p.core_offerings : []);
    setKeyDifferentiators(Array.isArray(p.key_differentiators) ? p.key_differentiators : []);
    setProofPoints(Array.isArray(p.proof_points) ? p.proof_points : []);
    setBrandColor(p.brand_color && isValidHexColor(p.brand_color) ? p.brand_color : "#059669");
    setBrandLogoDataUrl(p.brand_logo_data_url || "");
    setTemplateFilename(p.corporate_template_filename || "");
  }, [syncData?.seller_profile]);

  const savedCompanyFilled = Boolean((syncData?.seller_profile?.company_name || "").trim());
  const showResearchPanel = !savedCompanyFilled || researchExpanded || suggestedSkus.length > 0;

  const buildProfilePayload = (
    overrides?: Partial<SellerCompanyProfile>
  ): SellerCompanyProfile => ({
    company_name: companyName.trim(),
    business_unit: businessUnit.trim(),
    tagline: tagline.trim(),
    presenter_team: presenterTeam.trim() || "Tim Enterprise Solution",
    certifications_sla: certifications.trim(),
    core_offerings: coreOfferings.map((x) => x.trim()).filter(Boolean),
    key_differentiators: keyDifferentiators.map((x) => x.trim()).filter(Boolean),
    proof_points: proofPoints.map((x) => x.trim()).filter(Boolean),
    brand_color: isValidHexColor(brandColor) ? brandColor.trim() : "#059669",
    brand_logo_data_url: brandLogoDataUrl,
    corporate_template_filename: templateFilename,
    ...overrides,
  });

  const handleAutoResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = (researchQuery || companyName).trim();
    if (!name) return;
    setResearching(true);
    try {
      const res = await api.autoResearchCompany(
        { company_name: name, website_url: researchWebsite.trim() },
        token
      );
      const p = res.seller_profile;
      const nextOfferings = p.core_offerings || [];
      const nextDiffs = p.key_differentiators || [];
      const nextProofs = p.proof_points || proofPoints;

      setCompanyName(p.company_name || name);
      setBusinessUnit(p.business_unit || "");
      setTagline(p.tagline || "");
      setPresenterTeam(p.presenter_team || "Tim Enterprise Solution");
      setCertifications(p.certifications_sla || "");
      setCoreOfferings(nextOfferings);
      setKeyDifferentiators(nextDiffs);
      setProofPoints(nextProofs);

      const skus = res.suggested_catalog || [];
      setSuggestedSkus(skus);
      const sel: Record<string, boolean> = {};
      skus.forEach((s) => {
        sel[s.service_id] = true;
      });
      setSelectedSkuIds(sel);

      const savedRes = await api.saveCompanyProfile(
        buildProfilePayload({
          company_name: p.company_name || name,
          business_unit: p.business_unit || "",
          tagline: p.tagline || "",
          presenter_team: p.presenter_team || "Tim Enterprise Solution",
          certifications_sla: p.certifications_sla || "",
          core_offerings: nextOfferings,
          key_differentiators: nextDiffs,
          proof_points: nextProofs,
        }),
        token
      );
      onRefresh();
      notify(
        "success",
        `AI researched ${p.company_name || name} (${res.model_used}) & saved profile (${savedRes.profile_sync_status}). Review ${skus.length} suggested products below.`
      );
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "AI auto-research failed"
      );
    } finally {
      setResearching(false);
    }
  };

  const handleAddSelectedSuggested = async () => {
    const chosen = suggestedSkus.filter((s) => selectedSkuIds[s.service_id]);
    if (chosen.length === 0) return;
    setAddingSuggested(true);
    try {
      for (const s of chosen) {
        await api.addCompanyCatalogItem(
          {
            ...s,
            currency: "IDR",
            floor_margin_pct: 18,
          } as unknown as Record<string, unknown>,
          token
        );
      }
      setSuggestedSkus([]);
      onRefresh();
      notify(
        "success",
        `Added ${chosen.length} product(s) to your Supabase Product Catalog.`
      );
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "Failed to save suggested products"
      );
    } finally {
      setAddingSuggested(false);
    }
  };

  const handleSaveProfile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await api.saveCompanyProfile(buildProfilePayload(), token);
      onRefresh();
      notify(
        res.profile_sync_status === "schema_missing" ? "info" : "success",
        res.profile_sync_status === "supabase_live"
          ? "Company profile & Brand Kit saved to Supabase."
          : res.profile_sync_status === "schema_missing"
            ? "Saved locally. Run the short SQL snippet above once in Supabase SQL Editor to enable cloud table sync."
            : "Company profile & Brand Kit saved."
      );
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "Failed to save profile"
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAddProofPoint = () => {
    const clean = proofDraft.trim();
    if (!clean) return;
    if (proofPoints.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      setProofDraft("");
      return;
    }
    setProofPoints((prev) => [...prev, clean]);
    setProofDraft("");
  };

  const handleLogoFileChange = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|svg\+xml|webp)$/i.test(file.type)) {
      notify("error", "Please upload a PNG, JPG, SVG, or WebP logo image.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      notify("error", "Logo image must be 2 MB or smaller.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setBrandLogoDataUrl(reader.result);
        notify("info", "Logo loaded. Click Save profile or Save brand kit to persist.");
      }
    };
    reader.readAsDataURL(file);
    if (logoInputRef.current) logoInputRef.current.value = "";
  };

  const handleTemplateUpload = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pptx")) {
      notify("error", "Corporate master template must be a .pptx file.");
      return;
    }
    setUploadingTemplate(true);
    try {
      const res = await invokeUploadCompanyTemplate(file, token);
      setTemplateFilename(res.template_filename || file.name);
      onRefresh();
      notify(
        "success",
        `Uploaded corporate template: ${res.template_filename || file.name}`
      );
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "Corporate template upload failed"
      );
    } finally {
      setUploadingTemplate(false);
      if (templateInputRef.current) templateInputRef.current.value = "";
    }
  };

  const handleUploadDocs = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingDoc(true);
    try {
      const res = await invokeUploadCompanyDocs(
        Array.from(files),
        token,
        uploadCategory
      );
      onRefresh();
      notify(
        "success",
        `Indexed ${res.added.length} document(s) under "${uploadCategory}".`
      );
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "Document upload failed"
      );
    } finally {
      setUploadingDoc(false);
      if (docInputRef.current) docInputRef.current.value = "";
    }
  };

  const handleKbQa = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = qaQuestion.trim();
    if (q.length < 2) return;
    setQaLoading(true);
    try {
      const res = await invokeTestKbQa(
        { question: q, category: qaCategory },
        token
      );
      setQaResult(res);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "RAG Q&A failed");
    } finally {
      setQaLoading(false);
    }
  };

  const handleAddSku = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!skuName.trim()) return;
    setSavingSku(true);
    try {
      const generatedId = `SKU-${Date.now().toString(36).toUpperCase().slice(-6)}`;
      await api.addCompanyCatalogItem(
        {
          service_id: generatedId,
          name: skuName.trim(),
          treatment: skuTreatment,
          billing_model: skuBilling,
          currency: skuCurrency,
          uom: skuUom.trim() || "Unit / Bulan",
          otc_idr: Math.max(0, Number(skuOtc) || 0),
          mrc_idr: Math.max(0, Number(skuMrc) || 0),
          margin_pct: 35,
          floor_margin_pct: Math.min(90, Math.max(0, Number(skuFloorMargin) || 18)),
        },
        token
      );
      setSkuName("");
      setSkuOtc("0");
      setSkuMrc("0");
      setSkuFloorMargin("18");
      setSkuCurrency("IDR");
      setSkuOpen(false);
      setCatalogMode("table");
      onRefresh();
      notify("success", "Product added to catalog and synced.");
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "Failed to add product"
      );
    } finally {
      setSavingSku(false);
    }
  };

  const handleExtractCatalogFile = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setExtractingCatalog(true);
    try {
      const res = await api.extractCatalogFromFile(files[0], token);
      setExtractedPreview({
        summary: res.summary,
        source_name: res.source_name,
        model_used: res.model_used,
        items: (res.items || []).map((it) => ({ ...it, checked: true })),
      });
      setCatalogMode("import");
      notify(
        "success",
        `AI extracted ${res.items.length} product(s) from ${res.source_name}. Review and save below.`
      );
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "AI catalog extraction failed"
      );
    } finally {
      setExtractingCatalog(false);
      if (anyCatalogInputRef.current) anyCatalogInputRef.current.value = "";
    }
  };

  const handleExtractCatalogText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pasteQuoteText.trim().length < 10) return;
    setExtractingCatalog(true);
    try {
      const res = await api.extractCatalogFromText(
        pasteQuoteText.trim(),
        "Pasted Quotation",
        token
      );
      setExtractedPreview({
        summary: res.summary,
        source_name: res.source_name,
        model_used: res.model_used,
        items: (res.items || []).map((it) => ({ ...it, checked: true })),
      });
      setPasteQuoteText("");
      notify(
        "success",
        `AI extracted ${res.items.length} product(s) from pasted text.`
      );
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "AI text extraction failed"
      );
    } finally {
      setExtractingCatalog(false);
    }
  };

  const handleSaveExtractedCatalog = async () => {
    if (!extractedPreview) return;
    const chosen = extractedPreview.items.filter(
      (it) => it.checked && it.name.trim()
    );
    if (chosen.length === 0) return;
    setSavingExtracted(true);
    try {
      await api.saveCatalogBulk(
        chosen.map(({ checked: _c, ...rest }) => rest),
        token
      );
      setExtractedPreview(null);
      setCatalogMode("table");
      onRefresh();
      notify(
        "success",
        `Saved ${chosen.length} SKU(s) to your Supabase Product Catalog.`
      );
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "Failed to save catalog items"
      );
    } finally {
      setSavingExtracted(false);
    }
  };

  const handleTogglePin = async (m: LearnedMemoryItem) => {
    const nextPinned = !m.pinned;
    setPinningId(m.memory_id);
    try {
      await invokePinMemory(m.memory_id, nextPinned, token);
      onRefresh();
      notify(
        "success",
        nextPinned
          ? "Pinned to Active SOP Playbook. AI will strictly follow this rule."
          : "Unpinned from SOP Playbook."
      );
    } catch (err) {
      notify(
        "error",
        err instanceof Error ? err.message : "Failed to update pin status"
      );
    } finally {
      setPinningId(null);
    }
  };

  const syncMeta = syncStatusMeta(syncData?.profile_sync_status);
  const needsSqlMigration =
    !isDemo &&
    (syncData?.profile_sync_status === "schema_missing" ||
      syncData?.memory_sync_status === "schema_missing");

  const rateCard = syncData?.rate_card || [];
  const treatmentCounts = useMemo(() => {
    const counts: Record<string, number> = { All: rateCard.length };
    for (const t of TREATMENT_OPTIONS) counts[t] = 0;
    for (const sku of rateCard) {
      counts[sku.treatment] = (counts[sku.treatment] || 0) + 1;
    }
    return counts;
  }, [rateCard]);

  const filteredRateCard = useMemo(() => {
    if (treatmentFilter === "All") return rateCard;
    return rateCard.filter((sku) => sku.treatment === treatmentFilter);
  }, [rateCard, treatmentFilter]);

  const memories = syncData?.memories || [];
  const memoryFilterCounts = useMemo(() => {
    const counts: Record<MemoryFilter, number> = {
      All: memories.length,
      "Pinned SOP": 0,
      "Edit-Diff": 0,
      "Win/Loss": 0,
      Company: 0,
      RFP: 0,
    };
    for (const m of memories) {
      if (m.pinned) counts["Pinned SOP"] += 1;
      if (matchesMemoryFilter(m, "Edit-Diff")) counts["Edit-Diff"] += 1;
      if (matchesMemoryFilter(m, "Win/Loss")) counts["Win/Loss"] += 1;
      if (matchesMemoryFilter(m, "Company")) counts.Company += 1;
      if (matchesMemoryFilter(m, "RFP")) counts.RFP += 1;
    }
    return counts;
  }, [memories]);

  const filteredMemories = useMemo(
    () => memories.filter((m) => matchesMemoryFilter(m, memoryFilter)),
    [memories, memoryFilter]
  );

  const pinnedMemories = useMemo(
    () => filteredMemories.filter((m) => Boolean(m.pinned)),
    [filteredMemories]
  );
  const regularMemories = useMemo(
    () => filteredMemories.filter((m) => !m.pinned),
    [filteredMemories]
  );

  const selectedSuggestedCount = suggestedSkus.filter(
    (s) => selectedSkuIds[s.service_id]
  ).length;
  const allSuggestedSelected =
    suggestedSkus.length > 0 && selectedSuggestedCount === suggestedSkus.length;

  const selectedExtractedCount =
    extractedPreview?.items.filter((i) => i.checked).length ?? 0;

  const activeAccentPreview = isValidHexColor(brandColor) ? brandColor : "#059669";

  const renderMemoryRow = (m: LearnedMemoryItem, isPinnedHighlight = false) => {
    const isBusy = pinningId === m.memory_id;
    return (
      <div
        key={m.memory_id}
        className={`flex items-start justify-between gap-4 px-6 py-4 transition-colors ${
          isPinnedHighlight
            ? "hover:bg-[var(--accent-soft)]/70"
            : "hover:bg-[var(--bg-subtle)]/30"
        }`}
      >
        <div className="flex min-w-0 items-start gap-3">
          <span
            className="mt-1.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
            style={{
              backgroundColor: m.pinned ? "var(--accent-soft)" : "var(--bg-subtle)",
              color: m.pinned ? "var(--accent-strong)" : "var(--text-muted)",
            }}
          >
            {m.pinned ? (
              <Pin className="h-3 w-3" />
            ) : (
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]/80" />
            )}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px]">
              <span
                className="rounded-md px-2 py-0.5 font-medium"
                style={{
                  backgroundColor: m.pinned ? "var(--accent-soft)" : "var(--bg-subtle)",
                  color: m.pinned ? "var(--accent-strong)" : "var(--text-secondary)",
                }}
              >
                {formatMemoryType(m.memory_type)}
              </span>
              {m.pinned && (
                <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-strong)]">
                  <ShieldCheck className="h-3 w-3" />
                  SOP Rule
                </span>
              )}
              {m.company_name && (
                <span className="font-medium text-[var(--text-primary)]">
                  {m.company_name}
                </span>
              )}
              {m.industry && (
                <span className="text-[var(--text-muted)]">{m.industry}</span>
              )}
              {m.created_at && (
                <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                  {formatRelativeDate(m.created_at)}
                </span>
              )}
            </div>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
              {m.summary}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => handleTogglePin(m)}
            className={
              m.pinned
                ? "btn-secondary inline-flex h-8 items-center gap-1.5 rounded-[9px] px-2.5 text-[11.5px] font-medium cursor-pointer"
                : "inline-flex h-8 items-center gap-1.5 rounded-[9px] bg-[var(--bg-subtle)] px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--accent-strong)] cursor-pointer"
            }
          >
            {isBusy ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : m.pinned ? (
              <PinOff className="h-3 w-3" />
            ) : (
              <Pin className="h-3 w-3" />
            )}
            <span>{m.pinned ? "Unpin" : "Pin as SOP Rule"}</span>
          </button>
          <button
            type="button"
            aria-label="Delete memory entry"
            onClick={async () => {
              await api.deleteMemory(m.memory_id, token);
              onRefresh();
              notify("info", "Memory entry removed.");
            }}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] text-[var(--text-muted)] transition-colors hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)] cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[24px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
              My Company
            </h1>
            <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-muted)]">
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: syncMeta.dot }}
              />
              {syncMeta.label}
            </span>
          </div>
          <p className="mt-0.5 text-[13px] text-[var(--text-muted)]">
            Manage seller identity, brand kit, grounded knowledge base, product catalog, and active presales playbook.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="btn-secondary inline-flex h-9 items-center gap-1.5 rounded-[10px] px-3.5 text-[13px] font-medium cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Collapsible One-Time Supabase SQL Migration Helper */}
      {needsSqlMigration && (
        <div
          className="rounded-[14px] p-4 text-[12.5px]"
          style={{
            backgroundColor: "var(--status-warn-bg)",
            color: "var(--status-warn)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-medium">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>
                Create{" "}
                <code className="font-mono text-[12px]">seller_profiles</code>{" "}
                and{" "}
                <code className="font-mono text-[12px]">agent_memory</code>{" "}
                once in Supabase SQL Editor to enable cloud sync.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowSql((v) => !v)}
                className="btn-secondary h-8 rounded-[9px] px-3 text-[12px] font-medium cursor-pointer"
              >
                {showSql ? "Hide SQL" : "Show SQL"}
              </button>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(MIGRATION_SQL);
                  notify(
                    "success",
                    "SQL copied. Paste into Supabase SQL Editor and click Run."
                  );
                }}
                className="btn-primary inline-flex h-8 items-center gap-1.5 rounded-[9px] px-3 text-[12px] font-medium cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy SQL
              </button>
            </div>
          </div>
          <AnimatePresence initial={false}>
            {showSql && (
              <motion.pre
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.2, ease: FOCUS_EASE }}
                className="mt-3 max-h-56 overflow-auto rounded-[10px] bg-[#141312] p-3.5 font-mono text-[11px] leading-relaxed text-[#D6D3D1]"
              >
                {MIGRATION_SQL}
              </motion.pre>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* 4-Tab Horizontal Segmented Control */}
      <div className="overflow-x-auto pb-0.5">
        <SegmentedControl<CompanyTab>
          layoutGroup="company-tab"
          value={tab}
          onChange={setTab}
          options={[
            {
              id: "profile",
              label: "Company Profile",
              icon: <Building2 className="h-3.5 w-3.5" />,
            },
            {
              id: "kb",
              label: "Knowledge Base",
              badge: syncData?.kb_count ?? 0,
              icon: <BookOpen className="h-3.5 w-3.5" />,
            },
            {
              id: "catalog",
              label: "Product Catalog",
              badge: syncData?.rate_card_count ?? 0,
              icon: <Package className="h-3.5 w-3.5" />,
            },
            {
              id: "memory",
              label: "AI Memory",
              badge: syncData?.memories_count ?? 0,
              icon: <Brain className="h-3.5 w-3.5" />,
            },
          ]}
        />
      </div>

      {/* Active Tab Stage */}
      <AnimatePresence mode="wait">
        <FocusStage stageKey={tab}>
          {/* -------------------------------------------------------------- */}
          {/* TAB 1: COMPANY PROFILE + BRAND KIT                             */}
          {/* -------------------------------------------------------------- */}
          {tab === "profile" && (
            <div className="space-y-5">
              {/* Primary Card: Auto-Research + Seller Identity */}
              <div className="surface-card overflow-hidden">
                {/* Smart Collapsible AI Auto-Research Strip */}
                <AnimatePresence initial={false}>
                  {showResearchPanel && (
                    <motion.form
                      key="auto-research-panel"
                      onSubmit={handleAutoResearch}
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.22, ease: FOCUS_EASE }}
                      className="overflow-hidden border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40"
                    >
                      <div className="p-6">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--text-primary)]">
                              <Sparkles className="h-4 w-4 text-[var(--accent)]" />
                              AI auto-research
                            </div>
                            <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                              Enter your company name to populate your profile and suggest starter SKUs automatically.
                            </p>
                          </div>
                          <div className="flex items-center gap-3">
                            {!hasByokKey && !isDemo && (
                              <button
                                type="button"
                                onClick={onOpenVault}
                                className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--accent-strong)] hover:underline cursor-pointer"
                              >
                                Connect API key first
                                <ArrowRight className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {savedCompanyFilled && suggestedSkus.length === 0 && (
                              <button
                                type="button"
                                onClick={() => setResearchExpanded(false)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                                aria-label="Collapse AI auto-research"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
                          <input
                            value={researchQuery}
                            onChange={(e) => setResearchQuery(e.target.value)}
                            disabled={researching}
                            placeholder={
                              companyName ||
                              "Company name (e.g. PT Nusantara Digital Telco)"
                            }
                            className="input-field h-10 px-3.5 text-[13.5px] md:col-span-5"
                          />
                          <input
                            value={researchWebsite}
                            onChange={(e) => setResearchWebsite(e.target.value)}
                            disabled={researching}
                            placeholder="Website URL (optional)"
                            className="input-field h-10 px-3.5 text-[13px] md:col-span-4"
                          />
                          <button
                            type="submit"
                            disabled={researching || isDemo || !hasByokKey}
                            className="btn-primary inline-flex h-10 items-center justify-center gap-2 rounded-[10px] px-4 text-[13px] font-medium md:col-span-3 cursor-pointer"
                          >
                            {researching ? (
                              <>
                                <Loader2 className="h-4 w-4 animate-spin" />
                                Researching...
                              </>
                            ) : (
                              <>
                                <Sparkles className="h-4 w-4" />
                                Research &amp; fill
                              </>
                            )}
                          </button>
                        </div>

                        {/* Live Suggested SKU Review Checklist */}
                        {suggestedSkus.length > 0 && (
                          <div className="mt-5 rounded-[12px] bg-[var(--accent-soft)] p-4">
                            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-3">
                              <div>
                                <div className="text-[13.5px] font-semibold text-[var(--text-primary)] tabular-nums">
                                  {suggestedSkus.length} suggested products for{" "}
                                  {companyName || "your company"}
                                </div>
                                <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                                  Choose which starter SKUs to save into your Product Catalog.
                                </p>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next: Record<string, boolean> = {};
                                    suggestedSkus.forEach((s) => {
                                      next[s.service_id] = !allSuggestedSelected;
                                    });
                                    setSelectedSkuIds(next);
                                  }}
                                  className="btn-secondary h-8 rounded-[9px] px-3 text-[12px] font-medium cursor-pointer"
                                >
                                  {allSuggestedSelected ? "Clear all" : "Select all"}
                                </button>
                                <button
                                  type="button"
                                  onClick={handleAddSelectedSuggested}
                                  disabled={
                                    addingSuggested || selectedSuggestedCount === 0
                                  }
                                  className="btn-primary inline-flex h-8 items-center gap-1.5 rounded-[9px] px-3.5 text-[12.5px] font-medium tabular-nums cursor-pointer"
                                >
                                  {addingSuggested ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Check className="h-3.5 w-3.5" />
                                  )}
                                  Save {selectedSuggestedCount} to catalog
                                </button>
                              </div>
                            </div>

                            <div className="divide-y divide-[var(--border-hairline)]">
                              {suggestedSkus.map((s) => {
                                const checked = Boolean(selectedSkuIds[s.service_id]);
                                return (
                                  <label
                                    key={s.service_id}
                                    className="flex cursor-pointer items-start justify-between gap-3 py-3 text-[12.5px] transition-opacity hover:opacity-90"
                                  >
                                    <div className="flex min-w-0 items-start gap-3">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={(e) =>
                                          setSelectedSkuIds((prev) => ({
                                            ...prev,
                                            [s.service_id]: e.target.checked,
                                          }))
                                        }
                                        className="mt-0.5 h-4 w-4 rounded accent-[#059669]"
                                      />
                                      <div className="min-w-0">
                                        <div className="truncate font-medium text-[var(--text-primary)]">
                                          {s.name}
                                        </div>
                                        <div className="mt-0.5 text-[12px] text-[var(--text-secondary)] tabular-nums">
                                          OTC {formatMoney(s.otc_idr, "IDR")} · MRC{" "}
                                          {formatMoney(s.mrc_idr, "IDR")} / {s.uom}
                                        </div>
                                      </div>
                                    </div>
                                    <span className="shrink-0 text-[12px] text-[var(--text-muted)]">
                                      {s.treatment}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    </motion.form>
                  )}
                </AnimatePresence>

                {/* Clean 2-Column Seller Identity Editor */}
                <form onSubmit={handleSaveProfile} className="space-y-6 p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                        Seller identity &amp; positioning
                      </h2>
                      <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                        Referenced across RFP proposals, compliance matrices, and executive pitch decks.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {savedCompanyFilled && (
                        <button
                          type="button"
                          onClick={() => setResearchExpanded((v) => !v)}
                          className="btn-secondary inline-flex h-9 items-center gap-1.5 rounded-[10px] px-3.5 text-[13px] font-medium cursor-pointer"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                          {researchExpanded ? "Hide AI research" : "Re-research with AI"}
                        </button>
                      )}
                      <button
                        type="submit"
                        disabled={savingProfile}
                        className="btn-primary inline-flex h-9 items-center gap-1.5 rounded-[10px] px-4 text-[13px] font-medium cursor-pointer"
                      >
                        {savingProfile ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                        Save profile
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div>
                      <label
                        htmlFor="profile-company-name"
                        className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
                      >
                        Company name
                      </label>
                      <input
                        id="profile-company-name"
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                        placeholder="e.g. PT Nusantara Digital Telco"
                        className="input-field h-9.5 w-full px-3 text-[13px]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="profile-business-unit"
                        className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
                      >
                        Business unit
                      </label>
                      <input
                        id="profile-business-unit"
                        value={businessUnit}
                        onChange={(e) => setBusinessUnit(e.target.value)}
                        placeholder="e.g. Enterprise Solutions & ICT"
                        className="input-field h-9.5 w-full px-3 text-[13px]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="profile-tagline"
                        className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
                      >
                        Executive tagline
                      </label>
                      <input
                        id="profile-tagline"
                        value={tagline}
                        onChange={(e) => setTagline(e.target.value)}
                        placeholder="e.g. Sovereign connectivity & enterprise cloud partner"
                        className="input-field h-9.5 w-full px-3 text-[13px]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="profile-presenter-team"
                        className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
                      >
                        Presenter team
                      </label>
                      <input
                        id="profile-presenter-team"
                        value={presenterTeam}
                        onChange={(e) => setPresenterTeam(e.target.value)}
                        placeholder="Tim Enterprise Solution"
                        className="input-field h-9.5 w-full px-3 text-[13px]"
                      />
                    </div>

                    <div className="md:col-span-2">
                      <label
                        htmlFor="profile-certs"
                        className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
                      >
                        SLA &amp; certifications
                      </label>
                      <input
                        id="profile-certs"
                        value={certifications}
                        onChange={(e) => setCertifications(e.target.value)}
                        placeholder="e.g. ISO 27001, Tier-III/IV Data Center, SLA 99.95%"
                        className="input-field h-9.5 w-full px-3 text-[13px]"
                      />
                    </div>
                  </div>

                  {/* Interactive Item Lists for Core Offerings & Key Strengths */}
                  <div className="grid grid-cols-1 gap-6 border-t border-[var(--border-hairline)] pt-5 md:grid-cols-2">
                    <EditableListField
                      label="Core offerings"
                      helper="Key products and managed services proposed in tenders."
                      items={coreOfferings}
                      onChange={setCoreOfferings}
                      placeholder="e.g. Managed SD-WAN & Dedicated Fiber"
                    />
                    <EditableListField
                      label="Key strengths & differentiators"
                      helper="Why evaluators should select your bid over competitors."
                      items={keyDifferentiators}
                      onChange={setKeyDifferentiators}
                      placeholder="e.g. On-site local engineers 24x7 across 34 provinces"
                    />
                  </div>

                  {/* Proof Points / Win Themes Interactive Tag List */}
                  <div className="space-y-3 border-t border-[var(--border-hairline)] pt-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]">
                          <Tag className="h-3.5 w-3.5 text-[var(--accent)]" />
                          Proof points &amp; win themes
                        </div>
                        <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                          Quantified credentials injected into executive summaries and slide callouts.
                        </p>
                      </div>
                      <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                        {proofPoints.length} tags
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={proofDraft}
                        onChange={(e) => setProofDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleAddProofPoint();
                          }
                        }}
                        placeholder="e.g. 99.98% uptime across 120 bank branches, TKDN 42%, ISO 27001:2022"
                        className="input-field h-9 flex-1 px-3 text-[12.5px]"
                      />
                      <button
                        type="button"
                        onClick={handleAddProofPoint}
                        disabled={!proofDraft.trim()}
                        className="btn-secondary inline-flex h-9 shrink-0 items-center gap-1 rounded-[9px] px-3 text-[12px] font-medium cursor-pointer disabled:opacity-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add theme
                      </button>
                    </div>

                    {proofPoints.length === 0 ? (
                      <div className="rounded-[10px] bg-[var(--bg-subtle)]/45 px-3.5 py-2.5 text-[12px] text-[var(--text-muted)]">
                        No proof points added yet. Press Enter after each theme to build reusable bid evidence.
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {proofPoints.map((pt, idx) => (
                          <span
                            key={`${pt}-${idx}`}
                            className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3 py-1.5 text-[12px] font-medium text-[var(--accent-strong)]"
                          >
                            <span className="truncate">{pt}</span>
                            <button
                              type="button"
                              aria-label={`Remove proof point ${pt}`}
                              onClick={() =>
                                setProofPoints((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="shrink-0 rounded-full p-0.5 transition-colors hover:bg-[var(--bg-surface)] cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </form>
              </div>

              {/* Sibling Card: Brand Kit */}
              <div className="surface-card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-6 py-4">
                  <div>
                    <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                      <Palette className="h-4 w-4 text-[var(--accent)]" />
                      Brand kit
                    </h2>
                    <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                      Customize exported PDF, Word (.docx), and PowerPoint (.pptx) proposals with your logo, accent color, and master template.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingProfile}
                    onClick={() => handleSaveProfile()}
                    className="btn-secondary inline-flex h-9 items-center gap-1.5 rounded-[10px] px-3.5 text-[12.5px] font-medium cursor-pointer"
                  >
                    {savingProfile ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    Save brand kit
                  </button>
                </div>

                <div className="grid grid-cols-1 divide-y divide-[var(--border-hairline)] lg:grid-cols-3 lg:divide-x lg:divide-y-0">
                  {/* Brand Logo Upload */}
                  <div className="space-y-3 p-6">
                    <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)]">
                      <ImageIcon className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                      Brand logo
                    </div>
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/svg+xml,image/webp"
                      onChange={(e) => handleLogoFileChange(e.target.files)}
                      className="hidden"
                    />
                    <div className="flex items-center gap-3.5">
                      <div className="flex h-16 w-24 shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-[var(--bg-subtle)] p-2">
                        {brandLogoDataUrl ? (
                          <img
                            src={brandLogoDataUrl}
                            alt="Company logo preview"
                            className="max-h-full max-w-full object-contain"
                          />
                        ) : (
                          <span className="text-[11px] text-[var(--text-muted)]">
                            No logo
                          </span>
                        )}
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <button
                          type="button"
                          onClick={() => logoInputRef.current?.click()}
                          className="btn-secondary inline-flex h-8 items-center gap-1.5 rounded-[8px] px-3 text-[12px] font-medium cursor-pointer"
                        >
                          <Upload className="h-3 w-3" />
                          {brandLogoDataUrl ? "Replace logo" : "Upload logo"}
                        </button>
                        {brandLogoDataUrl && (
                          <button
                            type="button"
                            onClick={() => setBrandLogoDataUrl("")}
                            className="inline-flex h-7 items-center gap-1 px-1 text-[11.5px] text-[var(--status-danger)] hover:underline cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                            Remove logo
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-[11.5px] text-[var(--text-muted)]">
                      PNG, JPG, or SVG up to 2 MB. Embedded in cover slides and proposal headers.
                    </p>
                  </div>

                  {/* Brand Accent Color */}
                  <div className="space-y-3 p-6">
                    <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)]">
                      <Palette className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                      Brand accent color
                    </div>
                    <div className="flex items-center gap-2.5">
                      <label className="relative h-9.5 w-11 shrink-0 cursor-pointer overflow-hidden rounded-[9px]">
                        <input
                          type="color"
                          aria-label="Pick brand accent color"
                          value={activeAccentPreview}
                          onChange={(e) => setBrandColor(e.target.value)}
                          className="h-12 w-14 -translate-x-1 -translate-y-1 cursor-pointer border-0 bg-transparent p-0"
                        />
                      </label>
                      <input
                        type="text"
                        value={brandColor}
                        onChange={(e) => setBrandColor(e.target.value)}
                        placeholder="#059669"
                        className="input-field h-9.5 w-32 px-3 font-mono text-[12.5px] tabular-nums"
                      />
                      <span
                        className="inline-flex h-7 items-center rounded-full px-2.5 text-[11px] font-medium text-white"
                        style={{ backgroundColor: activeAccentPreview }}
                      >
                        Preview
                      </span>
                    </div>
                    <p className="text-[11.5px] text-[var(--text-muted)]">
                      Applied to slide headers, section dividers, and export accents.
                    </p>
                  </div>

                  {/* Corporate .pptx Master Template */}
                  <div className="space-y-3 p-6">
                    <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)]">
                      <Presentation className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                      Corporate .pptx template
                    </div>
                    <input
                      ref={templateInputRef}
                      type="file"
                      accept=".pptx"
                      onChange={(e) => handleTemplateUpload(e.target.files)}
                      className="hidden"
                    />
                    {templateFilename ? (
                      <div className="inline-flex max-w-full items-center gap-2 rounded-full bg-[var(--accent-soft)] px-3 py-1.5 text-[12px] font-medium text-[var(--accent-strong)]">
                        <Presentation className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{templateFilename}</span>
                      </div>
                    ) : (
                      <div className="rounded-[10px] bg-[var(--bg-subtle)]/50 px-3 py-2 text-[12px] text-[var(--text-muted)]">
                        Using default Warm Executive slide master.
                      </div>
                    )}
                    <div>
                      <button
                        type="button"
                        disabled={uploadingTemplate || isDemo}
                        onClick={() => templateInputRef.current?.click()}
                        className="btn-secondary inline-flex h-8.5 items-center gap-1.5 rounded-[9px] px-3 text-[12px] font-medium cursor-pointer disabled:opacity-50"
                      >
                        {uploadingTemplate ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Upload className="h-3.5 w-3.5" />
                        )}
                        {templateFilename ? "Replace .pptx master" : "Upload .pptx master"}
                      </button>
                    </div>
                    <p className="text-[11.5px] text-[var(--text-muted)]">
                      Optional PowerPoint master used when generating pitch decks.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* -------------------------------------------------------------- */}
          {/* TAB 2: KNOWLEDGE BASE + RAG Q&A PLAYGROUND                     */}
          {/* -------------------------------------------------------------- */}
          {tab === "kb" && (
            <div className="space-y-5">
              {/* Upload + Indexed Documents Card */}
              <div className="surface-card overflow-hidden">
                <div className="border-b border-[var(--border-hairline)] p-6">
                  <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                        Indexed company documents
                      </h2>
                      <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                        Tag uploads by category so hybrid RAG retrieves the exact ISO certificate, SLA, or case study with page citations.
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <ExecutiveSelect
                        ariaLabel="Document category"
                        value={uploadCategory}
                        onChange={setUploadCategory}
                        options={KB_CATEGORIES.map((c) => ({
                          value: c.value,
                          label: c.label,
                        }))}
                        className="w-48"
                        selectClassName="h-9"
                      />
                      <span className="shrink-0 font-mono text-[12px] text-[var(--text-muted)] tabular-nums">
                        {syncData?.kb_count ?? 0} docs
                      </span>
                    </div>
                  </div>

                  <input
                    ref={docInputRef}
                    type="file"
                    multiple
                    accept=".pdf,.docx,.pptx,.xlsx,.csv,.txt,.md"
                    onChange={(e) => handleUploadDocs(e.target.files)}
                    className="hidden"
                  />

                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => !uploadingDoc && docInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if ((e.key === "Enter" || e.key === " ") && !uploadingDoc) {
                        e.preventDefault();
                        docInputRef.current?.click();
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingDoc(true);
                    }}
                    onDragLeave={() => setIsDraggingDoc(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingDoc(false);
                      if (!uploadingDoc) handleUploadDocs(e.dataTransfer.files);
                    }}
                    className={`flex flex-col items-center justify-center rounded-[12px] border border-dashed px-6 py-8 text-center transition-colors cursor-pointer ${
                      isDraggingDoc
                        ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                        : "border-[var(--border-strong)] bg-[var(--bg-subtle)]/40 hover:bg-[var(--bg-subtle)]/75"
                    }`}
                  >
                    <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--bg-surface)] text-[var(--text-secondary)]">
                      {uploadingDoc ? (
                        <Loader2 className="h-4.5 w-4.5 animate-spin text-[var(--accent)]" />
                      ) : (
                        <Upload className="h-4.5 w-4.5" />
                      )}
                    </div>
                    <div className="text-[13.5px] font-medium text-[var(--text-primary)]">
                      {uploadingDoc
                        ? `Indexing into "${uploadCategory}"...`
                        : "Drop documents here, or click to browse"}
                    </div>
                    <div className="mt-1 text-[12px] text-[var(--text-muted)]">
                      PDF, DOCX, PPTX, XLSX, CSV, TXT, or Markdown · Tagged as{" "}
                      <span className="font-medium text-[var(--text-secondary)]">
                        {KB_CATEGORIES.find((c) => c.value === uploadCategory)?.label ||
                          uploadCategory}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Indexed Documents List */}
                {!syncData || syncData.kb_documents.length === 0 ? (
                  <div className="px-6 py-12 text-center">
                    <div className="mx-auto mb-2.5 flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                      <FileText className="h-4.5 w-4.5" />
                    </div>
                    <div className="text-[13.5px] font-medium text-[var(--text-primary)]">
                      No documents indexed yet
                    </div>
                    <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">
                      Upload your company profile, ISO/TKDN certificates, SLA specs, or case studies above.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-hairline)]">
                    {syncData.kb_documents.map((doc) => {
                      const docCat = doc.category || "general";
                      return (
                        <div
                          key={doc.doc_id}
                          className="flex items-center justify-between gap-3 px-6 py-3.5 transition-colors hover:bg-[var(--bg-subtle)]/35"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                              <FileText className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="truncate text-[13.5px] font-medium text-[var(--text-primary)]">
                                  {doc.filename}
                                </span>
                                <span className="shrink-0 rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                                  {docCat}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[12px] text-[var(--text-muted)] tabular-nums">
                                {doc.page_count} pages · {doc.chunk_count} chunks ·{" "}
                                {doc.source_type.toUpperCase()}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            aria-label={`Delete ${doc.filename}`}
                            onClick={async () => {
                              await api.deleteCompanyDoc(doc.doc_id, token);
                              onRefresh();
                              notify("info", "Document removed.");
                            }}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] text-[var(--text-muted)] transition-colors hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)] cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Sibling Card: RAG Grounding Q&A Playground */}
              <div className="surface-card overflow-hidden">
                <div className="border-b border-[var(--border-hairline)] px-6 py-4">
                  <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                    <MessageSquareQuote className="h-4 w-4 text-[var(--accent)]" />
                    RAG grounding Q&amp;A playground
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                    Test what AI can cite from your knowledge base before running a live RFP proposal.
                  </p>
                </div>

                <div className="space-y-4 p-6">
                  <form
                    onSubmit={handleKbQa}
                    className="flex flex-col gap-2.5 md:flex-row md:items-center"
                  >
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                      <input
                        value={qaQuestion}
                        onChange={(e) => setQaQuestion(e.target.value)}
                        placeholder='Ask e.g. "Berapa SLA uptime kami dan sertifikasi ISO yang berlaku?"'
                        className="input-field h-10 w-full pl-9 pr-3 text-[13px]"
                      />
                    </div>
                    <ExecutiveSelect
                      ariaLabel="Filter Q&A category"
                      value={qaCategory}
                      onChange={setQaCategory}
                      options={[
                        { value: "", label: "All categories" },
                        ...KB_CATEGORIES.map((c) => ({
                          value: c.value,
                          label: c.label,
                        })),
                      ]}
                      className="w-full md:w-48"
                      selectClassName="h-10"
                    />
                    <button
                      type="submit"
                      disabled={qaLoading || qaQuestion.trim().length < 2}
                      className="btn-primary inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-[10px] px-4 text-[13px] font-medium cursor-pointer disabled:opacity-55"
                    >
                      {qaLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      Ask knowledge base
                    </button>
                  </form>

                  {qaResult && (
                    <div className="space-y-4 pt-1">
                      {/* Grounded Answer Block (recessed tint, no nested border box) */}
                      <div className="rounded-[12px] bg-[var(--bg-subtle)]/55 p-4">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                          <span className="font-medium text-[var(--text-primary)]">
                            Grounded answer
                          </span>
                          <div className="flex items-center gap-3">
                            {qaResult.provider_used && (
                              <span className="font-mono text-[var(--text-muted)]">
                                {qaResult.provider_used}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => setQaResult(null)}
                              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              Clear
                            </button>
                          </div>
                        </div>
                        <p className="whitespace-pre-line text-[13px] leading-relaxed text-[var(--text-secondary)]">
                          {qaResult.answer}
                        </p>
                      </div>

                      {/* Verifiable Excerpt Citations */}
                      {qaResult.citations && qaResult.citations.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-[12px] font-medium text-[var(--text-secondary)] tabular-nums">
                            Verified excerpts ({qaResult.citations.length})
                          </div>
                          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                            {qaResult.citations.map((cit) => (
                              <div
                                key={`${cit.cite_id}-${cit.chunk_id || cit.filename}`}
                                className="rounded-[10px] bg-[var(--accent-soft)]/50 p-3.5 text-[12px]"
                              >
                                <div className="mb-1.5 flex items-center justify-between gap-2">
                                  <span className="truncate font-mono text-[11.5px] font-semibold text-[var(--accent-strong)] tabular-nums">
                                    [{cit.cite_id} · {cit.filename} · Hal {cit.page_number}]
                                  </span>
                                </div>
                                <p className="line-clamp-3 leading-relaxed text-[var(--text-secondary)]">
                                  {cit.excerpt}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* -------------------------------------------------------------- */}
          {/* TAB 3: PRODUCT CATALOG                                         */}
          {/* -------------------------------------------------------------- */}
          {tab === "catalog" && (
            <div className="surface-card overflow-hidden">
              {/* Catalog Header Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-6 py-4">
                <SegmentedControl<CatalogMode>
                  layoutGroup="catalog-mode"
                  size="sm"
                  value={catalogMode}
                  onChange={setCatalogMode}
                  options={[
                    {
                      id: "table",
                      label: "Catalog Table",
                      badge: rateCard.length,
                      icon: <Table2 className="h-3.5 w-3.5" />,
                    },
                    {
                      id: "import",
                      label: "AI Quotation Importer",
                      icon: <Sparkles className="h-3.5 w-3.5" />,
                    },
                  ]}
                />

                <button
                  type="button"
                  onClick={() => setSkuOpen((v) => !v)}
                  className={
                    skuOpen
                      ? "btn-secondary inline-flex h-8.5 items-center gap-1.5 rounded-[9px] px-3 text-[12.5px] font-medium cursor-pointer"
                      : "btn-primary inline-flex h-8.5 items-center gap-1.5 rounded-[9px] px-3.5 text-[12.5px] font-medium cursor-pointer"
                  }
                >
                  {skuOpen ? (
                    <>
                      <X className="h-3.5 w-3.5" />
                      Close form
                    </>
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5" />
                      Add manual SKU
                    </>
                  )}
                </button>
              </div>

              {/* Inline Add Manual SKU Panel */}
              <AnimatePresence initial={false}>
                {skuOpen && (
                  <motion.form
                    onSubmit={handleAddSku}
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2, ease: FOCUS_EASE }}
                    className="overflow-hidden border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45"
                  >
                    <div className="space-y-3 p-5">
                      <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                        Add manual SKU
                      </div>
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                        <div className="md:col-span-4">
                          <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                            Product or service name
                          </label>
                          <input
                            required
                            value={skuName}
                            onChange={(e) => setSkuName(e.target.value)}
                            placeholder="e.g. Managed SD-WAN 100 Mbps"
                            className="input-field h-9.5 w-full px-3 text-[13px]"
                          />
                        </div>
                        <div className="md:col-span-3">
                          <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                            Category
                          </label>
                          <ExecutiveSelect
                            ariaLabel="SKU category"
                            value={skuTreatment}
                            onChange={setSkuTreatment}
                            options={TREATMENT_OPTIONS.map((t) => ({
                              value: t,
                              label: t,
                            }))}
                            selectClassName="h-9.5"
                          />
                        </div>
                        <div className="md:col-span-3">
                          <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                            Billing model
                          </label>
                          <ExecutiveSelect
                            ariaLabel="SKU billing model"
                            value={skuBilling}
                            onChange={setSkuBilling}
                            options={[
                              { value: "OTC+MRC", label: "OTC+MRC" },
                              { value: "MRC", label: "MRC (OpEx)" },
                              { value: "ARC", label: "ARC (Annual)" },
                              { value: "One-Time", label: "One-Time" },
                            ]}
                            selectClassName="h-9.5"
                          />
                        </div>
                        <div className="md:col-span-2">
                          <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                            Currency
                          </label>
                          <ExecutiveSelect
                            ariaLabel="SKU currency"
                            value={skuCurrency}
                            onChange={(v) =>
                              setSkuCurrency(v === "USD" ? "USD" : "IDR")
                            }
                            options={[
                              { value: "IDR", label: "IDR" },
                              { value: "USD", label: "USD" },
                            ]}
                            selectClassName="h-9.5 font-mono"
                          />
                        </div>

                        <div className="md:col-span-3">
                          <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                            OTC ({skuCurrency})
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={skuOtc}
                            onChange={(e) => setSkuOtc(e.target.value)}
                            className="input-field h-9.5 w-full px-3 text-[12.5px] tabular-nums"
                          />
                        </div>
                        <div className="md:col-span-3">
                          <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                            MRC / ARC ({skuCurrency})
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={skuMrc}
                            onChange={(e) => setSkuMrc(e.target.value)}
                            className="input-field h-9.5 w-full px-3 text-[12.5px] tabular-nums"
                          />
                        </div>
                        <div className="md:col-span-2">
                          <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                            Floor margin %
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={90}
                            step="0.5"
                            value={skuFloorMargin}
                            onChange={(e) => setSkuFloorMargin(e.target.value)}
                            className="input-field h-9.5 w-full px-3 text-[12.5px] tabular-nums"
                          />
                        </div>
                        <div className="md:col-span-4">
                          <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                            Unit (UOM)
                          </label>
                          <input
                            value={skuUom}
                            onChange={(e) => setSkuUom(e.target.value)}
                            placeholder="e.g. Site / Bulan, Klaster / Bulan"
                            className="input-field h-9.5 w-full px-3 text-[12.5px]"
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setSkuOpen(false)}
                          className="btn-secondary h-9 rounded-[9px] px-3.5 text-[12.5px] font-medium cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={savingSku}
                          className="btn-primary inline-flex h-9 items-center gap-1.5 rounded-[9px] px-4 text-[12.5px] font-medium cursor-pointer"
                        >
                          {savingSku && (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          )}
                          Save SKU
                        </button>
                      </div>
                    </div>
                  </motion.form>
                )}
              </AnimatePresence>

              {/* Catalog Sub-View Switcher */}
              <AnimatePresence mode="wait">
                <FocusStage stageKey={catalogMode}>
                  {catalogMode === "table" ? (
                    <div>
                      {/* Treatment Filter Chips */}
                      <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border-hairline)] px-6 py-3">
                        {(["All", ...TREATMENT_OPTIONS] as const).map((tr) => {
                          const active = treatmentFilter === tr;
                          const count = treatmentCounts[tr] ?? 0;
                          return (
                            <button
                              key={tr}
                              type="button"
                              onClick={() => setTreatmentFilter(tr)}
                              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium transition-colors cursor-pointer ${
                                active
                                  ? "bg-[var(--cta-bg)] text-[var(--cta-fg)]"
                                  : "bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              }`}
                            >
                              <span>{tr}</span>
                              <span
                                className={`font-mono text-[11px] tabular-nums ${
                                  active ? "opacity-75" : "text-[var(--text-muted)]"
                                }`}
                              >
                                {count}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {rateCard.length === 0 ? (
                        <div className="px-6 py-12 text-center">
                          <div className="mx-auto mb-2.5 flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                            <Package className="h-4.5 w-4.5" />
                          </div>
                          <div className="text-[13.5px] font-medium text-[var(--text-primary)]">
                            Your product catalog is empty
                          </div>
                          <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">
                            Use AI Quotation Importer, run Company Profile auto-research, or add a manual SKU.
                          </p>
                          <button
                            type="button"
                            onClick={() => setCatalogMode("import")}
                            className="btn-secondary mt-4 inline-flex h-9 items-center gap-1.5 rounded-[10px] px-4 text-[12.5px] font-medium cursor-pointer"
                          >
                            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                            Open AI Quotation Importer
                          </button>
                        </div>
                      ) : filteredRateCard.length === 0 ? (
                        <div className="px-6 py-10 text-center text-[13px] text-[var(--text-muted)]">
                          No products in “{treatmentFilter}”.
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full border-collapse text-left text-[13px]">
                            <thead>
                              <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/35 text-[12px] text-[var(--text-muted)]">
                                <th className="py-3 pl-6 pr-4 font-medium">
                                  Service
                                </th>
                                <th className="px-4 py-3 font-medium">
                                  Category
                                </th>
                                <th className="px-4 py-3 font-medium">
                                  Billing
                                </th>
                                <th className="px-4 py-3 text-center font-medium">
                                  Curr.
                                </th>
                                <th className="px-4 py-3 text-right font-medium">
                                  OTC
                                </th>
                                <th className="px-4 py-3 text-right font-medium">
                                  MRC / ARC
                                </th>
                                <th className="px-4 py-3 text-right font-medium">
                                  Floor margin
                                </th>
                                <th className="py-3 pl-3 pr-6 text-right font-medium">
                                  <span className="sr-only">Actions</span>
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--border-hairline)]">
                              {filteredRateCard.map((sku) => {
                                const cur: CurrencyCode =
                                  sku.currency === "USD" ? "USD" : "IDR";
                                const floorPct =
                                  typeof sku.floor_margin_pct === "number"
                                    ? sku.floor_margin_pct
                                    : 18;
                                return (
                                  <tr
                                    key={sku.service_id}
                                    className="transition-colors hover:bg-[var(--bg-subtle)]/30"
                                  >
                                    <td className="py-3.5 pl-6 pr-4">
                                      <div className="font-medium text-[var(--text-primary)]">
                                        {sku.name}
                                      </div>
                                      <div className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                                        {sku.service_id} · {sku.uom}
                                      </div>
                                    </td>
                                    <td className="px-4 py-3.5 text-[var(--text-secondary)]">
                                      {sku.treatment}
                                    </td>
                                    <td className="px-4 py-3.5 font-mono text-[12px] text-[var(--text-secondary)]">
                                      {sku.billing_model}
                                    </td>
                                    <td className="px-4 py-3.5 text-center font-mono text-[11.5px] text-[var(--text-muted)]">
                                      {cur}
                                    </td>
                                    <td className="px-4 py-3.5 text-right tabular-nums text-[var(--text-primary)]">
                                      {formatSkuPrice(sku.otc_idr, cur)}
                                    </td>
                                    <td className="px-4 py-3.5 text-right tabular-nums text-[var(--text-primary)]">
                                      {formatSkuPrice(sku.mrc_idr, cur)}
                                    </td>
                                    <td className="px-4 py-3.5 text-right font-mono text-[12px] tabular-nums text-[var(--text-secondary)]">
                                      {floorPct.toFixed(1)}%
                                    </td>
                                    <td className="py-3.5 pl-3 pr-6 text-right">
                                      <button
                                        type="button"
                                        aria-label={`Delete ${sku.name}`}
                                        onClick={async () => {
                                          await api.deleteCompanyCatalogItem(
                                            sku.service_id,
                                            token
                                          );
                                          onRefresh();
                                          notify("info", "Product removed.");
                                        }}
                                        className="inline-flex h-8 w-8 items-center justify-center rounded-[9px] text-[var(--text-muted)] transition-colors hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)] cursor-pointer"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  ) : (
                    /* AI Quotation Importer */
                    <div className="divide-y divide-[var(--border-hairline)]">
                      <div className="grid grid-cols-1 gap-6 p-6 lg:grid-cols-2">
                        {/* File Upload Column */}
                        <div className="space-y-3">
                          <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--text-primary)]">
                            <FileUp className="h-4 w-4 text-[var(--accent)]" />
                            Upload quotation or pricelist file
                          </div>
                          <p className="text-[12.5px] text-[var(--text-muted)]">
                            Import any PDF quotation, Excel BoQ, Word doc, PPTX, or CSV. AI extracts structured SKUs for review before saving.
                          </p>
                          <input
                            ref={anyCatalogInputRef}
                            type="file"
                            accept=".pdf,.docx,.pptx,.xlsx,.xlsm,.csv,.txt"
                            onChange={(e) =>
                              handleExtractCatalogFile(e.target.files)
                            }
                            className="hidden"
                          />
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() =>
                              !extractingCatalog &&
                              anyCatalogInputRef.current?.click()
                            }
                            onKeyDown={(e) => {
                              if (
                                (e.key === "Enter" || e.key === " ") &&
                                !extractingCatalog
                              ) {
                                e.preventDefault();
                                anyCatalogInputRef.current?.click();
                              }
                            }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              setIsDraggingCatalog(true);
                            }}
                            onDragLeave={() => setIsDraggingCatalog(false)}
                            onDrop={(e) => {
                              e.preventDefault();
                              setIsDraggingCatalog(false);
                              if (!extractingCatalog) {
                                handleExtractCatalogFile(e.dataTransfer.files);
                              }
                            }}
                            className={`flex min-h-[164px] flex-col items-center justify-center rounded-[12px] border border-dashed px-5 py-7 text-center transition-colors cursor-pointer ${
                              isDraggingCatalog
                                ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                                : "border-[var(--border-strong)] bg-[var(--bg-subtle)]/40 hover:bg-[var(--bg-subtle)]/75"
                            }`}
                          >
                            <div className="mb-2.5 flex h-9 w-9 items-center justify-center rounded-[10px] bg-[var(--bg-surface)] text-[var(--text-secondary)]">
                              {extractingCatalog ? (
                                <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
                              ) : (
                                <Upload className="h-4 w-4" />
                              )}
                            </div>
                            <div className="text-[13px] font-medium text-[var(--text-primary)]">
                              {extractingCatalog
                                ? "Extracting structured SKUs..."
                                : "Drop quotation file here, or click to select"}
                            </div>
                            <div className="mt-1 text-[11.5px] text-[var(--text-muted)]">
                              PDF · XLSX · XLSM · DOCX · PPTX · CSV · TXT
                            </div>
                          </div>
                        </div>

                        {/* Paste Quote Text Column */}
                        <form
                          onSubmit={handleExtractCatalogText}
                          className="flex flex-col space-y-3"
                        >
                          <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--text-primary)]">
                            <ClipboardPaste className="h-4 w-4 text-[var(--accent)]" />
                            Paste quote, email, or WhatsApp pricing
                          </div>
                          <p className="text-[12.5px] text-[var(--text-muted)]">
                            Paste raw commercial text from an email or vendor message to convert every line item into clean SKUs.
                          </p>
                          <textarea
                            rows={5}
                            value={pasteQuoteText}
                            onChange={(e) => setPasteQuoteText(e.target.value)}
                            placeholder="Example: Managed SD-WAN 100Mbps OTC Rp 5.000.000 MRC Rp 4.500.000/site/bln..."
                            className="input-field min-h-[118px] flex-1 p-3 text-[12.5px] leading-relaxed"
                          />
                          <div className="flex justify-end">
                            <button
                              type="submit"
                              disabled={
                                extractingCatalog ||
                                pasteQuoteText.trim().length < 10
                              }
                              className="btn-primary inline-flex h-9 items-center gap-1.5 rounded-[10px] px-4 text-[12.5px] font-medium cursor-pointer"
                            >
                              {extractingCatalog ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Sparkles className="h-3.5 w-3.5" />
                              )}
                              Extract SKUs with AI
                            </button>
                          </div>
                        </form>
                      </div>

                      {/* Inline Editable Extracted SKU Review Table */}
                      {extractedPreview && (
                        <div className="space-y-4 bg-[var(--accent-soft)]/55 p-6">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <div className="text-[14px] font-semibold text-[var(--text-primary)] tabular-nums">
                                Review {extractedPreview.items.length} extracted
                                product(s) from {extractedPreview.source_name}
                                <span className="ml-2 font-mono text-[11px] font-normal text-[var(--text-muted)]">
                                  ({extractedPreview.model_used})
                                </span>
                              </div>
                              <p className="mt-0.5 text-[12.5px] text-[var(--text-secondary)]">
                                {extractedPreview.summary}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setExtractedPreview(null)}
                                className="btn-secondary h-8.5 rounded-[9px] px-3 text-[12px] font-medium cursor-pointer"
                              >
                                Discard
                              </button>
                              <button
                                type="button"
                                onClick={handleSaveExtractedCatalog}
                                disabled={
                                  savingExtracted ||
                                  selectedExtractedCount === 0
                                }
                                className="btn-primary inline-flex h-8.5 items-center gap-1.5 rounded-[9px] px-3.5 text-[12.5px] font-medium tabular-nums cursor-pointer"
                              >
                                {savingExtracted ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Check className="h-3.5 w-3.5" />
                                )}
                                Save Selected to Catalog ({selectedExtractedCount})
                              </button>
                            </div>
                          </div>

                          <div className="max-h-80 overflow-auto rounded-[12px] bg-[var(--bg-surface)]">
                            <table className="w-full text-left text-[12.5px]">
                              <thead>
                                <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 text-[11.5px] text-[var(--text-muted)]">
                                  <th className="w-9 p-3">
                                    <span className="sr-only">Select</span>
                                  </th>
                                  <th className="p-3 font-medium">
                                    Product / Service
                                  </th>
                                  <th className="p-3 font-medium">Category</th>
                                  <th className="p-3 font-medium">Billing</th>
                                  <th className="p-3 text-right font-medium">
                                    OTC (IDR)
                                  </th>
                                  <th className="p-3 text-right font-medium">
                                    MRC (IDR)
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[var(--border-hairline)]">
                                {extractedPreview.items.map((it, idx) => (
                                  <tr key={`${it.service_id}-${idx}`}>
                                    <td className="p-3 align-top">
                                      <input
                                        type="checkbox"
                                        checked={it.checked}
                                        onChange={(e) =>
                                          setExtractedPreview((prev) =>
                                            prev
                                              ? {
                                                  ...prev,
                                                  items: prev.items.map(
                                                    (x, i) =>
                                                      i === idx
                                                        ? {
                                                            ...x,
                                                            checked:
                                                              e.target.checked,
                                                          }
                                                        : x
                                                  ),
                                                }
                                              : null
                                          )
                                        }
                                        className="mt-1.5 h-4 w-4 rounded accent-[#059669]"
                                      />
                                    </td>
                                    <td className="min-w-[220px] p-2.5">
                                      <input
                                        value={it.name}
                                        onChange={(e) =>
                                          setExtractedPreview((prev) =>
                                            prev
                                              ? {
                                                  ...prev,
                                                  items: prev.items.map(
                                                    (x, i) =>
                                                      i === idx
                                                        ? {
                                                            ...x,
                                                            name: e.target
                                                              .value,
                                                          }
                                                        : x
                                                  ),
                                                }
                                              : null
                                          )
                                        }
                                        className="input-field h-8.5 w-full px-2.5 text-[12.5px]"
                                      />
                                      {it.notes && (
                                        <div className="mt-1 px-0.5 text-[11px] text-[var(--text-muted)]">
                                          {it.notes}
                                        </div>
                                      )}
                                    </td>
                                    <td className="min-w-[148px] p-2.5 align-top">
                                      <ExecutiveSelect
                                        ariaLabel="Extracted SKU category"
                                        value={it.treatment}
                                        onChange={(val) =>
                                          setExtractedPreview((prev) =>
                                            prev
                                              ? {
                                                  ...prev,
                                                  items: prev.items.map(
                                                    (x, i) =>
                                                      i === idx
                                                        ? {
                                                            ...x,
                                                            treatment: val,
                                                          }
                                                        : x
                                                  ),
                                                }
                                              : null
                                          )
                                        }
                                        options={TREATMENT_OPTIONS.map((t) => ({
                                          value: t,
                                          label: t,
                                        }))}
                                        selectClassName="h-8.5 text-[12px]"
                                      />
                                    </td>
                                    <td className="p-2.5 pt-4 align-top font-mono text-[11.5px] text-[var(--text-secondary)]">
                                      {it.billing_model}
                                    </td>
                                    <td className="p-2.5 text-right align-top">
                                      <input
                                        type="number"
                                        value={it.otc_idr}
                                        onChange={(e) =>
                                          setExtractedPreview((prev) =>
                                            prev
                                              ? {
                                                  ...prev,
                                                  items: prev.items.map(
                                                    (x, i) =>
                                                      i === idx
                                                        ? {
                                                            ...x,
                                                            otc_idr: Math.max(
                                                              0,
                                                              Number(
                                                                e.target.value
                                                              ) || 0
                                                            ),
                                                          }
                                                        : x
                                                  ),
                                                }
                                              : null
                                          )
                                        }
                                        className="input-field h-8.5 w-32 px-2.5 text-right font-mono text-[12px] tabular-nums"
                                      />
                                    </td>
                                    <td className="p-2.5 text-right align-top">
                                      <input
                                        type="number"
                                        value={it.mrc_idr}
                                        onChange={(e) =>
                                          setExtractedPreview((prev) =>
                                            prev
                                              ? {
                                                  ...prev,
                                                  items: prev.items.map(
                                                    (x, i) =>
                                                      i === idx
                                                        ? {
                                                            ...x,
                                                            mrc_idr: Math.max(
                                                              0,
                                                              Number(
                                                                e.target.value
                                                              ) || 0
                                                            ),
                                                          }
                                                        : x
                                                  ),
                                                }
                                              : null
                                          )
                                        }
                                        className="input-field h-8.5 w-32 px-2.5 text-right font-mono text-[12px] tabular-nums"
                                      />
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </FocusStage>
              </AnimatePresence>
            </div>
          )}

          {/* -------------------------------------------------------------- */}
          {/* TAB 4: AI MEMORY (ACTIVE PRESALES PLAYBOOK)                    */}
          {/* -------------------------------------------------------------- */}
          {tab === "memory" && (
            <div className="surface-card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-6 py-4">
                <div>
                  <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                    Active presales playbook &amp; AI memory
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">
                    Pin recurring corrections or commercial policies as SOP rules so AI strictly obeys them across every RFP.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-muted)]">
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{
                      backgroundColor:
                        syncData?.memory_sync_status === "supabase_live"
                          ? "var(--status-ok)"
                          : "var(--text-muted)",
                    }}
                  />
                  {syncData?.memory_sync_status === "supabase_live"
                    ? "Supabase RLS active"
                    : "Local cache"}
                </span>
              </div>

              {/* Filter Chips: All · Pinned SOP · Edit-Diff · Win/Loss · Company · RFP */}
              <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border-hairline)] px-6 py-3">
                {MEMORY_FILTERS.map((mf) => {
                  const active = memoryFilter === mf;
                  const count = memoryFilterCounts[mf] ?? 0;
                  return (
                    <button
                      key={mf}
                      type="button"
                      onClick={() => setMemoryFilter(mf)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium transition-colors cursor-pointer ${
                        active
                          ? "bg-[var(--cta-bg)] text-[var(--cta-fg)]"
                          : "bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {mf === "Pinned SOP" && <Pin className="h-3 w-3" />}
                      <span>{mf}</span>
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          active ? "opacity-75" : "text-[var(--text-muted)]"
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {memories.length === 0 ? (
                <div className="px-6 py-12 text-center">
                  <div className="mx-auto mb-2.5 flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                    <Brain className="h-4.5 w-4.5" />
                  </div>
                  <div className="text-[13.5px] font-medium text-[var(--text-primary)]">
                    No learned memories yet
                  </div>
                  <p className="mt-1 text-[12.5px] text-[var(--text-muted)]">
                    As you refine pricing, record field notes, or mark deal outcomes, insights accumulate here automatically.
                  </p>
                </div>
              ) : filteredMemories.length === 0 ? (
                <div className="px-6 py-10 text-center text-[13px] text-[var(--text-muted)]">
                  No memories match “{memoryFilter}”.
                </div>
              ) : (
                <div>
                  {/* Highlighted Pinned SOP Playbook Section */}
                  {pinnedMemories.length > 0 && (
                    <div className="bg-[var(--accent-soft)]/45 border-b border-[var(--border-hairline)]">
                      <div className="flex items-center justify-between gap-2 px-6 py-2.5 border-b border-[var(--border-hairline)]/70">
                        <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--accent-strong)]">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Pinned SOP playbook
                        </span>
                        <span className="text-[11.5px] text-[var(--text-secondary)] tabular-nums">
                          {pinnedMemories.length} mandatory rule(s) applied to all proposals
                        </span>
                      </div>
                      <div className="divide-y divide-[var(--border-hairline)]/70">
                        {pinnedMemories.map((m) => renderMemoryRow(m, true))}
                      </div>
                    </div>
                  )}

                  {/* Learned Memory Timeline */}
                  {regularMemories.length > 0 && (
                    <div className="divide-y divide-[var(--border-hairline)]">
                      {regularMemories.map((m) => renderMemoryRow(m, false))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </FocusStage>
      </AnimatePresence>
    </div>
  );
}
