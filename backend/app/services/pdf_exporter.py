"""Formal Boardroom Proposal PDF (.pdf) Exporter using ReportLab (A4, pure Python)."""

from __future__ import annotations

import io
from datetime import date
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.schemas.rfp import SolutionBlueprintResponse
from app.services.tco_engine import format_currency

HEX_OBSIDIAN = colors.HexColor("#0B0F17")
HEX_TEAL = colors.HexColor("#0D9488")
HEX_TEAL_SOFT = colors.HexColor("#F0FDFA")
HEX_SLATE = colors.HexColor("#334155")
HEX_MUTED = colors.HexColor("#64748B")
HEX_BORDER = colors.HexColor("#CBD5E1")


def _p(text: str, style: ParagraphStyle) -> Paragraph:
    return Paragraph(escape(text).replace("\n", "<br/>"), style)


def blueprint_to_pdf_bytes(bp: SolutionBlueprintResponse) -> bytes:
    """Render a clean, formal A4 Enterprise Solution Proposal PDF."""
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=1.8 * cm,
        rightMargin=1.8 * cm,
        topMargin=1.8 * cm,
        bottomMargin=1.8 * cm,
        title=f"Proposal Solusi — {bp.client_label}",
    )

    styles = getSampleStyleSheet()
    s_title = ParagraphStyle("TitleEx", parent=styles["Heading1"], fontSize=18, textColor=colors.white, leading=22)
    s_sub = ParagraphStyle("SubEx", parent=styles["Normal"], fontSize=9.5, textColor=colors.HexColor("#CBD5E1"), leading=13)
    s_h2 = ParagraphStyle("H2Ex", parent=styles["Heading2"], fontSize=12.5, textColor=HEX_OBSIDIAN, spaceBefore=14, spaceAfter=6)
    s_body = ParagraphStyle("BodyEx", parent=styles["Normal"], fontSize=9.5, textColor=HEX_SLATE, leading=14)
    s_cell = ParagraphStyle("CellEx", parent=styles["Normal"], fontSize=8.5, textColor=HEX_OBSIDIAN, leading=11.5)
    s_cell_hdr = ParagraphStyle("CellHdr", parent=styles["Normal"], fontSize=8.5, textColor=colors.white, leading=11, fontName="Helvetica-Bold")

    is_id = bp.output_language == "id"
    tco = bp.tco_financials
    cur = tco.currency
    story = []

    # 1. Executive Banner
    banner_data = [
        [_p(f"{'PROPOSAL ARSITEKTUR SOLUSI ENTERPRISE' if is_id else 'ENTERPRISE SOLUTION PROPOSAL'}", s_sub)],
        [_p(bp.client_label, s_title)],
        [_p(f"Blueprint ID: {bp.blueprint_id}  |  Date: {date.today().isoformat()}  |  Currency: {cur}  |  PII Redacted: {bp.pii_report.total_redactions}", s_sub)],
    ]
    banner = Table(banner_data, colWidths=[17.4 * cm])
    banner.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), HEX_OBSIDIAN),
                ("LINEABOVE", (0, 0), (-1, 0), 4, HEX_TEAL),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ("LEFTPADDING", (0, 0), (-1, -1), 14),
                ("RIGHTPADDING", (0, 0), (-1, -1), 14),
            ]
        )
    )
    story.append(banner)
    story.append(Spacer(1, 0.45 * cm))

    # 2. Financial KPI Strip
    kpi_data = [
        [
            _p(f"<b>Net TCO ({tco.contract_months} {'Bln' if is_id else 'Mo'})</b><br/>{format_currency(tco.net_contract_tco, cur, compact=True)}", s_cell),
            _p(f"<b>{'Proyeksi ROI Klien' if is_id else 'Client ROI'}</b><br/>{tco.client_roi_pct:.1f}%", s_cell),
            _p(f"<b>Payback</b><br/>{tco.payback_months or '-'} {'bulan' if is_id else 'months'}", s_cell),
            _p(f"<b>Provider Margin</b><br/>{tco.provider_gross_margin_pct:.1f}%", s_cell),
        ]
    ]
    kpi_tbl = Table(kpi_data, colWidths=[4.35 * cm] * 4)
    kpi_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), HEX_TEAL_SOFT),
                ("BOX", (0, 0), (-1, -1), 0.75, HEX_TEAL),
                ("INNERGRID", (0, 0), (-1, -1), 0.5, HEX_BORDER),
                ("TOPPADDING", (0, 0), (-1, -1), 8),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
            ]
        )
    )
    story.append(kpi_tbl)

    # 3. Executive Summary
    story.append(_p(f"1. {'Ringkasan Eksekutif' if is_id else 'Executive Summary'}", s_h2))
    story.append(_p(bp.executive_summary, s_body))
    story.append(Spacer(1, 0.2 * cm))
    story.append(_p(f"<b>{'Kepatuhan Regulasi' if is_id else 'Compliance Alignment'}:</b> {', '.join(bp.compliance_frameworks)}", s_body))

    # 4. Requirements Table
    story.append(_p(f"2. {'Pemetaan Persyaratan Klien' if is_id else 'Extracted Requirements'}", s_h2))
    req_rows = [
        [_p("ID", s_cell_hdr), _p("Domain", s_cell_hdr), _p("Prioritas" if is_id else "Priority", s_cell_hdr), _p("Ringkasan" if is_id else "Summary", s_cell_hdr)]
    ]
    for req in bp.requirements:
        req_rows.append([_p(req.req_id, s_cell), _p(req.domain, s_cell), _p(req.priority, s_cell), _p(req.summary, s_cell)])
    req_tbl = Table(req_rows, colWidths=[1.6 * cm, 3.4 * cm, 2.3 * cm, 10.1 * cm], repeatRows=1)
    req_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), HEX_OBSIDIAN),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, HEX_TEAL_SOFT]),
                ("GRID", (0, 0), (-1, -1), 0.4, HEX_BORDER),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(req_tbl)

    # 5. Commercial BOM Table
    story.append(_p(f"3. {'Rincian Komersial & TCO' if is_id else 'Commercial Bill of Materials'} ({cur})", s_h2))
    bom_rows = [
        [_p("SKU / Layanan" if is_id else "SKU / Service", s_cell_hdr), _p("Qty", s_cell_hdr), _p("CAPEX Awal", s_cell_hdr), _p("OPEX / Bln" if is_id else "Monthly OPEX", s_cell_hdr), _p("Total TCO", s_cell_hdr)]
    ]
    for li in tco.line_items:
        bom_rows.append(
            [
                _p(f"<b>{li.name}</b><br/>{li.service_id} · {li.unit}", s_cell),
                _p(str(li.quantity), s_cell),
                _p(format_currency(li.one_time_capex, cur, compact=True), s_cell),
                _p(format_currency(li.monthly_opex, cur, compact=True), s_cell),
                _p(format_currency(li.contract_tco, cur, compact=True), s_cell),
            ]
        )
    bom_rows.append(
        [
            _p(f"<b>NET TCO (Diskon {tco.discount_pct:.1f}%)</b>", s_cell),
            _p("", s_cell),
            _p(format_currency(tco.total_capex, cur, compact=True), s_cell),
            _p(format_currency(tco.total_monthly_opex, cur, compact=True), s_cell),
            _p(f"<b>{format_currency(tco.net_contract_tco, cur, compact=True)}</b>", s_cell),
        ]
    )
    bom_tbl = Table(bom_rows, colWidths=[6.9 * cm, 1.3 * cm, 3.0 * cm, 3.0 * cm, 3.2 * cm], repeatRows=1)
    bom_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), HEX_OBSIDIAN),
                ("BACKGROUND", (0, -1), (-1, -1), HEX_TEAL_SOFT),
                ("GRID", (0, 0), (-1, -1), 0.4, HEX_BORDER),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(bom_tbl)

    # 6. ADRs & Risks
    story.append(_p(f"4. {'Keputusan Arsitektur (ADR) & Matriks Risiko' if is_id else 'Architecture Decisions & Risk Register'}", s_h2))
    for adr in bp.architecture_decisions:
        story.append(_p(f"<b>{adr.adr_id} — {adr.title}:</b> {adr.decision} <i>(Trade-off: {adr.trade_off})</i>", s_body))
        story.append(Spacer(1, 0.12 * cm))

    story.append(Spacer(1, 0.2 * cm))
    for risk in bp.risk_register:
        story.append(_p(f"<b>[{risk.severity}] {risk.risk_id} ({risk.category}):</b> {risk.description} → <i>{risk.mitigation}</i>", s_body))
        story.append(Spacer(1, 0.12 * cm))

    # 7. Discovery Questions
    story.append(_p(f"5. {'Agenda Pertanyaan Discovery Klien' if is_id else 'Client Discovery Questions'}", s_h2))
    for idx, q in enumerate(bp.discovery_questions, start=1):
        story.append(_p(f"{idx}. {q}", s_body))

    doc.build(story)
    return buf.getvalue()
