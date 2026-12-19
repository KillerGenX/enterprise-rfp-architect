"""Treatment-Aware Multi-Currency (IDR & USD) 3-Year Enterprise TCO, Deal Desk P&L & Client ROI Engine.

Accurately distinguishes commercial treatments:
- Connectivity / Cloud & DC / Managed ICT: OTC + (MRC * Contract Months)
- License Software (ARC): Annual Subscription * ceil(Contract Months / 12) (reseller margin ~12-18%)
- Professional Services / Hardware (Man-Day / One-Time): One-Time Fee * Quantity
"""

from __future__ import annotations

import math
from collections import defaultdict

from app.schemas.rfp import (
    CurrencyCode,
    LineItemFinancials,
    OutputLanguage,
    ProductTreatment,
    ServiceCatalogItem,
    ServiceSizingInput,
    TCOBreakdown,
    TreatmentSummary,
)


def format_currency(amount: float, currency: CurrencyCode = "IDR", compact: bool = False) -> str:
    if currency == "IDR":
        sign = "-" if amount < 0 else ""
        abs_val = abs(amount)
        if compact:
            if abs_val >= 1_000_000_000:
                return f"{sign}Rp {abs_val / 1_000_000_000:,.2f} Miliar".replace(",", "_").replace(".", ",").replace("_", ".")
            if abs_val >= 1_000_000:
                return f"{sign}Rp {abs_val / 1_000_000:,.1f} Juta".replace(",", "_").replace(".", ",").replace("_", ".")
        formatted = f"{abs_val:,.0f}".replace(",", ".")
        return f"{sign}Rp {formatted}"
    sign = "-" if amount < 0 else ""
    return f"{sign}USD {abs(amount):,.0f}"


