"""Dual-Mode Enterprise Excel (.xlsx) Workbook Exporter (v6.0).

Modes:
- mode="client" (3 clean client-safe sheets):
    1. Executive Summary
    2. Commercial BoQ (live OTC/MRC/Tenor/Discount/PPN 11%/Grand Total formulas — ZERO margin/COGS/AI source)
    3. Compliance & Clarification
- mode="internal" (5-sheet CFO Deal Desk Financial Model):
    1. Assumptions & FX (editable blue input cells)
    2. Internal BoQ & P&L (live Revenue, COGS, Gross Profit, Margin %, Blended Margin %, Guardrail formulas)
    3. Cashflow YoY (Y1-Y5) (live multi-year phasing with escalation)
    4. Discount Sensitivity (0% / 5% / 10% / 15% / 20% live scenarios)
    5. Compliance & Risks (full wrapped Compliance Matrix, Aanwijzing Q&A & Risk Register)
"""

from __future__ import annotations

import io
import math
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from app.schemas.rfp import ProjectRecord, RfpAnalysisResult
from app.services.pdf_exporter import _brand_hex, _compute_commercials, _prof_get, _sanitize_client_prose
from app.services.rfp_pipeline import _duration_label

# ---------------------------------------------------------------------------
# Styling & Layout Helpers
# ---------------------------------------------------------------------------

def _hx(color: str) -> str:
    return (color or "059669").strip().lstrip("#").upper()


def _estimate_row_height(values_and_widths: list[tuple[Any, float]], line_pt: float = 14.5, min_h: float = 20.0) -> float:
    max_lines = 1
    for val, col_w in values_and_widths:
        if val is None:
            continue
        s = str(val)
        if s.startswith("="):
            continue
        eff_chars = max(8.0, col_w * 1.08)
        lines = 0
        for para in s.split("\n"):
            lines += max(1, math.ceil(len(para) / eff_chars))
        if lines > max_lines:
            max_lines = lines
    return max(min_h, min(140.0, max_lines * line_pt + 8.0))


def _configure_print(ws) -> None:
    ws.views.sheetView[0].showGridLines = True
    ws.page_setup.orientation = ws.ORIENTATION_LANDSCAPE
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.page_margins.left = 0.4
    ws.page_margins.right = 0.4
    ws.page_margins.top = 0.5
    ws.page_margins.bottom = 0.5


def _apply_col_widths(ws, widths: list[float]) -> None:
    for idx, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(idx)].width = w


def _style_range(ws, row: int, start_col: int, end_col: int, fill=None, font=None, border=None, align=None) -> None:
    for c in range(start_col, end_col + 1):
        cell = ws.cell(row=row, column=c)
        if fill is not None:
            cell.fill = fill
        if font is not None:
            cell.font = font
        if border is not None:
            cell.border = border
        if align is not None:
            cell.alignment = align


def _build_palette(brand_hex: str) -> dict[str, Any]:
    bh = _hx(brand_hex)
    thin = Side(border_style="thin", color="D6D3CD")
    med_brand = Side(border_style="medium", color=bh)
    med_dark = Side(border_style="thin", color="18181B")
    return {
        "brand_hex": bh,
        "fill_charcoal": PatternFill("solid", start_color="18181B", end_color="18181B"),
        "fill_brand": PatternFill("solid", start_color=bh, end_color=bh),
        "fill_brand_soft": PatternFill("solid", start_color="ECFDF5", end_color="ECFDF5"),
        "fill_ivory": PatternFill("solid", start_color="FAF9F6", end_color="FAF9F6"),
        "fill_zebra": PatternFill("solid", start_color="F5F4F0", end_color="F5F4F0"),
        "fill_input": PatternFill("solid", start_color="EFF6FF", end_color="EFF6FF"),
        "fill_amber_soft": PatternFill("solid", start_color="FFFBEB", end_color="FFFBEB"),
        "fill_rose_soft": PatternFill("solid", start_color="FFF1F2", end_color="FFF1F2"),
        "font_title": Font(name="Calibri", size=14, bold=True, color="18181B"),
        "font_subtitle": Font(name="Calibri", size=9.5, italic=True, color="71717A"),
        "font_sec": Font(name="Calibri", size=10.5, bold=True, color=bh),
        "font_hdr": Font(name="Calibri", size=9.5, bold=True, color="FFFFFF"),
        "font_body": Font(name="Calibri", size=9.5, color="27272A"),
        "font_bold": Font(name="Calibri", size=9.5, bold=True, color="18181B"),
        "font_input": Font(name="Calibri", size=9.5, bold=True, color="0000FF"),
        "font_ok": Font(name="Calibri", size=9.5, bold=True, color="047857"),
        "font_warn": Font(name="Calibri", size=9.5, bold=True, color="B45309"),
        "font_bad": Font(name="Calibri", size=9.5, bold=True, color="BE123C"),
        "border": Border(left=thin, right=thin, top=thin, bottom=thin),
        "border_total": Border(left=thin, right=thin, top=med_dark, bottom=med_brand),
        "al_left": Alignment(horizontal="left", vertical="center", wrap_text=True),
        "al_top": Alignment(horizontal="left", vertical="top", wrap_text=True),
        "al_center": Alignment(horizontal="center", vertical="center", wrap_text=True),
        "al_right": Alignment(horizontal="right", vertical="center", wrap_text=False),
    }


# ---------------------------------------------------------------------------
# CLIENT MODE (3 Clean Client-Safe Sheets)
# ---------------------------------------------------------------------------

