import type {
  AnalyzeRFPRequest,
  AuthSession,
  CurrencyCode,
  IngestResponse,
  KBCitationHit,
  KBDocumentSummary,
  MaskedCredentialsResponse,
  OutputLanguage,
  ProjectRecord,
  SampleRFPSummary,
  ServiceCatalogItem,
  SolutionBlueprintResponse,
  TCOBreakdown,
  TCOSimulateRequest,
} from "./types";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://localhost:8000";

function authHeaders(session: AuthSession | null): Record<string, string> {
  if (!session) return {};
  if (session.authType === "supabase" && session.accessToken) {
    return { Authorization: `Bearer ${session.accessToken}` };
  }
  return { "X-Workspace-User": session.userId };
}

async function handleJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const err = await res.json();
      detail = err.detail || detail;
    } catch {
      // ignore non-json
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export function formatMoney(
  amount: number,
  currency: CurrencyCode = "IDR",
  compact = false
): string {
  const sign = amount < 0 ? "-" : "";
  const abs = Math.abs(amount);
  if (currency === "IDR") {
    if (compact) {
      if (abs >= 1_000_000_000) {
        return `${sign}Rp ${(abs / 1_000_000_000).toLocaleString("id-ID", {
          maximumFractionDigits: 2,
        })} M`;
      }
      if (abs >= 1_000_000) {
        return `${sign}Rp ${(abs / 1_000_000).toLocaleString("id-ID", {
          maximumFractionDigits: 1,
        })} Jt`;
      }
    }
    return `${sign}Rp ${Math.round(abs).toLocaleString("id-ID")}`;
  }
  if (compact && abs >= 1_000_000) {
    return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  }
  return `${sign}$${Math.round(abs).toLocaleString("en-US")}`;
}

export async function fetchSampleRFPs(): Promise<SampleRFPSummary[]> {
  const res = await fetch(`${API_BASE}/api/v1/samples`, { cache: "no-store" });
  return handleJson<SampleRFPSummary[]>(res);
}

export async function ingestDocuments(
  pastedText: string,
  files: File[]
): Promise<IngestResponse> {
  const fd = new FormData();
  fd.append("pasted_text", pastedText);
  for (const f of files) {
    fd.append("files", f);
  }
  const res = await fetch(`${API_BASE}/api/v1/ingest`, {
    method: "POST",
    body: fd,
  });
  return handleJson<IngestResponse>(res);
}

export async function analyzeRFP(
  payload: AnalyzeRFPRequest,
  session: AuthSession | null
): Promise<SolutionBlueprintResponse> {
  const res = await fetch(`${API_BASE}/api/v1/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders(session) },
    body: JSON.stringify(payload),
  });
  return handleJson<SolutionBlueprintResponse>(res);
}

export async function simulateTCO(
  payload: TCOSimulateRequest
): Promise<TCOBreakdown> {
  const res = await fetch(`${API_BASE}/api/v1/tco/simulate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleJson<TCOBreakdown>(res);
}

export async function exportDeliverable(
  blueprint: SolutionBlueprintResponse,
  format: "pptx" | "pdf" | "xlsx" | "markdown"
): Promise<{ blob: Blob; filename: string }> {
  const res = await fetch(`${API_BASE}/api/v1/export/${format}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(blueprint),
  });
  if (!res.ok) {
    throw new Error(`Export ${format.toUpperCase()} failed (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  const ext = format === "markdown" ? "md" : format;
  return {
    blob,
    filename: `${blueprint.blueprint_id.toLowerCase()}-proposal.${ext}`,
  };
}

// --- Dynamic Knowledge Base (RAG Studio) ---

export async function listKBDocuments(
  session: AuthSession | null
): Promise<KBDocumentSummary[]> {
  const res = await fetch(`${API_BASE}/api/v1/kb/documents`, {
    headers: authHeaders(session),
    cache: "no-store",
  });
  return handleJson<KBDocumentSummary[]>(res);
}

export async function uploadKBDocument(
  file: File,
  embeddingMode: "local_free" | "byok_api",
  apiProvider: "gemini" | "openai",
  session: AuthSession | null
): Promise<KBDocumentSummary> {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("embedding_mode", embeddingMode);
  fd.append("api_provider", apiProvider);
  const res = await fetch(`${API_BASE}/api/v1/kb/documents`, {
    method: "POST",
    headers: authHeaders(session),
    body: fd,
  });
  return handleJson<KBDocumentSummary>(res);
}

export async function deleteKBDocument(
  docId: string,
  session: AuthSession | null
): Promise<void> {
  const res = await fetch(`${API_BASE}/api/v1/kb/documents/${docId}`, {
    method: "DELETE",
    headers: authHeaders(session),
  });
  if (!res.ok) throw new Error(`Delete failed (HTTP ${res.status})`);
}

export async function searchKBDocuments(
  query: string,
  session: AuthSession | null,
  topK = 5
): Promise<KBCitationHit[]> {
  const res = await fetch(`${API_BASE}/api/v1/kb/search`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders(session) },
    body: JSON.stringify({ query, top_k: topK }),
  });
  return handleJson<KBCitationHit[]>(res);
}

// --- Multi-User Encrypted BYOK Credential Vault ---

export async function fetchCredentials(
  session: AuthSession | null
): Promise<MaskedCredentialsResponse> {
  const res = await fetch(`${API_BASE}/api/v1/credentials`, {
    headers: authHeaders(session),
    cache: "no-store",
  });
  return handleJson<MaskedCredentialsResponse>(res);
}

export async function saveCredentials(
  payload: {
    default_provider: "gemini" | "openai";
    embedding_mode: "local_free" | "byok_api";
    gemini_api_key?: string;
    openai_api_key?: string;
    openai_base_url?: string;
    gemini_model?: string;
    openai_model?: string;
  },
  session: AuthSession | null
): Promise<MaskedCredentialsResponse> {
  const res = await fetch(`${API_BASE}/api/v1/credentials`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...authHeaders(session) },
    body: JSON.stringify(payload),
  });
  return handleJson<MaskedCredentialsResponse>(res);
}

