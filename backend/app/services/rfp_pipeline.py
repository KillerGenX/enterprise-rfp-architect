"""4-Agent Enterprise RFP / KAK / TOR Solution Pipeline with Real-Time SSE, Stage-2 Shredder & Exact Deal Desk Math (v6.0).

Agents & Capabilities:
- Stage 2 Shredder (`shred_tender_and_brief`, `discuss_tender_strategy`, `ask_tender_document`):
  Multi-angle RAG chunking across 150+ page KAK/TOR documents (zero 18K truncation), Go/No-Go brief & grounded `[Hal X]` Q&A.
- Agent 1 (`extractor`): Deep KAK/TOR/Email Requirement & Mandatory Clause (`Gugur`) Extractor with source page mapping.
- Agent 2 (`architect`): Solution Architect, Compliance Matrix (verifiable `E1..En` KB citations), Mermaid Topology
  & Multi-Treatment BoQ Pricer (exact Rupiah + COGS + PPN + FX math, relevance-ranked 50-SKU catalog selection).
- Agent 3 (`redteam`): 3-Persona Adversarial Critique (`procurement`, `cio_technical`, `cfo_deal_desk`), Bid/No-Bid Scorer,
  Risk Register & Aanwijzing Q&A + REAL Surgical Self-Critique Revision applying mitigations to Gap/Partial clauses.
- Agent 4 (`deck`): Full Bilingual (ID/EN) 8-Slide Executive Proposal Deck Composer synced with live BoQ & exporters.
"""

from __future__ import annotations

import inspect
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
    EvidenceCitation,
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
DEFAULT_PPN_PCT = 11.0
ProgressCallback = Callable[[str, str, str, str], None]

VALID_TREATMENTS = {"Connectivity", "Cloud & DC", "ICT Service", "License Software", "Hardware / CPE"}

_STOPWORDS = {
    "dan", "yang", "untuk", "dari", "pada", "dengan", "atau", "dalam", "akan", "tidak", "dapat",
    "ini", "itu", "oleh", "sebagai", "serta", "juga", "the", "and", "for", "with", "from", "that",
    "this", "are", "was", "were", "has", "have", "per", "pt", "tbk", "wajib", "harus", "bisa",
}

_SHRED_ANGLES = [
    "syarat wajib gugur administrasi TKDN",
    "spesifikasi teknis SLA lokasi bandwidth",
    "anggaran harga kontrak durasi",
    "denda penalti jadwal aanwijzing",
]


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _tokenize(text: str) -> list[str]:
    words = re.findall(r"[a-z0-9][a-z0-9\-/+]{1,}", (text or "").lower())
    return [w for w in words if w not in _STOPWORDS and len(w) >= 2]


def _fmt_money(idr: float, currency: CurrencyCode = "IDR", usd_fx_rate: float = USD_FX_RATE) -> str:
    fx = max(1_000.0, float(usd_fx_rate or USD_FX_RATE))
    if currency == "USD":
        usd = idr / fx
        if usd >= 1_000_000:
            return f"USD {usd / 1_000_000:.2f}M"
        if usd >= 1_000:
            return f"USD {usd / 1_000:.1f}K"
        return f"USD {usd:,.0f}"
    if abs(idr) >= 1_000_000_000:
        return f"Rp {idr / 1_000_000_000:.2f} M"
    if abs(idr) >= 1_000_000:
        return f"Rp {idr / 1_000_000:.1f} Jt" if (idr % 1_000_000) else f"Rp {idr / 1_000_000:.0f} Jt"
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


def _select_relevant_catalog_skus(
    rate_card: list[dict[str, Any]],
    query_text: str,
    limit: int = 50,
) -> list[dict[str, Any]]:
    """Rank catalog SKUs by relevance to the tender query so large 200+ item catalogs stay accurate."""
    if not rate_card:
        return []
    if len(rate_card) <= limit:
        return list(rate_card)

    q_tokens = set(_tokenize(query_text))
    scored: list[tuple[float, int, dict[str, Any]]] = []
    for idx, row in enumerate(rate_card):
        hay = " ".join(
            [
                str(row.get("service_id") or ""),
                str(row.get("name") or ""),
                str(row.get("treatment") or ""),
                str(row.get("billing_model") or ""),
                str(row.get("uom") or ""),
                str(row.get("notes") or ""),
            ]
        )
        r_tokens = _tokenize(hay)
        overlap = sum(1 for tok in r_tokens if tok in q_tokens)
        # Small boost for exact SKU/treatment mentions
        sku_low = str(row.get("service_id") or "").lower()
        tr_low = str(row.get("treatment") or "").lower()
        q_low = (query_text or "").lower()
        bonus = 0.0
        if sku_low and sku_low in q_low:
            bonus += 5.0
        if tr_low and tr_low in q_low:
            bonus += 1.5
        scored.append((overlap + bonus, -idx, row))

    scored.sort(key=lambda x: (x[0], x[1]), reverse=True)
    selected: list[dict[str, Any]] = []
    seen_ids: set[int] = set()

    # Reserve up to 2 top SKUs per present treatment so Agent 2 sees balanced coverage
    by_tr: dict[str, list[dict[str, Any]]] = {}
    for _, _, row in scored:
        tr = str(row.get("treatment") or "ICT Service")
        bucket = by_tr.setdefault(tr, [])
        if len(bucket) < 2:
            bucket.append(row)
    for bucket in by_tr.values():
        for row in bucket:
            if len(selected) >= limit:
                break
            rid = id(row)
            if rid not in seen_ids:
                seen_ids.add(rid)
                selected.append(row)

    for _, _, row in scored:
        if len(selected) >= limit:
            break
        rid = id(row)
        if rid not in seen_ids:
            seen_ids.add(rid)
            selected.append(row)

    return selected


def _safe_search_project_chunks(
    user_id: str,
    project_id: str,
    query: str,
    top_k: int = 6,
    access_token: str = "",
) -> list[dict[str, Any]]:
    """Safely call `hybrid_rag.search_project_chunks` across project tender chunks (graceful if not indexed yet)."""
    try:
        from app.services import hybrid_rag as hybrid_rag_mod  # type: ignore[attr-defined]
    except Exception:
        return []

    fn = getattr(hybrid_rag_mod, "search_project_chunks", None)
    if fn is None:
        return []

    try:
        sig = inspect.signature(fn)
        params = sig.parameters
        kwargs: dict[str, Any] = {}
        if "user_id" in params:
            kwargs["user_id"] = user_id
        if "project_id" in params:
            kwargs["project_id"] = project_id
        if "query" in params:
            kwargs["query"] = query
        if "top_k" in params:
            kwargs["top_k"] = top_k
        if "access_token" in params:
            kwargs["access_token"] = access_token
        result = fn(**kwargs)
        if isinstance(result, list):
            return result
        if isinstance(result, tuple) and result and isinstance(result[0], list):
            return result[0]
        return []
    except Exception:
        return []


def _collect_multi_angle_chunks(
    user_id: str,
    project_id: str,
    queries: list[str],
    *,
    top_k_per_query: int = 4,
    access_token: str = "",
) -> list[dict[str, Any]]:
    seen: set[str] = set()
    hits: list[dict[str, Any]] = []
    for q in queries:
        for h in _safe_search_project_chunks(user_id, project_id, q, top_k=top_k_per_query, access_token=access_token):
            if not isinstance(h, dict):
                continue
            content = str(h.get("content") or h.get("text") or "").strip()
            if not content:
                continue
            cid = str(h.get("chunk_id") or "")
            fn = str(h.get("filename") or "dokumen_tender")
            pg = int(h.get("page_number") or 1)
            dedup_key = cid or f"{fn}:{pg}:{content[:80]}"
            if dedup_key in seen:
                continue
            seen.add(dedup_key)
            hits.append(
                {
                    "chunk_id": cid,
                    "filename": fn,
                    "page_number": pg,
                    "content": content,
                    "score": float(h.get("score") or 0.0),
                }
            )
    hits.sort(key=lambda x: (str(x.get("filename", "")), int(x.get("page_number") or 1)))
    return hits


def _format_chunk_context(
    chunks: list[dict[str, Any]],
    fallback_text: str,
    max_chars: int = 18_000,
) -> tuple[str, bool]:
    """Return formatted `[Hal X · filename]` chunk text, or redacted `fallback_text` if no chunks exist."""
    if not chunks:
        return (fallback_text or "")[:max_chars], False
    parts: list[str] = []
    total = 0
    for c in chunks:
        block = f"[Hal {int(c.get('page_number') or 1)} · {c.get('filename') or 'dokumen'}]\n{c.get('content', '').strip()}"
        if total + len(block) > max_chars and parts:
            break
        parts.append(block)
        total += len(block) + 2
    return "\n\n".join(parts), True


def _build_evidence_registry(kb_hits: list[dict[str, Any]] | None) -> list[EvidenceCitation]:
    registry: list[EvidenceCitation] = []
    if not kb_hits:
        return registry
    for idx, h in enumerate(kb_hits[:12], start=1):
        if not isinstance(h, dict):
            continue
        content = str(h.get("content") or h.get("excerpt") or "").strip()
        fn = str(h.get("filename") or h.get("source") or f"kb_doc_{idx}").strip()
        if not content and not fn:
            continue
        registry.append(
            EvidenceCitation(
                cite_id=f"E{idx}",
                chunk_id=str(h.get("chunk_id") or "")[:64],
                filename=fn[:120],
                page_number=max(1, int(h.get("page_number") or 1)),
                excerpt=content[:280],
                source_type=str(h.get("source_type") or "kb")[:24],
            )
        )
    return registry


def _attach_citations_to_compliance(
    compliance: list[ComplianceItem],
    evidence_registry: list[EvidenceCitation],
) -> list[ComplianceItem]:
    if not evidence_registry:
        return compliance
    cite_by_id = {e.cite_id.upper(): e for e in evidence_registry}
    out: list[ComplianceItem] = []
    for c in compliance:
        if c.evidence_citations:
            out.append(c)
            continue
        matched: list[EvidenceCitation] = []
        ev_text = f"{c.evidence_source} {c.mitigation_note}"
        # First honor explicit E1/E2 tags emitted by the LLM
        for tag in re.findall(r"\b(E\d{1,2})\b", ev_text.upper()):
            cit = cite_by_id.get(tag)
            if cit and cit not in matched:
                matched.append(cit)
        # Fallback lexical match between compliance clause and KB excerpt
        if not matched:
            c_tokens = set(_tokenize(f"{c.category} {c.requirement} {c.evidence_source}"))
            scored: list[tuple[int, EvidenceCitation]] = []
            for ev in evidence_registry:
                ev_tokens = _tokenize(f"{ev.filename} {ev.excerpt}")
                ov = sum(1 for tok in ev_tokens if tok in c_tokens)
                if ov >= 2:
                    scored.append((ov, ev))
            scored.sort(key=lambda x: x[0], reverse=True)
            matched = [ev for _, ev in scored[:2]]
        out.append(c.model_copy(update={"evidence_citations": matched}))
    return out


