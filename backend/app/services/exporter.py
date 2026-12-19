"""Export SolutionBlueprintResponse into a clean, presentation-ready Markdown proposal."""

from __future__ import annotations

from app.schemas.rfp import SolutionBlueprintResponse


def blueprint_to_markdown(bp: SolutionBlueprintResponse) -> str:
    """Render a full Solution Blueprint as GitHub-flavored Markdown."""
    tco = bp.tco_financials
    lines: list[str] = [
        f"# Enterprise Solution Blueprint — {bp.client_label}",
        "",
        f"- **Blueprint ID:** `{bp.blueprint_id}`",
        f"- **Execution Mode:** `{bp.mode_used}` (`{bp.provider_used}`)",
        f"- **PII Guardrail:** {bp.pii_report.total_redactions} sensitive token(s) redacted prior to synthesis",
        "",
        "## 1. Executive Summary",
        bp.executive_summary,
        "",
        "## 2. Proposed System Architecture",
        "```mermaid",
        bp.mermaid_architecture,
        "```",
        "",
        "## 3. Grounded Service Catalog Mapping (Hybrid RAG)",
        "| Service ID | Service Name | Qty | Unit | SLA | RRF Score |",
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
            "## 4. Extracted Requirements & Compliance",
            f"**Compliance Frameworks:** {', '.join(bp.compliance_frameworks)}",
            "",
            "| ID | Domain | Priority | Requirement Summary |",
            "| :--- | :--- | :---: | :--- |",
        ]
    )
    for req in bp.requirements:
        lines.append(f"| `{req.req_id}` | {req.domain} | {req.priority} | {req.summary} |")

    lines.extend(
        [
            "",
            f"## 5. Commercial {tco.contract_months}-Month TCO, Margin & ROI Model",
            f"- **Total One-Time CAPEX:** USD {tco.total_capex_usd:,.2f}",
            f"- **Total Monthly OPEX:** USD {tco.total_monthly_opex_usd:,.2f}",
            f"- **Discount ({tco.discount_pct:.1f}%):** -USD {tco.discount_amount_usd:,.2f}",
            f"- **Net {tco.contract_months}-Month Client TCO:** **USD {tco.net_three_year_tco_usd:,.2f}**",
            f"- **Provider Gross Margin:** USD {tco.provider_gross_margin_usd:,.2f} ({tco.provider_gross_margin_pct:.1f}%)",
            f"- **Estimated Client 3-Year ROI:** {tco.client_roi_pct:.1f}% "
            f"(Payback: {tco.payback_months if tco.payback_months else 'N/A'} months)",
            "",
            "## 6. Architecture Decision Records (ADRs)",
        ]
    )
    for adr in bp.architecture_decisions:
        lines.append(f"- **{adr.adr_id} — {adr.title}:** {adr.decision} *(Trade-off: {adr.trade_off})*")

    lines.extend(["", "## 7. Risk Register"])
    for risk in bp.risk_register:
        lines.append(
            f"- **[{risk.severity}] {risk.risk_id} ({risk.category}):** {risk.description} "
            f"→ *Mitigation:* {risk.mitigation}"
        )

    lines.extend(["", "## 8. Recommended Client Discovery Questions"])
    for q in bp.discovery_questions:
        lines.append(f"- {q}")

    return "\n".join(lines) + "\n"
