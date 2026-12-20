"""Hybrid RAG Engine for RFP Architect v6.0 (SQLite FTS5 + Supabase pgvector/FTS RRF).

Supports BOTH:
- Per-project full-document tender chunks (`rfp_project_chunks`, citations `P1`, `P2`, ...)
- Shared `My Company` Knowledge Base chunks (`kb_chunks`, citations `E1`, `E2`, ...)

Degrades gracefully:
1. Supabase `pgvector` + Postgres `tsvector` RRF RPC (when live JWT & Supabase configured)
2. Local SQLite FTS5 BM25 + optional cosine RRF + phrase boost (for local / offline / demo)
3. Pure Python token/LIKE scoring fallback (if SQLite build lacks FTS5)
"""

from __future__ import annotations

import json
import logging
import math
import re
import sqlite3
import uuid
from collections import Counter
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

from app.core.config import Settings, get_settings
from app.core.llm_provider import LiveLLMClient
from app.schemas.rfp import EvidenceCitation

logger = logging.getLogger("rfp_architect.hybrid_rag")

_INITIALIZED_DBS: dict[str, bool] = {}  # db_path -> fts5_enabled

_STOPWORDS = {
    "dan", "yang", "untuk", "dari", "pada", "dengan", "atau", "dalam", "akan", "tidak", "dapat",
    "ini", "itu", "oleh", "sebagai", "serta", "juga", "adalah", "harus", "wajib", "sebuah", "para",
    "the", "and", "for", "with", "from", "that", "this", "are", "was", "were", "has", "have", "per",
    "what", "which", "who", "how", "when", "where", "apa", "siapa", "bagaimana", "kapan", "dimana",
}

_MAX_EMBED_CHUNKS_PER_CALL = 20


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _tokenize(text: str) -> list[str]:
    words = re.findall(r"[a-z0-9][a-z0-9\-/+_.]{1,}", (text or "").lower())
    return [w for w in words if w not in _STOPWORDS and len(w) >= 2]


def _fts_safe_query(query: str) -> str:
    """Build a syntax-safe FTS5 MATCH expression from arbitrary user text."""
    raw_terms = re.findall(r"[A-Za-z0-9]+", (query or "").lower())
    terms: list[str] = []
    seen: set[str] = set()
    for t in raw_terms:
        if len(t) < 2 or t in _STOPWORDS or t in seen:
            continue
        seen.add(t)
        terms.append(f'"{t}"')
        if len(terms) >= 14:
            break
    if not terms and raw_terms:
        terms = [f'"{raw_terms[0]}"']
    return " OR ".join(terms)


