"""Comprehensive Pytest Suite for RFP Architect v5.0 (Unified Enterprise AI Solutions Suite)."""

from __future__ import annotations

import io
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.llm_provider import _extract_gemini_text, _is_safe_public_url
from app.core.security import CredentialVault
from app.main import app, get_memory_store, get_project_store, get_seller_ctx, get_vault
from app.services.memory_store import CumulativeMemoryStore
from app.services.pii_guardrail import redact_pii
from app.services.projects import ProjectStore
from app.services.seller_context_store import SellerContextStore


@pytest.fixture()
def client(tmp_path: Path):
    test_db = tmp_path / "test_rfp_v5.db"
    store = ProjectStore(db_path=test_db)
    vault = CredentialVault(db_path=test_db)
    seller_ctx = SellerContextStore(db_path=test_db)
    mem_store = CumulativeMemoryStore(db_path=test_db)
    app.dependency_overrides[get_project_store] = lambda: store
    app.dependency_overrides[get_vault] = lambda: vault
    app.dependency_overrides[get_seller_ctx] = lambda: seller_ctx
    app.dependency_overrides[get_memory_store] = lambda: mem_store
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_health_and_demo_sandbox_seeding(client: TestClient):
    res = client.get("/api/v1/health")
    assert res.status_code == 200
    assert res.json()["version"] == "5.0.0"
    assert res.json()["user"]["mode"] == "demo_sandbox"

    projs = client.get("/api/v1/projects").json()
    assert len(projs["projects"]) == 2
    assert projs["metrics"]["total_projects"] == 2


def test_authenticated_user_starts_empty_and_isolated(client: TestClient):
    h_alice = {"X-Workspace-User": "architect-alice"}
    h_bob = {"X-Workspace-User": "architect-bob"}

    assert client.get("/api/v1/projects", headers=h_alice).json()["projects"] == []

    created = client.post(
        "/api/v1/projects",
        headers=h_alice,
        json={
            "title": "KAK Modernisasi SD-WAN 30 Cabang",
            "client_label": "PT Logistik Nusantara",
            "input_type": "kak",
            "brief_text": "Kebutuhan koneksi SD-WAN 30 cabang SLA 99.95% dan SOC 24x7 kontrak 36 bulan.",
        },
    )
    assert created.status_code == 200
    pid = created.json()["project"]["id"]

    assert len(client.get("/api/v1/projects", headers=h_alice).json()["projects"]) == 1
    assert client.get("/api/v1/projects", headers=h_bob).json()["projects"] == []
    assert client.get(f"/api/v1/projects/{pid}", headers=h_bob).status_code == 404


def test_pii_redaction_and_thinking_parser_and_ssrf_guardrail():
    sample = "Email: cfo@bank.co.id, Telp: +62 812-3456-7890, NPWP: 01.234.567.8-901.000, IP: 10.20.30.40"
    out = redact_pii(sample)
    assert "[REDACTED_EMAIL]" in out.sanitized_text
    assert "[REDACTED_ID]" in out.sanitized_text
    assert "[REDACTED_IP]" in out.sanitized_text
    assert "[REDACTED_PHONE]" in out.sanitized_text
    assert out.report.total_redactions == 4

    thinking_payload = {
        "candidates": [
            {
                "content": {
                    "parts": [
                        {"thought": True, "text": "Internal reasoning trace..."},
                        {"text": '{"executive_summary": "Ringkasan proposal bersih."}'}
                    ]
                }
            }
        ]
    }
    assert "Ringkasan proposal bersih" in _extract_gemini_text(thinking_payload)
    assert "Internal reasoning" not in _extract_gemini_text(thinking_payload)

    assert _is_safe_public_url("http://127.0.0.1:8000")[0] is False
    assert _is_safe_public_url("http://localhost:3000")[0] is False


