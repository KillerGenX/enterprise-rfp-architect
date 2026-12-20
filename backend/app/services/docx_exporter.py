"""100% Native Editable Microsoft Word (.docx) Proposal Exporter (v6.0).

Supports Dual-Mode output:
- mode="client": Strictly client-safe (zero internal margin/COGS/guardrail/readiness/AI metadata).
- mode="internal": Deal Desk edition including margin, COGS, guardrail, readiness, and 3-persona critique.
"""

from __future__ import annotations

import datetime as dt
import io
from typing import Any

from docx import Document
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Cm, Pt, RGBColor
from PIL import Image as PILImage

from app.schemas.rfp import ProjectRecord, RfpAnalysisResult
from app.services.diagram_renderer import parse_hex_rgb, render_architecture_diagram_png, tint_rgb
from app.services.pdf_exporter import (
    _brand_hex,
    _compute_commercials,
    _decode_logo_bytes,
    _fmt_exact_money,
    _prof_get,
    _rgb_to_hex,
    _sanitize_client_prose,
)
from app.services.rfp_pipeline import _duration_label


# ---------------------------------------------------------------------------
# OpenXML Styling Helpers
# ---------------------------------------------------------------------------

def _hex_clean(h: str) -> str:
    return (h or "059669").strip().lstrip("#").upper()


def _set_cell_shading(cell, hex_color: str) -> None:
    tcPr = cell._tc.get_or_add_tcPr()
    for child in list(tcPr):
        if child.tag == qn("w:shd"):
            tcPr.remove(child)
    shd = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{_hex_clean(hex_color)}"/>')
    tcPr.append(shd)


def _set_cell_margins(cell, top: int = 80, bottom: int = 80, left: int = 110, right: int = 110) -> None:
    tcPr = cell._tc.get_or_add_tcPr()
    for child in list(tcPr):
        if child.tag == qn("w:tcMar"):
            tcPr.remove(child)
    tcMar = OxmlElement("w:tcMar")
    for side, val in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        node = OxmlElement(f"w:{side}")
        node.set(qn("w:w"), str(val))
        node.set(qn("w:type"), "dxa")
        tcMar.append(node)
    tcPr.append(tcMar)


def _set_table_borders(table, border_hex: str = "D6D3CD", outer_sz: str = "6", inner_sz: str = "4") -> None:
    tblPr = table._tbl.tblPr
    for child in list(tblPr):
        if child.tag == qn("w:tblBorders"):
            tblPr.remove(child)
    color = _hex_clean(border_hex)
    xml = (
        f'<w:tblBorders {nsdecls("w")}>'
        f'<w:top w:val="single" w:sz="{outer_sz}" w:space="0" w:color="{color}"/>'
        f'<w:left w:val="single" w:sz="{outer_sz}" w:space="0" w:color="{color}"/>'
        f'<w:bottom w:val="single" w:sz="{outer_sz}" w:space="0" w:color="{color}"/>'
        f'<w:right w:val="single" w:sz="{outer_sz}" w:space="0" w:color="{color}"/>'
        f'<w:insideH w:val="single" w:sz="{inner_sz}" w:space="0" w:color="{color}"/>'
        f'<w:insideV w:val="single" w:sz="{inner_sz}" w:space="0" w:color="{color}"/>'
        f'</w:tblBorders>'
    )
    tblPr.append(parse_xml(xml))


def _set_row_header_repeat(row) -> None:
    trPr = row._tr.get_or_add_trPr()
    trPr.append(OxmlElement("w:tblHeader"))
    trPr.append(OxmlElement("w:cantSplit"))


def _set_row_cant_split(row) -> None:
    trPr = row._tr.get_or_add_trPr()
    trPr.append(OxmlElement("w:cantSplit"))


def _set_col_widths(table, widths_cm: list[float]) -> None:
    table.autofit = False
    tblPr = table._tbl.tblPr
    tblLayout = OxmlElement("w:tblLayout")
    tblLayout.set(qn("w:type"), "fixed")
    tblPr.append(tblLayout)

    total_dxa = int(round(sum(widths_cm) * 566.929))
    tblW = OxmlElement("w:tblW")
    tblW.set(qn("w:w"), str(total_dxa))
    tblW.set(qn("w:type"), "dxa")
    for child in list(tblPr):
        if child.tag == qn("w:tblW"):
            tblPr.remove(child)
    tblPr.append(tblW)

    # Set tblGrid
    tblGrid = table._tbl.tblGrid
    if tblGrid is not None:
        for child in list(tblGrid):
            tblGrid.remove(child)
        for w_cm in widths_cm:
            gc = OxmlElement("w:gridCol")
            gc.set(qn("w:w"), str(int(round(w_cm * 566.929))))
            tblGrid.append(gc)

    for row in table.rows:
        for i, w_cm in enumerate(widths_cm):
            if i < len(row.cells):
                cell = row.cells[i]
                cell.width = Cm(w_cm)
                tcPr = cell._tc.get_or_add_tcPr()
                for child in list(tcPr):
                    if child.tag == qn("w:tcW"):
                        tcPr.remove(child)
                tcW = OxmlElement("w:tcW")
                tcW.set(qn("w:w"), str(int(round(w_cm * 566.929))))
                tcW.set(qn("w:type"), "dxa")
                tcPr.append(tcW)


def _add_page_field(paragraph, field_name: str, font_size: float = 8.0, color: RGBColor | None = None) -> None:
    run = paragraph.add_run()
    run.font.name = "Calibri"
    run.font.size = Pt(font_size)
    if color:
        run.font.color.rgb = color
    fldChar1 = parse_xml(f'<w:fldChar {nsdecls("w")} w:fldCharType="begin"/>')
    instrText = parse_xml(f'<w:instrText {nsdecls("w")} xml:space="preserve"> {field_name} </w:instrText>')
    fldChar2 = parse_xml(f'<w:fldChar {nsdecls("w")} w:fldCharType="separate"/>')
    fldChar3 = parse_xml(f'<w:fldChar {nsdecls("w")} w:fldCharType="end"/>')
    run._r.extend([fldChar1, instrText, fldChar2, fldChar3])


