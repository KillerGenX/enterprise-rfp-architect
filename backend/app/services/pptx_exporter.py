"""Executive 7-Slide PowerPoint (.pptx) Pitch Deck Exporter.

Uses an authoritative Consulting Dossier palette (Obsidian Slate + Teal-Emerald +
Warm Paper) with native editable PowerPoint charts, KPI cards, and speaker notes.
"""

from __future__ import annotations

import io
from datetime import date

from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import XL_CHART_TYPE
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN
from pptx.util import Inches, Pt

from app.schemas.rfp import SolutionBlueprintResponse
from app.services.tco_engine import format_currency

# Executive Solution Studio Palette (No AI-slop purple!)
C_OBSIDIAN = RGBColor(11, 15, 23)       # #0B0F17
C_SLATE = RGBColor(30, 41, 59)          # #1E293B
C_MUTED = RGBColor(100, 116, 139)       # #64748B
C_PAPER = RGBColor(250, 249, 246)       # #FAF9F6
C_WHITE = RGBColor(255, 255, 255)
C_BORDER = RGBColor(226, 232, 240)
C_TEAL = RGBColor(13, 148, 136)         # #0D9488
C_TEAL_DARK = RGBColor(15, 118, 110)    # #0F766E
C_TEAL_SOFT = RGBColor(240, 253, 250)   # #F0FDFA
C_AMBER = RGBColor(217, 119, 6)         # #D97706
C_ROSE = RGBColor(190, 18, 60)          # #BE123C


def _set_bg(slide, color: RGBColor) -> None:
    fill = slide.background.fill
    fill.solid()
    fill.fore_color.rgb = color


def _add_header(slide, kicker: str, title: str, bp_id: str) -> None:
    _set_bg(slide, C_PAPER)
    # Top accent bar
    bar = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0), Inches(0), Inches(13.333), Inches(0.08))
    bar.fill.solid()
    bar.fill.fore_color.rgb = C_TEAL
    bar.line.fill.background()

    tb_k = slide.shapes.add_textbox(Inches(0.6), Inches(0.32), Inches(9.0), Inches(0.3))
    p_k = tb_k.text_frame.paragraphs[0]
    p_k.text = kicker.upper()
    p_k.font.size = Pt(10)
    p_k.font.bold = True
    p_k.font.color.rgb = C_TEAL_DARK

    tb_t = slide.shapes.add_textbox(Inches(0.6), Inches(0.56), Inches(10.5), Inches(0.55))
    p_t = tb_t.text_frame.paragraphs[0]
    p_t.text = title
    p_t.font.size = Pt(24)
    p_t.font.bold = True
    p_t.font.color.rgb = C_OBSIDIAN

    # Footer
    tb_f = slide.shapes.add_textbox(Inches(0.6), Inches(7.1), Inches(12.1), Inches(0.28))
    p_f = tb_f.text_frame.paragraphs[0]
    p_f.text = f"Enterprise RFP & Solution Architect Copilot  |  {bp_id}  |  Confidential Proposal Draft"
    p_f.font.size = Pt(8.5)
    p_f.font.color.rgb = C_MUTED


def _add_kpi_card(slide, left: float, top: float, width: float, height: float, label: str, value: str, sub: str, accent: RGBColor = C_TEAL) -> None:
    card = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(left), Inches(top), Inches(width), Inches(height))
    card.fill.solid()
    card.fill.fore_color.rgb = C_WHITE
    card.line.color.rgb = C_BORDER
    card.line.width = Pt(1)

    strip = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(left), Inches(top), Inches(0.08), Inches(height))
    strip.fill.solid()
    strip.fill.fore_color.rgb = accent
    strip.line.fill.background()

    tb = slide.shapes.add_textbox(Inches(left + 0.22), Inches(top + 0.14), Inches(width - 0.32), Inches(height - 0.2))
    tf = tb.text_frame
    tf.word_wrap = True
    p1 = tf.paragraphs[0]
    p1.text = label.upper()
    p1.font.size = Pt(9)
    p1.font.bold = True
    p1.font.color.rgb = C_MUTED

    p2 = tf.add_paragraph()
    p2.text = value
    p2.font.size = Pt(20)
    p2.font.bold = True
    p2.font.color.rgb = C_OBSIDIAN
    p2.space_before = Pt(4)

    p3 = tf.add_paragraph()
    p3.text = sub
    p3.font.size = Pt(9.5)
    p3.font.color.rgb = C_SLATE
    p3.space_before = Pt(3)