def test_shared_byok_vault_vertex_ai_gemini_and_ssrf_scan(client: TestClient):
    unauth = client.post("/api/v1/vault", json={"gemini_api_key": "AIzaSySyntheticTest123456"})
    assert unauth.status_code == 401

    headers = {"X-Workspace-User": "architect-vault"}
    bad_sa = client.post("/api/v1/vault", headers=headers, json={"default_provider": "vertex", "vertex_service_account_json": "invalid"})
    assert bad_sa.status_code == 400

    synthetic_sa = (
        '{"type":"service_account","project_id":"demo-gcp-proj-999",'
        '"client_email":"vertex-bot@demo-gcp-proj-999.iam.gserviceaccount.com",'
        '"private_key":"-----BEGIN PRIVATE KEY-----\\nSYNTHETIC_KEY_ONLY\\n-----END PRIVATE KEY-----\\n"}'
    )
    saved = client.post(
        "/api/v1/vault",
        headers=headers,
        json={
            "default_provider": "vertex",
            "vertex_service_account_json": synthetic_sa,
            "vertex_location": "global",
            "vertex_model": "gemini-4-hydrogen",
        },
    )
    assert saved.status_code == 200
    vb = saved.json()
    assert vb["has_vertex_key"] is True
    assert vb["vertex_project_id"] == "demo-gcp-proj-999"
    assert "SYNTHETIC_KEY_ONLY" not in str(vb)
    assert "BEGIN PRIVATE KEY" not in str(vb)

    ssrf = client.post(
        "/api/v1/vault/models",
        headers=headers,
        json={"provider": "openai", "api_key": "sk-test", "openai_base_url": "http://127.0.0.1:8000/v1"},
    )
    assert ssrf.status_code == 400


def test_my_company_profile_chunked_rag_kb_and_catalog_bulk(client: TestClient):
    headers = {"X-Workspace-User": "architect-mycompany"}

    # Strict live key check on AI auto-research & AI catalog text extractor
    assert client.post("/api/v1/company/auto-research", headers=headers, json={"company_name": "PT Nusantara Digital"}).status_code == 400
    assert client.post(
        "/api/v1/company/catalog/extract-text",
        headers=headers,
        json={"text": "Penawaran Managed SD-WAN OTC 15 Jt MRC 6.5 Jt per cabang", "source_name": "quote.txt"},
    ).status_code == 400

    # Save Seller Profile
    prof = client.put(
        "/api/v1/company/profile",
        headers=headers,
        json={
            "company_name": "PT Nusantara Digital Enterprise",
            "business_unit": "Enterprise ICT Solutions",
            "tagline": "Sovereign Cloud, Connectivity & SOC 24x7",
            "core_offerings": ["Managed SD-WAN", "Sovereign Cloud Tier-III", "Managed SOC 24x7"],
            "key_differentiators": ["Backbone Fiber Nasional", "SLA 99.95% IDR"],
            "certifications_sla": "ISO 27001, Tier-III DC",
            "presenter_team": "Tim Solution Architecture",
        },
    )
    assert prof.status_code == 200

    # Upload Chunked RAG KB Document + Test BM25 Search
    doc_bytes = (
        "Kapabilitas Perusahaan: Data Center Tier-III domestik patuh UU PDP & POJK.\n"
        "Managed SD-WAN mendukung hingga 500 cabang dengan SLA 99.95% dan Managed SOC 24x7."
    ).encode("utf-8")
    up = client.post(
        "/api/v1/company/documents",
        headers=headers,
        files=[("files", ("capability_2026.txt", io.BytesIO(doc_bytes), "text/plain"))],
    )
    assert up.status_code == 200
    assert up.json()["kb_count"] >= 1

    hits = client.post("/api/v1/company/kb/search", headers=headers, json={"query": "Managed SD-WAN SLA 99.95%", "top_k": 5})
    assert hits.status_code == 200
    assert hits.json()["count"] >= 1
    assert "SD-WAN" in hits.json()["hits"][0]["content"]

    # Bulk Save Product Catalog SKUs
    bulk = client.post(
        "/api/v1/company/catalog/bulk",
        headers=headers,
        json={
            "items": [
                {
                    "service_id": "RFP-SDW-01",
                    "name": "Managed SD-WAN Enterprise",
                    "treatment": "Connectivity",
                    "billing_model": "OTC+MRC",
                    "uom": "Cabang / Bulan",
                    "otc_idr": 15000000,
                    "mrc_idr": 7500000,
                    "margin_pct": 40.0,
                    "notes": "SLA 99.95%",
                },
                {
                    "service_id": "RFP-SOC-01",
                    "name": "Managed SOC 24x7 Essentials",
                    "treatment": "ICT Service",
                    "billing_model": "MRC (OpEx)",
                    "uom": "Tenant / Bulan",
                    "otc_idr": 50000000,
                    "mrc_idr": 45000000,
                    "margin_pct": 48.0,
                    "notes": "SIEM + Incident Response",
                },
            ]
        },
    )
    assert bulk.status_code == 200
    assert bulk.json()["saved_count"] == 2

    sync = client.get("/api/v1/suite/sync", headers=headers).json()
    assert sync["seller_profile"]["company_name"] == "PT Nusantara Digital Enterprise"
    assert sync["rate_card_count"] == 2


