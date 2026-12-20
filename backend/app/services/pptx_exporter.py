"""Warm Boutique Executive Consulting Proposal Deck (.pptx 16:9) Exporter (v6.0).

Features:
- Dual-Mode security ("client" strictly strips internal margin/COGS/guardrail/readiness/AI metadata;
  "internal" includes Deal Desk KPIs, margin/source columns, and 3-persona critique slide).
- Optional Corporate .pptx Master Template loading & Brand Logo embedding.
- Native PowerPoint Tables for Compliance Matrix & Commercial BoQ with smart auto-pagination (>7 rows).
- Embedded offline Pillow Architecture Diagram PNG replacing SKU cost cards.
- Native styled clustered column chart (custom brand fill, data labels, muted gridlines).
- Full bilingual (id / en) headers & labels.
"""

from __future__ import annotations

import io
import math
import re
from pathlib import Path
from typing import Any

from PIL import Image as PILImage
from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import XL_CHART_TYPE, XL_LABEL_POSITION
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import nsdecls, qn
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt

from app.core.config import get_settings
from app.schemas.rfp import ProjectRecord, RfpAnalysisResult
from app.services.diagram_renderer import darken_rgb, parse_hex_rgb, render_architecture_diagram_png, tint_rgb
from app.services.pdf_exporter import (
    _brand_hex,
    _compute_commercials,
    _decode_logo_bytes,
    _fmt_exact_money,
    _prof_get,
    _sanitize_client_prose,
)
from app.services.rfp_pipeline import _duration_label

# Warm Boutique Executive Palette
C_IVORY = RGBColor(250, 249, 246)      # #FAF9F6
C_PAPER = RGBColor(255, 255, 255)      # #FFFFFF
C_CHARCOAL = RGBColor(24, 24, 27)      # #18181B
C_CHARCOAL_2 = RGBColor(39, 39, 42)    # #27272A
C_INK = RGBColor(39, 39, 42)           # #27272A
C_MUTED = RGBColor(113, 113, 122)      # #71717A
C_BORDER = RGBColor(228, 225, 218)     # #E4E1DA
C_ZEBRA = RGBColor(245, 244, 240)      # #F5F4F0
C_AMBER = RGBColor(180, 83, 9)
C_ROSE = RGBColor(190, 18, 60)
C_EMERALD_TXT = RGBColor(4, 120, 87)
C_WHITE = RGBColor(255, 255, 255)
C_SOFT_DARK = RGBColor(212, 212, 216)

FONT_FAMILY = "Calibri"


# ---------------------------------------------------------------------------
# Template & Shape Helpers
# ---------------------------------------------------------------------------

def _load_presentation(seller_profile: Any) -> Presentation:
    """Safely load optional corporate .pptx template or fall back to fresh Presentation."""
    tmpl_name = str(_prof_get(seller_profile, "corporate_template_filename", "") or "").strip()
    if tmpl_name:
        safe_name = Path(tmpl_name).name
        if safe_name == tmpl_name and ".." not in safe_name and safe_name.lower().endswith(".pptx"):
            settings = get_settings()
            base_dir = Path(getattr(settings, "template_dir", settings.data_dir / "templates"))
            candidate = (base_dir / safe_name).resolve()
            try:
                if candidate.is_file() and str(candidate).startswith(str(base_dir.resolve())):
                    prs = Presentation(str(candidate))
                    prs.slide_width = Inches(13.333)
                    prs.slide_height = Inches(7.5)
                    return prs
            except Exception:
                pass
    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    return prs


def _get_blank_layout(prs: Presentation):
    """Pick the cleanest blank layout (works with custom corporate master templates)."""
    if len(prs.slide_layouts) > 6 and len(prs.slide_layouts[6].placeholders) == 0:
        return prs.slide_layouts[6]
    return min(prs.slide_layouts, key=lambda lay: len(lay.placeholders))


def _set_bg(slide, color: RGBColor) -> None:
    fill = slide.background.fill
    fill.solid()
    fill.fore_color.rgb = color


def _add_rect(slide, left, top, width, height, fill_rgb: RGBColor, border_rgb: RGBColor | None = None, rounded: bool = True, radius: float = 0.03):
    stype = MSO_SHAPE.ROUNDED_RECTANGLE if rounded else MSO_SHAPE.RECTANGLE
    shp = slide.shapes.add_shape(stype, left, top, width, height)
    if rounded:
        try:
            shp.adjustments[0] = radius
        except Exception:
            pass
    shp.fill.solid()
    shp.fill.fore_color.rgb = fill_rgb
    if border_rgb:
        shp.line.color.rgb = border_rgb
        shp.line.width = Pt(0.75)
    else:
        shp.line.fill.background()
    return shp


def _add_text(
    slide,
    left,
    top,
    width,
    height,
    text: str,
    size: float = 11,
    bold: bool = False,
    italic: bool = False,
    color: RGBColor = C_INK,
    align=PP_ALIGN.LEFT,
    valign=MSO_ANCHOR.TOP,
    line_spacing: float = 1.15,
):
    box = slide.shapes.add_textbox(left, top, width, height)
    tf = box.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = valign
    tf.margin_left = tf.margin_right = Pt(2)
    tf.margin_top = tf.margin_bottom = Pt(1)
    p = tf.paragraphs[0]
    p.alignment = align
    p.line_spacing = line_spacing
    run = p.add_run()
    run.text = str(text or "")
    run.font.name = FONT_FAMILY
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.italic = italic
    run.font.color.rgb = color
    return box


def _add_logo(slide, logo_bytes: bytes | None, left, top, max_w_in: float, max_h_in: float) -> bool:
    if not logo_bytes:
        return False
    try:
        with PILImage.open(io.BytesIO(logo_bytes)) as im:
            iw, ih = im.size
            if iw <= 0 or ih <= 0:
                return False
            ratio = min(max_w_in / iw, max_h_in / ih)
            slide.shapes.add_picture(
                io.BytesIO(logo_bytes),
                left,
                top,
                width=Inches(iw * ratio),
                height=Inches(ih * ratio),
            )
            return True
    except Exception:
        return False


