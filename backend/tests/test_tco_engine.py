"""Unit tests for Treatment-Aware Multi-Currency (IDR & USD) TCO & Deal Desk P&L Engine."""

import json
from pathlib import Path

from app.schemas.rfp import ServiceCatalogItem, ServiceSizingInput
from app.services.tco_engine import calculate_tco_model, format_currency

DATA_DIR = Path(__file__).resolve().parents[2] / "data"


def _catalog_map() -> dict[str, ServiceCatalogItem]:
    raw = json.loads((DATA_DIR / "service_catalog.json").read_text(encoding="utf-8"))
    return {item["service_id"]: ServiceCatalogItem(**item) for item in raw}


def test_tco_separates_connectivity_cloud_ict_and_license_arc():
    catalog = _catalog_map()
    result = calculate_tco_model(
        catalog_by_id=catalog,
        sizing_items=[
            ServiceSizingInput(service_id="CONN-SDWAN-01", quantity=10),   # OTC+MRC Connectivity
            ServiceSizingInput(service_id="CLD-SOV-01", quantity=1),       # OTC+MRC Cloud & DC
            ServiceSizingInput(service_id="ICT-PRO-02", quantity=20),      # Man-Day ICT Service
            ServiceSizingInput(service_id="LIC-ZTNA-01", quantity=2),      # ARC License Software
        ],
        currency="IDR",
        output_language="id",
        contract_months=36,
        discount_pct=5.0,
        estimated_annual_client_savings=3_500_000_000.0,
        budget_ceiling=9_000_000_000.0,
    )

    treatments = {tb.treatment: tb for tb in result.treatment_breakdown}
    assert set(treatments.keys()) == {"Connectivity", "Cloud & DC", "ICT Service", "License Software"}
    # License Software reseller margin (~16%) is distinctly leaner than ICT Service (~55%)
    assert treatments["License Software"].gross_margin_pct < 20.0
    assert treatments["ICT Service"].gross_margin_pct > 50.0
    assert round(sum(tb.share_pct for tb in result.treatment_breakdown)) in (99, 100, 101)
    assert "Miliar" in format_currency(result.net_contract_tco, "IDR", compact=True)


def test_tco_math_usd_currency_still_supported():
    catalog = _catalog_map()
    result = calculate_tco_model(
        catalog_by_id=catalog,
        sizing_items=[
            ServiceSizingInput(service_id="CLD-SOV-01", quantity=1),
            ServiceSizingInput(service_id="ICT-SOC-01", quantity=2),
        ],
        currency="USD",
        output_language="en",
        contract_months=36,
        discount_pct=10.0,
        estimated_annual_client_savings=240_000.0,
        budget_ceiling=350_000.0,
    )
    assert result.total_capex == 21_000.0
    assert result.net_contract_tco > 0
    assert result.within_budget is True
