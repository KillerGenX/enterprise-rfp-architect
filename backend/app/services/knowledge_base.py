"""Dynamic Multi-User RAG Knowledge Base Studio (Dual Embedding: Local Free + BYOK API).

Users upload their own PDF/DOCX/TXT reference documents (product guides, rate cards,
architecture blueprints, sanitized proposals). Documents are parsed with page numbers,
chunked with overlap, embedded using either:
  1. 'local_free': zero-cost 256-dim L2-normalized multilingual hashed vector + BM25
  2. 'byok_api': real Gemini (text-embedding-004) or OpenAI (text-embedding-3-small) vectors
and stored isolated per user_id for true Hybrid RRF Retrieval + Hit Testing.
"""

from __future__ import annotations

import hashlib
import json
import math
import re
import sqlite3
import uuid
from collections import Counter
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

import httpx

from app.core.config import get_settings
from app.services.document_ingestor import extract_docx_bytes, extract_pdf_bytes, extract_text_bytes
from app.services.hybrid_rag import _tokenize

LOCAL_VECTOR_DIM = 256


def compute_local_free_embedding(text: str, dim: int = LOCAL_VECTOR_DIM) -> list[float]:
    """Deterministic zero-cost multilingual dense embedding (word + char 3-gram feature hashing)."""
    vec = [0.0] * dim
    tokens = _tokenize(text)
    cleaned = re.sub(r"[^a-z0-9 ]+", " ", text.lower())
    cleaned = re.sub(r"\s+", " ", cleaned).strip()

    # Word unigrams (higher weight)
    for tok in tokens:
        h = int(hashlib.md5(f"w:{tok}".encode("utf-8")).hexdigest(), 16)
        idx = h % dim
        sign = 1.0 if ((h >> 8) & 1) == 0 else -1.0
        vec[idx] += sign * 1.5

    # Character 3-grams (captures Indonesian/English morphological stems & typos)
    for i in range(max(0, len(cleaned) - 2)):
        gram = cleaned[i : i + 3]
        h = int(hashlib.md5(f"g:{gram}".encode("utf-8")).hexdigest(), 16)
        idx = h % dim
        sign = 1.0 if ((h >> 8) & 1) == 0 else -1.0
        vec[idx] += sign * 0.35

    norm = math.sqrt(sum(v * v for v in vec))
    if norm > 0:
        vec = [round(v / norm, 6) for v in vec]
    return vec


async def compute_byok_api_embedding(
    text: str,
    provider: Literal["gemini", "openai"],
    api_key: str,
    openai_base_url: str = "https://api.openai.com/v1",
) -> list[float]:
    """Call Gemini or OpenAI Embedding API using the user's BYOK key."""
    if not api_key:
        raise ValueError(f"API key untuk provider '{provider}' diperlukan untuk mode BYOK API Embedding.")

    truncated = text[:6000]
    async with httpx.AsyncClient(timeout=30.0) as client:
        if provider == "gemini":
            url = (
                "https://generativelanguage.googleapis.com/v1beta/models/"
                f"text-embedding-004:embedContent?key={api_key}"
            )
            resp = await client.post(
                url,
                json={"content": {"parts": [{"text": truncated}]}},
            )
            resp.raise_for_status()
            return resp.json()["embedding"]["values"]

        url = f"{openai_base_url.rstrip('/')}/embeddings"
        resp = await client.post(
            url,
            headers={"Authorization": f"Bearer {api_key}"},
            json={"model": "text-embedding-3-small", "input": truncated},
        )
        resp.raise_for_status()
        return resp.json()["data"][0]["embedding"]


def _dot_cosine(v1: list[float], v2: list[float]) -> float:
    if not v1 or not v2 or len(v1) != len(v2):
        return 0.0
    dot = sum(a * b for a, b in zip(v1, v2))
    n1 = math.sqrt(sum(a * a for a in v1))
    n2 = math.sqrt(sum(b * b for b in v2))
    return (dot / (n1 * n2)) if (n1 > 0 and n2 > 0) else 0.0


def chunk_document_with_pages(
    text: str,
    chunk_size: int = 650,
    overlap: int = 120,
) -> list[tuple[int, str]]:
    """Split extracted document text into overlapping chunks preserving [Halaman X] metadata."""
    page_blocks = re.split(r"(?=\[Halaman\s+\d+\])", text)
    chunks: list[tuple[int, str]] = []

    for block in page_blocks:
        block = block.strip()
        if not block:
            continue
        m_page = re.match(r"\[Halaman\s+(\d+)\]\s*", block)
        page_num = int(m_page.group(1)) if m_page else 1
        clean_block = re.sub(r"^\[Halaman\s+\d+\]\s*", "", block).strip()
        if not clean_block:
            continue

        if len(clean_block) <= chunk_size:
            chunks.append((page_num, clean_block))
            continue

        start = 0
        while start < len(clean_block):
            end = min(len(clean_block), start + chunk_size)
            piece = clean_block[start:end].strip()
            if len(piece) >= 25:
                chunks.append((page_num, piece))
            if end >= len(clean_block):
                break
            start = max(start + 1, end - overlap)
    return chunks