def test_full_rfp_sse_stream_boq_builder_discount_margin_and_all_exporters(client: TestClient):
    # 1. Pick Demo Project + upload an extra TXT KAK source + add note
    projs = client.get("/api/v1/projects").json()["projects"]
    pid = projs[0]["id"]

    up = client.post(
        f"/api/v1/projects/{pid}/sources/upload",
        files=[("files", ("addendum_kak.txt", io.BytesIO(b"Addendum KAK: Wajib patuh UU PDP, SLA 99.95%, tenor 36 bulan, 25 cabang."), "text/plain"))],
    )
    assert up.status_code == 200

    note = client.post(
        f"/api/v1/projects/{pid}/sources/note",
        json={"title": "Catatan Pre-Bid", "content": "Tim pengadaan meminta opsi pembayaran OpEx bulanan dalam Rupiah."},
    )
    assert note.status_code == 200

    # 2. Real-Time SSE Streaming Analysis
    stream = client.post(
        f"/api/v1/projects/{pid}/analyze-stream",
        json={"execution_mode": "free_python", "output_language": "id", "currency": "IDR", "contract_months": 36},
    )
    assert stream.status_code == 200
    assert "text/event-stream" in stream.headers.get("content-type", "")
    assert '"type": "progress"' in stream.text
    assert '"type": "complete"' in stream.text

    proj = client.get(f"/api/v1/projects/{pid}").json()["project"]
    analysis = proj["analysis"]
    assert analysis is not None
    assert len(analysis["slides"]) == 8
    assert len(analysis["compliance_matrix"]) >= 3
    assert len(analysis["aanwijzing_questions"]) >= 3
    assert "flowchart" in analysis["mermaid_diagram"]

    # 3. Flexible Commercial BoQ Builder (5 Years / 60m + 10% Discount + 2 Items + Teach AI Memory)
    builder = client.put(
        f"/api/v1/projects/{pid}/boq-builder",
        json={
            "contract_months": 60,
            "discount_pct": 10.0,
            "items": [
                {
                    "treatment": "Connectivity",
                    "solution_name": "Managed SD-WAN Enterprise",
                    "matched_sku": "CONN-SDWAN-01",
                    "pricing_source": "catalog",
                    "billing_model": "OTC+MRC",
                    "unit_count": 20,
                    "unit_label": "Cabang",
                    "unit_otc_idr": 15000000,
                    "unit_monthly_idr": 7000000,
                    "delivery_cost_ratio": 0.55,
                    "sizing_assumption": "20 cabang x 60 bulan",
                    "rationale": "Konektivitas redundan",
                },
                {
                    "treatment": "ICT Service",
                    "solution_name": "Managed SOC 24x7",
                    "matched_sku": "ICT-SOC-01",
                    "pricing_source": "catalog",
                    "billing_model": "MRC (OpEx)",
                    "unit_count": 1,
                    "unit_label": "Tenant",
                    "unit_otc_idr": 50000000,
                    "unit_monthly_idr": 40000000,
                    "delivery_cost_ratio": 0.50,
                    "sizing_assumption": "1 tenant SOC 60 bulan",
                    "rationale": "Keamanan siber 24x7",
                },
            ],
        },
    )
    assert builder.status_code == 200
    upd_a = builder.json()["analysis"]
    gross_expected = (15_000_000 + 7_000_000 * 60) * 20 + (50_000_000 + 40_000_000 * 60) * 1
    net_expected = gross_expected * 0.90
    assert upd_a["contract_months"] == 60
    assert upd_a["discount_pct"] == 10.0
    assert abs(upd_a["net_tco_idr"] - net_expected) <= 200_000
    assert upd_a["margin_guardrail_status"] in ("Healthy", "Tight", "Approval Needed")

    # 4. Verify All 4 Exporters (PPTX, PDF, Live-Formula XLSX, Markdown)
    pptx = client.get(f"/api/v1/projects/{pid}/export/pptx")
    assert pptx.status_code == 200 and pptx.content[:2] == b"PK"

    pdf = client.get(f"/api/v1/projects/{pid}/export/pdf")
    assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF" and len(pdf.content) > 4000

    xlsx = client.get(f"/api/v1/projects/{pid}/export/xlsx")
    assert xlsx.status_code == 200 and xlsx.content[:2] == b"PK"

    md = client.get(f"/api/v1/projects/{pid}/export/markdown")
    assert md.status_code == 200 and "Aanwijzing" in md.text
