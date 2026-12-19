"""Unit & API integration tests for v3.0 Persistent Per-Project History & Multi-User Isolation."""

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_demo_user_receives_seeded_indonesian_projects():
    res = client.get("/api/v1/projects")
    assert res.status_code == 200
    items = res.json()
    assert len(items) >= 3
    ids = {p["id"] for p in items}
    assert "PRJ-DEMO-BANK" in ids


def test_per_user_project_crud_and_strict_isolation():
    headers_a = {"X-Workspace-User": "sa-user-one"}
    headers_b = {"X-Workspace-User": "sa-user-two"}

    # User A creates a new KAK project
    created = client.post(
        "/api/v1/projects",
        headers=headers_a,
        json={
            "title": "KAK Transformasi Cloud BUMN Energi",
            "client_label": "PT Energi Nusantara",
            "input_type": "kak",
            "output_language": "id",
            "currency": "IDR",
            "brief_text": "Kebutuhan Sovereign Hybrid Cloud & SD-WAN untuk 20 cabang, pagu Rp 10 Miliar.",
        },
    )
    assert created.status_code == 200
    pid = created.json()["id"]

    # User B cannot access or delete User A's project
    assert client.get(f"/api/v1/projects/{pid}", headers=headers_b).status_code == 404
    assert client.delete(f"/api/v1/projects/{pid}", headers=headers_b).status_code == 404

    # User A analyzes & persists blueprint into the project
    bp = client.post(
        "/api/v1/analyze",
        headers=headers_a,
        json={
            "rfp_text": created.json()["brief_text"],
            "mode": "demo",
            "output_language": "id",
            "currency": "IDR",
        },
    ).json()

    patched = client.patch(
        f"/api/v1/projects/{pid}",
        headers=headers_a,
        json={"blueprint": bp},
    )
    assert patched.status_code == 200
    assert patched.json()["net_tco"] == bp["tco_financials"]["net_contract_tco"]
    assert patched.json()["blueprint"]["blueprint_id"] == bp["blueprint_id"]

    # Cleanup
    assert client.delete(f"/api/v1/projects/{pid}", headers=headers_a).status_code == 200
