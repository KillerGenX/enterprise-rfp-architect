"""Markdown Proposal & Aanwijzing Pack Exporter (v5.0)."""

from __future__ import annotations

from app.schemas.rfp import ProjectRecord, RfpAnalysisResult
from app.services.rfp_pipeline import _duration_label, _fmt_money


def analysis_to_markdown(project: ProjectRecord, analysis: RfpAnalysisResult) -> str:
    curr = analysis.currency
    dur = _duration_label(analysis.contract_months, analysis.output_language)
    lines = [
        f"# Enterprise RFP Proposal — {project.title}",
        "",
        f"- **Klien:** {project.client_label or project.title}",
        f"- **Penyedia Solusi:** {analysis.seller_company_name}",
        f"- **Bid Readiness:** {analysis.bid_readiness_score}/100 ({analysis.bid_recommendation})",
        f"- **Net Contract Value ({dur}):** {_fmt_money(analysis.net_tco_idr, curr)} (Diskon {analysis.discount_pct}% · Gross Margin {analysis.blended_margin_pct:.1f}%)",
        "",
        "## 1. Ringkasan Eksekutif",
        analysis.executive_summary,
        "",
        "## 2. Matriks Kepatuhan (Mandatory / Gugur)",
        "| ID | Level | Status | Persyaratan | Bukti / Mitigasi |",
        "|---|---|---|---|---|",
    ]
    for c in analysis.compliance_matrix:
        lines.append(f"| {c.clause_id} | {c.mandatory_level} | **{c.status}** | {c.requirement} | {c.evidence_source or c.mitigation_note} |")

    lines += [
        "",
        "## 3. Arsitektur Solusi",
        analysis.architecture_overview,
        "",
        "```mermaid",
        analysis.mermaid_diagram,
        "```",
        "",
        f"## 4. Commercial BoQ ({dur})",
        "| SKU | Treatment | Solusi | Qty | OTC | MRC/bln | Total |",
        "|---|---|---|---:|---:|---:|---:|",
    ]
    for b in analysis.boq_items:
        lines.append(
            f"| {b.matched_sku} | {b.treatment} | {b.solution_name} | {b.unit_count:g} {b.unit_label} | "
            f"{_fmt_money(b.unit_otc_idr, curr)} | {_fmt_money(b.unit_monthly_idr, curr)} | {_fmt_money(b.line_total_idr, curr)} |"
        )

    lines += ["", "## 5. Daftar Pertanyaan Aanwijzing (Pre-Bid Clarification)"]
    for q in analysis.aanwijzing_questions:
        lines.append(f"- **[{q.q_id} · {q.severity}] {q.topic}:** {q.question_text} *(Asumsi: {q.default_assumption})*")

    return "\n".join(lines)
