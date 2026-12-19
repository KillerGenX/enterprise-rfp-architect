export interface ServiceCatalogItem {
  service_id: string;
  name: string;
  category: string;
  description: string;
  compliance: string[];
  sla_uptime_pct: number;
  unit: string;
  monthly_opex_usd: number;
  one_time_capex_usd: number;
  delivery_cost_ratio: number;
  keywords: string[];
}

export interface SampleRFPSummary {
  sample_id: string;
  title: string;
  filename: string;
  content: string;
}

export interface PIIRedactionReport {
  pii_detected: boolean;
  total_redactions: number;
  redactions_by_type: Record<string, number>;
  sanitized_preview: string;
}

export interface CatalogCitation {
  service_id: string;
  name: string;
  category: string;
  unit: string;
  sla_uptime_pct: number;
  compliance: string[];
  bm25_score: number;
  semantic_score: number;
  hybrid_rrf_score: number;
  matched_terms: string[];
  recommended_quantity: number;
  rationale: string;
}

export interface ExtractedRequirement {
  req_id: string;
  domain: string;
  priority: "Must-Have" | "Should-Have" | "Nice-to-Have";
  summary: string;
  compliance_tags: string[];
}

export interface ArchitectureDecision {
  adr_id: string;
  title: string;
  decision: string;
  rationale: string;
  trade_off: string;
}

export interface RiskItem {
  risk_id: string;
  category: "Technical" | "Security/Compliance" | "Delivery" | "Commercial";
  severity: "High" | "Medium" | "Low";
  description: string;
  mitigation: string;
}

export interface LineItemFinancials {
  service_id: string;
  name: string;
  category: string;
  unit: string;
  quantity: number;
  one_time_capex_usd: number;
  monthly_opex_usd: number;
  annual_opex_usd: number;
  three_year_tco_usd: number;
  three_year_delivery_cost_usd: number;
  gross_margin_usd: number;
  gross_margin_pct: number;
}

export interface TCOBreakdown {
  contract_months: number;
  discount_pct: number;
  line_items: LineItemFinancials[];
  total_capex_usd: number;
  total_monthly_opex_usd: number;
  year_1_cost_usd: number;
  year_2_cost_usd: number;
  year_3_cost_usd: number;
  gross_three_year_tco_usd: number;
  discount_amount_usd: number;
  net_three_year_tco_usd: number;
  provider_three_year_cost_usd: number;
  provider_gross_margin_usd: number;
  provider_gross_margin_pct: number;
  estimated_annual_client_savings_usd: number;
  three_year_client_net_benefit_usd: number;
  client_roi_pct: number;
  payback_months: number | null;
  budget_ceiling_usd: number | null;
  within_budget: boolean | null;
  budget_variance_usd: number | null;
}

export interface SolutionBlueprintResponse {
  blueprint_id: string;
  mode_used: "demo" | "live";
  provider_used: string;
  client_label: string;
  executive_summary: string;
  pii_report: PIIRedactionReport;
  requirements: ExtractedRequirement[];
  compliance_frameworks: string[];
  matched_services: CatalogCitation[];
  mermaid_architecture: string;
  architecture_decisions: ArchitectureDecision[];
  risk_register: RiskItem[];
  tco_financials: TCOBreakdown;
  discovery_questions: string[];
  llm_notes: string | null;
}

export interface AnalyzeRFPRequest {
  rfp_text: string;
  client_name?: string;
  mode: "demo" | "live";
  llm_provider?: "gemini" | "openai";
  api_key_override?: string;
  top_k?: number;
  discount_pct?: number;
  budget_ceiling_usd?: number | null;
  estimated_annual_client_savings_usd?: number | null;
}

export interface TCOSimulateRequest {
  items: { service_id: string; quantity: number }[];
  contract_months: number;
  discount_pct: number;
  estimated_annual_client_savings_usd: number;
  budget_ceiling_usd: number | null;
}
