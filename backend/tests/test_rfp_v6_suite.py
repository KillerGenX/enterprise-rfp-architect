"""RFP Architect v6.0 Comprehensive Verification Suite.

Covers:
1. Multi-page PDF shredding into `rfp_project_chunks` (`POST /api/v1/projects/shred`)
2. Stage 2 interactive AI discussion (`POST /api/v1/projects/{id}/discuss`)
3. Interactive "Tanya Dokumen Tender Ini" Q&A with page citations (`POST /api/v1/projects/{id}/ask`)
4. Win/Loss post-mortem outcome recording (`POST /api/v1/projects/{id}/outcome`)
5. Permanent Pinned SOP Playbook rules (`PUT /api/v1/memory/{id}/pin`)
6. Edit-Diff learning + exact Rupiah precision + PPN 11% math (`PUT /api/v1/projects/{id}/boq-builder`)
7. Dual-Mode 4-Format Enterprise Deliverables (`pdf`, `docx`, `pptx`, `xlsx` in BOTH `client` & `internal`):
   - Asserts ZERO leak of margin/COGS/readiness/LLM name in `mode=client`!
   - Asserts LIVE Excel formulas (`=IF(` margin & guardrail, `Assumptions & FX` sheet) in `mode=internal`!
8. Smart My Company (`Brand Kit` fields, KB `category` upload, RAG Q&A Playground `/company/kb/qa`).
"""

from __future__ import annotations

import io
import zipfile

from fastapi.testclient import TestClient
from openpyxl import load_workbook
from pptx import Presentation
from pypdf import PdfReader
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

from app.main import app

client = TestClient(app)


def _make_multipage_kak_pdf(pages: int = 8) -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    for p in range(1, pages + 1):
        c.setFont("Helvetica-Bold", 14)
        c.drawString(50, 780, f"KAK PENGADAAN HYBRID CLOUD & SD-WAN - HALAMAN {p}")
        c.setFont("Helvetica", 11)
        if p == 2:
            c.drawString(50, 740, "Syarat Wajib (Gugur): Penyedia wajib memiliki sertifikasi ISO 27001 dan TKDN minimal 40%.")
            c.drawString(50, 720, "Kepatuhan regulasi: Data Center wajib berada di Indonesia sesuai UU PDP dan POJK.")
        elif p == 5:
            c.drawString(50, 740, "Target SLA uptime minimal 99.95% untuk seluruh 25 cabang nasional.")
            c.drawString(50, 720, "Masa kontrak selama 36 bulan dengan skema pembayaran bulanan (MRC/OpEx).")
        elif p == 7:
            c.drawString(50, 740, "Sanksi & Denda SLA: Potongan tagihan 1% per 0.1% penurunan uptime di bawah 99.90%.")
        else:
            c.drawString(50, 740, f"Uraian ruang lingkup teknis dan tata kelola proyek bagian {p} untuk evaluasi tender.")
        c.showPage()
    c.save()
    buf.seek(0)
    return buf.read()


def _extract_docx_all_text(raw: bytes) -> str:
    with zipfile.ZipFile(io.BytesIO(raw)) as zf:
        parts = []
        for name in zf.namelist():
            if name.startswith("word/") and name.endswith(".xml"):
                parts.append(zf.read(name).decode("utf-8", errors="ignore"))
        return "\n".join(parts)


def _extract_pptx_all_text(raw: bytes) -> str:
    prs = Presentation(io.BytesIO(raw))
    chunks = []
    for slide in prs.slides:
        for shp in slide.shapes:
            if shp.has_text_frame:
                chunks.append(shp.text_frame.text)
            if shp.has_table:
                for row in shp.table.rows:
                    for cell in row.cells:
                        chunks.append(cell.text)
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
            chunks.append(slide.notes_slide.notes_text_frame.text)
    return "\n".join(chunks)


def _extract_pdf_all_text(raw: bytes) -> str:
    reader = PdfReader(io.BytesIO(raw))
    return "\n".join((p.extract_text() or "") for p in reader.pages)


