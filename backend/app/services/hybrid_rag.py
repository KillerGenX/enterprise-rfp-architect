"""Hybrid RAG Retriever (BM25 + Semantic Cosine RRF) with Bilingual Indonesian/English Support."""

from __future__ import annotations

import math
import re
from collections import Counter
from dataclasses import dataclass

from app.schemas.rfp import CatalogCitation, OutputLanguage, ServiceCatalogItem

STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "into", "across", "their",
    "have", "will", "must", "need", "needs", "client", "business", "enterprise",
    "yang", "dan", "untuk", "dengan", "dari", "pada", "dalam", "agar", "serta",
    "atau", "adalah", "tidak", "bisa", "akan", "kami", "perusahaan", "solusi",
    "juga", "kalau", "bikin", "masih", "pakai", "lebih", "saat", "baru",
}

DOMAIN_SYNONYMS: dict[str, list[str]] = {
    "bank": ["fintech", "perbankan", "data residency", "disaster recovery", "ojk"],
    "perbankan": ["bank", "fintech", "sovereign cloud", "ojk", "pp 71"],
    "mpls": ["sd-wan", "wan", "branch", "cabang", "connectivity", "failover"],
    "cabang": ["sd-wan", "multi-site", "branch", "konektivitas", "failover"],
    "gerai": ["sd-wan", "cabang", "multi-site", "branch", "konektivitas"],
    "gudang": ["sd-wan", "iot", "cabang", "konektivitas"],
    "branch": ["sd-wan", "multi-site", "wan", "connectivity"],
    "branches": ["sd-wan", "multi-site", "wan", "connectivity"],
    "dr": ["disaster recovery", "drc", "rpo", "rto", "sovereign cloud"],
    "drc": ["disaster recovery", "rpo", "rto", "sovereign cloud"],
    "rto": ["disaster recovery", "sovereign cloud", "rpo", "failover"],
    "rpo": ["disaster recovery", "sovereign cloud", "rto", "replication"],
    "ztna": ["zero trust", "sase", "soc", "cybersecurity", "keamanan"],
    "soc": ["siem", "security", "zero trust", "keamanan", "uu pdp"],
    "pdp": ["uu pdp", "zero trust", "soc", "keamanan", "compliance"],
    "vpn": ["zero trust", "ztna", "sase", "keamanan", "soc"],
    "llm": ["gpu", "sovereign ai", "rag", "private ai", "genai"],
    "ai": ["gpu", "llm", "sovereign ai", "rag", "private ai"],
    "gpu": ["ai", "llm", "sovereign ai", "inference", "computer vision"],
    "5g": ["private 5g", "edge", "low latency", "tambang", "mining"],
    "tambang": ["private 5g", "mining", "iot", "telemetri", "alat berat"],
    "mining": ["private 5g", "iot", "telemetry", "remote site", "fleet"],
    "pabrik": ["manufacturing", "private 5g", "iot", "edge"],
    "sensor": ["iot", "telemetry", "telemetri", "edge gateway", "predictive maintenance"],
    "armada": ["iot", "fleet", "telemetri", "sensor"],
    "predictive": ["iot", "telemetry", "ai", "gpu"],
}


def _tokenize(text: str) -> list[str]:
    raw_tokens = re.findall(r"[a-z0-9]+(?:-[a-z0-9]+)?", text.lower())
    return [tok for tok in raw_tokens if len(tok) > 1 and tok not in STOPWORDS]


def _expand_query_tokens(tokens: list[str]) -> list[str]:
    expanded = list(tokens)
    for tok in tokens:
        if tok in DOMAIN_SYNONYMS:
            for phrase in DOMAIN_SYNONYMS[tok]:
                expanded.extend(_tokenize(phrase))
    return expanded


def _char_ngrams(text: str, n: int = 3) -> Counter[str]:
    cleaned = re.sub(r"[^a-z0-9 ]+", " ", text.lower())
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if len(cleaned) < n:
        return Counter([cleaned]) if cleaned else Counter()
    return Counter(cleaned[i : i + n] for i in range(len(cleaned) - n + 1))


