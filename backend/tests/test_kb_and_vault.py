"""Unit & integration tests for V2.2 Dynamic Multi-User RAG Studio & V2.3 Encrypted BYOK Vault."""

import sqlite3

from fastapi.testclient import TestClient

from app.main import app, cred_vault, kb_store

client = TestClient(app)


def test_encrypted_byok_vault_masks_secrets_and_isolates_users():
    # Anonymous user cannot save BYOK keys
    anon_res = client.put("/api/v1/credentials", json={"gemini_api_key": "AIzaSecret12345678"})
    assert anon_res.status_code == 401

    # User A saves a Gemini key
    headers_a = {"X-Workspace-User": "architect-alice"}
    headers_b = {"X-Workspace-User": "architect-bob"}

    save_a = client.put(
        "/api/v1/credentials",
        headers=headers_a,
        json={
            "default_provider": "gemini",
            "embedding_mode": "local_free",
            "gemini_api_key": "AIzaSyExampleSecretKey9988",
            "openai_base_url": "https://api.custom-sovereign.local/v1",
        },
    )
    assert save_a.status_code == 200
    body_a = save_a.json()
    assert body_a["has_gemini_key"] is True
    assert "ExampleSecret" not in body_a["gemini_key_masked"]
    assert body_a["gemini_key_masked"].startswith("AIza")
    assert body_a["gemini_key_masked"].endswith("9988")

    # Verify DB stores ciphertext, NOT plaintext!
    conn = sqlite3.connect(str(cred_vault.db_path))
    raw_blob = conn.execute(
        "SELECT encrypted_blob FROM user_credentials WHERE user_id = ?", ("architect-alice",)
    ).fetchone()[0]
    conn.close()
    assert "AIzaSyExampleSecretKey9988" not in raw_blob

    # User B cannot see User A's credentials
    get_b = client.get("/api/v1/credentials", headers=headers_b)
    assert get_b.status_code == 200
    assert get_b.json()["has_gemini_key"] is False

    # Cleanup
    client.delete("/api/v1/credentials", headers=headers_a)


def test_dynamic_kb_upload_hit_test_isolation_and_blueprint_citation():
    headers_a = {"X-Workspace-User": "kb-user-alpha"}
    headers_b = {"X-Workspace-User": "kb-user-beta"}

    custom_doc = (
        "# Standar Arsitektur Sovereign AI 2026\n"
        "Untuk perbankan nasional wajib memakai Sovereign Hybrid Cloud Tier-III di Jakarta "
        "dan klaster GPU H100 lokal dengan SLA 99,99% serta kepatuhan PP 71/2019 dan OJK."
    ).encode("utf-8")

    up = client.post(
        "/api/v1/kb/documents",
        headers=headers_a,
        data={"embedding_mode": "local_free"},
        files=[("file", ("playbook_sovereign_ai_2026.md", custom_doc, "text/markdown"))],
    )
    assert up.status_code == 200
    doc = up.json()
    assert doc["filename"] == "playbook_sovereign_ai_2026.md"
    assert doc["chunk_count"] >= 1
    assert doc["embedding_mode"] == "local_free"

    # User Alpha gets hit test results from their uploaded doc
    hits_a = client.post(
        "/api/v1/kb/search",
        headers=headers_a,
        json={"query": "Sovereign Hybrid Cloud Tier-III Jakarta OJK GPU", "top_k": 3},
    )
    assert hits_a.status_code == 200
    assert len(hits_a.json()) >= 1
    assert hits_a.json()[0]["filename"] == "playbook_sovereign_ai_2026.md"

    # User Beta is strictly isolated and sees ZERO chunks from User Alpha
    hits_b = client.post(
        "/api/v1/kb/search",
        headers=headers_b,
        json={"query": "Sovereign Hybrid Cloud Tier-III Jakarta OJK GPU", "top_k": 3},
    )
    assert hits_b.status_code == 200
    assert len(hits_b.json()) == 0

    # End-to-end analyze automatically cites User Alpha's custom uploaded KB doc!
    analyze = client.post(
        "/api/v1/analyze",
        headers=headers_a,
        json={
            "rfp_text": "Bank nasional membutuhkan Sovereign Hybrid Cloud Tier-III di Jakarta sesuai OJK dan Private GPU AI.",
            "mode": "demo",
            "output_language": "id",
            "currency": "IDR",
        },
    )
    assert analyze.status_code == 200
    kb_cits = analyze.json()["kb_citations"]
    assert any(c["filename"] == "playbook_sovereign_ai_2026.md" for c in kb_cits)

    # Cleanup
    del_res = client.delete(f"/api/v1/kb/documents/{doc['doc_id']}", headers=headers_a)
    assert del_res.status_code == 200