@dataclass
class KBSearchHit:
    chunk_id: str
    doc_id: str
    filename: str
    page_number: int
    snippet: str
    bm25_score: float
    vector_score: float
    hybrid_rrf_score: float
    embedding_mode: str


class KnowledgeBaseStore:
    """Multi-user isolated Knowledge Base store (SQLite locally, pgvector-ready schema for Supabase)."""

    def __init__(self, db_path: Path | None = None) -> None:
        self.db_path = db_path or get_settings().storage_db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path))
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS kb_documents (
                    doc_id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    filename TEXT NOT NULL,
                    source_type TEXT NOT NULL,
                    page_count INTEGER NOT NULL,
                    chunk_count INTEGER NOT NULL,
                    embedding_mode TEXT NOT NULL,
                    embedding_dim INTEGER NOT NULL,
                    created_at TEXT NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS kb_chunks (
                    chunk_id TEXT PRIMARY KEY,
                    doc_id TEXT NOT NULL,
                    user_id TEXT NOT NULL,
                    filename TEXT NOT NULL,
                    page_number INTEGER NOT NULL,
                    content TEXT NOT NULL,
                    embedding_json TEXT NOT NULL,
                    embedding_mode TEXT NOT NULL,
                    FOREIGN KEY (doc_id) REFERENCES kb_documents(doc_id) ON DELETE CASCADE
                )
                """
            )
            conn.execute("CREATE INDEX IF NOT EXISTS idx_kb_docs_user ON kb_documents(user_id)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_kb_chunks_user ON kb_chunks(user_id)")

    async def ingest_document(
        self,
        user_id: str,
        filename: str,
        raw_bytes: bytes,
        embedding_mode: Literal["local_free", "byok_api"] = "local_free",
        api_provider: Literal["gemini", "openai"] = "gemini",
        api_key: str = "",
        openai_base_url: str = "https://api.openai.com/v1",
    ) -> dict:
        """Parse, chunk, embed (Local Free or BYOK API), and persist a user's custom document."""
        lower = filename.lower()
        if lower.endswith(".pdf"):
            src = extract_pdf_bytes(filename, raw_bytes)
        elif lower.endswith(".docx"):
            src = extract_docx_bytes(filename, raw_bytes)
        elif lower.endswith((".txt", ".md", ".csv")):
            src = extract_text_bytes(filename, raw_bytes)
        else:
            raise ValueError(f"Format dokumen Knowledge Base tidak didukung: {filename}. Gunakan PDF, DOCX, TXT, atau MD.")

        chunks = chunk_document_with_pages(src.extracted_text)
        if not chunks:
            raise ValueError(f"Dokumen '{filename}' tidak memiliki teks yang bisa diindeks.")

        doc_id = f"DOC-{uuid.uuid4().hex[:8].upper()}"
        now = datetime.now(timezone.utc).isoformat()
        prepared_rows: list[tuple] = []
        dim = LOCAL_VECTOR_DIM

        for page_num, chunk_text in chunks:
            if embedding_mode == "byok_api":
                vec = await compute_byok_api_embedding(
                    text=chunk_text,
                    provider=api_provider,
                    api_key=api_key,
                    openai_base_url=openai_base_url,
                )
            else:
                vec = compute_local_free_embedding(chunk_text)
            dim = len(vec)
            chunk_id = f"CHK-{uuid.uuid4().hex[:10].upper()}"
            prepared_rows.append(
                (chunk_id, doc_id, user_id, filename, page_num, chunk_text, json.dumps(vec), embedding_mode)
            )

        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO kb_documents (
                    doc_id, user_id, filename, source_type, page_count, chunk_count,
                    embedding_mode, embedding_dim, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (doc_id, user_id, filename, src.source_type, src.page_count, len(prepared_rows), embedding_mode, dim, now),
            )
            conn.executemany(
                """
                INSERT INTO kb_chunks (
                    chunk_id, doc_id, user_id, filename, page_number, content, embedding_json, embedding_mode
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                prepared_rows,
            )

        return {
            "doc_id": doc_id,
            "user_id": user_id,
            "filename": filename,
            "source_type": src.source_type,
            "page_count": src.page_count,
            "chunk_count": len(prepared_rows),
            "embedding_mode": embedding_mode,
            "embedding_dim": dim,
            "created_at": now,
        }

    def list_documents(self, user_id: str) -> list[dict]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM kb_documents WHERE user_id = ? ORDER BY created_at DESC",
                (user_id,),
            ).fetchall()
        return [dict(r) for r in rows]

    def delete_document(self, user_id: str, doc_id: str) -> bool:
        with self._connect() as conn:
            conn.execute("DELETE FROM kb_chunks WHERE doc_id = ? AND user_id = ?", (doc_id, user_id))
            cur = conn.execute("DELETE FROM kb_documents WHERE doc_id = ? AND user_id = ?", (doc_id, user_id))
        return cur.rowcount > 0

    async def search(
        self,
        user_id: str,
        query: str,
        top_k: int = 5,
        api_provider: Literal["gemini", "openai"] = "gemini",
        api_key: str = "",
        openai_base_url: str = "https://api.openai.com/v1",
    ) -> list[KBSearchHit]:
        """Hybrid BM25 + Vector Cosine RRF search strictly scoped to user_id."""
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM kb_chunks WHERE user_id = ?",
                (user_id,),
            ).fetchall()
        if not rows:
            return []

        query_tokens = list(dict.fromkeys(_tokenize(query)))
        local_q_vec = compute_local_free_embedding(query)

        # Lazily compute BYOK query vector only if any chunk in user's KB was indexed with byok_api
        byok_q_vec: list[float] | None = None
        if any(r["embedding_mode"] == "byok_api" for r in rows) and api_key:
            try:
                byok_q_vec = await compute_byok_api_embedding(
                    text=query,
                    provider=api_provider,
                    api_key=api_key,
                    openai_base_url=openai_base_url,
                )
            except Exception:
                byok_q_vec = None

        doc_tokens = [_tokenize(r["content"]) for r in rows]
        df: Counter[str] = Counter()
        for toks in doc_tokens:
            for t in set(toks):
                df[t] += 1

        n_docs = len(rows)
        avg_dl = sum(len(t) for t in doc_tokens) / max(1, n_docs)
        k1, b = 1.5, 0.75

        bm25_scores: list[tuple[int, float]] = []
        vec_scores: list[tuple[int, float]] = []

        for idx, row in enumerate(rows):
            counts = Counter(doc_tokens[idx])
            dl = len(doc_tokens[idx])
            bm25 = 0.0
            for qt in query_tokens:
                tf = counts.get(qt, 0)
                if tf == 0:
                    continue
                idf = math.log((n_docs - df[qt] + 0.5) / (df[qt] + 0.5) + 1.0)
                bm25 += idf * ((tf * (k1 + 1.0)) / (tf + k1 * (1.0 - b + b * (dl / max(1.0, avg_dl)))))
            bm25_scores.append((idx, bm25))

            stored_vec = json.loads(row["embedding_json"])
            if row["embedding_mode"] == "byok_api" and byok_q_vec and len(byok_q_vec) == len(stored_vec):
                v_score = _dot_cosine(byok_q_vec, stored_vec)
            elif len(local_q_vec) == len(stored_vec):
                v_score = _dot_cosine(local_q_vec, stored_vec)
            else:
                v_score = 0.0
            vec_scores.append((idx, max(0.0, v_score)))

        bm25_rank = [i for i, _ in sorted(bm25_scores, key=lambda x: x[1], reverse=True)]
        vec_rank = [i for i, _ in sorted(vec_scores, key=lambda x: x[1], reverse=True)]
        bm25_map = dict(bm25_scores)
        vec_map = dict(vec_scores)

        scored: list[tuple[int, float]] = []
        for idx in range(n_docs):
            if bm25_map[idx] == 0.0 and vec_map[idx] < 0.05:
                continue
            rrf = (1.0 / (60 + bm25_rank.index(idx) + 1)) + (1.0 / (60 + vec_rank.index(idx) + 1))
            scored.append((idx, rrf))

        scored.sort(key=lambda x: x[1], reverse=True)
        hits: list[KBSearchHit] = []
        for idx, rrf in scored[:top_k]:
            r = rows[idx]
            hits.append(
                KBSearchHit(
                    chunk_id=r["chunk_id"],
                    doc_id=r["doc_id"],
                    filename=r["filename"],
                    page_number=r["page_number"],
                    snippet=r["content"][:380],
                    bm25_score=round(bm25_map[idx], 3),
                    vector_score=round(vec_map[idx], 4),
                    hybrid_rrf_score=round(rrf, 5),
                    embedding_mode=r["embedding_mode"],
                )
            )
        return hits
