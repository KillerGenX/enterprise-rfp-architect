"""3-Year Enterprise TCO, Gross Margin & Client ROI Payback Financial Engine."""

from __future__ import annotations

from app.schemas.rfp import (
    LineItemFinancials,
    ServiceCatalogItem,
    ServiceSizingInput,
    TCOBreakdown,
)


def calculate_tco_model(
    catalog_by_id: dict[str, ServiceCatalogItem],
    sizing_items: list[ServiceSizingInput],
    contract_months: int = 36,
    discount_pct: float = 5.0,
    estimated_annual_client_savings_usd: float = 280000.0,
    budget_ceiling_usd: float | None = None,
) -> TCOBreakdown:
    """Compute itemized CAPEX/OPEX, 3-Year TCO, Provider Margin %, and Client ROI."""
    line_items: list[LineItemFinancials] = []
    years_factor = contract_months / 12.0

    total_capex = 0.0
    total_monthly_opex = 0.0
    total_provider_cost = 0.0

    for sizing in sizing_items:
        sku = catalog_by_id.get(sizing.service_id)
        if not sku:
            continue

        qty = sizing.quantity
        capex = sku.one_time_capex_usd * qty
        monthly_opex = sku.monthly_opex_usd * qty
        annual_opex = monthly_opex * 12.0
        contract_tco = capex + (monthly_opex * contract_months)
        delivery_cost = contract_tco * sku.delivery_cost_ratio
        margin_usd = contract_tco - delivery_cost
        margin_pct = (margin_usd / contract_tco * 100.0) if contract_tco > 0 else 0.0

        total_capex += capex
        total_monthly_opex += monthly_opex
        total_provider_cost += delivery_cost

        line_items.append(
            LineItemFinancials(
                service_id=sku.service_id,
                name=sku.name,
                category=sku.category,
                unit=sku.unit,
                quantity=qty,
                one_time_capex_usd=round(capex, 2),
                monthly_opex_usd=round(monthly_opex, 2),
                annual_opex_usd=round(annual_opex, 2),
                three_year_tco_usd=round(contract_tco, 2),
                three_year_delivery_cost_usd=round(delivery_cost, 2),
                gross_margin_usd=round(margin_usd, 2),
                gross_margin_pct=round(margin_pct, 2),
            )
        )

    gross_tco = total_capex + (total_monthly_opex * contract_months)
    discount_amount = gross_tco * (discount_pct / 100.0)
    net_tco = max(0.0, gross_tco - discount_amount)

    # Apply discount proportionally across yearly cashflows for client view
    discount_multiplier = 1.0 - (discount_pct / 100.0)
    year_1 = (total_capex + total_monthly_opex * min(12, contract_months)) * discount_multiplier
    year_2 = (total_monthly_opex * max(0, min(12, contract_months - 12))) * discount_multiplier
    year_3 = (total_monthly_opex * max(0, min(12, contract_months - 24))) * discount_multiplier

    provider_gross_margin_usd = net_tco - total_provider_cost
    provider_gross_margin_pct = (
        (provider_gross_margin_usd / net_tco) * 100.0 if net_tco > 0 else 0.0
    )

    total_client_savings = estimated_annual_client_savings_usd * years_factor
    net_benefit = total_client_savings - net_tco
    client_roi_pct = (net_benefit / net_tco * 100.0) if net_tco > 0 else 0.0

    # Payback period (months) based on net monthly savings above recurring OPEX
    monthly_gross_savings = estimated_annual_client_savings_usd / 12.0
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
    if budget_ceiling_usd is not None:
        budget_variance = round(budget_ceiling_usd - net_tco, 2)
        within_budget = net_tco <= budget_ceiling_usd

    return TCOBreakdown(
        contract_months=contract_months,
        discount_pct=round(discount_pct, 2),
        line_items=line_items,
        total_capex_usd=round(total_capex, 2),
        total_monthly_opex_usd=round(total_monthly_opex, 2),
        year_1_cost_usd=round(year_1, 2),
        year_2_cost_usd=round(year_2, 2),
        year_3_cost_usd=round(year_3, 2),
        gross_three_year_tco_usd=round(gross_tco, 2),
        discount_amount_usd=round(discount_amount, 2),
        net_three_year_tco_usd=round(net_tco, 2),
        provider_three_year_cost_usd=round(total_provider_cost, 2),
        provider_gross_margin_usd=round(provider_gross_margin_usd, 2),
        provider_gross_margin_pct=round(provider_gross_margin_pct, 2),
        estimated_annual_client_savings_usd=round(estimated_annual_client_savings_usd, 2),
        three_year_client_net_benefit_usd=round(net_benefit, 2),
        client_roi_pct=round(client_roi_pct, 2),
        payback_months=payback_months,
        budget_ceiling_usd=round(budget_ceiling_usd, 2) if budget_ceiling_usd is not None else None,
        within_budget=within_budget,
        budget_variance_usd=budget_variance,
    )
