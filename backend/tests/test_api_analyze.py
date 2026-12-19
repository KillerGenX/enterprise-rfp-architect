"""API integration tests for V2.1 endpoints: Multi-Input Ingest, ID/IDR Analyze, PPTX/PDF/XLSX Exports."""

import io
from pathlib import Path

from docx import Document as DocxDocument
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from pptx import Presentation

from app.main import app

client = TestClient(app)
DATA_DIR = Path(__file__).resolve().parents[2] / "data"


def test_health_catalog_and_indonesian_samples():
    health = client.get("/health")
    assert health.status_code == 200
    body = health.json()
    assert body["default_language"] == "id"
    assert body["default_currency"] == "IDR"
    assert body["catalog_services_count"] == 6
    assert body["sample_rfps_count"] >= 3

    samples = client.get("/api/v1/samples").json()
    types = {s["input_type"] for s in samples}
    assert "kak" in types
    assert "tor" in types
    assert "email_thread" in types


def test_ingest_email_thread_and_docx_file():
    email_text = (DATA_DIR / "sample_rfps" / "email_thread_retail_ai_id.txt").read_text(encoding="utf-8")

    # Create a real in-memory .docx KAK file
    doc = DocxDocument()
    doc.add_heading("KAK Tambahan Infrastruktur", level=1)
    doc.add_paragraph("Klien membutuhkan Sovereign Hybrid Cloud dengan RPO < 15 menit dan SLA 99,99%.")
    docx_buf = io.BytesIO()
    doc.save(docx_buf)
    docx_buf.seek(0)

    resp = client.post(
        "/api/v1/ingest",
        data={"pasted_text": email_text},
        files=[
            (
                "files",
                (
                    "kak_tambahan.docx",
                    docx_buf.getvalue(),
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                ),
            )
        ],
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["detected_input_mode"] == "multi_source"
    assert len(body["sources"]) == 2
    assert body["pii_report"]["pii_detected"] is True
    assert "[REDACTED_EMAIL]" in body["sanitized_text"]
    assert "[REDACTED_PHONE]" in body["sanitized_text"]
    assert "Sovereign Hybrid Cloud" in body["sanitized_text"]


def test_indonesian_kak_analyze_and_pptx_pdf_xlsx_exports():
    kak_text = (DATA_DIR / "sample_rfps" / "kak_bank_hybrid_cloud_id.md").read_text(encoding="utf-8")
    resp = client.post(
        "/api/v1/analyze",
        json={
            "rfp_text": kak_text,
            "mode": "demo",
            "output_language": "id",
            "currency": "IDR",
            "top_k": 4,
            "discount_pct": 5.0,
        },
    )
    assert resp.status_code == 200
    bp = resp.json()

    assert bp["output_language"] == "id"
    assert bp["currency"] == "IDR"
    assert bp["pii_report"]["total_redactions"] >= 3  # email + phone + NPWP
    assert bp["tco_financials"]["budget_ceiling"] == 12_000_000_000.0
    assert "Rp" in bp["executive_summary"]

    # 1. Verify Real PowerPoint (.pptx) Export
    pptx_resp = client.post("/api/v1/export/pptx", json=bp)
    assert pptx_resp.status_code == 200
    prs = Presentation(io.BytesIO(pptx_resp.content))
    assert len(prs.slides) == 7

    # 2. Verify Real Formal PDF (.pdf) Export
    pdf_resp = client.post("/api/v1/export/pdf", json=bp)
    assert pdf_resp.status_code == 200
    assert pdf_resp.content.startswith(b"%PDF-")
    assert len(pdf_resp.content) > 2500

    # 3. Verify Real Commercial BOM Excel (.xlsx) Export with Formulas
    xlsx_resp = client.post("/api/v1/export/xlsx", json=bp)
    assert xlsx_resp.status_code == 200
    wb = load_workbook(io.BytesIO(xlsx_resp.content), data_only=False)
    assert "Commercial BOM & TCO" in wb.sheetnames
    assert "Requirements & Risks" in wb.sheetnames
    ws = wb["Commercial BOM & TCO"]
    formulas = [
        str(cell.value)
        for row in ws.iter_rows()
        for cell in row
        if isinstance(cell.value, str) and cell.value.startswith("=")
    ]
    assert any("SUM(" in f for f in formulas)

    # 4. Verify Markdown Export
    md_resp = client.post("/api/v1/export/markdown", json=bp)
    assert md_resp.status_code == 200
    assert "Rp " in md_resp.text


def test_email_thread_retail_extracts_40_gerai_and_14_miliar_budget():
    email_text = (DATA_DIR / "sample_rfps" / "email_thread_retail_ai_id.txt").read_text(encoding="utf-8")
    resp = client.post(
        "/api/v1/analyze",
        json={"rfp_text": email_text, "mode": "demo", "output_language": "id", "currency": "IDR"},
    )
    assert resp.status_code == 200
    bp = resp.json()
    assert bp["detected_input_mode"] == "email_thread"
    assert bp["tco_financials"]["budget_ceiling"] == 14_000_000_000.0
    sdwan = next(s for s in bp["matched_services"] if s["service_id"] == "CONN-SDWAN-01")
    assert sdwan["recommended_quantity"] == 40


def test_live_mode_auth_and_missing_api_key_guard():
    # Unauthenticated visitor attempting Live Mode is blocked cleanly (401)
    unauth = client.post(
        "/api/v1/analyze",
        json={
            "rfp_text": "Perusahaan membutuhkan Managed SD-WAN dan Sovereign Cloud DR untuk 15 cabang.",
            "mode": "live",
            "llm_provider": "gemini",
            "api_key_override": "",
        },
    )
    assert unauth.status_code == 401

    # Authenticated user with no BYOK key saved receives clear 400
    no_key = client.post(
        "/api/v1/analyze",
        headers={"X-Workspace-User": "fresh-user-no-key"},
        json={
            "rfp_text": "Perusahaan membutuhkan Managed SD-WAN dan Sovereign Cloud DR untuk 15 cabang.",
            "mode": "live",
            "llm_provider": "gemini",
            "api_key_override": "",
        },
    )
    assert no_key.status_code == 400
    assert "GEMINI_API_KEY" in no_key.json()["detail"]