def _cosine_similarity(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = 0.0
    na = 0.0
    nb = 0.0
    for x, y in zip(a, b):
        dot += x * y
        na += x * x
        nb += y * y
    if na <= 0.0 or nb <= 0.0:
        return 0.0
    return dot / (math.sqrt(na) * math.sqrt(nb))


def _ensure_db(settings: Settings | None = None) -> tuple[Path, bool]:
    cfg = settings or get_settings()
    db_path = Path(cfg.storage_db_path)
    db_key = str(db_path.resolve())
    if db_key in _INITIALIZED_DBS and db_path.exists():
        return db_path, _INITIALIZED_DBS[db_key]

    db_path.parent.mkdir(parents=True, exist_ok=True)
    fts_ok = False
    with closing(sqlite3.connect(str(db_path))) as conn, conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS rfp_project_chunks (
                chunk_id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL,
                user_id TEXT NOT NULL,
                filename TEXT NOT NULL,
                page_number INTEGER NOT NULL DEFAULT 1,
                section_title TEXT NOT NULL DEFAULT '',
                chunk_type TEXT NOT NULL DEFAULT 'text',
                content TEXT NOT NULL,
                embedding_json TEXT,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_rfp_project_chunks_user_proj
                ON rfp_project_chunks (user_id, project_id, page_number);
            """
        )
        try:
            conn.execute(
                """
                CREATE VIRTUAL TABLE IF NOT EXISTS rfp_project_chunks_fts USING fts5(
                    chunk_id UNINDEXED,
                    user_id UNINDEXED,
                    project_id UNINDEXED,
                    section_title,
                    content,
                    tokenize='unicode61'
                )
                """
            )
            fts_ok = True
        except sqlite3.OperationalError as exc:
            logger.warning("SQLite FTS5 unavailable, using LIKE/token fallback: %s", exc)
            fts_ok = False
    _INITIALIZED_DBS[db_key] = fts_ok
    return db_path, fts_ok


def _sb_headers(settings: Settings, access_token: str) -> dict[str, str]:
    return {
        "apikey": settings.supabase_publishable_key,
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates,return=minimal",
    }


def _chunk_markdown_table(text: str, max_chars: int = 1100) -> list[str]:
    """Split large Markdown tables on row boundaries while repeating the header row."""
    lines = [ln for ln in (text or "").splitlines() if ln.strip()]
    if not lines:
        return []
    joined = "\n".join(lines)
    if len(joined) <= max_chars:
        return [joined]

    prefix_lines: list[str] = []
    idx = 0
    if lines[0].startswith("[Sheet:"):
        prefix_lines.append(lines[0])
        idx = 1

    header_lines: list[str] = []
    if idx + 1 < len(lines) and lines[idx].strip().startswith("|") and "---" in lines[idx + 1]:
        header_lines = [lines[idx], lines[idx + 1]]
        idx += 2
    elif idx < len(lines) and lines[idx].strip().startswith("|"):
        header_lines = [lines[idx]]
        idx += 1

    fixed_head = "\n".join([*prefix_lines, *header_lines])
    body_lines = lines[idx:]
    if not body_lines:
        return [fixed_head[:max_chars]]

    chunks: list[str] = []
    cur: list[str] = []
    cur_len = len(fixed_head)
    for row in body_lines:
        if cur and cur_len + len(row) + 1 > max_chars:
            block = "\n".join([fixed_head, *cur]).strip() if fixed_head else "\n".join(cur).strip()
            if block:
                chunks.append(block)
            cur = []
            cur_len = len(fixed_head)
        cur.append(row[:max_chars])
        cur_len += min(len(row), max_chars) + 1

    if cur:
        block = "\n".join([fixed_head, *cur]).strip() if fixed_head else "\n".join(cur).strip()
        if block:
            chunks.append(block)
    return chunks


def _semantic_chunk_text(
    text: str,
    max_chars: int = 1100,
    overlap: int = 160,
    is_table: bool = False,
) -> list[str]:
    """Semantic-aware chunking preserving paragraph/table boundaries and overlap."""
    raw = (text or "").strip()
    if not raw:
        return []
    if is_table or raw.lstrip().startswith("|") or raw.lstrip().startswith("[Sheet:"):
        return _chunk_markdown_table(raw, max_chars=max_chars)
    if len(raw) <= max_chars:
        return [raw]

    paragraphs = [re.sub(r"[ \t]+", " ", p).strip() for p in re.split(r"\n{2,}", raw) if p.strip()]
    normalized = "\n\n".join(paragraphs) if paragraphs else re.sub(r"\s+", " ", raw).strip()
    if len(normalized) <= max_chars:
        return [normalized]

    chunks: list[str] = []
    start = 0
    total_len = len(normalized)
    while start < total_len:
        end = min(total_len, start + max_chars)
        if end < total_len:
            min_cut = start + (max_chars // 2)
            # Prefer paragraph boundary, then newline, then sentence end, then space
            cut = -1
            for sep in ("\n\n", "\n", ". ", "; ", " "):
                pos = normalized.rfind(sep, min_cut, end)
                if pos > start:
                    cut = pos + (1 if sep in (". ", "; ") else 0)
                    break
            if cut > start:
                end = cut
        part = normalized[start:end].strip()
        if part:
            chunks.append(part)
        if end >= total_len:
            break
        start = max(end - overlap, start + 1)
    return chunks


def _can_attempt_embeddings(user_creds: dict[str, str] | None) -> bool:
    if not user_creds:
        return False
    return bool(
        (user_creds.get("gemini_api_key") or "").strip()
        or (user_creds.get("vertex_service_account_json") or "").strip()
    )


def index_project_pages(
    user_id: str,
    project_id: str,
    filename: str,
    pages: list[dict[str, Any]],
    *,
    access_token: str = "",
    user_creds: dict[str, str] | None = None,
) -> int:
    """Chunk, optionally embed (first 20 chunks), and index tender pages into SQLite FTS5 + Supabase."""
    if not project_id or not pages:
        return 0

    settings = get_settings()
    db_path, fts_ok = _ensure_db(settings)
    now = _now_iso()
    run_tag = uuid.uuid4().hex[:8]
    proj_prefix = re.sub(r"[^A-Za-z0-9_-]", "", project_id)[:16] or "proj"

    records: list[dict[str, Any]] = []
    chunk_seq = 0
    for p in pages:
        pno = int(p.get("page_number") or 1)
        sec_title = str(p.get("section_title") or "").strip()[:180]
        ctype = str(p.get("chunk_type") or "text").strip().lower()
        if ctype not in ("text", "table", "ocr"):
            ctype = "text"
        raw_txt = str(p.get("text") or "").strip()
        if not raw_txt:
            continue

        parts = _semantic_chunk_text(raw_txt, max_chars=1100, overlap=160, is_table=(ctype == "table"))
        for part in parts:
            chunk_seq += 1
            cid = f"{proj_prefix}-{run_tag}-p{pno:03d}-c{chunk_seq:04d}"
            records.append(
                {
                    "chunk_id": cid,
                    "project_id": project_id,
                    "user_id": user_id,
                    "filename": filename[:240],
                    "page_number": pno,
                    "section_title": sec_title,
                    "chunk_type": ctype,
                    "content": part,
                    "embedding": None,
                    "created_at": now,
                }
            )

    if not records:
        return 0

    # Optional 768-dim embeddings capped at first 20 chunks to prevent latency spikes
    if _can_attempt_embeddings(user_creds):
        llm = LiveLLMClient(settings=settings)
        for rec in records[:_MAX_EMBED_CHUNKS_PER_CALL]:
            emb_input = f"{rec['section_title']}\n{rec['content']}" if rec["section_title"] else rec["content"]
            vec = llm.generate_embedding_768(emb_input, user_creds=user_creds)
            if vec is not None:
                rec["embedding"] = vec
            else:
                # Stop early if provider has no working embedding endpoint/creds
                break

    with closing(sqlite3.connect(str(db_path))) as conn, conn:
        conn.executemany(
            """
            INSERT OR REPLACE INTO rfp_project_chunks
                (chunk_id, project_id, user_id, filename, page_number, section_title, chunk_type, content, embedding_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    r["chunk_id"],
                    r["project_id"],
                    r["user_id"],
                    r["filename"],
                    r["page_number"],
                    r["section_title"],
                    r["chunk_type"],
                    r["content"],
                    json.dumps(r["embedding"]) if r["embedding"] is not None else None,
                    r["created_at"],
                )
                for r in records
            ],
        )
        if fts_ok:
            conn.executemany(
                """
                INSERT INTO rfp_project_chunks_fts (chunk_id, user_id, project_id, section_title, content)
                VALUES (?, ?, ?, ?, ?)
                """,
                [
                    (r["chunk_id"], r["user_id"], r["project_id"], r["section_title"], r["content"])
                    for r in records
                ],
            )

    # Best-effort sync to Supabase `public.rfp_project_chunks`
    if user_id != "demo-public" and access_token and settings.supabase_configured:
        try:
            url = f"{settings.supabase_url.rstrip('/')}/rest/v1/rfp_project_chunks"
            headers = _sb_headers(settings, access_token)
            with httpx.Client(timeout=12.0) as client:
                for i in range(0, len(records), 40):
                    batch_payload: list[dict[str, Any]] = []
                    for r in records[i : i + 40]:
                        item: dict[str, Any] = {
                            "chunk_id": r["chunk_id"],
                            "project_id": r["project_id"],
                            "user_id": r["user_id"],
                            "filename": r["filename"],
                            "page_number": r["page_number"],
                            "section_title": r["section_title"],
                            "chunk_type": r["chunk_type"],
                            "content": r["content"],
                            "created_at": r["created_at"],
                        }
                        if r["embedding"] is not None:
                            item["embedding"] = r["embedding"]
                        batch_payload.append(item)
                    client.post(url, headers=headers, json=batch_payload)
        except Exception as exc:
            logger.warning("Best-effort Supabase rfp_project_chunks sync failed: %s", exc.__class__.__name__)

    return len(records)


