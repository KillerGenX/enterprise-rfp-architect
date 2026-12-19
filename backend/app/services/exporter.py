"""Bilingual Markdown Exporter for SolutionBlueprintResponse."""

from __future__ import annotations

from app.schemas.rfp import SolutionBlueprintResponse
from app.services.tco_engine import format_currency


def blueprint_to_markdown(bp: SolutionBlueprintResponse) -> str:
    """Render a Solution Blueprint as clean GitHub-flavored Markdown (ID or EN)."""
    tco = bp.tco_financials
    c = tco.currency
    is_id = bp.output_language == "id"

    lines: list[str] = [
        f"# {'Blueprint Solusi Enterprise' if is_id else 'Enterprise Solution Blueprint'} — {bp.client_label}",
        "",
        f"- **Blueprint ID:** `{bp.blueprint_id}`",
        f"- **Mode:** `{bp.mode_used}` (`{bp.provider_used}`) | **Bahasa:** `{bp.output_language.upper()}` | **Mata Uang:** `{c}`",
        f"- **PII Guardrail:** {bp.pii_report.total_redactions} {'token sensitif disensor' if is_id else 'sensitive token(s) redacted'}",
        "",
        f"## 1. {'Ringkasan Eksekutif' if is_id else 'Executive Summary'}",
        bp.executive_summary,
        "",
        f"## 2. {'Arsitektur Solusi yang Diusulkan' if is_id else 'Proposed System Architecture'}",
        "```mermaid",
        bp.mermaid_architecture,
        "```",
        "",
        f"## 3. {'Pemetaan Katalog Layanan (Hybrid RAG)' if is_id else 'Grounded Service Catalog Mapping (Hybrid RAG)'}",
        "| Service ID | Layanan | Qty | Satuan | SLA | Skor RRF |" if is_id else "| Service ID | Service Name | Qty | Unit | SLA | RRF Score |",
        "| :--- | :--- | :---: | :--- | :---: | :---: |",
    ]
    for svc in bp.matched_services:
        lines.append(
            f"| `{svc.service_id}` | {svc.name} | {svc.recommended_quantity} | {svc.unit} | "
            f"{svc.sla_uptime_pct}% | {svc.hybrid_rrf_score:.4f} |"
        )

    lines.extend(
        [
            "",
            f"## 4. {'Kebutuhan & Kepatuhan Regulasi' if is_id else 'Extracted Requirements & Compliance'}",
            f"**{'Standar Kepatuhan' if is_id else 'Compliance Frameworks'}:** {', '.join(bp.compliance_frameworks)}",
            "",
            "| ID | Domain | Prioritas | Ringkasan Kebutuhan |" if is_id else "| ID | Domain | Priority | Requirement Summary |",
            "| :--- | :--- | :---: | :--- |",
        ]
    )
    for req in bp.requirements:
        lines.append(f"| `{req.req_id}` | {req.domain} | {req.priority} | {req.summary} |")

    lines.extend(
        [
            "",
            f"## 5. {'Simulasi Komersial TCO, Margin & ROI' if is_id else 'Commercial TCO, Margin & ROI Model'} ({tco.contract_months} {'Bulan' if is_id else 'Months'})",
            f"- **Total CAPEX Awal:** {format_currency(tco.total_capex, c)}",
            f"- **Total OPEX Bulanan:** {format_currency(tco.total_monthly_opex, c)}",
            f"- **Diskon Komersial ({tco.discount_pct:.1f}%):** -{format_currency(tco.discount_amount, c)}",
            f"- **Net TCO ({tco.contract_months} {'Bulan' if is_id else 'Months'}):** **{format_currency(tco.net_contract_tco, c)}**",
            f"- **Provider Gross Margin:** {format_currency(tco.provider_gross_margin, c)} ({tco.provider_gross_margin_pct:.1f}%)",
            f"- **Estimasi ROI Klien:** {tco.client_roi_pct:.1f}% "
            f"(Payback: {tco.payback_months if tco.payback_months else 'N/A'} {'bulan' if is_id else 'months'})",
            "",
            f"## 6. {'Keputusan Arsitektur (ADR)' if is_id else 'Architecture Decision Records (ADRs)'}",
        ]
    )
    for adr in bp.architecture_decisions:
        lines.append(f"- **{adr.adr_id} — {adr.title}:** {adr.decision} *(Trade-off: {adr.trade_off})*")

    lines.extend(["", f"## 7. {'Matriks Risiko & Mitigasi' if is_id else 'Risk Register'}"])
    for risk in bp.risk_register:
        lines.append(
            f"- **[{risk.severity}] {risk.risk_id} ({risk.category}):** {risk.description} "
            f"→ *{'Mitigasi' if is_id else 'Mitigation'}:* {risk.mitigation}"
        )

    lines.extend(["", f"## 8. {'Pertanyaan Discovery Klien' if is_id else 'Client Discovery Questions'}"])
    for q in bp.discovery_questions:
        lines.append(f"- {q}")

    return "\n".join(lines) + "\n"
