"""Consulting-Grade 8-Slide Executive Proposal Deck (.pptx 16:9) Exporter (v5.0)."""

from __future__ import annotations

import io
from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import XL_CHART_TYPE
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN
from pptx.util import Inches, Pt

from app.schemas.rfp import ProjectRecord, RfpAnalysisResult
from app.services.rfp_pipeline import _duration_label, _fmt_money

C_NAVY = RGBColor(11, 18, 32)
C_SLATE = RGBColor(30, 41, 59)
C_MUTED = RGBColor(100, 116, 139)
C_EMERALD = RGBColor(16, 185, 129)
C_EMERALD_DARK = RGBColor(5, 150, 105)
C_AMBER = RGBColor(217, 119, 6)
C_ROSE = RGBColor(225, 29, 72)
C_WHITE = RGBColor(255, 255, 255)
C_BG_LIGHT = RGBColor(248, 250, 252)
C_BORDER = RGBColor(226, 232, 240)
C_BLUE = RGBColor(37, 99, 235)


def _set_bg(slide, color: RGBColor) -> None:
    fill = slide.background.fill
    fill.solid()
    fill.fore_color.rgb = color


def _add_rect(slide, left, top, width, height, fill_rgb: RGBColor, border_rgb: RGBColor | None = None):
    shp = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, left, top, width, height)
    shp.adjustments[0] = 0.04
    shp.fill.solid()
    shp.fill.fore_color.rgb = fill_rgb
    if border_rgb:
        shp.line.color.rgb = border_rgb
        shp.line.width = Pt(0.75)
    else:
        shp.line.fill.background()
    return shp


def _add_text(slide, left, top, width, height, text: str, size: int = 12, bold: bool = False, color: RGBColor = C_SLATE, align=PP_ALIGN.LEFT):
    box = slide.shapes.add_textbox(left, top, width, height)
    tf = box.text_frame
    tf.word_wrap = True
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = Pt(2)
    p = tf.paragraphs[0]
    p.alignment = align
    run = p.add_run()
    run.text = text
    run.font.name = "Calibri"
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = color
    return box


def _add_header(slide, slide_num: int, title: str, subtitle: str, seller: str) -> None:
    _set_bg(slide, C_BG_LIGHT)
    bar = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0), Inches(0), Inches(13.333), Inches(0.08))
    bar.fill.solid()
    bar.fill.fore_color.rgb = C_EMERALD
    bar.line.fill.background()
    _add_text(slide, Inches(0.6), Inches(0.28), Inches(10.5), Inches(0.45), title, size=22, bold=True, color=C_NAVY)
    if subtitle:
        _add_text(slide, Inches(0.6), Inches(0.75), Inches(10.5), Inches(0.35), subtitle[:140], size=11, color=C_MUTED)
    _add_text(slide, Inches(11.3), Inches(0.32), Inches(1.4), Inches(0.3), f"{slide_num} / 8", size=10, bold=True, color=C_MUTED, align=PP_ALIGN.RIGHT)
    _add_text(slide, Inches(0.6), Inches(7.1), Inches(12.1), Inches(0.28), f"{seller}  ·  Confidential Enterprise Technical & Commercial Proposal", size=9, color=C_MUTED)