def delete_project_chunks(user_id: str, project_id: str, access_token: str = "") -> None:
    """Delete all indexed chunks for a tender project from SQLite (+ FTS5) and Supabase."""
    settings = get_settings()
    db_path, fts_ok = _ensure_db(settings)
    with closing(sqlite3.connect(str(db_path))) as conn, conn:
        conn.execute(
            "DELETE FROM rfp_project_chunks WHERE user_id = ? AND project_id = ?",
            (user_id, project_id),
        )
        if fts_ok:
            conn.execute(
                "DELETE FROM rfp_project_chunks_fts WHERE user_id = ? AND project_id = ?",
                (user_id, project_id),
            )

    if user_id != "demo-public" and access_token and settings.supabase_configured:
        try:
            url = f"{settings.supabase_url.rstrip('/')}/rest/v1/rfp_project_chunks?project_id=eq.{project_id}"
            with httpx.Client(timeout=6.0) as client:
                client.delete(url, headers=_sb_headers(settings, access_token))
        except Exception as exc:
            logger.warning("Best-effort Supabase chunk delete failed: %s", exc.__class__.__name__)


def count_project_chunks(user_id: str, project_id: str) -> int:
    """Count locally indexed chunks for a tender project."""
    db_path, _ = _ensure_db()
    with closing(sqlite3.connect(str(db_path))) as conn, conn:
        row = conn.execute(
            "SELECT COUNT(*) FROM rfp_project_chunks WHERE user_id = ? AND project_id = ?",
            (user_id, project_id),
        ).fetchone()
    return int(row[0]) if row else 0


