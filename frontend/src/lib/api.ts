import type {
  CurrencyCode,
  EvidenceCitation,
  ExecutionMode,
  InputType,
  LearnedMemoryItem,
  OutputLanguage,
  PortfolioMetrics,
  ProjectRecord,
  RfpAnalysisResult,
  SellerCompanyProfile,
  SuiteSyncData,
  VaultSummary,
} from "./types";

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

function buildHeaders(token?: string | null, isJson = true): HeadersInit {
  const h: Record<string, string> = {};
  if (isJson) h["Content-Type"] = "application/json";
  if (token) h["Authorization"] = `Bearer ${token}`;
  return h;
}

async function req<T>(path: string, init: RequestInit = {}, token?: string | null): Promise<T> {
  const isForm = init.body instanceof FormData;
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...buildHeaders(token, !isForm),
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
    throw new Error(err.detail || `Request failed (${res.status})`);
  }
  return res.json();
}

export interface StreamProgressEvent {
  type: "progress" | "heartbeat" | "complete" | "error";
  step?: string;
  status?: "running" | "done" | "error";
  message?: string;
  detail?: string;
  elapsed_s?: number;
  payload?: unknown;
}

async function consumeSsePost<T>(
  path: string,
  body: Record<string, unknown>,
  token: string | null | undefined,
  onEvent: (evt: StreamProgressEvent) => void,
): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: buildHeaders(token, true),
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
    throw new Error(err.detail || `Request failed (${res.status})`);
  }
  const reader = res.body?.getReader();
  if (!reader) throw new Error("Streaming response unavailable.");

  const decoder = new TextDecoder();
  let buffer = "";
  let finalPayload: T | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";
    for (const part of parts) {
      const line = part.split("\n").find((l) => l.startsWith("data: "));
      if (!line) continue;
      const evt = JSON.parse(line.slice(6)) as StreamProgressEvent;
      onEvent(evt);
      if (evt.type === "error") {
        throw new Error(evt.message || "Live AI stream error");
      }
      if (evt.type === "complete") {
        finalPayload = evt.payload as T;
      }
    }
  }
  if (!finalPayload) throw new Error("Stream ended before analysis completed.");
  return finalPayload;
}

export async function downloadFile(path: string, filename: string, token?: string | null): Promise<void> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "GET",
    headers: buildHeaders(token, false),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: `Download failed (${res.status})` }));
    throw new Error(err.detail || "Export failed");
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function formatMoney(idr: number, currency: CurrencyCode = "IDR"): string {
  if (!Number.isFinite(idr) || idr <= 0) return currency === "USD" ? "USD 0" : "Rp 0";
  if (currency === "USD") {
    const usd = idr / 16000;
    if (usd >= 1_000_000) return `USD ${(usd / 1_000_000).toFixed(2)}M`;
    if (usd >= 1_000) return `USD ${(usd / 1_000).toFixed(1)}K`;
    return `USD ${Math.round(usd).toLocaleString("en-US")}`;
  }
  if (idr >= 1_000_000_000) return `Rp ${(idr / 1_000_000_000).toFixed(2)} M`;
  if (idr >= 1_000_000) return `Rp ${Math.round(idr / 1_000_000)} Jt`;
  return `Rp ${Math.round(idr).toLocaleString("id-ID")}`;
}

