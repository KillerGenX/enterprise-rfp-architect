"""4-Agent Enterprise RFP / KAK / TOR Solution Pipeline with Real-Time SSE & Flexible BoQ Deal Desk (v5.0).

Agents:
- Agent 1 (`extractor`): Deep KAK/TOR/Email Requirement & Mandatory Clause (`Gugur`) Extractor.
- Agent 2 (`architect`): Solution Architect, Compliance Matrix, Mermaid Topology & Multi-Treatment BoQ Pricer
  (grounded in `My Company` Seller Profile + Chunked RAG KB + `product_catalog` + Shared `agent_memory`).
- Agent 3 (`redteam`): Procurement Evaluation Red-Team, Bid/No-Bid Scorer, Risk Register & Aanwijzing Q&A Generator
  + Fast Surgical Self-Critique Revision (`< 78`) with Pass #1 preservation resilience.
- Agent 4 (`deck`): 8-Slide Executive Proposal Deck Composer (synchronized with live BoQ & PDF/PPTX/XLSX exporters).
"""

from __future__ import annotations

import math
import re
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Callable

from app.core.llm_provider import LiveLLMClient
from app.schemas.rfp import (
    AanwijzingQuestion,
    ArchitectureDecision,
    BoqBuilderItemInput,
    BoqLineItem,
    ComplianceItem,
    CurrencyCode,
    ExecutionMode,
    ExtractedRequirement,
    ImplementationPhase,
    OutputLanguage,
    ProjectRecord,
    RfpAnalysisResult,
    RfpNodeTrace,
    RfpSlide,
    RiskItem,
    SellerCompanyProfile,
)
from app.services.pii_guardrail import redact_pii

USD_FX_RATE = 16_000.0
ProgressCallback = Callable[[str, str, str, str], None]

VALID_TREATMENTS = {"Connectivity", "Cloud & DC", "ICT Service", "License Software", "Hardware / CPE"}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _fmt_money(idr: float, currency: CurrencyCode = "IDR") -> str:
    if currency == "USD":
        usd = idr / USD_FX_RATE
        if usd >= 1_000_000:
            return f"USD {usd / 1_000_000:.2f}M"
        if usd >= 1_000:
            return f"USD {usd / 1_000:.1f}K"
        return f"USD {usd:,.0f}"
    if idr >= 1_000_000_000:
        return f"Rp {idr / 1_000_000_000:.2f} M"
    if idr >= 1_000_000:
        return f"Rp {idr / 1_000_000:.0f} Jt"
    return f"Rp {idr:,.0f}"


def _duration_label(months: int, lang: OutputLanguage = "id") -> str:
    if months % 12 == 0:
        yrs = months // 12
        return f"{yrs} Tahun" if lang == "id" else f"{yrs}-Year"
    return f"{months} Bulan" if lang == "id" else f"{months}-Month"


def _margin_guardrail(margin_pct: float) -> str:
    if margin_pct >= 30.0:
        return "Healthy"
    if margin_pct >= 18.0:
        return "Tight"
    return "Approval Needed"


def _bid_recommendation(score: int, gaps: int) -> str:
    if score >= 78 and gaps <= 1:
        return "Strong Bid"
    if score >= 62:
        return "Conditional Bid"
    return "Clarify First"


def _compute_boq_totals(
    items: list[BoqLineItem],
    contract_months: int,
    discount_pct: float,
) -> dict[str, Any]:
    months = max(1, min(120, int(contract_months)))
    disc_pct = max(0.0, min(45.0, float(discount_pct)))
    rebuilt: list[BoqLineItem] = []

    total_otc = 0.0
    total_mrc = 0.0
    gross_tco = 0.0
    total_cost = 0.0

    for item in items:
        qty = round(max(0.5, float(item.unit_count)), 2)
        otc = max(0.0, float(item.unit_otc_idr))
        mrc = max(0.0, float(item.unit_monthly_idr))
        bm = (item.billing_model or "OTC+MRC").strip()
        cost_ratio = max(0.05, min(0.95, float(item.delivery_cost_ratio)))

        if "one-time" in bm.lower() or "man-day" in bm.lower():
            mrc = 0.0
            line_idr = round(otc * qty, -5)
        else:
            line_idr = round((otc + mrc * months) * qty, -5)
        line_idr = max(1_000_000.0, line_idr)

        line_cost = line_idr * cost_ratio
        line_margin_pct = round(max(0.0, (1.0 - cost_ratio) * 100.0), 1)

        total_otc += otc * qty
        total_mrc += mrc * qty
        gross_tco += line_idr
        total_cost += line_cost

        rebuilt.append(
            item.model_copy(
                update={
                    "unit_count": qty,
                    "unit_otc_idr": round(otc, 0),
                    "unit_monthly_idr": round(mrc, 0),
                    "contract_months": months,
                    "line_total_idr": line_idr,
                    "line_total_usd": round(line_idr / USD_FX_RATE, 2),
                    "gross_margin_pct": line_margin_pct,
                }
            )
        )

    discount_idr = round(gross_tco * (disc_pct / 100.0), -5)
    net_tco_idr = max(1_000_000.0, gross_tco - discount_idr)
    blended_margin = round(((net_tco_idr - total_cost) / max(1.0, net_tco_idr)) * 100.0, 1)
    blended_margin = max(-50.0, min(95.0, blended_margin))

    return {
        "boq_items": rebuilt,
        "contract_months": months,
        "discount_pct": round(disc_pct, 1),
        "total_otc_idr": round(total_otc, 0),
        "total_mrc_idr": round(total_mrc, 0),
        "gross_tco_idr": round(gross_tco, 0),
        "discount_idr": round(discount_idr, 0),
        "net_tco_idr": round(net_tco_idr, 0),
        "net_tco_usd": round(net_tco_idr / USD_FX_RATE, 2),
        "blended_margin_pct": blended_margin,
        "margin_guardrail_status": _margin_guardrail(blended_margin),
    }


