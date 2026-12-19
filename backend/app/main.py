"""FastAPI entrypoint for Enterprise RFP & Solution Architect Copilot (v2.2 Enterprise Edition)."""

from __future__ import annotations

import json
from typing import Literal

from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse, Response

from app.core.config import get_settings
from app.core.security import AuthenticatedUser, CredentialVault, resolve_user
from app.schemas.rfp import (
    AnalyzeRFPRequest,
    IngestedSourceSummary,
    IngestResponse,
    KBCitationHit,
    KBDocumentSummary,
    KBSearchRequest,
    MaskedCredentialsResponse,
    PIIRedactRequest,
    PIIRedactResponse,
    ProjectCreateRequest,
    ProjectRecord,
    ProjectUpdateRequest,
    SampleRFPSummary,
    SaveCredentialsRequest,
    ServiceCatalogItem,
    SolutionBlueprintResponse,
    SystemStatusResponse,
    TCOBreakdown,
    TCOSimulateRequest,
)
from app.services.catalog_store import CatalogStore, parse_pricelist_or_quotation
from app.services.document_ingestor import ingest_inputs
from app.services.exporter import blueprint_to_markdown
from app.services.knowledge_base import KnowledgeBaseStore
from app.services.pdf_exporter import blueprint_to_pdf_bytes
from app.services.pii_guardrail import redact_pii
from app.services.pptx_exporter import blueprint_to_pptx_bytes
from app.services.projects import ProjectStore
from app.services.rfp_analyzer import analyze_rfp
from app.services.tco_engine import calculate_tco_model
from app.services.xlsx_exporter import blueprint_to_xlsx_bytes

settings = get_settings()
kb_store = KnowledgeBaseStore()
cred_vault = CredentialVault()
project_store = ProjectStore()
catalog_store = CatalogStore()

