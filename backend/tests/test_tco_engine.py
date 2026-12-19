"""Unit tests for Multi-Currency (IDR & USD) 3-Year Enterprise TCO, Margin & ROI Engine."""

import json
from pathlib import Path

from app.schemas.rfp import ServiceCatalogItem, ServiceSizingInput
from app.services.tco_engine import calculate_tco_model, format_currency

DATA_DIR = Path(__file__).resolve().parents[2] / "data"


def _catalog_map() -> dict[str, ServiceCatalogItem]:
    raw = json.loads((DATA_DIR / "service_catalog.json").read_text(encoding="utf-8"))
    return {item["service_id"]: ServiceCatalogItem(**item) for item in raw}


def test_tco_math_idr_currency_and_budget_fit():
    catalog = _catalog_map()
    result = calculate_tco_model(
        catalog_by_id=catalog,
        sizing_items=[
            ServiceSizingInput(service_id="CLD-SOV-01", quantity=1),
            ServiceSizingInput(service_id="SEC-ZTA-01", quantity=2),
        ],
        currency="IDR",
        output_language="id",
        contract_months=36,
        discount_pct=10.0,
        estimated_annual_client_savings=3_500_000_000.0,
        budget_ceiling=6_000_000_000.0,
    )

    assert result.currency == "IDR"
    # CAPEX: 192M + 2*72M = 336M
    assert result.total_capex == 336_000_000.0
    # Monthly OPEX: 83M + 2*28.8M = 140.6M
    assert result.total_monthly_opex == 140_600_000.0
    assert result.within_budget is True
    assert result.provider_gross_margin_pct > 30.0
    assert result.client_roi_pct > 50.0
    assert "Miliar" in format_currency(result.net_contract_tco, "IDR", compact=True)


def test_tco_math_usd_currency_still_supported():
    catalog = _catalog_map()
    result = calculate_tco_model(
        catalog_by_id=catalog,
        sizing_items=[
            ServiceSizingInput(service_id="CLD-SOV-01", quantity=1),
            ServiceSizingInput(service_id="SEC-ZTA-01", quantity=2),
        ],
        currency="USD",
        output_language="en",
        contract_months=36,
        discount_pct=10.0,
        estimated_annual_client_savings=240_000.0,
        budget_ceiling=350_000.0,
    )

    assert result.total_capex == 21_000.0
    assert result.total_monthly_opex == 8_800.0
    assert result.net_contract_tco == 304_020.0
    assert result.within_budget is True