def _clear_table_style(table) -> None:
    """Strip PowerPoint's ugly default blue table style XML flags."""
    tblPr = table._tbl.tblPr
    for attr in ("bandRow", "firstRow", "bandCol", "firstCol", "lastRow", "lastCol"):
        tblPr.set(attr, "0")
    for child in list(tblPr):
        if child.tag == qn("a:tableStyleId"):
            tblPr.remove(child)


def _set_cell_borders(cell, top_hex: str | None = None, bottom_hex: str | None = "E4E1DA", left_hex: str | None = None, right_hex: str | None = None, width_emu: int = 6350) -> None:
    tcPr = cell._tc.get_or_add_tcPr()
    for tag, h_col in (("lnL", left_hex), ("lnR", right_hex), ("lnT", top_hex), ("lnB", bottom_hex)):
        for old in list(tcPr):
            if old.tag == qn(f"a:{tag}"):
                tcPr.remove(old)
        if h_col:
            hx = h_col.lstrip("#").upper()
            ln = OxmlElement(f"a:{tag}")
            ln.set("w", str(width_emu))
            ln.set("cap", "flat")
            ln.set("cmpd", "sng")
            ln.set("algn", "ctr")
            sf = OxmlElement("a:solidFill")
            clr = OxmlElement("a:srgbClr")
            clr.set("val", hx)
            sf.append(clr)
            ln.append(sf)
            tcPr.append(ln)
        else:
            ln = OxmlElement(f"a:{tag}")
            ln.set("w", "0")
            ln.append(OxmlElement("a:noFill"))
            tcPr.append(ln)


def _style_cell(
    cell,
    text: str,
    fill_rgb: RGBColor,
    text_rgb: RGBColor = C_INK,
    size: float = 9.0,
    bold: bool = False,
    align=PP_ALIGN.LEFT,
    valign=MSO_ANCHOR.MIDDLE,
    pad_lr: float = 6,
    pad_tb: float = 4,
    bottom_border_hex: str | None = "E4E1DA",
    top_border_hex: str | None = None,
) -> None:
    cell.fill.solid()
    cell.fill.fore_color.rgb = fill_rgb
    cell.vertical_anchor = valign
    cell.margin_left = Pt(pad_lr)
    cell.margin_right = Pt(pad_lr)
    cell.margin_top = Pt(pad_tb)
    cell.margin_bottom = Pt(pad_tb)
    tf = cell.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = align
    p.line_spacing = 1.08
    run = p.add_run()
    run.text = str(text or "")
    run.font.name = FONT_FAMILY
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = text_rgb
    _set_cell_borders(cell, top_hex=top_border_hex, bottom_hex=bottom_border_hex)


def _word_trim(text: str, max_chars: int) -> str:
    s = re.sub(r"\s+", " ", str(text or "")).strip()
    if len(s) <= max_chars:
        return s
    cut = s[:max_chars].rsplit(" ", 1)[0].rstrip(",;:-")
    return f"{cut}…" if cut else f"{s[:max_chars-1]}…"


def _chunk(items: list[Any], size: int) -> list[list[Any]]:
    if not items:
        return [[]]
    return [items[i : i + size] for i in range(0, len(items), size)]


# ---------------------------------------------------------------------------
# Styled Native PowerPoint Column Chart Helper
# ---------------------------------------------------------------------------

def _add_styled_bar_chart(slide, left, top, width, height, categories: list[str], values: list[float], series_name: str, brand_rgb: RGBColor, unit_fmt: str = "#,##0.0") -> None:
    chart_data = CategoryChartData()
    chart_data.categories = categories
    chart_data.add_series(series_name, values)
    frame = slide.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, left, top, width, height, chart_data)
    chart = frame.chart
    chart.has_legend = False
    chart.has_title = True
    chart.chart_title.text_frame.text = series_name
    for p in chart.chart_title.text_frame.paragraphs:
        for r in p.runs:
            r.font.name = FONT_FAMILY
            r.font.size = Pt(10.5)
            r.font.bold = True
            r.font.color.rgb = C_CHARCOAL

    plot = chart.plots[0]
    plot.gap_width = 90
    series = plot.series[0]
    series.format.fill.solid()
    series.format.fill.fore_color.rgb = brand_rgb
    series.format.line.fill.background()

    # Data labels
    plot.has_data_labels = True
    dl = plot.data_labels
    dl.show_value = True
    dl.position = XL_LABEL_POSITION.OUTSIDE_END
    dl.number_format = unit_fmt
    dl.font.name = FONT_FAMILY
    dl.font.size = Pt(8.5)
    dl.font.bold = True
    dl.font.color.rgb = C_CHARCOAL

    # Category axis
    cat_ax = chart.category_axis
    cat_ax.tick_labels.font.name = FONT_FAMILY
    cat_ax.tick_labels.font.size = Pt(8)
    cat_ax.tick_labels.font.color.rgb = C_MUTED
    cat_ax.format.line.color.rgb = C_BORDER
    cat_ax.has_major_gridlines = False

    # Value axis — subtle muted gridlines
    val_ax = chart.value_axis
    val_ax.tick_labels.font.name = FONT_FAMILY
    val_ax.tick_labels.font.size = Pt(8)
    val_ax.tick_labels.font.color.rgb = C_MUTED
    val_ax.format.line.fill.background()
    val_ax.has_major_gridlines = True
    val_ax.major_gridlines.format.line.color.rgb = RGBColor(235, 232, 226)
    val_ax.major_gridlines.format.line.width = Pt(0.5)

    # Remove chart outer border via XML
    c_spPr = chart._chartSpace.find(qn("c:spPr"))
    if c_spPr is None:
        c_spPr = OxmlElement("c:spPr")
        chart._chartSpace.append(c_spPr)
    ln = c_spPr.find(qn("a:ln"))
    if ln is not None:
        c_spPr.remove(ln)
    no_ln = OxmlElement("a:ln")
    no_ln.append(OxmlElement("a:noFill"))
    c_spPr.append(no_ln)


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