export function companyMonogram(name: string): string {
  const words = (name || "")
    .replace(/^(PT|CV|RS|RSU|Bank|KAK|TOR|RFP|\[Pitch Handoff\])\s+/i, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  return (words[0] || name || "RF").slice(0, 2).toUpperCase();
}

export const api = {
  health: (token?: string | null) => req<Record<string, unknown>>("/api/v1/health", {}, token),

  listProjects: (token?: string | null) =>
    req<{ projects: ProjectRecord[]; metrics: PortfolioMetrics }>("/api/v1/projects", {}, token),

  getProject: (projectId: string, token?: string | null) =>
    req<{ project: ProjectRecord }>(`/api/v1/projects/${projectId}`, {}, token),

  deleteProject: (projectId: string, token?: string | null) =>
    req<{ deleted: boolean }>(`/api/v1/projects/${projectId}`, { method: "DELETE" }, token),

  launchProjectStream: (
    payload: {
      title: string;
      client_label?: string;
      brief_text?: string;
      input_type: InputType;
      execution_mode: ExecutionMode;
      output_language: OutputLanguage;
      currency: CurrencyCode;
      contract_months: number;
      discount_pct?: number;
    },
    token: string | null | undefined,
    onEvent: (evt: StreamProgressEvent) => void,
  ) =>
    consumeSsePost<{ project: ProjectRecord; analysis: RfpAnalysisResult }>(
      "/api/v1/projects/launch-stream",
      payload as unknown as Record<string, unknown>,
      token,
      onEvent,
    ),

  launchProjectWithFiles: (
    payload: {
      title: string;
      client_label?: string;
      brief_text?: string;
      input_type: InputType;
      execution_mode: ExecutionMode;
      output_language: OutputLanguage;
      currency: CurrencyCode;
      contract_months: number;
      discount_pct?: number;
      files: File[];
    },
    token?: string | null,
  ) => {
    const fd = new FormData();
    fd.append("title", payload.title);
    fd.append("client_label", payload.client_label || "");
    fd.append("brief_text", payload.brief_text || "");
    fd.append("input_type", payload.input_type);
    fd.append("execution_mode", payload.execution_mode);
    fd.append("output_language", payload.output_language);
    fd.append("currency", payload.currency);
    fd.append("contract_months", String(payload.contract_months));
    fd.append("discount_pct", String(payload.discount_pct || 0));
    payload.files.forEach((f) => fd.append("files", f));
    return req<{ project: ProjectRecord; analysis: RfpAnalysisResult }>(
      "/api/v1/projects/launch-with-files",
      { method: "POST", body: fd },
      token,
    );
  },

  analyzeProjectStream: (
    projectId: string,
    payload: {
      execution_mode: ExecutionMode;
      output_language: OutputLanguage;
      currency: CurrencyCode;
      contract_months?: number;
      discount_pct?: number;
      architect_note?: string;
    },
    token: string | null | undefined,
    onEvent: (evt: StreamProgressEvent) => void,
  ) =>
    consumeSsePost<{ project: ProjectRecord; analysis: RfpAnalysisResult }>(
      `/api/v1/projects/${projectId}/analyze-stream`,
      payload as unknown as Record<string, unknown>,
      token,
      onEvent,
    ),

  uploadProjectSources: (projectId: string, files: File[], token?: string | null) => {
    const fd = new FormData();
    files.forEach((f) => fd.append("files", f));
    return req<{ files_processed: string[]; project: ProjectRecord }>(
      `/api/v1/projects/${projectId}/sources/upload`,
      { method: "POST", body: fd },
      token,
    );
  },

  addProjectNote: (projectId: string, title: string, content: string, token?: string | null) =>
    req<{ project: ProjectRecord }>(
      `/api/v1/projects/${projectId}/sources/note`,
      { method: "POST", body: JSON.stringify({ title, content }) },
      token,
    ),

  saveBoqBuilder: (
    projectId: string,
    payload: {
      contract_months: number;
      discount_pct: number;
      ppn_pct?: number;
      usd_fx_rate?: number;
      items: Array<{
        treatment: string;
        solution_name: string;
        matched_sku: string;
        pricing_source: "catalog" | "ai_estimate";
        billing_model: string;
        currency?: CurrencyCode;
        unit_count: number;
        unit_label: string;
        unit_otc_idr: number;
        unit_monthly_idr: number;
        unit_cogs_idr?: number | null;
        delivery_cost_ratio: number;
        sizing_assumption: string;
        rationale: string;
      }>;
    },
    token?: string | null,
  ) =>
    req<{ project: ProjectRecord; analysis: RfpAnalysisResult }>(
      `/api/v1/projects/${projectId}/boq-builder`,
      { method: "PUT", body: JSON.stringify(payload) },
      token,
    ),

  // v6.0 Guided Tender Shredding, Discussion, Grounded Q&A & Outcome Learning
  shredProject: (
    payload: {
      title: string;
      client_label?: string;
      brief_text?: string;
      input_type: InputType;
      output_language: OutputLanguage;
      currency: CurrencyCode;
      execution_mode: ExecutionMode;
      files?: File[];
    },
    token?: string | null,
  ) => {
    const fd = new FormData();
    fd.append("title", payload.title);
    fd.append("client_label", payload.client_label || "");
    fd.append("brief_text", payload.brief_text || "");
    fd.append("input_type", payload.input_type);
    fd.append("output_language", payload.output_language);
    fd.append("currency", payload.currency);
    fd.append("execution_mode", payload.execution_mode);
    (payload.files || []).forEach((f) => fd.append("files", f));
    return req<{ project: ProjectRecord }>(
      "/api/v1/projects/shred",
      { method: "POST", body: fd },
      token,
    );
  },

  discussProject: (
    projectId: string,
    payload: { message: string; execution_mode: ExecutionMode },
    token?: string | null,
  ) =>
    req<{
      project: ProjectRecord;
      reply: {
        msg_id: string;
        role: string;
        content: string;
        quick_replies?: string[];
        timestamp?: string;
      };
    }>(
      `/api/v1/projects/${projectId}/discuss`,
      { method: "POST", body: JSON.stringify(payload) },
      token,
    ),

  askTender: (
    projectId: string,
    payload: { question: string; execution_mode: ExecutionMode; top_k?: number },
    token?: string | null,
  ) =>
    req<{
      question: string;
      answer: string;
      citations: EvidenceCitation[];
      provider_used: string;
    }>(
      `/api/v1/projects/${projectId}/ask`,
      { method: "POST", body: JSON.stringify(payload) },
      token,
    ),

  recordProjectOutcome: (
    projectId: string,
    payload: { outcome_status: string; outcome_reason?: string },
    token?: string | null,
  ) =>
    req<{ project: ProjectRecord }>(
      `/api/v1/projects/${projectId}/outcome`,
      { method: "POST", body: JSON.stringify(payload) },
      token,
    ),

  // Unified My Company & Shared Suite (100% synced with App #2)
  suiteSync: (token?: string | null) => req<SuiteSyncData>("/api/v1/suite/sync", {}, token),

  autoResearchCompany: (
    payload: { company_name: string; website_url?: string },
    token?: string | null,
  ) =>
    req<{
      seller_profile: SellerCompanyProfile;
      profile_sync_status: string;
      model_used: string;
      suggested_catalog?: Array<{
        service_id: string;
        name: string;
        treatment: string;
        billing_model: string;
        uom: string;
        otc_idr: number;
        mrc_idr: number;
        margin_pct: number;
        notes: string;
      }>;
    }>(
      "/api/v1/company/auto-research",
      { method: "POST", body: JSON.stringify(payload) },
      token,
    ),

  saveCompanyProfile: (profile: SellerCompanyProfile, token?: string | null) =>
    req<{ seller_profile: SellerCompanyProfile; profile_sync_status: string }>(
      "/api/v1/company/profile",
      { method: "PUT", body: JSON.stringify(profile) },
      token,
    ),

  uploadCompanyDocs: (files: File[], token?: string | null, category = "general") => {
    const fd = new FormData();
    fd.append("category", category);
    files.forEach((f) => fd.append("files", f));
    return req<{ added: unknown[]; kb_count: number }>("/api/v1/company/documents", { method: "POST", body: fd }, token);
  },

  uploadCompanyTemplate: (file: File, token?: string | null) => {
    const fd = new FormData();
    fd.append("file", file);
    return req<{ seller_profile: SellerCompanyProfile }>(
      "/api/v1/company/template",
      { method: "POST", body: fd },
      token,
    );
  },

  testKbQa: (
    payload: { question: string; category?: string; top_k?: number },
    token?: string | null,
  ) =>
    req<{
      question: string;
      answer: string;
      citations: EvidenceCitation[];
      provider_used: string;
    }>(
      "/api/v1/company/kb/qa",
      { method: "POST", body: JSON.stringify(payload) },
      token,
    ),

  deleteCompanyDoc: (docId: string, token?: string | null) =>
    req<{ deleted: boolean }>(`/api/v1/company/documents/${docId}`, { method: "DELETE" }, token),

  searchCompanyKb: (query: string, topK = 6, token?: string | null) =>
    req<{
      query: string;
      count: number;
      hits: Array<{ chunk_id: string; doc_id: string; filename: string; page_number: number; content: string; score: number; source: string }>;
    }>("/api/v1/company/kb/search", { method: "POST", body: JSON.stringify({ query, top_k: topK }) }, token),

  addCompanyCatalogItem: (payload: Record<string, unknown>, token?: string | null) =>
    req<{ item: unknown; rate_card_count: number }>(
      "/api/v1/company/catalog",
      { method: "POST", body: JSON.stringify(payload) },
      token,
    ),

  deleteCompanyCatalogItem: (serviceId: string, token?: string | null) =>
    req<{ deleted: boolean }>(`/api/v1/company/catalog/${encodeURIComponent(serviceId)}`, { method: "DELETE" }, token),

  saveCatalogBulk: (
    items: Array<{
      service_id: string;
      name: string;
      treatment: string;
      billing_model: string;
      uom: string;
      otc_idr: number;
      mrc_idr: number;
      margin_pct: number;
      notes?: string;
    }>,
    token?: string | null,
  ) =>
    req<{ saved_count: number; rate_card_count: number }>(
      "/api/v1/company/catalog/bulk",
      { method: "POST", body: JSON.stringify({ items }) },
      token,
    ),

  extractCatalogFromFile: (file: File, token?: string | null) => {
    const fd = new FormData();
    fd.append("file", file);
    return req<{
      summary: string;
      source_name: string;
      model_used: string;
      items: Array<{
        service_id: string;
        name: string;
        treatment: string;
        billing_model: string;
        uom: string;
        otc_idr: number;
        mrc_idr: number;
        margin_pct: number;
        notes: string;
      }>;
    }>("/api/v1/company/catalog/extract-file", { method: "POST", body: fd }, token);
  },

  extractCatalogFromText: (text: string, sourceName = "Pasted Quotation", token?: string | null) =>
    req<{
      summary: string;
      source_name: string;
      model_used: string;
      items: Array<{
        service_id: string;
        name: string;
        treatment: string;
        billing_model: string;
        uom: string;
        otc_idr: number;
        mrc_idr: number;
        margin_pct: number;
        notes: string;
      }>;
    }>("/api/v1/company/catalog/extract-text", { method: "POST", body: JSON.stringify({ text, source_name: sourceName }) }, token),

  deleteCatalogSku: (serviceId: string, token?: string | null) =>
    req<{ deleted: boolean }>(`/api/v1/company/catalog/${encodeURIComponent(serviceId)}`, { method: "DELETE" }, token),

  pinMemory: (memoryId: string, pinned: boolean, token?: string | null) =>
    req<{ memory: LearnedMemoryItem }>(
      `/api/v1/memory/${memoryId}/pin`,
      { method: "PUT", body: JSON.stringify({ pinned }) },
      token,
    ),

  deleteMemory: (memoryId: string, token?: string | null) =>
    req<{ deleted: boolean }>(`/api/v1/memory/${memoryId}`, { method: "DELETE" }, token),

  // Shared Encrypted BYOK Vault (Vertex AI + Gemini + OpenAI + Live Model Scanner)
  getVault: (token?: string | null) => req<VaultSummary>("/api/v1/vault", {}, token),

  saveVault: (
    payload: {
      default_provider: "gemini" | "vertex" | "openai";
      embedding_mode?: "local_free" | "byok_api";
      gemini_api_key?: string;
      openai_api_key?: string;
      openai_base_url?: string;
      gemini_model?: string;
      openai_model?: string;
      vertex_service_account_json?: string;
      vertex_project_id?: string;
      vertex_location?: string;
      vertex_model?: string;
    },
    token?: string | null,
  ) => req<VaultSummary>("/api/v1/vault", { method: "POST", body: JSON.stringify(payload) }, token),

  scanVaultModels: (
    payload: {
      provider: "gemini" | "vertex" | "openai";
      api_key?: string;
      openai_base_url?: string;
      vertex_service_account_json?: string;
      vertex_project_id?: string;
      vertex_location?: string;
    },
    token?: string | null,
  ) =>
    req<{ provider: string; count: number; models: Array<{ id: string; label: string; meta: string }> }>(
      "/api/v1/vault/models",
      { method: "POST", body: JSON.stringify(payload) },
      token,
    ),

  clearVault: (token?: string | null) => req<{ cleared: boolean }>("/api/v1/vault", { method: "DELETE" }, token),
};