def _build_client_workbook(
    project: ProjectRecord,
    analysis: RfpAnalysisResult,
    seller: str,
    brand_hex: str,
) -> Workbook:
    wb = Workbook()
    pal = _build_palette(brand_hex)
    is_id = analysis.output_language != "en"
    curr = analysis.currency
    fin = _compute_commercials(analysis)
    fx = fin["fx_rate"] if curr == "USD" else 1.0
    num_fmt = '"Rp "#,##0' if curr == "IDR" else '"$"#,##0'
    dur_lbl = _duration_label(analysis.contract_months, analysis.output_language)
    client_name = project.client_label or project.title
    def _prose(t: str) -> str:
        return _sanitize_client_prose(t, analysis.llm_provider_used)

    # Pre-calculate BoQ sheet row layout so Executive Summary cross-sheet formulas are exact
    boq_hdr_row = 7
    boq_first_row = 8
    boq_count = max(1, len(analysis.boq_items))
    boq_last_row = boq_first_row + boq_count - 1
    boq_gross_r = boq_last_row + 2
    boq_disc_r = boq_gross_r + 1
    boq_net_r = boq_disc_r + 1
    boq_ppn_r = boq_net_r + 1
    boq_grand_r = boq_ppn_r + 1

    # ---- Sheet 1: Executive Summary ----
    ws1 = wb.active
    ws1.title = "Executive Summary"
    ws1.sheet_properties.tabColor = pal["brand_hex"]
    _configure_print(ws1)

    ws1["A1"] = f"{seller} — {'Ringkasan Proposal Komersial' if is_id else 'Commercial Proposal Summary'}"
    ws1["A1"].font = pal["font_title"]
    ws1["A2"] = f"{project.title}  |  {'Klien' if is_id else 'Client'}: {client_name}  |  {'Masa Berlaku 30 Hari' if is_id else 'Valid 30 Days'}"
    ws1["A2"].font = pal["font_subtitle"]

    info_rows = [
        ("Project ID", project.id),
        ("Klien / Instansi" if is_id else "Client Name", client_name),
        ("Sektor Industri" if is_id else "Industry Sector", analysis.detected_industry),
        ("Penyedia Solusi" if is_id else "Solution Provider", seller),
        ("Tenor Kontrak" if is_id else "Contract Tenor", f"{dur_lbl} ({analysis.contract_months} {'bulan' if is_id else 'months'})"),
        ("Mata Uang" if is_id else "Currency", curr),
        ("Klasifikasi" if is_id else "Classification", "CONFIDENTIAL — CLIENT PROPOSAL"),
    ]
    ws1["A4"] = "INFORMASI PROPOSAL" if is_id else "PROPOSAL INFORMATION"
    ws1["A4"].font = pal["font_sec"]
    for i, (k, v) in enumerate(info_rows, start=5):
        ws1.cell(i, 1, k).font = pal["font_bold"]
        ws1.cell(i, 1).fill = pal["fill_ivory"]
        ws1.cell(i, 1).border = pal["border"]
        ws1.cell(i, 2, v).font = pal["font_body"]
        ws1.cell(i, 2).border = pal["border"]
        ws1.row_dimensions[i].height = 21

    # Financial Summary (100% live cross-sheet formulas linking to Commercial BoQ!)
    fin_start = 13
    ws1.cell(fin_start, 1, "RINGKASAN NILAI INVESTASI" if is_id else "COMMERCIAL INVESTMENT SUMMARY").font = pal["font_sec"]
    ws1.cell(fin_start + 1, 1, "Komponen" if is_id else "Component").font = pal["font_hdr"]
    ws1.cell(fin_start + 1, 2, f"Nilai ({curr})" if is_id else f"Amount ({curr})").font = pal["font_hdr"]
    _style_range(ws1, fin_start + 1, 1, 2, fill=pal["fill_charcoal"], border=pal["border"], align=pal["al_center"])

    fin_links = [
        ("Total OTC (One-Time)", f"='Commercial BoQ'!K{boq_gross_r}", num_fmt, False),
        (f"Total MRC / {'Bulan' if is_id else 'Month'}", f"='Commercial BoQ'!L{boq_gross_r}", num_fmt, False),
        ("Subtotal (Nilai Bruto Kontrak)" if is_id else "Subtotal (Gross Contract Value)", f"='Commercial BoQ'!M{boq_gross_r}", num_fmt, True),
        ("Diskon Komersial (%)" if is_id else "Commercial Discount (%)", "='Commercial BoQ'!E4", "0.0%", False),
        ("Nilai Diskon" if is_id else "Discount Amount", f"='Commercial BoQ'!M{boq_disc_r}", num_fmt, False),
        ("Nilai Kontrak Neto (DPP)" if is_id else "Net Contract Value (Excl. VAT)", f"='Commercial BoQ'!M{boq_net_r}", num_fmt, True),
        ("PPN (%)" if is_id else "VAT / PPN (%)", "='Commercial BoQ'!E5", "0.0%", False),
        ("Nilai PPN" if is_id else "VAT / PPN Amount", f"='Commercial BoQ'!M{boq_ppn_r}", num_fmt, False),
        ("GRAND TOTAL (Termasuk PPN)" if is_id else "GRAND TOTAL (Incl. VAT)", f"='Commercial BoQ'!M{boq_grand_r}", num_fmt, True),
    ]
    for off, (lbl, formula, nf, is_bold) in enumerate(fin_links):
        rr = fin_start + 2 + off
        c1 = ws1.cell(rr, 1, lbl)
        c2 = ws1.cell(rr, 2, formula)
        c2.number_format = nf
        is_grand = off == len(fin_links) - 1
        bg = pal["fill_brand_soft"] if is_grand else (pal["fill_ivory"] if is_bold else None)
        _style_range(ws1, rr, 1, 2, fill=bg, border=pal["border_total"] if is_grand else pal["border"])
        c1.font = pal["font_bold"] if is_bold else pal["font_body"]
        c2.font = pal["font_ok"] if is_grand else (pal["font_bold"] if is_bold else pal["font_body"])
        c1.alignment = pal["al_left"]
        c2.alignment = pal["al_right"]
        ws1.row_dimensions[rr].height = 22 if is_grand else 20

    # Compliance Snapshot via COUNTIF
    comp_end_row = 3 + max(1, len(analysis.compliance_matrix))
    cs_r = fin_start + 12
    ws1.cell(cs_r, 1, "RINGKASAN KEPATUHAN" if is_id else "COMPLIANCE SNAPSHOT").font = pal["font_sec"]
    for off, (lbl, formula) in enumerate([
        ("Total Clauses Evaluated", f"=COUNTA('Compliance & Clarification'!A4:A{comp_end_row})"),
        ("Comply", f"=COUNTIF('Compliance & Clarification'!D4:D{comp_end_row},\"Comply\")"),
        ("Partial", f"=COUNTIF('Compliance & Clarification'!D4:D{comp_end_row},\"Partial\")"),
        ("Gap", f"=COUNTIF('Compliance & Clarification'!D4:D{comp_end_row},\"Gap\")"),
    ], start=1):
        ws1.cell(cs_r + off, 1, lbl).font = pal["font_bold"]
        ws1.cell(cs_r + off, 1).fill = pal["fill_ivory"]
        ws1.cell(cs_r + off, 1).border = pal["border"]
        c2 = ws1.cell(cs_r + off, 2, formula)
        c2.font = pal["font_bold"]
        c2.alignment = pal["al_right"]
        c2.border = pal["border"]

    ws1.cell(cs_r + 6, 1, "RINGKASAN EKSEKUTIF" if is_id else "EXECUTIVE SUMMARY").font = pal["font_sec"]
    ws1.merge_cells(start_row=cs_r + 7, start_column=1, end_row=cs_r + 7, end_column=4)
    es_cell = ws1.cell(cs_r + 7, 1, _prose(analysis.executive_summary))
    es_cell.font = pal["font_body"]
    es_cell.alignment = pal["al_top"]
    es_cell.fill = pal["fill_ivory"]
    es_cell.border = pal["border"]
    ws1.row_dimensions[cs_r + 7].height = _estimate_row_height([(es_cell.value, 92.0)], min_h=48.0)

    _apply_col_widths(ws1, [34, 30, 18, 22])

    # ---- Sheet 2: Commercial BoQ (NO Margin / NO COGS / NO Source!) ----
    ws2 = wb.create_sheet(title="Commercial BoQ")
    ws2.sheet_properties.tabColor = pal["brand_hex"]
    _configure_print(ws2)

    ws2["A1"] = f"{'Bill of Quantities (BoQ) Komersial' if is_id else 'Commercial Bill of Quantities (BoQ)'} — {client_name}"
    ws2["A1"].font = pal["font_title"]
    ws2["A2"] = f"{seller}  ·  {'Tenor' if is_id else 'Tenor'}: {dur_lbl}  ·  {'Mata Uang' if is_id else 'Currency'}: {curr}"
    ws2["A2"].font = pal["font_subtitle"]

    # Editable commercial params (blue inputs)
    ws2["A4"] = "Tenor Kontrak (Bulan)" if is_id else "Contract Tenor (Months)"
    ws2["B4"] = analysis.contract_months
    ws2["B4"].font = pal["font_input"]
    ws2["B4"].fill = pal["fill_input"]
    ws2["B4"].border = pal["border"]
    ws2["B4"].alignment = pal["al_center"]

    ws2["D4"] = "Diskon (%)" if is_id else "Discount (%)"
    ws2["E4"] = fin["disc_pct"] / 100.0
    ws2["E4"].number_format = "0.0%"
    ws2["E4"].font = pal["font_input"]
    ws2["E4"].fill = pal["fill_input"]
    ws2["E4"].border = pal["border"]
    ws2["E4"].alignment = pal["al_center"]

    ws2["D5"] = "PPN (%)" if is_id else "VAT / PPN (%)"
    ws2["E5"] = fin["ppn_pct"] / 100.0
    ws2["E5"].number_format = "0.0%"
    ws2["E5"].font = pal["font_input"]
    ws2["E5"].fill = pal["fill_input"]
    ws2["E5"].border = pal["border"]
    ws2["E5"].alignment = pal["al_center"]

    boq_headers = [
        "No", "SKU", "Kategori" if is_id else "Category",
        "Nama Solusi" if is_id else "Solution Name",
        "Deskripsi / Asumsi Sizing" if is_id else "Description / Sizing",
        "Billing", "Qty", "Satuan" if is_id else "Unit",
        f"Unit OTC ({curr})", f"Unit MRC/{'Bln' if is_id else 'Mo'} ({curr})",
        f"Total OTC ({curr})", f"Total MRC/{'Bln' if is_id else 'Mo'} ({curr})",
        f"Total Kontrak ({curr})",
    ]
    ws2_widths = [6, 15, 16, 30, 34, 13, 8, 12, 18, 18, 20, 20, 22]
    for ci, h in enumerate(boq_headers, start=1):
        c = ws2.cell(boq_hdr_row, ci, h)
        c.fill = pal["fill_brand"]
        c.font = pal["font_hdr"]
        c.alignment = pal["al_center"]
        c.border = pal["border"]
    ws2.row_dimensions[boq_hdr_row].height = 28

    for idx, b in enumerate(analysis.boq_items):
        r = boq_first_row + idx
        bg = pal["fill_zebra"] if idx % 2 == 1 else None
        vals = [
            idx + 1, b.matched_sku, b.treatment, b.solution_name, _prose(b.sizing_assumption),
            b.billing_model, b.unit_count, b.unit_label,
            round(b.unit_otc_idr / fx, 2), round(b.unit_monthly_idr / fx, 2),
            f"=G{r}*I{r}", f"=G{r}*J{r}", f"=K{r}+(L{r}*$B$4)",
        ]
        for ci, val in enumerate(vals, start=1):
            cell = ws2.cell(r, ci, val)
            cell.border = pal["border"]
            cell.font = pal["font_bold"] if ci == 13 else pal["font_body"]
            if bg:
                cell.fill = bg
            if ci in (1, 6, 8):
                cell.alignment = pal["al_center"]
            elif ci == 7:
                cell.alignment = pal["al_right"]
                cell.number_format = "#,##0.##"
            elif ci >= 9:
                cell.alignment = pal["al_right"]
                cell.number_format = num_fmt
            else:
                cell.alignment = pal["al_left"]
        ws2.row_dimensions[r].height = _estimate_row_height([(b.solution_name, ws2_widths[3]), (b.sizing_assumption, ws2_widths[4])], min_h=22.0)

    # Summary block with live formulas
    summary_defs = [
        (boq_gross_r, "SUBTOTAL (NILAI BRUTO KONTRAK)" if is_id else "SUBTOTAL (GROSS CONTRACT VALUE)", f"=SUM(K{boq_first_row}:K{boq_last_row})", f"=SUM(L{boq_first_row}:L{boq_last_row})", f"=SUM(M{boq_first_row}:M{boq_last_row})", pal["fill_ivory"], pal["font_bold"], pal["border"]),
        (boq_disc_r, "DISKON KOMERSIAL" if is_id else "COMMERCIAL DISCOUNT", "", "", f"=-M{boq_gross_r}*$E$4", pal["fill_ivory"], pal["font_body"], pal["border"]),
        (boq_net_r, "NILAI KONTRAK NETO (DPP)" if is_id else "NET CONTRACT VALUE (EXCL. VAT)", "", "", f"=M{boq_gross_r}+M{boq_disc_r}", pal["fill_ivory"], pal["font_bold"], pal["border"]),
        (boq_ppn_r, "PPN / VAT" if is_id else "VAT / PPN", "", "", f"=M{boq_net_r}*$E$5", pal["fill_ivory"], pal["font_body"], pal["border"]),
        (boq_grand_r, "GRAND TOTAL (TERMASUK PPN)" if is_id else "GRAND TOTAL (INCL. VAT)", "", "", f"=M{boq_net_r}+M{boq_ppn_r}", pal["fill_brand_soft"], pal["font_ok"], pal["border_total"]),
    ]
    for rr, lbl, fk, fl, fm, fill, fnt, bdr in summary_defs:
        ws2.cell(rr, 4, lbl).font = pal["font_bold"]
        if fk:
            ck = ws2.cell(rr, 11, fk)
            ck.number_format = num_fmt
            ck.alignment = pal["al_right"]
        if fl:
            cl = ws2.cell(rr, 12, fl)
            cl.number_format = num_fmt
            cl.alignment = pal["al_right"]
        cm = ws2.cell(rr, 13, fm)
        cm.number_format = num_fmt
        cm.alignment = pal["al_right"]
        _style_range(ws2, rr, 1, 13, fill=fill, font=fnt, border=bdr)
        ws2.cell(rr, 4).alignment = pal["al_left"]
        ws2.row_dimensions[rr].height = 23 if rr == boq_grand_r else 20

    ws2.freeze_panes = f"A{boq_first_row}"
    ws2.auto_filter.ref = f"A{boq_hdr_row}:M{boq_last_row}"
    _apply_col_widths(ws2, ws2_widths)

    # ---- Sheet 3: Compliance & Clarification ----
    ws3 = wb.create_sheet(title="Compliance & Clarification")
    ws3.sheet_properties.tabColor = "18181B"
    _configure_print(ws3)

    ws3["A1"] = "Matriks Kepatuhan & Daftar Klarifikasi Aanwijzing" if is_id else "Compliance Matrix & Pre-Bid Clarifications"
    ws3["A1"].font = pal["font_title"]

    comp_headers = ["Clause ID", "Category", "Mandatory Level", "Status", "Requirement", "Evidence / Mitigation"]
    ws3_widths = [14, 22, 20, 12, 52, 48]
    for ci, h in enumerate(comp_headers, start=1):
        c = ws3.cell(3, ci, h)
        c.fill = pal["fill_charcoal"]
        c.font = pal["font_hdr"]
        c.alignment = pal["al_center"]
        c.border = pal["border"]
    ws3.row_dimensions[3].height = 24

    r = 4
    for idx, c in enumerate(analysis.compliance_matrix):
        bg = pal["fill_zebra"] if idx % 2 == 1 else None
        ev = _prose(f"{c.evidence_source} | {c.mitigation_note}".strip(" |"))
        req_t = _prose(c.requirement)
        vals = [c.clause_id, c.category, c.mandatory_level, c.status, req_t, ev]
        for ci, val in enumerate(vals, start=1):
            cell = ws3.cell(r, ci, val)
            cell.border = pal["border"]
            cell.alignment = pal["al_center"] if ci in (1, 4) else pal["al_top"]
            if bg:
                cell.fill = bg
            cell.font = (pal["font_ok"] if c.status == "Comply" else (pal["font_warn"] if c.status == "Partial" else pal["font_bad"])) if ci == 4 else (pal["font_bold"] if ci == 1 else pal["font_body"])
        ws3.row_dimensions[r].height = _estimate_row_height([(req_t, ws3_widths[4]), (ev, ws3_widths[5])], min_h=22.0)
        r += 1
    comp_filter_end = max(4, r - 1)

    r += 1
    ws3.cell(r, 1, "PERTANYAAN KLARIFIKASI AANWIJZING" if is_id else "AANWIJZING CLARIFICATION QUESTIONS").font = pal["font_sec"]
    r += 1
    for ci, h in enumerate(["Q ID", "Severity", "Topic", "Risk Reason", "Question Text", "Default Assumption"], start=1):
        c = ws3.cell(r, ci, h)
        c.fill = pal["fill_brand"]
        c.font = pal["font_hdr"]
        c.alignment = pal["al_center"]
        c.border = pal["border"]
    ws3.row_dimensions[r].height = 24
    r += 1
    for idx, q in enumerate(analysis.aanwijzing_questions):
        bg = pal["fill_zebra"] if idx % 2 == 1 else None
        vals = [q.q_id, q.severity, q.topic, _prose(q.risk_reason), _prose(q.question_text), _prose(q.default_assumption)]
        for ci, val in enumerate(vals, start=1):
            cell = ws3.cell(r, ci, val)
            cell.border = pal["border"]
            cell.alignment = pal["al_center"] if ci in (1, 2) else pal["al_top"]
            if bg:
                cell.fill = bg
            cell.font = pal["font_bold"] if ci == 1 else pal["font_body"]
        ws3.row_dimensions[r].height = _estimate_row_height([(vals[3], ws3_widths[3]), (vals[4], ws3_widths[4]), (vals[5], ws3_widths[5])], min_h=24.0)
        r += 1

    ws3.freeze_panes = "A4"
    ws3.auto_filter.ref = f"A3:F{comp_filter_end}"
    _apply_col_widths(ws3, ws3_widths)
    return wb