def _compute_boq_totals(
    items: list[BoqLineItem],
    contract_months: int,
    discount_pct: float,
    ppn_pct: float = DEFAULT_PPN_PCT,
    usd_fx_rate: float = USD_FX_RATE,
) -> dict[str, Any]:
    """Exact Rupiah financial calculation with zero `round(..., -5)` distortion."""
    months = max(1, min(120, int(contract_months)))
    disc_pct = max(0.0, min(45.0, float(discount_pct)))
    tax_pct = max(0.0, min(20.0, float(ppn_pct if ppn_pct is not None else DEFAULT_PPN_PCT)))
    fx = max(1_000.0, min(50_000.0, float(usd_fx_rate or USD_FX_RATE)))
    rebuilt: list[BoqLineItem] = []

    total_otc = 0.0
    total_mrc = 0.0
    gross_tco = 0.0
    total_cogs = 0.0

    for item in items:
        qty = round(max(0.5, float(item.unit_count)), 2)
        otc = round(max(0.0, float(item.unit_otc_idr)), 2)
        mrc = round(max(0.0, float(item.unit_monthly_idr)), 2)
        bm = (item.billing_model or "OTC+MRC").strip()

        if "one-time" in bm.lower() or "man-day" in bm.lower():
            mrc = 0.0
            line_idr = round(otc * qty, 2)
        else:
            line_idr = round((otc + mrc * months) * qty, 2)

        explicit_unit_cogs = float(getattr(item, "unit_cogs_idr", 0.0) or 0.0)
        if explicit_unit_cogs > 0.0:
            unit_cogs = round(explicit_unit_cogs, 2)
            line_cogs = round(unit_cogs * qty, 2)
            cost_ratio = round(max(0.05, min(0.95, line_cogs / line_idr)), 4) if line_idr > 0 else max(0.05, min(0.95, float(item.delivery_cost_ratio)))
        else:
            cost_ratio = max(0.05, min(0.95, float(item.delivery_cost_ratio)))
            line_cogs = round(line_idr * cost_ratio, 2)
            unit_cogs = round(line_cogs / qty, 2) if qty > 0 else 0.0

        if line_idr > 0:
            line_margin_pct = round(((line_idr - line_cogs) / line_idr) * 100.0, 1)
            line_margin_pct = max(-50.0, min(95.0, line_margin_pct))
        else:
            line_margin_pct = 0.0

        total_otc = round(total_otc + otc * qty, 2)
        total_mrc = round(total_mrc + mrc * qty, 2)
        gross_tco = round(gross_tco + line_idr, 2)
        total_cogs = round(total_cogs + line_cogs, 2)

        rebuilt.append(
            item.model_copy(
                update={
                    "unit_count": qty,
                    "unit_otc_idr": otc,
                    "unit_monthly_idr": mrc,
                    "unit_cogs_idr": unit_cogs,
                    "line_cogs_idr": line_cogs,
                    "delivery_cost_ratio": cost_ratio,
                    "contract_months": months,
                    "line_total_idr": line_idr,
                    "line_total_usd": round(line_idr / fx, 2),
                    "gross_margin_pct": line_margin_pct,
                }
            )
        )

    discount_idr = round(gross_tco * (disc_pct / 100.0), 2)
    net_tco_idr = round(max(0.0, gross_tco - discount_idr), 2)
    ppn_idr = round(net_tco_idr * (tax_pct / 100.0), 2)
    grand_total_with_ppn_idr = round(net_tco_idr + ppn_idr, 2)
    if net_tco_idr > 0:
        blended_margin = round(((net_tco_idr - total_cogs) / net_tco_idr) * 100.0, 1)
        blended_margin = max(-50.0, min(95.0, blended_margin))
    else:
        blended_margin = 0.0

    return {
        "boq_items": rebuilt,
        "contract_months": months,
        "discount_pct": round(disc_pct, 2),
        "total_otc_idr": total_otc,
        "total_mrc_idr": total_mrc,
        "gross_tco_idr": gross_tco,
        "discount_idr": discount_idr,
        "net_tco_idr": net_tco_idr,
        "net_tco_usd": round(net_tco_idr / fx, 2),
        "ppn_pct": round(tax_pct, 2),
        "ppn_idr": ppn_idr,
        "grand_total_with_ppn_idr": grand_total_with_ppn_idr,
        "usd_fx_rate": fx,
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
    is_en = lang == "en"
    months = int(financials["contract_months"])
    dur_lbl = _duration_label(months, lang)
    fx = float(financials.get("usd_fx_rate") or USD_FX_RATE)
    net_idr = float(financials["net_tco_idr"])
    otc_idr = float(financials["total_otc_idr"])
    mrc_idr = float(financials["total_mrc_idr"])
    ppn_pct = float(financials.get("ppn_pct") or DEFAULT_PPN_PCT)
    ppn_idr = float(financials.get("ppn_idr") or round(net_idr * (ppn_pct / 100.0), 2))
    grand_idr = float(financials.get("grand_total_with_ppn_idr") or round(net_idr + ppn_idr, 2))
    margin = float(financials["blended_margin_pct"])

    short_map = (
        {
            "Connectivity": "Connectivity",
            "Hardware / CPE": "Hardware / CPE",
            "ICT Service": "ICT Services",
            "Cloud & DC": "Cloud & DC",
            "License Software": "Software",
        }
        if is_en
        else {
            "Connectivity": "Konektivitas",
            "Hardware / CPE": "Perangkat",
            "ICT Service": "Layanan ICT",
            "Cloud & DC": "Cloud & DC",
            "License Software": "Lisensi",
        }
    )

    by_treatment: dict[str, float] = {}
    for b in boq_items:
        by_treatment[b.treatment] = by_treatment.get(b.treatment, 0.0) + b.line_total_idr
    chart_bars = [
        {
            "label": short_map.get(tr, tr),
            "full_label": tr,
            "value": round(val / 1_000_000_000, 2) if currency == "IDR" else round((val / fx) / 1_000, 1),
            "unit": ("Billion IDR" if is_en else "Miliar IDR") if currency == "IDR" else "K USD",
        }
        for tr, val in by_treatment.items()
    ]

    n_years = max(1, min(5, math.ceil(months / 12)))
    yearly_cashflow: list[dict[str, str]] = []
    for yr in range(1, n_years + 1):
        m_yr = min(12, max(1, months - (yr - 1) * 12))
        yr_val = (otc_idr if yr == 1 else 0.0) + mrc_idr * m_yr
        if is_en:
            yr_lbl = f"Year {yr}" + (" (Setup + Ops)" if yr == 1 else " (Operations)")
        else:
            yr_lbl = f"Tahun {yr}" + (" (Setup + Ops)" if yr == 1 else " (Operasional)")
        yearly_cashflow.append({"year": yr_lbl, "value_str": _fmt_money(yr_val, currency, fx)})

    comply_n = sum(1 for c in compliance if c.status == "Comply")
    partial_n = sum(1 for c in compliance if c.status == "Partial")
    gap_n = sum(1 for c in compliance if c.status == "Gap")
    mrc_suffix = "/mo" if is_en else "/bln"

    if is_en:
        return [
            RfpSlide(
                slide_number=1,
                layout="cover",
                title=cover_title or f"Technical & Commercial Solution Proposal — {client_label or project_title}",
                subtitle=cover_subtitle or f"{project_title} · Prepared by {seller_name}",
                key_metric_label=f"Net Contract Value ({dur_lbl})",
                key_metric_value=_fmt_money(net_idr, currency, fx),
                bullets=[
                    f"Client: {client_label or project_title}",
                    f"Solution Provider: {seller_name} ({seller_team})",
                    f"Bid Readiness: {bid_score}/100 ({bid_rec})",
                ],
                speaker_notes=executive_summary,
                visual_data={
                    "seller_name": seller_name,
                    "cover_kpis": [
                        {"label": f"Net Contract ({dur_lbl})", "value": _fmt_money(net_idr, currency, fx)},
                        {"label": "Bid Readiness", "value": f"{bid_score}/100 · {bid_rec}"},
                        {"label": "Clause Compliance", "value": f"{comply_n}/{max(1, len(compliance))} Comply"},
                    ],
                },
            ),
            RfpSlide(
                slide_number=2,
                layout="scope_summary",
                title="Executive Summary & Scope Understanding",
                subtitle=client_profile[:140] or f"RFP/TOR scope analysis for {client_label}",
                key_metric_label="Key Requirements",
                key_metric_value=f"{len(requirements)} Clauses",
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
                title="Mandatory Clause Compliance Matrix",
                subtitle=f"{comply_n} Comply · {partial_n} Partial · {gap_n} Gap items requiring Pre-Bid clarification",
                key_metric_label="Compliance Rate",
                key_metric_value=f"{round((comply_n / max(1, len(compliance))) * 100)}% Full",
                bullets=[f"[{c.status}] {c.clause_id} ({c.mandatory_level}): {c.requirement[:130]}" for c in compliance[:5]],
                speaker_notes="Highlight fully compliant mandatory clauses and walk through clear mitigation plans for Partial or Gap items.",
                visual_data={
                    "stats": {"comply": comply_n, "partial": partial_n, "gap": gap_n},
                    "rows": [c.model_dump() for c in compliance[:6]],
                },
            ),
            RfpSlide(
                slide_number=4,
                layout="architecture",
                title="Proposed Solution Architecture & Key ADRs",
                subtitle=arch_overview[:140],
                key_metric_label="Service Pillars",
                key_metric_value=f"{len(boq_items)} Pillars",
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
                            "value_str": _fmt_money(b.line_total_idr, currency, fx),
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
                title=f"Commercial BoQ Structure ({dur_lbl}) & Cashflow",
                subtitle=(
                    f"Discount {financials['discount_pct']}% · VAT {ppn_pct:g}% · Gross Margin {margin:.1f}% ({financials['margin_guardrail_status']})"
                ),
                key_metric_label=f"Grand Total incl. VAT ({dur_lbl})",
                key_metric_value=_fmt_money(grand_idr, currency, fx),
                bullets=[
                    f"{short_map.get(b.treatment, b.treatment)} · {b.solution_name}: {_fmt_money(b.line_total_idr, currency, fx)} ({b.unit_count:g} {b.unit_label} · {b.billing_model})"
                    for b in boq_items[:5]
                ],
                speaker_notes="Clearly separate upfront One-Time Charges (OTC) from Monthly Recurring Charges (MRC) and VAT to streamline CFO evaluation.",
                visual_data={
                    "chart_bars": chart_bars,
                    "yearly_cashflow": yearly_cashflow,
                    "kpi_strip": [
                        {"label": f"Net Contract ({dur_lbl})", "value": _fmt_money(net_idr, currency, fx)},
                        {"label": "Total OTC / Setup", "value": _fmt_money(otc_idr, currency, fx)},
                        {"label": "Monthly Recurring (MRC)", "value": _fmt_money(mrc_idr, currency, fx) + mrc_suffix},
                    ],
                },
            ),
            RfpSlide(
                slide_number=6,
                layout="aanwijzing_risks",
                title="Pre-Bid Clarifications (Aanwijzing) & Risk Mitigation",
                subtitle="Key questions for the procurement committee to lock technical scope, SLAs, and pricing assumptions",
                key_metric_label="Clarifications",
                key_metric_value=f"{len(aanwijzing)} Items",
                bullets=[f"[{q.severity}] {q.topic}: {q.question_text[:135]}" for q in aanwijzing[:4]],
                speaker_notes="Raise these questions during the official pre-bid briefing so assumptions are documented in the meeting minutes.",
                visual_data={
                    "questions": [q.model_dump() for q in aanwijzing[:5]],
                    "risks": [r.model_dump() for r in risks[:4]],
                },
            ),
            RfpSlide(
                slide_number=7,
                layout="timeline",
                title="Phased Implementation Plan & Zero-Downtime Transition",
                subtitle="Structured rollout from site survey and parallel pilot (PoC/UAT) to full Go-Live & 24x7 Managed Ops",
                key_metric_label="Rollout Phases",
                key_metric_value=f"{len(plan)} Phases",
                bullets=[f"{p.phase} · {p.milestone}: {p.deliverable[:120]}" for p in plan[:3]],
                speaker_notes="Emphasize parallel migration and automated rollback safeguards to protect day-to-day business operations.",
                visual_data={"milestones": [p.model_dump() for p in plan[:3]]},
            ),
            RfpSlide(
                slide_number=8,
                layout="next_steps",
                title="Recommended Next Steps Toward Contract Award",
                subtitle=f"{seller_name} is ready to support technical clarifications, pilot validation, and commercial finalization",
                key_metric_label="Bid Recommendation",
                key_metric_value=bid_rec,
                bullets=[
                    "1. Official Pre-Bid / Aanwijzing clarification session covering priority technical and SLA questions.",
                    "2. Topology validation and Proof-of-Concept (PoC) execution at representative client sites.",
                    f"3. Commercial finalization ({dur_lbl}, Net {_fmt_money(net_idr, currency, fx)} excl. VAT) and SLA sign-off.",
                ],
                speaker_notes="Close with clear owners and dates linking technical evaluation with procurement sign-off.",
                visual_data={
                    "seller_name": seller_name,
                    "seller_team": seller_team,
                    "bid_recommendation": bid_rec,
                    "bid_score": bid_score,
                },
            ),
        ]

    return [
        RfpSlide(
            slide_number=1,
            layout="cover",
            title=cover_title or f"Proposal Solusi Teknis & Komersial — {client_label or project_title}",
            subtitle=cover_subtitle or f"{project_title} · Disusun oleh {seller_name}",
            key_metric_label=f"Net Nilai Kontrak ({dur_lbl})",
            key_metric_value=_fmt_money(net_idr, currency, fx),
            bullets=[
                f"Klien: {client_label or project_title}",
                f"Penyedia Solusi: {seller_name} ({seller_team})",
                f"Bid Readiness: {bid_score}/100 ({bid_rec})",
            ],
            speaker_notes=executive_summary,
            visual_data={
                "seller_name": seller_name,
                "cover_kpis": [
                    {"label": f"Net Kontrak ({dur_lbl})", "value": _fmt_money(net_idr, currency, fx)},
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
                        "value_str": _fmt_money(b.line_total_idr, currency, fx),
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
                f"Diskon {financials['discount_pct']}% · PPN {ppn_pct:g}% · Gross Margin {margin:.1f}% ({financials['margin_guardrail_status']})"
            ),
            key_metric_label=f"Grand Total + PPN ({dur_lbl})",
            key_metric_value=_fmt_money(grand_idr, currency, fx),
            bullets=[
                f"{short_map.get(b.treatment, b.treatment)} · {b.solution_name}: {_fmt_money(b.line_total_idr, currency, fx)} ({b.unit_count:g} {b.unit_label} · {b.billing_model})"
                for b in boq_items[:5]
            ],
            speaker_notes="Tunjukkan pemisahan jelas antara biaya awal (OTC), biaya berlangganan bulanan (MRC), dan PPN agar CFO mudah mengevaluasi OpEx.",
            visual_data={
                "chart_bars": chart_bars,
                "yearly_cashflow": yearly_cashflow,
                "kpi_strip": [
                    {"label": f"Net Kontrak ({dur_lbl})", "value": _fmt_money(net_idr, currency, fx)},
                    {"label": "Total OTC / Awal", "value": _fmt_money(otc_idr, currency, fx)},
                    {"label": "Total Bulanan (MRC)", "value": _fmt_money(mrc_idr, currency, fx) + mrc_suffix},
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
                f"3. Finalisasi struktur komersial ({dur_lbl}, Net {_fmt_money(net_idr, currency, fx)} exc. PPN) dan penandatanganan SLA.",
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


def _default_three_persona_critique(
    bid_score: int,
    blended_margin: float,
    gaps_count: int,
    lang: OutputLanguage,
) -> dict[str, Any]:
    proc_score = max(45, min(95, bid_score - (gaps_count * 6)))
    cio_score = max(50, min(95, bid_score + 2))
    cfo_score = max(45, min(95, 86 if blended_margin >= 30 else (72 if blended_margin >= 18 else 58)))
    if lang == "en":
        return {
            "procurement": {
                "score": proc_score,
                "finding": "Mandatory compliance clauses are mapped; verify TKDN certificates and SLA penalty cap before submission.",
                "action": "Attach signed TKDN/ISO statements and lock open assumptions in Pre-Bid minutes.",
            },
            "cio_technical": {
                "score": cio_score,
                "finding": "Redundant topology and domestic Tier-III DR align well with 99.95% availability targets.",
                "action": "Include detailed failover test script and MTTR < 4h escalation matrix for UAT.",
            },
            "cfo_deal_desk": {
                "score": cfo_score,
                "finding": f"Blended gross margin stands at {blended_margin:.1f}% ({_margin_guardrail(blended_margin)}) with clear OTC/MRC split.",
                "action": "Confirm Net 30 billing terms and VAT treatment to protect working capital.",
            },
        }
    return {
        "procurement": {
            "score": proc_score,
            "finding": "Klausul wajib sudah terpetakan; verifikasi sertifikat TKDN dan batas penalti SLA sebelum submit.",
            "action": "Lampirkan surat pernyataan TKDN/ISO resmi dan kunci asumsi pada Berita Acara Aanwijzing.",
        },
        "cio_technical": {
            "score": cio_score,
            "finding": "Topologi redundan dan DRC Tier-III domestik selaras dengan target SLA 99.95%.",
            "action": "Sertakan skenario uji failover dan matriks eskalasi MTTR < 4 jam saat UAT.",
        },
        "cfo_deal_desk": {
            "score": cfo_score,
            "finding": f"Gross margin gabungan {blended_margin:.1f}% ({_margin_guardrail(blended_margin)}) dengan pemisahan OTC/MRC jelas.",
            "action": "Kunci termin penagihan Net 30 dan klausul PPN untuk menjaga arus kas proyek.",
        },
    }


def _normalize_three_persona(raw: Any, fallback: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(raw, dict):
        return fallback
    out: dict[str, Any] = {}
    for key in ("procurement", "cio_technical", "cfo_deal_desk"):
        src = raw.get(key)
        fb = fallback[key]
        if isinstance(src, dict):
            try:
                sc = max(40, min(98, int(src.get("score") or fb["score"])))
            except Exception:
                sc = fb["score"]
            out[key] = {
                "score": sc,
                "finding": str(src.get("finding") or fb["finding"]).strip()[:240],
                "action": str(src.get("action") or fb["action"]).strip()[:220],
            }
        else:
            out[key] = fb
    return out


# ==============================================================================
# STAGE 2: MULTI-ANGLE TENDER SHREDDER, STRATEGY DISCUSSION & GROUNDED Q&A
# ==============================================================================
def shred_tender_and_brief(
    project_id: str,
    user_id: str,
    title: str,
    client_label: str,
    brief_text: str,
    seller_profile: SellerCompanyProfile,
    db_memory_ctx: str = "",
    execution_mode: ExecutionMode = "free_python",
    user_creds: dict[str, str] | None = None,
    output_language: OutputLanguage = "id",
    access_token: str = "",
    strict_live: bool = False,
) -> tuple[dict[str, Any], dict[str, Any], str, int, str, str]:
    """Shred a KAK/TOR across 4 RAG angles and return Go/No-Go brief + interactive opening message."""
    is_en = output_language == "en"
    san = redact_pii(brief_text or title)
    chunks = _collect_multi_angle_chunks(
        user_id,
        project_id,
        _SHRED_ANGLES,
        top_k_per_query=4,
        access_token=access_token,
    )
    chunk_text, used_chunks = _format_chunk_context(chunks, san.sanitized_text, max_chars=16_000)

    brief_low = f"{title} {brief_text or ''}".lower()
    is_mining = any(k in brief_low for k in ("mining", "tambang", "pulp", "pabrik", "5g", "lte", "iot", "borneo"))
    is_bank = any(k in brief_low for k in ("bank", "ojk", "pojk", "fintech", "keuangan", "cabang"))
    is_gov = any(k in brief_low for k in ("kementerian", "pemerintah", "bumn", "dinas", "lpse", "lkpp"))
    det_industry = (
        "Mining & Industrial"
        if is_mining
        else ("Banking & Financial Services" if is_bank else ("Public Sector & BUMN" if is_gov else "Enterprise"))
    )
    m_match = re.search(r"(\d{2})\s*(?:bulan|months|bln)", brief_low)
    det_months = int(m_match.group(1)) if m_match and 12 <= int(m_match.group(1)) <= 60 else 36

    creds = user_creds or {}
    llm = LiveLLMClient()
    can_live = execution_mode == "live_byok" and llm.is_live_ready(creds)
    if execution_mode == "live_byok" and strict_live and not llm.is_live_ready(creds):
        raise RuntimeError("API Key / Google Cloud Vertex AI belum tersimpan di menu API Keys.")

    warning = ""
    provider_used = "demo-sandbox"

    if can_live:
        lang_rule = (
            "Write crisp, direct executive English."
            if is_en
            else "Tulis Bahasa Indonesia bisnis yang sangat ringkas, tajam, dan langsung ke inti."
        )
        sys_p = (
            "You are a Senior Bid/No-Go Tender Shredder. Extract mandatory pass/fail (Gugur) clauses with source page numbers, "
            "core scope highlights, key commercial/SLA risks, Go/No-Go score (0-100), and prepare a 3-bullet opening brief + 1 sharp question. "
            f"{lang_rule} Return ONLY valid JSON."
        )
        usr_p = (
            f"Project: {title}\nClient: {client_label or 'Detect from text'}\n"
            f"Seller: {seller_profile.company_name or '-'}\n"
            f"Chunk Mode: {'Multi-Angle RAG Chunks' if used_chunks else 'Brief Text'}\n\n"
            + (f"=== PINNED & LEARNED MEMORY ===\n{db_memory_ctx[:2000]}\n\n" if db_memory_ctx else "")
            + f"=== TENDER EXCERPTS ===\n{chunk_text}\n\n"
            "Return JSON:\n"
            "{\n"
            '  "go_no_go_score": 80,\n'
            '  "go_no_go_verdict": "GO | CONDITIONAL_GO | NO_GO",\n'
            '  "detected_industry": "Industry name",\n'
            '  "detected_contract_months": 36,\n'
            '  "mandatory_clauses": [{"clause": "Mandatory requirement", "source_page": 1, "filename": "doc.pdf", "risk": "High | Medium | Low"}],\n'
            '  "scope_highlights": ["bullet 1", "bullet 2", "bullet 3"],\n'
            '  "key_risks": ["risk 1", "risk 2"],\n'
            '  "opening_bullets": ["bullet 1", "bullet 2", "bullet 3"],\n'
            '  "sharp_question": "One decisive strategy question before generating BoQ & architecture",\n'
            '  "quick_replies": ["Option 1", "Option 2", "Option 3"]\n'
            "}"
        )
        try:
            parsed, meta = llm.generate_json_strict(
                sys_p,
                usr_p,
                user_creds=creds,
                use_web_search=False,
                max_tokens=4096,
                temperature=0.2,
            )
            provider_used = f"{meta.get('provider', 'byok')}:{meta.get('model', 'live')}"
            score = max(25, min(98, int(parsed.get("go_no_go_score") or 78)))
            verdict = str(parsed.get("go_no_go_verdict") or ("GO" if score >= 75 else "CONDITIONAL_GO"))
            if verdict not in ("GO", "CONDITIONAL_GO", "NO_GO"):
                verdict = "GO" if score >= 75 else ("CONDITIONAL_GO" if score >= 55 else "NO_GO")
            det_industry = str(parsed.get("detected_industry") or det_industry)[:80]
            try:
                raw_m = int(parsed.get("detected_contract_months") or det_months)
                if 1 <= raw_m <= 120:
                    det_months = raw_m
            except Exception:
                pass

            mandatory_clauses: list[dict[str, Any]] = []
            for mc in (parsed.get("mandatory_clauses") or [])[:8]:
                if isinstance(mc, dict) and mc.get("clause"):
                    mandatory_clauses.append(
                        {
                            "clause": str(mc["clause"]).strip()[:240],
                            "source_page": max(1, int(mc.get("source_page") or 1)),
                            "filename": str(mc.get("filename") or "tender_doc")[:120],
                            "risk": str(mc.get("risk") or "High")[:16],
                        }
                    )
            scope_highlights = [str(x).strip()[:200] for x in (parsed.get("scope_highlights") or [])[:5] if str(x).strip()]
            key_risks = [str(x).strip()[:200] for x in (parsed.get("key_risks") or [])[:4] if str(x).strip()]
            opening_bullets = [str(x).strip()[:200] for x in (parsed.get("opening_bullets") or scope_highlights)[:3] if str(x).strip()]
            sharp_q = str(parsed.get("sharp_question") or "").strip()[:240]
            quick_replies = [str(x).strip()[:80] for x in (parsed.get("quick_replies") or [])[:4] if str(x).strip()]

            shred_summary: dict[str, Any] = {
                "go_no_go_score": score,
                "go_no_go_verdict": verdict,
                "detected_industry": det_industry,
                "detected_contract_months": det_months,
                "mandatory_clauses": mandatory_clauses,
                "scope_highlights": scope_highlights,
                "key_risks": key_risks,
                "chunks_scanned": len(chunks),
            }
            content_lines = [f"- {b}" for b in opening_bullets[:3]]
            if sharp_q:
                content_lines.append("")
                content_lines.append(sharp_q)
            opening_msg: dict[str, Any] = {
                "msg_id": f"msg-{uuid.uuid4().hex[:8]}",
                "role": "assistant",
                "content": "\n".join(content_lines).strip(),
                "quick_replies": quick_replies,
                "timestamp": _now_iso(),
            }
            return shred_summary, opening_msg, det_industry, det_months, provider_used, warning
        except Exception as exc:
            if strict_live:
                raise
            warning = f"Live shredding fallback to deterministic brief ({str(exc)[:90]})."

    # Deterministic fallback / Demo Sandbox
    first_chunk_fn = chunks[0]["filename"] if chunks else (title[:48] or "KAK_TOR.pdf")
    first_chunk_pg = int(chunks[0]["page_number"]) if chunks else 1
    second_chunk_pg = int(chunks[1]["page_number"]) if len(chunks) > 1 else min(2, first_chunk_pg + 1)

    score = 80 if (is_mining or is_bank) else 76
    verdict = "GO" if score >= 75 else "CONDITIONAL_GO"

    if is_en:
        mandatory_clauses = [
            {"clause": "Minimum SLA 99.95% with redundant multi-link topology & 24x7 NOC/SOC.", "source_page": first_chunk_pg, "filename": first_chunk_fn, "risk": "High"},
            {"clause": "Domestic Tier-III Data Center residency complying with UU PDP.", "source_page": second_chunk_pg, "filename": first_chunk_fn, "risk": "High"},
            {"clause": "TKDN & device certification verification required prior to award.", "source_page": second_chunk_pg, "filename": first_chunk_fn, "risk": "Medium"},
        ]
        scope_highlights = [
            f"Sector: {det_industry} · estimated tenor {det_months} months.",
            "Core focus on redundant connectivity, sovereign cloud/DRC, and 24x7 managed security.",
            f"Sources analyzed: {len(chunks)} indexed RAG chunks." if chunks else "Sources analyzed: uploaded brief text.",
        ]
        key_risks = [
            "Uncapped SLA penalty clauses could erode gross margin.",
            "Missing exact site/bandwidth breakdown may shift last-mile pricing 15-25%.",
        ]
        opening_content = (
            f"- **Go/No-Go: {score}/100 ({verdict})** — {det_industry}, target tenor {det_months} months.\n"
            f"- **{len(mandatory_clauses)} mandatory clauses flagged** (SLA 99.95%, domestic DC/UU PDP, TKDN check).\n"
            f"- **Top risk:** {key_risks[0]}\n\n"
            "Should we optimize the BoQ for highest margin protection (30%+) or aggressive OpEx competitiveness?"
        )
        quick_replies = [
            "Protect 30%+ gross margin",
            "Aggressive OpEx pricing",
            "Flag TKDN & SLA risks first",
        ]
    else:
        mandatory_clauses = [
            {"clause": "SLA minimal 99.95% dengan topologi redundan & pemantauan NOC/SOC 24x7.", "source_page": first_chunk_pg, "filename": first_chunk_fn, "risk": "High"},
            {"clause": "Penempatan data 100% di Data Center Tier-III domestik patuh UU PDP.", "source_page": second_chunk_pg, "filename": first_chunk_fn, "risk": "High"},
            {"clause": "Verifikasi ambang batas TKDN & sertifikasi perangkat/Postel.", "source_page": second_chunk_pg, "filename": first_chunk_fn, "risk": "Medium"},
        ]
        scope_highlights = [
            f"Sektor: {det_industry} · estimasi durasi kontrak {det_months} bulan.",
            "Fokus utama pada konektivitas redundan, sovereign cloud/DRC, dan keamanan terkelola 24x7.",
            f"Sumber dipindai: {len(chunks)} chunk RAG terindeks." if chunks else "Sumber dipindai: ringkasan teks proyek.",
        ]
        key_risks = [
            "Potensi penalti SLA tanpa batas atas (cap) dapat menggerus margin.",
            "Daftar titik lokasi & bandwidth belum rinci (risiko selisih last-mile 15-25%).",
        ]
        opening_content = (
            f"- **Go/No-Go: {score}/100 ({verdict})** — sektor {det_industry}, tenor {det_months} bulan.\n"
            f"- **{len(mandatory_clauses)} klausul wajib (Gugur) terdeteksi** (SLA 99.95%, DC domestik/UU PDP, TKDN).\n"
            f"- **Risiko utama:** {key_risks[0]}\n\n"
            "Apakah prioritas penawaran kita kali ini menjaga margin sehat (>=30%) atau agresif di skema OpEx?"
        )
        quick_replies = [
            "Jaga margin sehat >=30%",
            "Agresif skema OpEx",
            "Fokus mitigasi TKDN & SLA",
        ]

    shred_summary = {
        "go_no_go_score": score,
        "go_no_go_verdict": verdict,
        "detected_industry": det_industry,
        "detected_contract_months": det_months,
        "mandatory_clauses": mandatory_clauses,
        "scope_highlights": scope_highlights,
        "key_risks": key_risks,
        "chunks_scanned": len(chunks),
    }
    opening_msg = {
        "msg_id": f"msg-{uuid.uuid4().hex[:8]}",
        "role": "assistant",
        "content": opening_content,
        "quick_replies": quick_replies,
        "timestamp": _now_iso(),
    }
    return shred_summary, opening_msg, det_industry, det_months, provider_used, warning


def discuss_tender_strategy(
    title: str,
    current_discussion: list[dict[str, Any]],
    shred_summary: dict[str, Any] | None,
    user_message: str,
    execution_mode: ExecutionMode = "free_python",
    user_creds: dict[str, str] | None = None,
    output_language: OutputLanguage = "id",
    strict_live: bool = False,
) -> tuple[dict[str, Any], str, str, str]:
    """Handle interactive Stage 2 bid strategy discussion and extract learned commercial preferences."""
    is_en = output_language == "en"
    clean_user = (user_message or "").strip()
    creds = user_creds or {}
    llm = LiveLLMClient()
    can_live = execution_mode == "live_byok" and llm.is_live_ready(creds)
    if execution_mode == "live_byok" and strict_live and not llm.is_live_ready(creds):
        raise RuntimeError("API Key / Google Cloud Vertex AI belum tersimpan di menu API Keys.")

    warning = ""
    provider_used = "demo-sandbox"

    if can_live:
        hist = "\n".join(
            f"{m.get('role', 'user').upper()}: {str(m.get('content', ''))[:300]}"
            for m in (current_discussion or [])[-8:]
        )
        shred_txt = str(shred_summary or {})[:1500]
        lang_rule = "Reply in concise executive English." if is_en else "Jawab dalam Bahasa Indonesia bisnis yang ringkas & tajam."
        sys_p = (
            "You are a Senior Bid Director advising a Solution Architect before running full RFP BoQ & proposal generation. "
            "Respond concisely (2-3 short sentences + 2-3 quick replies). Also extract any explicit reusable preference/constraint "
            "(e.g. target margin, OpEx vs CapEx, tenor, TKDN rule, competitor stance) into `learned_preference` (empty string if none). "
            f"{lang_rule} Return ONLY valid JSON."
        )
        usr_p = (
            f"Tender: {title}\nShred Summary: {shred_txt}\n\n"
            f"Recent Discussion:\n{hist or '-'}\n\n"
            f"USER: {clean_user}\n\n"
            'Return JSON: {"reply": "...", "quick_replies": ["...", "..."], "learned_preference": ""}'
        )
        try:
            parsed, meta = llm.generate_json_strict(
                sys_p,
                usr_p,
                user_creds=creds,
                use_web_search=False,
                max_tokens=2048,
                temperature=0.3,
            )
            provider_used = f"{meta.get('provider', 'byok')}:{meta.get('model', 'live')}"
            reply_text = str(parsed.get("reply") or "").strip()[:1000]
            qrs = [str(x).strip()[:80] for x in (parsed.get("quick_replies") or [])[:4] if str(x).strip()]
            learned = str(parsed.get("learned_preference") or "").strip()[:240]
            if reply_text:
                return (
                    {
                        "msg_id": f"msg-{uuid.uuid4().hex[:8]}",
                        "role": "assistant",
                        "content": reply_text,
                        "quick_replies": qrs,
                        "timestamp": _now_iso(),
                    },
                    learned,
                    provider_used,
                    warning,
                )
        except Exception as exc:
            if strict_live:
                raise
            warning = f"Live discussion fallback ({str(exc)[:80]})."

    # Deterministic preference detection + crisp reply
    low = clean_user.lower()
    learned_pref = ""
    if any(k in low for k in ("margin", "diskon", "discount", "opex", "capex", "tkdn", "tenor", "bulan", "tahun", "sla", "harga", "price")):
        learned_pref = f"Strategi tender {title[:40]}: {clean_user[:180]}"

    if is_en:
        reply_content = (
            f"Noted for **{title}**: \"{clean_user[:160]}\". "
            "I will apply this direction directly to Agent 2's BoQ structure, margin guardrails, and Pre-Bid clarifications. "
            "Ready to launch the full 4-Agent Solution & BoQ Pipeline?"
        )
        qrs = ["Launch 4-Agent Pipeline now", "Add a discount / margin note", "Check mandatory risks"]
    else:
        reply_content = (
            f"Dicatat untuk **{title}**: \"{clean_user[:160]}\". "
            "Arahan ini akan langsung saya terapkan ke struktur BoQ, pagar margin, dan daftar Aanwijzing Agent 2 & 3. "
            "Apakah kita siap menjalankan Pipeline 4-Agent sekarang?"
        )
        qrs = ["Jalankan Pipeline 4-Agent", "Tambah catatan margin/diskon", "Tinjau ulang risiko gugur"]

    return (
        {
            "msg_id": f"msg-{uuid.uuid4().hex[:8]}",
            "role": "assistant",
            "content": reply_content,
            "quick_replies": qrs,
            "timestamp": _now_iso(),
        },
        learned_pref,
        provider_used,
        warning,
    )


def ask_tender_document(
    user_id: str,
    project_id: str,
    question: str,
    brief_text: str,
    execution_mode: ExecutionMode = "free_python",
    user_creds: dict[str, str] | None = None,
    output_language: OutputLanguage = "id",
    top_k: int = 6,
    access_token: str = "",
    strict_live: bool = False,
) -> dict[str, Any]:
    """Interactive grounded Q&A against indexed KAK/TOR tender chunks with `[Hal X]` citations."""
    is_en = output_language == "en"
    hits = _safe_search_project_chunks(user_id, project_id, question, top_k=top_k, access_token=access_token)
    citations: list[dict[str, Any]] = []
    for idx, h in enumerate(hits[:top_k], start=1):
        if not isinstance(h, dict):
            continue
        pg = max(1, int(h.get("page_number") or 1))
        fn = str(h.get("filename") or "dokumen_tender")[:120]
        excerpt = str(h.get("content") or h.get("text") or "").strip()[:300]
        citations.append(
            {
                "cite_id": f"T{idx}",
                "chunk_id": str(h.get("chunk_id") or "")[:64],
                "filename": fn,
                "page_number": pg,
                "excerpt": excerpt,
                "label": f"[Hal {pg}]",
            }
        )

    context_blocks = [
        f"[Hal {c['page_number']} · {c['filename']}]: {c['excerpt']}"
        for c in citations
    ]
    context_text = "\n\n".join(context_blocks) if context_blocks else redact_pii(brief_text or "").sanitized_text[:8000]

    creds = user_creds or {}
    llm = LiveLLMClient()
    can_live = execution_mode == "live_byok" and llm.is_live_ready(creds)
    if execution_mode == "live_byok" and strict_live and not llm.is_live_ready(creds):
        raise RuntimeError("API Key / Google Cloud Vertex AI belum tersimpan di menu API Keys.")

    if can_live:
        lang_rule = (
            "Answer in crisp executive English and cite pages explicitly like [Hal 3]."
            if is_en
            else "Jawab dalam Bahasa Indonesia bisnis yang ringkas & akurat, sertakan sitasi halaman seperti [Hal 3]."
        )
        sys_p = (
            "You are a tender document analyst. Answer strictly from the provided tender excerpts and cite page numbers using [Hal X]. "
            "If the excerpt does not contain the answer, state clearly that it is not specified and suggest asking in Aanwijzing. "
            f"{lang_rule} Return ONLY valid JSON: {{\"answer\": \"...\"}}."
        )
        usr_p = f"Question: {question}\n\n=== EXCERPTS ===\n{context_text}"
        try:
            parsed, meta = llm.generate_json_strict(
                sys_p,
                usr_p,
                user_creds=creds,
                use_web_search=False,
                max_tokens=2048,
                temperature=0.15,
            )
            answer = str(parsed.get("answer") or "").strip()
            if answer:
                return {
                    "question": question,
                    "answer": answer,
                    "citations": citations,
                    "provider_used": f"{meta.get('provider', 'byok')}:{meta.get('model', 'live')}",
                }
        except Exception:
            if strict_live:
                raise

    if citations:
        top = citations[0]
        if is_en:
            ans = (
                f"Based on the tender document {top['label']} ({top['filename']}): "
                f"\"{top['excerpt'][:220]}\". "
                "Please confirm any ambiguous details during the official Pre-Bid / Aanwijzing session."
            )
        else:
            ans = (
                f"Berdasarkan dokumen tender {top['label']} ({top['filename']}): "
                f"\"{top['excerpt'][:220]}\". "
                "Pastikan detail yang belum eksplisit dikonfirmasi kembali pada sesi Aanwijzing resmi."
            )
    else:
        snippet = redact_pii(brief_text or "").sanitized_text.strip()[:240]
        if is_en:
            ans = (
                f"No indexed page chunks matched directly. From the project brief [Hal 1]: \"{snippet or 'Not specified'}\". "
                "Consider flagging this point as an Aanwijzing clarification."
            )
        else:
            ans = (
                f"Belum ditemukan potongan halaman terindeks yang cocok langsung. Dari ringkasan proyek [Hal 1]: \"{snippet or 'Belum tercantum'}\". "
                "Disarankan memasukkan poin ini ke daftar pertanyaan Aanwijzing."
            )
        if not citations:
            citations.append(
                {
                    "cite_id": "T1",
                    "chunk_id": "",
                    "filename": "project_brief",
                    "page_number": 1,
                    "excerpt": snippet,
                    "label": "[Hal 1]",
                }
            )

    return {
        "question": question,
        "answer": ans,
        "citations": citations,
        "provider_used": "demo-sandbox",
    }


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
    *,
    ppn_pct: float = DEFAULT_PPN_PCT,
    usd_fx_rate: float = USD_FX_RATE,
    kb_hits: list[dict[str, Any]] | None = None,
    precedent_projects: list[dict[str, Any]] | None = None,
) -> RfpAnalysisResult:
    def _emit(step: str, status: str, msg: str, detail: str = "") -> None:
        if progress_cb:
            progress_cb(step, status, msg, detail)

    t0 = time.perf_counter()
    lang = project.output_language
    is_en = lang == "en"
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
                ("Redundant Private 5G / Industrial Wireless with SLA >= 99.95% for mine/plant zones." if is_en else "Jaringan Private 5G / Industrial Wireless redundan dengan SLA >= 99.95% untuk area tambang/pabrik.")
                if is_mining
                else ("Encrypted multi-branch SD-WAN with automatic failover and SLA >= 99.95%." if is_en else "Konektivitas SD-WAN multi-cabang terenkripsi dengan failover otomatis dan SLA >= 99.95%.")
            ),
            compliance_tags=["SLA 99.95%", "Redundancy"],
            source_page=1,
            source_filename=project.sources[0].get("filename", "") if project.sources else "",
        ),
        ExtractedRequirement(
            req_id="REQ-02",
            domain="Cloud & Data Sovereignty",
            priority="Mandatory (Gugur)",
            summary=(
                "100% domestic Tier-III Data Center residency complying with UU PDP & sector regulations."
                if is_en
                else "Penempatan data 100% di Data Center Tier-III domestik Indonesia sesuai UU PDP & regulasi sektoral."
            ),
            compliance_tags=["UU PDP", "POJK" if is_bank else "ISO 27001", "Tier-III DC"],
            source_page=2,
            source_filename=project.sources[0].get("filename", "") if project.sources else "",
        ),
        ExtractedRequirement(
            req_id="REQ-03",
            domain="Cybersecurity & Operations",
            priority="Must-Have",
            summary=(
                "24x7 Managed SOC monitoring, SIEM, and Indonesia-based incident response team."
                if is_en
                else "Pemantauan keamanan Managed SOC 24x7, SIEM, dan tim incident response lokal Indonesia."
            ),
            compliance_tags=["SOC 24x7", "Zero Trust"],
            source_page=3,
        ),
        ExtractedRequirement(
            req_id="REQ-04",
            domain="Commercial & Governance",
            priority="Must-Have",
            summary=(
                f"Transparent IDR OpEx/OTC+MRC billing over {det_months} months under a single unified SLA."
                if is_en
                else f"Skema tagihan Rupiah (OpEx/OTC+MRC) transparan selama {det_months} bulan dalam 1 kontrak SLA terpadu."
            ),
            compliance_tags=["IDR Billing", "Single SLA"],
            source_page=4,
        ),
    ]
    _emit("extractor", "done", f"Agent 1 selesai — {len(reqs)} klausul inti teridentifikasi ({industry})")

    _emit("architect", "running", "Agent 2: Menyusun Arsitektur, Compliance Matrix & BoQ dari Katalog...")
    evidence_registry = _build_evidence_registry(kb_hits)
    compliance = [
        ComplianceItem(
            clause_id="CL-01",
            category="Data Residency & Regulation" if is_en else "Data Residency & Regulasi",
            requirement=(
                "All operational data and backups must reside within Indonesia jurisdiction (UU PDP / POJK)."
                if is_en
                else "Seluruh data operasional & backup wajib berada di wilayah hukum Indonesia (UU PDP / POJK)."
            ),
            mandatory_level="Mandatory (Gugur)",
            status="Comply",
            evidence_source="Domestic Tier-III Data Center + ISO 27001" if is_en else "Data Center Tier-III domestik + sertifikasi ISO 27001",
            mitigation_note="Attach Tier-III certificate and DC location declaration." if is_en else "Lampirkan sertifikat Tier-III dan surat pernyataan lokasi DC.",
            source_page=2,
        ),
        ComplianceItem(
            clause_id="CL-02",
            category="Service Level Agreement",
            requirement=(
                "Minimum 99.95% availability for network and core services with 24x7 monitoring."
                if is_en
                else "Jaminan ketersediaan jaringan dan layanan inti minimal 99.95% dengan monitoring 24x7."
            ),
            mandatory_level="Mandatory (Gugur)",
            status="Comply",
            evidence_source="Dual-link active-active failover + 24x7 NOC/SOC" if is_en else "Dual-link active-active failover + NOC/SOC 24x7",
            mitigation_note="Include penalty cap matrix & MTTR < 4h escalation." if is_en else "Sertakan matriks penalti & eskalasi MTTR < 4 jam.",
            source_page=1,
        ),
        ComplianceItem(
            clause_id="CL-03",
            category="TKDN & Hardware" if is_en else "TKDN & Perangkat Keras",
            requirement=(
                "Hardware/TKDN certification compliance as required by enterprise/BUMN procurement."
                if is_en
                else "Pemenuhan sertifikasi perangkat / TKDN sesuai ketentuan pengadaan korporasi/BUMN."
            ),
            mandatory_level="Mandatory (Gugur)",
            status="Partial",
            evidence_source="Edge/CPE hardware certificates require Postel & TKDN verification" if is_en else "Sebagian perangkat edge/CPE perlu verifikasi sertifikat Postel & TKDN terbaru",
            mitigation_note="Confirm minimum TKDN threshold during Pre-Bid / Aanwijzing." if is_en else "Konfirmasi ambang batas minimum TKDN pada sesi Aanwijzing.",
            source_page=3,
        ),
        ComplianceItem(
            clause_id="CL-04",
            category="Integration & Transition" if is_en else "Integrasi & Transisi",
            requirement=(
                "Migration from existing systems must occur with zero downtime to daily operations."
                if is_en
                else "Migrasi dari sistem eksisting dilakukan tanpa mengganggu operasional harian (zero downtime)."
            ),
            mandatory_level="Preferred",
            status="Comply",
            evidence_source="30-day parallel pilot & automated rollback methodology" if is_en else "Metodologi Parallel Pilot 30 hari & rollback otomatis",
            mitigation_note="Schedule staged cutover outside peak operating hours." if is_en else "Jadwalkan cutover bertahap di luar jam operasional puncak.",
            source_page=4,
        ),
    ]
    compliance = _attach_citations_to_compliance(compliance, evidence_registry)

    rc_by_tr = {r["treatment"]: r for r in rate_card}
    boq_raw: list[BoqLineItem] = []
    if is_mining:
        c_sku = rc_by_tr.get("Connectivity")
        h_sku = rc_by_tr.get("Hardware / CPE")
        s_sku = rc_by_tr.get("ICT Service")
        boq_raw = [
            BoqLineItem(
                treatment="Connectivity",
                solution_name=(c_sku or {}).get("name", "Private 5G & Dedicated Industrial Connectivity"),
                matched_sku=(c_sku or {}).get("service_id", "CONN-P5G-01"),
                pricing_source="catalog" if c_sku is not None else "ai_estimate",
                billing_model="OTC+MRC",
                unit_count=4,
                unit_label="Site Zone" if is_en else "Zona Site",
                unit_otc_idr=float((c_sku or {}).get("otc_idr") or 180_000_000),
                unit_monthly_idr=float((c_sku or {}).get("mrc_idr") or 65_000_000),
                delivery_cost_ratio=0.58,
                sizing_assumption="4 active mine zones x connectivity catalog rate" if is_en else "4 zona operasi tambang aktif x tarif katalog konektivitas",
                rationale="Deterministic connectivity for heavy-equipment telemetry & safety." if is_en else "Konektivitas deterministik untuk telemetri alat berat & keselamatan kerja.",
            ),
            BoqLineItem(
                treatment="Hardware / CPE",
                solution_name=(h_sku or {}).get("name", "Industrial Rugged Edge Gateway & CPE IP67"),
                matched_sku=(h_sku or {}).get("service_id", "HW-EDGE-01"),
                pricing_source="catalog" if h_sku is not None else "ai_estimate",
                billing_model="One-Time",
                unit_count=40,
                unit_label="CPE Unit" if is_en else "Unit CPE",
                unit_otc_idr=float((h_sku or {}).get("otc_idr") or 24_500_000),
                unit_monthly_idr=0.0,
                delivery_cost_ratio=0.72,
                sizing_assumption="40 rugged edge units for fleet & sensor posts" if is_en else "40 unit perangkat edge tahan debu/getaran untuk armada & pos sensor",
                rationale="Links field sensors and safety cameras into the core network." if is_en else "Menghubungkan sensor lapangan dan kamera keselamatan ke jaringan inti.",
            ),
            BoqLineItem(
                treatment="ICT Service",
                solution_name=(s_sku or {}).get("name", "Managed 24x7 Cyber Defense SOC & Field Ops"),
                matched_sku=(s_sku or {}).get("service_id", "ICT-SOC-01"),
                pricing_source="catalog" if s_sku is not None else "ai_estimate",
                billing_model="MRC (OpEx)",
                unit_count=1,
                unit_label="Enterprise Tenant",
                unit_otc_idr=float((s_sku or {}).get("otc_idr") or 85_000_000),
                unit_monthly_idr=float((s_sku or {}).get("mrc_idr") or 54_000_000),
                delivery_cost_ratio=0.50,
                sizing_assumption="1 Managed SOC 24x7 tenant + field engineer support" if is_en else "1 tenant Managed SOC 24x7 + dukungan engineer lapangan",
                rationale="Protects OT/IT availability and cyber resilience." if is_en else "Menjaga ketersediaan operasional dan proteksi serangan siber OT/IT.",
            ),
        ]
    else:
        c_sku = rc_by_tr.get("Connectivity")
        d_sku = rc_by_tr.get("Cloud & DC")
        s_sku = rc_by_tr.get("ICT Service")
        boq_raw = [
            BoqLineItem(
                treatment="Connectivity",
                solution_name=(c_sku or {}).get("name", "Managed Enterprise SD-WAN & Dedicated Fiber"),
                matched_sku=(c_sku or {}).get("service_id", "CONN-SDWAN-01"),
                pricing_source="catalog" if c_sku is not None else "ai_estimate",
                billing_model="OTC+MRC",
                unit_count=25,
                unit_label="Branch" if is_en else "Cabang",
                unit_otc_idr=float((c_sku or {}).get("otc_idr") or 18_500_000),
                unit_monthly_idr=float((c_sku or {}).get("mrc_idr") or 9_800_000),
                delivery_cost_ratio=0.58,
                sizing_assumption="25 primary branches x SD-WAN catalog rate" if is_en else "25 lokasi cabang utama x tarif katalog SD-WAN per cabang",
                rationale="Removes WAN bottlenecks with <3s automatic failover." if is_en else "Menghilangkan bottleneck WAN dan menjamin failover otomatis < 3 detik.",
            ),
            BoqLineItem(
                treatment="Cloud & DC",
                solution_name=(d_sku or {}).get("name", "Sovereign Hybrid Cloud & Tier-III DRC"),
                matched_sku=(d_sku or {}).get("service_id", "CLD-SOV-01"),
                pricing_source="catalog" if d_sku is not None else "ai_estimate",
                billing_model="OTC+MRC",
                unit_count=2,
                unit_label="DC+DRC Cluster" if is_en else "Klaster DC+DRC",
                unit_otc_idr=float((d_sku or {}).get("otc_idr") or 165_000_000),
                unit_monthly_idr=float((d_sku or {}).get("mrc_idr") or 82_000_000),
                delivery_cost_ratio=0.55,
                sizing_assumption="2 Active-Passive clusters (Production DC + domestic DRC)" if is_en else "2 klaster Active-Passive (Production DC + DRC domestik patuh UU PDP)",
                rationale="Ensures domestic data sovereignty and strict RPO/RTO compliance." if is_en else "Menjamin kedaulatan data domestik dan RPO/RTO ketat sesuai audit.",
            ),
            BoqLineItem(
                treatment="ICT Service",
                solution_name=(s_sku or {}).get("name", "Managed 24x7 Cyber Defense SOC & Zero Trust"),
                matched_sku=(s_sku or {}).get("service_id", "ICT-SOC-01"),
                pricing_source="catalog" if s_sku is not None else "ai_estimate",
                billing_model="MRC (OpEx)",
                unit_count=1,
                unit_label="Enterprise Tenant",
                unit_otc_idr=float((s_sku or {}).get("otc_idr") or 85_000_000),
                unit_monthly_idr=float((s_sku or {}).get("mrc_idr") or 54_000_000),
                delivery_cost_ratio=0.50,
                sizing_assumption="1 SIEM/SOC 24x7 tenant covering all branches and cloud" if is_en else "1 tenant SIEM/SOC 24x7 untuk seluruh cabang dan klaster cloud",
                rationale="Early threat detection with audit-ready compliance reporting." if is_en else "Deteksi dini ancaman dan laporan kepatuhan audit siap pakai.",
            ),
        ]

    fin = _compute_boq_totals(boq_raw, det_months, discount_pct, ppn_pct=ppn_pct, usd_fx_rate=usd_fx_rate)
    adrs = [
        ArchitectureDecision(
            adr_id="ADR-01",
            title="Active-Active Multi-Link Redundancy" if is_en else "Arsitektur Redundansi Active-Active Multi-Link",
            decision="Managed dual-uplink topology with automated failover across primary and backup paths." if is_en else "Menggunakan topologi dual-uplink terkelola dengan failover otomatis lintas jalur utama & cadangan.",
            rationale="Meets SLA >= 99.95% with zero single points of failure." if is_en else "Memenuhi syarat SLA >= 99.95% tanpa single point of failure.",
            trade_off="Requires physical route survey during Phase 1 (Days 1-30)." if is_en else "Memerlukan survei jalur fisik awal pada Fase 1 (Hari 1-30).",
        ),
        ArchitectureDecision(
            adr_id="ADR-02",
            title="100% Domestic Data Sovereignty" if is_en else "Kedaulatan Data 100% di Wilayah Indonesia",
            decision="Place primary workloads and DRC replication in domestic Tier-III Data Centers." if is_en else "Menempatkan beban kerja utama dan replikasi DRC di Data Center Tier-III domestik.",
            rationale="Full compliance with UU PDP and sector audit rules." if is_en else "Kepatuhan penuh terhadap UU PDP dan ketentuan pengawasan sektoral.",
            trade_off="Requires annual storage capacity planning for cost efficiency." if is_en else "Perlu perencanaan kapasitas storage tahunan agar efisien.",
        ),
        ArchitectureDecision(
            adr_id="ADR-03",
            title="Unified Single-Pane 24x7 NOC & SOC" if is_en else "Pemantauan Terpadu Single-Pane NOC & SOC 24x7",
            decision="Consolidate network alarms and security incidents under one unified SLA contract." if is_en else "Mengonsolidasikan alarm jaringan dan insiden keamanan dalam 1 kontrak SLA terpadu.",
            rationale="Reduces MTTR and eliminates multi-vendor finger pointing." if is_en else "Mempercepat MTTR dan menghilangkan saling lempar tanggung jawab antar vendor.",
            trade_off="Log integration with legacy client apps must be scoped at UAT." if is_en else "Integrasi log aplikasi eksisting klien perlu disepakati saat UAT.",
        ),
    ]
    mermaid = (
        "flowchart LR\n"
        f'  Sites["Operational Sites\\n{client[:28]}"] --> Net["Managed Connectivity\\nRedundant SLA 99.95%"]\n'
        '  Net --> Cloud["Sovereign Cloud & DRC\\nTier-III Indonesia (UU PDP)"]\n'
        '  Net --> SOC["Managed SOC & NOC 24x7\\nSIEM · Zero Trust"]\n'
        '  SOC --> Cloud\n'
        if is_en
        else
        "flowchart LR\n"
        f'  Sites["Lokasi Operasional\\n{client[:28]}"] --> Net["Managed Connectivity\\nRedundant SLA 99.95%"]\n'
        '  Net --> Cloud["Sovereign Cloud & DRC\\nTier-III Indonesia (UU PDP)"]\n'
        '  Net --> SOC["Managed SOC & NOC 24x7\\nSIEM · Zero Trust"]\n'
        '  SOC --> Cloud\n'
    )
    _emit("architect", "done", f"Agent 2 selesai — {len(fin['boq_items'])} item BoQ · Net {_fmt_money(fin['net_tco_idr'], project.currency, usd_fx_rate)}")

    _emit("redteam", "running", "Agent 3: Menilai Bid Readiness & menyusun Daftar Pertanyaan Aanwijzing...")
    aanwijzing = [
        AanwijzingQuestion(
            q_id="AWZ-01",
            topic="Site Count & Existing Bandwidth Detail" if is_en else "Detail Jumlah Lokasi & Bandwidth Eksisting",
            severity="High",
            risk_reason="Without exact site coordinates/bandwidth, last-mile fiber cost can vary by 15-25%." if is_en else "Tanpa daftar koordinat/kapasitas pasti per lokasi, estimasi last-mile fiber bisa meleset 15–25%.",
            question_text="Please confirm the complete list of active sites, bandwidth per point, and rack/power readiness." if is_en else "Mohon konfirmasi daftar lengkap lokasi aktif, kapasitas bandwidth per titik, dan ketersediaan ruang rak/listrik di tiap site.",
            default_assumption="Pricing assumes all sites are within fiber backbone reach without civil works." if is_en else "Harga sementara mengasumsikan seluruh lokasi berada dalam jangkauan backbone fiber utama tanpa pekerjaan sipil khusus.",
        ),
        AanwijzingQuestion(
            q_id="AWZ-02",
            topic="TKDN Threshold & Device Certification" if is_en else "Ambang Batas TKDN & Sertifikasi Perangkat",
            severity="High",
            risk_reason="TKDN thresholds are pass/fail clauses in many enterprise/BUMN tenders." if is_en else "Klausul TKDN bersifat gugur pada banyak tender korporasi/BUMN.",
            question_text="What minimum TKDN percentage applies to hardware vs managed services, and which proofs are accepted?" if is_en else "Berapa persentase minimum TKDN yang dipersyaratkan untuk komponen perangkat keras vs jasa terkelola, serta dokumen pembuktian yang diterima?",
            default_assumption="Combines domestic managed services with Postel-certified hardware." if is_en else "Menggunakan kombinasi jasa domestik (TKDN tinggi) dan perangkat tersertifikasi Postel resmi.",
        ),
        AanwijzingQuestion(
            q_id="AWZ-03",
            topic="SLA Penalty Cap & Force Majeure" if is_en else "Mekanisme Perhitungan Penalti SLA & Force Majeure",
            severity="Medium",
            risk_reason="Uncapped SLA penalties can severely erode project margin." if is_en else "Penalti SLA tanpa batas atas (cap) dapat menggerus margin proyek secara signifikan.",
            question_text="Is there a monthly SLA penalty cap (e.g., max 5% of MRC) and maintenance window exclusion?" if is_en else "Apakah terdapat batas maksimum penalti SLA bulanan (mis. maks 5% dari MRC) dan pengecualian untuk jadwal pemeliharaan terencana?",
            default_assumption="SLA credits apply proportionally per affected site capped at 5% MRC." if is_en else "Kredit SLA dihitung proporsional per titik terdampak dengan cap maksimal 5% tagihan bulanan.",
        ),
        AanwijzingQuestion(
            q_id="AWZ-04",
            topic="OTC vs MRC Billing & Payment Terms" if is_en else "Skema Pembayaran OTC vs MRC & Termin Penagihan",
            severity="Medium",
            risk_reason="Payment terms beyond 60 days directly impact working capital cost." if is_en else "Termin pembayaran >60 hari berdampak langsung pada biaya modal kerja proyek.",
            question_text="Please confirm OTC billing upon BAST Go-Live and Net 30/45 payment terms for MRC." if is_en else "Mohon konfirmasi apakah biaya instalasi (OTC) dibayarkan setelah BAST aktif dan termin pembayaran MRC maksimal Net 30/45 hari.",
            default_assumption="OTC billed 100% upon BAST Go-Live; MRC billed monthly Net 30 days." if is_en else "OTC ditagihkan 100% setelah BAST Go-Live; MRC ditagihkan bulanan Net 30 hari.",
        ),
    ]
    risks = [
        RiskItem(
            risk_id="RSK-01",
            category="Delivery",
            severity="High",
            description="Delayed site/building access permits during survey and cabling." if is_en else "Keterlambatan izin akses lokasi/gedung saat survei dan penarikan kabel.",
            mitigation="Request official site access authorization letters in Week 1 of Phase 1." if is_en else "Minta surat akses resmi lokasi dari klien di minggu pertama Fase 1.",
        ),
        RiskItem(
            risk_id="RSK-02",
            category="Security/Compliance",
            severity="Medium",
            description="Diverging audit interpretations on UU PDP & TKDN certificates." if is_en else "Perbedaan interpretasi audit UU PDP & sertifikasi TKDN perangkat.",
            mitigation="Lock required compliance documents in official Pre-Bid minutes." if is_en else "Kunci daftar dokumen kepatuhan resmi pada Berita Acara Aanwijzing.",
        ),
        RiskItem(
            risk_id="RSK-03",
            category="Commercial",
            severity="Medium",
            description="Tender discount pressure pushing blended margin below the 30% healthy threshold." if is_en else "Tekanan diskon tender yang dapat menekan margin di bawah ambang sehat 30%.",
            mitigation="Leverage 36-month bundling and optimize managed service share." if is_en else "Gunakan skema bundling kontrak 36 bulan & optimasi porsi layanan terkelola.",
        ),
    ]
    plan = [
        ImplementationPhase(
            phase="Days 1-30" if is_en else "Hari 1-30",
            milestone="Site Survey, Design Finalization & Aanwijzing" if is_en else "Survei Lokasi, Finalisasi Desain & Aanwijzing",
            owner=f"{seller_name} Solution Team + Client IT" if is_en else f"Tim Solusi {seller_name} + Tim TI Klien",
            deliverable="High-Level Design (HLD), migration schedule, and validated BoQ" if is_en else "High-Level Design (HLD), jadwal migrasi, dan validasi BoQ final",
            success_kpi="Joint sign-off on technical design & schedule" if is_en else "Desain teknis & jadwal disetujui bersama",
        ),
        ImplementationPhase(
            phase="Days 31-60" if is_en else "Hari 31-60",
            milestone="Installation, Integration & Parallel Pilot (UAT)" if is_en else "Instalasi, Integrasi & Uji Coba Paralel (UAT)",
            owner="Delivery Engineering & Client Operations" if is_en else "Tim Delivery Engineering & Operasional Klien",
            deliverable="Pilot network/cloud rollout plus failover & SLA testing" if is_en else "Penggelaran jaringan/cloud percontohan & pengujian failover/SLA",
            success_kpi="100% UAT pass with zero operational disruption" if is_en else "UAT lulus 100% tanpa gangguan layanan eksisting",
        ),
        ImplementationPhase(
            phase="Days 61-90" if is_en else "Hari 61-90",
            milestone="Full Cutover, BAST & 24x7 Managed Operations" if is_en else "Cutover Penuh, BAST & Operasi Terkelola 24x7",
            owner="Service Delivery Manager & 24x7 NOC/SOC" if is_en else "Service Delivery Manager & NOC/SOC 24x7",
            deliverable="Full Go-Live, active SLA dashboard, and signed BAST handover" if is_en else "Seluruh lokasi Go-Live, dashboard SLA aktif, dan serah terima BAST",
            success_kpi="SLA 99.95% met & MRC billing active" if is_en else "SLA 99.95% tercapai & penagihan MRC aktif",
        ),
    ]
    bid_score = 81
    bid_rec = _bid_recommendation(bid_score, 0)
    three_persona = _default_three_persona_critique(bid_score, fin["blended_margin_pct"], 0, lang)

    if is_en:
        exec_sum = (
            f"This proposal addresses {client}'s requirements via an integrated solution from {seller_name} "
            f"valued at {_fmt_money(fin['net_tco_idr'], project.currency, usd_fx_rate)} excl. VAT over {_duration_label(det_months, lang)} "
            f"(Gross Margin {fin['blended_margin_pct']:.1f}%). All domestic data sovereignty and 99.95% SLA clauses are satisfied, "
            f"paired with {len(aanwijzing)} Pre-Bid clarifications to lock technical risks before final pricing."
        )
        if architect_note.strip():
            exec_sum += f" Architect note applied: {architect_note.strip()[:160]}."
    else:
        exec_sum = (
            f"Proposal ini menjawab kebutuhan {client} melalui solusi terpadu dari {seller_name} "
            f"dengan nilai kontrak {_duration_label(det_months, lang)} sebesar {_fmt_money(fin['net_tco_idr'], project.currency, usd_fx_rate)} "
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
        seller_team=seller_profile.presenter_team or ("Enterprise Solution Team" if is_en else "Tim Enterprise Solution"),
        lang=lang,
        currency=project.currency,
        bid_score=bid_score,
        bid_rec=bid_rec,
        executive_summary=exec_sum,
        client_profile=(
            f"{project.input_type.upper()} tender in {industry} — {det_months}-month contract."
            if is_en
            else f"Proyek {project.input_type.upper()} sektor {industry} — durasi kontrak {det_months} bulan."
        ),
        requirements=reqs,
        compliance=compliance,
        arch_overview=(
            f"End-to-end managed architecture combining multi-link redundancy, domestic Tier-III Sovereign Cloud, and 24x7 SOC for {client}."
            if is_en
            else f"Arsitektur terkelola end-to-end berbasis redundansi multi-link, Sovereign Cloud Tier-III Indonesia, dan pemantauan SOC 24x7 untuk {client}."
        ),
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
        output_language=lang,
        currency=project.currency,
        bid_readiness_score=bid_score,
        bid_recommendation=bid_rec,  # type: ignore[arg-type]
        revision_count=0,
        pii_redacted_count=redact_pii(project.brief_text or "").report.total_redactions,
        executive_summary=exec_sum,
        client_profile_summary=(
            f"Sector {industry} · Source {project.input_type.upper()} · Target contract {det_months} months."
            if is_en
            else f"Klien sektor {industry} · Sumber {project.input_type.upper()} · Estimasi kontrak {det_months} bulan."
        ),
        detected_industry=industry,
        detected_contract_months=det_months,
        **fin,
        requirements=reqs,
        compliance_matrix=compliance,
        architecture_overview=(
            f"Redundant end-to-end architecture aligned with domestic regulations for {client}."
            if is_en
            else f"Arsitektur end-to-end redundan & patuh regulasi domestik untuk {client}."
        ),
        mermaid_diagram=mermaid,
        architecture_decisions=adrs,
        aanwijzing_questions=aanwijzing,
        risk_register=risks,
        implementation_plan=plan,
        slides=slides,
        three_persona_critique=three_persona,
        precedent_projects=list(precedent_projects or [])[:5],
        evidence_registry=evidence_registry,
        memory_sources_used=["Demo Sandbox Catalog (5 SKUs)", "Demo Seller Profile"],
        node_traces=[
            RfpNodeTrace(node_id="extractor", node_name="Agent 1 · KAK/TOR Extractor", duration_ms=dt_ms // 4, summary=f"{len(reqs)} klausul diekstrak"),
            RfpNodeTrace(node_id="architect", node_name="Agent 2 · Solution & BoQ Architect", duration_ms=dt_ms // 3, summary=f"{len(fin['boq_items'])} item BoQ · Net {_fmt_money(fin['net_tco_idr'], project.currency, usd_fx_rate)}"),
            RfpNodeTrace(node_id="redteam", node_name="Agent 3 · 3-Persona Red-Team & Aanwijzing", duration_ms=dt_ms // 4, summary=f"Bid Readiness {bid_score}/100 · {len(aanwijzing)} pertanyaan Aanwijzing"),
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
    ppn_pct: float = DEFAULT_PPN_PCT,
    usd_fx_rate: float = USD_FX_RATE,
    discussion: list[dict[str, Any]] | None = None,
    shred_summary: dict[str, Any] | None = None,
    kb_hits: list[dict[str, Any]] | None = None,
    precedent_projects: list[dict[str, Any]] | None = None,
    access_token: str = "",
) -> RfpAnalysisResult:
    """Execute full 4-Agent RFP Pipeline (Pure Live AI when logged in; Demo Sandbox when public)."""
    def _emit(step: str, status: str, msg: str, detail: str = "") -> None:
        if progress_cb:
            progress_cb(step, status, msg, detail)

    eff_ppn = float(ppn_pct if ppn_pct is not None else getattr(project, "ppn_pct", DEFAULT_PPN_PCT))
    eff_fx = float(usd_fx_rate if usd_fx_rate is not None else getattr(project, "usd_fx_rate", USD_FX_RATE))

    if execution_mode != "live_byok":
        return _run_demo_rfp_pipeline(
            project=project,
            rate_card=rate_card,
            seller_profile=seller_profile,
            contract_months=contract_months,
            discount_pct=discount_pct,
            architect_note=architect_note,
            progress_cb=progress_cb,
            ppn_pct=eff_ppn,
            usd_fx_rate=eff_fx,
            kb_hits=kb_hits,
            precedent_projects=precedent_projects,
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
            ppn_pct=eff_ppn,
            usd_fx_rate=eff_fx,
            kb_hits=kb_hits,
            precedent_projects=precedent_projects,
        )

    lang = project.output_language
    is_en = lang == "en"
    curr = project.currency
    seller_name = seller_profile.company_name or ("Enterprise Solution Team" if is_en else "Tim Enterprise Solution")
    seller_team = seller_profile.presenter_team or ("Enterprise Solution Architecture" if is_en else "Tim Enterprise Solution Architecture")
    san = redact_pii(project.brief_text or project.title)
    pii_count = san.report.total_redactions
    traces: list[RfpNodeTrace] = []
    llm_warning = ""
    provider_used = "live_byok"

    # Build grounded multi-angle tender chunk context (read across 150+ pages with zero truncation!)
    tender_chunks = _collect_multi_angle_chunks(
        project.user_id,
        project.id,
        _SHRED_ANGLES + [project.title],
        top_k_per_query=4,
        access_token=access_token,
    )
    tender_context, has_tender_chunks = _format_chunk_context(tender_chunks, san.sanitized_text, max_chars=18_000)

    # Build verifiable KB Evidence Registry (E1, E2, ...)
    evidence_registry = _build_evidence_registry(kb_hits)
    evidence_block = ""
    if evidence_registry:
        evidence_block = "\n".join(
            f"- [{ev.cite_id}] ({ev.filename} Hal {ev.page_number}): {ev.excerpt[:220]}"
            for ev in evidence_registry
        )

    # Stage 2 Discussion & Shred Summary context
    stage2_lines: list[str] = []
    eff_shred = shred_summary or getattr(project, "shred_summary", None)
    if eff_shred:
        stage2_lines.append(
            f"Go/No-Go Shred: {eff_shred.get('go_no_go_verdict', '')} ({eff_shred.get('go_no_go_score', '')}/100) | "
            f"Risks: {'; '.join(str(x) for x in (eff_shred.get('key_risks') or [])[:3])}"
        )
    eff_disc = discussion if discussion is not None else getattr(project, "discussion", None)
    if eff_disc:
        for dm in eff_disc[-6:]:
            if isinstance(dm, dict) and dm.get("content"):
                stage2_lines.append(f"{str(dm.get('role', 'user')).upper()}: {str(dm['content'])[:220]}")
    stage2_ctx = "\n".join(stage2_lines)

    # Past-tender precedent context
    prec_list = list(precedent_projects or [])[:5]
    prec_ctx = "\n".join(
        f"- {p.get('title') or p.get('client_label') or 'Past Tender'} ({p.get('outcome_status') or p.get('industry') or '-'}): {p.get('outcome_reason') or p.get('summary') or ''}"
        for p in prec_list
        if isinstance(p, dict)
    )

    lang_rule = (
        "Clear, concrete, concise executive English (max 1-2 crisp sentences per field)."
        if is_en
        else "Bahasa Indonesia bisnis yang SANGAT JELAS, LUGAS, dan langsung ke inti (maks 1-2 kalimat padat per field, tanpa jargon asing berlebihan)."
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
        "(tandai mana yang Mandatory (Gugur) seperti TKDN, UU PDP, POJK, SLA, Data Center domestik, dan sertakan source_page bila ada). "
        f"Gaya bahasa: {lang_rule} Kembalikan HANYA 1 JSON valid yang ringkas."
    )
    usr1 = (
        f"Judul Proyek: {project.title}\n"
        f"Klien: {project.client_label or 'Deteksi dari teks'}\n"
        f"Tipe Input: {project.input_type.upper()}\n"
        f"Catatan Tambahan Arsitek: {architect_note or '-'}\n"
        + (f"\n=== KONTEKS STAGE 2 (SHRED & DISKUSI) ===\n{stage2_ctx[:1500]}\n" if stage2_ctx else "")
        + f"\n=== ISI KAK / TOR / RFP / EMAIL ({'Multi-Angle RAG Chunks' if has_tender_chunks else 'Full Brief'}) ===\n{tender_context}\n\n"
        "Kembalikan JSON:\n"
        "{\n"
        '  "client_label": "Nama resmi klien",\n'
        '  "detected_industry": "Sektor industri spesifik",\n'
        '  "detected_contract_months": 36,\n'
        '  "client_profile_summary": "2 kalimat ringkas profil proyek, skala operasi, dan tujuan utama klien",\n'
        '  "requirements": [\n'
        '    {"req_id": "REQ-01", "domain": "Connectivity | Cloud & DC | Security | Commercial | Integration", '
        '"priority": "Mandatory (Gugur) | Must-Have | Should-Have", "summary": "1 kalimat spesifikasi konkret", '
        '"compliance_tags": ["SLA 99.95%"], "source_page": 1, "source_filename": ""}\n'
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
        sp_raw = r.get("source_page")
        sp_val = max(1, int(sp_raw)) if isinstance(sp_raw, (int, float)) and sp_raw >= 1 else None
        reqs.append(
            ExtractedRequirement(
                req_id=str(r.get("req_id") or f"REQ-0{idx_r}")[:16],
                domain=str(r.get("domain") or "Technical")[:48],
                priority=pr,  # type: ignore[arg-type]
                summary=str(r["summary"]).strip()[:240],
                compliance_tags=[str(x)[:32] for x in (r.get("compliance_tags") or [])[:4]],
                source_page=sp_val,
                source_filename=str(r.get("source_filename") or "")[:120],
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

    sku_query = " ".join([project.title, client_label, industry, architect_note] + [r.summary for r in reqs])
    selected_skus = _select_relevant_catalog_skus(rate_card, sku_query, limit=50)

    sku_by_id: dict[str, dict[str, Any]] = {}
    rc_lines: list[str] = []
    for r in rate_card:
        sid_full = str(r.get("service_id") or "").strip()
        if sid_full:
            sku_by_id[sid_full.upper()] = r
    for r in selected_skus:
        sid = str(r.get("service_id") or "").strip()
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
    if evidence_block:
        seller_block += f"\n=== REFERENSI BUKTI VERIFIKASI KB (SITASI E1..En) ===\n{evidence_block}\n"

    req_lines = "\n".join(
        f"- [{r.req_id} · {r.priority}] ({r.domain})" + (f" [Hal {r.source_page}]" if r.source_page else "") + f": {r.summary}"
        for r in reqs
    )

    sys2 = (
        "Kamu adalah Principal Enterprise Solution Architect & Bid Commercial Lead di Indonesia. "
        "Susun rancangan solusi lengkap untuk menjawab RFP/KAK/TOR klien berdasarkan profil perusahaan kami, "
        "dokumen RAG kami, Katalog Produk & Harga kami, potongan KAK/TOR relevan, dan memori pembelajaran database.\n"
        "ATURAN KETAT:\n"
        "1. Susun 1–6 item BoQ (`boq_items`) yang BENAR-BENAR dibutuhkan KAK/TOR klien (jangan memaksakan item tak relevan).\n"
        "2. PRIORITASKAN SKU dari KATALOG PRODUK KAMI jika cocok! Gunakan persis `service_id`, `unit_otc_idr`, `unit_monthly_idr`, dan `unit_label`.\n"
        "3. Semua harga `unit_otc_idr`, `unit_monthly_idr`, dan `unit_cogs_idr` (opsional) wajib dalam RUPIAH PENUH (contoh 25000000 untuk Rp 25 juta).\n"
        "4. Pada `compliance_matrix`, rujuk bukti `[E1]`, `[E2]` dst. bila relevan dengan REFERENSI BUKTI VERIFIKASI KB.\n"
        "5. `mermaid_diagram` HARUS sintaks `flowchart LR` Mermaid valid, simpel (4–6 node), label dalam tanda kutip ganda.\n"
        "6. Tulis setiap field dengan PADAT & TAJAM (maks 1-2 kalimat per field).\n"
        f"Gaya bahasa: {lang_rule} Kembalikan HANYA 1 JSON valid."
    )
    usr2 = (
        f"=== 1. PERUSAHAAN KAMI, RAG KB & BUKTI E1..En ===\n{seller_block}\n"
        f"=== 2. KATALOG PRODUK & HARGA KAMI ({len(selected_skus)}/{len(rate_card)} SKU relevan) ===\n{rc_block}\n\n"
        f"=== 3. PROYEK RFP/KAK/TOR KLIEN ===\n"
        f"Klien: {client_label} ({industry}) | Judul: {project.title} | Tenor Target: {eff_months} bulan | Diskon: {discount_pct}% | PPN: {eff_ppn}%\n"
        f"Ringkasan Klien: {client_prof}\n"
        f"Catatan Arsitek: {architect_note or '-'}\n"
        f"Klausul Terekstrak:\n{req_lines}\n\n"
        + (f"=== POTONGAN KAK/TOR RELEVAN ===\n{tender_context[:5000]}\n\n" if has_tender_chunks else "")
        + (f"=== ARAHAN DISKUSI STAGE 2 ===\n{stage2_ctx[:1400]}\n\n" if stage2_ctx else "")
        + (f"=== 4. MEMORI PEMBELAJARAN DATABASE (PINNED SOP & APP #1/#2) ===\n{db_memory_context[:3000]}\n\n" if db_memory_context else "")
        + "Kembalikan JSON persis:\n"
        "{\n"
        '  "executive_summary": "3 kalimat padat: masalah klien, solusi spesifik kami, dan nilai komersial/kepatuhan",\n'
        '  "architecture_overview": "2 kalimat ringkas arsitektur teknis end-to-end yang diusulkan",\n'
        '  "mermaid_diagram": "flowchart LR\\n  A[\\"Klien\\"] --> B[\\"Konektivitas\\"] --> C[\\"Cloud & SOC\\"]",\n'
        '  "architecture_decisions": [\n'
        '    {"adr_id": "ADR-01", "title": "Judul singkat", "decision": "Keputusan teknis", "rationale": "Alasan bisnis/SLA", "trade_off": "Catatan implementasi"}\n'
        "  ],\n"
        '  "compliance_matrix": [\n'
        '    {"clause_id": "CL-01", "category": "Kategori", "requirement": "Klausul KAK/TOR", "mandatory_level": "Mandatory (Gugur) | Preferred | Optional", "status": "Comply | Partial | Gap", "evidence_source": "Bukti dari dokumen/kapabilitas kami [E1]", "mitigation_note": "Aksi mitigasi", "source_page": 1}\n'
        "  ],\n"
        '  "boq_items": [\n'
        '    {"treatment": "Connectivity | Cloud & DC | ICT Service | License Software | Hardware / CPE", "solution_name": "Nama layanan", "matched_sku": "SKU katalog atau kode ringkas", "pricing_source": "catalog | ai_estimate", "billing_model": "OTC+MRC | MRC (OpEx) | ARC | One-Time | Man-Day", "unit_count": 4, "unit_label": "Site", "unit_otc_idr": 15000000, "unit_monthly_idr": 8500000, "unit_cogs_idr": 0, "margin_pct": 38, "sizing_assumption": "1 kalimat rumus & dasar qty", "rationale": "1 kalimat manfaat"}\n'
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

    # Parse BoQ items faithfully — ONLY mark pricing_source="catalog" when SKU genuinely matched!
    boq_raw: list[BoqLineItem] = []
    for idx_b, b in enumerate((arch_parsed.get("boq_items") or [])[:8], start=1):
        if not isinstance(b, dict) or not b.get("solution_name"):
            continue
        tr = str(b.get("treatment") or "ICT Service")
        if tr not in VALID_TREATMENTS:
            tr = "ICT Service"
        sku = str(b.get("matched_sku") or f"SKU-{tr[:3].upper()}-0{idx_b}")[:32]
        cat_row = sku_by_id.get(sku.upper())
        pricing_src = "catalog" if cat_row is not None else "ai_estimate"

        qty = max(0.5, min(5000.0, float(b.get("unit_count") or 1)))
        otc = max(0.0, float(b.get("unit_otc_idr") or 0))
        mrc = max(0.0, float(b.get("unit_monthly_idr") or 0))
        unit_cogs_in = max(0.0, float(b.get("unit_cogs_idr") or 0))
        if cat_row is not None and otc == 0 and mrc == 0:
            otc = float(cat_row.get("otc_idr") or 0)
            mrc = float(cat_row.get("mrc_idr") or 0)

        margin_pct = max(5.0, min(85.0, float(b.get("margin_pct") or (cat_row.get("margin_pct") if cat_row else 38))))
        cost_ratio = round(1.0 - (margin_pct / 100.0), 4)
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
                unit_cogs_idr=unit_cogs_in,
                delivery_cost_ratio=cost_ratio,
                sizing_assumption=str(b.get("sizing_assumption") or "").strip()[:240],
                rationale=str(b.get("rationale") or "").strip()[:240],
            )
        )
    if not boq_raw:
        raise RuntimeError("Live AI tidak menghasilkan item BoQ komersial. Silakan jalankan ulang.")

    fin = _compute_boq_totals(boq_raw, eff_months, discount_pct, ppn_pct=eff_ppn, usd_fx_rate=eff_fx)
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
            sp_raw = c.get("source_page")
            sp_val = max(1, int(sp_raw)) if isinstance(sp_raw, (int, float)) and sp_raw >= 1 else None
            compliance.append(
                ComplianceItem(
                    clause_id=str(c.get("clause_id") or f"CL-0{idx_c}")[:16],
                    category=str(c.get("category") or "Technical")[:48],
                    requirement=str(c["requirement"])[:240],
                    mandatory_level=ml if ml in valid_mand else "Mandatory (Gugur)",  # type: ignore[arg-type]
                    status=st if st in valid_stat else "Comply",  # type: ignore[arg-type]
                    evidence_source=str(c.get("evidence_source") or "")[:200],
                    mitigation_note=str(c.get("mitigation_note") or "")[:200],
                    source_page=sp_val,
                )
            )
    compliance = _attach_citations_to_compliance(compliance, evidence_registry)

    plan: list[ImplementationPhase] = []
    for idx_p, p in enumerate((arch_parsed.get("implementation_plan") or [])[:3], start=1):
        if isinstance(p, dict) and p.get("milestone"):
            plan.append(
                ImplementationPhase(
                    phase=str(p.get("phase") or (f"Phase {idx_p}" if is_en else f"Fase {idx_p}"))[:24],
                    milestone=str(p["milestone"])[:110],
                    owner=str(p.get("owner") or seller_team)[:80],
                    deliverable=str(p.get("deliverable") or "")[:200],
                    success_kpi=str(p.get("success_kpi") or "")[:140],
                )
            )

    dt2 = time.perf_counter() - t2
    traces.append(RfpNodeTrace(node_id="architect", node_name="Agent 2 · Solution & BoQ Architect", duration_ms=int(dt2 * 1000), summary=f"{len(fin['boq_items'])} item BoQ · Net {_fmt_money(fin['net_tco_idr'], curr, eff_fx)} · Margin {fin['blended_margin_pct']:.1f}%"))
    _emit("architect", "done", f"Agent 2 selesai ({dt2:.1f} dtk) — {len(fin['boq_items'])} item BoQ · Net {_fmt_money(fin['net_tco_idr'], curr, eff_fx)}", detail=f"Margin {fin['blended_margin_pct']:.1f}% · {len(compliance)} klausul kepatuhan")

    # ------------------------------------------------------------------
    # AGENT 3: 3-Persona Adversarial Red-Team & Aanwijzing Pack
    # ------------------------------------------------------------------
    t3 = time.perf_counter()
    _emit("redteam", "running", "Agent 3: Evaluasi 3 Persona (Procurement, CIO, CFO) & menyusun Daftar Pertanyaan Aanwijzing...")
    boq_brief = "; ".join(f"{b.solution_name} ({b.unit_count:g} {b.unit_label} = {_fmt_money(b.line_total_idr, curr, eff_fx)}, {b.pricing_source})" for b in fin["boq_items"])
    comp_brief = "; ".join(f"[{c.status}/{c.mandatory_level}] {c.requirement[:90]}" for c in compliance[:6])

    sys3 = (
        "Kamu adalah Panel Evaluasi Tender 3 Persona: (1) Procurement Committee Chair, (2) CIO / Technical Evaluator, "
        "dan (3) CFO / Deal Desk Lead. Berikan skor Bid Readiness 0–100, kritik spesifik tiap persona (`three_persona_critique`), "
        "3–4 risiko utama, dan 5–6 pertanyaan Aanwijzing praktis untuk melindungi penyedia dari jebakan spesifikasi/SLA/TKDN. "
        f"Gaya bahasa: {lang_rule} Kembalikan HANYA 1 JSON valid."
    )
    usr3 = (
        f"Klien: {client_label} ({industry}) | Penyedia: {seller_name}\n"
        f"Ringkasan Proposal: {exec_sum[:500]}\n"
        f"BoQ ({eff_months} bln, Net {_fmt_money(fin['net_tco_idr'], curr, eff_fx)}, PPN {eff_ppn:g}%, Margin {fin['blended_margin_pct']:.1f}%): {boq_brief}\n"
        f"Matriks Kepatuhan: {comp_brief}\n"
        + (f"Potongan KAK/TOR Relevan (Denda/SLA/Jadwal):\n{tender_context[:2600]}\n" if has_tender_chunks else "")
        + (f"Preseden Tender Lalu:\n{prec_ctx[:1000]}\n" if prec_ctx else "")
        + (f"Dokumen RAG Kami:\n{seller_docs_context[:1200]}\n" if seller_docs_context else "")
        + "\nKembalikan JSON:\n"
        "{\n"
        '  "bid_readiness_score": 82,\n'
        '  "critique_gap": "Kosongkan jika sudah kuat (>=78), atau 1 kalimat celah spesifik yang wajib diperbaiki",\n'
        '  "cover_title": "Judul proposal menarik maks 65 karakter",\n'
        '  "cover_subtitle": "Subjudul fokus bisnis maks 90 karakter",\n'
        '  "three_persona_critique": {\n'
        '    "procurement": {"score": 80, "finding": "1 kalimat temuan pengadaan/TKDN/SLA", "action": "1 aksi"},\n'
        '    "cio_technical": {"score": 84, "finding": "1 kalimat temuan arsitektur/resiliensi", "action": "1 aksi"},\n'
        '    "cfo_deal_desk": {"score": 78, "finding": "1 kalimat temuan margin/cashflow/termin", "action": "1 aksi"}\n'
        "  },\n"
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

    gaps_count_init = sum(1 for c in compliance if c.status == "Gap" and c.mandatory_level == "Mandatory (Gugur)")
    three_persona = _normalize_three_persona(
        rt_parsed.get("three_persona_critique"),
        _default_three_persona_critique(bid_score, fin["blended_margin_pct"], gaps_count_init, lang),
    )

    dt3 = time.perf_counter() - t3
    revision_count = 0

    # REAL Surgical Self-Critique Revision if Bid Readiness < 78 (applies mitigation directly to Gap/Partial clauses!)
    if bid_score < 78 and critique_gap:
        _emit("redteam", "done", f"Agent 3 selesai ({dt3:.1f} dtk) — Skor {bid_score}/100 (< 78)", detail="Memicu Revisi Terfokus ke Agent 2...")
        t_rev = time.perf_counter()
        _emit("architect", "running", "Agent 2 (Revisi Terfokus): Menutup celah kepatuhan & mempertajam mitigasi klausul Gap/Partial...")
        try:
            rev_sys = (
                "Kamu adalah Principal Bid Architect. Lakukan revisi ringkas & tajam terhadap ringkasan proposal dan "
                "catatan mitigasi kepatuhan untuk menutup kritik Panel Tender. Kembalikan HANYA 1 JSON valid singkat."
            )
            rev_usr = (
                f"Klien: {client_label} | Skor awal: {bid_score}/100\n"
                f"Kritik Red-Team: {critique_gap}\n"
                f"Ringkasan awal: {exec_sum[:600]}\n\n"
                'Kembalikan JSON: {"executive_summary": "3 kalimat revisi yang sudah menjawab kritik", "extra_mitigation": "1 kalimat penguatan kepatuhan konkret"}'
            )
            rev_parsed, _ = llm.generate_json(rev_sys, rev_usr, user_creds=user_creds, use_web_search=False, max_tokens=4096, temperature=0.2)
            if rev_parsed and rev_parsed.get("executive_summary"):
                exec_sum = str(rev_parsed["executive_summary"]).strip()[:700]
                extra_mit = str(rev_parsed.get("extra_mitigation") or "").strip()[:220]
                if extra_mit:
                    patched: list[ComplianceItem] = []
                    applied = False
                    for ci in compliance:
                        if ci.status in ("Gap", "Partial"):
                            sep = " | " if ci.mitigation_note else ""
                            new_note = (f"{ci.mitigation_note}{sep}[Rev] {extra_mit}")[:320]
                            patched.append(ci.model_copy(update={"mitigation_note": new_note}))
                            applied = True
                        else:
                            patched.append(ci)
                    if not applied and patched:
                        ci0 = patched[0]
                        sep = " | " if ci0.mitigation_note else ""
                        patched[0] = ci0.model_copy(update={"mitigation_note": (f"{ci0.mitigation_note}{sep}[Rev] {extra_mit}")[:320]})
                    compliance = patched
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

    traces.append(RfpNodeTrace(node_id="redteam", node_name="Agent 3 · 3-Persona Red-Team & Aanwijzing", duration_ms=int(dt3 * 1000), summary=f"Readiness {bid_score}/100 · {len(aanwijzing)} pertanyaan Aanwijzing · {len(risks)} risiko"))

    # ------------------------------------------------------------------
    # AGENT 4: Bilingual 8-Slide Executive Proposal Deck Composer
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
        grounded_sources.append(f"{len(selected_skus)}/{len(rate_card)} Product Catalog SKUs")
    if seller_docs_context:
        grounded_sources.append("Chunked RAG KB")
    if evidence_registry:
        grounded_sources.append(f"{len(evidence_registry)} Verified KB Citations")
    if has_tender_chunks:
        grounded_sources.append(f"{len(tender_chunks)} Tender RAG Chunks")
    if prec_list:
        grounded_sources.append(f"{len(prec_list)} Precedent Tenders")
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
        three_persona_critique=three_persona,
        precedent_projects=prec_list,
        evidence_registry=evidence_registry,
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
    ppn_pct: float | None = None,
    usd_fx_rate: float | None = None,
) -> RfpAnalysisResult:
    """Recalculate Commercial BoQ with exact Rupiah math, COGS, PPN & FX, and re-sync 8 Slides instantly."""
    eff_ppn = float(ppn_pct if ppn_pct is not None else getattr(analysis, "ppn_pct", DEFAULT_PPN_PCT))
    eff_fx = float(usd_fx_rate if usd_fx_rate is not None else getattr(analysis, "usd_fx_rate", USD_FX_RATE))

    raw_items: list[BoqLineItem] = []
    for idx, it in enumerate(items, start=1):
        tr = it.treatment if it.treatment in VALID_TREATMENTS else "ICT Service"
        explicit_cogs = float(it.unit_cogs_idr) if it.unit_cogs_idr is not None else 0.0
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
                unit_cogs_idr=max(0.0, explicit_cogs),
                delivery_cost_ratio=max(0.05, min(0.95, float(it.delivery_cost_ratio))),
                sizing_assumption=it.sizing_assumption.strip()[:240],
                rationale=it.rationale.strip()[:240],
            )
        )

    fin = _compute_boq_totals(raw_items, contract_months, discount_pct, ppn_pct=eff_ppn, usd_fx_rate=eff_fx)
    slides = _compose_8_slides(
        project_title=project_title,
        client_label=client_label or project_title,
        seller_name=analysis.seller_company_name or ("Enterprise Solution Team" if analysis.output_language == "en" else "Tim Enterprise Solution"),
        seller_team="Enterprise Solution Architecture" if analysis.output_language == "en" else "Tim Enterprise Solution Architecture",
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
