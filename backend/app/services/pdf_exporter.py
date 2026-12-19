"""Multi-Page Consulting Formal Technical & Commercial Proposal (.pdf) Exporter (v5.0)."""

from __future__ import annotations

import io
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.schemas.rfp import ProjectRecord, RfpAnalysisResult
from app.services.rfp_pipeline import _duration_label, _fmt_money

NAVY = colors.HexColor("#0B1220")
EMERALD = colors.HexColor("#059669")
LIGHT_BG = colors.HexColor("#F8FAFC")
BORDER = colors.HexColor("#CBD5E1")
MUTED = colors.HexColor("#64748B")
TEXT = colors.HexColor("#0F172A")


def _p(text: str, style: ParagraphStyle) -> Paragraph:
    return Paragraph(escape(str(text or "")).replace("\n", "<br/>"), style)


def analysis_to_pdf_bytes(project: ProjectRecord, analysis: RfpAnalysisResult) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=16 * mm, rightMargin=16 * mm, topMargin=16 * mm, bottomMargin=16 * mm)

    styles = getSampleStyleSheet()
    st_h1 = ParagraphStyle("H1", parent=styles["Heading1"], fontSize=18, leading=22, textColor=colors.white, spaceAfter=4)
    st_h2 = ParagraphStyle("H2", parent=styles["Heading2"], fontSize=12.5, leading=16, textColor=NAVY, spaceBefore=12, spaceAfter=6)
    st_body = ParagraphStyle("Body", parent=styles["BodyText"], fontSize=9.2, leading=13.5, textColor=TEXT)
    st_small = ParagraphStyle("Small", parent=styles["BodyText"], fontSize=8.2, leading=11.5, textColor=MUTED)
    st_cell = ParagraphStyle("Cell", parent=styles["BodyText"], fontSize=8.3, leading=11.2, textColor=TEXT)
    st_th = ParagraphStyle("TH", parent=styles["BodyText"], fontSize=8.4, leading=11, textColor=colors.white, fontName="Helvetica-Bold")

    curr = analysis.currency
    dur_lbl = _duration_label(analysis.contract_months, analysis.output_language)
    seller = analysis.seller_company_name or "Enterprise Solution Team"
    story = []

    # Cover Header Banner
    banner = Table(
        [
            [_p(f"{seller.upper()} · ENTERPRISE PROPOSAL & SOLUTION ARCHITECTURE", ParagraphStyle("Eyebrow", parent=st_small, textColor=colors.HexColor("#34D399"), fontName="Helvetica-Bold"))],
            [_p(project.title, st_h1)],
            [_p(f"Klien: {project.client_label or project.title}  |  Sektor: {analysis.detected_industry}  |  Model AI: {analysis.llm_provider_used}", ParagraphStyle("Sub", parent=st_small, textColor=colors.HexColor("#CBD5E1")))],
        ],
        colWidths=[178 * mm],
    )
    banner.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), NAVY), ("LEFTPADDING", (0, 0), (-1, -1), 12), ("RIGHTPADDING", (0, 0), (-1, -1), 12), ("TOPPADDING", (0, 0), (-1, -1), 8), ("BOTTOMPADDING", (0, 0), (-1, -1), 8)]))
    story.append(banner)
    story.append(Spacer(1, 8))

    # 4 KPI Summary Cards
    kpi_tbl = Table(
        [
            [_p(f"Net Kontrak ({dur_lbl})", st_small), _p("Total OTC / Bulanan", st_small), _p("Bid Readiness", st_small), _p("Gross Margin", st_small)],
            [
                _p(f"<b>{_fmt_money(analysis.net_tco_idr, curr)}</b>", st_body),
                _p(f"<b>{_fmt_money(analysis.total_otc_idr, curr)}</b> / {_fmt_money(analysis.total_mrc_idr, curr)}/bln", st_body),
                _p(f"<b>{analysis.bid_readiness_score}/100</b> ({analysis.bid_recommendation})", st_body),
                _p(f"<b>{analysis.blended_margin_pct:.1f}%</b> ({analysis.margin_guardrail_status})", st_body),
            ],
        ],
        colWidths=[44.5 * mm] * 4,
    )
    kpi_tbl.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), LIGHT_BG), ("BOX", (0, 0), (-1, -1), 0.6, BORDER), ("INNERGRID", (0, 0), (-1, -1), 0.4, BORDER), ("PADDING", (0, 0), (-1, -1), 6)]))
    story.append(kpi_tbl)

    # 1. Executive Summary
    story.append(_p("1. Ringkasan Eksekutif & Pemahaman Proyek", st_h2))
    story.append(_p(analysis.executive_summary, st_body))
    if analysis.client_profile_summary:
        story.append(Spacer(1, 4))
        story.append(_p(analysis.client_profile_summary, st_small))

    # 2. Compliance Matrix
    story.append(_p("2. Matriks Kepatuhan Syarat Wajib (Mandatory / Gugur)", st_h2))
    comp_rows = [[_p("ID", st_th), _p("Level", st_th), _p("Persyaratan KAK/TOR", st_th), _p("Status", st_th), _p("Bukti / Mitigasi", st_th)]]
    for c in analysis.compliance_matrix:
        comp_rows.append([_p(c.clause_id, st_cell), _p(c.mandatory_level, st_cell), _p(c.requirement, st_cell), _p(f"<b>{c.status}</b>", st_cell), _p(c.evidence_source or c.mitigation_note, st_cell)])
    comp_tbl = Table(comp_rows, colWidths=[16 * mm, 28 * mm, 64 * mm, 18 * mm, 52 * mm], repeatRows=1)
    comp_tbl.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), NAVY), ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, LIGHT_BG]), ("GRID", (0, 0), (-1, -1), 0.4, BORDER), ("VALIGN", (0, 0), (-1, -1), "TOP"), ("PADDING", (0, 0), (-1, -1), 5)]))
    story.append(comp_tbl)

    # 3. Architecture & ADRs
    story.append(_p("3. Arsitektur Solusi & Keputusan Teknis (ADR)", st_h2))
    story.append(_p(analysis.architecture_overview, st_body))
    story.append(Spacer(1, 4))
    for adr in analysis.architecture_decisions:
        story.append(_p(f"<b>{adr.adr_id} · {adr.title}:</b> {adr.decision} <i>(Alasan: {adr.rationale})</i>", st_cell))
        story.append(Spacer(1, 3))

    # 4. Commercial BoQ Table
    story.append(_p(f"4. Struktur Komersial BoQ ({dur_lbl}, Diskon {analysis.discount_pct}%)", st_h2))
    boq_rows = [[_p("SKU / Kategori", st_th), _p("Layanan & Asumsi", st_th), _p("Qty", st_th), _p("OTC", st_th), _p("MRC/bln", st_th), _p("Total Kontrak", st_th)]]
    for b in analysis.boq_items:
        boq_rows.append([
            _p(f"<b>{b.matched_sku}</b><br/>{b.treatment}", st_cell),
            _p(f"<b>{b.solution_name}</b><br/>{b.sizing_assumption}", st_cell),
            _p(f"{b.unit_count:g} {b.unit_label}", st_cell),
            _p(_fmt_money(b.unit_otc_idr, curr), st_cell),
            _p(_fmt_money(b.unit_monthly_idr, curr), st_cell),
            _p(f"<b>{_fmt_money(b.line_total_idr, curr)}</b>", st_cell),
        ])
    boq_rows.append([_p("", st_cell), _p(f"<b>NET CONTRACT VALUE ({dur_lbl}, Diskon {analysis.discount_pct}%)</b>", st_cell), _p("", st_cell), _p(f"<b>{_fmt_money(analysis.total_otc_idr, curr)}</b>", st_cell), _p(f"<b>{_fmt_money(analysis.total_mrc_idr, curr)}</b>", st_cell), _p(f"<b>{_fmt_money(analysis.net_tco_idr, curr)}</b>", st_cell)])
    boq_tbl = Table(boq_rows, colWidths=[28 * mm, 64 * mm, 20 * mm, 21 * mm, 21 * mm, 24 * mm], repeatRows=1)
    boq_tbl.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), EMERALD), ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#ECFDF5")), ("GRID", (0, 0), (-1, -1), 0.4, BORDER), ("VALIGN", (0, 0), (-1, -1), "TOP"), ("PADDING", (0, 0), (-1, -1), 5)]))
    story.append(boq_tbl)

    # 5. Aanwijzing Clarification Pack
    story.append(_p("5. Daftar Pertanyaan Klarifikasi Aanwijzing (Pre-Bid Q&A)", st_h2))
    awz_rows = [[_p("ID / Prioritas", st_th), _p("Topik & Risiko", st_th), _p("Pertanyaan Resmi untuk Panitia", st_th), _p("Asumsi Pengaman", st_th)]]
    for q in analysis.aanwijzing_questions:
        awz_rows.append([_p(f"<b>{q.q_id}</b><br/>{q.severity}", st_cell), _p(f"<b>{q.topic}</b><br/>{q.risk_reason}", st_cell), _p(q.question_text, st_cell), _p(q.default_assumption, st_cell)])
    awz_tbl = Table(awz_rows, colWidths=[20 * mm, 46 * mm, 64 * mm, 48 * mm], repeatRows=1)
    awz_tbl.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), NAVY), ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, LIGHT_BG]), ("GRID", (0, 0), (-1, -1), 0.4, BORDER), ("VALIGN", (0, 0), (-1, -1), "TOP"), ("PADDING", (0, 0), (-1, -1), 5)]))
    story.append(awz_tbl)

    # 6. Implementation Plan
    story.append(_p("6. Rencana Implementasi & Transisi Layanan", st_h2))
    for p in analysis.implementation_plan:
        story.append(_p(f"<b>{p.phase} · {p.milestone}</b> ({p.owner}) — {p.deliverable} <i>[KPI: {p.success_kpi}]</i>", st_cell))
        story.append(Spacer(1, 3))

    doc.build(story)
    return buf.getvalue()
