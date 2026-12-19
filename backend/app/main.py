"""FastAPI entrypoint for Enterprise RFP & Solution Architect Copilot."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import get_settings
from app.schemas.rfp import SampleRFPSummary, ServiceCatalogItem, SystemStatusResponse

settings = get_settings()

app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description=(
        "Applied AI workbench for Enterprise Solution Architects: "
        "RFP parsing, Hybrid RAG catalog mapping, Mermaid architecture synthesis, "
        "and 3-Year TCO/ROI financial modeling."
    ),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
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
        version=settings.app_version,
        default_mode=settings.app_default_mode,
        live_llm_configured=settings.live_llm_configured,
        configured_provider=settings.llm_provider,
        catalog_services_count=len(catalog),
        sample_rfps_count=len(samples),
    )


@app.get("/api/v1/catalog", response_model=list[ServiceCatalogItem], tags=["Catalog"])
async def list_service_catalog() -> list[ServiceCatalogItem]:
    """List all synthetic enterprise B2B services available for RAG mapping."""
    return _load_catalog()


@app.get("/api/v1/samples", response_model=list[SampleRFPSummary], tags=["Samples"])
async def list_sample_rfps() -> list[SampleRFPSummary]:
    """List pre-loaded synthetic enterprise RFP scenarios for Demo Mode."""
    return _load_sample_rfps()