def test_v6_shred_discuss_ask_outcome_and_pinned_memory() -> None:
    headers = {"X-Workspace-User": "test-v6-architect-01"}

    # 1. Shred an 8-page PDF KAK into rfp_project_chunks
    pdf_bytes = _make_multipage_kak_pdf(pages=8)
    shred_resp = client.post(
        "/api/v1/projects/shred",
        headers=headers,
        data={
            "title": "KAK Bank Test v6 Hybrid Cloud",
            "client_label": "PT Bank Test Nusantara",
            "brief_text": "Tender modernisasi 25 cabang.",
            "input_type": "kak",
            "output_language": "id",
            "currency": "IDR",
            "execution_mode": "free_python",
        },
        files=[("files", ("KAK_Bank_Test_v6.pdf", pdf_bytes, "application/pdf"))],
    )
    assert shred_resp.status_code == 200, shred_resp.text
    proj = shred_resp.json()["project"]
    pid = proj["id"]
    assert proj["current_stage"] == "SHREDDED"
    assert proj["chunk_count"] >= 8
    assert proj["shred_summary"] is not None
    assert "go_no_go_score" in proj["shred_summary"]
    assert len(proj["discussion"]) >= 1

    # 2. Stage 2 Interactive AI Discussion
    disc_resp = client.post(
        f"/api/v1/projects/{pid}/discuss",
        headers=headers,
        json={"message": "Fokus skema OpEx 36 bulan dengan margin minimal 30% dan sertakan PPN 11%.", "execution_mode": "free_python"},
    )
    assert disc_resp.status_code == 200, disc_resp.text
    assert len(disc_resp.json()["project"]["discussion"]) >= 3

    # 3. Interactive "Tanya Dokumen Tender Ini" Q&A hitting page 7!
    ask_resp = client.post(
        f"/api/v1/projects/{pid}/ask",
        headers=headers,
        json={"question": "Bagaimana aturan sanksi denda SLA?", "execution_mode": "free_python", "top_k": 4},
    )
    assert ask_resp.status_code == 200, ask_resp.text
    ask_data = ask_resp.json()
    assert len(ask_data["citations"]) >= 1
    assert any(c["page_number"] == 7 for c in ask_data["citations"])

    # 4. Run full analysis (SSE) -> verify exact Rupiah math + PPN 11% + 3-persona critique
    sse_resp = client.post(
        f"/api/v1/projects/{pid}/analyze-stream",
        headers=headers,
        json={
            "execution_mode": "free_python",
            "output_language": "id",
            "currency": "IDR",
            "contract_months": 36,
            "discount_pct": 0.0,
        },
    )
    assert sse_resp.status_code == 200
    assert "event: " in sse_resp.text or "data: " in sse_resp.text

    detail = client.get(f"/api/v1/projects/{pid}", headers=headers).json()["project"]
    assert detail["current_stage"] == "READY"
    analysis = detail["analysis"]
    assert analysis["ppn_pct"] == 11.0
    assert analysis["ppn_idr"] > 0
    assert round(analysis["grand_total_with_ppn_idr"], 0) == round(analysis["net_tco_idr"] + analysis["ppn_idr"], 0)
    assert "procurement" in analysis["three_persona_critique"]

    # 5. Exact Rupiah precision on BoQ Builder + Edit-Diff Learning
    save_boq = client.put(
        f"/api/v1/projects/{pid}/boq-builder",
        headers=headers,
        json={
            "contract_months": 36,
            "discount_pct": 5.0,
            "ppn_pct": 11.0,
            "usd_fx_rate": 16250.0,
            "items": [
                {
                    "treatment": "Connectivity",
                    "solution_name": "Managed SD-WAN Precision Line",
                    "matched_sku": "CONN-SDWAN-01",
                    "pricing_source": "catalog",
                    "billing_model": "OTC+MRC",
                    "unit_count": 3,
                    "unit_label": "Branch",
                    "unit_otc_idr": 1234567,
                    "unit_monthly_idr": 2345678,
                    "delivery_cost_ratio": 0.60,
                    "sizing_assumption": "Exact unit pricing check",
                    "rationale": "Exact reconciliation check",
                }
            ],
        },
    )
    assert save_boq.status_code == 200, save_boq.text
    b_ana = save_boq.json()["analysis"]
    # Exact check: (1,234,567 + 2,345,678 * 36) * 3 = 257,036,925 exact (NO round(..., -5)!)
    assert b_ana["gross_tco_idr"] == 257036925.0
    assert b_ana["usd_fx_rate"] == 16250.0
    assert b_ana["ppn_idr"] == round(b_ana["net_tco_idr"] * 0.11, 2)

    # 6. Win/Loss Outcome Post-Mortem + Pin Permanent SOP Memory
    out_resp = client.post(
        f"/api/v1/projects/{pid}/outcome",
        headers=headers,
        json={"outcome_status": "Won", "outcome_reason": "TCO kompetitif dan kepatuhan UU PDP lengkap."},
    )
    assert out_resp.status_code == 200, out_resp.text
    assert out_resp.json()["project"]["outcome_status"] == "Won"

    mems = client.get("/api/v1/memory", headers=headers).json()["memories"]
    mem_types = {m["memory_type"] for m in mems}
    assert "edit_diff" in mem_types
    assert "win_loss" in mem_types

    target_mem = mems[0]["memory_id"]
    pin_resp = client.put(f"/api/v1/memory/{target_mem}/pin", headers=headers, json={"pinned": True})
    assert pin_resp.status_code == 200, pin_resp.text
    assert pin_resp.json()["memory"]["pinned"] is True

    # 7. Dual-Mode 4-Format Exports (ZERO margin/COGS/readiness leak in client mode!)
    forbidden_terms = ("blended margin", "gross margin", "delivery_cost_ratio", "bid readiness", "unit cogs", "ai_estimate")

    for fmt in ("pdf", "docx", "pptx", "xlsx"):
        r_client = client.get(f"/api/v1/projects/{pid}/export/{fmt}?mode=client", headers=headers)
        r_internal = client.get(f"/api/v1/projects/{pid}/export/{fmt}?mode=internal", headers=headers)
        assert r_client.status_code == 200 and len(r_client.content) > 2000, f"{fmt} client failed"
        assert r_internal.status_code == 200 and len(r_internal.content) > 2000, f"{fmt} internal failed"

        if fmt == "pdf":
            txt = _extract_pdf_all_text(r_client.content).lower()
            for term in forbidden_terms:
                assert term not in txt, f"PDF client leaked '{term}'"
        elif fmt == "docx":
            txt = _extract_docx_all_text(r_client.content).lower()
            for term in forbidden_terms:
                assert term not in txt, f"DOCX client leaked '{term}'"
        elif fmt == "pptx":
            txt = _extract_pptx_all_text(r_client.content).lower()
            for term in forbidden_terms:
                assert term not in txt, f"PPTX client leaked '{term}'"
        elif fmt == "xlsx":
            wb_c = load_workbook(io.BytesIO(r_client.content), data_only=False)
            all_c = " ".join(
                str(cell.value or "")
                for ws in wb_c.worksheets
                for row in ws.iter_rows()
                for cell in row
            ).lower()
            for term in forbidden_terms:
                assert term not in all_c, f"XLSX client leaked '{term}'"

            wb_i = load_workbook(io.BytesIO(r_internal.content), data_only=False)
            assert "Assumptions & FX" in wb_i.sheetnames
            assert "Internal BoQ & P&L" in wb_i.sheetnames
            assert "Cashflow YoY (Y1-Y5)" in wb_i.sheetnames
            assert "Discount Sensitivity" in wb_i.sheetnames
            # Confirm live formula exists on Internal BoQ & P&L
            pnl_formulas = " ".join(
                str(cell.value)
                for row in wb_i["Internal BoQ & P&L"].iter_rows()
                for cell in row
                if isinstance(cell.value, str) and cell.value.startswith("=")
            )
            assert "=IF(" in pnl_formulas.upper()

    # 8. Cleanup
    del_r = client.delete(f"/api/v1/projects/{pid}", headers=headers)
    assert del_r.status_code == 200