def _normalize_project_hit(raw: dict[str, Any], default_project_id: str = "") -> dict[str, Any]:
    return {
        "chunk_id": str(raw.get("chunk_id") or ""),
        "project_id": str(raw.get("project_id") or default_project_id),
        "filename": str(raw.get("filename") or "document"),
        "page_number": int(raw.get("page_number") or 1),
        "section_title": str(raw.get("section_title") or ""),
        "chunk_type": str(raw.get("chunk_type") or "text"),
        "content": str(raw.get("content") or ""),
        "score": round(float(raw.get("score") or 0.0), 6),
    }


def _search_project_chunks_local(
    db_path: Path,
    fts_ok: bool,
    user_id: str,
    project_id: str,
    query: str,
    top_k: int,
    query_embedding: list[float] | None = None,
) -> list[dict[str, Any]]:
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    try:
        q_clean = (query or "").strip()
        q_lower = q_clean.lower()
        q_tokens = _tokenize(q_clean)

        if not q_tokens and not q_clean:
            rows = conn.execute(
                """
                SELECT chunk_id, project_id, filename, page_number, section_title, chunk_type, content
                FROM rfp_project_chunks
                WHERE user_id = ? AND project_id = ?
                ORDER BY page_number ASC, chunk_id ASC
                LIMIT ?
                """,
                (user_id, project_id, top_k),
            ).fetchall()
            return [_normalize_project_hit({**dict(r), "score": 1.0}, project_id) for r in rows]

        fts_ranks: dict[str, int] = {}
        phrase_boost: dict[str, float] = {}
        row_map: dict[str, dict[str, Any]] = {}

        if fts_ok:
            fts_expr = _fts_safe_query(q_clean)
            if fts_expr:
                try:
                    fts_rows = conn.execute(
                        """
                        SELECT c.chunk_id, c.project_id, c.filename, c.page_number,
                               c.section_title, c.chunk_type, c.content,
                               bm25(rfp_project_chunks_fts, 2.0, 1.0) AS rank_score
                        FROM rfp_project_chunks_fts
                        JOIN rfp_project_chunks c ON c.chunk_id = rfp_project_chunks_fts.chunk_id
                        WHERE rfp_project_chunks_fts MATCH ?
                          AND rfp_project_chunks_fts.user_id = ?
                          AND rfp_project_chunks_fts.project_id = ?
                        ORDER BY rank_score ASC
                        LIMIT ?
                        """,
                        (fts_expr, user_id, project_id, max(top_k * 4, 24)),
                    ).fetchall()
                    for rnk, r in enumerate(fts_rows, start=1):
                        cid = str(r["chunk_id"])
                        fts_ranks[cid] = rnk
                        row_map[cid] = dict(r)
                        hay = f"{r['section_title']} {r['content']}".lower()
                        if len(q_lower) >= 4 and q_lower in hay:
                            phrase_boost[cid] = 0.012
                except sqlite3.OperationalError:
                    pass

        # Fallback / supplement with LIKE & token TF-IDF scoring
        if not row_map:
            all_rows = conn.execute(
                """
                SELECT chunk_id, project_id, filename, page_number, section_title, chunk_type, content, embedding_json
                FROM rfp_project_chunks
                WHERE user_id = ? AND project_id = ?
                LIMIT 600
                """,
                (user_id, project_id),
            ).fetchall()
            if not all_rows:
                return []
            n_docs = len(all_rows)
            df: Counter[str] = Counter()
            tok_lists: list[Counter[str]] = []
            for r in all_rows:
                toks = Counter(_tokenize(f"{r['section_title']} {r['content']}"))
                tok_lists.append(toks)
                for t in toks:
                    df[t] += 1
            scored_lex: list[tuple[float, dict[str, Any]]] = []
            for r, tf in zip(all_rows, tok_lists):
                score = 0.0
                for qt in q_tokens:
                    freq = tf.get(qt, 0)
                    if freq > 0:
                        idf = math.log((n_docs + 1.0) / (df[qt] + 0.5)) + 1.0
                        score += idf * (1.0 + math.log(freq))
                hay = f"{r['section_title']} {r['content']}".lower()
                if len(q_lower) >= 4 and q_lower in hay:
                    score += 3.0
                if score > 0.0:
                    scored_lex.append((score, dict(r)))
            scored_lex.sort(key=lambda item: item[0], reverse=True)
            for rnk, (_, rd) in enumerate(scored_lex[: max(top_k * 4, 24)], start=1):
                cid = str(rd["chunk_id"])
                fts_ranks[cid] = rnk
                row_map[cid] = rd
                hay = f"{rd['section_title']} {rd['content']}".lower()
                if len(q_lower) >= 4 and q_lower in hay:
                    phrase_boost[cid] = 0.012

        # Optional local vector cosine RRF when embeddings exist
        vec_ranks: dict[str, int] = {}
        if query_embedding is not None:
            vec_rows = conn.execute(
                """
                SELECT chunk_id, project_id, filename, page_number, section_title, chunk_type, content, embedding_json
                FROM rfp_project_chunks
                WHERE user_id = ? AND project_id = ? AND embedding_json IS NOT NULL
                LIMIT 200
                """,
                (user_id, project_id),
            ).fetchall()
            vec_scores: list[tuple[float, str, dict[str, Any]]] = []
            for r in vec_rows:
                try:
                    vec = json.loads(r["embedding_json"])
                    if isinstance(vec, list):
                        sim = _cosine_similarity(query_embedding, vec)
                        if sim > 0.0:
                            vec_scores.append((sim, str(r["chunk_id"]), dict(r)))
                except Exception:
                    continue
            vec_scores.sort(key=lambda item: item[0], reverse=True)
            for rnk, (_, cid, rd) in enumerate(vec_scores[: max(top_k * 3, 20)], start=1):
                vec_ranks[cid] = rnk
                row_map.setdefault(cid, rd)

        all_ids = set(fts_ranks.keys()) | set(vec_ranks.keys())
        if not all_ids:
            # No token matched: return first pages so caller has context
            rows = conn.execute(
                """
                SELECT chunk_id, project_id, filename, page_number, section_title, chunk_type, content
                FROM rfp_project_chunks
                WHERE user_id = ? AND project_id = ?
                ORDER BY page_number ASC, chunk_id ASC
                LIMIT ?
                """,
                (user_id, project_id, top_k),
            ).fetchall()
            return [_normalize_project_hit({**dict(r), "score": 0.001}, project_id) for r in rows]

        fused: list[tuple[float, dict[str, Any]]] = []
        for cid in all_ids:
            rrf = 0.0
            if cid in fts_ranks:
                rrf += 1.0 / (60.0 + fts_ranks[cid])
            if cid in vec_ranks:
                rrf += 1.0 / (60.0 + vec_ranks[cid])
            rrf += phrase_boost.get(cid, 0.0)
            fused.append((rrf, row_map[cid]))

        fused.sort(key=lambda item: item[0], reverse=True)
        return [
            _normalize_project_hit({**rd, "score": sc}, project_id)
            for sc, rd in fused[:top_k]
        ]
    finally:
        conn.close()