app = FastAPI(
    title=settings.app_name,
    version="2.2.0",
    description=(
        "Enterprise Applied AI workbench: Multi-format RFP/KAK/TOR/Email ingestion, "
        "Dynamic Multi-User RAG Studio (Local Free + BYOK Embedding), Encrypted BYOK Vault, "
        "Bahasa Indonesia & IDR commercial modeling, and executive PPTX/PDF/XLSX exports."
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
    files = sorted(
        list(samples_dir.glob("*.md")) + list(samples_dir.glob("*.txt")),
        key=lambda p: (0 if "_id" in p.stem else 1, p.name),
    )
    for f in files:
        content = f.read_text(encoding="utf-8")
        first_line = content.splitlines()[0].lstrip("# ").strip() if content else f.stem
        stem_lower = f.stem.lower()
        if "email" in stem_lower:
            itype = "email_thread"
            title = "Thread Email — Modernisasi 40 Gerai & Private AI (PT Ritel Nusantara)"
        elif "kak" in stem_lower:
            itype = "kak"
            title = first_line
        elif "tor" in stem_lower:
            itype = "tor"
            title = first_line
        else:
            itype = "rfp"
            title = first_line

        items.append(
            SampleRFPSummary(
                sample_id=f.stem,
                title=title,
                filename=f.name,
                input_type=itype,
                language="id" if "_id" in stem_lower else "en",
                content=content,
            )
        )
    return items


@app.get("/health", response_model=SystemStatusResponse, tags=["System"])
async def health_check() -> SystemStatusResponse:
    catalog = _load_catalog()
    samples = _load_sample_rfps()
    return SystemStatusResponse(
        app_name=settings.app_name,
        version="2.2.0",
        default_mode=settings.app_default_mode,
        default_language="id",
        default_currency="IDR",
        live_llm_configured=settings.live_llm_configured,
        configured_provider=settings.llm_provider,
        catalog_services_count=len(catalog),
        sample_rfps_count=len(samples),
    )


@app.get("/api/v1/catalog", response_model=list[ServiceCatalogItem], tags=["Catalog"])
async def list_service_catalog(
    user: AuthenticatedUser = Depends(resolve_user),
) -> list[ServiceCatalogItem]:
    """List per-user Product Catalog & Rate Card across all 5 Commercial Treatments."""
    return catalog_store.list_items(user.user_id)


@app.post("/api/v1/catalog", response_model=ServiceCatalogItem, tags=["Catalog"])
async def upsert_catalog_item(
    item: ServiceCatalogItem,
    user: AuthenticatedUser = Depends(resolve_user),
) -> ServiceCatalogItem:
    """Create or update a Product Catalog SKU manually (with Treatment, Billing Model, UoM & Pricing)."""
    return catalog_store.upsert_item(user.user_id, item)


@app.delete("/api/v1/catalog/{service_id}", tags=["Catalog"])
async def delete_catalog_item(
    service_id: str,
    user: AuthenticatedUser = Depends(resolve_user),
) -> dict[str, bool]:
    deleted = catalog_store.delete_item(user.user_id, service_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="SKU not found in your catalog.")
    return {"deleted": True}


@app.delete("/api/v1/catalog", tags=["Catalog"])
async def clear_catalog_items(
    user: AuthenticatedUser = Depends(resolve_user),
) -> dict[str, int]:
    """Remove all SKUs from the current user's isolated catalog."""
    removed = catalog_store.clear_all_items(user.user_id)
    return {"deleted_count": removed}


@app.post("/api/v1/catalog/seed-starter", response_model=list[ServiceCatalogItem], tags=["Catalog"])
async def seed_starter_catalog(
    user: AuthenticatedUser = Depends(resolve_user),
) -> list[ServiceCatalogItem]:
    """Optionally load the 8 starter enterprise SKUs into an empty workspace."""
    return catalog_store.seed_starter_items(user.user_id)


@app.post("/api/v1/catalog/import", response_model=list[ServiceCatalogItem], tags=["Catalog"])
async def import_catalog_pricelist_or_quotation(
    file: UploadFile | None = File(default=None),
    pasted_text: str = Form(default=""),
    auto_save: bool = Form(default=False),
    user: AuthenticatedUser = Depends(resolve_user),
) -> list[ServiceCatalogItem]:
    """Import pricing SKUs from Excel (.xlsx), CSV, PDF/DOCX quotation, or pasted quotation text."""
    raw = await file.read() if file is not None else None
    fname = file.filename if file is not None and file.filename else ""
    try:
        parsed = parse_pricelist_or_quotation(filename=fname, raw_bytes=raw, pasted_text=pasted_text)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Failed to parse pricing source: {exc}") from exc

    if not parsed:
        raise HTTPException(
            status_code=400,
            detail="Tidak ditemukan baris item harga yang valid. Pastikan ada nama item & nominal (Rp/IDR) atau kolom pricelist.",
        )

    if auto_save:
        for item in parsed:
            catalog_store.upsert_item(user.user_id, item)
    return parsed


@app.get("/api/v1/samples", response_model=list[SampleRFPSummary], tags=["Samples"])
async def list_sample_rfps() -> list[SampleRFPSummary]:
    return _load_sample_rfps()


# --- Persistent Per-Project Thread History (v3.0) ---


@app.get("/api/v1/projects", response_model=list[ProjectRecord], tags=["Projects"])
async def list_projects(user: AuthenticatedUser = Depends(resolve_user)) -> list[ProjectRecord]:
    """List persistent KAK/TOR/RFP project threads isolated to current user."""
    return [ProjectRecord(**p) for p in project_store.list_projects(user.user_id)]


@app.post("/api/v1/projects", response_model=ProjectRecord, tags=["Projects"])
async def create_project(
    payload: ProjectCreateRequest,
    user: AuthenticatedUser = Depends(resolve_user),
) -> ProjectRecord:
    """Create a new persistent project thread for a KAK, TOR, RFP, or Email scoping deal."""
    rec = project_store.create_project(
        user_id=user.user_id,
        title=payload.title,
        client_label=payload.client_label,
        input_type=payload.input_type,
        output_language=payload.output_language,
        currency=payload.currency,
        brief_text=payload.brief_text,
    )
    return ProjectRecord(**rec)


@app.get("/api/v1/projects/{project_id}", response_model=ProjectRecord, tags=["Projects"])
async def get_project(
    project_id: str,
    user: AuthenticatedUser = Depends(resolve_user),
) -> ProjectRecord:
    rec = project_store.get_project(user.user_id, project_id)
    if not rec:
        raise HTTPException(status_code=404, detail="Project not found in your workspace.")
    return ProjectRecord(**rec)


@app.patch("/api/v1/projects/{project_id}", response_model=ProjectRecord, tags=["Projects"])
async def update_project(
    project_id: str,
    payload: ProjectUpdateRequest,
    user: AuthenticatedUser = Depends(resolve_user),
) -> ProjectRecord:
    rec = project_store.update_project(
        user_id=user.user_id,
        project_id=project_id,
        title=payload.title,
        client_label=payload.client_label,
        output_language=payload.output_language,
        currency=payload.currency,
        brief_text=payload.brief_text,
        sources=[s.model_dump() for s in payload.sources] if payload.sources is not None else None,
        blueprint=payload.blueprint.model_dump() if payload.blueprint is not None else None,
    )
    if not rec:
        raise HTTPException(status_code=404, detail="Project not found in your workspace.")
    return ProjectRecord(**rec)


@app.delete("/api/v1/projects/{project_id}", tags=["Projects"])
async def delete_project(
    project_id: str,
    user: AuthenticatedUser = Depends(resolve_user),
) -> dict[str, bool]:
    ok = project_store.delete_project(user.user_id, project_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Project not found in your workspace.")
    return {"deleted": True}


# --- Multi-Format Document Ingestion ---


@app.post("/api/v1/ingest", response_model=IngestResponse, tags=["Ingestion"])
async def ingest_documents_endpoint(
    pasted_text: str = Form(default=""),
    files: list[UploadFile] = File(default=[]),
) -> IngestResponse:
    uploaded: list[tuple[str, bytes]] = []
    for f in files:
        raw = await f.read()
        if raw:
            uploaded.append((f.filename or "uploaded.txt", raw))
    try:
        bundle = ingest_inputs(pasted_text=pasted_text, uploaded_files=uploaded)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return IngestResponse(
        detected_input_mode=bundle.detected_input_mode,
        sources=[
            IngestedSourceSummary(
                filename=s.filename,
                source_type=s.source_type,
                page_count=s.page_count,
                char_count=s.char_count,
                email_metadata=s.email_metadata,
            )
            for s in bundle.sources
        ],
        pii_report=bundle.pii_report,
        sanitized_text=bundle.combined_sanitized_text,
    )


# --- Dynamic Multi-User Knowledge Base (RAG Studio) ---


@app.get("/api/v1/kb/documents", response_model=list[KBDocumentSummary], tags=["Knowledge Base (RAG)"])
async def list_kb_documents(user: AuthenticatedUser = Depends(resolve_user)) -> list[KBDocumentSummary]:
    """List uploaded RAG documents isolated strictly to the current user."""
    docs = kb_store.list_documents(user.user_id)
    return [KBDocumentSummary(**d) for d in docs]


@app.post("/api/v1/kb/documents", response_model=KBDocumentSummary, tags=["Knowledge Base (RAG)"])
async def upload_kb_document(
    file: UploadFile = File(...),
    embedding_mode: Literal["local_free", "byok_api"] = Form(default="local_free"),
    api_provider: Literal["gemini", "openai"] = Form(default="gemini"),
    api_key_override: str = Form(default=""),
    user: AuthenticatedUser = Depends(resolve_user),
) -> KBDocumentSummary:
    """Upload a custom PDF/DOCX/TXT reference document into the user's isolated RAG Knowledge Base."""
    if not user.is_authenticated and embedding_mode == "byok_api" and not api_key_override:
        raise HTTPException(
            status_code=401,
            detail="Login diperlukan untuk menggunakan BYOK API Embedding tersimpan, atau pilih mode 'local_free'.",
        )
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="File kosong tidak dapat diindeks.")

    vault_creds = cred_vault.get_decrypted_credentials(user.user_id) if user.is_authenticated else {}
    effective_key = api_key_override.strip() or (
        vault_creds.get("gemini_api_key", "") if api_provider == "gemini" else vault_creds.get("openai_api_key", "")
    )
    try:
        doc = await kb_store.ingest_document(
            user_id=user.user_id,
            filename=file.filename or "reference.txt",
            raw_bytes=raw,
            embedding_mode=embedding_mode,
            api_provider=api_provider,
            api_key=effective_key,
            openai_base_url=vault_creds.get("openai_base_url", "https://api.openai.com/v1"),
        )
        return KBDocumentSummary(**doc)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Indexing failed: {exc}") from exc


@app.delete("/api/v1/kb/documents/{doc_id}", tags=["Knowledge Base (RAG)"])
async def delete_kb_document(doc_id: str, user: AuthenticatedUser = Depends(resolve_user)) -> dict[str, bool]:
    deleted = kb_store.delete_document(user.user_id, doc_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Document not found in your workspace.")
    return {"deleted": True}


@app.post("/api/v1/kb/search", response_model=list[KBCitationHit], tags=["Knowledge Base (RAG)"])
async def search_kb_documents(
    payload: KBSearchRequest,
    user: AuthenticatedUser = Depends(resolve_user),
) -> list[KBCitationHit]:
    """RAG Hit Testing — verify chunk retrieval scores across user's uploaded documents."""
    vault_creds = cred_vault.get_decrypted_credentials(user.user_id) if user.is_authenticated else {}
    provider = "gemini" if vault_creds.get("default_provider", "gemini") == "gemini" else "openai"
    key = vault_creds.get("gemini_api_key", "") if provider == "gemini" else vault_creds.get("openai_api_key", "")
    hits = await kb_store.search(
        user_id=user.user_id,
        query=payload.query,
        top_k=payload.top_k,
        api_provider=provider,
        api_key=key,
        openai_base_url=vault_creds.get("openai_base_url", "https://api.openai.com/v1"),
    )
    return [KBCitationHit(**h.__dict__) for h in hits]


# --- Multi-User Encrypted BYOK Credential Vault ---


@app.get("/api/v1/credentials", response_model=MaskedCredentialsResponse, tags=["BYOK Security Vault"])
async def get_my_credentials(user: AuthenticatedUser = Depends(resolve_user)) -> MaskedCredentialsResponse:
    """Return safe masked BYOK metadata (zero plaintext secrets ever leave the server)."""
    if not user.is_authenticated:
        return MaskedCredentialsResponse(
            user_id=user.user_id,
            is_authenticated=False,
            default_provider="gemini",
            embedding_mode="local_free",
            has_gemini_key=False,
            gemini_key_masked="",
            gemini_model="gemini-2.5-flash",
            has_openai_key=False,
            openai_key_masked="",
            openai_base_url="https://api.openai.com/v1",
            openai_model="gpt-4o-mini",
        )
    summary = cred_vault.get_masked_summary(user.user_id)
    return MaskedCredentialsResponse(**summary, is_authenticated=True)


@app.put("/api/v1/credentials", response_model=MaskedCredentialsResponse, tags=["BYOK Security Vault"])
async def save_my_credentials(
    payload: SaveCredentialsRequest,
    user: AuthenticatedUser = Depends(resolve_user),
) -> MaskedCredentialsResponse:
    """Encrypt (AES-256 Fernet) and store BYOK API keys strictly for the authenticated user."""
    if not user.is_authenticated:
        raise HTTPException(
            status_code=401,
            detail="Harap login terlebih dahulu untuk menyimpan BYOK API Key & Credential secara aman.",
        )
    summary = cred_vault.save_credentials(
        user_id=user.user_id,
        default_provider=payload.default_provider,
        embedding_mode=payload.embedding_mode,
        gemini_api_key=payload.gemini_api_key,
        openai_api_key=payload.openai_api_key,
        openai_base_url=payload.openai_base_url,
        gemini_model=payload.gemini_model,
        openai_model=payload.openai_model,
    )
    return MaskedCredentialsResponse(**summary, is_authenticated=True)


@app.delete("/api/v1/credentials", tags=["BYOK Security Vault"])
async def clear_my_credentials(user: AuthenticatedUser = Depends(resolve_user)) -> dict[str, bool]:
    if not user.is_authenticated:
        raise HTTPException(status_code=401, detail="Authentication required.")
    cred_vault.delete_credentials(user.user_id)
    return {"cleared": True}


# --- Guardrails, Solutioning & Financials ---


@app.post("/api/v1/guardrail/redact", response_model=PIIRedactResponse, tags=["Guardrails"])
async def run_pii_guardrail(payload: PIIRedactRequest) -> PIIRedactResponse:
    result = redact_pii(payload.text)
    return PIIRedactResponse(sanitized_text=result.sanitized_text, report=result.report)


@app.post("/api/v1/analyze", response_model=SolutionBlueprintResponse, tags=["Solutioning"])
async def analyze_rfp_endpoint(
    payload: AnalyzeRFPRequest,
    user: AuthenticatedUser = Depends(resolve_user),
) -> SolutionBlueprintResponse:
    """Analyze RFP/KAK/TOR/Email using Hybrid Catalog + User's Dynamic Knowledge Base."""
    if payload.mode == "live" and not user.is_authenticated and not payload.api_key_override:
        raise HTTPException(
            status_code=401,
            detail="Mode Live LLM membutuhkan Login (Supabase / Workspace Auth) atau BYOK API key pribadi.",
        )
    catalog = catalog_store.list_items(user.user_id)
    if not catalog:
        # Fallback to baseline catalog ONLY during analysis if user hasn't added SKUs yet
        catalog = _load_catalog()
    vault_creds = cred_vault.get_decrypted_credentials(user.user_id) if user.is_authenticated else {}
    try:
        return await analyze_rfp(
            request=payload,
            catalog=catalog,
            user_id=user.user_id,
            kb_store=kb_store,
            vault_creds=vault_creds,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Synthesis failed: {exc}") from exc


@app.post("/api/v1/tco/simulate", response_model=TCOBreakdown, tags=["Financials"])
async def simulate_tco_endpoint(
    payload: TCOSimulateRequest,
    user: AuthenticatedUser = Depends(resolve_user),
) -> TCOBreakdown:
    catalog = catalog_store.list_items(user.user_id)
    if not catalog:
        catalog = _load_catalog()
    catalog_by_id = {item.service_id: item for item in catalog}
    invalid_ids = [item.service_id for item in payload.items if item.service_id not in catalog_by_id]
    if invalid_ids:
        raise HTTPException(status_code=404, detail=f"Unknown service_id(s): {', '.join(invalid_ids)}")
    return calculate_tco_model(
        catalog_by_id=catalog_by_id,
        sizing_items=payload.items,
        currency=payload.currency,
        output_language=payload.output_language,
        usd_to_idr_rate=payload.usd_to_idr_rate,
        contract_months=payload.contract_months,
        discount_pct=payload.discount_pct,
        estimated_annual_client_savings=payload.estimated_annual_client_savings,
        budget_ceiling=payload.budget_ceiling,
    )


# --- Multi-Format Deliverables Export ---


@app.post("/api/v1/export/markdown", response_class=PlainTextResponse, tags=["Export"])
async def export_blueprint_markdown(blueprint: SolutionBlueprintResponse) -> str:
    return blueprint_to_markdown(blueprint)


@app.post("/api/v1/export/pptx", tags=["Export"])
async def export_blueprint_pptx(blueprint: SolutionBlueprintResponse) -> Response:
    data = blueprint_to_pptx_bytes(blueprint)
    filename = f"{blueprint.blueprint_id.lower()}-executive-deck.pptx"
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.presentationml.presentation",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.post("/api/v1/export/pdf", tags=["Export"])
async def export_blueprint_pdf(blueprint: SolutionBlueprintResponse) -> Response:
    data = blueprint_to_pdf_bytes(blueprint)
    filename = f"{blueprint.blueprint_id.lower()}-proposal.pdf"
    return Response(
        content=data,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.post("/api/v1/export/xlsx", tags=["Export"])
async def export_blueprint_xlsx(blueprint: SolutionBlueprintResponse) -> Response:
    data = blueprint_to_xlsx_bytes(blueprint)
    filename = f"{blueprint.blueprint_id.lower()}-commercial-bom.xlsx"
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
