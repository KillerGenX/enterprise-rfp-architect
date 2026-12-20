"""FastAPI entrypoint for RFP Architect v5.0 — Unified Enterprise AI Solutions Suite (App #1).

Features:
- 100% Pure Live AI for Supabase-authenticated users (Google Cloud Vertex AI SA JSON, Gemini AI Studio, OpenAI-Compatible)
  + isolated Public Demo Sandbox (Rp 0) for unauthenticated visitors.
- Real-Time SSE Streaming Multi-Agent RFP Pipeline (`launch-stream` & `analyze-stream`).
- 2-Way Supabase Sync with App #2 (AccountPilot): shared `user_credentials`, `seller_profiles`, `kb_documents`,
  `kb_chunks`, `product_catalog`, `agent_memory`, and `rfp_projects` (automatic AccountPilot Handoff reception!).
- Flexible Commercial BoQ & Deal Desk Builder (1-120 months, Discount %, Margin Guardrail, Catalog/Custom lines).
- Consulting-Grade Exporters: 8-Slide PPTX, Multi-Page Proposal PDF, 3-Sheet Live-Formula Excel BoQ, & Markdown.
"""

from __future__ import annotations

import asyncio
import json
import time
from typing import Any

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse, Response, StreamingResponse

from app.core.config import get_settings
from app.core.llm_provider import LiveLLMClient, discover_available_models
from app.core.security import AuthenticatedUser, CredentialVault, resolve_user
from app.schemas.rfp import (
    BoqBuilderSaveRequest,
    ByokVaultSaveRequest,
    CatalogBulkSaveRequest,
    CatalogExtractTextRequest,
    CompanyAutoResearchRequest,
    ExecutionMode,
    KbQaRequest,
    KbSearchRequest,
    MemoryPinRequest,
    PIIRedactRequest,
    PIIRedactResponse,
    ProjectAnalyzeRequest,
    ProjectCreateRequest,
    ProjectNoteRequest,
    ProjectOutcomeRequest,
    ProjectQuickLaunchRequest,
    SellerCatalogItemCreate,
    SellerCompanyProfile,
    ShredDiscussRequest,
    TenderAskRequest,
    VaultModelScanRequest,
)
from app.services.document_ingestor import (
    extract_document_structured_pages,
    extract_uploaded_file,
    ingest_inputs,
)
from app.services.docx_exporter import analysis_to_docx_bytes
from app.services.exporter import analysis_to_markdown
from app.services import hybrid_rag
from app.services.memory_store import CumulativeMemoryStore
from app.services.pdf_exporter import analysis_to_pdf_bytes
from app.services.pii_guardrail import redact_pii
from app.services.pptx_exporter import analysis_to_pptx_bytes
from app.services.projects import ProjectStore
from app.services.rfp_pipeline import (
    ask_tender_document,
    discuss_tender_strategy,
    execute_rfp_pipeline,
    rebuild_boq_commercial,
    shred_tender_and_brief,
)
from app.services.seller_context_store import SellerContextStore
from app.services.xlsx_exporter import analysis_to_xlsx_bytes

MAX_UPLOAD_FILE_BYTES = 30 * 1024 * 1024  # 30 MB per uploaded file


async def _read_upload_bounded(f: UploadFile, max_bytes: int = MAX_UPLOAD_FILE_BYTES) -> bytes:
    """Read an uploaded file enforcing the 30 MB per-file safety limit."""
    raw = await f.read(max_bytes + 1)
    if len(raw) > max_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"File '{f.filename or 'upload'}' melebihi batas maksimum 30 MB.",
        )
    return raw


def _validate_export_mode(mode: str) -> str:
    eff = (mode or "client").strip().lower()
    if eff not in ("client", "internal"):
        raise HTTPException(status_code=400, detail="Parameter 'mode' harus 'client' atau 'internal'.")
    return eff

settings = get_settings()
_vault_singleton = CredentialVault()
_project_store_singleton = ProjectStore()
_seller_ctx_singleton = SellerContextStore()
_memory_store_singleton = CumulativeMemoryStore()


def get_vault() -> CredentialVault:
    return _vault_singleton


def get_project_store() -> ProjectStore:
    return _project_store_singleton


def get_seller_ctx() -> SellerContextStore:
    return _seller_ctx_singleton


def get_memory_store() -> CumulativeMemoryStore:
    return _memory_store_singleton


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description=(
        "Enterprise Applied AI RFP/KAK/TOR Architect (v5.0): Real-Time SSE Multi-Agent Pipeline, "
        "Google Cloud Vertex AI + BYOK Vault, Chunked RAG KB, Universal AI Pricing Importer, "
        "Mandatory Compliance Matrix, Aanwijzing Q&A Pack, & Flexible BoQ Deal Desk Builder."
    ),
)

cors_origins = settings.cors_origins_list
allow_all = "*" in cors_origins
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"] if allow_all else cors_origins,
    allow_credentials=not allow_all,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _is_supabase_live_session(user: AuthenticatedUser) -> bool:
    return bool(user.is_authenticated and user.access_token)


def _resolve_execution_policy(
    requested_mode: ExecutionMode,
    user: AuthenticatedUser,
    vault: CredentialVault,
) -> tuple[ExecutionMode, bool, dict[str, str]]:
    """Enforce 100% Pure Live AI for Supabase logins (zero silent fallback); allow demo sandbox for public visitors."""
    if _is_supabase_live_session(user):
        creds = vault.get_decrypted_credentials(user.user_id, access_token=user.access_token)
        if not LiveLLMClient().is_live_ready(creds):
            raise HTTPException(
                status_code=400,
                detail="Mode login Supabase menggunakan 100% Live AI. Silakan simpan API Key / Google Cloud Vertex AI di menu API Keys terlebih dahulu.",
            )
        return "live_byok", True, creds

    if requested_mode == "live_byok":
        creds = vault.get_decrypted_credentials(user.user_id, access_token=user.access_token)
        if not LiveLLMClient().is_live_ready(creds):
            raise HTTPException(
                status_code=400,
                detail="API Key BYOK / Vertex AI belum tersimpan di menu API Keys. Silakan tambahkan kredensial terlebih dahulu.",
            )
        return "live_byok", True, creds

    return "free_python", False, {}


# ==============================================================================
# SYSTEM HEALTH & PII GUARDRAIL
# ==============================================================================
@app.get("/api/v1/health")
@app.get("/health")
async def health_check(user: AuthenticatedUser = Depends(resolve_user)) -> dict[str, Any]:
    return {
        "status": "ok",
        "app": settings.app_name,
        "version": settings.app_version,
        "supabase_configured": settings.supabase_configured,
        "user": {
            "user_id": user.user_id,
            "email": user.email,
            "mode": "live_rls" if user.is_authenticated else "demo_sandbox",
        },
    }


@app.post("/api/v1/pii/redact", response_model=PIIRedactResponse)
async def pii_redact_endpoint(req: PIIRedactRequest) -> PIIRedactResponse:
    res = redact_pii(req.text)
    return PIIRedactResponse(sanitized_text=res.sanitized_text, report=res.report)