def _set_para_bottom_border(para, hex_color: str, sz: str = "12") -> None:
    pPr = para._p.get_or_add_pPr()
    pBdr = parse_xml(
        f'<w:pBdr {nsdecls("w")}>'
        f'<w:bottom w:val="single" w:sz="{sz}" w:space="4" w:color="{_hex_clean(hex_color)}"/>'
        f'</w:pBdr>'
    )
    pPr.append(pBdr)


def _put_text(
    cell,
    text: str,
    size: float = 8.5,
    bold: bool = False,
    italic: bool = False,
    color: RGBColor = RGBColor(39, 39, 42),
    align=WD_ALIGN_PARAGRAPH.LEFT,
) -> None:
    p = cell.paragraphs[0]
    p.alignment = align
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.line_spacing = 1.15
    run = p.add_run(str(text or ""))
    run.font.name = "Calibri"
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.italic = italic
    run.font.color.rgb = color


def _add_section_heading(doc: Document, text: str, brand_hex: str) -> None:
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(14)
    p.paragraph_format.space_after = Pt(6)
    p.paragraph_format.keep_with_next = True
    run = p.add_run(text)
    run.font.name = "Calibri"
    run.font.size = Pt(13)
    run.font.bold = True
    run.font.color.rgb = RGBColor(24, 24, 27)
    _set_para_bottom_border(p, brand_hex, sz="12")


def _add_subheading(doc: Document, text: str, brand_rgb: tuple[int, int, int]) -> None:
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(9)
    p.paragraph_format.space_after = Pt(4)
    p.paragraph_format.keep_with_next = True
    run = p.add_run(text)
    run.font.name = "Calibri"
    run.font.size = Pt(10)
    run.font.bold = True
    run.font.color.rgb = RGBColor(*brand_rgb)


def _add_body(doc: Document, text: str, size: float = 9.5, muted: bool = False) -> None:
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(1)
    p.paragraph_format.space_after = Pt(4)
    p.paragraph_format.line_spacing = 1.25
    run = p.add_run(str(text or ""))
    run.font.name = "Calibri"
    run.font.size = Pt(size)
    run.font.color.rgb = RGBColor(113, 113, 122) if muted else RGBColor(39, 39, 42)


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

