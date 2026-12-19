"""3-Sheet Editable Commercial BoQ, Compliance Matrix & Aanwijzing Excel (.xlsx) Exporter with Live Formulas (v5.0)."""

from __future__ import annotations

import io
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

from app.schemas.rfp import ProjectRecord, RfpAnalysisResult


def analysis_to_xlsx_bytes(project: ProjectRecord, analysis: RfpAnalysisResult) -> bytes:
    wb = Workbook()
    cur = analysis.currency
    fx = 1.0 if cur == "IDR" else 16_000.0
    num_fmt = '#,##0' if cur == "IDR" else '"$"#,##0'

    fill_hdr = PatternFill(start_color="0B1220", end_color="0B1220", fill_type="solid")
    fill_sub = PatternFill(start_color="ECFDF5", end_color="ECFDF5", fill_type="solid")
    font_hdr = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
    font_bold = Font(name="Calibri", size=10, bold=True, color="0B1220")
    font_title = Font(name="Calibri", size=14, bold=True, color="059669")
    thin = Side(border_style="thin", color="CBD5E1")
    border_all = Border(left=thin, right=thin, top=thin, bottom=thin)

    # Sheet 1: Commercial BoQ & P&L (with Live Formulas!)
    ws = wb.active
    ws.title = "Commercial BoQ & P&L"
    ws["A1"] = f"Commercial BoQ & TCO Model — {project.client_label or project.title}"
    ws["A1"].font = font_title
    ws["A2"] = "Project ID"
    ws["B2"] = project.id
    ws["A3"] = "Tenor Kontrak (Bulan)"
    ws["B3"] = analysis.contract_months
    ws["D2"] = "Mata Uang"
    ws["E2"] = cur
    ws["D3"] = "Diskon (%)"
    ws["E3"] = analysis.discount_pct / 100.0
    ws["E3"].number_format = "0.0%"

    headers = [
        "SKU", "Treatment", "Nama Solusi", "Sumber Harga", "Billing", "Qty", "Satuan",
        f"Unit OTC ({cur})", f"Unit MRC/Bln ({cur})", f"Total OTC ({cur})", f"Total MRC/Bln ({cur})",
        f"Gross Contract ({cur})", "Gross Margin (%)",
    ]
    start_row = 5
    for c_idx, h in enumerate(headers, start=1):
        cell = ws.cell(row=start_row, column=c_idx, value=h)
        cell.fill = fill_hdr
        cell.font = font_hdr
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = border_all

    r = start_row + 1
    for b in analysis.boq_items:
        ws.cell(row=r, column=1, value=b.matched_sku)
        ws.cell(row=r, column=2, value=b.treatment)
        ws.cell(row=r, column=3, value=b.solution_name)
        ws.cell(row=r, column=4, value=b.pricing_source)
        ws.cell(row=r, column=5, value=b.billing_model)
        ws.cell(row=r, column=6, value=b.unit_count)
        ws.cell(row=r, column=7, value=b.unit_label)
        ws.cell(row=r, column=8, value=round(b.unit_otc_idr / fx, 2)).number_format = num_fmt
        ws.cell(row=r, column=9, value=round(b.unit_monthly_idr / fx, 2)).number_format = num_fmt
        ws.cell(row=r, column=10, value=f"=F{r}*H{r}").number_format = num_fmt
        ws.cell(row=r, column=11, value=f"=F{r}*I{r}").number_format = num_fmt
        ws.cell(row=r, column=12, value=f"=J{r}+(K{r}*$B$3)").number_format = num_fmt
        ws.cell(row=r, column=13, value=b.gross_margin_pct / 100.0).number_format = "0.0%"
        for ci in range(1, 14):
            ws.cell(row=r, column=ci).border = border_all
        r += 1

    last_r = max(start_row + 1, r - 1)
    gross_r = r + 1
    ws.cell(row=gross_r, column=3, value="GROSS CONTRACT VALUE").font = font_bold
    ws.cell(row=gross_r, column=10, value=f"=SUM(J6:J{last_r})").number_format = num_fmt
    ws.cell(row=gross_r, column=11, value=f"=SUM(K6:K{last_r})").number_format = num_fmt
    ws.cell(row=gross_r, column=12, value=f"=SUM(L6:L{last_r})").number_format = num_fmt

    disc_r = gross_r + 1
    ws.cell(row=disc_r, column=3, value="COMMERCIAL DISCOUNT").font = font_bold
    ws.cell(row=disc_r, column=12, value=f"=-L{gross_r}*$E$3").number_format = num_fmt

    net_r = disc_r + 1
    ws.cell(row=net_r, column=3, value="NET CONTRACT VALUE").font = font_bold
    ws.cell(row=net_r, column=12, value=f"=L{gross_r}+L{disc_r}").number_format = num_fmt
    ws.cell(row=net_r, column=13, value=analysis.blended_margin_pct / 100.0).number_format = "0.0%"
    for ci in range(1, 14):
        ws.cell(row=net_r, column=ci).fill = fill_sub
        ws.cell(row=net_r, column=ci).font = font_bold
        ws.cell(row=net_r, column=ci).border = border_all

    for idx, w in enumerate([16, 18, 38, 14, 14, 8, 14, 18, 18, 18, 18, 22, 14], start=1):
        ws.column_dimensions[ws.cell(row=1, column=idx).column_letter].width = w

    # Sheet 2: Compliance Matrix
    ws2 = wb.create_sheet(title="Compliance Matrix")
    ws2.append(["Clause ID", "Category", "Mandatory Level", "Status", "Requirement", "Evidence / Mitigation"])
    for ci in range(1, 7):
        ws2.cell(row=1, column=ci).fill = fill_hdr
        ws2.cell(row=1, column=ci).font = font_hdr
    for c in analysis.compliance_matrix:
        ws2.append([c.clause_id, c.category, c.mandatory_level, c.status, c.requirement, f"{c.evidence_source} | {c.mitigation_note}".strip(" |")])
    for idx, w in enumerate([14, 24, 20, 12, 52, 48], start=1):
        ws2.column_dimensions[ws2.cell(row=1, column=idx).column_letter].width = w

    # Sheet 3: Aanwijzing & Risks
    ws3 = wb.create_sheet(title="Aanwijzing & Risks")
    ws3.append(["ID", "Type", "Severity", "Topic / Category", "Question / Risk", "Default Assumption / Mitigation"])
    for ci in range(1, 7):
        ws3.cell(row=1, column=ci).fill = fill_hdr
        ws3.cell(row=1, column=ci).font = font_hdr
    for q in analysis.aanwijzing_questions:
        ws3.append([q.q_id, "Aanwijzing Q&A", q.severity, q.topic, q.question_text, q.default_assumption])
    for rk in analysis.risk_register:
        ws3.append([rk.risk_id, "Risk Register", rk.severity, rk.category, rk.description, rk.mitigation])
    for idx, w in enumerate([14, 18, 12, 26, 52, 48], start=1):
        ws3.column_dimensions[ws3.cell(row=1, column=idx).column_letter].width = w

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
