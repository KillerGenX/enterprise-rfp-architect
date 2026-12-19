import type {
  AnalyzeRFPRequest,
  SampleRFPSummary,
  SolutionBlueprintResponse,
  TCOBreakdown,
  TCOSimulateRequest,
} from "./types";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://localhost:8000";

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const err = await res.json();
      detail = err.detail || detail;
    } catch {
      // ignore non-json errors
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export async function fetchSampleRFPs(): Promise<SampleRFPSummary[]> {
  const res = await fetch(`${API_BASE}/api/v1/samples`, { cache: "no-store" });
  return handleResponse<SampleRFPSummary[]>(res);
}

export async function analyzeRFP(
  payload: AnalyzeRFPRequest
): Promise<SolutionBlueprintResponse> {
  const res = await fetch(`${API_BASE}/api/v1/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<SolutionBlueprintResponse>(res);
}

export async function simulateTCO(
  payload: TCOSimulateRequest
): Promise<TCOBreakdown> {
  const res = await fetch(`${API_BASE}/api/v1/tco/simulate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<TCOBreakdown>(res);
}

export async function exportBlueprintMarkdown(
  blueprint: SolutionBlueprintResponse
): Promise<string> {
  const res = await fetch(`${API_BASE}/api/v1/export/markdown`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(blueprint),
  });
  if (!res.ok) {
    throw new Error(`Export failed (HTTP ${res.status})`);
  }
  return res.text();
}

export function getApiBaseUrl(): string {
  return API_BASE;
}
