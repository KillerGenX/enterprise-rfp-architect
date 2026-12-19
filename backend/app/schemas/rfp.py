"""Domain schemas for Service Catalog, RFP Analysis, Guardrails, RAG, and TCO/ROI."""

from typing import Literal

from pydantic import BaseModel, Field


class ServiceCatalogItem(BaseModel):
    service_id: str
    name: str
    category: str
    description: str
    compliance: list[str]
    sla_uptime_pct: float
    unit: str
    monthly_opex_usd: float
    one_time_capex_usd: float
    delivery_cost_ratio: float = Field(ge=0.0, le=1.0)
    keywords: list[str]


class SampleRFPSummary(BaseModel):
    sample_id: str
    title: str
    filename: str
    content: str


class SystemStatusResponse(BaseModel):
    app_name: str
    version: str
    default_mode: Literal["demo", "live"]
    live_llm_configured: bool
    configured_provider: str
    catalog_services_count: int
    sample_rfps_count: int


# --- PII Guardrail Schemas ---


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


# --- TCO / ROI / Margin Financial Schemas ---


class ServiceSizingInput(BaseModel):
    service_id: str
    quantity: int = Field(default=1, ge=1, le=500)


class LineItemFinancials(BaseModel):
    service_id: str
    name: str
    category: str
    unit: str
    quantity: int
    one_time_capex_usd: float
    monthly_opex_usd: float
    annual_opex_usd: float
    three_year_tco_usd: float
    three_year_delivery_cost_usd: float
    gross_margin_usd: float
    gross_margin_pct: float


class TCOBreakdown(BaseModel):
    contract_months: int = 36
    discount_pct: float = Field(default=0.0, ge=0.0, le=40.0)
    line_items: list[LineItemFinancials]
    total_capex_usd: float
    total_monthly_opex_usd: float
    year_1_cost_usd: float
    year_2_cost_usd: float
    year_3_cost_usd: float
    gross_three_year_tco_usd: float
    discount_amount_usd: float
    net_three_year_tco_usd: float
    provider_three_year_cost_usd: float
    provider_gross_margin_usd: float
    provider_gross_margin_pct: float
    estimated_annual_client_savings_usd: float
    three_year_client_net_benefit_usd: float
    client_roi_pct: float
    payback_months: float | None = None
    budget_ceiling_usd: float | None = None
    within_budget: bool | None = None
    budget_variance_usd: float | None = None


class TCOSimulateRequest(BaseModel):
    items: list[ServiceSizingInput] = Field(min_length=1)
    contract_months: int = Field(default=36, ge=12, le=60)
    discount_pct: float = Field(default=5.0, ge=0.0, le=40.0)
    estimated_annual_client_savings_usd: float = Field(default=280000.0, ge=0.0)
    budget_ceiling_usd: float | None = Field(default=None, ge=0.0)


# --- End-to-End Analyze Request / Response ---


class AnalyzeRFPRequest(BaseModel):
    rfp_text: str = Field(min_length=20, description="Raw RFP text or client discovery brief.")
    client_name: str | None = Field(default=None, description="Optional fictitious client label.")
    mode: Literal["demo", "live"] = Field(default="demo")
    llm_provider: Literal["gemini", "openai"] | None = Field(default=None)
    api_key_override: str | None = Field(default=None, description="Optional BYOK for local testing.")
    top_k: int = Field(default=4, ge=1, le=6)
    discount_pct: float = Field(default=5.0, ge=0.0, le=40.0)
    budget_ceiling_usd: float | None = Field(default=None, ge=0.0)
    estimated_annual_client_savings_usd: float | None = Field(default=None, ge=0.0)


class SolutionBlueprintResponse(BaseModel):
    blueprint_id: str
    mode_used: Literal["demo", "live"]
    provider_used: str
    client_label: str
    executive_summary: str
    pii_report: PIIRedactionReport
    requirements: list[ExtractedRequirement]
    compliance_frameworks: list[str]
    matched_services: list[CatalogCitation]
    mermaid_architecture: str
    architecture_decisions: list[ArchitectureDecision]
    risk_register: list[RiskItem]
    tco_financials: TCOBreakdown
    discovery_questions: list[str]
    llm_notes: str | None = None