def analysis_to_docx_bytes(
    project: ProjectRecord,
    analysis: RfpAnalysisResult,
    mode: str = "client",
    seller_profile: Any = None,
) -> bytes:
    """Generate a native editable A4 Microsoft Word proposal (Dual-Mode: 'client' | 'internal')."""
    is_internal = (mode or "client").strip().lower() == "internal"
    is_id = analysis.output_language != "en"
    curr = analysis.currency
    dur_lbl = _duration_label(analysis.contract_months, analysis.output_language)
    seller = (
        str(_prof_get(seller_profile, "company_name", "") or "").strip()
        or analysis.seller_company_name
        or "Enterprise Solution Team"
    )
    tagline = str(_prof_get(seller_profile, "tagline", "") or "").strip()
    brand_hex = _brand_hex(seller_profile)
    brand_rgb = parse_hex_rgb(brand_hex, (5, 150, 105))
    brand_soft_hex = _rgb_to_hex(tint_rgb(brand_rgb, 0.90))
    charcoal_hex = "#18181B"
    ivory_hex = "#FAF9F6"
    zebra_hex = "#F5F4F0"

    C_CHARCOAL = RGBColor(24, 24, 27)
    C_BRAND = RGBColor(*brand_rgb)
    C_MUTED = RGBColor(113, 113, 122)
    C_WHITE = RGBColor(255, 255, 255)
    C_TEXT = RGBColor(39, 39, 42)
    C_AMBER = RGBColor(180, 83, 9)
    C_ROSE = RGBColor(190, 18, 60)
    C_EMERALD_TXT = RGBColor(4, 120, 87)

    fin = _compute_commercials(analysis)
    fx = fin["fx_rate"]
    today_str = dt.date.today().strftime("%d %b %Y")
    doc_version = f"v{analysis.version}.0"
    client_name = project.client_label or project.title
    classification = (
        ("INTERNAL — CONFIDENTIAL (DEAL DESK ONLY)" if not is_id else "INTERNAL — RAHASIA (KHUSUS DEAL DESK)")
        if is_internal
        else ("CONFIDENTIAL — CLIENT PROPOSAL" if not is_id else "RAHASIA — PROPOSAL KLIEN")
    )

    def _prose(txt: str) -> str:
        return txt if is_internal else _sanitize_client_prose(txt, analysis.llm_provider_used)

    doc = Document()
    # Set A4 page dimensions & crisp executive margins (usable width = 21.0 - 3.2 = 17.8 cm)
    section = doc.sections[0]
    section.page_width = Cm(21.0)
    section.page_height = Cm(29.7)
    section.left_margin = Cm(1.6)
    section.right_margin = Cm(1.6)
    section.top_margin = Cm(1.6)
    section.bottom_margin = Cm(1.6)
    section.different_first_page_header_footer = True

    # Running Header & Footer (Content Pages Only)
    hdr = section.header
    hp = hdr.paragraphs[0]
    hp.alignment = WD_ALIGN_PARAGRAPH.LEFT
    hrun1 = hp.add_run(f"{seller}  ·  {client_name}    |    ")
    hrun1.font.name = "Calibri"
    hrun1.font.size = Pt(8)
    hrun1.font.bold = True
    hrun1.font.color.rgb = C_CHARCOAL
    hrun2 = hp.add_run(classification)
    hrun2.font.name = "Calibri"
    hrun2.font.size = Pt(7.5)
    hrun2.font.color.rgb = C_MUTED
    _set_para_bottom_border(hp, "E4E1DA", sz="6")

    ftr = section.footer
    fp = ftr.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    fr_left = fp.add_run(f"{seller}  ·  {project.title[:52]} ({doc_version})    |    Page ")
    fr_left.font.name = "Calibri"
    fr_left.font.size = Pt(7.5)
    fr_left.font.color.rgb = C_MUTED
    _add_page_field(fp, "PAGE", 7.5, C_CHARCOAL)
    fr_mid = fp.add_run(" of ")
    fr_mid.font.name = "Calibri"
    fr_mid.font.size = Pt(7.5)
    fr_mid.font.color.rgb = C_MUTED
    _add_page_field(fp, "NUMPAGES", 7.5, C_CHARCOAL)

    # First page footer note
    ffp = section.first_page_footer.paragraphs[0]
    ffp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    ffr = ffp.add_run(f"{seller}  ·  {classification}")
    ffr.font.name = "Calibri"
    ffr.font.size = Pt(7.5)
    ffr.font.color.rgb = C_MUTED

    # Base Normal style
    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(9.5)

    # Bilingual labels
    L = {
        "eyebrow": "PROPOSAL TEKNIS & KOMERSIAL ENTERPRISE" if is_id else "ENTERPRISE TECHNICAL & COMMERCIAL PROPOSAL",
        "toc": "Daftar Isi" if is_id else "Table of Contents",
        "s1": "1. Ringkasan Eksekutif & Pemahaman Proyek" if is_id else "1. Executive Summary & Project Understanding",
        "s2": "2. Matriks Kepatuhan Syarat Wajib (Mandatory)" if is_id else "2. Mandatory Compliance Matrix",
        "s3": "3. Arsitektur Solusi & Keputusan Teknis (ADR)" if is_id else "3. Solution Architecture & Technical Decisions (ADR)",
        "s4": f"4. Struktur Komersial BoQ ({dur_lbl})" if is_id else f"4. Commercial BoQ & Investment ({dur_lbl})",
        "s5": "5. Daftar Pertanyaan Klarifikasi Aanwijzing" if is_id else "5. Aanwijzing Pre-Bid Clarification Questions",
        "s6": "6. Rencana Implementasi & Transisi Layanan" if is_id else "6. Implementation Plan & Transition Governance",
        "s7": "7. Asumsi, Pengecualian & Lembar Pengesahan" if is_id else "7. Assumptions, Exclusions & Formal Sign-Off",
        "s8": "8. Catatan Internal Deal Desk & Kritik 3-Persona" if is_id else "8. Internal Deal Desk & Three-Persona Critique",
        "subtotal": "Subtotal (Nilai Bruto Kontrak)" if is_id else "Subtotal (Gross Contract Value)",
        "discount": f"Diskon Komersial ({fin['disc_pct']:.1f}%)" if is_id else f"Commercial Discount ({fin['disc_pct']:.1f}%)",
        "net": "Nilai Kontrak Neto (DPP)" if is_id else "Net Contract Value (Excl. VAT)",
        "ppn": f"PPN {fin['ppn_pct']:.0f}%" if is_id else f"VAT / PPN {fin['ppn_pct']:.0f}%",
        "grand": f"GRAND TOTAL (Termasuk PPN {fin['ppn_pct']:.0f}%)" if is_id else f"GRAND TOTAL (Incl. VAT {fin['ppn_pct']:.0f}%)",
    }

    # =========================================================================
    # COVER PAGE
    # =========================================================================
    cover_tbl = doc.add_table(rows=3, cols=2)
    cover_tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    _set_table_borders(cover_tbl, charcoal_hex, "4", "0")
    for r_idx in range(3):
        for c_idx in range(2):
            _set_cell_shading(cover_tbl.rows[r_idx].cells[c_idx], charcoal_hex)
            _set_cell_margins(cover_tbl.rows[r_idx].cells[c_idx], top=240, bottom=240, left=260, right=260)

    # Top brand accent border on row 0
    for c_idx in range(2):
        tcPr = cover_tbl.rows[0].cells[c_idx]._tc.get_or_add_tcPr()
        tcPr.append(parse_xml(f'<w:tcBorders {nsdecls("w")}><w:top w:val="single" w:sz="36" w:space="0" w:color="{_hex_clean(brand_hex)}"/></w:tcBorders>'))

    p_seller = cover_tbl.rows[0].cells[0].paragraphs[0]
    rs = p_seller.add_run(seller.upper())
    rs.font.name = "Calibri"
    rs.font.size = Pt(11)
    rs.font.bold = True
    rs.font.color.rgb = C_BRAND
    if tagline:
        rt = p_seller.add_run(f"\n{tagline}")
        rt.font.name = "Calibri"
        rt.font.size = Pt(8.5)
        rt.font.color.rgb = RGBColor(161, 161, 170)

    # Optional brand logo on cover top-right
    logo_bytes = _decode_logo_bytes(str(_prof_get(seller_profile, "brand_logo_data_url", "") or ""))
    p_logo = cover_tbl.rows[0].cells[1].paragraphs[0]
    p_logo.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    if logo_bytes:
        try:
            with PILImage.open(io.BytesIO(logo_bytes)) as im:
                iw, ih = im.size
                w_cm = min(4.2, 1.5 * (iw / max(ih, 1)))
                p_logo.add_run().add_picture(io.BytesIO(logo_bytes), width=Cm(w_cm))
        except Exception:
            rl = p_logo.add_run(f"{doc_version} · {today_str}")
            rl.font.size = Pt(8.5)
            rl.font.color.rgb = RGBColor(161, 161, 170)
    else:
        rl = p_logo.add_run(f"{doc_version} · {today_str}")
        rl.font.size = Pt(8.5)
        rl.font.color.rgb = RGBColor(161, 161, 170)

    # Merge rows 1 & 2 for title/subtitle
    title_cell = cover_tbl.rows[1].cells[0].merge(cover_tbl.rows[1].cells[1])
    _set_cell_margins(title_cell, top=320, bottom=160, left=260, right=260)
    pe = title_cell.paragraphs[0]
    re_run = pe.add_run(L["eyebrow"])
    re_run.font.size = Pt(9)
    re_run.font.bold = True
    re_run.font.color.rgb = RGBColor(167, 243, 208)
    pt_p = title_cell.add_paragraph()
    pt_p.paragraph_format.space_before = Pt(8)
    rt_run = pt_p.add_run(project.title)
    rt_run.font.name = "Calibri"
    rt_run.font.size = Pt(23)
    rt_run.font.bold = True
    rt_run.font.color.rgb = C_WHITE

    sub_cell = cover_tbl.rows[2].cells[0].merge(cover_tbl.rows[2].cells[1])
    _set_cell_margins(sub_cell, top=60, bottom=360, left=260, right=260)
    _put_text(
        sub_cell,
        f"{'Klien' if is_id else 'Client'}: {client_name}   |   {'Sektor' if is_id else 'Sector'}: {analysis.detected_industry}",
        size=10.5,
        color=RGBColor(228, 228, 231),
    )
    _set_col_widths(cover_tbl, [12.0, 5.8])

    doc.add_paragraph()

    # Cover KPI Strip
    comply_cnt = sum(1 for c in analysis.compliance_matrix if c.status == "Comply")
    total_comp = max(1, len(analysis.compliance_matrix))
    if is_internal:
        kpis = [
            (f"NET CONTRACT ({dur_lbl.upper()})", _fmt_exact_money(fin["net_tco"], curr, fx)),
            ("BID READINESS", f"{analysis.bid_readiness_score}/100 · {analysis.bid_recommendation}"),
            ("BLENDED MARGIN", f"{analysis.blended_margin_pct:.1f}%"),
            ("GUARDRAIL STATUS", analysis.margin_guardrail_status),
        ]
    else:
        kpis = [
            ("TOTAL INVESTASI (+PPN)" if is_id else "GRAND TOTAL (INCL. VAT)", _fmt_exact_money(fin["grand_total"], curr, fx)),
            ("NILAI NETO (DPP)" if is_id else "NET CONTRACT (EXCL. VAT)", _fmt_exact_money(fin["net_tco"], curr, fx)),
            ("TENOR LAYANAN" if is_id else "SERVICE TENOR", dur_lbl),
            ("KEPATUHAN WAJIB" if is_id else "COMPLIANCE SUMMARY", f"{comply_cnt} / {total_comp} Comply"),
        ]
    kt = doc.add_table(rows=2, cols=4)
    kt.alignment = WD_TABLE_ALIGNMENT.CENTER
    _set_table_borders(kt, "D6D3CD", "6", "4")
    for ci, (kl, kv) in enumerate(kpis):
        c0 = kt.rows[0].cells[ci]
        c1 = kt.rows[1].cells[ci]
        _set_cell_shading(c0, ivory_hex)
        _set_cell_shading(c1, ivory_hex)
        _set_cell_margins(c0, top=100, bottom=30, left=100, right=100)
        _set_cell_margins(c1, top=20, bottom=120, left=100, right=100)
        tcPr = c0._tc.get_or_add_tcPr()
        tcPr.append(parse_xml(f'<w:tcBorders {nsdecls("w")}><w:top w:val="single" w:sz="18" w:space="0" w:color="{_hex_clean(brand_hex)}"/></w:tcBorders>'))
        _put_text(c0, kl, size=7.2, bold=True, color=C_MUTED)
        _put_text(c1, kv, size=10.5, bold=True, color=C_CHARCOAL)
    _set_col_widths(kt, [4.45, 4.45, 4.45, 4.45])

    doc.add_paragraph()

    # Document Control Table
    dc_rows_data = [
        ("Versi Dokumen" if is_id else "Version", doc_version, "Tanggal Terbit" if is_id else "Issue Date", today_str),
        ("Masa Berlaku" if is_id else "Proposal Validity", "30 Hari Kalender" if is_id else "30 Calendar Days", "Tenor Kontrak" if is_id else "Contract Tenor", dur_lbl),
        ("Mata Uang" if is_id else "Currency", curr, "Klasifikasi" if is_id else "Classification", classification),
        ("Disusun Oleh" if is_id else "Prepared By", str(_prof_get(seller_profile, "presenter_team", "") or seller), "Project ID", project.id),
    ]
    if is_internal:
        dc_rows_data.append(("LLM Provider", analysis.llm_provider_used, "Document Mode", "INTERNAL DEAL DESK"))

    dct = doc.add_table(rows=1 + len(dc_rows_data), cols=4)
    dct.alignment = WD_TABLE_ALIGNMENT.CENTER
    _set_table_borders(dct, "D6D3CD", "6", "4")
    dch = dct.rows[0].cells[0].merge(dct.rows[0].cells[3])
    _set_cell_shading(dch, charcoal_hex)
    _set_cell_margins(dch, top=80, bottom=80, left=120, right=120)
    _put_text(dch, "KONTROL DOKUMEN" if is_id else "DOCUMENT CONTROL", size=8.5, bold=True, color=C_WHITE)
    for ri, (k1, v1, k2, v2) in enumerate(dc_rows_data, start=1):
        bg = "FFFFFF" if ri % 2 == 1 else zebra_hex
        for ci, (txt, is_b) in enumerate(((k1, True), (v1, False), (k2, True), (v2, False))):
            cell = dct.rows[ri].cells[ci]
            _set_cell_shading(cell, bg)
            _set_cell_margins(cell, top=75, bottom=75, left=110, right=110)
            _put_text(cell, txt, size=8.5, bold=is_b, color=C_CHARCOAL if is_b else C_TEXT)
    _set_col_widths(dct, [3.6, 5.3, 3.6, 5.3])

    doc.add_page_break()

    # =========================================================================
    # TABLE OF CONTENTS SUMMARY
    # =========================================================================
    _add_section_heading(doc, L["toc"], brand_hex)
    toc_entries = [
        (L["s1"], f"{len(analysis.requirements)} {'kebutuhan teridentifikasi' if is_id else 'extracted requirements'}"),
        (L["s2"], f"{len(analysis.compliance_matrix)} {'klausul dievaluasi' if is_id else 'evaluated clauses'}"),
        (L["s3"], f"{'Diagram topologi' if is_id else 'Topology diagram'} + {len(analysis.architecture_decisions)} ADR"),
        (L["s4"], f"{len(analysis.boq_items)} {'baris BoQ' if is_id else 'BoQ lines'} · {'termasuk PPN' if is_id else 'incl. VAT'}"),
        (L["s5"], f"{len(analysis.aanwijzing_questions)} {'pertanyaan' if is_id else 'questions'} · {len(analysis.risk_register)} {'risiko' if is_id else 'risks'}"),
        (L["s6"], f"{len(analysis.implementation_plan)} {'tahapan' if is_id else 'phases'}"),
        (L["s7"], "Asumsi & tanda tangan" if is_id else "Assumptions & signatures"),
    ]
    if is_internal:
        toc_entries.append((L["s8"], "Margin, guardrail & kritik 3-persona" if is_id else "Margin, guardrails & 3-persona critique"))
    ttoc = doc.add_table(rows=len(toc_entries), cols=2)
    _set_table_borders(ttoc, "E4E1DA", "4", "4")
    for idx, (sec_t, sec_d) in enumerate(toc_entries):
        bg = "FFFFFF" if idx % 2 == 0 else ivory_hex
        c0, c1 = ttoc.rows[idx].cells[0], ttoc.rows[idx].cells[1]
        _set_cell_shading(c0, bg)
        _set_cell_shading(c1, bg)
        _set_cell_margins(c0, top=65, bottom=65, left=100, right=100)
        _set_cell_margins(c1, top=65, bottom=65, left=100, right=100)
        _put_text(c0, sec_t, size=9, bold=True, color=C_CHARCOAL)
        _put_text(c1, sec_d, size=8.5, color=C_MUTED, align=WD_ALIGN_PARAGRAPH.RIGHT)
    _set_col_widths(ttoc, [11.8, 6.0])

    # =========================================================================
    # SECTION 1: EXECUTIVE SUMMARY
    # =========================================================================
    _add_section_heading(doc, L["s1"], brand_hex)
    _add_body(doc, _prose(analysis.executive_summary))
    if analysis.client_profile_summary:
        _add_body(doc, _prose(analysis.client_profile_summary), size=8.8, muted=True)

    if analysis.requirements:
        _add_subheading(doc, "Kebutuhan Utama Teridentifikasi" if is_id else "Key Extracted Requirements", brand_rgb)
        rt = doc.add_table(rows=1 + len(analysis.requirements), cols=4)
        _set_table_borders(rt, "D6D3CD")
        _set_row_header_repeat(rt.rows[0])
        for ci, h in enumerate(("ID", "Domain", "Prioritas" if is_id else "Priority", "Ringkasan" if is_id else "Summary")):
            cell = rt.rows[0].cells[ci]
            _set_cell_shading(cell, charcoal_hex)
            _set_cell_margins(cell, top=80, bottom=80, left=90, right=90)
            _put_text(cell, h, size=8.2, bold=True, color=C_WHITE)
        for ri, req in enumerate(analysis.requirements, start=1):
            _set_row_cant_split(rt.rows[ri])
            bg = "FFFFFF" if ri % 2 == 1 else zebra_hex
            for ci, val in enumerate((req.req_id, req.domain, req.priority, _prose(req.summary))):
                cell = rt.rows[ri].cells[ci]
                _set_cell_shading(cell, bg)
                _set_cell_margins(cell, top=65, bottom=65, left=90, right=90)
                _put_text(cell, val, size=8.2, bold=(ci == 0))
        _set_col_widths(rt, [1.6, 2.8, 3.0, 10.4])

    # =========================================================================
    # SECTION 2: COMPLIANCE MATRIX
    # =========================================================================
    _add_section_heading(doc, L["s2"], brand_hex)
    ct = doc.add_table(rows=1 + len(analysis.compliance_matrix), cols=5)
    _set_table_borders(ct, "D6D3CD")
    _set_row_header_repeat(ct.rows[0])
    for ci, h in enumerate(("ID", "Level", "Persyaratan" if is_id else "Requirement", "Status", "Bukti / Mitigasi" if is_id else "Evidence / Mitigation")):
        cell = ct.rows[0].cells[ci]
        _set_cell_shading(cell, charcoal_hex)
        _set_cell_margins(cell, top=80, bottom=80, left=90, right=90)
        _put_text(cell, h, size=8.2, bold=True, color=C_WHITE)
    for ri, c in enumerate(analysis.compliance_matrix, start=1):
        _set_row_cant_split(ct.rows[ri])
        bg = "FFFFFF" if ri % 2 == 1 else zebra_hex
        st_col = C_EMERALD_TXT if c.status == "Comply" else (C_AMBER if c.status == "Partial" else C_ROSE)
        vals = [
            (c.clause_id, True, C_CHARCOAL),
            (c.mandatory_level, False, C_TEXT),
            (_prose(c.requirement), False, C_TEXT),
            (c.status, True, st_col),
            (_prose(c.evidence_source or c.mitigation_note), False, C_MUTED),
        ]
        for ci, (txt, is_b, col) in enumerate(vals):
            cell = ct.rows[ri].cells[ci]
            _set_cell_shading(cell, bg)
            _set_cell_margins(cell, top=65, bottom=65, left=85, right=85)
            cell.vertical_alignment = WD_ALIGN_VERTICAL.TOP
            _put_text(cell, txt, size=8.0, bold=is_b, color=col)
    _set_col_widths(ct, [1.5, 2.8, 6.3, 1.8, 5.4])

    # =========================================================================
    # SECTION 3: ARCHITECTURE OVERVIEW + EMBEDDED PNG DIAGRAM + ADR TABLE
    # =========================================================================
    _add_section_heading(doc, L["s3"], brand_hex)
    _add_body(doc, _prose(analysis.architecture_overview))

    diag_bytes = render_architecture_diagram_png(
        analysis.mermaid_diagram or "",
        title=f"{client_name} — {'Arsitektur Solusi' if is_id else 'Solution Architecture'}",
        brand_hex=brand_hex,
        width=1600,
        height=760,
    )
    p_diag = doc.add_paragraph()
    p_diag.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_diag.paragraph_format.space_before = Pt(6)
    p_diag.paragraph_format.space_after = Pt(2)
    p_diag.paragraph_format.keep_with_next = True
    p_diag.add_run().add_picture(io.BytesIO(diag_bytes), width=Cm(17.5))

    p_cap = doc.add_paragraph()
    p_cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_cap.paragraph_format.space_after = Pt(6)
    rcap = p_cap.add_run(
        "Gambar 1. Topologi arsitektur solusi terintegrasi." if is_id else "Figure 1. Integrated solution architecture topology."
    )
    rcap.font.size = Pt(8)
    rcap.font.italic = True
    rcap.font.color.rgb = C_MUTED

    if analysis.architecture_decisions:
        _add_subheading(doc, "Keputusan Arsitektur Teknis (ADR)" if is_id else "Architecture Decision Records (ADR)", brand_rgb)
        adrt = doc.add_table(rows=1 + len(analysis.architecture_decisions), cols=4)
        _set_table_borders(adrt, "D6D3CD")
        _set_row_header_repeat(adrt.rows[0])
        for ci, h in enumerate(("ADR", "Judul" if is_id else "Title", "Keputusan & Alasan" if is_id else "Decision & Rationale", "Trade-Off")):
            cell = adrt.rows[0].cells[ci]
            _set_cell_shading(cell, charcoal_hex)
            _set_cell_margins(cell, top=80, bottom=80, left=85, right=85)
            _put_text(cell, h, size=8.2, bold=True, color=C_WHITE)
        for ri, adr in enumerate(analysis.architecture_decisions, start=1):
            _set_row_cant_split(adrt.rows[ri])
            bg = "FFFFFF" if ri % 2 == 1 else zebra_hex
            dec_txt = f"{_prose(adr.decision)}\n{'Alasan' if is_id else 'Rationale'}: {_prose(adr.rationale)}"
            for ci, txt in enumerate((adr.adr_id, adr.title, dec_txt, _prose(adr.trade_off))):
                cell = adrt.rows[ri].cells[ci]
                _set_cell_shading(cell, bg)
                _set_cell_margins(cell, top=65, bottom=65, left=85, right=85)
                _put_text(cell, txt, size=8.0, bold=(ci < 2))
        _set_col_widths(adrt, [1.6, 3.6, 8.2, 4.4])

    # =========================================================================
    # SECTION 4: COMMERCIAL BOQ (NON-WRAPPING NUMERIC COLUMNS + PPN 11%)
    # =========================================================================
    _add_section_heading(doc, L["s4"], brand_hex)
    boq_headers = [
        ("SKU", WD_ALIGN_PARAGRAPH.LEFT),
        ("Deskripsi Solusi & Asumsi" if is_id else "Solution & Sizing", WD_ALIGN_PARAGRAPH.LEFT),
        ("Qty", WD_ALIGN_PARAGRAPH.RIGHT),
        ("Unit OTC", WD_ALIGN_PARAGRAPH.RIGHT),
        ("Unit MRC/bln" if is_id else "Unit MRC/mo", WD_ALIGN_PARAGRAPH.RIGHT),
        ("Total Kontrak" if is_id else "Line Total", WD_ALIGN_PARAGRAPH.RIGHT),
    ]
    bt = doc.add_table(rows=1 + len(analysis.boq_items) + 5, cols=6)
    _set_table_borders(bt, "D6D3CD")
    _set_row_header_repeat(bt.rows[0])
    for ci, (h, al) in enumerate(boq_headers):
        cell = bt.rows[0].cells[ci]
        _set_cell_shading(cell, brand_hex)
        _set_cell_margins(cell, top=85, bottom=85, left=75, right=75)
        _put_text(cell, h, size=8.0, bold=True, color=C_WHITE, align=al)

    for ri, b in enumerate(analysis.boq_items, start=1):
        _set_row_cant_split(bt.rows[ri])
        bg = "FFFFFF" if ri % 2 == 1 else zebra_hex
        sku_txt = f"{b.matched_sku}\n{b.treatment}"
        if is_internal:
            sku_txt += f"\nSrc: {b.pricing_source} | GM: {b.gross_margin_pct:.1f}%"
        desc_txt = f"{b.solution_name}\n{_prose(b.sizing_assumption)}"
        row_vals = [
            (sku_txt, False, WD_ALIGN_PARAGRAPH.LEFT),
            (desc_txt, False, WD_ALIGN_PARAGRAPH.LEFT),
            (f"{b.unit_count:g} {b.unit_label}", False, WD_ALIGN_PARAGRAPH.RIGHT),
            (_fmt_exact_money(b.unit_otc_idr, curr, fx), False, WD_ALIGN_PARAGRAPH.RIGHT),
            (_fmt_exact_money(b.unit_monthly_idr, curr, fx), False, WD_ALIGN_PARAGRAPH.RIGHT),
            (_fmt_exact_money(b.line_total_idr, curr, fx), True, WD_ALIGN_PARAGRAPH.RIGHT),
        ]
        for ci, (txt, is_b, al) in enumerate(row_vals):
            cell = bt.rows[ri].cells[ci]
            _set_cell_shading(cell, bg)
            _set_cell_margins(cell, top=65, bottom=65, left=70, right=70)
            _put_text(cell, txt, size=7.6 if ci >= 3 else 7.9, bold=is_b, color=C_CHARCOAL if is_b else C_TEXT, align=al)

    summary_specs = [
        (L["subtotal"], _fmt_exact_money(fin["gross_otc"], curr, fx), _fmt_exact_money(fin["gross_mrc"], curr, fx), _fmt_exact_money(fin["gross_tco"], curr, fx), ivory_hex, True, C_CHARCOAL),
        (L["discount"], "", "", _fmt_exact_money(-fin["disc_idr"], curr, fx) if fin["disc_idr"] > 0 else _fmt_exact_money(0, curr, fx), ivory_hex, False, C_TEXT),
        (L["net"], "", "", _fmt_exact_money(fin["net_tco"], curr, fx), ivory_hex, True, C_CHARCOAL),
        (L["ppn"], "", "", _fmt_exact_money(fin["ppn_idr"], curr, fx), ivory_hex, False, C_TEXT),
        (L["grand"], "", "", _fmt_exact_money(fin["grand_total"], curr, fx), brand_soft_hex, True, C_BRAND),
    ]
    base_r = 1 + len(analysis.boq_items)
    for si, (lbl, c_otc, c_mrc, c_tot, bg, is_b, tot_col) in enumerate(summary_specs):
        row = bt.rows[base_r + si]
        _set_row_cant_split(row)
        for ci in range(6):
            _set_cell_shading(row.cells[ci], bg)
            _set_cell_margins(row.cells[ci], top=65, bottom=65, left=70, right=70)
        if si == 0:
            _put_text(row.cells[1], lbl, size=8.0, bold=is_b, color=C_CHARCOAL)
            _put_text(row.cells[3], c_otc, size=7.6, bold=True, color=C_CHARCOAL, align=WD_ALIGN_PARAGRAPH.RIGHT)
            _put_text(row.cells[4], c_mrc, size=7.6, bold=True, color=C_CHARCOAL, align=WD_ALIGN_PARAGRAPH.RIGHT)
        else:
            merged = row.cells[1].merge(row.cells[4])
            _put_text(merged, lbl, size=8.2 if si == 4 else 8.0, bold=is_b, color=C_CHARCOAL)
        _put_text(row.cells[5], c_tot, size=8.2 if si == 4 else 7.8, bold=is_b, color=tot_col, align=WD_ALIGN_PARAGRAPH.RIGHT)

    _set_col_widths(bt, [2.3, 4.7, 1.6, 2.9, 2.9, 3.4])
    if curr == "IDR":
        _add_body(doc, f"{'Catatan: Harga dalam Rupiah (IDR), kurs referensi USD 1 = Rp' if is_id else 'Note: Quoted in IDR, reference FX USD 1 = IDR'} {fx:,.0f}.", size=7.8, muted=True)

    # =========================================================================
    # SECTION 5: AANWIJZING Q&A & RISK REGISTER
    # =========================================================================
    _add_section_heading(doc, L["s5"], brand_hex)
    qt = doc.add_table(rows=1 + len(analysis.aanwijzing_questions), cols=4)
    _set_table_borders(qt, "D6D3CD")
    _set_row_header_repeat(qt.rows[0])
    for ci, h in enumerate(("ID / Sev", "Topik & Risiko" if is_id else "Topic & Risk", "Pertanyaan Klarifikasi" if is_id else "Clarification Question", "Asumsi Pengaman" if is_id else "Default Assumption")):
        cell = qt.rows[0].cells[ci]
        _set_cell_shading(cell, charcoal_hex)
        _set_cell_margins(cell, top=80, bottom=80, left=85, right=85)
        _put_text(cell, h, size=8.2, bold=True, color=C_WHITE)
    for ri, q in enumerate(analysis.aanwijzing_questions, start=1):
        _set_row_cant_split(qt.rows[ri])
        bg = "FFFFFF" if ri % 2 == 1 else zebra_hex
        vals = (
            f"{q.q_id}\n{q.severity}",
            f"{q.topic}\n{_prose(q.risk_reason)}",
            _prose(q.question_text),
            _prose(q.default_assumption),
        )
        for ci, txt in enumerate(vals):
            cell = qt.rows[ri].cells[ci]
            _set_cell_shading(cell, bg)
            _set_cell_margins(cell, top=65, bottom=65, left=85, right=85)
            _put_text(cell, txt, size=8.0, bold=(ci == 0))
    _set_col_widths(qt, [1.8, 4.4, 6.8, 4.8])

    if analysis.risk_register:
        _add_subheading(doc, "Register Risiko & Mitigasi" if is_id else "Risk Register & Mitigation", brand_rgb)
        rkt = doc.add_table(rows=1 + len(analysis.risk_register), cols=5)
        _set_table_borders(rkt, "D6D3CD")
        _set_row_header_repeat(rkt.rows[0])
        for ci, h in enumerate(("ID", "Kategori" if is_id else "Category", "Sev", "Deskripsi" if is_id else "Description", "Mitigasi" if is_id else "Mitigation")):
            cell = rkt.rows[0].cells[ci]
            _set_cell_shading(cell, charcoal_hex)
            _set_cell_margins(cell, top=80, bottom=80, left=80, right=80)
            _put_text(cell, h, size=8.0, bold=True, color=C_WHITE)
        for ri, rk in enumerate(analysis.risk_register, start=1):
            _set_row_cant_split(rkt.rows[ri])
            bg = "FFFFFF" if ri % 2 == 1 else zebra_hex
            for ci, txt in enumerate((rk.risk_id, rk.category, rk.severity, _prose(rk.description), _prose(rk.mitigation))):
                cell = rkt.rows[ri].cells[ci]
                _set_cell_shading(cell, bg)
                _set_cell_margins(cell, top=60, bottom=60, left=80, right=80)
                _put_text(cell, txt, size=8.0, bold=(ci == 0))
        _set_col_widths(rkt, [1.6, 2.7, 1.5, 6.2, 5.8])

    # =========================================================================
    # SECTION 6: IMPLEMENTATION PLAN
    # =========================================================================
    _add_section_heading(doc, L["s6"], brand_hex)
    if analysis.implementation_plan:
        it = doc.add_table(rows=1 + len(analysis.implementation_plan), cols=5)
        _set_table_borders(it, "D6D3CD")
        _set_row_header_repeat(it.rows[0])
        for ci, h in enumerate(("Fase" if is_id else "Phase", "Milestone", "Owner", "Deliverable", "KPI")):
            cell = it.rows[0].cells[ci]
            _set_cell_shading(cell, charcoal_hex)
            _set_cell_margins(cell, top=80, bottom=80, left=80, right=80)
            _put_text(cell, h, size=8.0, bold=True, color=C_WHITE)
        for ri, p in enumerate(analysis.implementation_plan, start=1):
            _set_row_cant_split(it.rows[ri])
            bg = "FFFFFF" if ri % 2 == 1 else zebra_hex
            for ci, txt in enumerate((p.phase, p.milestone, p.owner, _prose(p.deliverable), _prose(p.success_kpi))):
                cell = it.rows[ri].cells[ci]
                _set_cell_shading(cell, bg)
                _set_cell_margins(cell, top=65, bottom=65, left=80, right=80)
                _put_text(cell, txt, size=8.0, bold=(ci < 2))
        _set_col_widths(it, [2.4, 3.8, 2.6, 5.2, 3.8])

    # =========================================================================
    # SECTION 7: ASSUMPTIONS, EXCLUSIONS & SIGN-OFF BLOCK
    # =========================================================================
    _add_section_heading(doc, L["s7"], brand_hex)
    assumptions = (
        [
            f"Penawaran berlaku 30 hari kalender sejak tanggal terbit ({today_str}).",
            f"Nilai komersial merinci Subtotal, Diskon, DPP, dan PPN {fin['ppn_pct']:.0f}%.",
            "Jadwal implementasi dihitung sejak PO/Kontrak ditandatangani dan akses lokasi tersedia.",
            "Perubahan ruang lingkup di luar BoQ diatur melalui mekanisme Change Request.",
            "Pengecualian: pekerjaan sipil, instalasi kelistrikan gedung, dan lisensi pihak ketiga di luar BoQ.",
        ]
        if is_id
        else [
            f"Proposal valid for 30 calendar days from issue date ({today_str}).",
            f"Commercial summary itemizes Subtotal, Discount, Net Value, and VAT/PPN {fin['ppn_pct']:.0f}%.",
            "Delivery timelines commence upon PO/Contract signature and site readiness.",
            "Scope additions outside the agreed BoQ are handled via formal Change Request.",
            "Exclusions: civil works, building power upgrades, and third-party licenses outside BoQ.",
        ]
    )
    for a in assumptions:
        p = doc.add_paragraph(style="List Bullet")
        p.paragraph_format.space_before = Pt(1)
        p.paragraph_format.space_after = Pt(2)
        run = p.add_run(a)
        run.font.name = "Calibri"
        run.font.size = Pt(8.8)
        run.font.color.rgb = C_TEXT

    doc.add_paragraph()
    st = doc.add_table(rows=3, cols=2)
    _set_table_borders(st, "D6D3CD", "6", "4")
    _set_row_cant_split(st.rows[0])
    _set_row_cant_split(st.rows[1])
    _set_row_cant_split(st.rows[2])
    for ci, title in enumerate(("PIHAK PENYEDIA SOLUSI" if is_id else "SOLUTION PROVIDER", "PIHAK KLIEN / PENERIMA" if is_id else "CLIENT / ACCEPTANCE")):
        c = st.rows[0].cells[ci]
        _set_cell_shading(c, ivory_hex)
        _set_cell_margins(c, top=75, bottom=75, left=140, right=140)
        _put_text(c, title, size=8.2, bold=True, color=C_CHARCOAL)
    for ci, name in enumerate((seller, client_name)):
        c = st.rows[1].cells[ci]
        _set_cell_margins(c, top=80, bottom=560, left=140, right=140)
        _put_text(c, name, size=9.2, bold=True, color=C_TEXT)
    for ci in range(2):
        c = st.rows[2].cells[ci]
        _set_cell_margins(c, top=40, bottom=90, left=140, right=140)
        _put_text(c, "____________________________________\n" + ("Nama / Jabatan / Tanggal" if is_id else "Authorized Name / Title / Date"), size=7.8, color=C_MUTED)
    _set_col_widths(st, [8.9, 8.9])

    # =========================================================================
    # SECTION 8 (INTERNAL DEAL DESK ONLY)
    # =========================================================================
    if is_internal:
        _add_section_heading(doc, L["s8"], "#B45309")
        in_rows = [
            ("Bid Readiness Score", f"{analysis.bid_readiness_score} / 100", analysis.bid_recommendation),
            ("Total Estimated COGS", _fmt_exact_money(fin["total_cogs"], curr, fx), "Derived from line COGS / delivery cost ratios"),
            ("Blended Gross Margin", f"{analysis.blended_margin_pct:.1f}%", analysis.margin_guardrail_status),
            ("LLM Provider Used", analysis.llm_provider_used, f"Execution mode: {analysis.execution_mode}"),
        ]
        int_t = doc.add_table(rows=1 + len(in_rows), cols=3)
        _set_table_borders(int_t, "D6D3CD")
        _set_row_header_repeat(int_t.rows[0])
        for ci, h in enumerate(("Metric", "Value", "Detail / Status")):
            cell = int_t.rows[0].cells[ci]
            _set_cell_shading(cell, "B45309")
            _set_cell_margins(cell, top=80, bottom=80, left=90, right=90)
            _put_text(cell, h, size=8.2, bold=True, color=C_WHITE)
        for ri, (m, v, d) in enumerate(in_rows, start=1):
            bg = "FFFFFF" if ri % 2 == 1 else "FFFBEB"
            for ci, txt in enumerate((m, v, d)):
                cell = int_t.rows[ri].cells[ci]
                _set_cell_shading(cell, bg)
                _set_cell_margins(cell, top=65, bottom=65, left=90, right=90)
                _put_text(cell, txt, size=8.2, bold=(ci < 2))
        _set_col_widths(int_t, [4.8, 5.0, 8.0])

        crit = analysis.three_persona_critique or {}
        if isinstance(crit, dict) and crit:
            _add_subheading(doc, "Three-Persona Critique", (180, 83, 9))
            for k, v in crit.items():
                _add_body(doc, f"{str(k).replace('_', ' ').title()}: {v}", size=8.5)

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()