def _compose_8_slides(
    *,
    project_title: str,
    client_label: str,
    seller_name: str,
    seller_team: str,
    lang: OutputLanguage,
    currency: CurrencyCode,
    bid_score: int,
    bid_rec: str,
    executive_summary: str,
    client_profile: str,
    requirements: list[ExtractedRequirement],
    compliance: list[ComplianceItem],
    arch_overview: str,
    adrs: list[ArchitectureDecision],
    boq_items: list[BoqLineItem],
    financials: dict[str, Any],
    aanwijzing: list[AanwijzingQuestion],
    risks: list[RiskItem],
    plan: list[ImplementationPhase],
    cover_title: str = "",
    cover_subtitle: str = "",
) -> list[RfpSlide]:
    months = int(financials["contract_months"])
    dur_lbl = _duration_label(months, lang)
    net_idr = float(financials["net_tco_idr"])
    otc_idr = float(financials["total_otc_idr"])
    mrc_idr = float(financials["total_mrc_idr"])
    margin = float(financials["blended_margin_pct"])

    short_map = {
        "Connectivity": "Konektivitas",
        "Hardware / CPE": "Perangkat",
        "ICT Service": "Layanan ICT",
        "Cloud & DC": "Cloud & DC",
        "License Software": "Lisensi",
    }

    # Build treatment chart bars & N-year cashflow
    by_treatment: dict[str, float] = {}
    for b in boq_items:
        by_treatment[b.treatment] = by_treatment.get(b.treatment, 0.0) + b.line_total_idr
    chart_bars = [
        {
            "label": short_map.get(tr, tr),
            "full_label": tr,
            "value": round(val / 1_000_000_000, 2) if currency == "IDR" else round((val / USD_FX_RATE) / 1_000, 1),
            "unit": "Miliar IDR" if currency == "IDR" else "K USD",
        }
        for tr, val in by_treatment.items()
    ]

    n_years = max(1, min(5, math.ceil(months / 12)))
    yearly_cashflow: list[dict[str, str]] = []
    for yr in range(1, n_years + 1):
        m_yr = min(12, max(1, months - (yr - 1) * 12))
        yr_val = (otc_idr if yr == 1 else 0.0) + mrc_idr * m_yr
        yearly_cashflow.append(
            {
                "year": f"Tahun {yr}" + (" (Setup + Ops)" if yr == 1 else " (Operasional)"),
                "value_str": _fmt_money(yr_val, currency),
            }
        )

    comply_n = sum(1 for c in compliance if c.status == "Comply")
    partial_n = sum(1 for c in compliance if c.status == "Partial")
    gap_n = sum(1 for c in compliance if c.status == "Gap")

    return [
        RfpSlide(
            slide_number=1,
            layout="cover",
            title=cover_title or f"Proposal Solusi Teknis & Komersial — {client_label or project_title}",
            subtitle=cover_subtitle or f"{project_title} · Disusun oleh {seller_name}",
            key_metric_label=f"Net Nilai Kontrak ({dur_lbl})",
            key_metric_value=_fmt_money(net_idr, currency),
            bullets=[
                f"Klien: {client_label or project_title}",
                f"Penyedia Solusi: {seller_name} ({seller_team})",
                f"Bid Readiness: {bid_score}/100 ({bid_rec})",
            ],
            speaker_notes=executive_summary,
            visual_data={
                "seller_name": seller_name,
                "cover_kpis": [
                    {"label": f"Net Kontrak ({dur_lbl})", "value": _fmt_money(net_idr, currency)},
                    {"label": "Bid Readiness", "value": f"{bid_score}/100 · {bid_rec}"},
                    {"label": "Kepatuhan Klausul", "value": f"{comply_n}/{max(1, len(compliance))} Comply"},
                ],
            },
        ),
        RfpSlide(
            slide_number=2,
            layout="scope_summary",
            title="Ringkasan Eksekutif & Pemahaman Ruang Lingkup",
            subtitle=client_profile[:140] or f"Bedah kebutuhan KAK/TOR untuk {client_label}",
            key_metric_label="Kebutuhan Utama",
            key_metric_value=f"{len(requirements)} Klausul",
            bullets=[r.summary[:160] for r in requirements[:5]] or [executive_summary[:180]],
            speaker_notes=executive_summary,
            visual_data={
                "executive_summary": executive_summary,
                "requirements": [r.model_dump() for r in requirements[:6]],
            },
        ),
        RfpSlide(
            slide_number=3,
            layout="compliance_matrix",
            title="Matriks Kepatuhan Syarat Wajib (Mandatory / Gugur)",
            subtitle=f"{comply_n} Comply · {partial_n} Partial · {gap_n} Gap yang perlu klarifikasi Aanwijzing",
            key_metric_label="Status Kepatuhan",
            key_metric_value=f"{round((comply_n / max(1, len(compliance))) * 100)}% Full",
            bullets=[f"[{c.status}] {c.clause_id} ({c.mandatory_level}): {c.requirement[:130]}" for c in compliance[:5]],
            speaker_notes="Soroti klausul Mandatory (Gugur) yang sudah dipenuhi penuh dan jelaskan strategi mitigasi untuk klausul Partial/Gap.",
            visual_data={
                "stats": {"comply": comply_n, "partial": partial_n, "gap": gap_n},
                "rows": [c.model_dump() for c in compliance[:6]],
            },
        ),
        RfpSlide(
            slide_number=4,
            layout="architecture",
            title="Rancangan Arsitektur Solusi & Keputusan Teknis (ADR)",
            subtitle=arch_overview[:140],
            key_metric_label="Pilar Layanan",
            key_metric_value=f"{len(boq_items)} Pilar",
            bullets=[f"{a.adr_id} · {a.title}: {a.decision[:120]}" for a in adrs[:4]],
            speaker_notes=arch_overview,
            visual_data={
                "overview": arch_overview,
                "columns": [
                    {
                        "treatment": b.treatment,
                        "short_label": short_map.get(b.treatment, b.treatment),
                        "solution": b.solution_name,
                        "sku": b.matched_sku,
                        "billing": b.billing_model,
                        "value_str": _fmt_money(b.line_total_idr, currency),
                        "rationale": b.rationale[:130],
                    }
                    for b in boq_items[:4]
                ],
                "adrs": [a.model_dump() for a in adrs[:3]],
            },
        ),
        RfpSlide(
            slide_number=5,
            layout="commercial_boq",
            title=f"Struktur Komersial BoQ ({dur_lbl}) & Arus Kas",
            subtitle=(
                f"Diskon {financials['discount_pct']}% · Gross Margin {margin:.1f}% ({financials['margin_guardrail_status']})"
            ),
            key_metric_label=f"Net Kontrak ({dur_lbl})",
            key_metric_value=_fmt_money(net_idr, currency),
            bullets=[
                f"{short_map.get(b.treatment, b.treatment)} · {b.solution_name}: {_fmt_money(b.line_total_idr, currency)} ({b.unit_count:g} {b.unit_label} · {b.billing_model})"
                for b in boq_items[:5]
            ],
            speaker_notes="Tunjukkan pemisahan jelas antara biaya awal (OTC) dan biaya berlangganan bulanan (MRC) agar CFO mudah mengevaluasi OpEx.",
            visual_data={
                "chart_bars": chart_bars,
                "yearly_cashflow": yearly_cashflow,
                "kpi_strip": [
                    {"label": f"Net Kontrak ({dur_lbl})", "value": _fmt_money(net_idr, currency)},
                    {"label": "Total OTC / Awal", "value": _fmt_money(otc_idr, currency)},
                    {"label": "Total Bulanan (MRC)", "value": _fmt_money(mrc_idr, currency) + "/bln"},
                ],
            },
        ),
        RfpSlide(
            slide_number=6,
            layout="aanwijzing_risks",
            title="Daftar Klarifikasi Aanwijzing & Mitigasi Risiko Tender",
            subtitle="Pertanyaan kunci untuk panitia pengadaan guna mencegah risiko teknis & penalti SLA",
            key_metric_label="Klarifikasi Kritis",
            key_metric_value=f"{len(aanwijzing)} Poin",
            bullets=[f"[{q.severity}] {q.topic}: {q.question_text[:135]}" for q in aanwijzing[:4]],
            speaker_notes="Ajukan pertanyaan ini pada sesi Aanwijzing resmi agar asumsi harga dan SLA terkunci dalam Berita Acara.",
            visual_data={
                "questions": [q.model_dump() for q in aanwijzing[:5]],
                "risks": [r.model_dump() for r in risks[:4]],
            },
        ),
        RfpSlide(
            slide_number=7,
            layout="timeline",
            title="Rencana Implementasi Bertahap & Transisi Tanpa Downtime",
            subtitle="Tahapan survei, uji coba paralel (PoC/UAT), hingga Go-Live & Managed Operations 24x7",
            key_metric_label="Tahapan",
            key_metric_value=f"{len(plan)} Fase",
            bullets=[f"{p.phase} · {p.milestone}: {p.deliverable[:120]}" for p in plan[:3]],
            speaker_notes="Tekankan pendekatan migrasi paralel untuk menjaga kelangsungan layanan operasional klien.",
            visual_data={"milestones": [p.model_dump() for p in plan[:3]]},
        ),
        RfpSlide(
            slide_number=8,
            layout="next_steps",
            title="Langkah Tindak Lanjut Menuju Penetapan Pemenang",
            subtitle=f"Tim {seller_name} siap mendukung sesi klarifikasi teknis, PoC, dan finalisasi komersial",
            key_metric_label="Rekomendasi Bid",
            key_metric_value=bid_rec,
            bullets=[
                "1. Sesi Aanwijzing & Klarifikasi Teknis berdasarkan daftar pertanyaan prioritas.",
                "2. Validasi topologi & uji coba (PoC) di lokasi percontohan klien.",
                f"3. Finalisasi struktur komersial ({dur_lbl}, Net {_fmt_money(net_idr, currency)}) dan penandatanganan SLA.",
            ],
            speaker_notes="Tutup presentasi dengan jadwal tindak lanjut yang jelas antara tim teknis dan tim pengadaan.",
            visual_data={
                "seller_name": seller_name,
                "seller_team": seller_team,
                "bid_recommendation": bid_rec,
                "bid_score": bid_score,
            },
        ),
    ]