def search_project_chunks(
    user_id: str,
    project_id: str,
    query: str,
    *,
    top_k: int = 8,
    access_token: str = "",
    user_creds: dict[str, str] | None = None,
) -> list[dict[str, Any]]:
    """Hybrid search over per-project tender chunks (Supabase RRF RPC -> local SQLite FTS5 BM25 fallback)."""
    settings = get_settings()
    query_embedding: list[float] | None = None
    if _can_attempt_embeddings(user_creds):
        query_embedding = LiveLLMClient(settings=settings).generate_embedding_768(query, user_creds=user_creds)

    if user_id != "demo-public" and access_token and settings.supabase_configured:
        try:
            url = f"{settings.supabase_url.rstrip('/')}/rest/v1/rpc/match_project_chunks_hybrid"
            payload = {
                "p_project_id": project_id,
                "p_query_text": query,
                "p_query_embedding": query_embedding,
                "p_match_count": top_k,
            }
            with httpx.Client(timeout=8.0) as client:
                resp = client.post(url, headers=_sb_headers(settings, access_token), json=payload)
            if resp.status_code == 200:
                rows = resp.json() or []
                if isinstance(rows, list) and rows:
                    return [_normalize_project_hit(r, project_id) for r in rows[:top_k]]
        except Exception as exc:
            logger.warning("Supabase match_project_chunks_hybrid fallback to local FTS5: %s", exc.__class__.__name__)

    db_path, fts_ok = _ensure_db(settings)
    return _search_project_chunks_local(
        db_path=db_path,
        fts_ok=fts_ok,
        user_id=user_id,
        project_id=project_id,
        query=query,
        top_k=top_k,
        query_embedding=query_embedding,
    )