def analysis_to_pptx_bytes(
    project: ProjectRecord,
    analysis: RfpAnalysisResult,
    mode: str = "client",
    seller_profile: Any = None,
) -> bytes:
    """Generate a Warm Boutique Executive 16:9 PPTX proposal (Dual-Mode: 'client' | 'internal')."""
    is_internal = (mode or "client").strip().lower() == "internal"
    is_id = analysis.output_language != "en"
    curr = analysis.currency
    dur_lbl = _duration_label(analysis.contract_months, analysis.output_language)
    seller = (
        str(_prof_get(seller_profile, "company_name", "") or "").strip()
        or analysis.seller_company_name
        or "Enterprise Solution Team"
    )
    brand_hex = _brand_hex(seller_profile)
    br_t = parse_hex_rgb(brand_hex, (5, 150, 105))
    br_soft_t = tint_rgb(br_t, 0.90)
    br_dark_t = darken_rgb(br_t, 0.78)
    C_BRAND = RGBColor(*br_t)
    C_BRAND_SOFT = RGBColor(*br_soft_t)
    C_BRAND_DARK = RGBColor(*br_dark_t)
    logo_bytes = _decode_logo_bytes(str(_prof_get(seller_profile, "brand_logo_data_url", "") or ""))

    fin = _compute_commercials(analysis)
    fx = fin["fx_rate"]
    client_name = project.client_label or project.title
    slides_by_num = {s.slide_number: s for s in analysis.slides}
    classification = (
        ("INTERNAL · DEAL DESK CONFIDENTIAL" if not is_id else "INTERNAL · RAHASIA DEAL DESK")
        if is_internal
        else ("CONFIDENTIAL · CLIENT PROPOSAL" if not is_id else "RAHASIA · PROPOSAL KLIEN")
    )

    def _prose(txt: str) -> str:
        return txt if is_internal else _sanitize_client_prose(txt, analysis.llm_provider_used)

    prs = _load_presentation(seller_profile)
    blank = _get_blank_layout(prs)
    page_counter_shapes: list[Any] = []

    def _add_chrome(slide, title: str, subtitle: str) -> None:
        _set_bg(slide, C_IVORY)
        # Top subtle brand accent bar
        _add_rect(slide, Inches(0), Inches(0), Inches(13.333), Inches(0.08), C_BRAND, rounded=False)
        title_w = Inches(10.0) if logo_bytes else Inches(10.9)
        _add_text(slide, Inches(0.6), Inches(0.24), title_w, Inches(0.46), title, size=21, bold=True, color=C_CHARCOAL)
        if subtitle:
            _add_text(slide, Inches(0.6), Inches(0.70), Inches(11.3), Inches(0.32), _word_trim(subtitle, 165), size=10.5, color=C_MUTED)
        if logo_bytes:
            _add_logo(slide, logo_bytes, Inches(10.85), Inches(0.22), 1.15, 0.42)
        cnt_box = _add_text(slide, Inches(11.9), Inches(0.30), Inches(0.85), Inches(0.28), "", size=9.5, bold=True, color=C_MUTED, align=PP_ALIGN.RIGHT)
        page_counter_shapes.append(cnt_box)
        # Bottom footer rule + text
        _add_rect(slide, Inches(0.6), Inches(7.04), Inches(12.13), Inches(0.012), C_BORDER, rounded=False)
        _add_text(slide, Inches(0.6), Inches(7.10), Inches(8.8), Inches(0.26), f"{seller}  ·  {client_name}", size=8.5, color=C_MUTED)
        _add_text(slide, Inches(9.5), Inches(7.10), Inches(3.23), Inches(0.26), classification, size=8, bold=True, color=C_MUTED, align=PP_ALIGN.RIGHT)

    # =========================================================================
    # SLIDE 1: CHARCOAL EXECUTIVE COVER + 3 KPI TILES
    # =========================================================================
    s1 = prs.slides.add_slide(blank)
    _set_bg(s1, C_CHARCOAL)
    _add_rect(s1, Inches(0), Inches(0), Inches(0.18), Inches(7.5), C_BRAND, rounded=False)
    _add_logo(s1, logo_bytes, Inches(10.55), Inches(0.58), 2.1, 0.72)

    eyebrow_txt = f"{seller.upper()}  ·  {'PROPOSAL SOLUSI ENTERPRISE' if is_id else 'ENTERPRISE SOLUTION PROPOSAL'}"
    _add_text(s1, Inches(0.8), Inches(0.72), Inches(9.3), Inches(0.34), eyebrow_txt, size=10.5, bold=True, color=C_BRAND)

    s1_data = slides_by_num.get(1)
    _add_text(
        s1,
        Inches(0.8),
        Inches(1.45),
        Inches(11.4),
        Inches(1.55),
        s1_data.title if s1_data else project.title,
        size=32,
        bold=True,
        color=C_WHITE,
        line_spacing=1.12,
    )
    sub_text = _prose(s1_data.subtitle) if (s1_data and s1_data.subtitle) else (f"{'Untuk' if is_id else 'Prepared for'} {client_name} · {analysis.detected_industry}")
    _add_text(s1, Inches(0.8), Inches(3.15), Inches(10.8), Inches(0.75), sub_text, size=14.5, color=C_SOFT_DARK)
    _add_rect(s1, Inches(0.8), Inches(4.05), Inches(2.2), Inches(0.05), C_BRAND, rounded=False)

    comply_cnt = sum(1 for c in analysis.compliance_matrix if c.status == "Comply")
    total_comp = max(1, len(analysis.compliance_matrix))
    if is_internal:
        kpis = [
            (f"NET CONTRACT ({dur_lbl.upper()})", _fmt_exact_money(fin["net_tco"], curr, fx), C_BRAND),
            ("BID READINESS SCORE", f"{analysis.bid_readiness_score}/100 · {analysis.bid_recommendation}", RGBColor(96, 165, 250)),
            ("BLENDED GROSS MARGIN", f"{analysis.blended_margin_pct:.1f}% ({analysis.margin_guardrail_status})", RGBColor(251, 191, 36) if analysis.blended_margin_pct < 30 else C_BRAND),
        ]
    else:
        kpis = [
            (f"{'GRAND TOTAL (+PPN)' if is_id else 'GRAND TOTAL (INCL. VAT)'}", _fmt_exact_money(fin["grand_total"], curr, fx), C_BRAND),
            (f"{'NILAI KONTRAK NETO' if is_id else 'NET CONTRACT VALUE'} ({dur_lbl.upper()})", _fmt_exact_money(fin["net_tco"], curr, fx), C_WHITE),
            (f"{'KEPATUHAN SYARAT WAJIB' if is_id else 'MANDATORY COMPLIANCE'}", f"{comply_cnt} / {total_comp} Comply", RGBColor(167, 243, 208)),
        ]
    for i, (lbl, val, clr) in enumerate(kpis):
        x = Inches(0.8 + i * 3.98)
        _add_rect(s1, x, Inches(4.58), Inches(3.75), Inches(1.52), C_CHARCOAL_2, RGBColor(63, 63, 70), rounded=True, radius=0.05)
        _add_text(s1, x + Inches(0.24), Inches(4.82), Inches(3.3), Inches(0.28), lbl, size=8.8, bold=True, color=RGBColor(161, 161, 170))
        _add_text(s1, x + Inches(0.24), Inches(5.18), Inches(3.3), Inches(0.65), val, size=18.5 if len(val) < 22 else 15.5, bold=True, color=clr)

    _add_text(s1, Inches(0.8), Inches(6.78), Inches(8.0), Inches(0.3), f"v{analysis.version}.0  ·  {'Masa Berlaku 30 Hari' if is_id else 'Valid 30 Days'}  ·  {curr}", size=9.5, color=RGBColor(161, 161, 170))
    _add_text(s1, Inches(8.9), Inches(6.78), Inches(3.6), Inches(0.3), classification, size=8.5, bold=True, color=RGBColor(161, 161, 170), align=PP_ALIGN.RIGHT)

    # =========================================================================
    # SLIDE 2: EXECUTIVE SUMMARY & SCOPE
    # =========================================================================
    s2 = prs.slides.add_slide(blank)
    _add_chrome(
        s2,
        "Ringkasan Eksekutif & Ruang Lingkup" if is_id else "Executive Summary & Scope",
        _prose(analysis.client_profile_summary) or f"{client_name} · {analysis.detected_industry}",
    )
    _add_rect(s2, Inches(0.6), Inches(1.22), Inches(12.13), Inches(1.72), C_PAPER, C_BORDER, rounded=True)
    _add_rect(s2, Inches(0.6), Inches(1.22), Inches(0.08), Inches(1.72), C_BRAND, rounded=False)
    _add_text(s2, Inches(0.9), Inches(1.38), Inches(11.6), Inches(0.24), "RINGKASAN EKSEKUTIF" if is_id else "EXECUTIVE SUMMARY", size=9.5, bold=True, color=C_BRAND_DARK)
    _add_text(s2, Inches(0.9), Inches(1.66), Inches(11.55), Inches(1.12), _prose(analysis.executive_summary), size=11.5, color=C_INK, line_spacing=1.24)

    for idx, req in enumerate(analysis.requirements[:4]):
        col = idx % 2
        row = idx // 2
        x = Inches(0.6 + col * 6.18)
        y = Inches(3.20 + row * 1.82)
        _add_rect(s2, x, y, Inches(5.95), Inches(1.62), C_PAPER, C_BORDER, rounded=True)
        p_color = C_ROSE if "Gugur" in req.priority else C_BRAND_DARK
        _add_text(s2, x + Inches(0.22), y + Inches(0.18), Inches(5.5), Inches(0.26), f"{req.req_id}  ·  {req.domain}  [{req.priority}]", size=9.5, bold=True, color=p_color)
        _add_text(s2, x + Inches(0.22), y + Inches(0.48), Inches(5.5), Inches(0.98), _prose(req.summary), size=10.5, color=C_INK, line_spacing=1.18)

    # =========================================================================
    # SLIDE 3(+): NATIVE POWERPOINT TABLE — COMPLIANCE MATRIX (AUTO-PAGINATED!)
    # =========================================================================
    comp_chunks = _chunk(analysis.compliance_matrix, 7)
    for page_i, grp in enumerate(comp_chunks, start=1):
        sc = prs.slides.add_slide(blank)
        suffix = f" ({page_i}/{len(comp_chunks)})" if len(comp_chunks) > 1 else ""
        _add_chrome(
            sc,
            ("Matriks Kepatuhan Syarat Wajib" if is_id else "Mandatory Compliance Matrix") + suffix,
            "Evaluasi klausul kritis terhadap kapabilitas & bukti dokumentasi" if is_id else "Clause-by-clause evaluation against delivery capability & evidence",
        )
        rows = 1 + len(grp)
        tbl_h = min(5.45, 0.48 + len(grp) * 0.68)
        shape = sc.shapes.add_table(rows, 5, Inches(0.6), Inches(1.25), Inches(12.13), Inches(tbl_h))
        tbl = shape.table
        _clear_table_style(tbl)
        col_widths = [0.95, 1.85, 4.73, 1.15, 3.45]
        for ci, cw in enumerate(col_widths):
            tbl.columns[ci].width = Inches(cw)

        headers = ["ID", "Level", "Persyaratan KAK/TOR" if is_id else "Requirement Clause", "Status", "Bukti / Mitigasi" if is_id else "Evidence / Mitigation"]
        for ci, h in enumerate(headers):
            _style_cell(tbl.cell(0, ci), h, C_CHARCOAL, C_WHITE, size=9.2, bold=True, bottom_border_hex=brand_hex)

        for ri, c in enumerate(grp, start=1):
            bg = C_PAPER if ri % 2 == 1 else C_ZEBRA
            st_col = C_EMERALD_TXT if c.status == "Comply" else (C_AMBER if c.status == "Partial" else C_ROSE)
            _style_cell(tbl.cell(ri, 0), c.clause_id, bg, C_CHARCOAL, size=8.6, bold=True)
            _style_cell(tbl.cell(ri, 1), c.mandatory_level, bg, C_MUTED, size=8.3)
            _style_cell(tbl.cell(ri, 2), _prose(c.requirement), bg, C_INK, size=8.6)
            _style_cell(tbl.cell(ri, 3), c.status.upper(), bg, st_col, size=8.6, bold=True, align=PP_ALIGN.CENTER)
            _style_cell(tbl.cell(ri, 4), _prose(c.evidence_source or c.mitigation_note), bg, C_MUTED, size=8.3)

    # =========================================================================
    # SLIDE 4: ARCHITECTURE DIAGRAM PNG + ADRs (NO SKU COST CARDS!)
    # =========================================================================
    s_arch = prs.slides.add_slide(blank)
    _add_chrome(
        s_arch,
        "Rancangan Arsitektur Solusi & Keputusan Teknis" if is_id else "Solution Architecture & Technical Decisions",
        _prose(analysis.architecture_overview),
    )
    diag_bytes = render_architecture_diagram_png(
        analysis.mermaid_diagram or "",
        title=f"{client_name} — {'Arsitektur Solusi' if is_id else 'Solution Architecture'}",
        brand_hex=brand_hex,
        width=1600,
        height=760,
    )
    # Place crisp diagram container on top (aspect ratio 1600:760 -> max width 12.0 in x 4.05 in)
    diag_h = 3.92
    diag_w = diag_h * (1600.0 / 760.0)
    diag_left = (13.333 - diag_w) / 2
    _add_rect(s_arch, Inches(0.6), Inches(1.16), Inches(12.13), Inches(4.12), C_PAPER, C_BORDER, rounded=True, radius=0.02)
    s_arch.shapes.add_picture(io.BytesIO(diag_bytes), Inches(diag_left), Inches(1.26), width=Inches(diag_w), height=Inches(diag_h))

    adrs = analysis.architecture_decisions[:3]
    if adrs:
        card_w = (12.13 - 0.25 * (len(adrs) - 1)) / len(adrs)
        for idx, adr in enumerate(adrs):
            x = Inches(0.6 + idx * (card_w + 0.25))
            _add_rect(s_arch, x, Inches(5.46), Inches(card_w), Inches(1.40), C_PAPER, C_BORDER, rounded=True, radius=0.04)
            _add_rect(s_arch, x, Inches(5.46), Inches(card_w), Inches(0.05), C_BRAND, rounded=False)
            _add_text(s_arch, x + Inches(0.18), Inches(5.58), Inches(card_w - 0.36), Inches(0.28), f"{adr.adr_id} · {adr.title}", size=9.5, bold=True, color=C_CHARCOAL)
            _add_text(s_arch, x + Inches(0.18), Inches(5.88), Inches(card_w - 0.36), Inches(0.88), _prose(adr.decision), size=8.6, color=C_MUTED, line_spacing=1.14)

    # =========================================================================
    # SLIDE 5(+): NATIVE BOQ TABLE (AUTO-PAGINATED >7 ROWS!) + NATIVE CHART
    # =========================================================================
    boq_chunks = _chunk(analysis.boq_items, 7)
    for page_i, grp in enumerate(boq_chunks, start=1):
        sb = prs.slides.add_slide(blank)
        is_last = page_i == len(boq_chunks)
        suffix = f" ({page_i}/{len(boq_chunks)})" if len(boq_chunks) > 1 else ""
        _add_chrome(
            sb,
            (f"Struktur Komersial BoQ ({dur_lbl})" if is_id else f"Commercial BoQ Structure ({dur_lbl})") + suffix,
            f"OTC {_fmt_exact_money(fin['gross_otc'], curr, fx)}  ·  MRC {_fmt_exact_money(fin['gross_mrc'], curr, fx)}/{'bln' if is_id else 'mo'}  ·  {'Diskon' if is_id else 'Discount'} {fin['disc_pct']:.1f}%",
        )

        # Native PowerPoint table on full width (or left 8.0" on last page with styled chart on right)
        use_chart = is_last and len(analysis.boq_items) > 0
        tbl_w = 7.95 if use_chart else 12.13
        n_cols = (6 if is_internal else 5) if not use_chart else 5
        extra_tot_rows = 3 if (is_last and not use_chart) else (2 if is_last else 0)
        shape = sb.shapes.add_table(1 + len(grp) + extra_tot_rows, n_cols, Inches(0.6), Inches(1.25), Inches(tbl_w), Inches(min(5.2, 0.45 + (len(grp) + extra_tot_rows) * 0.56)))
        tbl = shape.table
        _clear_table_style(tbl)

        if use_chart:
            cw_list = [1.05, 2.75, 0.90, 1.50, 1.75]
            hdrs = ["SKU", "Solusi" if is_id else "Solution", "Qty", "MRC/bln" if is_id else "MRC/mo", "Total"]
        elif is_internal:
            cw_list = [1.35, 3.88, 1.05, 1.95, 2.05, 1.85]
            hdrs = ["SKU / Source", "Solusi & Asumsi" if is_id else "Solution & Sizing", "Qty", "Unit OTC", "Line Total", "Margin %"]
        else:
            cw_list = [1.35, 4.38, 1.10, 2.40, 2.90]
            hdrs = ["SKU", "Solusi & Asumsi" if is_id else "Solution & Sizing", "Qty", "Unit MRC/bln" if is_id else "Unit MRC/mo", "Total Kontrak" if is_id else "Line Total"]

        for ci, cw in enumerate(cw_list):
            tbl.columns[ci].width = Inches(cw)
        for ci, h in enumerate(hdrs):
            al = PP_ALIGN.RIGHT if ci >= 2 else PP_ALIGN.LEFT
            _style_cell(tbl.cell(0, ci), h, C_BRAND, C_WHITE, size=8.4, bold=True, align=al, bottom_border_hex=brand_hex)

        for ri, b in enumerate(grp, start=1):
            bg = C_PAPER if ri % 2 == 1 else C_ZEBRA
            if use_chart:
                _style_cell(tbl.cell(ri, 0), b.matched_sku, bg, C_CHARCOAL, size=7.6, bold=True)
                _style_cell(tbl.cell(ri, 1), b.solution_name, bg, C_INK, size=7.9)
                _style_cell(tbl.cell(ri, 2), f"{b.unit_count:g}", bg, C_MUTED, size=7.9, align=PP_ALIGN.RIGHT)
                _style_cell(tbl.cell(ri, 3), _fmt_exact_money(b.unit_monthly_idr, curr, fx), bg, C_INK, size=7.3, align=PP_ALIGN.RIGHT)
                _style_cell(tbl.cell(ri, 4), _fmt_exact_money(b.line_total_idr, curr, fx), bg, C_CHARCOAL, size=7.5, bold=True, align=PP_ALIGN.RIGHT)
            elif is_internal:
                _style_cell(tbl.cell(ri, 0), f"{b.matched_sku}\n{b.pricing_source}", bg, C_CHARCOAL, size=7.8, bold=True)
                _style_cell(tbl.cell(ri, 1), b.solution_name, bg, C_INK, size=8.3)
                _style_cell(tbl.cell(ri, 2), f"{b.unit_count:g} {b.unit_label}", bg, C_MUTED, size=7.9, align=PP_ALIGN.RIGHT)
                _style_cell(tbl.cell(ri, 3), _fmt_exact_money(b.unit_otc_idr, curr, fx), bg, C_INK, size=7.9, align=PP_ALIGN.RIGHT)
                _style_cell(tbl.cell(ri, 4), _fmt_exact_money(b.line_total_idr, curr, fx), bg, C_CHARCOAL, size=8.1, bold=True, align=PP_ALIGN.RIGHT)
                _style_cell(tbl.cell(ri, 5), f"{b.gross_margin_pct:.1f}%", bg, C_EMERALD_TXT if b.gross_margin_pct >= 30 else C_AMBER, size=8.2, bold=True, align=PP_ALIGN.RIGHT)
            else:
                _style_cell(tbl.cell(ri, 0), b.matched_sku, bg, C_CHARCOAL, size=8.0, bold=True)
                _style_cell(tbl.cell(ri, 1), f"{b.solution_name}", bg, C_INK, size=8.4)
                _style_cell(tbl.cell(ri, 2), f"{b.unit_count:g} {b.unit_label}", bg, C_MUTED, size=8.0, align=PP_ALIGN.RIGHT)
                _style_cell(tbl.cell(ri, 3), _fmt_exact_money(b.unit_monthly_idr, curr, fx), bg, C_INK, size=8.0, align=PP_ALIGN.RIGHT)
                _style_cell(tbl.cell(ri, 4), _fmt_exact_money(b.line_total_idr, curr, fx), bg, C_CHARCOAL, size=8.2, bold=True, align=PP_ALIGN.RIGHT)

        if is_last:
            r_base = 1 + len(grp)
            if use_chart:
                # Net + PPN rows
                tot_rows = [
                    ("Net (DPP)" if is_id else "Net Excl. VAT", _fmt_exact_money(fin["net_tco"], curr, fx), C_IVORY, C_CHARCOAL),
                    (f"PPN {fin['ppn_pct']:.0f}% / Total", _fmt_exact_money(fin["grand_total"], curr, fx), C_BRAND_SOFT, C_BRAND_DARK),
                ]
                for ti, (lbl, val, bg, tc) in enumerate(tot_rows):
                    tbl.cell(r_base + ti, 0).merge(tbl.cell(r_base + ti, 3))
                    _style_cell(tbl.cell(r_base + ti, 0), lbl, bg, tc, size=8.2, bold=True, align=PP_ALIGN.RIGHT)
                    _style_cell(tbl.cell(r_base + ti, 4), val, bg, tc, size=8.0, bold=True, align=PP_ALIGN.RIGHT)
            else:
                tot_rows = [
                    ("Subtotal (Gross)" if not is_id else "Subtotal (Bruto)", _fmt_exact_money(fin["gross_tco"], curr, fx), C_IVORY, C_CHARCOAL),
                    (f"Net (DPP, {'Disk.' if is_id else 'Disc.'} {fin['disc_pct']:.1f}%)", _fmt_exact_money(fin["net_tco"], curr, fx), C_IVORY, C_CHARCOAL),
                    (f"Grand Total (+PPN {fin['ppn_pct']:.0f}%)", _fmt_exact_money(fin["grand_total"], curr, fx), C_BRAND_SOFT, C_BRAND_DARK),
                ]
                for ti, (lbl, val, bg, tc) in enumerate(tot_rows):
                    merge_end = 3 if not is_internal else 3
                    tbl.cell(r_base + ti, 0).merge(tbl.cell(r_base + ti, merge_end))
                    _style_cell(tbl.cell(r_base + ti, 0), lbl, bg, tc, size=8.5, bold=True, align=PP_ALIGN.RIGHT)
                    _style_cell(tbl.cell(r_base + ti, 4), val, bg, tc, size=8.5, bold=True, align=PP_ALIGN.RIGHT)
                    if is_internal:
                        mg_txt = f"{analysis.blended_margin_pct:.1f}%" if ti == 1 else ""
                        _style_cell(tbl.cell(r_base + ti, 5), mg_txt, bg, tc, size=8.5, bold=True, align=PP_ALIGN.RIGHT)

        if use_chart:
            # Right side: Styled Native Column Chart + Grand Total KPI Card
            top_items = analysis.boq_items[:6]
            cats = [_word_trim(b.solution_name, 16) for b in top_items]
            if curr == "IDR":
                vals = [round(b.line_total_idr / 1e9, 2) for b in top_items]
                s_name = "Nilai Kontrak (Miliar IDR)" if is_id else "Contract Value (Billion IDR)"
                u_fmt = "0.00"
            else:
                vals = [round((b.line_total_idr / fx) / 1e3, 1) for b in top_items]
                s_name = "Contract Value (K USD)"
                u_fmt = "#,##0.0"
            _add_rect(sb, Inches(8.78), Inches(1.25), Inches(3.95), Inches(4.02), C_PAPER, C_BORDER, rounded=True)
            _add_styled_bar_chart(sb, Inches(8.90), Inches(1.38), Inches(3.72), Inches(3.75), cats, vals, s_name, C_BRAND, u_fmt)

            _add_rect(sb, Inches(8.78), Inches(5.48), Inches(3.95), Inches(1.32), C_CHARCOAL, rounded=True)
            _add_rect(sb, Inches(8.78), Inches(5.48), Inches(0.08), Inches(1.32), C_BRAND, rounded=False)
            _add_text(
                sb,
                Inches(9.04),
                Inches(5.66),
                Inches(3.45),
                Inches(0.28),
                f"GRAND TOTAL (+PPN {fin['ppn_pct']:.0f}%)",
                size=8.6,
                bold=True,
                color=RGBColor(161, 161, 170),
            )
            _add_text(
                sb,
                Inches(9.04),
                Inches(5.96),
                Inches(3.48),
                Inches(0.48),
                _fmt_exact_money(fin["grand_total"], curr, fx),
                size=16.5,
                bold=True,
                color=C_BRAND,
            )
            sub_k = (
                f"DPP: {_fmt_exact_money(fin['net_tco'], curr, fx)}"
                if not is_internal
                else f"GM: {analysis.blended_margin_pct:.1f}% · {analysis.margin_guardrail_status}"
            )
            _add_text(sb, Inches(9.04), Inches(6.44), Inches(3.48), Inches(0.26), sub_k, size=8.5, color=C_SOFT_DARK)

    # =========================================================================
    # SLIDE 6: AANWIJZING CLARIFICATIONS & RISK REGISTER
    # =========================================================================
    s_awz = prs.slides.add_slide(blank)
    _add_chrome(
        s_awz,
        "Klarifikasi Aanwijzing & Mitigasi Risiko" if is_id else "Aanwijzing Clarifications & Risk Register",
        "Pertanyaan prioritas untuk mengunci kepastian teknis, SLA & kepatuhan sebelum penawaran final" if is_id else "Priority pre-bid clarifications to lock technical, SLA & compliance certainty",
    )
    q_list = analysis.aanwijzing_questions[:4]
    for idx, q in enumerate(q_list):
        y = Inches(1.25 + idx * 1.38)
        _add_rect(s_awz, Inches(0.6), y, Inches(7.55), Inches(1.26), C_PAPER, C_BORDER, rounded=True)
        sc = C_ROSE if q.severity == "High" else C_AMBER
        _add_text(s_awz, Inches(0.82), y + Inches(0.11), Inches(7.1), Inches(0.24), f"{q.q_id}  ·  {q.topic}  [{q.severity}]", size=9.6, bold=True, color=sc)
        _add_text(s_awz, Inches(0.82), y + Inches(0.36), Inches(7.1), Inches(0.48), _prose(q.question_text), size=8.9, color=C_CHARCOAL, line_spacing=1.12)
        _add_text(s_awz, Inches(0.82), y + Inches(0.88), Inches(7.1), Inches(0.28), f"{'Asumsi' if is_id else 'Default'}: {_prose(q.default_assumption)}", size=8.0, color=C_MUTED)

    _add_rect(s_awz, Inches(8.38), Inches(1.25), Inches(4.35), Inches(5.42), C_PAPER, C_BORDER, rounded=True)
    _add_rect(s_awz, Inches(8.38), Inches(1.25), Inches(4.35), Inches(0.06), C_BRAND, rounded=False)
    _add_text(s_awz, Inches(8.62), Inches(1.44), Inches(3.9), Inches(0.28), "RISIKO UTAMA & MITIGASI" if is_id else "TOP RISKS & MITIGATION", size=9.5, bold=True, color=C_CHARCOAL)
    for idx, r in enumerate(analysis.risk_register[:4]):
        ry = Inches(1.86 + idx * 1.18)
        _add_text(s_awz, Inches(8.62), ry, Inches(3.88), Inches(0.24), f"{r.risk_id} · {r.category} ({r.severity})", size=8.8, bold=True, color=C_ROSE if r.severity == "High" else C_AMBER)
        _add_text(s_awz, Inches(8.62), ry + Inches(0.24), Inches(3.88), Inches(0.42), _prose(r.description), size=8.2, color=C_INK, line_spacing=1.1)
        _add_text(s_awz, Inches(8.62), ry + Inches(0.70), Inches(3.88), Inches(0.36), f"{'Mitigasi' if is_id else 'Mitigation'}: {_prose(r.mitigation)}", size=7.9, color=C_EMERALD_TXT, line_spacing=1.08)

    # =========================================================================
    # SLIDE 7: IMPLEMENTATION PLAN
    # =========================================================================
    s_imp = prs.slides.add_slide(blank)
    _add_chrome(
        s_imp,
        "Rencana Implementasi & Transisi Layanan" if is_id else "Implementation Plan & Transition Governance",
        "Tahapan eksekusi terukur dari survei awal, UAT paralel, hingga operasional 24x7" if is_id else "Structured rollout from discovery and parallel UAT through 24x7 operations",
    )
    phases = analysis.implementation_plan[:3]
    if phases:
        pw = (12.13 - 0.30 * (len(phases) - 1)) / len(phases)
        for idx, p in enumerate(phases):
            x = Inches(0.6 + idx * (pw + 0.30))
            _add_rect(s_imp, x, Inches(1.58), Inches(pw), Inches(4.85), C_PAPER, C_BORDER, rounded=True)
            _add_rect(s_imp, x, Inches(1.58), Inches(pw), Inches(0.08), C_BRAND, rounded=False)
            _add_rect(s_imp, x + Inches(0.26), Inches(1.92), Inches(1.55), Inches(0.38), C_BRAND_SOFT, rounded=True, radius=0.18)
            _add_text(s_imp, x + Inches(0.26), Inches(1.98), Inches(1.55), Inches(0.26), p.phase, size=9.5, bold=True, color=C_BRAND_DARK, align=PP_ALIGN.CENTER)
            _add_text(s_imp, x + Inches(0.26), Inches(2.50), Inches(pw - 0.52), Inches(0.85), p.milestone, size=14, bold=True, color=C_CHARCOAL)
            _add_text(s_imp, x + Inches(0.26), Inches(3.32), Inches(pw - 0.52), Inches(0.30), f"Owner: {p.owner}", size=9.5, bold=True, color=C_MUTED)
            _add_text(s_imp, x + Inches(0.26), Inches(3.78), Inches(pw - 0.52), Inches(1.30), f"Deliverable:\n{_prose(p.deliverable)}", size=10, color=C_INK, line_spacing=1.2)
            _add_rect(s_imp, x + Inches(0.26), Inches(5.26), Inches(pw - 0.52), Inches(0.015), C_BORDER, rounded=False)
            _add_text(s_imp, x + Inches(0.26), Inches(5.40), Inches(pw - 0.52), Inches(0.82), f"{'Target KPI' if is_id else 'Success KPI'}:\n{_prose(p.success_kpi)}", size=9.6, bold=True, color=C_BRAND_DARK, line_spacing=1.18)

    # =========================================================================
    # OPTIONAL INTERNAL SLIDE: DEAL DESK & THREE-PERSONA CRITIQUE
    # =========================================================================
    if is_internal:
        si = prs.slides.add_slide(blank)
        _add_chrome(si, "Internal Deal Desk & Three-Persona Critique", f"LLM Provider: {analysis.llm_provider_used}  ·  Execution Mode: {analysis.execution_mode}")
        dm = [
            ("BID READINESS", f"{analysis.bid_readiness_score}/100 ({analysis.bid_recommendation})"),
            ("TOTAL COGS", _fmt_exact_money(fin["total_cogs"], curr, fx)),
            ("BLENDED MARGIN", f"{analysis.blended_margin_pct:.1f}%"),
            ("GUARDRAIL STATUS", analysis.margin_guardrail_status),
        ]
        for idx, (lbl, val) in enumerate(dm):
            x = Inches(0.6 + idx * 3.08)
            _add_rect(si, x, Inches(1.28), Inches(2.90), Inches(1.18), C_PAPER, C_BORDER, rounded=True)
            _add_rect(si, x, Inches(1.28), Inches(2.90), Inches(0.06), C_AMBER, rounded=False)
            _add_text(si, x + Inches(0.20), Inches(1.48), Inches(2.5), Inches(0.24), lbl, size=8.5, bold=True, color=C_MUTED)
            _add_text(si, x + Inches(0.20), Inches(1.78), Inches(2.5), Inches(0.46), val, size=14, bold=True, color=C_CHARCOAL)

        crit = analysis.three_persona_critique or {}
        if isinstance(crit, dict) and crit:
            items = list(crit.items())[:3]
            cw = (12.13 - 0.30 * (len(items) - 1)) / len(items)
            for idx, (k, v) in enumerate(items):
                x = Inches(0.6 + idx * (cw + 0.30))
                _add_rect(si, x, Inches(2.80), Inches(cw), Inches(3.80), C_PAPER, C_BORDER, rounded=True)
                _add_text(si, x + Inches(0.22), Inches(3.00), Inches(cw - 0.44), Inches(0.32), str(k).replace("_", " ").upper(), size=10, bold=True, color=C_AMBER)
                _add_text(si, x + Inches(0.22), Inches(3.40), Inches(cw - 0.44), Inches(2.95), str(v), size=9.6, color=C_INK, line_spacing=1.22)

    # =========================================================================
    # FINAL SLIDE: NEXT STEPS & COMMITMENT
    # =========================================================================
    sn = prs.slides.add_slide(blank)
    _set_bg(sn, C_CHARCOAL)
    _add_rect(sn, Inches(0), Inches(0), Inches(0.18), Inches(7.5), C_BRAND, rounded=False)
    _add_text(sn, Inches(0.8), Inches(0.85), Inches(10.5), Inches(0.32), "LANGKAH SELANJUTNYA & KOMITMEN LAYANAN" if is_id else "NEXT STEPS & DELIVERY COMMITMENT", size=10.5, bold=True, color=C_BRAND)
    _add_text(
        sn,
        Inches(0.8),
        Inches(1.32),
        Inches(11.4),
        Inches(0.95),
        (f"Siap Mendukung Transformasi {client_name}" if is_id else f"Ready to Deliver for {client_name}"),
        size=28,
        bold=True,
        color=C_WHITE,
    )
    default_steps = (
        [
            "Konfirmasi hasil klarifikasi Aanwijzing & finalisasi asumsi teknis bersama panitia.",
            "Validasi kesiapan lokasi, integrasi sistem eksisting & jadwal survei lapangan.",
            "Penyelarasan dokumen komersial final, masa berlaku 30 hari & draft SLA kontrak.",
            "Kick-off proyek & aktivasi tim implementasi 24x7 pasca penandatanganan PO/SPK.",
        ]
        if is_id
        else [
            "Confirm Aanwijzing clarification responses and lock final technical assumptions.",
            "Validate site readiness, integration touchpoints, and field survey schedule.",
            "Finalize commercial schedule (30-day validity) and contract SLA annex.",
            "Initiate project kick-off and 24x7 delivery team mobilization upon PO award.",
        ]
    )
    s8_bullets = [_prose(b) for b in (slides_by_num[8].bullets if 8 in slides_by_num and slides_by_num[8].bullets else default_steps)]
    for idx, b in enumerate(s8_bullets[:4]):
        y = Inches(2.68 + idx * 0.94)
        _add_rect(sn, Inches(0.8), y, Inches(11.5), Inches(0.76), C_CHARCOAL_2, RGBColor(63, 63, 70), rounded=True, radius=0.06)
        _add_text(sn, Inches(1.06), y + Inches(0.20), Inches(0.45), Inches(0.35), f"0{idx+1}", size=12, bold=True, color=C_BRAND)
        _add_text(sn, Inches(1.56), y + Inches(0.18), Inches(10.5), Inches(0.40), b, size=12, color=C_WHITE)

    foot_meta = (
        f"{seller}  ·  Bid Recommendation: {analysis.bid_recommendation} ({analysis.bid_readiness_score}/100)"
        if is_internal
        else f"{seller}  ·  {'Masa Berlaku Penawaran: 30 Hari Kalender' if is_id else 'Proposal Validity: 30 Calendar Days'}  ·  {classification}"
    )
    _add_text(sn, Inches(0.8), Inches(6.62), Inches(11.5), Inches(0.32), foot_meta, size=10, color=RGBColor(161, 161, 170))

    # Populate accurate dynamic page numbers across all content slides
    total_slides = len(prs.slides)
    for slide_idx, slide in enumerate(prs.slides, start=1):
        for box in page_counter_shapes:
            if box in slide.shapes:
                box.text_frame.paragraphs[0].runs[0].text = f"{slide_idx} / {total_slides}"

    buf = io.BytesIO()
    prs.save(buf)
    return buf.getvalue()
