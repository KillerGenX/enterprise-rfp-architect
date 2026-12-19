"""FastAPI entrypoint for Enterprise RFP & Solution Architect Copilot."""

from __future__ import annotations

import json

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse

from app.core.config import get_settings
from app.schemas.rfp import (
    AnalyzeRFPRequest,
    PIIRedactRequest,
    PIIRedactResponse,
    SampleRFPSummary,
    ServiceCatalogItem,
    SolutionBlueprintResponse,
    SystemStatusResponse,
    TCOBreakdown,
    TCOSimulateRequest,
)
from app.services.exporter import blueprint_to_markdown
from app.services.pii_guardrail import redact_pii
from app.services.rfp_analyzer import analyze_rfp
from app.services.tco_engine import calculate_tco_model

settings = get_settings()

app = FastAPI(
    title=settings.app_name,
    version="0.2.0",
    description=(
        "Applied AI workbench for Enterprise Solution Architects: "
        "PII redaction guardrails, Hybrid RAG catalog mapping, Mermaid architecture synthesis, "
        "and 3-Year TCO/ROI financial modeling."
    ),
)

cors_origins = settings.cors_origins_list
allow_all_origins = "*" in cors_origins

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"] if allow_all_origins else cors_origins,
    allow_credentials=not allow_all_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _load_catalog() -> list[ServiceCatalogItem]:
    catalog_path = settings.data_dir / "service_catalog.json"
    if not catalog_path.exists():
        return []
    raw = json.loads(catalog_path.read_text(encoding="utf-8"))
    return [ServiceCatalogItem(**item) for item in raw]


def _load_sample_rfps() -> list[SampleRFPSummary]:
    samples_dir = settings.data_dir / "sample_rfps"
    if not samples_dir.exists():
        return []
    items: list[SampleRFPSummary] = []
    for md_file in sorted(samples_dir.glob("*.md")):
        content = md_file.read_text(encoding="utf-8")
        first_line = content.splitlines()[0].lstrip("# ").strip() if content else md_file.stem
        items.append(
            SampleRFPSummary(
                sample_id=md_file.stem,
                title=first_line,
                filename=md_file.name,
                content=content,
            )
        )
    return items


@app.get("/health", response_model=SystemStatusResponse, tags=["System"])
async def health_check() -> SystemStatusResponse:
    """Return service health, active mode, and loaded dataset counts."""
    catalog = _load_catalog()
    samples = _load_sample_rfps()
    return SystemStatusResponse(
        app_name=settings.app_name,
        version="0.2.0",
        default_mode=settings.app_default_mode,
        live_llm_configured=settings.live_llm_configured,
        configured_provider=settings.llm_provider,
        catalog_services_count=len(catalog),
        sample_rfps_count=len(samples),
    )


@app.get("/api/v1/catalog", response_model=list[ServiceCatalogItem], tags=["Catalog"])
async def list_service_catalog() -> list[ServiceCatalogItem]:
    """List all synthetic enterprise B2B services available for Hybrid RAG mapping."""
    return _load_catalog()


@app.get("/api/v1/samples", response_model=list[SampleRFPSummary], tags=["Samples"])
async def list_sample_rfps() -> list[SampleRFPSummary]:
    """List pre-loaded synthetic enterprise RFP scenarios for Demo Mode."""
    return _load_sample_rfps()


@app.post("/api/v1/guardrail/redact", response_model=PIIRedactResponse, tags=["Guardrails"])
async def run_pii_guardrail(payload: PIIRedactRequest) -> PIIRedactResponse:
    """Scan and redact PII tokens prior to external LLM processing."""
    result = redact_pii(payload.text)
    return PIIRedactResponse(sanitized_text=result.sanitized_text, report=result.report)


@app.post("/api/v1/analyze", response_model=SolutionBlueprintResponse, tags=["Solutioning"])
async def analyze_rfp_endpoint(payload: AnalyzeRFPRequest) -> SolutionBlueprintResponse:
    """Analyze an RFP brief into a grounded Solution Blueprint + 3-Year TCO/ROI model."""
    catalog = _load_catalog()
    try:
        return await analyze_rfp(request=payload, catalog=catalog)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Synthesis failed: {exc}") from exc


@app.post("/api/v1/tco/simulate", response_model=TCOBreakdown, tags=["Financials"])
async def simulate_tco_endpoint(payload: TCOSimulateRequest) -> TCOBreakdown:
    """Interactively recompute 3-Year TCO, Gross Margin %, and Client ROI Payback."""
    catalog = _load_catalog()
    catalog_by_id = {item.service_id: item for item in catalog}
    invalid_ids = [item.service_id for item in payload.items if item.service_id not in catalog_by_id]
    if invalid_ids:
        raise HTTPException(status_code=404, detail=f"Unknown service_id(s): {', '.join(invalid_ids)}")
    return calculate_tco_model(
        catalog_by_id=catalog_by_id,
        sizing_items=payload.items,
        contract_months=payload.contract_months,
        discount_pct=payload.discount_pct,
        estimated_annual_client_savings_usd=payload.estimated_annual_client_savings_usd,
        budget_ceiling_usd=payload.budget_ceiling_usd,
    )


@app.post("/api/v1/export/markdown", response_class=PlainTextResponse, tags=["Export"])
async def export_blueprint_markdown(blueprint: SolutionBlueprintResponse) -> str:
    """Export a generated Solution Blueprint as presentation-ready Markdown."""
    return blueprint_to_markdown(blueprint)