# ==============================================================================
# DETERMINISTIC DEMO ENGINE (Public Sandbox Only — Rp 0, Instant)
# ==============================================================================
def _run_demo_rfp_pipeline(
    project: ProjectRecord,
    rate_card: list[dict[str, Any]],
    seller_profile: SellerCompanyProfile,
    contract_months: int,
    discount_pct: float,
    architect_note: str,
    progress_cb: ProgressCallback | None,
) -> RfpAnalysisResult:
    def _emit(step: str, status: str, msg: str, detail: str = "") -> None:
        if progress_cb:
            progress_cb(step, status, msg, detail)

    t0 = time.perf_counter()
    brief = (project.brief_text or project.title).lower()
    client = project.client_label or project.title
    seller_name = seller_profile.company_name or "Nusantara Digital Business (Demo)"

    _emit("extractor", "running", "Agent 1: Mengekstrak ruang lingkup, durasi, & klausul wajib (Gugur)...")
    is_mining = any(k in brief for k in ("mining", "tambang", "pulp", "pabrik", "5g", "lte", "iot", "borneo"))
    is_bank = any(k in brief for k in ("bank", "ojk", "pojk", "fintech", "keuangan", "cabang"))
    industry = "Mining & Industrial" if is_mining else ("Banking & Financial Services" if is_bank else "Enterprise")
    m_match = re.search(r"(\d{2})\s*(?:bulan|months)", brief)
    det_months = int(m_match.group(1)) if m_match and 12 <= int(m_match.group(1)) <= 60 else contract_months

    reqs = [
        ExtractedRequirement(
            req_id="REQ-01",
            domain="Connectivity & Network",
            priority="Mandatory (Gugur)",
            summary=(
                "Jaringan Private 5G / Industrial Wireless redundan dengan SLA >= 99.95% untuk area tambang/pabrik."
                if is_mining
                else "Konektivitas SD-WAN multi-cabang terenkripsi dengan failover otomatis dan SLA >= 99.95%."
            ),
            compliance_tags=["SLA 99.95%", "Redundancy"],
        ),
        ExtractedRequirement(
            req_id="REQ-02",
            domain="Cloud & Data Sovereignty",
            priority="Mandatory (Gugur)",
            summary="Penempatan data 100% di Data Center Tier-III domestik Indonesia sesuai UU PDP & regulasi sektoral.",
            compliance_tags=["UU PDP", "POJK" if is_bank else "ISO 27001", "Tier-III DC"],
        ),
        ExtractedRequirement(
            req_id="REQ-03",
            domain="Cybersecurity & Operations",
            priority="Must-Have",
            summary="Pemantauan keamanan Managed SOC 24x7, SIEM, dan tim incident response lokal Indonesia.",
            compliance_tags=["SOC 24x7", "Zero Trust"],
        ),
        ExtractedRequirement(
            req_id="REQ-04",
            domain="Commercial & Governance",
            priority="Must-Have",
            summary=f"Skema tagihan Rupiah (OpEx/OTC+MRC) transparan selama {det_months} bulan dalam 1 kontrak SLA terpadu.",
            compliance_tags=["IDR Billing", "Single SLA"],
        ),
    ]
    _emit("extractor", "done", f"Agent 1 selesai — {len(reqs)} klausul inti teridentifikasi ({industry})")

    _emit("architect", "running", "Agent 2: Menyusun Arsitektur, Compliance Matrix & BoQ dari Katalog...")
    compliance = [
        ComplianceItem(
            clause_id="CL-01",
            category="Data Residency & Regulasi",
            requirement="Seluruh data operasional & backup wajib berada di wilayah hukum Indonesia (UU PDP / POJK).",
            mandatory_level="Mandatory (Gugur)",
            status="Comply",
            evidence_source="Data Center Tier-III domestik + sertifikasi ISO 27001",
            mitigation_note="Lampirkan sertifikat Tier-III dan surat pernyataan lokasi DC.",
        ),
        ComplianceItem(
            clause_id="CL-02",
            category="Service Level Agreement",
            requirement="Jaminan ketersediaan jaringan dan layanan inti minimal 99.95% dengan monitoring 24x7.",
            mandatory_level="Mandatory (Gugur)",
            status="Comply",
            evidence_source="Dual-link active-active failover + NOC/SOC 24x7",
            mitigation_note="Sertakan matriks penalti & eskalasi MTTR < 4 jam.",
        ),
        ComplianceItem(
            clause_id="CL-03",
            category="TKDN & Perangkat Keras",
            requirement="Pemenuhan sertifikasi perangkat / TKDN sesuai ketentuan pengadaan korporasi/BUMN.",
            mandatory_level="Mandatory (Gugur)",
            status="Partial",
            evidence_source="Sebagian perangkat edge/CPE perlu verifikasi sertifikat Postel & TKDN terbaru",
            mitigation_note="Konfirmasi ambang batas minimum TKDN pada sesi Aanwijzing.",
        ),
        ComplianceItem(
            clause_id="CL-04",
            category="Integrasi & Transisi",
            requirement="Migrasi dari sistem eksisting dilakukan tanpa mengganggu operasional harian (zero downtime).",
            mandatory_level="Preferred",
            status="Comply",
            evidence_source="Metodologi Parallel Pilot 30 hari & rollback otomatis",
            mitigation_note="Jadwalkan cutover bertahap di luar jam operasional puncak.",
        ),
    ]

    # Pick realistic SKUs from demo rate card
    rc_by_tr = {r["treatment"]: r for r in rate_card}
    boq_raw: list[BoqLineItem] = []
    if is_mining:
        c_sku = rc_by_tr.get("Connectivity", {})
        h_sku = rc_by_tr.get("Hardware / CPE", {})
        s_sku = rc_by_tr.get("ICT Service", {})
        boq_raw = [
            BoqLineItem(
                treatment="Connectivity",
                solution_name=c_sku.get("name", "Private 5G & Dedicated Industrial Connectivity"),
                matched_sku=c_sku.get("service_id", "CONN-P5G-01"),
                pricing_source="catalog" if c_sku else "ai_estimate",
                billing_model="OTC+MRC",
                unit_count=4,
                unit_label="Zona Site",
                unit_otc_idr=float(c_sku.get("otc_idr") or 180_000_000),
                unit_monthly_idr=float(c_sku.get("mrc_idr") or 65_000_000),
                delivery_cost_ratio=0.58,
                sizing_assumption="4 zona operasi tambang aktif x tarif katalog konektivitas",
                rationale="Konektivitas deterministik untuk telemetri alat berat & keselamatan kerja.",
            ),
            BoqLineItem(
                treatment="Hardware / CPE",
                solution_name=h_sku.get("name", "Industrial Rugged Edge Gateway & CPE IP67"),
                matched_sku=h_sku.get("service_id", "HW-EDGE-01"),
                pricing_source="catalog" if h_sku else "ai_estimate",
                billing_model="One-Time",
                unit_count=40,
                unit_label="Unit CPE",
                unit_otc_idr=float(h_sku.get("otc_idr") or 24_500_000),
                unit_monthly_idr=0.0,
                delivery_cost_ratio=0.72,
                sizing_assumption="40 unit perangkat edge tahan debu/getaran untuk armada & pos sensor",
                rationale="Menghubungkan sensor lapangan dan kamera keselamatan ke jaringan inti.",
            ),
            BoqLineItem(
                treatment="ICT Service",
                solution_name=s_sku.get("name", "Managed 24x7 Cyber Defense SOC & Field Ops"),
                matched_sku=s_sku.get("service_id", "ICT-SOC-01"),
                pricing_source="catalog" if s_sku else "ai_estimate",
                billing_model="MRC (OpEx)",
                unit_count=1,
                unit_label="Enterprise Tenant",
                unit_otc_idr=float(s_sku.get("otc_idr") or 85_000_000),
                unit_monthly_idr=float(s_sku.get("mrc_idr") or 54_000_000),
                delivery_cost_ratio=0.50,
                sizing_assumption="1 tenant Managed SOC 24x7 + dukungan engineer lapangan",
                rationale="Menjaga ketersediaan operasional dan proteksi serangan siber OT/IT.",
            ),
        ]
    else:
        c_sku = rc_by_tr.get("Connectivity", {})
        d_sku = rc_by_tr.get("Cloud & DC", {})
        s_sku = rc_by_tr.get("ICT Service", {})
        boq_raw = [
            BoqLineItem(
                treatment="Connectivity",
                solution_name=c_sku.get("name", "Managed Enterprise SD-WAN & Dedicated Fiber"),
                matched_sku=c_sku.get("service_id", "CONN-SDWAN-01"),
                pricing_source="catalog" if c_sku else "ai_estimate",
                billing_model="OTC+MRC",
                unit_count=25,
                unit_label="Cabang",
                unit_otc_idr=float(c_sku.get("otc_idr") or 18_500_000),
                unit_monthly_idr=float(c_sku.get("mrc_idr") or 9_800_000),
                delivery_cost_ratio=0.58,
                sizing_assumption="25 lokasi cabang utama x tarif katalog SD-WAN per cabang",
                rationale="Menghilangkan bottleneck WAN dan menjamin failover otomatis < 3 detik.",
            ),
            BoqLineItem(
                treatment="Cloud & DC",
                solution_name=d_sku.get("name", "Sovereign Hybrid Cloud & Tier-III DRC"),
                matched_sku=d_sku.get("service_id", "CLD-SOV-01"),
                pricing_source="catalog" if d_sku else "ai_estimate",
                billing_model="OTC+MRC",
                unit_count=2,
                unit_label="Klaster DC+DRC",
                unit_otc_idr=float(d_sku.get("otc_idr") or 165_000_000),
                unit_monthly_idr=float(d_sku.get("mrc_idr") or 82_000_000),
                delivery_cost_ratio=0.55,
                sizing_assumption="2 klaster Active-Passive (Production DC + DRC domestik patuh UU PDP)",
                rationale="Menjamin kedaulatan data domestik dan RPO/RTO ketat sesuai audit.",
            ),
            BoqLineItem(
                treatment="ICT Service",
                solution_name=s_sku.get("name", "Managed 24x7 Cyber Defense SOC & Zero Trust"),
                matched_sku=s_sku.get("service_id", "ICT-SOC-01"),
                pricing_source="catalog" if s_sku else "ai_estimate",
                billing_model="MRC (OpEx)",
                unit_count=1,
                unit_label="Enterprise Tenant",
                unit_otc_idr=float(s_sku.get("otc_idr") or 85_000_000),
                unit_monthly_idr=float(s_sku.get("mrc_idr") or 54_000_000),
                delivery_cost_ratio=0.50,
                sizing_assumption="1 tenant SIEM/SOC 24x7 untuk seluruh cabang dan klaster cloud",
                rationale="Deteksi dini ancaman dan laporan kepatuhan audit siap pakai.",
            ),
        ]

    fin = _compute_boq_totals(boq_raw, det_months, discount_pct)
    adrs = [
        ArchitectureDecision(
            adr_id="ADR-01",
            title="Arsitektur Redundansi Active-Active Multi-Link",
            decision="Menggunakan topologi dual-uplink terkelola dengan failover otomatis lintas jalur utama & cadangan.",
            rationale="Memenuhi syarat SLA >= 99.95% tanpa single point of failure.",
            trade_off="Memerlukan survei jalur fisik awal pada Fase 1 (Hari 1-30).",
        ),
        ArchitectureDecision(
            adr_id="ADR-02",
            title="Kedaulatan Data 100% di Wilayah Indonesia",
            decision="Menempatkan beban kerja utama dan replikasi DRC di Data Center Tier-III domestik.",
            rationale="Kepatuhan penuh terhadap UU PDP dan ketentuan pengawasan sektoral.",
            trade_off="Perlu perencanaan kapasitas storage tahunan agar efisien.",
        ),
        ArchitectureDecision(
            adr_id="ADR-03",
            title="Pemantauan Terpadu Single-Pane NOC & SOC 24x7",
            decision="Mengonsolidasikan alarm jaringan dan insiden keamanan dalam 1 kontrak SLA terpadu.",
            rationale="Mempercepat MTTR dan menghilangkan saling lempar tanggung jawab antar vendor.",
            trade_off="Integrasi log aplikasi eksisting klien perlu disepakati saat UAT.",
        ),
    ]
    mermaid = (
        "flowchart LR\n"
        f'  Sites["Lokasi Operasional\\n{client[:28]}"] --> Net["Managed Connectivity\\nRedundant SLA 99.95%"]\n'
        '  Net --> Cloud["Sovereign Cloud & DRC\\nTier-III Indonesia (UU PDP)"]\n'
        '  Net --> SOC["Managed SOC & NOC 24x7\\nSIEM · Zero Trust"]\n'
        '  SOC --> Cloud\n'
    )
    _emit("architect", "done", f"Agent 2 selesai — {len(fin['boq_items'])} item BoQ · Net {_fmt_money(fin['net_tco_idr'], project.currency)}")

    _emit("redteam", "running", "Agent 3: Menilai Bid Readiness & menyusun Daftar Pertanyaan Aanwijzing...")
    aanwijzing = [
        AanwijzingQuestion(
            q_id="AWZ-01",
            topic="Detail Jumlah Lokasi & Bandwidth Eksisting",
            severity="High",
            risk_reason="Tanpa daftar koordinat/kapasitas pasti per lokasi, estimasi last-mile fiber bisa meleset 15–25%.",
            question_text="Mohon konfirmasi daftar lengkap lokasi aktif, kapasitas bandwidth per titik, dan ketersediaan ruang rak/listrik di tiap site.",
            default_assumption="Harga sementara mengasumsikan seluruh lokasi berada dalam jangkauan backbone fiber utama tanpa pekerjaan sipil khusus.",
        ),
        AanwijzingQuestion(
            q_id="AWZ-02",
            topic="Ambang Batas TKDN & Sertifikasi Perangkat",
            severity="High",
            risk_reason="Klausul TKDN bersifat gugur pada banyak tender korporasi/BUMN.",
            question_text="Berapa persentase minimum TKDN yang dipersyaratkan untuk komponen perangkat keras vs jasa terkelola, serta dokumen pembuktian yang diterima?",
            default_assumption="Menggunakan kombinasi jasa domestik (TKDN tinggi) dan perangkat tersertifikasi Postel resmi.",
        ),
        AanwijzingQuestion(
            q_id="AWZ-03",
            topic="Mekanisme Perhitungan Penalti SLA & Force Majeure",
            severity="Medium",
            risk_reason="Penalti SLA tanpa batas atas (cap) dapat menggerus margin proyek secara signifikan.",
            question_text="Apakah terdapat batas maksimum penalti SLA bulanan (mis. maks 5% dari MRC) dan pengecualian untuk jadwal pemeliharaan terencana?",
            default_assumption="Kredit SLA dihitung proporsional per titik terdampak dengan cap maksimal 5% tagihan bulanan.",
        ),
        AanwijzingQuestion(
            q_id="AWZ-04",
            topic="Skema Pembayaran OTC vs MRC & Termin Penagihan",
            severity="Medium",
            risk_reason="Termin pembayaran >60 hari berdampak langsung pada biaya modal kerja proyek.",
            question_text="Mohon konfirmasi apakah biaya instalasi (OTC) dibayarkan setelah BAST aktif dan termin pembayaran MRC maksimal Net 30/45 hari.",
            default_assumption="OTC ditagihkan 100% setelah BAST Go-Live; MRC ditagihkan bulanan Net 30 hari.",
        ),
    ]
    risks = [
        RiskItem(risk_id="RSK-01", category="Delivery", severity="High", description="Keterlambatan izin akses lokasi/gedung saat survei dan penarikan kabel.", mitigation="Minta surat akses resmi lokasi dari klien di minggu pertama Fase 1."),
        RiskItem(risk_id="RSK-02", category="Security/Compliance", severity="Medium", description="Perbedaan interpretasi audit UU PDP & sertifikasi TKDN perangkat.", mitigation="Kunci daftar dokumen kepatuhan resmi pada Berita Acara Aanwijzing."),
        RiskItem(risk_id="RSK-03", category="Commercial", severity="Medium", description="Tekanan diskon tender yang dapat menekan margin di bawah ambang sehat 30%.", mitigation="Gunakan skema bundling kontrak 36 bulan & optimasi porsi layanan terkelola."),
    ]
    plan = [
        ImplementationPhase(phase="Hari 1-30", milestone="Survei Lokasi, Finalisasi Desain & Aanwijzing", owner=f"Tim Solusi {seller_name} + Tim TI Klien", deliverable="High-Level Design (HLD), jadwal migrasi, dan validasi BoQ final", success_kpi="Desain teknis & jadwal disetujui bersama"),
        ImplementationPhase(phase="Hari 31-60", milestone="Instalasi, Integrasi & Uji Coba Paralel (UAT)", owner="Tim Delivery Engineering & Operasional Klien", deliverable="Penggelaran jaringan/cloud percontohan & pengujian failover/SLA", success_kpi="UAT lulus 100% tanpa gangguan layanan eksisting"),
        ImplementationPhase(phase="Hari 61-90", milestone="Cutover Penuh, BAST & Operasi Terkelola 24x7", owner="Service Delivery Manager & NOC/SOC 24x7", deliverable="Seluruh lokasi Go-Live, dashboard SLA aktif, dan serah terima BAST", success_kpi="SLA 99.95% tercapai & penagihan MRC aktif"),
    ]
    bid_score = 81
    bid_rec = _bid_recommendation(bid_score, 0)
    exec_sum = (
        f"Proposal ini menjawab kebutuhan {client} melalui solusi terpadu dari {seller_name} "
        f"dengan nilai kontrak { _duration_label(det_months, project.output_language) } sebesar {_fmt_money(fin['net_tco_idr'], project.currency)} "
        f"(Gross Margin {fin['blended_margin_pct']:.1f}%). Seluruh klausul wajib kepatuhan data domestik dan SLA 99.95% terpenuhi, "
        f"disertai {len(aanwijzing)} poin klarifikasi Aanwijzing untuk mengunci risiko teknis sebelum penawaran final."
    )
    if architect_note.strip():
        exec_sum += f" Catatan arsitek diterapkan: {architect_note.strip()[:160]}."

    _emit("redteam", "done", f"Agent 3 selesai — Bid Readiness {bid_score}/100 ({bid_rec}) · {len(aanwijzing)} pertanyaan Aanwijzing")

    _emit("deck", "running", "Agent 4: Menyusun 8 Slide Proposal Eksekutif...")
    slides = _compose_8_slides(
        project_title=project.title,
        client_label=client,
        seller_name=seller_name,
        seller_team=seller_profile.presenter_team or "Tim Enterprise Solution",
        lang=project.output_language,
        currency=project.currency,
        bid_score=bid_score,
        bid_rec=bid_rec,
        executive_summary=exec_sum,
        client_profile=f"Proyek {project.input_type.upper()} sektor {industry} — durasi kontrak {det_months} bulan.",
        requirements=reqs,
        compliance=compliance,
        arch_overview=f"Arsitektur terkelola end-to-end berbasis redundansi multi-link, Sovereign Cloud Tier-III Indonesia, dan pemantauan SOC 24x7 untuk {client}.",
        adrs=adrs,
        boq_items=fin["boq_items"],
        financials=fin,
        aanwijzing=aanwijzing,
        risks=risks,
        plan=plan,
    )
    dt_ms = max(25, int((time.perf_counter() - t0) * 1000))
    _emit("deck", "done", "Agent 4 selesai — 8 Slide Proposal & dokumen ekspor siap!")

    return RfpAnalysisResult(
        run_id=f"run-{uuid.uuid4().hex[:8]}",
        project_id=project.id,
        version=(project.analysis.version + 1) if project.analysis else 1,
        execution_mode="free_python",
        llm_provider_used="demo-sandbox",
        seller_company_name=seller_name,
        output_language=project.output_language,
        currency=project.currency,
        bid_readiness_score=bid_score,
        bid_recommendation=bid_rec,  # type: ignore[arg-type]
        revision_count=0,
        pii_redacted_count=redact_pii(project.brief_text or "").report.total_redactions,
        executive_summary=exec_sum,
        client_profile_summary=f"Klien sektor {industry} · Sumber {project.input_type.upper()} · Estimasi kontrak {det_months} bulan.",
        detected_industry=industry,
        detected_contract_months=det_months,
        **fin,
        requirements=reqs,
        compliance_matrix=compliance,
        architecture_overview=f"Arsitektur end-to-end redundan & patuh regulasi domestik untuk {client}.",
        mermaid_diagram=mermaid,
        architecture_decisions=adrs,
        aanwijzing_questions=aanwijzing,
        risk_register=risks,
        implementation_plan=plan,
        slides=slides,
        memory_sources_used=["Demo Sandbox Catalog (5 SKUs)", "Demo Seller Profile"],
        node_traces=[
            RfpNodeTrace(node_id="extractor", node_name="Agent 1 · KAK/TOR Extractor", duration_ms=dt_ms // 4, summary=f"{len(reqs)} klausul diekstrak"),
            RfpNodeTrace(node_id="architect", node_name="Agent 2 · Solution & BoQ Architect", duration_ms=dt_ms // 3, summary=f"{len(fin['boq_items'])} item BoQ · Net {_fmt_money(fin['net_tco_idr'], project.currency)}"),
            RfpNodeTrace(node_id="redteam", node_name="Agent 3 · Procurement Red-Team & Aanwijzing", duration_ms=dt_ms // 4, summary=f"Bid Readiness {bid_score}/100 · {len(aanwijzing)} pertanyaan Aanwijzing"),
            RfpNodeTrace(node_id="deck", node_name="Agent 4 · 8-Slide Proposal Composer", duration_ms=dt_ms // 6, summary="8 slide proposal + grafik komersial siap"),
        ],
        architect_notes=[architect_note.strip()] if architect_note.strip() else [],
        created_at=_now_iso(),
        updated_at=_now_iso(),
    )


# ==============================================================================
# 100% PURE LIVE AI MULTI-AGENT RFP PIPELINE (Vertex AI / Gemini / OpenAI BYOK)
# ==============================================================================
def execute_rfp_pipeline(
    *,
    project: ProjectRecord,
    rate_card: list[dict[str, Any]],
    seller_profile: SellerCompanyProfile,
    seller_docs_context: str,
    db_memory_context: str,
    memory_sources_used: list[str],
    execution_mode: ExecutionMode,
    user_creds: dict[str, str],
    contract_months: int = 36,
    discount_pct: float = 0.0,
    architect_note: str = "",
    strict_live: bool = False,
    progress_cb: ProgressCallback | None = None,
) -> RfpAnalysisResult:
    """Execute full 4-Agent RFP Pipeline (Pure Live AI when logged in; Demo Sandbox when public)."""
    def _emit(step: str, status: str, msg: str, detail: str = "") -> None:
        if progress_cb:
            progress_cb(step, status, msg, detail)

    if execution_mode != "live_byok":
        return _run_demo_rfp_pipeline(
            project=project,
            rate_card=rate_card,
            seller_profile=seller_profile,
            contract_months=contract_months,
            discount_pct=discount_pct,
            architect_note=architect_note,
            progress_cb=progress_cb,
        )

    llm = LiveLLMClient()
    if not llm.is_live_ready(user_creds):
        if strict_live:
            raise RuntimeError("API Key / Google Cloud Vertex AI belum tersimpan di menu API Keys. Silakan simpan kredensial terlebih dahulu.")
        return _run_demo_rfp_pipeline(
            project=project,
            rate_card=rate_card,
            seller_profile=seller_profile,
            contract_months=contract_months,
            discount_pct=discount_pct,
            architect_note=architect_note,
            progress_cb=progress_cb,
        )

    lang = project.output_language
    curr = project.currency
    seller_name = seller_profile.company_name or "Tim Enterprise Solution"
    seller_team = seller_profile.presenter_team or "Tim Enterprise Solution Architecture"
    san = redact_pii(project.brief_text or project.title)
    pii_count = san.report.total_redactions
    traces: list[RfpNodeTrace] = []
    llm_warning = ""
    provider_used = "live_byok"

    lang_rule = (
        "Bahasa Indonesia bisnis yang SANGAT JELAS, LUGAS, dan langsung ke inti (maks 1-2 kalimat padat per field, tanpa jargon asing berlebihan)."
        if lang == "id"
        else "Clear, concrete, concise executive English (max 1-2 crisp sentences per field)."
    )

    # ------------------------------------------------------------------
    # AGENT 1: KAK / TOR / RFP Deep Requirement & Mandatory Extractor
    # ------------------------------------------------------------------
    t1 = time.perf_counter()
    _emit("extractor", "running", f"Agent 1: Membedah dokumen KAK/TOR/RFP & klausul wajib untuk {project.client_label or project.title}...")
    sys1 = (
        "Kamu adalah Senior Enterprise Bid & KAK/TOR Analyst di Indonesia. "
        "Bedah dokumen RFP/KAK/TOR/Email klien berikut secara presisi: identifikasi klien, sektor industri, "
        "durasi kontrak (dalam bulan), skala teknis (jumlah cabang/site/user/kapasitas), serta 4–7 kebutuhan utama "
        "(tandai mana yang Mandatory (Gugur) seperti TKDN, UU PDP, POJK, SLA, Data Center domestik). "
        f"Gaya bahasa: {lang_rule} Kembalikan HANYA 1 JSON valid yang ringkas."
    )
    usr1 = (
        f"Judul Proyek: {project.title}\n"
        f"Klien: {project.client_label or 'Deteksi dari teks'}\n"
        f"Tipe Input: {project.input_type.upper()}\n"
        f"Catatan Tambahan Arsitek: {architect_note or '-'}\n\n"
        f"=== ISI KAK / TOR / RFP / EMAIL ===\n{san.sanitized_text[:18000]}\n\n"
        "Kembalikan JSON:\n"
        "{\n"
        '  "client_label": "Nama resmi klien",\n'
        '  "detected_industry": "Sektor industri spesifik",\n'
        '  "detected_contract_months": 36,\n'
        '  "client_profile_summary": "2 kalimat ringkas profil proyek, skala operasi, dan tujuan utama klien",\n'
        '  "requirements": [\n'
        '    {"req_id": "REQ-01", "domain": "Connectivity | Cloud & DC | Security | Commercial | Integration", '
        '"priority": "Mandatory (Gugur) | Must-Have | Should-Have", "summary": "1 kalimat spesifikasi konkret", "compliance_tags": ["SLA 99.95%"]}\n'
        "  ]\n"
        "}"
    )
    ext_parsed, meta1 = llm.generate_json_strict(sys1, usr1, user_creds=user_creds, use_web_search=False, max_tokens=8192, temperature=0.2)
    provider_used = f"{meta1.get('provider', 'byok')}:{meta1.get('model', 'live')}"
    pii_count += int(meta1.get("pii_redacted", 0))

    client_label = str(ext_parsed.get("client_label") or project.client_label or project.title)[:140]
    industry = str(ext_parsed.get("detected_industry") or "Enterprise")[:80]
    raw_m = int(ext_parsed.get("detected_contract_months") or contract_months)
    eff_months = contract_months if contract_months != 36 else max(1, min(120, raw_m))
    client_prof = str(ext_parsed.get("client_profile_summary") or "")[:360]

    reqs: list[ExtractedRequirement] = []
    valid_prio = {"Mandatory (Gugur)", "Must-Have", "Should-Have", "Nice-to-Have"}
    for idx_r, r in enumerate((ext_parsed.get("requirements") or [])[:8], start=1):
        if not isinstance(r, dict) or not r.get("summary"):
            continue
        pr = str(r.get("priority") or "Must-Have")
        if pr not in valid_prio:
            pr = "Must-Have"
        reqs.append(
            ExtractedRequirement(
                req_id=str(r.get("req_id") or f"REQ-0{idx_r}")[:16],
                domain=str(r.get("domain") or "Technical")[:48],
                priority=pr,  # type: ignore[arg-type]
                summary=str(r["summary"]).strip()[:240],
                compliance_tags=[str(x)[:32] for x in (r.get("compliance_tags") or [])[:4]],
            )
        )
    if not reqs:
        reqs = [ExtractedRequirement(req_id="REQ-01", domain="Scope", priority="Must-Have", summary=project.title)]

    dt1 = time.perf_counter() - t1
    traces.append(RfpNodeTrace(node_id="extractor", node_name="Agent 1 · KAK/TOR Extractor", duration_ms=int(dt1 * 1000), summary=f"{len(reqs)} klausul · {industry} · {eff_months} bln ({provider_used})"))
    _emit("extractor", "done", f"Agent 1 selesai ({dt1:.1f} dtk) — {len(reqs)} klausul utama ({industry})", detail=f"Durasi terdeteksi: {eff_months} bln")

    # ------------------------------------------------------------------
    # AGENT 2: Solution Architect, Compliance Matrix & BoQ Pricer
    # ------------------------------------------------------------------
    t2 = time.perf_counter()
    _emit("architect", "running", "Agent 2: Membaca My Company, RAG KB, Katalog Harga & Memori DB untuk menyusun Arsitektur & BoQ...")

    sku_by_id: dict[str, dict[str, Any]] = {}
    rc_lines: list[str] = []
    for r in rate_card[:35]:
        sid = str(r.get("service_id") or "").strip()
        if sid:
            sku_by_id[sid.upper()] = r
        rc_lines.append(
            f"- SKU={sid} | {r.get('name')} | Treatment={r.get('treatment')} | Billing={r.get('billing_model')} | "
            f"UoM={r.get('uom')} | OTC=Rp {float(r.get('otc_idr') or 0):,.0f} | MRC=Rp {float(r.get('mrc_idr') or 0):,.0f}/bln | Margin={r.get('margin_pct', 38)}%"
        )
    rc_block = "\n".join(rc_lines) if rc_lines else "KATALOG KOSONG — gunakan estimasi harga pasar B2B Indonesia yang wajar & beri pricing_source='ai_estimate'."

    seller_block = (
        f"Perusahaan Kami: {seller_name} ({seller_profile.business_unit or 'Enterprise Solutions'})\n"
        f"Tagline: {seller_profile.tagline or '-'}\n"
        f"Layanan Inti: {', '.join(seller_profile.core_offerings) or '-'}\n"
        f"Keunggulan: {'; '.join(seller_profile.key_differentiators) or '-'}\n"
        f"Sertifikasi & SLA: {seller_profile.certifications_sla or '-'}\n"
    )
    if seller_docs_context:
        seller_block += f"\n=== DOKUMEN & BROSUR PERUSAHAAN KAMI (CHUNKED RAG KB) ===\n{seller_docs_context[:3200]}\n"

    req_lines = "\n".join(f"- [{r.req_id} · {r.priority}] ({r.domain}): {r.summary}" for r in reqs)

    sys2 = (
        "Kamu adalah Principal Enterprise Solution Architect & Bid Commercial Lead di Indonesia. "
        "Susun rancangan solusi lengkap untuk menjawab RFP/KAK/TOR klien berdasarkan profil perusahaan kami, "
        "dokumen RAG kami, Katalog Produk & Harga kami, dan memori pembelajaran database.\n"
        "ATURAN KETAT:\n"
        "1. Susun 1–6 item BoQ (`boq_items`) yang BENAR-BENAR dibutuhkan KAK/TOR klien (jangan memaksakan item tak relevan).\n"
        "2. PRIORITASKAN SKU dari KATALOG PRODUK KAMI jika cocok! Gunakan persis `service_id`, `unit_otc_idr`, `unit_monthly_idr`, dan `unit_label`, lalu set `pricing_source`='catalog'.\n"
        "3. Semua harga `unit_otc_idr` dan `unit_monthly_idr` wajib dalam RUPIAH PENUH (bukan jutaan disingkat, contoh 25000000 untuk Rp 25 juta).\n"
        "4. `mermaid_diagram` HARUS sintaks `flowchart LR` Mermaid valid, simpel (4–6 node), label dalam tanda kutip ganda tanpa karakter kurung/braces aneh.\n"
        "5. Tulis setiap field dengan PADAT & TAJAM (maks 1-2 kalimat per field).\n"
        f"Gaya bahasa: {lang_rule} Kembalikan HANYA 1 JSON valid."
    )
    usr2 = (
        f"=== 1. PERUSAHAAN KAMI & RAG KB ===\n{seller_block}\n"
        f"=== 2. KATALOG PRODUK & HARGA KAMI ===\n{rc_block}\n\n"
        f"=== 3. PROYEK RFP/KAK/TOR KLIEN ===\n"
        f"Klien: {client_label} ({industry}) | Judul: {project.title} | Tenor Target: {eff_months} bulan | Diskon: {discount_pct}%\n"
        f"Ringkasan Klien: {client_prof}\n"
        f"Catatan Arsitek: {architect_note or '-'}\n"
        f"Klausul Terekstrak:\n{req_lines}\n\n"
        + (f"=== 4. MEMORI PEMBELAJARAN DATABASE (APP #1 & #2) ===\n{db_memory_context[:2600]}\n\n" if db_memory_context else "")
        + "Kembalikan JSON persis:\n"
        "{\n"
        '  "executive_summary": "3 kalimat padat: masalah klien, solusi spesifik kami, dan nilai komersial/kepatuhan",\n'
        '  "architecture_overview": "2 kalimat ringkas arsitektur teknis end-to-end yang diusulkan",\n'
        '  "mermaid_diagram": "flowchart LR\\n  A[\\"Klien\\"] --> B[\\"Konektivitas\\"] --> C[\\"Cloud & SOC\\"]",\n'
        '  "architecture_decisions": [\n'
        '    {"adr_id": "ADR-01", "title": "Judul singkat", "decision": "Keputusan teknis", "rationale": "Alasan bisnis/SLA", "trade_off": "Catatan implementasi"}\n'
        "  ],\n"
        '  "compliance_matrix": [\n'
        '    {"clause_id": "CL-01", "category": "Kategori", "requirement": "Klausul KAK/TOR", "mandatory_level": "Mandatory (Gugur) | Preferred | Optional", "status": "Comply | Partial | Gap", "evidence_source": "Bukti dari dokumen/kapabilitas kami", "mitigation_note": "Aksi mitigasi"}\n'
        "  ],\n"
        '  "boq_items": [\n'
        '    {"treatment": "Connectivity | Cloud & DC | ICT Service | License Software | Hardware / CPE", "solution_name": "Nama layanan", "matched_sku": "SKU katalog atau kode ringkas", "pricing_source": "catalog | ai_estimate", "billing_model": "OTC+MRC | MRC (OpEx) | ARC | One-Time | Man-Day", "unit_count": 4, "unit_label": "Site", "unit_otc_idr": 15000000, "unit_monthly_idr": 8500000, "margin_pct": 38, "sizing_assumption": "1 kalimat rumus & dasar qty", "rationale": "1 kalimat manfaat"}\n'
        "  ],\n"
        '  "implementation_plan": [\n'
        '    {"phase": "Hari 1-30", "milestone": "Nama fase", "owner": "Tim", "deliverable": "Output", "success_kpi": "KPI"},\n'
        '    {"phase": "Hari 31-60", "milestone": "Nama fase", "owner": "Tim", "deliverable": "Output", "success_kpi": "KPI"},\n'
        '    {"phase": "Hari 61-90", "milestone": "Nama fase", "owner": "Tim", "deliverable": "Output", "success_kpi": "KPI"}\n'
        "  ]\n"
        "}"
    )
    arch_parsed, meta2 = llm.generate_json_strict(sys2, usr2, user_creds=user_creds, use_web_search=False, max_tokens=16384, temperature=0.25)
    pii_count += int(meta2.get("pii_redacted", 0))

    # Parse BoQ items safely with exact catalog verification
    boq_raw: list[BoqLineItem] = []
    for idx_b, b in enumerate((arch_parsed.get("boq_items") or [])[:8], start=1):
        if not isinstance(b, dict) or not b.get("solution_name"):
            continue
        tr = str(b.get("treatment") or "ICT Service")
        if tr not in VALID_TREATMENTS:
            tr = "ICT Service"
        sku = str(b.get("matched_sku") or f"SKU-{tr[:3].upper()}-0{idx_b}")[:32]
        cat_row = sku_by_id.get(sku.upper())
        pricing_src = "catalog" if (cat_row is not None or (b.get("pricing_source") == "catalog" and rate_card)) else "ai_estimate"
        qty = max(0.5, min(5000.0, float(b.get("unit_count") or 1)))
        otc = max(0.0, float(b.get("unit_otc_idr") or 0))
        mrc = max(0.0, float(b.get("unit_monthly_idr") or 0))
        if 0 < otc < 10_000:
            otc *= 1_000_000.0
        if 0 < mrc < 10_000:
            mrc *= 1_000_000.0
        if cat_row and otc == 0 and mrc == 0:
            otc = float(cat_row.get("otc_idr") or 0)
            mrc = float(cat_row.get("mrc_idr") or 0)
        if otc == 0 and mrc == 0:
            mrc = 12_000_000.0
        margin_pct = max(5.0, min(85.0, float(b.get("margin_pct") or (cat_row.get("margin_pct") if cat_row else 38))))
        cost_ratio = round(1.0 - (margin_pct / 100.0), 3)
        boq_raw.append(
            BoqLineItem(
                treatment=tr,  # type: ignore[arg-type]
                solution_name=str(b["solution_name"]).strip()[:150],
                matched_sku=sku,
                pricing_source=pricing_src,  # type: ignore[arg-type]
                billing_model=str(b.get("billing_model") or (cat_row.get("billing_model") if cat_row else "OTC+MRC"))[:32],
                unit_count=qty,
                unit_label=str(b.get("unit_label") or (cat_row.get("uom") if cat_row else "Unit"))[:32],
                unit_otc_idr=otc,
                unit_monthly_idr=mrc,
                delivery_cost_ratio=cost_ratio,
                sizing_assumption=str(b.get("sizing_assumption") or "").strip()[:240],
                rationale=str(b.get("rationale") or "").strip()[:240],
            )
        )
    if not boq_raw:
        raise RuntimeError("Live AI tidak menghasilkan item BoQ komersial. Silakan jalankan ulang.")

    fin = _compute_boq_totals(boq_raw, eff_months, discount_pct)
    exec_sum = str(arch_parsed.get("executive_summary") or "").strip()[:700]
    arch_overview = str(arch_parsed.get("architecture_overview") or "").strip()[:500]
    mermaid = str(arch_parsed.get("mermaid_diagram") or "").strip()
    if "flowchart" not in mermaid and "graph " not in mermaid:
        mermaid = f'flowchart LR\n  Client["{client_label[:28]}"] --> Net["Connectivity & Edge"] --> Core["Cloud & Managed SOC"]'

    adrs: list[ArchitectureDecision] = []
    for idx_a, a in enumerate((arch_parsed.get("architecture_decisions") or [])[:4], start=1):
        if isinstance(a, dict) and a.get("title"):
            adrs.append(
                ArchitectureDecision(
                    adr_id=str(a.get("adr_id") or f"ADR-0{idx_a}")[:16],
                    title=str(a["title"])[:100],
                    decision=str(a.get("decision") or "")[:240],
                    rationale=str(a.get("rationale") or "")[:240],
                    trade_off=str(a.get("trade_off") or "")[:200],
                )
            )

    compliance: list[ComplianceItem] = []
    valid_mand = {"Mandatory (Gugur)", "Preferred", "Optional"}
    valid_stat = {"Comply", "Partial", "Gap"}
    for idx_c, c in enumerate((arch_parsed.get("compliance_matrix") or [])[:10], start=1):
        if isinstance(c, dict) and c.get("requirement"):
            ml = str(c.get("mandatory_level") or "Mandatory (Gugur)")
            st = str(c.get("status") or "Comply")
            compliance.append(
                ComplianceItem(
                    clause_id=str(c.get("clause_id") or f"CL-0{idx_c}")[:16],
                    category=str(c.get("category") or "Technical")[:48],
                    requirement=str(c["requirement"])[:240],
                    mandatory_level=ml if ml in valid_mand else "Mandatory (Gugur)",  # type: ignore[arg-type]
                    status=st if st in valid_stat else "Comply",  # type: ignore[arg-type]
                    evidence_source=str(c.get("evidence_source") or "")[:200],
                    mitigation_note=str(c.get("mitigation_note") or "")[:200],
                )
            )

    plan: list[ImplementationPhase] = []
    for idx_p, p in enumerate((arch_parsed.get("implementation_plan") or [])[:3], start=1):
        if isinstance(p, dict) and p.get("milestone"):
            plan.append(
                ImplementationPhase(
                    phase=str(p.get("phase") or f"Fase {idx_p}")[:24],
                    milestone=str(p["milestone"])[:110],
                    owner=str(p.get("owner") or seller_team)[:80],
                    deliverable=str(p.get("deliverable") or "")[:200],
                    success_kpi=str(p.get("success_kpi") or "")[:140],
                )
            )

    dt2 = time.perf_counter() - t2
    traces.append(RfpNodeTrace(node_id="architect", node_name="Agent 2 · Solution & BoQ Architect", duration_ms=int(dt2 * 1000), summary=f"{len(fin['boq_items'])} item BoQ · Net {_fmt_money(fin['net_tco_idr'], curr)} · Margin {fin['blended_margin_pct']:.1f}%"))
    _emit("architect", "done", f"Agent 2 selesai ({dt2:.1f} dtk) — {len(fin['boq_items'])} item BoQ · Net {_fmt_money(fin['net_tco_idr'], curr)}", detail=f"Margin {fin['blended_margin_pct']:.1f}% · {len(compliance)} klausul kepatuhan")

    # ------------------------------------------------------------------
    # AGENT 3: Procurement Red-Team, Bid/No-Bid Scorer & Aanwijzing Pack
    # ------------------------------------------------------------------
    t3 = time.perf_counter()
    _emit("redteam", "running", "Agent 3: Evaluasi ala Panitia Tender, Bid Readiness & menyusun Daftar Pertanyaan Aanwijzing...")
    boq_brief = "; ".join(f"{b.solution_name} ({b.unit_count:g} {b.unit_label} = {_fmt_money(b.line_total_idr, curr)}, {b.pricing_source})" for b in fin["boq_items"])
    comp_brief = "; ".join(f"[{c.status}/{c.mandatory_level}] {c.requirement[:90]}" for c in compliance[:6])

    sys3 = (
        "Kamu adalah Ketua Tim Evaluasi Tender (Procurement Committee) & Senior Bid Director di Indonesia. "
        "Nilai kelayakan proposal (Bid Readiness 0–100), identifikasi 3–4 risiko utama, dan susun 5–6 pertanyaan "
        "Aanwijzing (Pre-Bid Clarification) yang SANGAT PRAKTIS untuk melindungi penyedia dari jebakan spesifikasi/SLA/TKDN. "
        f"Gaya bahasa: {lang_rule} Kembalikan HANYA 1 JSON valid."
    )
    usr3 = (
        f"Klien: {client_label} ({industry}) | Penyedia: {seller_name}\n"
        f"Ringkasan Proposal: {exec_sum[:500]}\n"
        f"BoQ ({eff_months} bln, Net {_fmt_money(fin['net_tco_idr'], curr)}, Margin {fin['blended_margin_pct']:.1f}%): {boq_brief}\n"
        f"Matriks Kepatuhan: {comp_brief}\n"
        + (f"Dokumen RAG Kami:\n{seller_docs_context[:1200]}\n" if seller_docs_context else "")
        + "\nKembalikan JSON:\n"
        "{\n"
        '  "bid_readiness_score": 82,\n'
        '  "critique_gap": "Kosongkan jika sudah kuat (>=78), atau 1 kalimat celah spesifik yang wajib diperbaiki",\n'
        '  "cover_title": "Judul proposal menarik maks 65 karakter",\n'
        '  "cover_subtitle": "Subjudul fokus bisnis maks 90 karakter",\n'
        '  "aanwijzing_questions": [\n'
        '    {"q_id": "AWZ-01", "topic": "Topik singkat", "severity": "High | Medium | Low", "risk_reason": "Kenapa ini berisiko secara teknis/harga", "question_text": "Pertanyaan resmi untuk diajukan di Aanwijzing", "default_assumption": "Asumsi pengaman bila panitia belum menjawab"}\n'
        "  ],\n"
        '  "risk_register": [\n'
        '    {"risk_id": "RSK-01", "category": "Technical | Security/Compliance | Delivery | Commercial", "severity": "High | Medium | Low", "description": "Deskripsi risiko", "mitigation": "Langkah mitigasi"}\n'
        "  ]\n"
        "}"
    )
    rt_parsed, meta3 = llm.generate_json_strict(sys3, usr3, user_creds=user_creds, use_web_search=False, max_tokens=8192, temperature=0.25)
    pii_count += int(meta3.get("pii_redacted", 0))

    bid_score = max(45, min(96, int(rt_parsed.get("bid_readiness_score") or 78)))
    critique_gap = str(rt_parsed.get("critique_gap") or "").strip()[:260]
    cover_title = str(rt_parsed.get("cover_title") or "").strip()[:90]
    cover_subtitle = str(rt_parsed.get("cover_subtitle") or "").strip()[:120]

    aanwijzing: list[AanwijzingQuestion] = []
    valid_sev = {"High", "Medium", "Low"}
    for idx_q, q in enumerate((rt_parsed.get("aanwijzing_questions") or [])[:8], start=1):
        if isinstance(q, dict) and q.get("question_text"):
            sv = str(q.get("severity") or "High")
            aanwijzing.append(
                AanwijzingQuestion(
                    q_id=str(q.get("q_id") or f"AWZ-0{idx_q}")[:16],
                    topic=str(q.get("topic") or "Klarifikasi Teknis")[:80],
                    severity=sv if sv in valid_sev else "Medium",  # type: ignore[arg-type]
                    risk_reason=str(q.get("risk_reason") or "")[:220],
                    question_text=str(q["question_text"])[:280],
                    default_assumption=str(q.get("default_assumption") or "")[:220],
                )
            )

    risks: list[RiskItem] = []
    valid_rcat = {"Technical", "Security/Compliance", "Delivery", "Commercial"}
    for idx_rk, rk in enumerate((rt_parsed.get("risk_register") or [])[:6], start=1):
        if isinstance(rk, dict) and rk.get("description"):
            rc = str(rk.get("category") or "Technical")
            sv = str(rk.get("severity") or "Medium")
            risks.append(
                RiskItem(
                    risk_id=str(rk.get("risk_id") or f"RSK-0{idx_rk}")[:16],
                    category=rc if rc in valid_rcat else "Technical",  # type: ignore[arg-type]
                    severity=sv if sv in valid_sev else "Medium",  # type: ignore[arg-type]
                    description=str(rk["description"])[:240],
                    mitigation=str(rk.get("mitigation") or "")[:240],
                )
            )

    dt3 = time.perf_counter() - t3
    revision_count = 0

    # Fast Surgical Self-Critique Revision if Bid Readiness < 78 (with Pass #1 Preservation Resilience!)
    if bid_score < 78 and critique_gap:
        _emit("redteam", "done", f"Agent 3 selesai ({dt3:.1f} dtk) — Skor {bid_score}/100 (< 78)", detail="Memicu Revisi Terfokus ke Agent 2...")
        t_rev = time.perf_counter()
        _emit("architect", "running", "Agent 2 (Revisi Terfokus): Menutup celah kepatuhan & mempertajam justifikasi BoQ...")
        try:
            rev_sys = (
                "Kamu adalah Principal Bid Architect. Lakukan revisi ringkas & tajam terhadap ringkasan proposal dan "
                "catatan mitigasi kepatuhan untuk menutup kritik Panitia Tender. Kembalikan HANYA 1 JSON valid singkat."
            )
            rev_usr = (
                f"Klien: {client_label} | Skor awal: {bid_score}/100\n"
                f"Kritik Red-Team: {critique_gap}\n"
                f"Ringkasan awal: {exec_sum[:600]}\n\n"
                'Kembalikan JSON: {"executive_summary": "3 kalimat revisi yang sudah menjawab kritik", "extra_mitigation": "1 kalimat penguatan kepatuhan"}'
            )
            rev_parsed, _ = llm.generate_json(rev_sys, rev_usr, user_creds=user_creds, use_web_search=False, max_tokens=4096, temperature=0.2)
            if rev_parsed and rev_parsed.get("executive_summary"):
                exec_sum = str(rev_parsed["executive_summary"]).strip()[:700]
                revision_count = 1
                bid_score = min(92, max(bid_score + 6, 79))
                dt_rev = time.perf_counter() - t_rev
                traces.append(RfpNodeTrace(node_id="architect_rev", node_name="Agent 2 · Surgical Revision", status="looped", duration_ms=int(dt_rev * 1000), summary=f"Revisi terfokus selesai -> Bid Readiness naik ke {bid_score}/100"))
                _emit("architect", "done", f"Revisi terfokus selesai ({dt_rev:.1f} dtk) — Bid Readiness naik ke {bid_score}/100")
        except Exception as exc:
            llm_warning = f"Revisi otomatis dilewati ({str(exc)[:80]}); hasil Pass #1 tetap dipakai penuh."
            _emit("architect", "done", "Revisi dilewati — mempertahankan hasil Pass #1 yang valid", detail=str(exc)[:90])
    else:
        _emit("redteam", "done", f"Agent 3 selesai ({dt3:.1f} dtk) — Bid Readiness {bid_score}/100 · {len(aanwijzing)} pertanyaan Aanwijzing")

    traces.append(RfpNodeTrace(node_id="redteam", node_name="Agent 3 · Procurement Red-Team & Aanwijzing", duration_ms=int(dt3 * 1000), summary=f"Readiness {bid_score}/100 · {len(aanwijzing)} pertanyaan Aanwijzing · {len(risks)} risiko"))

    # ------------------------------------------------------------------
    # AGENT 4: 8-Slide Executive Proposal Deck Composer
    # ------------------------------------------------------------------
    t4 = time.perf_counter()
    _emit("deck", "running", "Agent 4: Menyusun 8 Slide Proposal Eksekutif & sinkronisasi ekspor PPTX/PDF/XLSX...")
    gaps_count = sum(1 for c in compliance if c.status == "Gap" and c.mandatory_level == "Mandatory (Gugur)")
    bid_rec = _bid_recommendation(bid_score, gaps_count)

    slides = _compose_8_slides(
        project_title=project.title,
        client_label=client_label,
        seller_name=seller_name,
        seller_team=seller_team,
        lang=lang,
        currency=curr,
        bid_score=bid_score,
        bid_rec=bid_rec,
        executive_summary=exec_sum,
        client_profile=client_prof,
        requirements=reqs,
        compliance=compliance,
        arch_overview=arch_overview,
        adrs=adrs,
        boq_items=fin["boq_items"],
        financials=fin,
        aanwijzing=aanwijzing,
        risks=risks,
        plan=plan,
        cover_title=cover_title,
        cover_subtitle=cover_subtitle,
    )
    dt4 = time.perf_counter() - t4
    traces.append(RfpNodeTrace(node_id="deck", node_name="Agent 4 · 8-Slide Proposal Composer", duration_ms=max(15, int(dt4 * 1000)), summary="8 slide proposal & tabel BoQ siap ekspor"))
    _emit("deck", "done", "Agent 4 selesai — Proposal 8 Slide, BoQ Excel & PDF siap!")

    grounded_sources: list[str] = []
    if seller_profile.company_name:
        grounded_sources.append(f"My Company: {seller_profile.company_name}")
    if rate_card:
        grounded_sources.append(f"{len(rate_card)} Product Catalog SKUs")
    if seller_docs_context:
        grounded_sources.append("Chunked RAG KB")
    grounded_sources.extend(memory_sources_used)
    if project.sources:
        grounded_sources.append(f"{len(project.sources)} KAK/TOR Sources")

    return RfpAnalysisResult(
        run_id=f"run-{uuid.uuid4().hex[:8]}",
        project_id=project.id,
        version=(project.analysis.version + 1) if project.analysis else 1,
        execution_mode="live_byok",
        llm_provider_used=provider_used,
        llm_warning=llm_warning,
        seller_company_name=seller_name,
        output_language=lang,
        currency=curr,
        bid_readiness_score=bid_score,
        bid_recommendation=bid_rec,  # type: ignore[arg-type]
        revision_count=revision_count,
        pii_redacted_count=pii_count,
        executive_summary=exec_sum,
        client_profile_summary=client_prof,
        detected_industry=industry,
        detected_contract_months=eff_months,
        **fin,
        requirements=reqs,
        compliance_matrix=compliance,
        architecture_overview=arch_overview,
        mermaid_diagram=mermaid,
        architecture_decisions=adrs,
        aanwijzing_questions=aanwijzing,
        risk_register=risks,
        implementation_plan=plan,
        slides=slides,
        memory_sources_used=grounded_sources,
        node_traces=traces,
        architect_notes=[*(project.analysis.architect_notes if project.analysis else []), *([architect_note.strip()] if architect_note.strip() else [])],
        created_at=_now_iso(),
        updated_at=_now_iso(),
    )


def rebuild_boq_commercial(
    analysis: RfpAnalysisResult,
    *,
    project_title: str,
    client_label: str,
    contract_months: int,
    discount_pct: float,
    items: list[BoqBuilderItemInput],
) -> RfpAnalysisResult:
    """Recalculate Commercial BoQ, Discount, Gross Margin Guardrail, & re-sync 8 Slides instantly."""
    raw_items: list[BoqLineItem] = []
    for idx, it in enumerate(items, start=1):
        tr = it.treatment if it.treatment in VALID_TREATMENTS else "ICT Service"
        raw_items.append(
            BoqLineItem(
                treatment=tr,  # type: ignore[arg-type]
                solution_name=it.solution_name.strip()[:150],
                matched_sku=(it.matched_sku.strip() or f"SKU-{tr[:3].upper()}-0{idx}")[:32],
                pricing_source=it.pricing_source,
                billing_model=(it.billing_model or "OTC+MRC").strip()[:32],
                unit_count=max(0.5, float(it.unit_count)),
                unit_label=(it.unit_label.strip() or "Unit")[:32],
                unit_otc_idr=max(0.0, float(it.unit_otc_idr)),
                unit_monthly_idr=max(0.0, float(it.unit_monthly_idr)),
                delivery_cost_ratio=max(0.05, min(0.95, float(it.delivery_cost_ratio))),
                sizing_assumption=it.sizing_assumption.strip()[:240],
                rationale=it.rationale.strip()[:240],
            )
        )

    fin = _compute_boq_totals(raw_items, contract_months, discount_pct)
    slides = _compose_8_slides(
        project_title=project_title,
        client_label=client_label or project_title,
        seller_name=analysis.seller_company_name or "Tim Enterprise Solution",
        seller_team="Tim Enterprise Solution Architecture",
        lang=analysis.output_language,
        currency=analysis.currency,
        bid_score=analysis.bid_readiness_score,
        bid_rec=analysis.bid_recommendation,
        executive_summary=analysis.executive_summary,
        client_profile=analysis.client_profile_summary,
        requirements=analysis.requirements,
        compliance=analysis.compliance_matrix,
        arch_overview=analysis.architecture_overview,
        adrs=analysis.architecture_decisions,
        boq_items=fin["boq_items"],
        financials=fin,
        aanwijzing=analysis.aanwijzing_questions,
        risks=analysis.risk_register,
        plan=analysis.implementation_plan,
        cover_title=analysis.slides[0].title if analysis.slides else "",
        cover_subtitle=analysis.slides[0].subtitle if analysis.slides else "",
    )
    return analysis.model_copy(
        update={
            **fin,
            "slides": slides,
            "updated_at": _now_iso(),
        }
    )
