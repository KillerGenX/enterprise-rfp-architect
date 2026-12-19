"""Tests for v4.0 Dynamic Multi-User Product Catalog, Treatments & Quotation/CSV Import."""

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_catalog_csv_import_and_quotation_text_extraction():
    headers = {"X-Workspace-User": "catalog-tester-1"}

    # 1. Import from CSV Pricelist
    csv_data = (
        "sku,name,treatment,billing_model,uom,qty,mrc_idr,otc_idr,arc_idr\n"
        "METRO-1G,Metro Ethernet 1 Gbps,Connectivity,OTC+MRC,Link/Bulan,2,18000000,15000000,0\n"
        "MS-E5,Microsoft 365 E5 License,License Software,ARC,User/Tahun,100,0,0,9200000\n"
    ).encode("utf-8")

    csv_res = client.post(
        "/api/v1/catalog/import",
        headers=headers,
        data={"auto_save": "true"},
        files=[("file", ("pricelist_2026.csv", csv_data, "text/csv"))],
    )
    assert csv_res.status_code == 200
    items = csv_res.json()
    assert len(items) == 2
    assert items[0]["treatment"] == "Connectivity"
    assert items[1]["treatment"] == "License Software"
    assert items[1]["billing_model"] == "ARC"

    # 2. Extract from pasted vendor quotation text
    quote_text = (
        "1. Dedicated Internet Astinet 500 Mbps - Rp 22.000.000 / link\n"
        "2. Jasa Migrasi Core Database (15 Man-Day) - Rp 12.000.000 / man-day\n"
        "3. Lisensi Software Firewall Fortinet Enterprise - Rp 85.000.000 / tahun\n"
    )
    q_res = client.post(
        "/api/v1/catalog/import",
        headers=headers,
        data={"pasted_text": quote_text, "auto_save": "false"},
    )
    assert q_res.status_code == 200
    q_items = q_res.json()
    assert len(q_items) == 3
    treatments = [it["treatment"] for it in q_items]
    assert "Connectivity" in treatments
    assert "ICT Service" in treatments
    assert "License Software" in treatments

    # Cleanup imported SKUs
    client.delete("/api/v1/catalog/METRO-1G", headers=headers)
    client.delete("/api/v1/catalog/MS-E5", headers=headers)
