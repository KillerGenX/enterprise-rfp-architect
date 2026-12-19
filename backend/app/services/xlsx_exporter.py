"""Commercial BOM & 3-Year TCO Excel (.xlsx) Workbook Exporter with Live Formulas."""

from __future__ import annotations

import io

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

from app.schemas.rfp import SolutionBlueprintResponse


def blueprint_to_xlsx_bytes(bp: SolutionBlueprintResponse) -> bytes:
    """Export an editable Excel BOM & Financial Model containing live Excel formulas."""
    wb = Workbook()
    tco = bp.tco_financials
    cur = tco.currency
    is_id = bp.output_language == "id"
    num_fmt = '#,##0' if cur == "IDR" else '"$"#,##0'

    # Styles
    fill_hdr = PatternFill(start_color="0B0F17", end_color="0B0F17", fill_type="solid")
    fill_sub = PatternFill(start_color="F0FDFA", end_color="F0FDFA", fill_type="solid")
    font_hdr = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
    font_bold = Font(name="Calibri", size=10, bold=True, color="0B0F17")
    font_title = Font(name="Calibri", size=14, bold=True, color="0F766E")
    thin = Side(border_style="thin", color="CBD5E1")
    border_all = Border(left=thin, right=thin, top=thin, bottom=thin)

    # ------------------------------------------------------------------
    # Sheet 1: Commercial BOM & TCO
    # ------------------------------------------------------------------
    ws = wb.active
    ws.title = "Commercial BOM & TCO"

    ws["A1"] = f"{'Simulasi Komersial TCO & BOM' if is_id else 'Commercial TCO & BOM Model'} — {bp.client_label}"
    ws["A1"].font = font_title
    ws["A2"] = "Blueprint ID"
    ws["B2"] = bp.blueprint_id
    ws["A3"] = "Tenor Kontrak (Bulan)" if is_id else "Contract Term (Months)"
    ws["B3"] = tco.contract_months
    ws["D2"] = "Mata Uang" if is_id else "Currency"
    ws["E2"] = cur
    ws["D3"] = "Diskon (%)" if is_id else "Discount (%)"
    ws["E3"] = tco.discount_pct / 100.0
    ws["E3"].number_format = "0.0%"

    headers = [
        "Service ID",
        "Nama Layanan" if is_id else "Service Name",
        "Satuan" if is_id else "Unit",
        "Qty",
        f"Unit CAPEX ({cur})",
        f"Unit OPEX/Bln ({cur})",
        f"Total CAPEX ({cur})",
        f"Total OPEX/Bln ({cur})",
        f"Gross Term TCO ({cur})",
        "Margin SKU (%)",
    ]
    start_row = 5
    for col_idx, h in enumerate(headers, start=1):
        cell = ws.cell(row=start_row, column=col_idx, value=h)
        cell.fill = fill_hdr
        cell.font = font_hdr
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = border_all

    curr_row = start_row + 1
    for li in tco.line_items:
        unit_capex = li.one_time_capex / li.quantity if li.quantity else 0
        unit_opex = li.monthly_opex / li.quantity if li.quantity else 0

        ws.cell(row=curr_row, column=1, value=li.service_id)
        ws.cell(row=curr_row, column=2, value=li.name)
        ws.cell(row=curr_row, column=3, value=li.unit)
        ws.cell(row=curr_row, column=4, value=li.quantity)
        ws.cell(row=curr_row, column=5, value=round(unit_capex, 2)).number_format = num_fmt
        ws.cell(row=curr_row, column=6, value=round(unit_opex, 2)).number_format = num_fmt
        # Live Excel formulas!
        ws.cell(row=curr_row, column=7, value=f"=D{curr_row}*E{curr_row}").number_format = num_fmt
        ws.cell(row=curr_row, column=8, value=f"=D{curr_row}*F{curr_row}").number_format = num_fmt
        ws.cell(row=curr_row, column=9, value=f"=G{curr_row}+(H{curr_row}*$B$3)").number_format = num_fmt
        ws.cell(row=curr_row, column=10, value=li.gross_margin_pct / 100.0).number_format = "0.0%"

        for c_i in range(1, 11):
            ws.cell(row=curr_row, column=c_i).border = border_all
        curr_row += 1

    last_item_row = curr_row - 1
    # Totals with live Excel formulas
    gross_row = curr_row + 1
    ws.cell(row=gross_row, column=2, value="GROSS TOTAL TCO").font = font_bold
    ws.cell(row=gross_row, column=7, value=f"=SUM(G6:G{last_item_row})").number_format = num_fmt
    ws.cell(row=gross_row, column=8, value=f"=SUM(H6:H{last_item_row})").number_format = num_fmt
    ws.cell(row=gross_row, column=9, value=f"=SUM(I6:I{last_item_row})").number_format = num_fmt

    disc_row = gross_row + 1
    ws.cell(row=disc_row, column=2, value="DISKON KOMERSIAL" if is_id else "COMMERCIAL DISCOUNT").font = font_bold
    ws.cell(row=disc_row, column=9, value=f"=-I{gross_row}*$E$3").number_format = num_fmt

    net_row = disc_row + 1
    ws.cell(row=net_row, column=2, value="NET CONTRACT TCO").font = font_bold
    ws.cell(row=net_row, column=9, value=f"=I{gross_row}+I{disc_row}").number_format = num_fmt
    for c_i in range(1, 11):
        ws.cell(row=net_row, column=c_i).fill = fill_sub
        ws.cell(row=net_row, column=c_i).font = font_bold
        ws.cell(row=net_row, column=c_i).border = border_all

    widths = [16, 40, 24, 8, 18, 18, 18, 18, 22, 15]
    for idx, w in enumerate(widths, start=1):
        ws.column_dimensions[ws.cell(row=1, column=idx).column_letter].width = w

    # ------------------------------------------------------------------
    # Sheet 2: Requirements & Risks
    # ------------------------------------------------------------------
    ws2 = wb.create_sheet(title="Requirements & Risks")
    ws2.append(["ID", "Domain / Category", "Priority / Severity", "Description", "Mitigation / Tags"])
    for c_i in range(1, 6):
        c = ws2.cell(row=1, column=c_i)
        c.fill = fill_hdr
        c.font = font_hdr
    for req in bp.requirements:
        ws2.append([req.req_id, req.domain, req.priority, req.summary, ", ".join(req.compliance_tags)])
    for risk in bp.risk_register:
        ws2.append([risk.risk_id, risk.category, risk.severity, risk.description, risk.mitigation])

    for idx, w in enumerate([12, 26, 18, 52, 48], start=1):
        ws2.column_dimensions[ws2.cell(row=1, column=idx).column_letter].width = w

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
