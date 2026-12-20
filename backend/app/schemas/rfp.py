"""Domain schemas for RFP Architect v5.0 (Unified with AccountPilot Shared Supabase Suite)."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

CurrencyCode = Literal["IDR", "USD"]
OutputLanguage = Literal["id", "en"]
ExecutionMode = Literal["free_python", "live_byok"]
ProductTreatment = Literal[
    "Connectivity",
    "Cloud & DC",
    "ICT Service",
    "License Software",
    "Hardware / CPE",
]
BillingModel = Literal["OTC+MRC", "MRC (OpEx)", "ARC", "One-Time", "Man-Day"]
InputType = Literal["kak", "tor", "rfp", "email_thread", "handoff"]


# ==============================================================================
# PII GUARDRAIL & MULTI-FORMAT DOCUMENT INGESTION
# ==============================================================================
class PIIRedactionReport(BaseModel):
    pii_detected: bool
    total_redactions: int
    redactions_by_type: dict[str, int] = Field(default_factory=dict)
    sanitized_preview: str


class PIIRedactRequest(BaseModel):
    text: str = Field(min_length=1)


class PIIRedactResponse(BaseModel):
    sanitized_text: str
    report: PIIRedactionReport


class IngestedSourceSummary(BaseModel):
    filename: str
    source_type: str
    page_count: int = 1
    char_count: int = 0
    excerpt: str = ""
    email_metadata: dict[str, Any] | None = None


# ==============================================================================
# SHARED MY COMPANY (SELLER PROFILE + CHUNKED RAG KB + UNIVERSAL AI CATALOG)
# ==============================================================================
class SellerCompanyProfile(BaseModel):
    company_name: str = Field(default="", max_length=160)
    business_unit: str = Field(default="", max_length=160)
    tagline: str = Field(default="", max_length=240)
    core_offerings: list[str] = Field(default_factory=list)
    key_differentiators: list[str] = Field(default_factory=list)
    certifications_sla: str = Field(default="", max_length=300)
    presenter_team: str = Field(default="Tim Enterprise Solution", max_length=120)
    brand_color: str = Field(default="#059669", max_length=24)
    brand_logo_data_url: str = Field(default="")
    proof_points: list[str] = Field(default_factory=list)
    corporate_template_filename: str = Field(default="", max_length=200)
    updated_at: str = ""


class CompanyAutoResearchRequest(BaseModel):
    company_name: str = Field(..., min_length=2, max_length=160)
    website_url: str = Field(default="", max_length=300)


class SellerCatalogItemCreate(BaseModel):
    service_id: str = Field(..., min_length=2, max_length=40)
    name: str = Field(..., min_length=2, max_length=150)
    treatment: ProductTreatment = "ICT Service"
    billing_model: str = "OTC+MRC"
    uom: str = "Unit / Bulan"
    currency: CurrencyCode = "IDR"
    otc_idr: float = Field(default=0.0, ge=0)
    mrc_idr: float = Field(default=0.0, ge=0)
    margin_pct: float = Field(default=35.0, ge=0, le=95)
    floor_margin_pct: float = Field(default=18.0, ge=0, le=90)
    notes: str = ""


class CatalogBulkSaveRequest(BaseModel):
    items: list[SellerCatalogItemCreate] = Field(..., min_length=1, max_length=100)


class CatalogExtractTextRequest(BaseModel):
    text: str = Field(..., min_length=10, max_length=40000)
    source_name: str = Field(default="Pasted Quotation", max_length=120)


class KbSearchRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=300)
    top_k: int = Field(default=6, ge=1, le=20)
    category: str = ""


class KbQaRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=600)
    category: str = ""
    top_k: int = Field(default=6, ge=1, le=12)


class MemoryPinRequest(BaseModel):
    pinned: bool = True


# ==============================================================================
# SHARED BYOK VAULT (VERTEX AI + GEMINI + OPENAI + LIVE MODEL SCANNER)
# ==============================================================================
class ByokVaultSaveRequest(BaseModel):
    default_provider: Literal["gemini", "vertex", "openai"] = "gemini"
    embedding_mode: Literal["local_free", "byok_api"] = "local_free"
    gemini_api_key: str | None = None
    openai_api_key: str | None = None
    openai_base_url: str | None = None
    gemini_model: str | None = None
    openai_model: str | None = None
    vertex_service_account_json: str | None = None
    vertex_project_id: str | None = None
    vertex_location: str | None = None
    vertex_model: str | None = None


class VaultModelScanRequest(BaseModel):
    provider: Literal["gemini", "vertex", "openai"]
    api_key: str | None = None
    openai_base_url: str | None = None
    vertex_service_account_json: str | None = None
    vertex_project_id: str | None = None
    vertex_location: str | None = None


# ==============================================================================
# RFP / KAK / TOR v5.0 ANALYSIS DOMAIN MODELS
# ==============================================================================
class EvidenceCitation(BaseModel):
    cite_id: str
    chunk_id: str = ""
    filename: str
    page_number: int = 1
    excerpt: str = ""
    source_type: str = "kb"


class ExtractedRequirement(BaseModel):
    req_id: str
    domain: str
    priority: Literal["Mandatory (Gugur)", "Must-Have", "Should-Have", "Nice-to-Have"] = "Must-Have"
    summary: str
    compliance_tags: list[str] = Field(default_factory=list)
    source_page: int | None = None
    source_filename: str = ""


class ComplianceItem(BaseModel):
    clause_id: str
    category: str
    requirement: str
    mandatory_level: Literal["Mandatory (Gugur)", "Preferred", "Optional"] = "Mandatory (Gugur)"
    status: Literal["Comply", "Partial", "Gap"] = "Comply"
    evidence_source: str = ""
    mitigation_note: str = ""
    source_page: int | None = None
    evidence_citations: list[EvidenceCitation] = Field(default_factory=list)


class AanwijzingQuestion(BaseModel):
    q_id: str
    topic: str
    severity: Literal["High", "Medium", "Low"] = "High"
    risk_reason: str
    question_text: str
    default_assumption: str


class ArchitectureDecision(BaseModel):
    adr_id: str
    title: str
    decision: str
    rationale: str
    trade_off: str


class RiskItem(BaseModel):
    risk_id: str
    category: Literal["Technical", "Security/Compliance", "Delivery", "Commercial"]
    severity: Literal["High", "Medium", "Low"]
    description: str
    mitigation: str


class ImplementationPhase(BaseModel):
    phase: str
    milestone: str
    owner: str
    deliverable: str
    success_kpi: str


class BoqLineItem(BaseModel):
    treatment: ProductTreatment = "ICT Service"
    solution_name: str
    matched_sku: str = ""
    pricing_source: Literal["catalog", "ai_estimate"] = "ai_estimate"
    billing_model: str = "OTC+MRC"
    currency: CurrencyCode = "IDR"
    unit_count: float = Field(default=1.0, gt=0, le=5000)
    unit_label: str = "Unit"
    unit_otc_idr: float = Field(default=0.0, ge=0)
    unit_monthly_idr: float = Field(default=0.0, ge=0)
    unit_cogs_idr: float = Field(default=0.0, ge=0)
    line_cogs_idr: float = Field(default=0.0, ge=0)
    delivery_cost_ratio: float = Field(default=0.58, ge=0.05, le=0.95)
    contract_months: int = Field(default=36, ge=1, le=120)
    line_total_idr: float = 0.0
    line_total_usd: float = 0.0
    gross_margin_pct: float = 42.0
    sizing_assumption: str = ""
    rationale: str = ""


class BoqBuilderItemInput(BaseModel):
    treatment: ProductTreatment = "ICT Service"
    solution_name: str = Field(..., min_length=2, max_length=160)
    matched_sku: str = ""
    pricing_source: Literal["catalog", "ai_estimate"] = "catalog"
    billing_model: str = "OTC+MRC"
    currency: CurrencyCode = "IDR"
    unit_count: float = Field(default=1.0, gt=0, le=5000)
    unit_label: str = "Unit"
    unit_otc_idr: float = Field(default=0.0, ge=0)
    unit_monthly_idr: float = Field(default=0.0, ge=0)
    unit_cogs_idr: float | None = Field(default=None, ge=0)
    delivery_cost_ratio: float = Field(default=0.58, ge=0.05, le=0.95)
    sizing_assumption: str = ""
    rationale: str = ""


class BoqBuilderSaveRequest(BaseModel):
    contract_months: int = Field(default=36, ge=1, le=120)
    discount_pct: float = Field(default=0.0, ge=0.0, le=45.0)
    ppn_pct: float = Field(default=11.0, ge=0.0, le=20.0)
    usd_fx_rate: float = Field(default=16000.0, gt=1000.0, le=50000.0)
    items: list[BoqBuilderItemInput] = Field(..., min_length=1, max_length=40)


class RfpNodeTrace(BaseModel):
    node_id: str
    node_name: str
    status: Literal["completed", "looped", "skipped", "failed"] = "completed"
    duration_ms: int = 0
    summary: str = ""


class RfpSlide(BaseModel):
    slide_number: int
    layout: Literal[
        "cover",
        "scope_summary",
        "compliance_matrix",
        "architecture",
        "commercial_boq",
        "aanwijzing_risks",
        "timeline",
        "next_steps",
    ]
    title: str
    subtitle: str = ""
    key_metric_label: str = ""
    key_metric_value: str = ""
    bullets: list[str] = Field(default_factory=list)
    speaker_notes: str = ""
    visual_data: dict[str, Any] = Field(default_factory=dict)


class RfpAnalysisResult(BaseModel):
    run_id: str
    project_id: str
    version: int = 1
    execution_mode: ExecutionMode = "free_python"
    llm_provider_used: str = "deterministic-python"
    llm_warning: str = ""
    seller_company_name: str = ""
    output_language: OutputLanguage = "id"
    currency: CurrencyCode = "IDR"
    bid_readiness_score: int = 75
    bid_recommendation: Literal["Strong Bid", "Conditional Bid", "Clarify First"] = "Conditional Bid"
    revision_count: int = 0
    pii_redacted_count: int = 0
    executive_summary: str = ""
    client_profile_summary: str = ""
    detected_industry: str = "Enterprise"
    detected_contract_months: int = 36
    contract_months: int = 36
    discount_pct: float = 0.0
    total_otc_idr: float = 0.0
    total_mrc_idr: float = 0.0
    gross_tco_idr: float = 0.0
    discount_idr: float = 0.0
    net_tco_idr: float = 0.0
    net_tco_usd: float = 0.0
    ppn_pct: float = 11.0
    ppn_idr: float = 0.0
    grand_total_with_ppn_idr: float = 0.0
    usd_fx_rate: float = 16000.0
    blended_margin_pct: float = 40.0
    margin_guardrail_status: Literal["Healthy", "Tight", "Approval Needed"] = "Healthy"
    requirements: list[ExtractedRequirement] = Field(default_factory=list)
    compliance_matrix: list[ComplianceItem] = Field(default_factory=list)
    architecture_overview: str = ""
    mermaid_diagram: str = ""
    architecture_decisions: list[ArchitectureDecision] = Field(default_factory=list)
    boq_items: list[BoqLineItem] = Field(default_factory=list)
    aanwijzing_questions: list[AanwijzingQuestion] = Field(default_factory=list)
    risk_register: list[RiskItem] = Field(default_factory=list)
    implementation_plan: list[ImplementationPhase] = Field(default_factory=list)
    slides: list[RfpSlide] = Field(default_factory=list)
    three_persona_critique: dict[str, Any] = Field(default_factory=dict)
    precedent_projects: list[dict[str, Any]] = Field(default_factory=list)
    evidence_registry: list[EvidenceCitation] = Field(default_factory=list)
    memory_sources_used: list[str] = Field(default_factory=list)
    node_traces: list[RfpNodeTrace] = Field(default_factory=list)
    architect_notes: list[str] = Field(default_factory=list)
    created_at: str = ""
    updated_at: str = ""


# ==============================================================================
# PROJECT RECORDS & LAUNCH / ANALYZE REQUESTS
# ==============================================================================
class ProjectCreateRequest(BaseModel):
    title: str = Field(..., min_length=2, max_length=180)
    client_label: str = Field(default="", max_length=140)
    input_type: InputType = "kak"
    output_language: OutputLanguage = "id"
    currency: CurrencyCode = "IDR"
    brief_text: str = Field(default="", max_length=120000)


class ProjectQuickLaunchRequest(BaseModel):
    title: str = Field(..., min_length=2, max_length=180)
    client_label: str = Field(default="", max_length=140)
    brief_text: str = Field(default="", max_length=120000)
    input_type: InputType = "kak"
    execution_mode: ExecutionMode = "free_python"
    output_language: OutputLanguage = "id"
    currency: CurrencyCode = "IDR"
    contract_months: int = Field(default=36, ge=1, le=120)
    discount_pct: float = Field(default=0.0, ge=0.0, le=45.0)


class ProjectAnalyzeRequest(BaseModel):
    execution_mode: ExecutionMode = "free_python"
    output_language: OutputLanguage = "id"
    currency: CurrencyCode = "IDR"
    contract_months: int | None = Field(default=None, ge=1, le=120)
    discount_pct: float | None = Field(default=None, ge=0.0, le=45.0)
    architect_note: str = Field(default="", max_length=2000)


class ProjectNoteRequest(BaseModel):
    title: str = Field(default="Additional Scope / Email Note", max_length=140)
    content: str = Field(..., min_length=10, max_length=60000)


ProjectStage = Literal["INTAKE", "SHREDDED", "SOLUTIONING", "DEAL_DESK", "READY"]
OutcomeStatus = Literal["", "Won", "Lost (Price)", "Lost (Technical)", "No Decision"]


class ShredDiscussRequest(BaseModel):
    message: str = Field(..., min_length=2, max_length=2000)
    execution_mode: ExecutionMode = "free_python"


class TenderAskRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=800)
    execution_mode: ExecutionMode = "free_python"
    top_k: int = Field(default=6, ge=1, le=12)


class ProjectOutcomeRequest(BaseModel):
    outcome_status: OutcomeStatus
    outcome_reason: str = Field(default="", max_length=600)


class ProjectRecord(BaseModel):
    id: str
    user_id: str
    title: str
    client_label: str = ""
    input_type: str = "kak"
    output_language: OutputLanguage = "id"
    currency: CurrencyCode = "IDR"
    brief_text: str = ""
    sources: list[dict[str, Any]] = Field(default_factory=list)
    analysis: RfpAnalysisResult | None = None
    net_tco: float | None = None
    source_origin: Literal["rfp_architect", "accountpilot_handoff"] = "rfp_architect"
    current_stage: ProjectStage = "INTAKE"
    discussion: list[dict[str, Any]] = Field(default_factory=list)
    shred_summary: dict[str, Any] | None = None
    outcome_status: str = ""
    outcome_reason: str = ""
    ppn_pct: float = 11.0
    usd_fx_rate: float = 16000.0
    chunk_count: int = 0
    ocr_pages_count: int = 0
    created_at: str = ""
    updated_at: str = ""


class PortfolioMetrics(BaseModel):
    total_projects: int = 0
    total_net_tco_idr: float = 0.0
    avg_bid_readiness: int | None = None
    avg_margin_pct: float | None = None
    strong_bid_count: int = 0
    conditional_count: int = 0
    draft_count: int = 0
    handoff_count: int = 0
