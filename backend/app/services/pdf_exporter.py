"""Formal Enterprise Technical & Commercial Proposal (.pdf A4) Exporter (v6.0).

Supports Dual-Mode output:
- mode="client": Strictly client-safe (zero internal margin/COGS/guardrail/readiness/AI metadata).
- mode="internal": Deal Desk edition including margin, COGS, guardrail, readiness, and 3-persona critique.
"""

from __future__ import annotations

import base64
import datetime as dt
import io
import re
from typing import Any
from xml.sax.saxutils import escape

from PIL import Image as PILImage
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as rl_canvas
from reportlab.platypus import (
    HRFlowable,
    Image as RLImage,
    KeepTogether,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from app.schemas.rfp import ProjectRecord, RfpAnalysisResult
from app.services.diagram_renderer import parse_hex_rgb, render_architecture_diagram_png, tint_rgb
from app.services.rfp_pipeline import _duration_label

# ---------------------------------------------------------------------------
# Shared Helpers (Safe Profile, Brand Palette, Formatting, Client Sanitizer)
# ---------------------------------------------------------------------------

def _prof_get(profile: Any, key: str, default: Any = "") -> Any:
    if profile is None:
        return default
    if isinstance(profile, dict):
        return profile.get(key, default)
    return getattr(profile, key, default)


def _brand_hex(profile: Any) -> str:
    raw = str(_prof_get(profile, "brand_color", "#059669") or "#059669").strip()
    if re.fullmatch(r"#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3}", raw):
        return raw
    return "#059669"


def _rgb_to_hex(rgb: tuple[int, int, int]) -> str:
    return f"#{rgb[0]:02x}{rgb[1]:02x}{rgb[2]:02x}"


def _decode_logo_bytes(data_url: str) -> bytes | None:
    if not data_url or not isinstance(data_url, str):
        return None
    raw = data_url.strip()
    try:
        if "," in raw and raw.lower().startswith("data:image"):
            raw = raw.split(",", 1)[1]
        data = base64.b64decode(raw, validate=False)
        if len(data) < 24:
            return None
        with PILImage.open(io.BytesIO(data)) as im:
            im.verify()
        return data
    except Exception:
        return None


def _fmt_exact_money(idr: float, currency: str = "IDR", fx_rate: float = 16_000.0) -> str:
    """Exact non-wrapping currency string (e.g. 'Rp 12.500.000.000' or '$781,250')."""
    if currency == "USD":
        val = idr / max(fx_rate, 1.0)
        return f"${val:,.0f}"
    rounded = int(round(idr))
    sign = "-" if rounded < 0 else ""
    body = f"{abs(rounded):,}".replace(",", ".")
    return f"{sign}Rp\u00a0{body}"


def _sanitize_client_prose(text: str, llm_provider: str = "") -> str:
    """Remove any accidental internal margin/readiness/AI metadata from prose."""
    if not text:
        return ""
    out = str(text)
    # Strip parenthetical margin/readiness snippets like "(Gross Margin 42.1%)"
    out = re.sub(
        r"\s*\([^)]*(?:gross\s+margin|blended\s+margin|margin\s+\d|bid\s+readiness|margin\s+guardrail|delivery\s+cost|ai_estimate)[^)]*\)",
        "",
        out,
        flags=re.IGNORECASE,
    )
    out = re.sub(
        r"\b(?:gross\s+margin|blended\s+margin|delivery\s+cost\s+ratio|unit\s+cogs|line\s+cogs|bid\s+readiness(?:\s+score)?|bid\s+recommendation|margin\s+guardrail(?:\s+status)?)\s*[:=]?\s*[^.,;\n]*",
        "",
        out,
        flags=re.IGNORECASE,
    )
    out = re.sub(r"\bai_estimate\b", "standard estimate", out, flags=re.IGNORECASE)
    if llm_provider and llm_provider not in {"", "deterministic-python"}:
        out = out.replace(llm_provider, "")
    out = re.sub(r"\s{2,}", " ", out)
    out = re.sub(r"\s+\.", ".", out)
    return out.strip()


def _compute_commercials(analysis: RfpAnalysisResult) -> dict[str, float]:
    gross_otc = sum(float(b.unit_otc_idr) * float(b.unit_count) for b in analysis.boq_items)
    gross_mrc = sum(float(b.unit_monthly_idr) * float(b.unit_count) for b in analysis.boq_items)
    gross_tco = float(analysis.gross_tco_idr or 0.0)
    if gross_tco <= 0:
        gross_tco = sum(float(b.line_total_idr) for b in analysis.boq_items)
    if gross_tco <= 0:
        gross_tco = gross_otc + gross_mrc * max(1, int(analysis.contract_months))

    disc_pct = float(analysis.discount_pct or 0.0)
    disc_idr = float(analysis.discount_idr or 0.0)
    if disc_idr <= 0 and disc_pct > 0:
        disc_idr = gross_tco * (disc_pct / 100.0)
    net_tco = float(analysis.net_tco_idr or 0.0)
    if net_tco <= 0:
        net_tco = max(0.0, gross_tco - disc_idr)

    ppn_pct = 11.0 if analysis.ppn_pct is None else float(analysis.ppn_pct)
    ppn_idr = float(analysis.ppn_idr or 0.0)
    if ppn_idr <= 0 and ppn_pct > 0:
        ppn_idr = net_tco * (ppn_pct / 100.0)
    grand_total = float(analysis.grand_total_with_ppn_idr or 0.0)
    if grand_total <= 0:
        grand_total = net_tco + ppn_idr

    total_cogs = 0.0
    for b in analysis.boq_items:
        lc = float(getattr(b, "line_cogs_idr", 0.0) or 0.0)
        if lc <= 0:
            lc = float(b.line_total_idr) * float(getattr(b, "delivery_cost_ratio", 0.58) or 0.58)
        total_cogs += lc

    fx = float(getattr(analysis, "usd_fx_rate", 16_000.0) or 16_000.0)
    return {
        "gross_otc": gross_otc,
        "gross_mrc": gross_mrc,
        "gross_tco": gross_tco,
        "disc_pct": disc_pct,
        "disc_idr": disc_idr,
        "net_tco": net_tco,
        "ppn_pct": ppn_pct,
        "ppn_idr": ppn_idr,
        "grand_total": grand_total,
        "total_cogs": total_cogs,
        "fx_rate": fx,
    }


def _p(text: str, style: ParagraphStyle) -> Paragraph:
    return Paragraph(escape(str(text or "")).replace("\n", "<br/>"), style)


def _pr(raw_markup: str, style: ParagraphStyle) -> Paragraph:
    return Paragraph(raw_markup, style)


# ---------------------------------------------------------------------------
# Running Header/Footer Canvas with "Page X of Y"
# ---------------------------------------------------------------------------

class _NumberedCanvas(rl_canvas.Canvas):
    def __init__(self, *args, header_left: str = "", header_right: str = "", footer_left: str = "", brand_color=colors.HexColor("#059669"), **kwargs):
        super().__init__(*args, **kwargs)
        self._saved_page_states: list[dict] = []
        self._hdr_left = header_left
        self._hdr_right = header_right
        self._ftr_left = footer_left
        self._brand_color = brand_color

    def showPage(self):
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        total_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self._draw_chrome(total_pages)
            super().showPage()
        super().save()

    def _draw_chrome(self, total_pages: int) -> None:
        page_num = self._pageNumber
        w, h = A4
        if page_num == 1:
            # Dedicated cover page — draw subtle bottom strip only
            self.setFillColor(colors.HexColor("#71717A"))
            self.setFont("Helvetica", 7.5)
            self.drawString(16 * mm, 10 * mm, self._ftr_left)
            self.drawRightString(w - 16 * mm, 10 * mm, f"{self._hdr_right}")
            return

        # Content page running header
        self.setFillColor(self._brand_color)
        self.rect(0, h - 2.4 * mm, w, 2.4 * mm, stroke=0, fill=1)

        self.setFont("Helvetica-Bold", 7.5)
        self.setFillColor(colors.HexColor("#18181B"))
        self.drawString(16 * mm, h - 10.5 * mm, self._hdr_left[:78])
        self.setFont("Helvetica", 7.2)
        self.setFillColor(colors.HexColor("#71717A"))
        self.drawRightString(w - 16 * mm, h - 10.5 * mm, self._hdr_right)
        self.setStrokeColor(colors.HexColor("#E4E1DA"))
        self.setLineWidth(0.5)
        self.line(16 * mm, h - 12.5 * mm, w - 16 * mm, h - 12.5 * mm)

        # Content page running footer
        self.line(16 * mm, 13.5 * mm, w - 16 * mm, 13.5 * mm)
        self.setFont("Helvetica", 7.2)
        self.setFillColor(colors.HexColor("#71717A"))
        self.drawString(16 * mm, 9.5 * mm, self._ftr_left[:92])
        self.setFont("Helvetica-Bold", 7.5)
        self.setFillColor(colors.HexColor("#18181B"))
        self.drawRightString(w - 16 * mm, 9.5 * mm, f"Page {page_num} of {total_pages}")


def _make_logo_flowable(logo_bytes: bytes | None, max_w_mm: float = 42.0, max_h_mm: float = 16.0) -> RLImage | None:
    if not logo_bytes:
        return None
    try:
        with PILImage.open(io.BytesIO(logo_bytes)) as im:
            iw, ih = im.size
            if iw <= 0 or ih <= 0:
                return None
            ratio = min((max_w_mm * mm) / iw, (max_h_mm * mm) / ih)
            return RLImage(io.BytesIO(logo_bytes), width=iw * ratio, height=ih * ratio)
    except Exception:
        return None


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

def analysis_to_pdf_bytes(
    project: ProjectRecord,
    analysis: RfpAnalysisResult,
    mode: str = "client",
    seller_profile: Any = None,
) -> bytes:
    """Generate a formal enterprise A4 proposal PDF (Dual-Mode: 'client' | 'internal')."""
    is_internal = (mode or "client").strip().lower() == "internal"
    lang = "en" if analysis.output_language == "en" else "id"
    is_id = lang == "id"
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

    C_CHARCOAL = colors.HexColor("#18181B")
    C_BRAND = colors.HexColor(brand_hex)
    C_BRAND_SOFT = colors.HexColor(brand_soft_hex)
    C_IVORY = colors.HexColor("#FAF9F6")
    C_ZEBRA = colors.HexColor("#F5F4F0")
    C_BORDER = colors.HexColor("#D6D3CD")
    C_MUTED = colors.HexColor("#71717A")
    C_TEXT = colors.HexColor("#27272A")
    C_AMBER = colors.HexColor("#B45309")
    C_ROSE = colors.HexColor("#BE123C")
    C_EMERALD_TXT = colors.HexColor("#047857")

    fin = _compute_commercials(analysis)
    fx = fin["fx_rate"]
    today_str = dt.date.today().strftime("%d %b %Y")
    classification = (
        ("INTERNAL — CONFIDENTIAL (DEAL DESK ONLY)" if not is_id else "INTERNAL — RAHASIA (KHUSUS DEAL DESK)")
        if is_internal
        else ("CONFIDENTIAL — CLIENT PROPOSAL" if not is_id else "RAHASIA — PROPOSAL KLIEN")
    )
    client_name = project.client_label or project.title
    doc_version = f"v{analysis.version}.0"

    buf = io.BytesIO()
    content_w = 178 * mm
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=16 * mm,
        rightMargin=16 * mm,
        topMargin=18 * mm,
        bottomMargin=18 * mm,
        title=f"{project.title} — {seller}",
        author=seller,
    )

    styles = getSampleStyleSheet()
    st_eyebrow = ParagraphStyle("Eyebrow", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=8, leading=11, textColor=C_BRAND, spaceAfter=6)
    st_cover_title = ParagraphStyle("CoverTitle", parent=styles["Heading1"], fontName="Helvetica-Bold", fontSize=24, leading=29, textColor=colors.white, spaceAfter=8)
    st_cover_sub = ParagraphStyle("CoverSub", parent=styles["Normal"], fontName="Helvetica", fontSize=11, leading=15.5, textColor=colors.HexColor("#E4E4E7"))
    st_h2 = ParagraphStyle("H2", parent=styles["Heading2"], fontName="Helvetica-Bold", fontSize=12.5, leading=16, textColor=C_CHARCOAL, spaceBefore=13, spaceAfter=6, keepWithNext=True)
    st_h3 = ParagraphStyle("H3", parent=styles["Heading3"], fontName="Helvetica-Bold", fontSize=9.8, leading=13, textColor=C_BRAND, spaceBefore=8, spaceAfter=4, keepWithNext=True)
    st_body = ParagraphStyle("Body", parent=styles["BodyText"], fontName="Helvetica", fontSize=8.8, leading=13.2, textColor=C_TEXT)
    st_small = ParagraphStyle("Small", parent=styles["BodyText"], fontName="Helvetica", fontSize=7.6, leading=10.8, textColor=C_MUTED)
    st_cell = ParagraphStyle("Cell", parent=styles["BodyText"], fontName="Helvetica", fontSize=7.8, leading=10.6, textColor=C_TEXT)
    st_cell_r = ParagraphStyle("CellR", parent=st_cell, alignment=TA_RIGHT, fontSize=7.4, leading=10.0)
    st_cell_b = ParagraphStyle("CellB", parent=st_cell, fontName="Helvetica-Bold", textColor=C_CHARCOAL)
    st_cell_br = ParagraphStyle("CellBR", parent=st_cell_r, fontName="Helvetica-Bold", textColor=C_CHARCOAL)
    st_th = ParagraphStyle("TH", parent=styles["BodyText"], fontName="Helvetica-Bold", fontSize=7.6, leading=10.2, textColor=colors.white)
    st_th_r = ParagraphStyle("THR", parent=st_th, alignment=TA_RIGHT)
    st_kpi_lbl = ParagraphStyle("KpiLbl", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=6.8, leading=9, textColor=C_MUTED)
    st_kpi_val = ParagraphStyle("KpiVal", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=11.5, leading=14.5, textColor=C_CHARCOAL)

    def _prose(txt: str) -> str:
        return txt if is_internal else _sanitize_client_prose(txt, analysis.llm_provider_used)

    # Bilingual labels
    L = {
        "toc": "Daftar Isi" if is_id else "Table of Contents",
        "s1": "1. Ringkasan Eksekutif & Pemahaman Proyek" if is_id else "1. Executive Summary & Project Understanding",
        "s2": "2. Matriks Kepatuhan Syarat Wajib (Mandatory)" if is_id else "2. Mandatory Compliance Matrix",
        "s3": "3. Arsitektur Solusi & Keputusan Teknis (ADR)" if is_id else "3. Solution Architecture & Technical Decisions (ADR)",
        "s4": f"4. Struktur Komersial BoQ ({dur_lbl})" if is_id else f"4. Commercial BoQ & Investment ({dur_lbl})",
        "s5": "5. Klarifikasi Aanwijzing & Register Risiko" if is_id else "5. Aanwijzing Clarifications & Risk Register",
        "s6": "6. Rencana Implementasi & Tata Kelola Transisi" if is_id else "6. Implementation Plan & Transition Governance",
        "s7": "7. Asumsi, Pengecualian & Lembar Pengesahan" if is_id else "7. Assumptions, Exclusions & Formal Sign-Off",
        "s8": "8. Catatan Internal Deal Desk & Kritik 3-Persona" if is_id else "8. Internal Deal Desk & Three-Persona Critique",
        "proposal_type": "PROPOSAL TEKNIS & KOMERSIAL ENTERPRISE" if is_id else "ENTERPRISE TECHNICAL & COMMERCIAL PROPOSAL",
        "doc_ctrl": "KONTROL DOKUMEN" if is_id else "DOCUMENT CONTROL",
        "client": "Klien" if is_id else "Client",
        "sector": "Sektor Industri" if is_id else "Industry Sector",
        "validity": "Masa Berlaku" if is_id else "Proposal Validity",
        "validity_val": "30 Hari Kalender" if is_id else "30 Calendar Days",
        "version": "Versi" if is_id else "Version",
        "date": "Tanggal Terbit" if is_id else "Issue Date",
        "tenor": "Tenor Kontrak" if is_id else "Contract Tenor",
        "currency": "Mata Uang" if is_id else "Currency",
        "classif": "Klasifikasi" if is_id else "Classification",
        "subtotal": "Subtotal (Nilai Bruto Kontrak)" if is_id else "Subtotal (Gross Contract Value)",
        "discount": f"Diskon Komersial ({fin['disc_pct']:.1f}%)" if is_id else f"Commercial Discount ({fin['disc_pct']:.1f}%)",
        "net": "Nilai Kontrak Neto (DPP)" if is_id else "Net Contract Value (Excl. VAT)",
        "ppn": f"PPN {fin['ppn_pct']:.0f}%" if is_id else f"VAT / PPN {fin['ppn_pct']:.0f}%",
        "grand": f"GRAND TOTAL (Termasuk PPN {fin['ppn_pct']:.0f}%)" if is_id else f"GRAND TOTAL (Incl. VAT {fin['ppn_pct']:.0f}%)",
    }

    story: list[Any] = []

    # =========================================================================
    # COVER PAGE
    # =========================================================================
    logo_bytes = _decode_logo_bytes(str(_prof_get(seller_profile, "brand_logo_data_url", "") or ""))
    logo_img = _make_logo_flowable(logo_bytes, max_w_mm=44, max_h_mm=16)

    top_row_cells = [
        _pr(f'<font color="{brand_hex}"><b>{escape(seller.upper())}</b></font><br/><font color="#A1A1AA" size="7.5">{escape(tagline or L["proposal_type"])}</font>', st_small),
        logo_img if logo_img else _pr(f'<font color="#A1A1AA" size="7.5">{escape(doc_version)} · {escape(today_str)}</font>', ParagraphStyle("TopR", parent=st_small, alignment=TA_RIGHT)),
    ]
    cover_card = Table(
        [
            top_row_cells,
            [_pr(f'<font color="#A7F3D0"><b>{escape(L["proposal_type"])}</b></font>', st_eyebrow), ""],
            [_p(project.title, st_cover_title), ""],
            [_p(f"{L['client']}: {client_name}   |   {L['sector']}: {analysis.detected_industry}", st_cover_sub), ""],
        ],
        colWidths=[122 * mm, 56 * mm],
    )
    cover_card.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), C_CHARCOAL),
        ("LINEABOVE", (0, 0), (-1, 0), 5, C_BRAND),
        ("SPAN", (0, 1), (1, 1)),
        ("SPAN", (0, 2), (1, 2)),
        ("SPAN", (0, 3), (1, 3)),
        ("LEFTPADDING", (0, 0), (-1, -1), 16),
        ("RIGHTPADDING", (0, 0), (-1, -1), 16),
        ("TOPPADDING", (0, 0), (-1, 0), 16),
        ("TOPPADDING", (0, 1), (-1, 1), 22),
        ("TOPPADDING", (0, 2), (-1, 2), 4),
        ("BOTTOMPADDING", (0, 3), (-1, 3), 24),
        ("VALIGN", (0, 0), (-1, 0), "MIDDLE"),
        ("ALIGN", (1, 0), (1, 0), "RIGHT"),
    ]))
    story.append(Spacer(1, 8 * mm))
    story.append(cover_card)
    story.append(Spacer(1, 10 * mm))

    # Cover KPI Snapshot (Strictly Client-Safe vs Internal)
    comply_cnt = sum(1 for c in analysis.compliance_matrix if c.status == "Comply")
    total_comp = max(1, len(analysis.compliance_matrix))
    if is_internal:
        kpi_headers = [
            f"NET CONTRACT ({dur_lbl.upper()})",
            "BID READINESS",
            "BLENDED MARGIN",
            "GUARDRAIL STATUS",
        ]
        kpi_values = [
            _fmt_exact_money(fin["net_tco"], curr, fx),
            f"{analysis.bid_readiness_score}/100 · {analysis.bid_recommendation}",
            f"{analysis.blended_margin_pct:.1f}%",
            analysis.margin_guardrail_status,
        ]
    else:
        kpi_headers = [
            ("TOTAL INVESTASI (+PPN)" if is_id else "GRAND TOTAL (INCL. VAT)"),
            ("NILAI NETO (DPP)" if is_id else "NET CONTRACT (EXCL. VAT)"),
            (f"TENOR LAYANAN" if is_id else "SERVICE TENOR"),
            ("KEPATUHAN WAJIB" if is_id else "COMPLIANCE SUMMARY"),
        ]
        kpi_values = [
            _fmt_exact_money(fin["grand_total"], curr, fx),
            _fmt_exact_money(fin["net_tco"], curr, fx),
            dur_lbl,
            f"{comply_cnt} / {total_comp} Comply",
        ]
    kpi_tbl = Table(
        [
            [_p(h, st_kpi_lbl) for h in kpi_headers],
            [_p(v, st_kpi_val) for v in kpi_values],
        ],
        colWidths=[content_w / 4] * 4,
    )
    kpi_tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), C_IVORY),
        ("BOX", (0, 0), (-1, -1), 0.7, C_BORDER),
        ("INNERGRID", (0, 0), (-1, -1), 0.4, C_BORDER),
        ("LINEABOVE", (0, 0), (-1, 0), 2.5, C_BRAND),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
        ("TOPPADDING", (0, 0), (-1, 0), 8),
        ("BOTTOMPADDING", (0, 1), (-1, 1), 10),
    ]))
    story.append(kpi_tbl)
    story.append(Spacer(1, 12 * mm))

    # Formal Document Control Box
    dc_title_row = [_pr(f'<font color="white"><b>{escape(L["doc_ctrl"])}</b></font>', st_th), "", "", ""]
    dc_rows = [
        dc_title_row,
        [_p(L["version"], st_cell_b), _p(doc_version, st_cell), _p(L["date"], st_cell_b), _p(today_str, st_cell)],
        [_p(L["validity"], st_cell_b), _p(L["validity_val"], st_cell), _p(L["tenor"], st_cell_b), _p(dur_lbl, st_cell)],
        [_p(L["currency"], st_cell_b), _p(curr, st_cell), _p(L["classif"], st_cell_b), _p(classification, st_cell)],
        [_p("Disusun Oleh" if is_id else "Prepared By", st_cell_b), _p(str(_prof_get(seller_profile, "presenter_team", "") or seller), st_cell), _p("Ref. Proyek" if is_id else "Project ID", st_cell_b), _p(project.id, st_cell)],
    ]
    if is_internal:
        dc_rows.append([
            _p("Model / Engine", st_cell_b),
            _p(analysis.llm_provider_used, st_cell),
            _p("Mode Dokumen", st_cell_b),
            _p("INTERNAL DEAL DESK", st_cell_b),
        ])
    dc_tbl = Table(dc_rows, colWidths=[34 * mm, 55 * mm, 34 * mm, 55 * mm])
    dc_tbl.setStyle(TableStyle([
        ("SPAN", (0, 0), (3, 0)),
        ("BACKGROUND", (0, 0), (3, 0), C_CHARCOAL),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, C_ZEBRA]),
        ("BOX", (0, 0), (-1, -1), 0.7, C_BORDER),
        ("INNERGRID", (0, 1), (-1, -1), 0.4, C_BORDER),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(dc_tbl)

    # Brief seller differentiators on cover bottom
    diffs = _prof_get(seller_profile, "key_differentiators", []) or []
    certs = str(_prof_get(seller_profile, "certifications_sla", "") or "").strip()
    if diffs or certs:
        story.append(Spacer(1, 14 * mm))
        parts = []
        if certs:
            parts.append(f"<b>{'Sertifikasi & SLA' if is_id else 'Certifications & SLA'}:</b> {escape(certs)}")
        if diffs:
            parts.append(f"<b>{'Keunggulan Utama' if is_id else 'Key Differentiators'}:</b> {escape(' · '.join(str(d) for d in diffs[:4]))}")
        story.append(_pr("<br/>".join(parts), st_small))

    story.append(PageBreak())

    # =========================================================================
    # TABLE OF CONTENTS BLOCK
    # =========================================================================
    story.append(_p(L["toc"], st_h2))
    story.append(HRFlowable(width="100%", thickness=1.5, color=C_BRAND, spaceAfter=8))
    toc_items = [
        (L["s1"], "Ringkasan kebutuhan klien & cakupan solusi" if is_id else "Client scope & proposed solution overview"),
        (L["s2"], f"{len(analysis.compliance_matrix)} klausul evaluatif" if is_id else f"{len(analysis.compliance_matrix)} evaluated clauses"),
        (L["s3"], f"Topologi visual + {len(analysis.architecture_decisions)} keputusan teknis" if is_id else f"Visual topology + {len(analysis.architecture_decisions)} technical ADRs"),
        (L["s4"], f"{len(analysis.boq_items)} lini BoQ · {'termasuk PPN' if is_id else 'incl. VAT'}" if is_id else f"{len(analysis.boq_items)} BoQ lines · incl. VAT"),
        (L["s5"], f"{len(analysis.aanwijzing_questions)} pertanyaan · {len(analysis.risk_register)} risiko" if is_id else f"{len(analysis.aanwijzing_questions)} questions · {len(analysis.risk_register)} risks"),
        (L["s6"], f"{len(analysis.implementation_plan)} fase implementasi" if is_id else f"{len(analysis.implementation_plan)} delivery phases"),
        (L["s7"], "Syarat standar & blok tanda tangan" if is_id else "Standard terms & acceptance signatures"),
    ]
    if is_internal:
        toc_items.append((L["s8"], "Margin, guardrail & ulasan 3-persona" if is_id else "Margin, guardrails & 3-persona review"))
    toc_rows = [[_p(f"<b>{t}</b>", st_cell), _p(d, st_small)] for t, d in toc_items]
    toc_tbl = Table(toc_rows, colWidths=[106 * mm, 72 * mm])
    toc_tbl.setStyle(TableStyle([
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, C_BORDER),
        ("ROWBACKGROUNDS", (0, 0), (-1, -1), [colors.white, C_IVORY]),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(toc_tbl)
    story.append(Spacer(1, 10))

    # =========================================================================
    # SECTION 1: EXECUTIVE SUMMARY
    # =========================================================================
    s1_head = KeepTogether([
        _p(L["s1"], st_h2),
        HRFlowable(width="100%", thickness=1, color=C_BRAND, spaceAfter=6),
        _p(_prose(analysis.executive_summary), st_body),
    ])
    story.append(s1_head)
    if analysis.client_profile_summary:
        story.append(Spacer(1, 5))
        story.append(_p(_prose(analysis.client_profile_summary), st_small))

    if analysis.requirements:
        story.append(Spacer(1, 6))
        story.append(_p("Kebutuhan Utama Teridentifikasi" if is_id else "Key Extracted Requirements", st_h3))
        req_rows = [[
            _p("ID", st_th),
            _p("Domain", st_th),
            _p("Prioritas" if is_id else "Priority", st_th),
            _p("Ringkasan Kebutuhan" if is_id else "Requirement Summary", st_th),
        ]]
        for req in analysis.requirements:
            req_rows.append([
                _p(f"<b>{req.req_id}</b>", st_cell),
                _p(req.domain, st_cell),
                _p(req.priority, st_cell),
                _p(_prose(req.summary), st_cell),
            ])
        req_tbl = Table(req_rows, colWidths=[16 * mm, 28 * mm, 30 * mm, 104 * mm], repeatRows=1)
        req_tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), C_CHARCOAL),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, C_ZEBRA]),
            ("GRID", (0, 0), (-1, -1), 0.35, C_BORDER),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("PADDING", (0, 0), (-1, -1), 5),
        ]))
        story.append(req_tbl)

    # =========================================================================
    # SECTION 2: COMPLIANCE MATRIX
    # =========================================================================
    story.append(Spacer(1, 6))
    story.append(_p(L["s2"], st_h2))
    story.append(HRFlowable(width="100%", thickness=1, color=C_BRAND, spaceAfter=6))
    comp_rows = [[
        _p("ID", st_th),
        _p("Level", st_th),
        _p("Persyaratan KAK/TOR" if is_id else "Requirement Clause", st_th),
        _p("Status", st_th),
        _p("Bukti / Mitigasi" if is_id else "Evidence / Mitigation", st_th),
    ]]
    comp_styles: list[Any] = [
        ("BACKGROUND", (0, 0), (-1, 0), C_CHARCOAL),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, C_ZEBRA]),
        ("GRID", (0, 0), (-1, -1), 0.35, C_BORDER),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("PADDING", (0, 0), (-1, -1), 5),
    ]
    for r_i, c in enumerate(analysis.compliance_matrix, start=1):
        st_col = C_EMERALD_TXT if c.status == "Comply" else (C_AMBER if c.status == "Partial" else C_ROSE)
        comp_rows.append([
            _p(f"<b>{c.clause_id}</b>", st_cell),
            _p(c.mandatory_level, st_cell),
            _p(_prose(c.requirement), st_cell),
            _p(c.status, ParagraphStyle(f"CS_{r_i}", parent=st_cell_b, textColor=st_col)),
            _p(_prose(c.evidence_source or c.mitigation_note), st_cell),
        ])
    comp_tbl = Table(comp_rows, colWidths=[15 * mm, 28 * mm, 63 * mm, 17 * mm, 55 * mm], repeatRows=1)
    comp_tbl.setStyle(TableStyle(comp_styles))
    story.append(comp_tbl)

    # =========================================================================
    # SECTION 3: ARCHITECTURE OVERVIEW + EMBEDDED DIAGRAM PNG + ADR TABLE
    # =========================================================================
    story.append(Spacer(1, 6))
    diag_bytes = render_architecture_diagram_png(
        analysis.mermaid_diagram or "",
        title=f"{client_name} — {'Arsitektur Solusi' if is_id else 'Solution Architecture'}",
        brand_hex=brand_hex,
        width=1600,
        height=760,
    )
    diag_w = 176 * mm
    diag_h = diag_w * (760.0 / 1600.0)
    diag_flow = RLImage(io.BytesIO(diag_bytes), width=diag_w, height=diag_h)

    story.append(KeepTogether([
        _p(L["s3"], st_h2),
        HRFlowable(width="100%", thickness=1, color=C_BRAND, spaceAfter=6),
        _p(_prose(analysis.architecture_overview), st_body),
        Spacer(1, 6),
        diag_flow,
        Spacer(1, 2),
        _p("Gambar 1. Diagram topologi arsitektur solusi terintegrasi (high-availability & keamanan berlapis)." if is_id else "Figure 1. Integrated solution architecture topology (high availability & layered security).", ParagraphStyle("Cap", parent=st_small, alignment=TA_CENTER)),
    ]))

    if analysis.architecture_decisions:
        story.append(Spacer(1, 6))
        story.append(_p("Keputusan Arsitektur Teknis (ADR)" if is_id else "Architecture Decision Records (ADR)", st_h3))
        adr_rows = [[
            _p("ADR", st_th),
            _p("Judul Keputusan" if is_id else "Decision Title", st_th),
            _p("Keputusan & Alasan" if is_id else "Decision & Rationale", st_th),
            _p("Trade-Off", st_th),
        ]]
        for adr in analysis.architecture_decisions:
            adr_rows.append([
                _p(f"<b>{adr.adr_id}</b>", st_cell),
                _p(f"<b>{adr.title}</b>", st_cell),
                _pr(f"{escape(_prose(adr.decision))}<br/><font color='#71717A'><i>{escape('Alasan' if is_id else 'Rationale')}: {escape(_prose(adr.rationale))}</i></font>", st_cell),
                _p(_prose(adr.trade_off), st_cell),
            ])
        adr_tbl = Table(adr_rows, colWidths=[16 * mm, 36 * mm, 82 * mm, 44 * mm], repeatRows=1)
        adr_tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), C_CHARCOAL),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, C_ZEBRA]),
            ("GRID", (0, 0), (-1, -1), 0.35, C_BORDER),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("PADDING", (0, 0), (-1, -1), 5),
        ]))
        story.append(adr_tbl)

    # =========================================================================
    # SECTION 4: COMMERCIAL BOQ (NON-WRAPPING WIDE NUMERIC COLUMNS + PPN 11%)
    # =========================================================================
    story.append(Spacer(1, 8))
    story.append(_p(L["s4"], st_h2))
    story.append(HRFlowable(width="100%", thickness=1, color=C_BRAND, spaceAfter=6))

    # Column widths carefully tuned to sum to 178mm so "Rp 12.500.000.000" NEVER wraps!
    boq_rows = [[
        _p("SKU / Kategori", st_th),
        _p("Deskripsi Solusi & Asumsi" if is_id else "Solution & Sizing", st_th),
        _p("Qty", st_th_r),
        _p("Unit OTC", st_th_r),
        _p("Unit MRC/bln" if is_id else "Unit MRC/mo", st_th_r),
        _p("Total Kontrak" if is_id else "Line Total", st_th_r),
    ]]
    for b in analysis.boq_items:
        sku_meta = f"<b>{escape(b.matched_sku)}</b><br/><font color='#71717A' size='6.8'>{escape(b.treatment)}</font>"
        if is_internal:
            sku_meta += f"<br/><font color='#71717A' size='6.5'>Src: {escape(b.pricing_source)} · GM {b.gross_margin_pct:.1f}%</font>"
        boq_rows.append([
            _pr(sku_meta, st_cell),
            _pr(f"<b>{escape(b.solution_name)}</b><br/><font color='#71717A' size='6.9'>{escape(_prose(b.sizing_assumption))}</font>", st_cell),
            _p(f"{b.unit_count:g} {b.unit_label}", st_cell_r),
            _p(_fmt_exact_money(b.unit_otc_idr, curr, fx), st_cell_r),
            _p(_fmt_exact_money(b.unit_monthly_idr, curr, fx), st_cell_r),
            _p(_fmt_exact_money(b.line_total_idr, curr, fx), st_cell_br),
        ])

    # Summary rows
    r_sub = len(boq_rows)
    boq_rows.append(["", _p(f"<b>{L['subtotal']}</b>", st_cell_b), "", _p(_fmt_exact_money(fin["gross_otc"], curr, fx), st_cell_r), _p(_fmt_exact_money(fin["gross_mrc"], curr, fx), st_cell_r), _p(_fmt_exact_money(fin["gross_tco"], curr, fx), st_cell_br)])
    boq_rows.append(["", _p(L["discount"], st_cell), "", "", "", _p(_fmt_exact_money(-fin["disc_idr"], curr, fx) if fin["disc_idr"] > 0 else _fmt_exact_money(0, curr, fx), st_cell_r)])
    boq_rows.append(["", _p(f"<b>{L['net']}</b>", st_cell_b), "", "", "", _p(_fmt_exact_money(fin["net_tco"], curr, fx), st_cell_br)])
    boq_rows.append(["", _p(L["ppn"], st_cell), "", "", "", _p(_fmt_exact_money(fin["ppn_idr"], curr, fx), st_cell_r)])
    r_grand = len(boq_rows)
    boq_rows.append(["", _p(f"<b>{L['grand']}</b>", ParagraphStyle("GTTL", parent=st_cell_b, textColor=C_CHARCOAL, fontSize=8.0)), "", "", "", _p(_fmt_exact_money(fin["grand_total"], curr, fx), ParagraphStyle("GTTR", parent=st_cell_br, textColor=C_BRAND, fontSize=8.2))])

    boq_tbl = Table(boq_rows, colWidths=[24 * mm, 46 * mm, 16 * mm, 29 * mm, 29 * mm, 34 * mm], repeatRows=1)
    boq_style: list[Any] = [
        ("BACKGROUND", (0, 0), (-1, 0), C_BRAND),
        ("ROWBACKGROUNDS", (0, 1), (-1, r_sub - 1), [colors.white, C_ZEBRA]),
        ("BACKGROUND", (0, r_sub), (-1, r_grand - 1), C_IVORY),
        ("BACKGROUND", (0, r_grand), (-1, r_grand), C_BRAND_SOFT),
        ("LINEABOVE", (0, r_sub), (-1, r_sub), 1.0, C_CHARCOAL),
        ("LINEABOVE", (0, r_grand), (-1, r_grand), 1.2, C_BRAND),
        ("LINEBELOW", (0, r_grand), (-1, r_grand), 1.2, C_BRAND),
        ("GRID", (0, 0), (-1, -1), 0.35, C_BORDER),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 4),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]
    for sr in range(r_sub, r_grand + 1):
        boq_style.append(("SPAN", (0, sr), (0, sr)))
        if sr > r_sub:
            boq_style.append(("SPAN", (1, sr), (4, sr)))
    boq_tbl.setStyle(TableStyle(boq_style))
    story.append(boq_tbl)
    if curr == "IDR":
        story.append(Spacer(1, 3))
        story.append(_p(f"{'Catatan: Harga dalam Rupiah (IDR), kurs referensi USD 1 = Rp' if is_id else 'Note: Quoted in IDR, reference FX USD 1 = IDR'} {fx:,.0f}.", st_small))

    # =========================================================================
    # SECTION 5: AANWIJZING Q&A & RISK REGISTER
    # =========================================================================
    story.append(Spacer(1, 8))
    story.append(_p(L["s5"], st_h2))
    story.append(HRFlowable(width="100%", thickness=1, color=C_BRAND, spaceAfter=6))

    awz_rows = [[
        _p("ID / Sev", st_th),
        _p("Topik & Risiko" if is_id else "Topic & Risk", st_th),
        _p("Pertanyaan Klarifikasi" if is_id else "Clarification Question", st_th),
        _p("Asumsi Pengaman" if is_id else "Default Assumption", st_th),
    ]]
    for q in analysis.aanwijzing_questions:
        awz_rows.append([
            _pr(f"<b>{escape(q.q_id)}</b><br/><font color='#71717A'>{escape(q.severity)}</font>", st_cell),
            _pr(f"<b>{escape(q.topic)}</b><br/><font color='#71717A'>{escape(_prose(q.risk_reason))}</font>", st_cell),
            _p(_prose(q.question_text), st_cell),
            _p(_prose(q.default_assumption), st_cell),
        ])
    awz_tbl = Table(awz_rows, colWidths=[18 * mm, 44 * mm, 68 * mm, 48 * mm], repeatRows=1)
    awz_tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), C_CHARCOAL),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, C_ZEBRA]),
        ("GRID", (0, 0), (-1, -1), 0.35, C_BORDER),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("PADDING", (0, 0), (-1, -1), 5),
    ]))
    story.append(awz_tbl)

    if analysis.risk_register:
        story.append(Spacer(1, 7))
        story.append(_p("Register Risiko & Mitigasi" if is_id else "Risk Register & Mitigation", st_h3))
        rk_rows = [[
            _p("ID", st_th),
            _p("Kategori" if is_id else "Category", st_th),
            _p("Sev", st_th),
            _p("Deskripsi Risiko" if is_id else "Risk Description", st_th),
            _p("Mitigasi" if is_id else "Mitigation Plan", st_th),
        ]]
        for rk in analysis.risk_register:
            rk_rows.append([
                _p(f"<b>{rk.risk_id}</b>", st_cell),
                _p(rk.category, st_cell),
                _p(rk.severity, st_cell),
                _p(_prose(rk.description), st_cell),
                _p(_prose(rk.mitigation), st_cell),
            ])
        rk_tbl = Table(rk_rows, colWidths=[16 * mm, 26 * mm, 16 * mm, 62 * mm, 58 * mm], repeatRows=1)
        rk_tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), C_CHARCOAL),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, C_ZEBRA]),
            ("GRID", (0, 0), (-1, -1), 0.35, C_BORDER),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("PADDING", (0, 0), (-1, -1), 5),
        ]))
        story.append(rk_tbl)

    # =========================================================================
    # SECTION 6: IMPLEMENTATION PLAN
    # =========================================================================
    story.append(Spacer(1, 8))
    story.append(KeepTogether([
        _p(L["s6"], st_h2),
        HRFlowable(width="100%", thickness=1, color=C_BRAND, spaceAfter=6),
    ]))
    if analysis.implementation_plan:
        imp_rows = [[
            _p("Fase" if is_id else "Phase", st_th),
            _p("Milestone", st_th),
            _p("Owner", st_th),
            _p("Deliverable", st_th),
            _p("KPI Keberhasilan" if is_id else "Success KPI", st_th),
        ]]
        for p in analysis.implementation_plan:
            imp_rows.append([
                _p(f"<b>{p.phase}</b>", st_cell),
                _p(f"<b>{p.milestone}</b>", st_cell),
                _p(p.owner, st_cell),
                _p(_prose(p.deliverable), st_cell),
                _p(_prose(p.success_kpi), st_cell),
            ])
        imp_tbl = Table(imp_rows, colWidths=[24 * mm, 38 * mm, 26 * mm, 52 * mm, 38 * mm], repeatRows=1)
        imp_tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), C_CHARCOAL),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, C_ZEBRA]),
            ("GRID", (0, 0), (-1, -1), 0.35, C_BORDER),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("PADDING", (0, 0), (-1, -1), 5),
        ]))
        story.append(imp_tbl)

    # =========================================================================
    # SECTION 7: ASSUMPTIONS, EXCLUSIONS & SIGN-OFF BLOCK
    # =========================================================================
    assumptions = (
        [
            f"Penawaran berlaku selama 30 hari kalender sejak tanggal terbit ({today_str}).",
            f"Harga sudah merinci Subtotal, Diskon, DPP, dan PPN {fin['ppn_pct']:.0f}% sesuai ketentuan perpajakan berlaku.",
            "Jadwal implementasi dihitung efektif sejak penandatanganan PO/Kontrak dan ketersediaan akses lokasi klien.",
            "Perubahan ruang lingkup (Change Request) di luar BoQ yang disepakati akan dievaluasi secara terpisah.",
            "Pengecualian: pekerjaan sipil, instalasi kelistrikan gedung klien, dan lisensi pihak ketiga di luar daftar BoQ.",
        ]
        if is_id
        else [
            f"This proposal remains valid for 30 calendar days from issue date ({today_str}).",
            f"Pricing explicitly itemizes Subtotal, Discount, Net Value, and VAT/PPN {fin['ppn_pct']:.0f}% under applicable regulations.",
            "Implementation timelines commence upon PO/Contract execution and client site readiness.",
            "Scope changes outside the agreed BoQ will be governed through a formal Change Request.",
            "Exclusions: civil works, building power upgrades, and third-party licenses not itemized in the BoQ.",
        ]
    )
    sign_tbl = Table(
        [
            [_p(f"<b>{'PIHAK PENYEDIA SOLUSI' if is_id else 'SOLUTION PROVIDER'}</b>", st_cell_b), _p(f"<b>{'PIHAK KLIEN / PENERIMA PROPOSAL' if is_id else 'CLIENT / ACCEPTANCE'}</b>", st_cell_b)],
            [_p(seller, st_body), _p(client_name, st_body)],
            [Spacer(1, 14 * mm), Spacer(1, 14 * mm)],
            [
                _pr(f"_________________________________<br/><font size='7.2' color='#71717A'>{'Nama / Jabatan / Tanggal' if is_id else 'Authorized Name / Title / Date'}</font>", st_small),
                _pr(f"_________________________________<br/><font size='7.2' color='#71717A'>{'Nama / Jabatan / Tanggal' if is_id else 'Authorized Name / Title / Date'}</font>", st_small),
            ],
        ],
        colWidths=[content_w / 2, content_w / 2],
    )
    sign_tbl.setStyle(TableStyle([
        ("BOX", (0, 0), (-1, -1), 0.7, C_BORDER),
        ("INNERGRID", (0, 0), (1, 0), 0.4, C_BORDER),
        ("LINEBEFORE", (1, 0), (1, -1), 0.5, C_BORDER),
        ("BACKGROUND", (0, 0), (-1, 0), C_IVORY),
        ("LEFTPADDING", (0, 0), (-1, -1), 10),
        ("RIGHTPADDING", (0, 0), (-1, -1), 10),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
    ]))
    story.append(Spacer(1, 8))
    story.append(KeepTogether([
        _p(L["s7"], st_h2),
        HRFlowable(width="100%", thickness=1, color=C_BRAND, spaceAfter=6),
        _pr("<br/>".join(f"• {escape(a)}" for a in assumptions), st_body),
        Spacer(1, 10),
        sign_tbl,
    ]))

    # =========================================================================
    # SECTION 8 (INTERNAL DEAL DESK ONLY)
    # =========================================================================
    if is_internal:
        story.append(Spacer(1, 8))
        internal_summary_rows = [
            [_p("Metric", st_th), _p("Value", st_th), _p("Detail / Status", st_th)],
            [_p("Bid Readiness Score", st_cell_b), _p(f"{analysis.bid_readiness_score} / 100", st_cell), _p(analysis.bid_recommendation, st_cell_b)],
            [_p("Total Estimated COGS", st_cell_b), _p(_fmt_exact_money(fin["total_cogs"], curr, fx), st_cell), _p("Derived from line COGS / delivery cost ratios", st_cell)],
            [_p("Blended Gross Margin", st_cell_b), _p(f"{analysis.blended_margin_pct:.1f}%", st_cell_b), _p(analysis.margin_guardrail_status, st_cell_b)],
            [_p("LLM Provider Used", st_cell_b), _p(analysis.llm_provider_used, st_cell), _p(f"Execution mode: {analysis.execution_mode}", st_cell)],
        ]
        int_tbl = Table(internal_summary_rows, colWidths=[48 * mm, 50 * mm, 80 * mm], repeatRows=1)
        int_tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), C_AMBER),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#FFFBEB")]),
            ("GRID", (0, 0), (-1, -1), 0.35, C_BORDER),
            ("PADDING", (0, 0), (-1, -1), 5),
        ]))
        crit_blocks = []
        crit = analysis.three_persona_critique or {}
        if isinstance(crit, dict) and crit:
            for k, v in crit.items():
                crit_blocks.append(_pr(f"<b>{escape(str(k).replace('_', ' ').title())}:</b> {escape(str(v)[:600])}", st_cell))
        story.append(KeepTogether([
            _p(L["s8"], st_h2),
            HRFlowable(width="100%", thickness=1, color=C_AMBER, spaceAfter=6),
            int_tbl,
            Spacer(1, 5),
            *crit_blocks,
        ]))

    def _canvas_factory(*args, **kwargs):
        return _NumberedCanvas(
            *args,
            header_left=f"{seller}  ·  {client_name}",
            header_right=classification,
            footer_left=f"{seller}  ·  {project.title} ({doc_version})  ·  {classification}",
            brand_color=C_BRAND,
            **kwargs,
        )

    doc.build(story, canvasmaker=_canvas_factory)
    return buf.getvalue()