def analysis_to_pptx_bytes(project: ProjectRecord, analysis: RfpAnalysisResult) -> bytes:
    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    blank = prs.slide_layouts[6]

    curr = analysis.currency
    seller = analysis.seller_company_name or "Enterprise Solution Team"
    dur_lbl = _duration_label(analysis.contract_months, analysis.output_language)
    slides_by_num = {s.slide_number: s for s in analysis.slides}

    # SLIDE 1: Dark Executive Cover + 3 KPI Tiles
    s1 = prs.slides.add_slide(blank)
    _set_bg(s1, C_NAVY)
    accent = s1.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0), Inches(0), Inches(0.18), Inches(7.5))
    accent.fill.solid()
    accent.fill.fore_color.rgb = C_EMERALD
    accent.line.fill.background()
    _add_text(s1, Inches(0.8), Inches(0.7), Inches(8.0), Inches(0.35), f"{seller.upper()}  ·  PROPOSAL SOLUSI ENTERPRISE", size=11, bold=True, color=C_EMERALD)
    s1_data = slides_by_num.get(1)
    _add_text(s1, Inches(0.8), Inches(1.35), Inches(11.4), Inches(1.4), s1_data.title if s1_data else project.title, size=32, bold=True, color=C_WHITE)
    _add_text(s1, Inches(0.8), Inches(2.85), Inches(10.8), Inches(0.8), s1_data.subtitle if s1_data else f"Untuk {project.client_label or project.title}", size=15, color=RGBColor(203, 213, 225))

    kpis = [
        (f"NET NILAI KONTRAK ({dur_lbl.upper()})", _fmt_money(analysis.net_tco_idr, curr), C_EMERALD),
        ("BID READINESS SCORE", f"{analysis.bid_readiness_score}/100 · {analysis.bid_recommendation}", C_BLUE),
        ("ESTIMASI GROSS MARGIN", f"{analysis.blended_margin_pct:.1f}% ({analysis.margin_guardrail_status})", C_AMBER if analysis.blended_margin_pct < 30 else C_EMERALD),
    ]
    for i, (lbl, val, clr) in enumerate(kpis):
        x = Inches(0.8 + i * 4.0)
        _add_rect(s1, x, Inches(4.5), Inches(3.75), Inches(1.55), RGBColor(20, 29, 47), RGBColor(51, 65, 85))
        _add_text(s1, x + Inches(0.22), Inches(4.72), Inches(3.3), Inches(0.3), lbl, size=9, bold=True, color=RGBColor(148, 163, 184))
        _add_text(s1, x + Inches(0.22), Inches(5.12), Inches(3.3), Inches(0.65), val, size=20, bold=True, color=clr)

    # SLIDE 2: Executive Summary & Scope
    s2 = prs.slides.add_slide(blank)
    _add_header(s2, 2, "Ringkasan Eksekutif & Ruang Lingkup KAK/TOR", analysis.client_profile_summary, seller)
    _add_rect(s2, Inches(0.6), Inches(1.25), Inches(12.1), Inches(1.55), C_WHITE, C_BORDER)
    _add_text(s2, Inches(0.85), Inches(1.4), Inches(11.6), Inches(0.25), "RINGKASAN EKSEKUTIF", size=10, bold=True, color=C_EMERALD_DARK)
    _add_text(s2, Inches(0.85), Inches(1.7), Inches(11.6), Inches(0.95), analysis.executive_summary[:520], size=12, color=C_SLATE)

    for idx, req in enumerate(analysis.requirements[:4]):
        col = idx % 2
        row = idx // 2
        x = Inches(0.6 + col * 6.15)
        y = Inches(3.05 + row * 1.9)
        _add_rect(s2, x, y, Inches(5.95), Inches(1.7), C_WHITE, C_BORDER)
        p_color = C_ROSE if "Gugur" in req.priority else C_EMERALD_DARK
        _add_text(s2, x + Inches(0.2), y + Inches(0.16), Inches(5.5), Inches(0.28), f"{req.req_id} · {req.domain}  [{req.priority}]", size=10, bold=True, color=p_color)
        _add_text(s2, x + Inches(0.2), y + Inches(0.5), Inches(5.5), Inches(1.05), req.summary[:190], size=11, color=C_SLATE)

    # SLIDE 3: Mandatory Compliance Matrix
    s3 = prs.slides.add_slide(blank)
    _add_header(s3, 3, "Matriks Kepatuhan Syarat Wajib (Mandatory / Gugur)", "Evaluasi klausul kritis KAK/TOR terhadap kapabilitas & bukti dokumentasi kami", seller)
    for idx, c in enumerate(analysis.compliance_matrix[:6]):
        y = Inches(1.3 + idx * 0.92)
        _add_rect(s3, Inches(0.6), y, Inches(12.1), Inches(0.82), C_WHITE, C_BORDER)
        badge_clr = C_EMERALD_DARK if c.status == "Comply" else (C_AMBER if c.status == "Partial" else C_ROSE)
        _add_rect(s3, Inches(0.75), y + Inches(0.18), Inches(1.15), Inches(0.45), badge_clr)
        _add_text(s3, Inches(0.75), y + Inches(0.24), Inches(1.15), Inches(0.32), c.status.upper(), size=10, bold=True, color=C_WHITE, align=PP_ALIGN.CENTER)
        _add_text(s3, Inches(2.05), y + Inches(0.1), Inches(5.8), Inches(0.62), f"{c.clause_id} ({c.mandatory_level}) — {c.requirement[:135]}", size=10, bold=True, color=C_NAVY)
        _add_text(s3, Inches(8.0), y + Inches(0.1), Inches(4.5), Inches(0.62), f"Bukti / Mitigasi: {(c.evidence_source or c.mitigation_note)[:120]}", size=9.5, color=C_MUTED)

    # SLIDE 4: Architecture & Technical Decisions
    s4 = prs.slides.add_slide(blank)
    _add_header(s4, 4, "Rancangan Arsitektur Solusi & Keputusan Teknis (ADR)", analysis.architecture_overview, seller)
    cols = analysis.boq_items[:4]
    if cols:
        w = 12.1 / len(cols) - 0.15
        for idx, b in enumerate(cols):
            x = Inches(0.6 + idx * (w + 0.2))
            _add_rect(s4, x, Inches(1.3), Inches(w), Inches(2.65), C_WHITE, C_BORDER)
            _add_text(s4, x + Inches(0.18), Inches(1.45), Inches(w - 0.36), Inches(0.28), b.treatment.upper(), size=9, bold=True, color=C_EMERALD_DARK)
            _add_text(s4, x + Inches(0.18), Inches(1.75), Inches(w - 0.36), Inches(0.7), b.solution_name[:75], size=12, bold=True, color=C_NAVY)
            _add_text(s4, x + Inches(0.18), Inches(2.5), Inches(w - 0.36), Inches(0.35), _fmt_money(b.line_total_idr, curr), size=14, bold=True, color=C_BLUE)
            _add_text(s4, x + Inches(0.18), Inches(2.92), Inches(w - 0.36), Inches(0.9), b.rationale[:110], size=9.5, color=C_MUTED)

    for idx, adr in enumerate(analysis.architecture_decisions[:3]):
        x = Inches(0.6 + idx * 4.1)
        _add_rect(s4, x, Inches(4.25), Inches(3.9), Inches(2.55), C_WHITE, C_BORDER)
        _add_text(s4, x + Inches(0.2), Inches(4.42), Inches(3.5), Inches(0.3), f"{adr.adr_id} · {adr.title[:48]}", size=10.5, bold=True, color=C_NAVY)
        _add_text(s4, x + Inches(0.2), Inches(4.82), Inches(3.5), Inches(0.9), adr.decision[:140], size=10, color=C_SLATE)
        _add_text(s4, x + Inches(0.2), Inches(5.82), Inches(3.5), Inches(0.8), f"Alasan: {adr.rationale[:120]}", size=9.5, color=C_MUTED)

    # SLIDE 5: Commercial BoQ + Native Column Chart
    s5 = prs.slides.add_slide(blank)
    _add_header(s5, 5, f"Struktur Komersial BoQ ({dur_lbl}) & Nilai Investasi", f"Total OTC {_fmt_money(analysis.total_otc_idr, curr)} · Bulanan {_fmt_money(analysis.total_mrc_idr, curr)}/bln · Diskon {analysis.discount_pct}%", seller)
    for idx, b in enumerate(analysis.boq_items[:6]):
        y = Inches(1.35 + idx * 0.88)
        _add_rect(s5, Inches(0.6), y, Inches(7.1), Inches(0.78), C_WHITE, C_BORDER)
        _add_text(s5, Inches(0.8), y + Inches(0.1), Inches(4.7), Inches(0.3), f"{b.solution_name[:60]} ({b.matched_sku})", size=10.5, bold=True, color=C_NAVY)
        _add_text(s5, Inches(0.8), y + Inches(0.42), Inches(4.7), Inches(0.28), f"{b.treatment} · {b.unit_count:g} {b.unit_label} · {b.billing_model}", size=9, color=C_MUTED)
        _add_text(s5, Inches(5.55), y + Inches(0.2), Inches(1.95), Inches(0.4), _fmt_money(b.line_total_idr, curr), size=12, bold=True, color=C_EMERALD_DARK, align=PP_ALIGN.RIGHT)

    # Native editable python-pptx Bar Chart on right side
    if analysis.boq_items:
        chart_data = CategoryChartData()
        chart_data.categories = [b.solution_name[:18] for b in analysis.boq_items[:6]]
        vals = [round(b.line_total_idr / 1e9, 2) if curr == "IDR" else round(b.line_total_usd / 1e3, 1) for b in analysis.boq_items[:6]]
        chart_data.add_series("Miliar IDR" if curr == "IDR" else "K USD", vals)
        s5.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(8.0), Inches(1.35), Inches(4.7), Inches(4.2), chart_data)
    _add_rect(s5, Inches(8.0), Inches(5.75), Inches(4.7), Inches(1.05), C_NAVY)
    _add_text(s5, Inches(8.22), Inches(5.88), Inches(4.2), Inches(0.28), f"NET CONTRACT VALUE ({dur_lbl.upper()})", size=9, bold=True, color=RGBColor(148, 163, 184))
    _add_text(s5, Inches(8.22), Inches(6.18), Inches(4.2), Inches(0.5), _fmt_money(analysis.net_tco_idr, curr), size=20, bold=True, color=C_EMERALD)

    # SLIDE 6: Aanwijzing Clarification Questions & Risks
    s6 = prs.slides.add_slide(blank)
    _add_header(s6, 6, "Daftar Klarifikasi Aanwijzing & Mitigasi Risiko Tender", "Pertanyaan prioritas untuk mengunci kepastian teknis, TKDN, dan SLA sebelum penawaran final", seller)
    for idx, q in enumerate(analysis.aanwijzing_questions[:4]):
        y = Inches(1.35 + idx * 1.38)
        _add_rect(s6, Inches(0.6), y, Inches(7.5), Inches(1.25), C_WHITE, C_BORDER)
        sc = C_ROSE if q.severity == "High" else C_AMBER
        _add_text(s6, Inches(0.8), y + Inches(0.12), Inches(7.1), Inches(0.26), f"{q.q_id} · {q.topic} [{q.severity}]", size=10.5, bold=True, color=sc)
        _add_text(s6, Inches(0.8), y + Inches(0.4), Inches(7.1), Inches(0.45), q.question_text[:155], size=10, color=C_NAVY)
        _add_text(s6, Inches(0.8), y + Inches(0.86), Inches(7.1), Inches(0.32), f"Asumsi Pengaman: {q.default_assumption[:125]}", size=8.5, color=C_MUTED)

    _add_rect(s6, Inches(8.3), Inches(1.35), Inches(4.4), Inches(5.38), C_WHITE, C_BORDER)
    _add_text(s6, Inches(8.5), Inches(1.52), Inches(4.0), Inches(0.3), "TOP RISIKO & MITIGASI", size=10, bold=True, color=C_NAVY)
    for idx, r in enumerate(analysis.risk_register[:4]):
        ry = Inches(1.95 + idx * 1.15)
        _add_text(s6, Inches(8.5), ry, Inches(4.0), Inches(0.25), f"{r.risk_id} · {r.category} ({r.severity})", size=9.5, bold=True, color=C_ROSE if r.severity == "High" else C_AMBER)
        _add_text(s6, Inches(8.5), ry + Inches(0.26), Inches(4.0), Inches(0.4), r.description[:95], size=9, color=C_SLATE)
        _add_text(s6, Inches(8.5), ry + Inches(0.68), Inches(4.0), Inches(0.38), f"Mitigasi: {r.mitigation[:95]}", size=8.5, color=C_EMERALD_DARK)

    # SLIDE 7: 3-Phase Implementation Plan
    s7 = prs.slides.add_slide(blank)
    _add_header(s7, 7, "Rencana Implementasi Bertahap & Transisi Tanpa Downtime", "Tahapan eksekusi terukur dari survei, uji coba paralel (UAT), hingga Go-Live 24x7", seller)
    for idx, p in enumerate(analysis.implementation_plan[:3]):
        x = Inches(0.6 + idx * 4.1)
        _add_rect(s7, x, Inches(1.6), Inches(3.9), Inches(4.9), C_WHITE, C_BORDER)
        _add_rect(s7, x + Inches(0.2), Inches(1.85), Inches(1.4), Inches(0.36), C_EMERALD)
        _add_text(s7, x + Inches(0.2), Inches(1.9), Inches(1.4), Inches(0.28), p.phase, size=10, bold=True, color=C_WHITE, align=PP_ALIGN.CENTER)
        _add_text(s7, x + Inches(0.2), Inches(2.4), Inches(3.5), Inches(0.8), p.milestone, size=14, bold=True, color=C_NAVY)
        _add_text(s7, x + Inches(0.2), Inches(3.25), Inches(3.5), Inches(0.35), f"Owner: {p.owner}", size=10, color=C_MUTED)
        _add_text(s7, x + Inches(0.2), Inches(3.75), Inches(3.5), Inches(1.3), f"Deliverable:\n{p.deliverable}", size=10.5, color=C_SLATE)
        _add_text(s7, x + Inches(0.2), Inches(5.3), Inches(3.5), Inches(0.9), f"Target KPI:\n{p.success_kpi}", size=10, bold=True, color=C_EMERALD_DARK)

    # SLIDE 8: Next Steps & Sign-Off
    s8 = prs.slides.add_slide(blank)
    _set_bg(s8, C_NAVY)
    _add_text(s8, Inches(0.8), Inches(0.85), Inches(10.0), Inches(0.35), "LANGKAH SELANJUTNYA & KOMITMEN LAYANAN", size=11, bold=True, color=C_EMERALD)
    _add_text(s8, Inches(0.8), Inches(1.35), Inches(11.4), Inches(0.9), f"Siap Memenangkan & Mengeksekusi Proyek {project.client_label or project.title}", size=26, bold=True, color=C_WHITE)
    s8_bullets = slides_by_num[8].bullets if 8 in slides_by_num else []
    for idx, b in enumerate(s8_bullets[:4]):
        y = Inches(2.7 + idx * 0.95)
        _add_rect(s8, Inches(0.8), y, Inches(11.4), Inches(0.78), RGBColor(20, 29, 47), RGBColor(51, 65, 85))
        _add_text(s8, Inches(1.05), y + Inches(0.2), Inches(10.9), Inches(0.4), b, size=13, color=C_WHITE)
    _add_text(s8, Inches(0.8), Inches(6.55), Inches(11.4), Inches(0.35), f"{seller}  ·  Bid Recommendation: {analysis.bid_recommendation} ({analysis.bid_readiness_score}/100)", size=11, color=RGBColor(148, 163, 184))

    buf = io.BytesIO()
    prs.save(buf)
    return buf.getvalue()