# ---------------------------------------------------------------------------
# INTERNAL MODE (5-Sheet CFO Deal Desk Financial Model)
# ---------------------------------------------------------------------------

def _build_internal_workbook(
    project: ProjectRecord,
    analysis: RfpAnalysisResult,
    seller: str,
    brand_hex: str,
) -> Workbook:
    wb = Workbook()
    pal = _build_palette(brand_hex)
    curr = analysis.currency
    fin = _compute_commercials(analysis)
    fx_val = fin["fx_rate"]
    fx = fx_val if curr == "USD" else 1.0
    num_fmt = '"Rp "#,##0' if curr == "IDR" else '"$"#,##0'
    dur_lbl = _duration_label(analysis.contract_months, analysis.output_language)
    client_name = project.client_label or project.title

    # Pre-calculate Internal BoQ row coordinates
    hdr_r = 5
    first_r = 6
    n_items = max(1, len(analysis.boq_items))
    last_r = first_r + n_items - 1
    gross_r = last_r + 2
    disc_r = gross_r + 1
    net_r = disc_r + 1
    ppn_r = net_r + 1
    grand_r = ppn_r + 1

    # ---- Sheet 1: Assumptions & FX ----
    ws_a = wb.active
    ws_a.title = "Assumptions & FX"
    ws_a.sheet_properties.tabColor = "2563EB"
    _configure_print(ws_a)

    ws_a["A1"] = f"INTERNAL DEAL DESK MODEL — {client_name}"
    ws_a["A1"].font = pal["font_title"]
    ws_a["A2"] = f"{seller}  ·  CONFIDENTIAL CFO / DEAL DESK ONLY  ·  Blue cells are editable assumptions"
    ws_a["A2"].font = pal["font_subtitle"]

    ws_a["A4"] = "MODEL INPUTS (EDITABLE)"
    ws_a["A4"].font = pal["font_sec"]
    for ci, h in enumerate(["Parameter", "Key", "Value", "Notes"], start=1):
        c = ws_a.cell(5, ci, h)
        c.fill = pal["fill_charcoal"]
        c.font = pal["font_hdr"]
        c.alignment = pal["al_center"]
        c.border = pal["border"]

    inputs = [
        ("Tenor (Months)", "contract_months", analysis.contract_months, "0", "Contract duration in months (drives BoQ & YoY Cashflow)"),
        ("Discount %", "discount_pct", fin["disc_pct"] / 100.0, "0.0%", "Commercial discount off Gross Contract Value"),
        ("PPN %", "ppn_pct", fin["ppn_pct"] / 100.0, "0.0%", "Indonesia VAT / PPN tax rate"),
        ("USD FX Rate", "usd_fx_rate", fx_val, "#,##0", "Reference IDR per 1 USD exchange rate"),
        ("Annual Escalation %", "annual_escalation", 0.03, "0.0%", "Applied to recurring MRC in Years 2–5"),
        ("Target Margin %", "target_margin_pct", 0.30, "0.0%", "Threshold for 'Healthy' guardrail status"),
        ("Tight Margin Threshold %", "tight_margin_pct", 0.18, "0.0%", "Below this triggers 'Approval Needed'"),
    ]
    # Note: Row 6 = Tenor, 7 = Discount, 8 = PPN, 9 = USD FX, 10 = Escalation, 11 = Target Margin, 12 = Tight Margin
    for i, (lbl, key, val, nf, note) in enumerate(inputs, start=6):
        ws_a.cell(i, 1, lbl).font = pal["font_bold"]
        ws_a.cell(i, 1).fill = pal["fill_ivory"]
        ws_a.cell(i, 1).border = pal["border"]
        ws_a.cell(i, 2, key).font = pal["font_body"]
        ws_a.cell(i, 2).border = pal["border"]
        vc = ws_a.cell(i, 3, val)
        vc.font = pal["font_input"]
        vc.fill = pal["fill_input"]
        vc.border = pal["border"]
        vc.alignment = pal["al_right"]
        vc.number_format = nf
        ws_a.cell(i, 4, note).font = pal["font_body"]
        ws_a.cell(i, 4).border = pal["border"]
        ws_a.row_dimensions[i].height = 21

    # Live KPI Summary Card
    ws_a["A14"] = "DEAL DESK EXECUTIVE SNAPSHOT (LIVE)"
    ws_a["A14"].font = pal["font_sec"]
    for ci, h in enumerate(["Metric", "Code", "Live Value", "Governance / Status"], start=1):
        c = ws_a.cell(15, ci, h)
        c.fill = pal["fill_brand"]
        c.font = pal["font_hdr"]
        c.alignment = pal["al_center"]
        c.border = pal["border"]

    snap_rows = [
        ("Net Contract Value (DPP)", "net_tco", f"='Internal BoQ & P&L'!M{net_r}", num_fmt, "Excl. PPN"),
        ("Grand Total (Incl. PPN)", "grand_total", f"='Internal BoQ & P&L'!M{grand_r}", num_fmt, "Customer invoice total"),
        ("Total Contract COGS", "total_cogs", f"='Internal BoQ & P&L'!N{gross_r}", num_fmt, "Direct delivery & license cost"),
        ("Gross Profit (Net - COGS)", "gross_profit", f"='Internal BoQ & P&L'!O{net_r}", num_fmt, "Contribution after discount"),
        ("Blended Gross Margin %", "blended_margin", f"='Internal BoQ & P&L'!P{net_r}", "0.0%", f"=IF(C20>=C11,\"Healthy\",IF(C20>=C12,\"Tight\",\"Approval Needed\"))"),
        ("Guardrail Status", "guardrail", f"='Internal BoQ & P&L'!Q{net_r}", "@", "Auto-computed against thresholds"),
        ("Bid Readiness Score", "bid_readiness", analysis.bid_readiness_score, "0\"/100\"", analysis.bid_recommendation),
        ("LLM Provider Used", "llm_provider", analysis.llm_provider_used, "@", f"Execution mode: {analysis.execution_mode}"),
        ("Catalog SKUs", "catalog_count", f"=COUNTIF('Internal BoQ & P&L'!D{first_r}:D{last_r},\"catalog\")", "0", "Backed by Seller Catalog"),
        ("AI Estimate SKUs", "ai_est_count", f"=COUNTIF('Internal BoQ & P&L'!D{first_r}:D{last_r},\"ai_estimate\")", "0", "Validate before final quote"),
    ]
    for off, (lbl, code, val, nf, note) in enumerate(snap_rows):
        rr = 16 + off
        ws_a.cell(rr, 1, lbl).font = pal["font_bold"]
        ws_a.cell(rr, 1).fill = pal["fill_ivory"]
        ws_a.cell(rr, 1).border = pal["border"]
        ws_a.cell(rr, 2, code).font = pal["font_body"]
        ws_a.cell(rr, 2).border = pal["border"]
        vc = ws_a.cell(rr, 3, val)
        vc.font = pal["font_bold"]
        vc.number_format = nf
        vc.alignment = pal["al_right"]
        vc.border = pal["border"]
        nc = ws_a.cell(rr, 4, note)
        nc.font = pal["font_bold"] if off in (4, 5, 6) else pal["font_body"]
        nc.border = pal["border"]
        ws_a.row_dimensions[rr].height = 20

    _apply_col_widths(ws_a, [28, 19, 22, 46])

    # ---- Sheet 2: Internal BoQ & P&L (100% Live Margin & Guardrail Formulas!) ----
    ws_b = wb.create_sheet(title="Internal BoQ & P&L")
    ws_b.sheet_properties.tabColor = pal["brand_hex"]
    _configure_print(ws_b)

    ws_b["A1"] = f"Internal BoQ & P&L Model ({dur_lbl}) — {client_name}"
    ws_b["A1"].font = pal["font_title"]
    ws_b["A2"] = f"Currency: {curr}  ·  Tenor, Discount, PPN & Thresholds linked live to 'Assumptions & FX'"
    ws_b["A2"].font = pal["font_subtitle"]

    boq_h = [
        "SKU", "Treatment", "Solution Name", "Source", "Billing",
        "Qty", "Unit",
        f"Unit OTC ({curr})", f"Unit MRC/Mo ({curr})", f"Unit COGS ({curr})",
        f"Total OTC ({curr})", f"Total MRC/Mo ({curr})",
        f"Line Revenue ({curr})", f"Line COGS ({curr})",
        f"Gross Profit ({curr})", "Margin %", "Guardrail",
    ]
    b_widths = [15, 16, 32, 13, 13, 7, 11, 17, 17, 17, 18, 18, 20, 19, 19, 11, 16]
    for ci, h in enumerate(boq_h, start=1):
        c = ws_b.cell(hdr_r, ci, h)
        c.fill = pal["fill_charcoal"]
        c.font = pal["font_hdr"]
        c.alignment = pal["al_center"]
        c.border = pal["border"]
    ws_b.row_dimensions[hdr_r].height = 28

    for idx, b in enumerate(analysis.boq_items):
        r = first_r + idx
        bg = pal["fill_zebra"] if idx % 2 == 1 else None
        lc = float(getattr(b, "line_cogs_idr", 0.0) or 0.0)
        if lc <= 0:
            lc = float(b.line_total_idr) * float(getattr(b, "delivery_cost_ratio", 0.58) or 0.58)
        uc = float(getattr(b, "unit_cogs_idr", 0.0) or 0.0)
        if uc <= 0:
            uc = lc / max(float(b.unit_count), 1.0)

        vals = [
            b.matched_sku, b.treatment, b.solution_name, b.pricing_source, b.billing_model,
            b.unit_count, b.unit_label,
            round(b.unit_otc_idr / fx, 2), round(b.unit_monthly_idr / fx, 2), round(uc / fx, 2),
            f"=F{r}*H{r}", f"=F{r}*I{r}",
            f"=K{r}+(L{r}*'Assumptions & FX'!$C$6)",
            f"=F{r}*J{r}",
            f"=M{r}-N{r}",
            f"=IF(M{r}=0,0,(M{r}-N{r})/M{r})",
            f"=IF(P{r}>='Assumptions & FX'!$C$11,\"Healthy\",IF(P{r}>='Assumptions & FX'!$C$12,\"Tight\",\"Approval Needed\"))",
        ]
        for ci, val in enumerate(vals, start=1):
            cell = ws_b.cell(r, ci, val)
            cell.border = pal["border"]
            cell.font = pal["font_bold"] if ci in (13, 16) else pal["font_body"]
            if bg:
                cell.fill = bg
            if ci in (4, 5, 7, 17):
                cell.alignment = pal["al_center"]
            elif ci == 6:
                cell.alignment = pal["al_right"]
                cell.number_format = "#,##0.##"
            elif ci in (8, 9, 10, 11, 12, 13, 14, 15):
                cell.alignment = pal["al_right"]
                cell.number_format = num_fmt
            elif ci == 16:
                cell.alignment = pal["al_right"]
                cell.number_format = "0.0%"
            else:
                cell.alignment = pal["al_left"]
        ws_b.row_dimensions[r].height = _estimate_row_height([(b.solution_name, b_widths[2])], min_h=22.0)

    # Gross / Discount / Net / PPN / Grand Total rows (100% live formulas!)
    tots = [
        (gross_r, "GROSS CONTRACT VALUE", f"=SUM(K{first_r}:K{last_r})", f"=SUM(L{first_r}:L{last_r})", f"=SUM(M{first_r}:M{last_r})", f"=SUM(N{first_r}:N{last_r})", f"=M{gross_r}-N{gross_r}", f"=IF(M{gross_r}=0,0,(M{gross_r}-N{gross_r})/M{gross_r})", f"=IF(P{gross_r}>='Assumptions & FX'!$C$11,\"Healthy\",IF(P{gross_r}>='Assumptions & FX'!$C$12,\"Tight\",\"Approval Needed\"))", pal["fill_ivory"], pal["border"]),
        (disc_r, "COMMERCIAL DISCOUNT", "", "", f"=-M{gross_r}*'Assumptions & FX'!$C$7", "", "", "", "", pal["fill_ivory"], pal["border"]),
        (net_r, "NET CONTRACT VALUE (DPP)", "", "", f"=M{gross_r}+M{disc_r}", f"=N{gross_r}", f"=M{net_r}-N{net_r}", f"=IF(M{net_r}=0,0,(M{net_r}-N{net_r})/M{net_r})", f"=IF(P{net_r}>='Assumptions & FX'!$C$11,\"Healthy\",IF(P{net_r}>='Assumptions & FX'!$C$12,\"Tight\",\"Approval Needed\"))", pal["fill_brand_soft"], pal["border_total"]),
        (ppn_r, "PPN / VAT", "", "", f"=M{net_r}*'Assumptions & FX'!$C$8", "", "", "", "", pal["fill_ivory"], pal["border"]),
        (grand_r, "GRAND TOTAL (INCL. PPN)", "", "", f"=M{net_r}+M{ppn_r}", "", "", "", "", pal["fill_brand_soft"], pal["border_total"]),
    ]
    for rr, lbl, fk, fl, fm, fn, fo, fp, fq, fill, bdr in tots:
        ws_b.cell(rr, 3, lbl)
        for ci, val, nf in (
            (11, fk, num_fmt), (12, fl, num_fmt), (13, fm, num_fmt),
            (14, fn, num_fmt), (15, fo, num_fmt), (16, fp, "0.0%"), (17, fq, "@"),
        ):
            if val != "":
                cc = ws_b.cell(rr, ci, val)
                cc.number_format = nf
                cc.alignment = pal["al_center"] if ci == 17 else pal["al_right"]
        _style_range(ws_b, rr, 1, 17, fill=fill, font=pal["font_bold"], border=bdr)
        ws_b.cell(rr, 3).alignment = pal["al_left"]
        ws_b.row_dimensions[rr].height = 22 if rr in (net_r, grand_r) else 20

    ws_b.freeze_panes = f"A{first_r}"
    ws_b.auto_filter.ref = f"A{hdr_r}:Q{last_r}"
    _apply_col_widths(ws_b, b_widths)

    # ---- Sheet 3: Cashflow YoY (Y1-Y5) ----
    ws_c = wb.create_sheet(title="Cashflow YoY (Y1-Y5)")
    ws_c.sheet_properties.tabColor = "047857"
    _configure_print(ws_c)

    ws_c["A1"] = f"5-Year Cashflow & Revenue Phasing ({curr})"
    ws_c["A1"].font = pal["font_title"]
    ws_c["A2"] = "Phases OTC in Year 1 and escalated recurring MRC across active contract months (linked live to 'Assumptions & FX' & 'Internal BoQ & P&L')"
    ws_c["A2"].font = pal["font_subtitle"]

    cf_hdrs = ["Line Item", "Year 1", "Year 2", "Year 3", "Year 4", "Year 5", "5-Yr Total"]
    for ci, h in enumerate(cf_hdrs, start=1):
        c = ws_c.cell(4, ci, h)
        c.fill = pal["fill_charcoal"]
        c.font = pal["font_hdr"]
        c.alignment = pal["al_center"]
        c.border = pal["border"]

    # Row 5: Active Months per Year
    ws_c.cell(5, 1, "Active Contract Months").font = pal["font_bold"]
    for y in range(1, 6):
        col = y + 1
        ws_c.cell(5, col, f"=MAX(0,MIN(12,'Assumptions & FX'!$C$6-{(y-1)*12}))").number_format = "0"
    ws_c.cell(5, 7, "=SUM(B5:F5)").number_format = "0"
    _style_range(ws_c, 5, 1, 7, fill=pal["fill_ivory"], font=pal["font_bold"], border=pal["border"], align=pal["al_right"])
    ws_c.cell(5, 1).alignment = pal["al_left"]

    # Row 6: OTC Revenue (Y1 only)
    ws_c.cell(6, 1, "OTC Revenue (One-Time)")
    ws_c.cell(6, 2, f"='Internal BoQ & P&L'!K{gross_r}*(1-'Assumptions & FX'!$C$7)")
    for col in range(3, 7):
        ws_c.cell(6, col, 0)
    ws_c.cell(6, 7, "=SUM(B6:F6)")

    # Row 7: Escalated MRC Revenue
    ws_c.cell(7, 1, "Recurring MRC Revenue (Escalated)")
    for y in range(1, 6):
        col = y + 1
        cl = get_column_letter(col)
        ws_c.cell(7, col, f"='Internal BoQ & P&L'!L{gross_r}*(1-'Assumptions & FX'!$C$7)*{cl}5*((1+'Assumptions & FX'!$C$10)^{y-1})")
    ws_c.cell(7, 7, "=SUM(B7:F7)")

    # Row 8: Total Revenue
    ws_c.cell(8, 1, "Total Net Revenue (Excl. PPN)")
    for col in range(2, 7):
        cl = get_column_letter(col)
        ws_c.cell(8, col, f"={cl}6+{cl}7")
    ws_c.cell(8, 7, "=SUM(B8:F8)")

    # Row 9: Estimated COGS (Phased pro-rata by active revenue share)
    ws_c.cell(9, 1, "Estimated COGS (Delivery & Licenses)")
    for col in range(2, 7):
        cl = get_column_letter(col)
        ws_c.cell(9, col, f"=IF($G$8=0,0,'Internal BoQ & P&L'!N{gross_r}*({cl}8/$G$8))")
    ws_c.cell(9, 7, "=SUM(B9:F9)")

    # Row 10: Gross Profit
    ws_c.cell(10, 1, "Gross Profit (Cash Contribution)")
    for col in range(2, 7):
        cl = get_column_letter(col)
        ws_c.cell(10, col, f"={cl}8-{cl}9")
    ws_c.cell(10, 7, "=SUM(B10:F10)")

    # Row 11: Gross Margin %
    ws_c.cell(11, 1, "Gross Margin %")
    for col in range(2, 8):
        cl = get_column_letter(col)
        ws_c.cell(11, col, f"=IF({cl}8=0,0,{cl}10/{cl}8)")

    # Row 12: Cumulative Revenue
    ws_c.cell(12, 1, "Cumulative Net Revenue")
    ws_c.cell(12, 2, "=B8")
    for col in range(3, 7):
        cl = get_column_letter(col)
        pcl = get_column_letter(col - 1)
        ws_c.cell(12, col, f"={pcl}12+{cl}8")
    ws_c.cell(12, 7, "=F12")

    # Row 13: Cumulative Gross Profit
    ws_c.cell(13, 1, "Cumulative Gross Profit")
    ws_c.cell(13, 2, "=B10")
    for col in range(3, 7):
        cl = get_column_letter(col)
        pcl = get_column_letter(col - 1)
        ws_c.cell(13, col, f"={pcl}13+{cl}10")
    ws_c.cell(13, 7, "=F13")

    for rr in range(6, 14):
        is_hi = rr in (8, 10, 13)
        is_pct = rr == 11
        fill = pal["fill_brand_soft"] if rr == 10 else (pal["fill_ivory"] if is_hi else None)
        _style_range(ws_c, rr, 1, 7, fill=fill, font=pal["font_bold"] if is_hi or is_pct else pal["font_body"], border=pal["border_total"] if rr in (8, 10) else pal["border"])
        ws_c.cell(rr, 1).alignment = pal["al_left"]
        for col in range(2, 8):
            c = ws_c.cell(rr, col)
            c.alignment = pal["al_right"]
            c.number_format = "0.0%" if is_pct else num_fmt
        ws_c.row_dimensions[rr].height = 21

    ws_c.freeze_panes = "B5"
    _apply_col_widths(ws_c, [34, 18, 18, 18, 18, 18, 20])

    # ---- Sheet 4: Discount Sensitivity (0% / 5% / 10% / 15% / 20%) ----
    ws_s = wb.create_sheet(title="Discount Sensitivity")
    ws_s.sheet_properties.tabColor = "D97706"
    _configure_print(ws_s)

    ws_s["A1"] = "Discount Sensitivity & Approval Matrix (Live Formulas)"
    ws_s["A1"].font = pal["font_title"]
    ws_s["A2"] = "Evaluates 0% to 20% commercial discounts against live Gross Revenue, COGS & margin guardrails"
    ws_s["A2"].font = pal["font_subtitle"]

    sens_hdrs = [
        "Discount %", f"Discount Amt ({curr})", f"Net TCO / DPP ({curr})",
        f"PPN ({curr})", f"Grand Total ({curr})", f"Total COGS ({curr})",
        f"Gross Profit ({curr})", "Blended Margin %", "Approval Status",
    ]
    for ci, h in enumerate(sens_hdrs, start=1):
        c = ws_s.cell(4, ci, h)
        c.fill = pal["fill_charcoal"]
        c.font = pal["font_hdr"]
        c.alignment = pal["al_center"]
        c.border = pal["border"]

    for i, d_pct in enumerate((0.0, 0.05, 0.10, 0.15, 0.20)):
        rr = 5 + i
        bg = pal["fill_zebra"] if i % 2 == 1 else None
        ws_s.cell(rr, 1, d_pct).number_format = "0.0%"
        ws_s.cell(rr, 2, f"='Internal BoQ & P&L'!$M${gross_r}*A{rr}").number_format = num_fmt
        ws_s.cell(rr, 3, f"='Internal BoQ & P&L'!$M${gross_r}-B{rr}").number_format = num_fmt
        ws_s.cell(rr, 4, f"=C{rr}*'Assumptions & FX'!$C$8").number_format = num_fmt
        ws_s.cell(rr, 5, f"=C{rr}+D{rr}").number_format = num_fmt
        ws_s.cell(rr, 6, f"='Internal BoQ & P&L'!$N${gross_r}").number_format = num_fmt
        ws_s.cell(rr, 7, f"=C{rr}-F{rr}").number_format = num_fmt
        ws_s.cell(rr, 8, f"=IF(C{rr}=0,0,G{rr}/C{rr})").number_format = "0.0%"
        ws_s.cell(rr, 9, f"=IF(H{rr}>='Assumptions & FX'!$C$11,\"Healthy\",IF(H{rr}>='Assumptions & FX'!$C$12,\"Tight\",\"Approval Needed\"))")
        _style_range(ws_s, rr, 1, 9, fill=bg, font=pal["font_bold"] if i == 0 else pal["font_body"], border=pal["border"])
        for ci in range(1, 9):
            ws_s.cell(rr, ci).alignment = pal["al_right"]
        ws_s.cell(rr, 9).alignment = pal["al_center"]
        ws_s.cell(rr, 8).font = pal["font_bold"]
        ws_s.row_dimensions[rr].height = 22

    ws_s.freeze_panes = "A5"
    _apply_col_widths(ws_s, [13, 19, 21, 18, 21, 19, 19, 16, 19])

    # ---- Sheet 5: Compliance & Risks ----
    ws_r = wb.create_sheet(title="Compliance & Risks")
    ws_r.sheet_properties.tabColor = "18181B"
    _configure_print(ws_r)

    ws_r["A1"] = "Compliance Matrix, Aanwijzing Q&A & Risk Register"
    ws_r["A1"].font = pal["font_title"]

    r_widths = [14, 20, 18, 13, 52, 48]
    for ci, h in enumerate(["ID", "Category / Type", "Level / Severity", "Status", "Requirement / Question / Risk", "Evidence / Assumption / Mitigation"], start=1):
        c = ws_r.cell(3, ci, h)
        c.fill = pal["fill_charcoal"]
        c.font = pal["font_hdr"]
        c.alignment = pal["al_center"]
        c.border = pal["border"]

    rr = 4
    for idx, c in enumerate(analysis.compliance_matrix):
        bg = pal["fill_zebra"] if idx % 2 == 1 else None
        ev = f"{c.evidence_source} | {c.mitigation_note}".strip(" |")
        vals = [c.clause_id, f"Compliance · {c.category}", c.mandatory_level, c.status, c.requirement, ev]
        for ci, val in enumerate(vals, start=1):
            cell = ws_r.cell(rr, ci, val)
            cell.border = pal["border"]
            cell.alignment = pal["al_center"] if ci in (1, 4) else pal["al_top"]
            if bg:
                cell.fill = bg
            cell.font = pal["font_bold"] if ci in (1, 4) else pal["font_body"]
        ws_r.row_dimensions[rr].height = _estimate_row_height([(c.requirement, r_widths[4]), (ev, r_widths[5])], min_h=22.0)
        rr += 1
    for q in analysis.aanwijzing_questions:
        vals = [q.q_id, f"Aanwijzing · {q.topic}", q.severity, "Open", q.question_text, q.default_assumption]
        for ci, val in enumerate(vals, start=1):
            cell = ws_r.cell(rr, ci, val)
            cell.border = pal["border"]
            cell.fill = pal["fill_ivory"]
            cell.alignment = pal["al_center"] if ci in (1, 4) else pal["al_top"]
            cell.font = pal["font_bold"] if ci == 1 else pal["font_body"]
        ws_r.row_dimensions[rr].height = _estimate_row_height([(q.question_text, r_widths[4]), (q.default_assumption, r_widths[5])], min_h=22.0)
        rr += 1
    for rk in analysis.risk_register:
        vals = [rk.risk_id, f"Risk · {rk.category}", rk.severity, "Tracked", rk.description, rk.mitigation]
        for ci, val in enumerate(vals, start=1):
            cell = ws_r.cell(rr, ci, val)
            cell.border = pal["border"]
            cell.fill = pal["fill_rose_soft"] if rk.severity == "High" else pal["fill_amber_soft"]
            cell.alignment = pal["al_center"] if ci in (1, 4) else pal["al_top"]
            cell.font = pal["font_bold"] if ci == 1 else pal["font_body"]
        ws_r.row_dimensions[rr].height = _estimate_row_height([(rk.description, r_widths[4]), (rk.mitigation, r_widths[5])], min_h=22.0)
        rr += 1

    ws_r.freeze_panes = "A4"
    ws_r.auto_filter.ref = f"A3:F{max(4, rr - 1)}"
    _apply_col_widths(ws_r, r_widths)
    return wb


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

def analysis_to_xlsx_bytes(
    project: ProjectRecord,
    analysis: RfpAnalysisResult,
    mode: str = "client",
    seller_profile: Any = None,
) -> bytes:
    """Generate a Dual-Mode Excel workbook ('client' procurement pack | 'internal' 5-sheet CFO model)."""
    is_internal = (mode or "client").strip().lower() == "internal"
    seller = (
        str(_prof_get(seller_profile, "company_name", "") or "").strip()
        or analysis.seller_company_name
        or "Enterprise Solution Team"
    )
    brand_hex = _brand_hex(seller_profile)
    wb = (
        _build_internal_workbook(project, analysis, seller, brand_hex)
        if is_internal
        else _build_client_workbook(project, analysis, seller, brand_hex)
    )
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
