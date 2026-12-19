"""Domain schemas for V2.1 Enterprise RFP Architect (Multi-Input, IDR/USD, ID/EN, Multi-Export)."""

from typing import Literal

from pydantic import BaseModel, Field

CurrencyCode = Literal["IDR", "USD"]
OutputLanguage = Literal["id", "en"]
ProductTreatment = Literal[
    "Connectivity",
    "Cloud & DC",
    "ICT Service",
    "License Software",
    "Hardware / CPE",
]
BillingModel = Literal["OTC+MRC", "ARC", "One-Time", "Man-Day"]


class ServiceCatalogItem(BaseModel):
    service_id: str
    name: str
    name_id: str = ""
    category: str = "ICT Service"
    category_id: str = ""
    treatment: ProductTreatment = "ICT Service"
    billing_model: BillingModel = "OTC+MRC"
    description: str = ""
    description_id: str = ""
    compliance: list[str] = Field(default_factory=lambda: ["ISO 27001"])
    sla_uptime_pct: float = 99.9
    unit: str = "Unit"
    unit_id: str = ""
    default_qty: int = Field(default=1, ge=1)
    monthly_opex_usd: float = 0.0
    one_time_capex_usd: float = 0.0
    annual_price_usd: float = 0.0
    monthly_opex_idr: float = 0.0
    one_time_capex_idr: float = 0.0
    annual_price_idr: float = 0.0
    delivery_cost_ratio: float = Field(default=0.55, ge=0.0, le=0.98)
    keywords: list[str] = Field(default_factory=list)

    def localized_name(self, lang: OutputLanguage) -> str:
        return self.name_id if (lang == "id" and self.name_id) else self.name

    def localized_category(self, lang: OutputLanguage) -> str:
        return self.treatment or (self.category_id if (lang == "id" and self.category_id) else self.category)

    def localized_unit(self, lang: OutputLanguage) -> str:
        return self.unit_id if (lang == "id" and self.unit_id) else self.unit

    def capex_for(self, currency: CurrencyCode, usd_to_idr: float = 16000.0) -> float:
        if currency == "IDR":
            return self.one_time_capex_idr or (self.one_time_capex_usd * usd_to_idr)
        return self.one_time_capex_usd

    def monthly_opex_for(self, currency: CurrencyCode, usd_to_idr: float = 16000.0) -> float:
        if currency == "IDR":
            return self.monthly_opex_idr or (self.monthly_opex_usd * usd_to_idr)
        return self.monthly_opex_usd

    def annual_price_for(self, currency: CurrencyCode, usd_to_idr: float = 16000.0) -> float:
        if currency == "IDR":
            return self.annual_price_idr or (self.annual_price_usd * usd_to_idr)
        return self.annual_price_usd


class SampleRFPSummary(BaseModel):
    sample_id: str
    title: str
    filename: str
    input_type: Literal["kak", "tor", "email_thread", "rfp"] = "rfp"
    language: OutputLanguage = "id"
    content: str


class SystemStatusResponse(BaseModel):
    app_name: str
    version: str
    default_mode: Literal["demo", "live"]
    default_language: OutputLanguage = "id"
    default_currency: CurrencyCode = "IDR"
    live_llm_configured: bool
    configured_provider: str
    catalog_services_count: int
    sample_rfps_count: int


# --- PII Guardrail & Multi-Source Ingestion Schemas ---


class PIIRedactionReport(BaseModel):
    pii_detected: bool
    total_redactions: int
    redactions_by_type: dict[str, int] = Field(default_factory=dict)
    sanitized_preview: str


class PIIRedactRequest(BaseModel):
    text: str = Field(min_length=1, description="Raw text to scan and redact for PII.")


class PIIRedactResponse(BaseModel):
    sanitized_text: str
    report: PIIRedactionReport


class IngestedSourceSummary(BaseModel):
    filename: str
    source_type: str
    page_count: int
    char_count: int
    email_metadata: dict[str, list[str] | str] | None = None


class IngestResponse(BaseModel):
    detected_input_mode: str
    sources: list[IngestedSourceSummary]
    pii_report: PIIRedactionReport
    sanitized_text: str


# --- Hybrid RAG Citation Schemas ---


class CatalogCitation(BaseModel):
    service_id: str
    name: str
    category: str
    unit: str
    sla_uptime_pct: float
    compliance: list[str]
    bm25_score: float
    semantic_score: float
    hybrid_rrf_score: float
    matched_terms: list[str] = Field(default_factory=list)
    recommended_quantity: int = Field(default=1, ge=1)
    rationale: str
    source_doc: str = "service_catalog.json"


# --- Dynamic Multi-User Knowledge Base (RAG Studio) Schemas ---


class KBDocumentSummary(BaseModel):
    doc_id: str
    user_id: str
    filename: str
    source_type: str
    page_count: int
    chunk_count: int
    embedding_mode: Literal["local_free", "byok_api"]
    embedding_dim: int
    created_at: str


class KBCitationHit(BaseModel):
    chunk_id: str
    doc_id: str
    filename: str
    page_number: int
    snippet: str
    bm25_score: float
    vector_score: float
    hybrid_rrf_score: float
    embedding_mode: str


class KBSearchRequest(BaseModel):
    query: str = Field(min_length=2)
    top_k: int = Field(default=5, ge=1, le=12)


# --- Multi-User Encrypted BYOK Credential Vault Schemas ---


class SaveCredentialsRequest(BaseModel):
    default_provider: Literal["gemini", "openai"] = "gemini"
    embedding_mode: Literal["local_free", "byok_api"] = "local_free"
    gemini_api_key: str | None = None
    openai_api_key: str | None = None
    openai_base_url: str | None = None
    gemini_model: str | None = None
    openai_model: str | None = None


