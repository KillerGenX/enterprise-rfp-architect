export type CurrencyCode = "IDR" | "USD";
export type OutputLanguage = "id" | "en";
export type ProductTreatment =
  | "Connectivity"
  | "Cloud & DC"
  | "ICT Service"
  | "License Software"
  | "Hardware / CPE";
export type BillingModel = "OTC+MRC" | "ARC" | "One-Time" | "Man-Day";

export interface ServiceCatalogItem {
  service_id: string;
  name: string;
  name_id: string;
  category: string;
  category_id: string;
  treatment: ProductTreatment;
  billing_model: BillingModel;
  description: string;
  description_id: string;
  compliance: string[];
  sla_uptime_pct: number;
  unit: string;
  unit_id: string;
  default_qty: number;
  monthly_opex_usd: number;
  one_time_capex_usd: number;
  annual_price_usd: number;
  monthly_opex_idr: number;
  one_time_capex_idr: number;
  annual_price_idr: number;
  delivery_cost_ratio: number;
  keywords: string[];
}

export interface SampleRFPSummary {
  sample_id: string;
  title: string;
  filename: string;
  input_type: "kak" | "tor" | "email_thread" | "rfp";
  language: OutputLanguage;
  content: string;
}

export interface PIIRedactionReport {
  pii_detected: boolean;
  total_redactions: number;
  redactions_by_type: Record<string, number>;
  sanitized_preview: string;
}

export interface IngestedSourceSummary {
  filename: string;
  source_type: string;
  page_count: intOrNum;
  char_count: number;
  email_metadata?: Record<string, string | string[]> | null;
}

type intOrNum = number;

export interface IngestResponse {
  detected_input_mode: string;
  sources: IngestedSourceSummary[];
  pii_report: PIIRedactionReport;
  sanitized_text: string;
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
  source_doc: string;
}

export interface KBDocumentSummary {
  doc_id: string;
  user_id: string;
  filename: string;
  source_type: string;
  page_count: number;
  chunk_count: number;
  embedding_mode: "local_free" | "byok_api";
  embedding_dim: number;
  created_at: string;
}

export interface KBCitationHit {
  chunk_id: string;
  doc_id: string;
  filename: string;
  page_number: number;
  snippet: string;
  bm25_score: number;
  vector_score: number;
  hybrid_rrf_score: number;
  embedding_mode: string;
}

export interface MaskedCredentialsResponse {
  user_id: string;
  is_authenticated: boolean;
  default_provider: "gemini" | "openai";
  embedding_mode: "local_free" | "byok_api";
  has_gemini_key: boolean;
  gemini_key_masked: string;
  gemini_model: string;
  has_openai_key: boolean;
  openai_key_masked: string;
  openai_base_url: string;
  openai_model: string;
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
  treatment: ProductTreatment;
  billing_model: BillingModel;
  unit: string;
  quantity: number;
  one_time_capex: number;
  monthly_opex: number;
  annual_opex: number;
  contract_tco: number;
  contract_delivery_cost: number;
  gross_margin: number;
  gross_margin_pct: number;
}

export interface TreatmentSummary {
  treatment: ProductTreatment;
  item_count: number;
  gross_tco: number;
  delivery_cost: number;
  gross_margin: number;
  gross_margin_pct: number;
  share_pct: number;
}

export interface TCOBreakdown {
  currency: CurrencyCode;
  usd_to_idr_rate: number;
  contract_months: number;
  discount_pct: number;
  line_items: LineItemFinancials[];
  treatment_breakdown: TreatmentSummary[];
  total_capex: number;
  total_monthly_opex: number;
  year_1_cost: number;
  year_2_cost: number;
  year_3_cost: number;
  gross_contract_tco: number;
  discount_amount: number;
  net_contract_tco: number;
  provider_contract_cost: number;
  provider_gross_margin: number;
  provider_gross_margin_pct: number;
  estimated_annual_client_savings: number;
  contract_client_net_benefit: number;
  client_roi_pct: number;
  payback_months: number | null;
  budget_ceiling: number | null;
  within_budget: boolean | null;
  budget_variance: number | null;
}

export interface SolutionBlueprintResponse {
  blueprint_id: string;
  mode_used: "demo" | "live";
  provider_used: string;
  output_language: OutputLanguage;
  currency: CurrencyCode;
  detected_input_mode: string;
  input_sources: IngestedSourceSummary[];
  client_label: string;
  executive_summary: string;
  pii_report: PIIRedactionReport;
  requirements: ExtractedRequirement[];
  compliance_frameworks: string[];
  matched_services: CatalogCitation[];
  kb_citations: KBCitationHit[];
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
  input_sources?: IngestedSourceSummary[];
  output_language: OutputLanguage;
  currency: CurrencyCode;
  usd_to_idr_rate?: number;
  mode: "demo" | "live";
  llm_provider?: "gemini" | "openai";
  api_key_override?: string;
  top_k?: number;
  discount_pct?: number;
  budget_ceiling?: number | null;
  estimated_annual_client_savings?: number | null;
}

export interface TCOSimulateRequest {
  items: { service_id: string; quantity: number }[];
  currency: CurrencyCode;
  output_language: OutputLanguage;
  usd_to_idr_rate?: number;
  contract_months: number;
  discount_pct: number;
  estimated_annual_client_savings: number;
  budget_ceiling: number | null;
}

export interface AuthSession {
  userId: string;
  email: string;
  accessToken?: string;
  authType: "supabase" | "local_workspace";
}

export interface ProjectRecord {
  id: string;
  user_id: string;
  title: string;
  client_label: string;
  input_type: "kak" | "tor" | "email_thread" | "rfp" | string;
  output_language: OutputLanguage;
  currency: CurrencyCode;
  brief_text: string;
  sources: IngestedSourceSummary[];
  blueprint: SolutionBlueprintResponse | null;
  net_tco: number | null;
  created_at: string;
  updated_at: string;
}