def test_v6_company_brand_kit_and_kb_qa_playground() -> None:
    headers = {"X-Workspace-User": "test-v6-company-01"}

    prof = client.put(
        "/api/v1/company/profile",
        headers=headers,
        json={
            "company_name": "PT Nusantara Cloud Karya",
            "business_unit": "Enterprise Solutions",
            "tagline": "Trusted Digital Infrastructure",
            "core_offerings": ["Sovereign Cloud", "Managed SD-WAN"],
            "key_differentiators": ["Tier-III Local DC"],
            "brand_color": "#0F766E",
            "proof_points": ["150+ enterprise sites live", "TKDN > 40%"],
        },
    )
    assert prof.status_code == 200
    saved = prof.json()["seller_profile"]
    assert saved["brand_color"] == "#0F766E"
    assert len(saved["proof_points"]) == 2

    # Upload categorized KB doc & query RAG Playground
    doc_bytes = b"Sertifikasi Keamanan:\nPerusahaan memiliki ISO 27001:2022, Tier-III Data Center lokal, dan garansi SLA 99.95% 24x7."
    up = client.post(
        "/api/v1/company/documents",
        headers=headers,
        data={"category": "Sertifikat ISO/TKDN"},
        files=[("files", ("sertifikat_iso_sla.txt", doc_bytes, "text/plain"))],
    )
    assert up.status_code == 200, up.text

    qa = client.post(
        "/api/v1/company/kb/qa",
        headers=headers,
        json={"question": "Apa sertifikasi keamanan dan jaminan SLA kita?", "category": "Sertifikat ISO/TKDN"},
    )
    assert qa.status_code == 200, qa.text
    body = qa.json()
    assert len(body["citations"]) >= 1
    assert body["citations"][0]["cite_id"].startswith("E")