def build_citations(
    hits: list[dict[str, Any]],
    prefix: str = "E",
    source_type: str = "kb",
) -> list[EvidenceCitation]:
    """Build verifiable EvidenceCitation items (E1/E2... or P1/P2...) with excerpt <= 280 chars."""
    citations: list[EvidenceCitation] = []
    for idx, hit in enumerate(hits, start=1):
        raw_content = re.sub(r"\s+", " ", str(hit.get("content") or "")).strip()
        excerpt = raw_content[:277].rstrip() + "..." if len(raw_content) > 280 else raw_content
        citations.append(
            EvidenceCitation(
                cite_id=f"{prefix}{idx}",
                chunk_id=str(hit.get("chunk_id") or ""),
                filename=str(hit.get("filename") or "document"),
                page_number=int(hit.get("page_number") or 1),
                excerpt=excerpt,
                source_type=source_type,
            )
        )
    return citations


def search_kb_hybrid(
    user_id: str,
    query: str,
    *,
    category: str = "",
    top_k: int = 8,
    access_token: str = "",
    user_creds: dict[str, str] | None = None,
) -> list[dict[str, Any]]:
    """Try Supabase RPC `match_kb_chunks_hybrid` when live JWT available; return [] cleanly otherwise."""
    settings = get_settings()
    if user_id == "demo-public" or not access_token or not settings.supabase_configured:
        return []

    query_embedding: list[float] | None = None
    if _can_attempt_embeddings(user_creds):
        query_embedding = LiveLLMClient(settings=settings).generate_embedding_768(query, user_creds=user_creds)

    try:
        url = f"{settings.supabase_url.rstrip('/')}/rest/v1/rpc/match_kb_chunks_hybrid"
        payload = {
            "p_query_text": query,
            "p_query_embedding": query_embedding,
            "p_category": category or None,
            "p_match_count": top_k,
        }
        with httpx.Client(timeout=8.0) as client:
            resp = client.post(url, headers=_sb_headers(settings, access_token), json=payload)
        if resp.status_code != 200:
            return []
        rows = resp.json() or []
        if not isinstance(rows, list):
            return []
        return [
            {
                "chunk_id": str(r.get("chunk_id") or ""),
                "doc_id": str(r.get("doc_id") or ""),
                "filename": str(r.get("filename") or "kb_doc"),
                "page_number": int(r.get("page_number") or 1),
                "section_title": str(r.get("section_title") or ""),
                "category": str(r.get("category") or "general"),
                "content": str(r.get("content") or ""),
                "score": round(float(r.get("score") or 0.0), 6),
                "source": "supabase_hybrid",
            }
            for r in rows[:top_k]
            if r.get("content")
        ]
    except Exception as exc:
        logger.warning("Supabase match_kb_chunks_hybrid unavailable: %s", exc.__class__.__name__)
        return []