class MaskedCredentialsResponse(BaseModel):
    user_id: str
    is_authenticated: bool = False
    default_provider: str
    embedding_mode: str
    has_gemini_key: bool
    gemini_key_masked: str
    gemini_model: str
    has_openai_key: bool
    openai_key_masked: str
    openai_base_url: str
    openai_model: str


# --- Architecture & Risk Schemas ---


class ExtractedRequirement(BaseModel):
    req_id: str
    domain: str
    priority: Literal["Must-Have", "Should-Have", "Nice-to-Have"]
    summary: str
    compliance_tags: list[str] = Field(default_factory=list)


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


# --- Multi-Currency TCO / ROI / Margin Financial Schemas ---


class ServiceSizingInput(BaseModel):
    service_id: str
    quantity: int = Field(default=1, ge=1, le=500)


class LineItemFinancials(BaseModel):
    service_id: str
    name: str
    category: str
    treatment: ProductTreatment = "ICT Service"
    billing_model: BillingModel = "OTC+MRC"
    unit: str
    quantity: int
    one_time_capex: float
    monthly_opex: float
    annual_opex: float
    contract_tco: float
    contract_delivery_cost: float
    gross_margin: float
    gross_margin_pct: float


class TreatmentSummary(BaseModel):
    treatment: ProductTreatment
    item_count: int
    gross_tco: float
    delivery_cost: float
    gross_margin: float
    gross_margin_pct: float
    share_pct: float


class TCOBreakdown(BaseModel):
    currency: CurrencyCode = "IDR"
    usd_to_idr_rate: float = 16000.0
    contract_months: int = 36
    discount_pct: float = Field(default=0.0, ge=0.0, le=40.0)
    line_items: list[LineItemFinancials]
    treatment_breakdown: list[TreatmentSummary] = Field(default_factory=list)
    total_capex: float
    total_monthly_opex: float
    year_1_cost: float
    year_2_cost: float
    year_3_cost: float
    gross_contract_tco: float
    discount_amount: float
    net_contract_tco: float
    provider_contract_cost: float
    provider_gross_margin: float
    provider_gross_margin_pct: float
    estimated_annual_client_savings: float
    contract_client_net_benefit: float
    client_roi_pct: float
    payback_months: float | None = None
    budget_ceiling: float | None = None
    within_budget: bool | None = None
    budget_variance: float | None = None


class TCOSimulateRequest(BaseModel):
    items: list[ServiceSizingInput] = Field(min_length=1)
    currency: CurrencyCode = "IDR"
    output_language: OutputLanguage = "id"
    usd_to_idr_rate: float = Field(default=16000.0, gt=0.0)
    contract_months: int = Field(default=36, ge=12, le=60)
    discount_pct: float = Field(default=5.0, ge=0.0, le=40.0)
    estimated_annual_client_savings: float = Field(default=4500000000.0, ge=0.0)
    budget_ceiling: float | None = Field(default=None, ge=0.0)


# --- End-to-End Analyze Request / Response ---


class AnalyzeRFPRequest(BaseModel):
    rfp_text: str = Field(min_length=20, description="Raw RFP/KAK/TOR or email thread text.")
    client_name: str | None = Field(default=None)
    input_sources: list[IngestedSourceSummary] = Field(default_factory=list)
    output_language: OutputLanguage = Field(default="id")
    currency: CurrencyCode = Field(default="IDR")
    usd_to_idr_rate: float = Field(default=16000.0, gt=0.0)
    mode: Literal["demo", "live"] = Field(default="demo")
    llm_provider: Literal["gemini", "openai"] | None = Field(default=None)
    api_key_override: str | None = Field(default=None)
    top_k: int = Field(default=4, ge=1, le=6)
    discount_pct: float = Field(default=5.0, ge=0.0, le=40.0)
    budget_ceiling: float | None = Field(default=None, ge=0.0)
    estimated_annual_client_savings: float | None = Field(default=None, ge=0.0)


class SolutionBlueprintResponse(BaseModel):
    blueprint_id: str
    mode_used: Literal["demo", "live"]
    provider_used: str
    output_language: OutputLanguage
    currency: CurrencyCode
    detected_input_mode: str = "text"
    input_sources: list[IngestedSourceSummary] = Field(default_factory=list)
    client_label: str
    executive_summary: str
    pii_report: PIIRedactionReport
    requirements: list[ExtractedRequirement]
    compliance_frameworks: list[str]
    matched_services: list[CatalogCitation]
    kb_citations: list[KBCitationHit] = Field(default_factory=list)
    mermaid_architecture: str
    architecture_decisions: list[ArchitectureDecision]
    risk_register: list[RiskItem]
    tco_financials: TCOBreakdown
    discovery_questions: list[str]
    llm_notes: str | None = None


# --- Per-Project Thread History Schemas (v3.0) ---


class ProjectCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    client_label: str = ""
    input_type: Literal["kak", "tor", "email_thread", "rfp"] = "kak"
    output_language: OutputLanguage = "id"
    currency: CurrencyCode = "IDR"
    brief_text: str = ""


class ProjectUpdateRequest(BaseModel):
    title: str | None = None
    client_label: str | None = None
    output_language: OutputLanguage | None = None
    currency: CurrencyCode | None = None
    brief_text: str | None = None
    sources: list[IngestedSourceSummary] | None = None
    blueprint: SolutionBlueprintResponse | None = None


class ProjectRecord(BaseModel):
    id: str
    user_id: str
    title: str
    client_label: str
    input_type: str
    output_language: OutputLanguage
    currency: CurrencyCode
    brief_text: str
    sources: list[IngestedSourceSummary] = Field(default_factory=list)
    blueprint: SolutionBlueprintResponse | None = None
    net_tco: float | None = None
    created_at: str
    updated_at: str
