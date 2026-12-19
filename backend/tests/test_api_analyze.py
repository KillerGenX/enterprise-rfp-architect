"""API integration tests for FastAPI Sprint 2 endpoints."""

from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)
DATA_DIR = Path(__file__).resolve().parents[2] / "data"


def test_health_catalog_and_samples_endpoints():
    health = client.get("/health")
    assert health.status_code == 200
    body = health.json()
    assert body["default_mode"] == "demo"
    assert body["catalog_services_count"] == 6
    assert body["sample_rfps_count"] == 2

    catalog = client.get("/api/v1/catalog")
    assert catalog.status_code == 200
    assert len(catalog.json()) == 6

    samples = client.get("/api/v1/samples")
    assert samples.status_code == 200
    assert len(samples.json()) == 2


def test_analyze_demo_mode_end_to_end_and_markdown_export():
    rfp_text = (DATA_DIR / "sample_rfps" / "fintech_hybrid_cloud_rfp.md").read_text(encoding="utf-8")
    resp = client.post(
        "/api/v1/analyze",
        json={"rfp_text": rfp_text, "mode": "demo", "top_k": 4, "discount_pct": 5.0},
    )
    assert resp.status_code == 200
    bp = resp.json()

    assert bp["mode_used"] == "demo"
    assert bp["provider_used"] == "demo-mock"
    assert bp["pii_report"]["pii_detected"] is True
    assert bp["pii_report"]["total_redactions"] >= 2
    assert len(bp["matched_services"]) == 4
    assert "flowchart LR" in bp["mermaid_architecture"]
    assert bp["tco_financials"]["budget_ceiling_usd"] == 750000.0
    assert len(bp["requirements"]) >= 3
    assert len(bp["risk_register"]) >= 3

    # Verify Markdown export endpoint accepts the blueprint cleanly
    md_resp = client.post("/api/v1/export/markdown", json=bp)
    assert md_resp.status_code == 200
    assert "```mermaid" in md_resp.text
    assert bp["blueprint_id"] in md_resp.text


def test_tco_simulate_and_invalid_sku_handling():
    ok = client.post(
        "/api/v1/tco/simulate",
        json={
            "items": [{"service_id": "AI-GPU-01", "quantity": 2}],
            "contract_months": 36,
            "discount_pct": 8.0,
            "estimated_annual_client_savings_usd": 300000.0,
        },
    )
    assert ok.status_code == 200
    assert ok.json()["net_three_year_tco_usd"] > 0

    bad = client.post(
        "/api/v1/tco/simulate",
        json={"items": [{"service_id": "NON-EXISTENT-SKU", "quantity": 1}]},
    )
    assert bad.status_code == 404


def test_live_mode_without_api_key_returns_clear_400():
    resp = client.post(
        "/api/v1/analyze",
        json={
            "rfp_text": "Enterprise needs managed SD-WAN and sovereign cloud DR for 10 branches.",
            "mode": "live",
            "llm_provider": "gemini",
            "api_key_override": "",
        },
    )
    assert resp.status_code == 400
    assert "GEMINI_API_KEY" in resp.json()["detail"]