# ==============================================================================
# UNIFIED `MY COMPANY` HUB (100% SYNCED 2-WAY WITH APP #2 ACCOUNTPILOT!)
# ==============================================================================
@app.get("/api/v1/suite/sync")
async def get_suite_sync(
    user: AuthenticatedUser = Depends(resolve_user),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
    mem_store: CumulativeMemoryStore = Depends(get_memory_store),
) -> dict[str, Any]:
    profile, prof_status = seller_ctx.get_profile_with_status(user.user_id, user.access_token)
    rate_card, rc_src = seller_ctx.list_effective_rate_card(user.user_id, user.access_token)
    kb_docs, kb_src = seller_ctx.list_company_documents(user.user_id, user.access_token)
    memories, mem_status = mem_store.list_memories(user.user_id, user.access_token, limit=25)
    return {
        "seller_profile": profile.model_dump(),
        "profile_sync_status": prof_status,
        "rate_card_source": rc_src,
        "rate_card_count": len(rate_card),
        "rate_card": rate_card,
        "kb_source": kb_src,
        "kb_count": len(kb_docs),
        "kb_documents": kb_docs,
        "memory_sync_status": mem_status,
        "memories_count": len(memories),
        "memories": memories,
    }


@app.post("/api/v1/company/auto-research")
async def auto_research_company(
    req: CompanyAutoResearchRequest,
    user: AuthenticatedUser = Depends(resolve_user),
    vault: CredentialVault = Depends(get_vault),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
    mem_store: CumulativeMemoryStore = Depends(get_memory_store),
) -> dict[str, Any]:
    creds = vault.get_decrypted_credentials(user.user_id, access_token=user.access_token)
    try:
        res = await asyncio.to_thread(
            seller_ctx.auto_research_company_profile,
            req.company_name,
            req.website_url,
            creds,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=f"Live AI Error: {exc}") from exc

    saved, sync_status = seller_ctx.save_profile(user.user_id, res["seller_profile"], access_token=user.access_token)
    mem_store.record_memory(
        user.user_id,
        "company_update",
        f"Profil perusahaan diriset AI: {saved.company_name} ({saved.business_unit}) — Layanan: {', '.join(saved.core_offerings[:4])}",
        company_name=saved.company_name,
        access_token=user.access_token,
    )
    return {
        "seller_profile": saved.model_dump(),
        "profile_sync_status": sync_status,
        "model_used": res["model_used"],
    }


@app.put("/api/v1/company/profile")
async def save_company_profile(
    req: SellerCompanyProfile,
    user: AuthenticatedUser = Depends(resolve_user),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
    mem_store: CumulativeMemoryStore = Depends(get_memory_store),
) -> dict[str, Any]:
    saved, sync_status = seller_ctx.save_profile(user.user_id, req, access_token=user.access_token)
    if saved.company_name:
        mem_store.record_memory(
            user.user_id,
            "company_update",
            f"Profil perusahaan diperbarui: {saved.company_name} ({saved.business_unit})",
            company_name=saved.company_name,
            access_token=user.access_token,
        )
    return {"seller_profile": saved.model_dump(), "profile_sync_status": sync_status}


@app.post("/api/v1/company/documents")
async def upload_company_documents(
    files: list[UploadFile] = File(...),
    category: str = Form(default="general"),
    user: AuthenticatedUser = Depends(resolve_user),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
    mem_store: CumulativeMemoryStore = Depends(get_memory_store),
) -> dict[str, Any]:
    added = []
    for f in files:
        raw = await _read_upload_bounded(f)
        doc = await asyncio.to_thread(
            seller_ctx.add_company_document,
            user.user_id,
            f.filename or "company_doc.pdf",
            raw,
            user.access_token,
            category,
        )
        added.append(doc)
        mem_store.record_memory(
            user.user_id,
            "company_update",
            f"Dokumen RAG diunggah ({doc['filename']}, kategori: {category}): {doc.get('preview', '')[:200]}",
            access_token=user.access_token,
        )
    docs, src = seller_ctx.list_company_documents(user.user_id, user.access_token)
    return {"added": added, "kb_source": src, "kb_count": len(docs), "kb_documents": docs}