export async function clearCredentials(
  session: AuthSession | null
): Promise<void> {
  const res = await fetch(`${API_BASE}/api/v1/credentials`, {
    method: "DELETE",
    headers: authHeaders(session),
  });
  if (!res.ok) throw new Error(`Clear failed (HTTP ${res.status})`);
}

export function getApiBaseUrl(): string {
  return API_BASE;
}

// --- Persistent Per-Project Thread History (v3.0) ---

export async function listProjects(
  session: AuthSession | null
): Promise<ProjectRecord[]> {
  const res = await fetch(`${API_BASE}/api/v1/projects`, {
    headers: authHeaders(session),
    cache: "no-store",
  });
  return handleJson<ProjectRecord[]>(res);
}

export async function createProject(
  payload: {
    title: string;
    client_label?: string;
    input_type: "kak" | "tor" | "email_thread" | "rfp";
    output_language: OutputLanguage;
    currency: CurrencyCode;
    brief_text?: string;
  },
  session: AuthSession | null
): Promise<ProjectRecord> {
  const res = await fetch(`${API_BASE}/api/v1/projects`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders(session) },
    body: JSON.stringify(payload),
  });
  return handleJson<ProjectRecord>(res);
}

export async function updateProject(
  projectId: string,
  payload: {
    title?: string;
    client_label?: string;
    output_language?: OutputLanguage;
    currency?: CurrencyCode;
    brief_text?: string;
    sources?: ProjectRecord["sources"];
    blueprint?: SolutionBlueprintResponse | null;
  },
  session: AuthSession | null
): Promise<ProjectRecord> {
  const res = await fetch(`${API_BASE}/api/v1/projects/${projectId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...authHeaders(session) },
    body: JSON.stringify(payload),
  });
  return handleJson<ProjectRecord>(res);
}

export async function deleteProject(
  projectId: string,
  session: AuthSession | null
): Promise<void> {
  const res = await fetch(`${API_BASE}/api/v1/projects/${projectId}`, {
    method: "DELETE",
    headers: authHeaders(session),
  });
  if (!res.ok) throw new Error(`Delete project failed (HTTP ${res.status})`);
}

// --- Dynamic Multi-Treatment Product Catalog & Rate Card (v4.0) ---

export async function listCatalog(
  session: AuthSession | null
): Promise<ServiceCatalogItem[]> {
  const res = await fetch(`${API_BASE}/api/v1/catalog`, {
    headers: authHeaders(session),
    cache: "no-store",
  });
  return handleJson<ServiceCatalogItem[]>(res);
}

export async function upsertCatalogItem(
  item: ServiceCatalogItem,
  session: AuthSession | null
): Promise<ServiceCatalogItem> {
  const res = await fetch(`${API_BASE}/api/v1/catalog`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders(session) },
    body: JSON.stringify(item),
  });
  return handleJson<ServiceCatalogItem>(res);
}

export async function deleteCatalogItem(
  serviceId: string,
  session: AuthSession | null
): Promise<void> {
  const res = await fetch(`${API_BASE}/api/v1/catalog/${encodeURIComponent(serviceId)}`, {
    method: "DELETE",
    headers: authHeaders(session),
  });
  if (!res.ok) throw new Error(`Delete SKU failed (HTTP ${res.status})`);
}

export async function clearCatalog(session: AuthSession | null): Promise<void> {
  const res = await fetch(`${API_BASE}/api/v1/catalog`, {
    method: "DELETE",
    headers: authHeaders(session),
  });
  if (!res.ok) throw new Error(`Clear catalog failed (HTTP ${res.status})`);
}

export async function seedStarterCatalog(
  session: AuthSession | null
): Promise<ServiceCatalogItem[]> {
  const res = await fetch(`${API_BASE}/api/v1/catalog/seed-starter`, {
    method: "POST",
    headers: authHeaders(session),
  });
  return handleJson<ServiceCatalogItem[]>(res);
}

export async function importCatalogSource(
  params: { file?: File | null; pastedText?: string; autoSave?: boolean },
  session: AuthSession | null
): Promise<ServiceCatalogItem[]> {
  const fd = new FormData();
  if (params.file) fd.append("file", params.file);
  if (params.pastedText) fd.append("pasted_text", params.pastedText);
  fd.append("auto_save", params.autoSave ? "true" : "false");
  const res = await fetch(`${API_BASE}/api/v1/catalog/import`, {
    method: "POST",
    headers: authHeaders(session),
    body: fd,
  });
  return handleJson<ServiceCatalogItem[]>(res);
}
