"""Unit tests for Hybrid RAG Service Catalog Retriever across all 5 Commercial Treatments."""

import json
from pathlib import Path

from app.schemas.rfp import ServiceCatalogItem
from app.services.hybrid_rag import HybridCatalogRetriever

DATA_DIR = Path(__file__).resolve().parents[2] / "data"


def _catalog() -> list[ServiceCatalogItem]:
    raw = json.loads((DATA_DIR / "service_catalog.json").read_text(encoding="utf-8"))
    return [ServiceCatalogItem(**item) for item in raw]


def test_fintech_rfp_retrieves_sdwan_sovereign_cloud_and_security():
    rfp = (DATA_DIR / "sample_rfps" / "fintech_hybrid_cloud_rfp.md").read_text(encoding="utf-8")
    retriever = HybridCatalogRetriever(_catalog())
    citations = retriever.retrieve(rfp, top_k=4)

    ids = {c.service_id for c in citations}
    assert len(citations) == 4
    assert "CONN-SDWAN-01" in ids
    assert "CLD-SOV-01" in ids
    assert ("ICT-SOC-01" in ids or "LIC-ZTNA-01" in ids)

    sdwan = next(c for c in citations if c.service_id == "CONN-SDWAN-01")
    assert sdwan.recommended_quantity == 25


def test_mining_rfp_retrieves_private_5g_iot_and_gpu():
    rfp = (DATA_DIR / "sample_rfps" / "mining_private_5g_ai_rfp.md").read_text(encoding="utf-8")
    retriever = HybridCatalogRetriever(_catalog())
    citations = retriever.retrieve(rfp, top_k=4)

    ids = {c.service_id for c in citations}
    assert "CONN-5G-PRIV-02" in ids
    assert "HW-IOT-01" in ids
    assert "AI-GPU-01" in ids

    priv5g = next(c for c in citations if c.service_id == "CONN-5G-PRIV-02")
    assert priv5g.recommended_quantity == 2
    iot = next(c for c in citations if c.service_id == "HW-IOT-01")
    assert iot.recommended_quantity == 2