@app.post("/api/v1/company/template")
async def upload_corporate_template(
    file: UploadFile = File(...),
    user: AuthenticatedUser = Depends(resolve_user),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
    mem_store: CumulativeMemoryStore = Depends(get_memory_store),
) -> dict[str, Any]:
    raw = await _read_upload_bounded(file)
    try:
        saved = await asyncio.to_thread(
            seller_ctx.save_corporate_template,
            user.user_id,
            file.filename or "corporate_template.pptx",
            raw,
            user.access_token,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    mem_store.record_memory(
        user.user_id,
        "company_update",
        f"Template presentasi korporasi (.pptx) diperbarui: {saved.corporate_template_filename}",
        company_name=saved.company_name,
        access_token=user.access_token,
    )
    return {"seller_profile": saved.model_dump(), "template_filename": saved.corporate_template_filename}


@app.delete("/api/v1/company/documents/{doc_id}")
async def delete_company_document(
    doc_id: str,
    user: AuthenticatedUser = Depends(resolve_user),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
) -> dict[str, Any]:
    ok = seller_ctx.delete_company_document(user.user_id, doc_id, user.access_token)
    if not ok:
        raise HTTPException(status_code=404, detail="Document not found.")
    return {"deleted": True, "doc_id": doc_id}


@app.post("/api/v1/company/kb/search")
async def search_company_kb(
    req: KbSearchRequest,
    user: AuthenticatedUser = Depends(resolve_user),
    vault: CredentialVault = Depends(get_vault),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
) -> dict[str, Any]:
    creds = vault.get_decrypted_credentials(user.user_id, access_token=user.access_token)
    hits = seller_ctx.search_kb_chunks(
        user.user_id,
        req.query,
        access_token=user.access_token,
        top_k=req.top_k,
        category=req.category,
        user_creds=creds,
    )
    return {"query": req.query, "category": req.category, "count": len(hits), "hits": hits}


@app.post("/api/v1/company/kb/qa")
async def qa_company_kb(
    req: KbQaRequest,
    user: AuthenticatedUser = Depends(resolve_user),
    vault: CredentialVault = Depends(get_vault),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
) -> dict[str, Any]:
    creds = vault.get_decrypted_credentials(user.user_id, access_token=user.access_token)
    return await asyncio.to_thread(
        seller_ctx.qa_test_kb,
        user.user_id,
        req.question,
        req.category,
        req.top_k,
        user.access_token,
        creds,
    )


@app.post("/api/v1/company/catalog")
async def add_company_catalog_item(
    req: SellerCatalogItemCreate,
    user: AuthenticatedUser = Depends(resolve_user),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
) -> dict[str, Any]:
    item = seller_ctx.add_catalog_item(user.user_id, req, user.access_token)
    rc, src = seller_ctx.list_effective_rate_card(user.user_id, user.access_token)
    return {"item": item, "rate_card_source": src, "rate_card_count": len(rc), "rate_card": rc}


@app.post("/api/v1/company/catalog/bulk")
async def add_company_catalog_bulk(
    req: CatalogBulkSaveRequest,
    user: AuthenticatedUser = Depends(resolve_user),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
) -> dict[str, Any]:
    saved = [seller_ctx.add_catalog_item(user.user_id, item, user.access_token) for item in req.items]
    rc, src = seller_ctx.list_effective_rate_card(user.user_id, user.access_token)
    return {"saved_count": len(saved), "rate_card_source": src, "rate_card_count": len(rc), "rate_card": rc}


@app.delete("/api/v1/company/catalog/{service_id}")
async def delete_company_catalog_item(
    service_id: str,
    user: AuthenticatedUser = Depends(resolve_user),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
) -> dict[str, Any]:
    ok = seller_ctx.delete_catalog_item(user.user_id, service_id, user.access_token)
    if not ok:
        raise HTTPException(status_code=404, detail="SKU not found.")
    return {"deleted": True, "service_id": service_id}


@app.post("/api/v1/company/catalog/extract-file")
async def extract_catalog_from_file(
    file: UploadFile = File(...),
    user: AuthenticatedUser = Depends(resolve_user),
    vault: CredentialVault = Depends(get_vault),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
) -> dict[str, Any]:
    raw = await _read_upload_bounded(file)
    creds = vault.get_decrypted_credentials(user.user_id, access_token=user.access_token)
    try:
        return await asyncio.to_thread(
            seller_ctx.extract_catalog_items_universal,
            filename=file.filename or "pricelist.pdf",
            raw_bytes=raw,
            user_creds=creds,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.post("/api/v1/company/catalog/extract-text")
async def extract_catalog_from_text(
    req: CatalogExtractTextRequest,
    user: AuthenticatedUser = Depends(resolve_user),
    vault: CredentialVault = Depends(get_vault),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
) -> dict[str, Any]:
    creds = vault.get_decrypted_credentials(user.user_id, access_token=user.access_token)
    try:
        return await asyncio.to_thread(
            seller_ctx.extract_catalog_items_universal,
            pasted_text=req.text,
            filename=req.source_name,
            user_creds=creds,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.get("/api/v1/memory")
async def list_ai_memory(
    user: AuthenticatedUser = Depends(resolve_user),
    mem_store: CumulativeMemoryStore = Depends(get_memory_store),
) -> dict[str, Any]:
    items, status = mem_store.list_memories(user.user_id, user.access_token, limit=30)
    return {"memories": items, "count": len(items), "sync_status": status}


@app.put("/api/v1/memory/{memory_id}/pin")
async def pin_ai_memory(
    memory_id: str,
    req: MemoryPinRequest,
    user: AuthenticatedUser = Depends(resolve_user),
    mem_store: CumulativeMemoryStore = Depends(get_memory_store),
) -> dict[str, Any]:
    updated = mem_store.pin_memory(user.user_id, memory_id, req.pinned, access_token=user.access_token)
    if not updated:
        raise HTTPException(status_code=404, detail="Memory item not found.")
    return {"memory": updated, "pinned": bool(updated.get("pinned"))}


@app.delete("/api/v1/memory/{memory_id}")
async def delete_ai_memory(
    memory_id: str,
    user: AuthenticatedUser = Depends(resolve_user),
    mem_store: CumulativeMemoryStore = Depends(get_memory_store),
) -> dict[str, Any]:
    mem_store.delete_memory(user.user_id, memory_id, user.access_token)
    return {"deleted": True, "memory_id": memory_id}


# ==============================================================================
# SHARED ENCRYPTED BYOK VAULT (VERTEX AI + GEMINI + OPENAI + LIVE MODEL SCAN)
# ==============================================================================
@app.get("/api/v1/vault")
async def get_vault_summary(
    user: AuthenticatedUser = Depends(resolve_user),
    vault: CredentialVault = Depends(get_vault),
) -> dict[str, Any]:
    return vault.get_masked_summary(user.user_id, access_token=user.access_token)


@app.post("/api/v1/vault")
async def save_vault(
    req: ByokVaultSaveRequest,
    user: AuthenticatedUser = Depends(resolve_user),
    vault: CredentialVault = Depends(get_vault),
) -> dict[str, Any]:
    if not user.is_authenticated:
        raise HTTPException(status_code=401, detail="Sign in with Supabase Auth to store personal encrypted BYOK credentials.")
    try:
        return vault.save_credentials(
            user_id=user.user_id,
            access_token=user.access_token,
            default_provider=req.default_provider,
            embedding_mode=req.embedding_mode,
            gemini_api_key=req.gemini_api_key,
            openai_api_key=req.openai_api_key,
            openai_base_url=req.openai_base_url,
            gemini_model=req.gemini_model,
            openai_model=req.openai_model,
            vertex_service_account_json=req.vertex_service_account_json,
            vertex_project_id=req.vertex_project_id,
            vertex_location=req.vertex_location,
            vertex_model=req.vertex_model,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/v1/vault/models")
async def scan_vault_models(
    req: VaultModelScanRequest,
    user: AuthenticatedUser = Depends(resolve_user),
    vault: CredentialVault = Depends(get_vault),
) -> dict[str, Any]:
    if not user.is_authenticated:
        raise HTTPException(status_code=401, detail="Sign in with Supabase Auth to scan models with your personal credentials.")
    creds = vault.get_decrypted_credentials(user.user_id, access_token=user.access_token)
    if req.provider == "vertex":
        eff_sa = (req.vertex_service_account_json or "").strip() or creds.get("vertex_service_account_json", "")
        eff_proj = (req.vertex_project_id or "").strip() or creds.get("vertex_project_id", "")
        eff_loc = (req.vertex_location or "").strip() or creds.get("vertex_location", "global")
        if not eff_sa:
            raise HTTPException(status_code=400, detail="Upload atau paste Service Account JSON Google Cloud terlebih dahulu.")
        try:
            models = discover_available_models("vertex", "", vertex_service_account_json=eff_sa, vertex_project_id=eff_proj, vertex_location=eff_loc)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return {"provider": "vertex", "count": len(models), "models": models}

    if req.provider == "gemini":
        effective_key = (req.api_key or "").strip() or creds.get("gemini_api_key", "")
        effective_base = ""
    else:
        effective_key = (req.api_key or "").strip() or creds.get("openai_api_key", "")
        effective_base = (req.openai_base_url or "").strip() or creds.get("openai_base_url") or "https://api.openai.com/v1"

    if not effective_key:
        raise HTTPException(status_code=400, detail="Paste an API key first before scanning models.")
    try:
        models = discover_available_models(req.provider, effective_key, effective_base)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"provider": req.provider, "count": len(models), "models": models}


@app.delete("/api/v1/vault")
async def clear_vault(
    user: AuthenticatedUser = Depends(resolve_user),
    vault: CredentialVault = Depends(get_vault),
) -> dict[str, Any]:
    if not user.is_authenticated:
        raise HTTPException(status_code=401, detail="Authentication required.")
    vault.delete_credentials(user.user_id, access_token=user.access_token)
    return {"cleared": True}


# ==============================================================================
# RFP PROJECTS, MULTI-FORMAT INGESTION, SSE ANALYSIS & FLEXIBLE BOQ BUILDER
# ==============================================================================
@app.get("/api/v1/projects")
async def list_projects(
    user: AuthenticatedUser = Depends(resolve_user),
    store: ProjectStore = Depends(get_project_store),
) -> dict[str, Any]:
    projects = store.list_projects(user.user_id, access_token=user.access_token)
    metrics = store.compute_metrics(projects)
    return {
        "projects": [p.model_dump() for p in projects],
        "metrics": metrics.model_dump(),
    }


@app.post("/api/v1/projects")
async def create_project(
    req: ProjectCreateRequest,
    user: AuthenticatedUser = Depends(resolve_user),
    store: ProjectStore = Depends(get_project_store),
) -> dict[str, Any]:
    sources = []
    if req.brief_text.strip():
        sources.append({"filename": "initial-brief.txt", "source_type": req.input_type, "page_count": 1, "char_count": len(req.brief_text), "excerpt": req.brief_text[:280]})
    rec = store.create_project(
        user_id=user.user_id,
        title=req.title,
        client_label=req.client_label,
        input_type=req.input_type,
        output_language=req.output_language,
        currency=req.currency,
        brief_text=req.brief_text,
        sources=sources,
        access_token=user.access_token,
    )
    return {"project": rec.model_dump()}


@app.get("/api/v1/projects/{project_id}")
async def get_project(
    project_id: str,
    user: AuthenticatedUser = Depends(resolve_user),
    store: ProjectStore = Depends(get_project_store),
) -> dict[str, Any]:
    rec = store.get_project(user.user_id, project_id, access_token=user.access_token)
    if not rec:
        raise HTTPException(status_code=404, detail="RFP project not found.")
    return {"project": rec.model_dump()}


@app.delete("/api/v1/projects/{project_id}")
async def delete_project(
    project_id: str,
    user: AuthenticatedUser = Depends(resolve_user),
    store: ProjectStore = Depends(get_project_store),
) -> dict[str, Any]:
    ok = store.delete_project(user.user_id, project_id, access_token=user.access_token)
    if not ok:
        raise HTTPException(status_code=404, detail="RFP project not found.")
    try:
        hybrid_rag.delete_project_chunks(user.user_id, project_id, access_token=user.access_token)
    except Exception:
        pass
    return {"deleted": True, "project_id": project_id}


@app.post("/api/v1/projects/shred")
async def shred_project_v6(
    title: str = Form(default=""),
    client_label: str = Form(default=""),
    brief_text: str = Form(default=""),
    input_type: str = Form(default="kak"),
    output_language: str = Form(default="id"),
    currency: str = Form(default="IDR"),
    execution_mode: ExecutionMode = Form(default="free_python"),
    files: list[UploadFile] = File(default=[]),
    user: AuthenticatedUser = Depends(resolve_user),
    store: ProjectStore = Depends(get_project_store),
    vault: CredentialVault = Depends(get_vault),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
    mem_store: CumulativeMemoryStore = Depends(get_memory_store),
) -> dict[str, Any]:
    """v6.0 Stage 1-2: Multi-file structured extraction (+ optional Vision OCR), full indexing, & AI Tender Shredding."""
    effective_mode, strict_live, user_creds = _resolve_execution_policy(execution_mode, user, vault)
    enable_ocr = bool(user_creds and LiveLLMClient().is_live_ready(user_creds))

    sources: list[dict[str, Any]] = []
    all_pages: list[dict[str, Any]] = []
    combined_sections: list[str] = []
    total_ocr_pages = 0

    clean_brief = (brief_text or "").strip()
    if clean_brief:
        sources.append(
            {
                "filename": "initial-brief.txt",
                "source_type": input_type,
                "page_count": 1,
                "char_count": len(clean_brief),
                "excerpt": clean_brief[:280],
            }
        )
        all_pages.append({"page_number": 1, "section_title": "Brief Awal", "chunk_type": "text", "text": clean_brief, "filename": "initial-brief.txt"})
        combined_sections.append(clean_brief)

    for f in files:
        raw = await _read_upload_bounded(f)
        fname = f.filename or "rfp_doc.pdf"
        try:
            pages, page_count, ocr_count = await asyncio.to_thread(
                extract_document_structured_pages,
                fname,
                raw,
                user_creds=user_creds if enable_ocr else None,
                enable_vision_ocr=enable_ocr,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        total_ocr_pages += int(ocr_count or 0)
        joined = "\n\n".join(f"[Hal {p.get('page_number', 1)}]\n{p.get('text', '')}" for p in pages if p.get("text")).strip()
        for p in pages:
            all_pages.append({**p, "filename": fname})
        sources.append(
            {
                "filename": fname,
                "source_type": fname.rsplit(".", 1)[-1].lower() if "." in fname else "doc",
                "page_count": max(1, int(page_count or 1)),
                "char_count": len(joined),
                "ocr_pages_count": int(ocr_count or 0),
                "excerpt": joined[:280],
            }
        )
        if joined:
            combined_sections.append(f"=== DOKUMEN: {fname} ===\n{joined}")

    full_text = "\n\n".join(combined_sections).strip()
    if len(full_text) < 10:
        raise HTTPException(status_code=400, detail="Minimal masukkan brief KAK/TOR atau unggah 1 dokumen tender yang valid.")

    proj_title = title.strip() or (files[0].filename if files else "New Enterprise RFP")
    eff_lang = "en" if output_language == "en" else "id"
    eff_cur = "USD" if currency == "USD" else "IDR"
    proj = store.create_project(
        user_id=user.user_id,
        title=proj_title,
        client_label=client_label.strip() or proj_title,
        input_type=input_type,
        output_language=eff_lang,
        currency=eff_cur,
        brief_text=full_text[:120000],
        sources=sources,
        access_token=user.access_token,
    )

    chunk_count = 0
    if all_pages:
        pages_by_file: dict[str, list[dict[str, Any]]] = {}
        for p in all_pages:
            pfname = str(p.get("filename") or "brief.txt")
            pages_by_file.setdefault(pfname, []).append(p)
        try:
            for pfname, plist in pages_by_file.items():
                cnt = await asyncio.to_thread(
                    hybrid_rag.index_project_pages,
                    user_id=user.user_id,
                    project_id=proj.id,
                    filename=pfname,
                    pages=plist,
                    access_token=user.access_token,
                    user_creds=user_creds,
                )
                chunk_count += int(cnt or 0)
        except Exception:
            chunk_count = len(all_pages)

    seller_profile = seller_ctx.get_profile(user.user_id, user.access_token)
    db_memory_ctx, _ = mem_store.build_unified_db_context(
        user_id=user.user_id,
        project_id=proj.id,
        client_label=proj.client_label or proj.title,
        access_token=user.access_token,
    )
    try:
        shred_summary, opening_msg, _det_ind, _det_mo, _prov, _warn = await asyncio.to_thread(
            shred_tender_and_brief,
            project_id=proj.id,
            user_id=user.user_id,
            title=proj.title,
            client_label=proj.client_label,
            brief_text=full_text[:120000],
            seller_profile=seller_profile,
            db_memory_ctx=db_memory_ctx,
            execution_mode=effective_mode,
            user_creds=user_creds,
            output_language=proj.output_language,
            access_token=user.access_token,
            strict_live=strict_live,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=f"Live AI Error: {exc}") from exc

    if not isinstance(shred_summary, dict):
        shred_summary = {}
    if not isinstance(opening_msg, dict):
        opening_msg = {
            "msg_id": f"msg-{int(time.time())}",
            "role": "assistant",
            "content": str(opening_msg or "Dokumen tender berhasil di-shred dan siap didiskusikan."),
            "quick_replies": [],
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }

    updated = store.update_project_fields(
        user.user_id,
        proj.id,
        access_token=user.access_token,
        current_stage="SHREDDED",
        shred_summary=shred_summary,
        discussion=[opening_msg],
        chunk_count=int(chunk_count or 0),
        ocr_pages_count=int(total_ocr_pages or 0),
        sources=sources,
        brief_text=full_text[:120000],
    )
    mem_store.record_memory(
        user.user_id,
        "rfp_document",
        f"Tender di-shred: {proj_title} ({len(sources)} sumber, {chunk_count} chunks, {total_ocr_pages} OCR hal).",
        account_id=proj.id,
        company_name=proj.client_label or proj.title,
        access_token=user.access_token,
    )
    return {"project": (updated or proj).model_dump(mode="json")}


@app.post("/api/v1/projects/{project_id}/discuss")
async def discuss_project_strategy(
    project_id: str,
    req: ShredDiscussRequest,
    user: AuthenticatedUser = Depends(resolve_user),
    store: ProjectStore = Depends(get_project_store),
    vault: CredentialVault = Depends(get_vault),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
    mem_store: CumulativeMemoryStore = Depends(get_memory_store),
) -> dict[str, Any]:
    proj = store.get_project(user.user_id, project_id, access_token=user.access_token)
    if not proj:
        raise HTTPException(status_code=404, detail="RFP project not found.")
    effective_mode, strict_live, user_creds = _resolve_execution_policy(req.execution_mode, user, vault)
    seller_profile = seller_ctx.get_profile(user.user_id, user.access_token)

    ts = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    discussion = list(proj.discussion or [])
    discussion.append({"role": "user", "content": req.message.strip(), "created_at": ts})

    try:
        reply_msg, learned_pref, _prov, _warn = await asyncio.to_thread(
            discuss_tender_strategy,
            title=proj.title,
            current_discussion=discussion,
            shred_summary=proj.shred_summary,
            user_message=req.message.strip(),
            execution_mode=effective_mode,
            user_creds=user_creds,
            output_language=proj.output_language,
            strict_live=strict_live,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=f"Live AI Error: {exc}") from exc

    if not isinstance(reply_msg, dict):
        reply_msg = {
            "msg_id": f"msg-{int(time.time())}",
            "role": "assistant",
            "content": str(reply_msg),
            "quick_replies": [],
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
    learned_pref = str(learned_pref or "").strip()

    discussion.append(reply_msg)
    updated = store.update_project_fields(
        user.user_id,
        project_id,
        access_token=user.access_token,
        discussion=discussion,
    )
    if learned_pref:
        mem_store.record_memory(
            user.user_id,
            "preference",
            f"Preferensi tender ({proj.client_label or proj.title}): {learned_pref}",
            account_id=project_id,
            company_name=proj.client_label or proj.title,
            access_token=user.access_token,
        )
    return {"project": (updated or proj).model_dump(mode="json"), "reply": reply_msg}


@app.post("/api/v1/projects/{project_id}/ask")
async def ask_project_tender(
    project_id: str,
    req: TenderAskRequest,
    user: AuthenticatedUser = Depends(resolve_user),
    store: ProjectStore = Depends(get_project_store),
    vault: CredentialVault = Depends(get_vault),
) -> dict[str, Any]:
    proj = store.get_project(user.user_id, project_id, access_token=user.access_token)
    if not proj:
        raise HTTPException(status_code=404, detail="RFP project not found.")
    effective_mode, strict_live, user_creds = _resolve_execution_policy(req.execution_mode, user, vault)
    try:
        res = await asyncio.to_thread(
            ask_tender_document,
            user_id=user.user_id,
            project_id=proj.id,
            question=req.question.strip(),
            brief_text=proj.brief_text or "",
            execution_mode=effective_mode,
            user_creds=user_creds,
            output_language=proj.output_language,
            top_k=req.top_k,
            access_token=user.access_token,
            strict_live=strict_live,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=f"Live AI Error: {exc}") from exc
    return {
        "question": req.question.strip(),
        "answer": res.get("answer", "") if isinstance(res, dict) else str(res),
        "citations": res.get("citations", []) if isinstance(res, dict) else [],
        "provider_used": res.get("provider_used", "local-extractive") if isinstance(res, dict) else "local-extractive",
    }


@app.post("/api/v1/projects/{project_id}/outcome")
async def set_project_outcome(
    project_id: str,
    req: ProjectOutcomeRequest,
    user: AuthenticatedUser = Depends(resolve_user),
    store: ProjectStore = Depends(get_project_store),
    mem_store: CumulativeMemoryStore = Depends(get_memory_store),
) -> dict[str, Any]:
    proj = store.get_project(user.user_id, project_id, access_token=user.access_token)
    if not proj:
        raise HTTPException(status_code=404, detail="RFP project not found.")
    updated = store.update_project_fields(
        user.user_id,
        project_id,
        access_token=user.access_token,
        outcome_status=req.outcome_status,
        outcome_reason=req.outcome_reason.strip(),
    )
    industry = proj.analysis.detected_industry if proj.analysis else ""
    lesson = mem_store.record_win_loss_lesson(
        user.user_id,
        project_id,
        proj.client_label or proj.title,
        industry,
        req.outcome_status,
        req.outcome_reason.strip(),
        access_token=user.access_token,
    )
    return {"project": (updated or proj).model_dump(mode="json"), "outcome_status": req.outcome_status, "memory": lesson}


@app.post("/api/v1/projects/{project_id}/sources/upload")
async def upload_project_sources(
    project_id: str,
    files: list[UploadFile] = File(...),
    user: AuthenticatedUser = Depends(resolve_user),
    store: ProjectStore = Depends(get_project_store),
    vault: CredentialVault = Depends(get_vault),
    mem_store: CumulativeMemoryStore = Depends(get_memory_store),
) -> dict[str, Any]:
    proj = store.get_project(user.user_id, project_id, access_token=user.access_token)
    if not proj:
        raise HTTPException(status_code=404, detail="RFP project not found.")
    creds = vault.get_decrypted_credentials(user.user_id, access_token=user.access_token)

    new_sources = list(proj.sources)
    appended_chunks: list[str] = []
    processed_names: list[str] = []
    pages_to_index: list[dict[str, Any]] = []
    added_ocr = 0
    for f in files:
        raw = await _read_upload_bounded(f)
        fname = f.filename or "rfp_doc.pdf"
        try:
            src = await asyncio.to_thread(extract_uploaded_file, fname, raw)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        processed_names.append(fname)
        added_ocr += int(getattr(src, "ocr_pages_count", 0) or 0)
        if getattr(src, "structured_pages", None):
            for p in src.structured_pages or []:
                pages_to_index.append({**p, "filename": fname})
        elif src.extracted_text:
            pages_to_index.append({"page_number": 1, "section_title": fname, "chunk_type": "text", "text": src.extracted_text, "filename": fname})
        new_sources.append(
            {
                "filename": src.filename,
                "source_type": src.source_type,
                "page_count": src.page_count,
                "char_count": src.char_count,
                "excerpt": src.extracted_text[:280],
            }
        )
        appended_chunks.append(f"\n\n=== DOKUMEN: {src.filename} ({src.source_type.upper()}) ===\n{src.extracted_text}")

    next_chunk_count = proj.chunk_count
    if pages_to_index:
        pages_by_file: dict[str, list[dict[str, Any]]] = {}
        for p in pages_to_index:
            pfname = str(p.get("filename") or "rfp_doc")
            pages_by_file.setdefault(pfname, []).append(p)
        try:
            added_chunks = 0
            for pfname, plist in pages_by_file.items():
                cnt = await asyncio.to_thread(
                    hybrid_rag.index_project_pages,
                    user_id=user.user_id,
                    project_id=project_id,
                    filename=pfname,
                    pages=plist,
                    access_token=user.access_token,
                    user_creds=creds,
                )
                added_chunks += int(cnt or 0)
            next_chunk_count = max(proj.chunk_count, proj.chunk_count + added_chunks)
        except Exception:
            pass

    next_brief = (proj.brief_text + "".join(appended_chunks)).strip()[:120000]
    updated = store.update_project_fields(
        user.user_id,
        project_id,
        access_token=user.access_token,
        brief_text=next_brief,
        sources=new_sources,
        chunk_count=next_chunk_count,
        ocr_pages_count=proj.ocr_pages_count + added_ocr,
    )
    mem_store.record_memory(
        user.user_id,
        "rfp_document",
        f"Dokumen KAK/TOR ({', '.join(processed_names)}) diunggah ke proyek {proj.title}",
        account_id=project_id,
        company_name=proj.client_label or proj.title,
        access_token=user.access_token,
    )
    return {"files_processed": processed_names, "project": updated.model_dump() if updated else proj.model_dump()}


@app.post("/api/v1/projects/{project_id}/sources/note")
async def add_project_note(
    project_id: str,
    req: ProjectNoteRequest,
    user: AuthenticatedUser = Depends(resolve_user),
    store: ProjectStore = Depends(get_project_store),
    mem_store: CumulativeMemoryStore = Depends(get_memory_store),
) -> dict[str, Any]:
    proj = store.get_project(user.user_id, project_id, access_token=user.access_token)
    if not proj:
        raise HTTPException(status_code=404, detail="RFP project not found.")
    new_sources = [
        *proj.sources,
        {
            "filename": req.title,
            "source_type": "note",
            "page_count": 1,
            "char_count": len(req.content),
            "excerpt": req.content[:280],
        },
    ]
    next_brief = (proj.brief_text + f"\n\n=== CATATAN: {req.title} ===\n{req.content.strip()}").strip()[:120000]
    updated = store.update_project(
        user.user_id,
        project_id,
        brief_text=next_brief,
        sources=new_sources,
        access_token=user.access_token,
    )
    mem_store.record_memory(
        user.user_id,
        "field_intel",
        f"Catatan proyek RFP {proj.client_label or proj.title} ({req.title}): {req.content.strip()[:260]}",
        account_id=project_id,
        company_name=proj.client_label or proj.title,
        access_token=user.access_token,
    )
    return {"project": updated.model_dump() if updated else proj.model_dump()}


async def _run_project_analysis_core(
    *,
    proj: Any,
    user: AuthenticatedUser,
    effective_mode: ExecutionMode,
    strict_live: bool,
    user_creds: dict[str, str],
    contract_months: int,
    discount_pct: float,
    architect_note: str,
    store: ProjectStore,
    seller_ctx: SellerContextStore,
    mem_store: CumulativeMemoryStore,
    progress_cb: Any = None,
) -> dict[str, Any]:
    rate_card, _ = seller_ctx.list_effective_rate_card(user.user_id, user.access_token)
    seller_profile = seller_ctx.get_profile(user.user_id, user.access_token)
    rag_query = f"{proj.title} {proj.client_label} {proj.brief_text[:600]} {architect_note}"

    # Ensure project text is indexed into hybrid RAG for Ask Tender / citations
    chunk_count = int(getattr(proj, "chunk_count", 0) or 0)
    if chunk_count == 0 and (proj.brief_text or "").strip():
        src_fname = proj.sources[0]["filename"] if proj.sources else "brief.txt"
        try:
            chunk_count = await asyncio.to_thread(
                hybrid_rag.index_project_pages,
                user_id=user.user_id,
                project_id=proj.id,
                filename=src_fname,
                pages=[
                    {
                        "page_number": 1,
                        "section_title": proj.title,
                        "chunk_type": "text",
                        "text": proj.brief_text,
                    }
                ],
                access_token=user.access_token,
                user_creds=user_creds,
            )
        except Exception:
            chunk_count = 0

    kb_hits = seller_ctx.search_kb_chunks(
        user.user_id,
        query=rag_query,
        access_token=user.access_token,
        top_k=8,
        user_creds=user_creds,
    )
    seller_docs_ctx = "\n".join(
        f"- [{h['filename']} · Hal {h['page_number']}]: {h['content'][:680]}" for h in kb_hits
    )
    precedent_projects = store.find_precedent_projects(
        user.user_id,
        query_text=rag_query,
        exclude_project_id=proj.id,
        limit=3,
    )
    db_mem_ctx, mem_sources = mem_store.build_unified_db_context(
        user_id=user.user_id,
        project_id=proj.id,
        client_label=proj.client_label or proj.title,
        access_token=user.access_token,
    )
    analysis = await asyncio.to_thread(
        execute_rfp_pipeline,
        project=proj,
        rate_card=rate_card,
        seller_profile=seller_profile,
        seller_docs_context=seller_docs_ctx,
        db_memory_context=db_mem_ctx,
        memory_sources_used=mem_sources,
        execution_mode=effective_mode,
        user_creds=user_creds,
        contract_months=contract_months,
        discount_pct=discount_pct,
        architect_note=architect_note,
        strict_live=strict_live,
        progress_cb=progress_cb,
        kb_hits=kb_hits,
        precedent_projects=precedent_projects,
        discussion=proj.discussion,
        shred_summary=proj.shred_summary,
        ppn_pct=proj.ppn_pct,
        usd_fx_rate=proj.usd_fx_rate,
        access_token=user.access_token,
    )
    updated = store.update_project_fields(
        user.user_id,
        proj.id,
        access_token=user.access_token,
        client_label=proj.client_label or analysis.client_profile_summary[:60] or proj.title,
        output_language=analysis.output_language,
        currency=analysis.currency,
        analysis=analysis,
        current_stage="READY",
        ppn_pct=analysis.ppn_pct,
        usd_fx_rate=analysis.usd_fx_rate,
        chunk_count=max(proj.chunk_count, int(chunk_count or 0)),
    )
    mem_store.record_memory(
        user.user_id,
        "rfp_analysis",
        f"RFP {proj.title} ({analysis.detected_industry}): Net Rp {analysis.net_tco_idr/1e9:.2f}M ({analysis.contract_months} bln, Margin {analysis.blended_margin_pct:.1f}%), Readiness {analysis.bid_readiness_score}/100",
        account_id=proj.id,
        company_name=proj.client_label or proj.title,
        industry=analysis.detected_industry,
        access_token=user.access_token,
    )
    return {"project": updated.model_dump() if updated else proj.model_dump(), "analysis": analysis.model_dump()}


@app.post("/api/v1/projects/{project_id}/analyze")
async def analyze_project_sync(
    project_id: str,
    req: ProjectAnalyzeRequest,
    user: AuthenticatedUser = Depends(resolve_user),
    store: ProjectStore = Depends(get_project_store),
    vault: CredentialVault = Depends(get_vault),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
    mem_store: CumulativeMemoryStore = Depends(get_memory_store),
) -> dict[str, Any]:
    proj = store.get_project(user.user_id, project_id, access_token=user.access_token)
    if not proj:
        raise HTTPException(status_code=404, detail="RFP project not found.")
    effective_mode, strict_live, user_creds = _resolve_execution_policy(req.execution_mode, user, vault)
    proj = store.update_project(
        user.user_id, project_id, output_language=req.output_language, currency=req.currency, access_token=user.access_token
    ) or proj
    eff_months = req.contract_months or (proj.analysis.contract_months if proj.analysis else 36)
    eff_disc = req.discount_pct if req.discount_pct is not None else (proj.analysis.discount_pct if proj.analysis else 0.0)
    try:
        return await _run_project_analysis_core(
            proj=proj,
            user=user,
            effective_mode=effective_mode,
            strict_live=strict_live,
            user_creds=user_creds,
            contract_months=eff_months,
            discount_pct=eff_disc,
            architect_note=req.architect_note,
            store=store,
            seller_ctx=seller_ctx,
            mem_store=mem_store,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=f"Live AI Error: {exc}") from exc


@app.post("/api/v1/projects/{project_id}/analyze-stream")
async def analyze_project_stream(
    project_id: str,
    req: ProjectAnalyzeRequest,
    user: AuthenticatedUser = Depends(resolve_user),
    store: ProjectStore = Depends(get_project_store),
    vault: CredentialVault = Depends(get_vault),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
    mem_store: CumulativeMemoryStore = Depends(get_memory_store),
) -> StreamingResponse:
    proj = store.get_project(user.user_id, project_id, access_token=user.access_token)
    if not proj:
        raise HTTPException(status_code=404, detail="RFP project not found.")
    effective_mode, strict_live, user_creds = _resolve_execution_policy(req.execution_mode, user, vault)
    proj = store.update_project(
        user.user_id, project_id, output_language=req.output_language, currency=req.currency, access_token=user.access_token
    ) or proj
    eff_months = req.contract_months or (proj.analysis.contract_months if proj.analysis else 36)
    eff_disc = req.discount_pct if req.discount_pct is not None else (proj.analysis.discount_pct if proj.analysis else 0.0)

    queue: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue()
    loop = asyncio.get_running_loop()
    t0 = time.perf_counter()

    def _cb(step: str, status: str, message: str, detail: str = "") -> None:
        loop.call_soon_threadsafe(
            queue.put_nowait,
            {"type": "progress", "step": step, "status": status, "message": message, "detail": detail, "elapsed_s": round(time.perf_counter() - t0, 1)},
        )

    async def _worker() -> None:
        try:
            _cb("intake", "done", f"Memuat {len(proj.sources)} sumber KAK/TOR & konteks perusahaan", detail=proj.title)
            result = await _run_project_analysis_core(
                proj=proj,
                user=user,
                effective_mode=effective_mode,
                strict_live=strict_live,
                user_creds=user_creds,
                contract_months=eff_months,
                discount_pct=eff_disc,
                architect_note=req.architect_note,
                store=store,
                seller_ctx=seller_ctx,
                mem_store=mem_store,
                progress_cb=_cb,
            )
            await queue.put({"type": "complete", "elapsed_s": round(time.perf_counter() - t0, 1), "payload": result})
        except Exception as exc:
            await queue.put({"type": "error", "message": str(exc)})
        finally:
            await queue.put(None)

    async def _gen():
        task = asyncio.create_task(_worker())
        try:
            while True:
                try:
                    item = await asyncio.wait_for(queue.get(), timeout=3.0)
                except asyncio.TimeoutError:
                    yield f"data: {json.dumps({'type': 'heartbeat', 'elapsed_s': round(time.perf_counter() - t0, 1)})}\n\n"
                    continue
                if item is None:
                    break
                yield f"data: {json.dumps(item, ensure_ascii=False)}\n\n"
        finally:
            if not task.done():
                task.cancel()

    return StreamingResponse(_gen(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.post("/api/v1/projects/launch-stream")
async def launch_project_stream(
    req: ProjectQuickLaunchRequest,
    user: AuthenticatedUser = Depends(resolve_user),
    store: ProjectStore = Depends(get_project_store),
    vault: CredentialVault = Depends(get_vault),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
    mem_store: CumulativeMemoryStore = Depends(get_memory_store),
) -> StreamingResponse:
    """1-Box Zero-Friction RFP Launch + Real-Time SSE Progress Stream."""
    effective_mode, strict_live, user_creds = _resolve_execution_policy(req.execution_mode, user, vault)
    queue: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue()
    loop = asyncio.get_running_loop()
    t0 = time.perf_counter()

    def _cb(step: str, status: str, message: str, detail: str = "") -> None:
        loop.call_soon_threadsafe(
            queue.put_nowait,
            {"type": "progress", "step": step, "status": status, "message": message, "detail": detail, "elapsed_s": round(time.perf_counter() - t0, 1)},
        )

    async def _worker() -> None:
        try:
            _cb("intake", "running", f"Membuat workspace RFP & memindai PII untuk '{req.title}'...")
            brief = req.brief_text.strip() or f"Permintaan solusi enterprise: {req.title} untuk klien {req.client_label or req.title}."
            sources = [{"filename": "brief-input.txt", "source_type": req.input_type, "page_count": 1, "char_count": len(brief), "excerpt": brief[:280]}]
            proj = store.create_project(
                user_id=user.user_id,
                title=req.title,
                client_label=req.client_label or req.title,
                input_type=req.input_type,
                output_language=req.output_language,
                currency=req.currency,
                brief_text=brief,
                sources=sources,
                access_token=user.access_token,
            )
            _cb("intake", "done", "Workspace dibuat & brief KAK/TOR siap dianalisis", detail=proj.id)
            result = await _run_project_analysis_core(
                proj=proj,
                user=user,
                effective_mode=effective_mode,
                strict_live=strict_live,
                user_creds=user_creds,
                contract_months=req.contract_months,
                discount_pct=req.discount_pct,
                architect_note="",
                store=store,
                seller_ctx=seller_ctx,
                mem_store=mem_store,
                progress_cb=_cb,
            )
            await queue.put({"type": "complete", "elapsed_s": round(time.perf_counter() - t0, 1), "payload": result})
        except Exception as exc:
            await queue.put({"type": "error", "message": str(exc)})
        finally:
            await queue.put(None)

    async def _gen():
        task = asyncio.create_task(_worker())
        try:
            while True:
                try:
                    item = await asyncio.wait_for(queue.get(), timeout=3.0)
                except asyncio.TimeoutError:
                    yield f"data: {json.dumps({'type': 'heartbeat', 'elapsed_s': round(time.perf_counter() - t0, 1)})}\n\n"
                    continue
                if item is None:
                    break
                yield f"data: {json.dumps(item, ensure_ascii=False)}\n\n"
        finally:
            if not task.done():
                task.cancel()

    return StreamingResponse(_gen(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.post("/api/v1/projects/launch-with-files")
async def launch_project_with_files(
    title: str = Form(...),
    client_label: str = Form(default=""),
    brief_text: str = Form(default=""),
    input_type: str = Form(default="kak"),
    execution_mode: ExecutionMode = Form(default="free_python"),
    output_language: str = Form(default="id"),
    currency: str = Form(default="IDR"),
    contract_months: int = Form(default=36),
    discount_pct: float = Form(default=0.0),
    files: list[UploadFile] = File(default=[]),
    user: AuthenticatedUser = Depends(resolve_user),
    store: ProjectStore = Depends(get_project_store),
    vault: CredentialVault = Depends(get_vault),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
    mem_store: CumulativeMemoryStore = Depends(get_memory_store),
) -> dict[str, Any]:
    effective_mode, strict_live, user_creds = _resolve_execution_policy(execution_mode, user, vault)
    file_tuples: list[tuple[str, bytes]] = []
    for f in files:
        file_tuples.append((f.filename or "rfp.pdf", await _read_upload_bounded(f)))
    try:
        bundle = await asyncio.to_thread(ingest_inputs, pasted_text=brief_text, uploaded_files=file_tuples)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    sources = [
        {
            "filename": s.filename,
            "source_type": s.source_type,
            "page_count": s.page_count,
            "char_count": s.char_count,
            "excerpt": s.extracted_text[:280],
        }
        for s in bundle.sources
    ]
    proj = store.create_project(
        user_id=user.user_id,
        title=title.strip() or (file_tuples[0][0] if file_tuples else "New Enterprise RFP"),
        client_label=client_label.strip() or title.strip(),
        input_type=input_type,
        output_language="en" if output_language == "en" else "id",
        currency="USD" if currency == "USD" else "IDR",
        brief_text=bundle.combined_raw_text[:120000],
        sources=sources,
        access_token=user.access_token,
    )
    try:
        return await _run_project_analysis_core(
            proj=proj,
            user=user,
            effective_mode=effective_mode,
            strict_live=strict_live,
            user_creds=user_creds,
            contract_months=contract_months,
            discount_pct=discount_pct,
            architect_note="",
            store=store,
            seller_ctx=seller_ctx,
            mem_store=mem_store,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=f"Live AI Error: {exc}") from exc


@app.put("/api/v1/projects/{project_id}/boq-builder")
async def save_boq_builder(
    project_id: str,
    req: BoqBuilderSaveRequest,
    user: AuthenticatedUser = Depends(resolve_user),
    store: ProjectStore = Depends(get_project_store),
    mem_store: CumulativeMemoryStore = Depends(get_memory_store),
) -> dict[str, Any]:
    """Flexible Commercial BoQ & Deal Desk Builder: change months, discount %, margin, add/remove items & teach AI."""
    proj = store.get_project(user.user_id, project_id, access_token=user.access_token)
    if not proj or not proj.analysis:
        raise HTTPException(status_code=404, detail="Analyzed RFP project not found.")

    before_items = [b.model_dump() for b in proj.analysis.boq_items]
    before_disc = proj.analysis.discount_pct
    before_months = proj.analysis.contract_months
    before_industry = proj.analysis.detected_industry

    rebuilt = rebuild_boq_commercial(
        proj.analysis,
        project_title=proj.title,
        client_label=proj.client_label or proj.title,
        contract_months=req.contract_months,
        discount_pct=req.discount_pct,
        ppn_pct=req.ppn_pct,
        usd_fx_rate=req.usd_fx_rate,
        items=req.items,
    )
    updated = store.update_project_fields(
        user.user_id,
        project_id,
        access_token=user.access_token,
        analysis=rebuilt,
        ppn_pct=req.ppn_pct,
        usd_fx_rate=req.usd_fx_rate,
    )
    mem_store.record_edit_diff_learning(
        user.user_id,
        project_id,
        proj.client_label or proj.title,
        rebuilt.detected_industry or before_industry,
        before_items,
        [b.model_dump() for b in rebuilt.boq_items],
        before_disc,
        req.discount_pct,
        before_months,
        req.contract_months,
        access_token=user.access_token,
    )
    yrs = f"{req.contract_months // 12} thn" if req.contract_months % 12 == 0 else f"{req.contract_months} bln"
    items_desc = "; ".join(f"{b.solution_name} ({b.unit_count:g} {b.unit_label}, OTC Rp {b.unit_otc_idr:,.0f}, MRC Rp {b.unit_monthly_idr:,.0f}/bln)" for b in rebuilt.boq_items[:5])
    mem_store.record_memory(
        user.user_id,
        "boq_correction",
        f"BoQ Deal Desk {proj.client_label or proj.title} ({yrs}, Diskon {req.discount_pct}%, Margin {rebuilt.blended_margin_pct:.1f}%): {items_desc} -> Net Rp {rebuilt.net_tco_idr/1e9:.2f}M",
        account_id=project_id,
        company_name=proj.client_label or proj.title,
        industry=rebuilt.detected_industry,
        detail={
            "contract_months": req.contract_months,
            "discount_pct": req.discount_pct,
            "ppn_pct": req.ppn_pct,
            "usd_fx_rate": req.usd_fx_rate,
            "net_tco_idr": rebuilt.net_tco_idr,
        },
        access_token=user.access_token,
    )
    return {"project": updated.model_dump() if updated else proj.model_dump(), "analysis": rebuilt.model_dump()}


# ==============================================================================
# CONSULTING DELIVERABLE EXPORTERS (PPTX, PDF, DOCX, EXCEL BOQ, MARKDOWN)
# ==============================================================================
@app.get("/api/v1/projects/{project_id}/export/pptx")
async def export_project_pptx(
    project_id: str,
    mode: str = Query(default="client"),
    user: AuthenticatedUser = Depends(resolve_user),
    store: ProjectStore = Depends(get_project_store),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
) -> Response:
    eff_mode = _validate_export_mode(mode)
    proj = store.get_project(user.user_id, project_id, access_token=user.access_token)
    if not proj or not proj.analysis:
        raise HTTPException(status_code=404, detail="Analyze project first before exporting PPTX.")
    profile = seller_ctx.get_profile(user.user_id, user.access_token)
    data = await asyncio.to_thread(analysis_to_pptx_bytes, proj, proj.analysis, mode=eff_mode, seller_profile=profile)
    suffix = "Internal" if eff_mode == "internal" else "Client"
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.presentationml.presentation",
        headers={"Content-Disposition": f'attachment; filename="RFP_Proposal_{project_id}_{suffix}.pptx"'},
    )


@app.get("/api/v1/projects/{project_id}/export/pdf")
async def export_project_pdf(
    project_id: str,
    mode: str = Query(default="client"),
    user: AuthenticatedUser = Depends(resolve_user),
    store: ProjectStore = Depends(get_project_store),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
) -> Response:
    eff_mode = _validate_export_mode(mode)
    proj = store.get_project(user.user_id, project_id, access_token=user.access_token)
    if not proj or not proj.analysis:
        raise HTTPException(status_code=404, detail="Analyze project first before exporting PDF.")
    profile = seller_ctx.get_profile(user.user_id, user.access_token)
    data = await asyncio.to_thread(analysis_to_pdf_bytes, proj, proj.analysis, mode=eff_mode, seller_profile=profile)
    suffix = "Internal" if eff_mode == "internal" else "Client"
    return Response(
        content=data,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="RFP_Proposal_{project_id}_{suffix}.pdf"'},
    )


@app.get("/api/v1/projects/{project_id}/export/docx")
async def export_project_docx(
    project_id: str,
    mode: str = Query(default="client"),
    user: AuthenticatedUser = Depends(resolve_user),
    store: ProjectStore = Depends(get_project_store),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
) -> Response:
    eff_mode = _validate_export_mode(mode)
    proj = store.get_project(user.user_id, project_id, access_token=user.access_token)
    if not proj or not proj.analysis:
        raise HTTPException(status_code=404, detail="Analyze project first before exporting DOCX.")
    profile = seller_ctx.get_profile(user.user_id, user.access_token)
    data = await asyncio.to_thread(analysis_to_docx_bytes, proj, proj.analysis, mode=eff_mode, seller_profile=profile)
    suffix = "Internal" if eff_mode == "internal" else "Client"
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": f'attachment; filename="RFP_Proposal_{project_id}_{suffix}.docx"'},
    )


@app.get("/api/v1/projects/{project_id}/export/xlsx")
async def export_project_xlsx(
    project_id: str,
    mode: str = Query(default="client"),
    user: AuthenticatedUser = Depends(resolve_user),
    store: ProjectStore = Depends(get_project_store),
    seller_ctx: SellerContextStore = Depends(get_seller_ctx),
) -> Response:
    eff_mode = _validate_export_mode(mode)
    proj = store.get_project(user.user_id, project_id, access_token=user.access_token)
    if not proj or not proj.analysis:
        raise HTTPException(status_code=404, detail="Analyze project first before exporting Excel BoQ.")
    profile = seller_ctx.get_profile(user.user_id, user.access_token)
    data = await asyncio.to_thread(analysis_to_xlsx_bytes, proj, proj.analysis, mode=eff_mode, seller_profile=profile)
    suffix = "Internal" if eff_mode == "internal" else "Client"
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="RFP_BoQ_{project_id}_{suffix}.xlsx"'},
    )


@app.get("/api/v1/projects/{project_id}/export/markdown")
async def export_project_md(
    project_id: str,
    user: AuthenticatedUser = Depends(resolve_user),
    store: ProjectStore = Depends(get_project_store),
) -> PlainTextResponse:
    proj = store.get_project(user.user_id, project_id, access_token=user.access_token)
    if not proj or not proj.analysis:
        raise HTTPException(status_code=404, detail="Analyze project first before exporting Markdown.")
    return PlainTextResponse(analysis_to_markdown(proj, proj.analysis))
