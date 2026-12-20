export type OutputLanguage = "id" | "en";
export type CurrencyCode = "IDR" | "USD";
export type ExecutionMode = "free_python" | "live_byok";
export type InputType = "kak" | "tor" | "rfp" | "email_thread" | "handoff";

export interface EvidenceCitation {
  cite_id: string;
  chunk_id?: string;
  filename: string;
  page_number: number;
  excerpt: string;
  source_type?: string;
}

export interface SellerCompanyProfile {
  company_name: string;
  business_unit: string;
  tagline: string;
  core_offerings: string[];
  key_differentiators: string[];
  certifications_sla: string;
  presenter_team: string;
  brand_color?: string;
  brand_logo_data_url?: string;
  proof_points?: string[];
  corporate_template_filename?: string;
  updated_at?: string;
}

export interface ExtractedRequirement {
  req_id: string;
  domain: string;
  priority: "Mandatory (Gugur)" | "Must-Have" | "Should-Have" | "Nice-to-Have";
  summary: string;
  compliance_tags: string[];
  source_page?: number | null;
  source_filename?: string;
}

export interface ComplianceItem {
  clause_id: string;
  category: string;
  requirement: string;
  mandatory_level: "Mandatory (Gugur)" | "Preferred" | "Optional";
  status: "Comply" | "Partial" | "Gap";
  evidence_source: string;
  mitigation_note: string;
  source_page?: number | null;
  evidence_citations?: EvidenceCitation[];
}