def _cosine_similarity(vec_a: Counter[str], vec_b: Counter[str]) -> float:
    if not vec_a or not vec_b:
        return 0.0
    common = set(vec_a.keys()) & set(vec_b.keys())
    dot = sum(vec_a[k] * vec_b[k] for k in common)
    norm_a = math.sqrt(sum(v * v for v in vec_a.values()))
    norm_b = math.sqrt(sum(v * v for v in vec_b.values()))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return dot / (norm_a * norm_b)


@dataclass
class _IndexedDocument:
    item: ServiceCatalogItem
    tokens: list[str]
    token_counts: Counter[str]
    semantic_vector: Counter[str]


class HybridCatalogRetriever:
    """In-memory Hybrid RAG engine (BM25 + Semantic Vector Cosine + RRF)."""

    def __init__(self, catalog: list[ServiceCatalogItem], k1: float = 1.5, b: float = 0.75) -> None:
        self.k1 = k1
        self.b = b
        self.docs: list[_IndexedDocument] = []
        self.df: Counter[str] = Counter()

        for item in catalog:
            searchable = " ".join(
                [
                    item.service_id,
                    item.name,
                    item.name_id,
                    item.category,
                    item.category_id,
                    item.description,
                    item.description_id,
                    " ".join(item.compliance),
                    " ".join(item.keywords),
                    " ".join(item.keywords),
                ]
            )
            tokens = _tokenize(searchable)
            counts = Counter(tokens)
            for unique_tok in counts.keys():
                self.df[unique_tok] += 1

            sem_vec: Counter[str] = Counter(tokens)
            sem_vec.update({f"c3:{g}": c * 0.25 for g, c in _char_ngrams(searchable, 3).items()})

            self.docs.append(
                _IndexedDocument(
                    item=item,
                    tokens=tokens,
                    token_counts=counts,
                    semantic_vector=sem_vec,
                )
            )

        self.num_docs = len(self.docs)
        self.avg_dl = (
            sum(len(d.tokens) for d in self.docs) / self.num_docs if self.num_docs else 1.0
        )

    def _bm25_score(self, query_tokens: list[str], doc: _IndexedDocument) -> float:
        score = 0.0
        dl = len(doc.tokens)
        for term in query_tokens:
            tf = doc.token_counts.get(term, 0)
            if tf == 0:
                continue
            df = self.df.get(term, 0)
            idf = math.log((self.num_docs - df + 0.5) / (df + 0.5) + 1.0)
            numerator = tf * (self.k1 + 1.0)
            denominator = tf + self.k1 * (1.0 - self.b + self.b * (dl / self.avg_dl))
            score += idf * (numerator / denominator)
        return score

    def _infer_quantity(self, rfp_text: str, item: ServiceCatalogItem) -> int:
        """Infer realistic initial unit sizing from Indonesian & English quantities."""
        lower = rfp_text.lower()
        if item.service_id == "CONN-SDWAN-01":
            m = re.search(
                r"(\d+)\s+(?:kantor\s+|regional\s+)?(?:branch|branches|cabang|gerai|toko|outlet|sites)",
                lower,
            )
            if m:
                return max(1, min(200, int(m.group(1))))
        elif item.service_id == "CONN-5G-PRIV-02":
            m = re.search(
                r"(\d+)\s+(?:remote\s+|lokasi\s+|area\s+)?(?:open-pit\s+)?(?:mining\s+|tambang\s+)?(?:pit\s+)?(?:site|sites|lokasi|tambang|campus|plant|pabrik)",
                lower,
            )
            if m:
                return max(1, min(20, int(m.group(1))))
        elif item.service_id in ("SEC-ZTA-01", "ICT-SOC-01", "LIC-ZTNA-01"):
            m = re.search(
                r"(\d+)\s+(?:internal\s+)?(?:employee|employees|user|users|staff|staf|karyawan|pengguna)",
                lower,
            )
            if m:
                return max(1, math.ceil(int(m.group(1)) / 100))
        elif item.service_id in ("IOT-EDGE-01", "HW-IOT-01"):
            m = re.search(
                r"(\d+)\s+(?:unit\s+|heavy\s+)?(?:haul\s+trucks|alat\s+berat|armada|equipment|assets|aset|devices|sensors|sensor)",
                lower,
            )
            if m:
                return max(1, math.ceil(int(m.group(1)) / 250))
        return max(1, item.default_qty)

    def retrieve(
        self,
        rfp_text: str,
        top_k: int = 4,
        output_language: OutputLanguage = "id",
    ) -> list[CatalogCitation]:
        """Retrieve top-K grounded service citations using BM25 + Semantic RRF."""
        if not self.docs:
            return []

        raw_tokens = _tokenize(rfp_text)
        expanded_tokens = _expand_query_tokens(raw_tokens)
        unique_query_tokens = list(dict.fromkeys(expanded_tokens))

        query_sem_vec: Counter[str] = Counter(expanded_tokens)
        query_sem_vec.update({f"c3:{g}": c * 0.25 for g, c in _char_ngrams(rfp_text, 3).items()})

        bm25_scores: list[tuple[int, float]] = []
        sem_scores: list[tuple[int, float]] = []

        for idx, doc in enumerate(self.docs):
            bm25_scores.append((idx, self._bm25_score(unique_query_tokens, doc)))
            sem_scores.append((idx, _cosine_similarity(query_sem_vec, doc.semantic_vector)))

        bm25_ranked = [idx for idx, _ in sorted(bm25_scores, key=lambda x: x[1], reverse=True)]
        sem_ranked = [idx for idx, _ in sorted(sem_scores, key=lambda x: x[1], reverse=True)]
        bm25_map = dict(bm25_scores)
        sem_map = dict(sem_scores)

        rrf_k = 60
        combined: list[tuple[int, float, list[str]]] = []
        lower_rfp = rfp_text.lower()

        for idx, doc in enumerate(self.docs):
            r_bm25 = bm25_ranked.index(idx) + 1
            r_sem = sem_ranked.index(idx) + 1
            rrf = (1.0 / (rrf_k + r_bm25)) + (1.0 / (rrf_k + r_sem))
            matched_keywords = [kw for kw in doc.item.keywords if kw in lower_rfp]
            keyword_bonus = min(0.015, len(matched_keywords) * 0.003)
            final_score = rrf + keyword_bonus

            if bm25_map[idx] == 0.0 and sem_map[idx] < 0.05 and not matched_keywords:
                continue
            combined.append((idx, final_score, matched_keywords))

        combined.sort(key=lambda x: x[1], reverse=True)
        selected = combined[:top_k]

        citations: list[CatalogCitation] = []
        for idx, rrf_score, matched_keywords in selected:
            item = self.docs[idx].item
            qty = self._infer_quantity(rfp_text, item)
            matched_str = (
                ", ".join(matched_keywords[:5])
                if matched_keywords
                else ("kesesuaian semantik domain" if output_language == "id" else "semantic domain alignment")
            )
            if output_language == "id":
                rationale = (
                    f"Dipetakan via Hybrid RAG ({matched_str}). "
                    f"Menjamin SLA {item.sla_uptime_pct}% dengan kesesuaian {', '.join(item.compliance[:2])}."
                )
            else:
                rationale = (
                    f"Matched via Hybrid RAG ({matched_str}). "
                    f"Delivers {item.sla_uptime_pct}% SLA with {', '.join(item.compliance[:2])} alignment."
                )
            citations.append(
                CatalogCitation(
                    service_id=item.service_id,
                    name=item.localized_name(output_language),
                    category=item.localized_category(output_language),
                    unit=item.localized_unit(output_language),
                    sla_uptime_pct=item.sla_uptime_pct,
                    compliance=item.compliance,
                    bm25_score=round(bm25_map[idx], 3),
                    semantic_score=round(sem_map[idx], 4),
                    hybrid_rrf_score=round(rrf_score, 5),
                    matched_terms=matched_keywords[:6],
                    recommended_quantity=qty,
                    rationale=rationale,
                )
            )
        return citations