def calculate_tco_model(
    catalog_by_id: dict[str, ServiceCatalogItem],
    sizing_items: list[ServiceSizingInput],
    currency: CurrencyCode = "IDR",
    output_language: OutputLanguage = "id",
    usd_to_idr_rate: float = 16000.0,
    contract_months: int = 36,
    discount_pct: float = 5.0,
    estimated_annual_client_savings: float = 4_500_000_000.0,
    budget_ceiling: float | None = None,
) -> TCOBreakdown:
    """Compute itemized CAPEX/MRC/ARC/Man-Day financials, Treatment P&L, Blended Margin %, and ROI."""
    line_items: list[LineItemFinancials] = []
    years_factor = contract_months / 12.0
    contract_years = max(1, math.ceil(contract_months / 12.0))

    total_capex = 0.0
    total_monthly_opex = 0.0
    total_annual_license = 0.0
    total_provider_cost = 0.0

    # Per-treatment P&L accumulators
    treat_acc: dict[ProductTreatment, dict[str, float]] = defaultdict(
        lambda: {"count": 0, "tco": 0.0, "cost": 0.0}
    )

    for sizing in sizing_items:
        sku = catalog_by_id.get(sizing.service_id)
        if not sku:
            continue

        qty = sizing.quantity
        unit_capex = sku.capex_for(currency, usd_to_idr_rate)
        unit_mrc = sku.monthly_opex_for(currency, usd_to_idr_rate)
        unit_arc = sku.annual_price_for(currency, usd_to_idr_rate)

        if sku.billing_model == "ARC":
            capex = 0.0
            annual_opex = unit_arc * qty
            monthly_opex = annual_opex / 12.0
            contract_tco = annual_opex * contract_years
            total_annual_license += annual_opex
        elif sku.billing_model in ("One-Time", "Man-Day"):
            capex = unit_capex * qty
            monthly_opex = 0.0
            annual_opex = 0.0
            contract_tco = capex
        else:
            # Standard OTC + MRC (Connectivity, Cloud & DC, Managed SOC, IoT Bundle)
            capex = unit_capex * qty
            monthly_opex = unit_mrc * qty
            annual_opex = monthly_opex * 12.0
            contract_tco = capex + (monthly_opex * contract_months)

        delivery_cost = contract_tco * sku.delivery_cost_ratio
        margin_val = contract_tco - delivery_cost
        margin_pct = (margin_val / contract_tco * 100.0) if contract_tco > 0 else 0.0

        total_capex += capex
        total_monthly_opex += monthly_opex
        total_provider_cost += delivery_cost

        treat_acc[sku.treatment]["count"] += 1
        treat_acc[sku.treatment]["tco"] += contract_tco
        treat_acc[sku.treatment]["cost"] += delivery_cost

        line_items.append(
            LineItemFinancials(
                service_id=sku.service_id,
                name=sku.localized_name(output_language),
                category=sku.localized_category(output_language),
                treatment=sku.treatment,
                billing_model=sku.billing_model,
                unit=sku.localized_unit(output_language),
                quantity=qty,
                one_time_capex=round(capex, 2),
                monthly_opex=round(monthly_opex, 2),
                annual_opex=round(annual_opex, 2),
                contract_tco=round(contract_tco, 2),
                contract_delivery_cost=round(delivery_cost, 2),
                gross_margin=round(margin_val, 2),
                gross_margin_pct=round(margin_pct, 2),
            )
        )

    gross_tco = sum(li.contract_tco for li in line_items)
    discount_amount = gross_tco * (discount_pct / 100.0)
    net_tco = max(0.0, gross_tco - discount_amount)

    discount_multiplier = 1.0 - (discount_pct / 100.0)
    recurring_mrc_only = total_monthly_opex - (total_annual_license / 12.0)

    year_1 = (total_capex + recurring_mrc_only * min(12, contract_months) + total_annual_license) * discount_multiplier
    year_2 = (
        recurring_mrc_only * max(0, min(12, contract_months - 12))
        + (total_annual_license if contract_years >= 2 else 0.0)
    ) * discount_multiplier
    year_3 = (
        recurring_mrc_only * max(0, min(12, contract_months - 24))
        + (total_annual_license if contract_years >= 3 else 0.0)
    ) * discount_multiplier

    provider_gross_margin = net_tco - total_provider_cost
    provider_gross_margin_pct = (provider_gross_margin / net_tco) * 100.0 if net_tco > 0 else 0.0

    # Treatment P&L Summary Breakdown
    treatment_breakdown: list[TreatmentSummary] = []
    for t_name, stats in sorted(treat_acc.items(), key=lambda kv: kv[1]["tco"], reverse=True):
        t_tco = stats["tco"]
        t_cost = stats["cost"]
        t_margin = t_tco - t_cost
        treatment_breakdown.append(
            TreatmentSummary(
                treatment=t_name,
                item_count=int(stats["count"]),
                gross_tco=round(t_tco, 2),
                delivery_cost=round(t_cost, 2),
                gross_margin=round(t_margin, 2),
                gross_margin_pct=round((t_margin / t_tco * 100.0) if t_tco > 0 else 0.0, 2),
                share_pct=round((t_tco / gross_tco * 100.0) if gross_tco > 0 else 0.0, 1),
            )
        )

    total_client_savings = estimated_annual_client_savings * years_factor
    net_benefit = total_client_savings - net_tco
    client_roi_pct = (net_benefit / net_tco * 100.0) if net_tco > 0 else 0.0

    monthly_gross_savings = estimated_annual_client_savings / 12.0
    net_monthly_opex = total_monthly_opex * discount_multiplier
    net_monthly_cash_gain = monthly_gross_savings - net_monthly_opex
    discounted_capex = total_capex * discount_multiplier

    payback_months: float | None = None
    if net_monthly_cash_gain > 0 and discounted_capex > 0:
        payback_months = round(discounted_capex / net_monthly_cash_gain, 1)
    elif net_monthly_cash_gain > 0 and discounted_capex == 0:
        payback_months = 1.0
    elif total_client_savings > net_tco and monthly_gross_savings > 0:
        payback_months = round(net_tco / monthly_gross_savings, 1)

    within_budget: bool | None = None
    budget_variance: float | None = None
    if budget_ceiling is not None:
        budget_variance = round(budget_ceiling - net_tco, 2)
        within_budget = net_tco <= budget_ceiling

    return TCOBreakdown(
        currency=currency,
        usd_to_idr_rate=usd_to_idr_rate,
        contract_months=contract_months,
        discount_pct=round(discount_pct, 2),
        line_items=line_items,
        treatment_breakdown=treatment_breakdown,
        total_capex=round(total_capex, 2),
        total_monthly_opex=round(total_monthly_opex, 2),
        year_1_cost=round(year_1, 2),
        year_2_cost=round(year_2, 2),
        year_3_cost=round(year_3, 2),
        gross_contract_tco=round(gross_tco, 2),
        discount_amount=round(discount_amount, 2),
        net_contract_tco=round(net_tco, 2),
        provider_contract_cost=round(total_provider_cost, 2),
        provider_gross_margin=round(provider_gross_margin, 2),
        provider_gross_margin_pct=round(provider_gross_margin_pct, 2),
        estimated_annual_client_savings=round(estimated_annual_client_savings, 2),
        contract_client_net_benefit=round(net_benefit, 2),
        client_roi_pct=round(client_roi_pct, 2),
        payback_months=payback_months,
        budget_ceiling=round(budget_ceiling, 2) if budget_ceiling is not None else None,
        within_budget=within_budget,
        budget_variance=budget_variance,
    )