def blueprint_to_pptx_bytes(bp: SolutionBlueprintResponse) -> bytes:
    """Build a 7-slide Widescreen 16:9 Executive Pitch Deck and return bytes."""
    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    blank_layout = prs.slide_layouts[6]

    is_id = bp.output_language == "id"
    tco = bp.tco_financials
    cur = tco.currency

    # ------------------------------------------------------------------
    # SLIDE 1: EXECUTIVE COVER
    # ------------------------------------------------------------------
    s1 = prs.slides.add_slide(blank_layout)
    _set_bg(s1, C_OBSIDIAN)

    accent = s1.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0), Inches(0), Inches(0.28), Inches(7.5))
    accent.fill.solid()
    accent.fill.fore_color.rgb = C_TEAL
    accent.line.fill.background()

    tb1 = s1.shapes.add_textbox(Inches(0.95), Inches(1.45), Inches(11.4), Inches(4.5))
    tf1 = tb1.text_frame
    tf1.word_wrap = True

    p_tag = tf1.paragraphs[0]
    p_tag.text = "USULAN ARSITEKTUR SOLUSI & NILAI BISNIS" if is_id else "ENTERPRISE SOLUTION ARCHITECTURE & BUSINESS CASE"
    p_tag.font.size = Pt(12)
    p_tag.font.bold = True
    p_tag.font.color.rgb = C_TEAL

    p_main = tf1.add_paragraph()
    p_main.text = bp.client_label
    p_main.font.size = Pt(40)
    p_main.font.bold = True
    p_main.font.color.rgb = C_WHITE
    p_main.space_before = Pt(12)

    p_sub = tf1.add_paragraph()
    p_sub.text = (
        f"Blueprint Solusi Terintegrasi ({len(bp.matched_services)} Layanan Utama) · Estimasi TCO {tco.contract_months} Bulan: "
        f"{format_currency(tco.net_contract_tco, cur, compact=True)}"
        if is_id
        else f"Integrated Solution Blueprint ({len(bp.matched_services)} Core Services) · {tco.contract_months}-Month TCO: "
        f"{format_currency(tco.net_contract_tco, cur, compact=True)}"
    )
    p_sub.font.size = Pt(17)
    p_sub.font.color.rgb = RGBColor(203, 213, 225)
    p_sub.space_before = Pt(16)

    p_meta = tf1.add_paragraph()
    p_meta.text = (
        f"Blueprint ID: {bp.blueprint_id}   |   Tanggal: {date.today().isoformat()}   |   "
        f"Kepatuhan: {', '.join(bp.compliance_frameworks[:3])}"
    )
    p_meta.font.size = Pt(11)
    p_meta.font.color.rgb = C_MUTED
    p_meta.space_before = Pt(42)

    # ------------------------------------------------------------------
    # SLIDE 2: EXECUTIVE SUMMARY & KPI STRIP
    # ------------------------------------------------------------------
    s2 = prs.slides.add_slide(blank_layout)
    _add_header(
        s2,
        "01 / Ringkasan Eksekutif" if is_id else "01 / Executive Summary",
        "Proposisi Nilai & Ringkasan Komersial" if is_id else "Value Proposition & Commercial Snapshot",
        bp.blueprint_id,
    )

    _add_kpi_card(
        s2, 0.6, 1.35, 2.88, 1.45,
        f"Net TCO ({tco.contract_months} Bln)" if is_id else f"Net TCO ({tco.contract_months}m)",
        format_currency(tco.net_contract_tco, cur, compact=True),
        f"Diskon {tco.discount_pct:.0f}% diterapkan" if is_id else f"{tco.discount_pct:.0f}% discount applied",
        C_TEAL,
    )
    _add_kpi_card(
        s2, 3.68, 1.35, 2.88, 1.45,
        "Proyeksi ROI Klien" if is_id else "Estimated Client ROI",
        f"{tco.client_roi_pct:.1f}%",
        f"Payback: {tco.payback_months or '-'} {'bulan' if is_id else 'months'}",
        C_TEAL_DARK,
    )
    _add_kpi_card(
        s2, 6.76, 1.35, 2.88, 1.45,
        "Provider Gross Margin",
        f"{tco.provider_gross_margin_pct:.1f}%",
        format_currency(tco.provider_gross_margin, cur, compact=True),
        C_SLATE,
    )
    budget_label = (
        ("Sesuai Pagu" if tco.within_budget else "Di Atas Pagu")
        if tco.within_budget is not None
        else ("Pagu Terbuka" if is_id else "Open Cap")
    )
    _add_kpi_card(
        s2, 9.84, 1.35, 2.88, 1.45,
        "Kesesuaian Anggaran" if is_id else "Budget Fit",
        budget_label,
        f"Pagu: {format_currency(tco.budget_ceiling, cur, compact=True)}" if tco.budget_ceiling else "-",
        C_TEAL if tco.within_budget is not False else C_AMBER,
    )

    box2 = s2.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(0.6), Inches(3.1), Inches(12.12), Inches(2.55))
    box2.fill.solid()
    box2.fill.fore_color.rgb = C_WHITE
    box2.line.color.rgb = C_BORDER
    tf2 = box2.text_frame
    tf2.word_wrap = True
    tf2.margin_left = Inches(0.3)
    tf2.margin_right = Inches(0.3)
    tf2.margin_top = Inches(0.25)
    p_h = tf2.paragraphs[0]
    p_h.text = "RINGKASAN SOLUSI STRATEGIS" if is_id else "STRATEGIC SOLUTION BRIEF"
    p_h.font.size = Pt(10.5)
    p_h.font.bold = True
    p_h.font.color.rgb = C_TEAL_DARK

    p_b = tf2.add_paragraph()
    p_b.text = bp.executive_summary
    p_b.font.size = Pt(14)
    p_b.font.color.rgb = C_OBSIDIAN
    p_b.space_before = Pt(10)

    p_c = tf2.add_paragraph()
    p_c.text = f"{'Standar Kepatuhan Utama' if is_id else 'Target Compliance'}: " + "  •  ".join(bp.compliance_frameworks[:5])
    p_c.font.size = Pt(10.5)
    p_c.font.bold = True
    p_c.font.color.rgb = C_SLATE
    p_c.space_before = Pt(16)

    # ------------------------------------------------------------------
    # SLIDE 3: REQUIREMENTS & COMPLIANCE MATRIX
    # ------------------------------------------------------------------
    s3 = prs.slides.add_slide(blank_layout)
    _add_header(
        s3,
        "02 / Analisis Kebutuhan" if is_id else "02 / Requirement Mapping",
        "Pemetaan Persyaratan KAK / TOR / Brief Klien" if is_id else "Extracted RFP Requirements & Compliance Matrix",
        bp.blueprint_id,
    )

    rows_r = min(6, len(bp.requirements)) + 1
    tbl_shape = s3.shapes.add_table(rows_r, 4, Inches(0.6), Inches(1.35), Inches(12.12), Inches(5.3))
    tbl = tbl_shape.table
    tbl.columns[0].width = Inches(1.1)
    tbl.columns[1].width = Inches(2.5)
    tbl.columns[2].width = Inches(1.5)
    tbl.columns[3].width = Inches(7.02)

    headers_r = ["ID", "Domain", "Prioritas" if is_id else "Priority", "Ringkasan Kebutuhan" if is_id else "Requirement Summary"]
    for c_idx, h in enumerate(headers_r):
        cell = tbl.cell(0, c_idx)
        cell.fill.solid()
        cell.fill.fore_color.rgb = C_OBSIDIAN
        p = cell.text_frame.paragraphs[0]
        p.text = h
        p.font.size = Pt(10.5)
        p.font.bold = True
        p.font.color.rgb = C_WHITE

    for r_idx, req in enumerate(bp.requirements[:6], start=1):
        vals = [req.req_id, req.domain, req.priority, req.summary[:220]]
        bg = C_WHITE if r_idx % 2 == 1 else C_TEAL_SOFT
        for c_idx, v in enumerate(vals):
            cell = tbl.cell(r_idx, c_idx)
            cell.fill.solid()
            cell.fill.fore_color.rgb = bg
            p = cell.text_frame.paragraphs[0]
            p.text = v
            p.font.size = Pt(10)
            p.font.bold = c_idx in (0, 2)
            p.font.color.rgb = C_ROSE if (c_idx == 2 and v == "Must-Have") else C_OBSIDIAN

    # ------------------------------------------------------------------
    # SLIDE 4: ARCHITECTURE & GROUNDED CATALOG CITATIONS
    # ------------------------------------------------------------------
    s4 = prs.slides.add_slide(blank_layout)
    _add_header(
        s4,
        "03 / Arsitektur Solusi" if is_id else "03 / Solution Architecture",
        "Komponen Layanan Terpilih & Sitasi Hybrid RAG" if is_id else "Selected Enterprise Building Blocks (Hybrid RAG)",
        bp.blueprint_id,
    )

    for idx, svc in enumerate(bp.matched_services[:4]):
        col = idx % 2
        row = idx // 2
        left = 0.6 + col * 6.2
        top = 1.4 + row * 2.7
        card = s4.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(left), Inches(top), Inches(5.92), Inches(2.45))
        card.fill.solid()
        card.fill.fore_color.rgb = C_WHITE
        card.line.color.rgb = C_BORDER
        tf = card.text_frame
        tf.word_wrap = True
        tf.margin_left = Inches(0.24)
        tf.margin_right = Inches(0.24)
        tf.margin_top = Inches(0.18)

        p1 = tf.paragraphs[0]
        p1.text = f"{svc.service_id}  ·  {svc.category}  ·  SLA {svc.sla_uptime_pct}%"
        p1.font.size = Pt(9.5)
        p1.font.bold = True
        p1.font.color.rgb = C_TEAL_DARK

        p2 = tf.add_paragraph()
        p2.text = svc.name
        p2.font.size = Pt(14)
        p2.font.bold = True
        p2.font.color.rgb = C_OBSIDIAN
        p2.space_before = Pt(4)

        p3 = tf.add_paragraph()
        p3.text = f"{'Kuantitas Rekomendasi' if is_id else 'Recommended Sizing'}: {svc.recommended_quantity}x ({svc.unit})"
        p3.font.size = Pt(10.5)
        p3.font.bold = True
        p3.font.color.rgb = C_SLATE
        p3.space_before = Pt(6)

        p4 = tf.add_paragraph()
        p4.text = svc.rationale
        p4.font.size = Pt(10)
        p4.font.color.rgb = C_MUTED
        p4.space_before = Pt(6)

    # ------------------------------------------------------------------
    # SLIDE 5: FINANCIAL TCO & NATIVE 3-YEAR CASHFLOW CHART
    # ------------------------------------------------------------------
    s5 = prs.slides.add_slide(blank_layout)
    _add_header(
        s5,
        "04 / Simulasi Finansial" if is_id else "04 / Commercial Financials",
        f"Proyeksi Arus Kas & Rincian TCO {tco.contract_months} Bulan ({cur})" if is_id else f"{tco.contract_months}-Month TCO & Yearly Cashflow ({cur})",
        bp.blueprint_id,
    )

    chart_data = CategoryChartData()
    chart_data.categories = ["Tahun 1\n(CAPEX+OPEX)" if is_id else "Year 1\n(CAPEX+OPEX)", "Tahun 2" if is_id else "Year 2", "Tahun 3" if is_id else "Year 3"]
    scale = 1_000_000_000.0 if cur == "IDR" else 1_000.0
    unit_lbl = "Miliar Rp" if cur == "IDR" else "USD Thousands"
    chart_data.add_series(
        f"Biaya Klien ({unit_lbl})" if is_id else f"Client Spend ({unit_lbl})",
        (round(tco.year_1_cost / scale, 2), round(tco.year_2_cost / scale, 2), round(tco.year_3_cost / scale, 2)),
    )
    chart_shape = s5.shapes.add_chart(
        XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(0.6), Inches(1.4), Inches(5.6), Inches(5.3), chart_data
    )
    chart = chart_shape.chart
    chart.has_legend = False
    series = chart.series[0]
    series.format.fill.solid()
    series.format.fill.fore_color.rgb = C_TEAL

    # BOM Summary Table on the right
    rows_b = min(6, len(tco.line_items)) + 2
    t_bom_shape = s5.shapes.add_table(rows_b, 4, Inches(6.45), Inches(1.4), Inches(6.28), Inches(5.3))
    t_bom = t_bom_shape.table
    t_bom.columns[0].width = Inches(2.48)
    t_bom.columns[1].width = Inches(0.65)
    t_bom.columns[2].width = Inches(1.55)
    t_bom.columns[3].width = Inches(1.6)

    for c_idx, h in enumerate(["Layanan" if is_id else "Service", "Qty", "OPEX / Bln" if is_id else "Monthly", "TCO Kontrak" if is_id else "Term TCO"]):
        cell = t_bom.cell(0, c_idx)
        cell.fill.solid()
        cell.fill.fore_color.rgb = C_OBSIDIAN
        p = cell.text_frame.paragraphs[0]
        p.text = h
        p.font.size = Pt(9.5)
        p.font.bold = True
        p.font.color.rgb = C_WHITE

    for r_idx, li in enumerate(tco.line_items[:6], start=1):
        row_vals = [
            li.name[:34],
            str(li.quantity),
            format_currency(li.monthly_opex, cur, compact=True),
            format_currency(li.contract_tco, cur, compact=True),
        ]
        for c_idx, val in enumerate(row_vals):
            cell = t_bom.cell(r_idx, c_idx)
            cell.fill.solid()
            cell.fill.fore_color.rgb = C_WHITE if r_idx % 2 == 1 else C_TEAL_SOFT
            p = cell.text_frame.paragraphs[0]
            p.text = val
            p.font.size = Pt(9)
            p.font.color.rgb = C_OBSIDIAN
            if c_idx >= 1:
                p.alignment = PP_ALIGN.RIGHT

    # Net Total Row
    last_r = rows_b - 1
    net_vals = [
        f"NET TCO (Diskon {tco.discount_pct:.0f}%)" if is_id else f"NET TCO ({tco.discount_pct:.0f}% Off)",
        "",
        format_currency(tco.total_monthly_opex, cur, compact=True),
        format_currency(tco.net_contract_tco, cur, compact=True),
    ]
    for c_idx, val in enumerate(net_vals):
        cell = t_bom.cell(last_r, c_idx)
        cell.fill.solid()
        cell.fill.fore_color.rgb = C_SLATE
        p = cell.text_frame.paragraphs[0]
        p.text = val
        p.font.size = Pt(9.5)
        p.font.bold = True
        p.font.color.rgb = C_WHITE
        if c_idx >= 1:
            p.alignment = PP_ALIGN.RIGHT

    # ------------------------------------------------------------------
    # SLIDE 6: ADRs & RISK REGISTER
    # ------------------------------------------------------------------
    s6 = prs.slides.add_slide(blank_layout)
    _add_header(
        s6,
        "05 / Tata Kelola & Risiko" if is_id else "05 / Governance & Risks",
        "Keputusan Arsitektur (ADR) & Matriks Mitigasi Risiko" if is_id else "Architecture Decisions (ADRs) & Risk Mitigation",
        bp.blueprint_id,
    )

    # Left: ADRs
    adr_box = s6.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(0.6), Inches(1.4), Inches(5.9), Inches(5.35))
    adr_box.fill.solid()
    adr_box.fill.fore_color.rgb = C_WHITE
    adr_box.line.color.rgb = C_BORDER
    tf_a = adr_box.text_frame
    tf_a.word_wrap = True
    tf_a.margin_left = Inches(0.25)
    tf_a.margin_right = Inches(0.25)
    tf_a.margin_top = Inches(0.2)
    pa0 = tf_a.paragraphs[0]
    pa0.text = "KEPUTUSAN ARSITEKTUR KUNCI (ADR)" if is_id else "KEY ARCHITECTURE DECISIONS"
    pa0.font.size = Pt(11)
    pa0.font.bold = True
    pa0.font.color.rgb = C_TEAL_DARK

    for adr in bp.architecture_decisions[:3]:
        p_t = tf_a.add_paragraph()
        p_t.text = f"{adr.adr_id} — {adr.title}"
        p_t.font.size = Pt(11.5)
        p_t.font.bold = True
        p_t.font.color.rgb = C_OBSIDIAN
        p_t.space_before = Pt(12)

        p_d = tf_a.add_paragraph()
        p_d.text = f"{adr.decision} (Trade-off: {adr.trade_off})"
        p_d.font.size = Pt(9.5)
        p_d.font.color.rgb = C_SLATE
        p_d.space_before = Pt(3)

    # Right: Risks
    risk_box = s6.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(6.82), Inches(1.4), Inches(5.9), Inches(5.35))
    risk_box.fill.solid()
    risk_box.fill.fore_color.rgb = C_WHITE
    risk_box.line.color.rgb = C_BORDER
    tf_r = risk_box.text_frame
    tf_r.word_wrap = True
    tf_r.margin_left = Inches(0.25)
    tf_r.margin_right = Inches(0.25)
    tf_r.margin_top = Inches(0.2)
    pr0 = tf_r.paragraphs[0]
    pr0.text = "MATRIKS RISIKO & MITIGASI" if is_id else "RISK REGISTER & MITIGATION"
    pr0.font.size = Pt(11)
    pr0.font.bold = True
    pr0.font.color.rgb = C_AMBER

    for risk in bp.risk_register[:4]:
        p_rt = tf_r.add_paragraph()
        p_rt.text = f"[{risk.severity.upper()}] {risk.risk_id} · {risk.category}"
        p_rt.font.size = Pt(10.5)
        p_rt.font.bold = True
        p_rt.font.color.rgb = C_ROSE if risk.severity == "High" else C_AMBER if risk.severity == "Medium" else C_TEAL_DARK
        p_rt.space_before = Pt(10)

        p_rd = tf_r.add_paragraph()
        p_rd.text = f"{risk.description} → {risk.mitigation}"
        p_rd.font.size = Pt(9.2)
        p_rd.font.color.rgb = C_SLATE
        p_rd.space_before = Pt(2)

    # ------------------------------------------------------------------
    # SLIDE 7: DISCOVERY QUESTIONS & NEXT STEPS
    # ------------------------------------------------------------------
    s7 = prs.slides.add_slide(blank_layout)
    _add_header(
        s7,
        "06 / Langkah Selanjutnya" if is_id else "06 / Next Steps",
        "Agenda Workshop Discovery & Roadmap Implementasi" if is_id else "Client Discovery Agenda & Delivery Next Steps",
        bp.blueprint_id,
    )

    q_box = s7.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(0.6), Inches(1.4), Inches(12.12), Inches(5.35))
    q_box.fill.solid()
    q_box.fill.fore_color.rgb = C_WHITE
    q_box.line.color.rgb = C_BORDER
    tf_q = q_box.text_frame
    tf_q.word_wrap = True
    tf_q.margin_left = Inches(0.35)
    tf_q.margin_right = Inches(0.35)
    tf_q.margin_top = Inches(0.28)

    pq0 = tf_q.paragraphs[0]
    pq0.text = "PERTANYAAN KLARIFIKASI TEKNIS & KOMERSIAL UNTUK KLIEN" if is_id else "PRIORITY TECHNICAL & COMMERCIAL DISCOVERY QUESTIONS"
    pq0.font.size = Pt(11.5)
    pq0.font.bold = True
    pq0.font.color.rgb = C_TEAL_DARK

    for idx, q in enumerate(bp.discovery_questions[:5], start=1):
        pq = tf_q.add_paragraph()
        pq.text = f"{idx}.  {q}"
        pq.font.size = Pt(13)
        pq.font.color.rgb = C_OBSIDIAN
        pq.space_before = Pt(14)

    # Embed speaker notes on Slide 2 for executive presenters
    s2.notes_slide.notes_text_frame.text = (
        f"Talking points for {bp.client_label}: Highlight Net TCO {format_currency(tco.net_contract_tco, cur, compact=True)}, "
        f"estimated {tco.client_roi_pct:.1f}% client ROI, and PII Guardrail ({bp.pii_report.total_redactions} tokens redacted)."
    )

    buf = io.BytesIO()
    prs.save(buf)
    return buf.getvalue()