export interface AanwijzingQuestion {
  q_id: string;
  topic: string;
  severity: "High" | "Medium" | "Low";
  risk_reason: string;
  question_text: string;
  default_assumption: string;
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

export interface ImplementationPhase {
  phase: string;
  milestone: string;
  owner: string;
  deliverable: string;
  success_kpi: string;
}

export interface BoqLineItem {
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
  unit_cogs_idr?: number;
  line_cogs_idr?: number;
  delivery_cost_ratio: number;
  contract_months: number;
  line_total_idr: number;
  line_total_usd: number;
  gross_margin_pct: number;
  sizing_assumption: string;
  rationale: string;
}

export interface RfpNodeTrace {
  node_id: string;
  node_name: string;
  status: "completed" | "looped" | "skipped" | "failed";
  duration_ms: number;
  summary: string;
}

export interface RfpSlide {
  slide_number: number;
  layout:
    | "cover"
    | "scope_summary"
    | "compliance_matrix"
    | "architecture"
    | "commercial_boq"
    | "aanwijzing_risks"
    | "timeline"
    | "next_steps";
  title: string;
  subtitle: string;
  key_metric_label: string;
  key_metric_value: string;
  bullets: string[];
  speaker_notes: string;
  visual_data: Record<string, unknown>;
}

export interface RfpAnalysisResult {
  run_id: string;
  project_id: string;
  version: number;
  execution_mode: ExecutionMode;
  llm_provider_used: string;
  llm_warning: string;
  seller_company_name: string;
  output_language: OutputLanguage;
  currency: CurrencyCode;
  bid_readiness_score: number;
  bid_recommendation: "Strong Bid" | "Conditional Bid" | "Clarify First";
  revision_count: number;
  pii_redacted_count: number;
  executive_summary: string;
  client_profile_summary: string;
  detected_industry: string;
  detected_contract_months: number;
  contract_months: number;
  discount_pct: number;
  total_otc_idr: number;
  total_mrc_idr: number;
  gross_tco_idr: number;
  discount_idr: number;
  net_tco_idr: number;
  net_tco_usd: number;
  ppn_pct?: number;
  ppn_idr?: number;
  grand_total_with_ppn_idr?: number;
  usd_fx_rate?: number;
  blended_margin_pct: number;
  margin_guardrail_status: "Healthy" | "Tight" | "Approval Needed";
  requirements: ExtractedRequirement[];
  compliance_matrix: ComplianceItem[];
  architecture_overview: string;
  mermaid_diagram: string;
  architecture_decisions: ArchitectureDecision[];
  boq_items: BoqLineItem[];
  aanwijzing_questions: AanwijzingQuestion[];
  risk_register: RiskItem[];
  implementation_plan: ImplementationPhase[];
  slides: RfpSlide[];
  three_persona_critique?: Record<string, unknown>;
  precedent_projects?: Array<{ id?: string; title?: string; client_label?: string; outcome_status?: string; similarity?: number }>;
  evidence_registry?: EvidenceCitation[];
  memory_sources_used: string[];
  node_traces: RfpNodeTrace[];
  architect_notes: string[];
  created_at: string;
  updated_at: string;
}

export type ProjectStage = "INTAKE" | "SHREDDED" | "SOLUTIONING" | "DEAL_DESK" | "READY";

export interface DiscussionTurn {
  msg_id: string;
  role: "assistant" | "user";
  content: string;
  quick_replies?: string[];
  timestamp?: string;
}

export interface ProjectRecord {
  id: string;
  user_id: string;
  title: string;
  client_label: string;
  input_type: string;
  output_language: OutputLanguage;
  currency: CurrencyCode;
  brief_text: string;
  sources: Array<{
    filename?: string;
    title?: string;
    source_type?: string;
    page_count?: number;
    char_count?: number;
    ocr_pages?: number;
    excerpt?: string;
  }>;
  analysis: RfpAnalysisResult | null;
  net_tco: number | null;
  source_origin: "rfp_architect" | "accountpilot_handoff";
  current_stage?: ProjectStage;
  discussion?: DiscussionTurn[];
  shred_summary?: {
    go_no_go_score?: number;
    go_no_go_verdict?: string;
    detected_industry?: string;
    detected_contract_months?: number;
    mandatory_clauses?: Array<{ clause: string; source_page?: number; filename?: string; risk?: string }>;
    scope_highlights?: string[];
    key_risks?: string[];
  } | null;
  outcome_status?: string;
  outcome_reason?: string;
  ppn_pct?: number;
  usd_fx_rate?: number;
  chunk_count?: number;
  ocr_pages_count?: number;
  created_at: string;
  updated_at: string;
}

export interface PortfolioMetrics {
  total_projects: number;
  total_net_tco_idr: number;
  avg_bid_readiness: number | null;
  avg_margin_pct: number | null;
  strong_bid_count: number;
  conditional_count: number;
  draft_count: number;
  handoff_count: number;
}

export interface VaultSummary {
  user_id: string;
  default_provider: "gemini" | "vertex" | "openai";
  embedding_mode: "local_free" | "byok_api";
  has_gemini_key: boolean;
  gemini_key_masked: string;
  gemini_model: string;
  has_openai_key: boolean;
  openai_key_masked: string;
  openai_base_url: string;
  openai_model: string;
  has_vertex_key?: boolean;
  vertex_service_account_email?: string;
  vertex_project_id?: string;
  vertex_location?: string;
  vertex_model?: string;
  shared_suite_vault?: boolean;
}

export interface LearnedMemoryItem {
  memory_id: string;
  account_id: string;
  company_name: string;
  industry: string;
  memory_type: string;
  summary: string;
  pinned?: boolean;
  created_at: string;
}

export interface SuiteSyncData {
  seller_profile?: SellerCompanyProfile;
  profile_sync_status?: string;
  rate_card_source: string;
  rate_card_count: number;
  rate_card: Array<{
    service_id: string;
    name: string;
    treatment: string;
    billing_model: string;
    uom: string;
    currency?: CurrencyCode;
    otc_idr: number;
    mrc_idr: number;
    margin_pct: number;
    floor_margin_pct?: number;
    notes?: string;
  }>;
  kb_source: string;
  kb_count: number;
  kb_documents: Array<{
    doc_id: string;
    filename: string;
    source_type: string;
    page_count: number;
    chunk_count: number;
    embedding_mode: string;
    category?: string;
    preview?: string;
  }>;
  memory_sync_status?: string;
  memories_count?: number;
  memories?: LearnedMemoryItem[];
}

export interface ToastItem {
  id: string;
  type: "success" | "error" | "info";
  message: string;
}
