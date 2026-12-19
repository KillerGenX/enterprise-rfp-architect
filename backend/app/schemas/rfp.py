"""Domain schemas for Service Catalog, Sample RFPs, and Solution Blueprints."""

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
