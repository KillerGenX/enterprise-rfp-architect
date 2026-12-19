"""Unit tests for 3-Year Enterprise TCO, Gross Margin & Client ROI Financial Engine."""

import json
from pathlib import Path

from app.schemas.rfp import ServiceCatalogItem, ServiceSizingInput
from app.services.tco_engine import calculate_tco_model

DATA_DIR = Path(__file__).resolve().parents[2] / "data"


def _catalog_map() -> dict[str, ServiceCatalogItem]:
    raw = json.loads((DATA_DIR / "service_catalog.json").read_text(encoding="utf-8"))
    return {item["service_id"]: ServiceCatalogItem(**item) for item in raw}


def test_tco_math_discount_margin_and_budget_fit():
    catalog = _catalog_map()
    result = calculate_tco_model(
        catalog_by_id=catalog,
        sizing_items=[
            ServiceSizingInput(service_id="CLD-SOV-01", quantity=1),
            ServiceSizingInput(service_id="SEC-ZTA-01", quantity=2),
        ],
        contract_months=36,
        discount_pct=10.0,
        estimated_annual_client_savings_usd=240000.0,
        budget_ceiling_usd=350000.0,
    )

    # CAPEX: 12000 + (2 * 4500) = 21000
    # Monthly OPEX: 5200 + (2 * 1800) = 8800
    # Gross 36m TCO: 21000 + 8800 * 36 = 337800
    # Net (10% off): 304020
    assert result.total_capex_usd == 21000.0
    assert result.total_monthly_opex_usd == 8800.0
    assert result.gross_three_year_tco_usd == 337800.0
    assert result.discount_amount_usd == 33780.0
    assert result.net_three_year_tco_usd == 304020.0
    assert result.within_budget is True
    assert result.budget_variance_usd == 45980.0
    assert result.provider_gross_margin_pct > 30.0
    assert result.client_roi_pct > 100.0
    assert result.payback_months is not None and result.payback_months > 0
