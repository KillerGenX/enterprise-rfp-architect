"""Persistent Per-Project Thread History Store (Isolated by user_id)."""

from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path

from app.core.config import get_settings


class ProjectStore:
    """Stores KAK / TOR / Email / RFP deal threads per user so history persists across sessions."""

    def __init__(self, db_path: Path | None = None) -> None:
        self.settings = get_settings()
        self.db_path = db_path or self.settings.storage_db_path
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
                CREATE TABLE IF NOT EXISTS rfp_projects (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    title TEXT NOT NULL,
                    client_label TEXT NOT NULL DEFAULT '',
                    input_type TEXT NOT NULL DEFAULT 'kak',
                    output_language TEXT NOT NULL DEFAULT 'id',
                    currency TEXT NOT NULL DEFAULT 'IDR',
                    brief_text TEXT NOT NULL DEFAULT '',
                    sources_json TEXT NOT NULL DEFAULT '[]',
                    blueprint_json TEXT,
                    net_tco REAL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            conn.execute("CREATE INDEX IF NOT EXISTS idx_projects_user ON rfp_projects(user_id, updated_at DESC)")
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS app_meta (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                )
                """
            )

    def _seed_demo_projects_if_empty(self, user_id: str) -> None:
        if user_id != "demo-public":
            return
        with self._connect() as conn:
            seeded = conn.execute(
                "SELECT value FROM app_meta WHERE key = 'demo_projects_seeded'"
            ).fetchone()
            if seeded:
                return
            count = conn.execute(
                "SELECT COUNT(*) FROM rfp_projects WHERE user_id = ?", (user_id,)
            ).fetchone()[0]
            if count > 0:
                conn.execute("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('demo_projects_seeded', '1')")
                return

        samples_dir = self.settings.data_dir / "sample_rfps"
        seeds = [
            (
                "PRJ-DEMO-BANK",
                "KAK Bank Nusantara — Hybrid Cloud & SD-WAN",
                "PT Bank Nusantara Digital Tbk",
                "kak",
                "kak_bank_hybrid_cloud_id.md",
            ),
            (
                "PRJ-DEMO-MINE",
                "TOR Borneo Mining — Private 5G & Edge AI",
                "PT Borneo Resource Mining",
                "tor",
                "tor_mining_private_5g_id.md",
            ),
            (
                "PRJ-DEMO-RETAIL",
                "Email Scoping — PT Ritel Nusantara (40 Gerai)",
                "PT Ritel Nusantara Jaya",
                "email_thread",
                "email_thread_retail_ai_id.txt",
            ),
        ]
        now = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            for pid, title, client, itype, fname in seeds:
                fpath = samples_dir / fname
                text = fpath.read_text(encoding="utf-8") if fpath.exists() else ""
                sources = [{"filename": fname, "source_type": itype, "page_count": 1, "char_count": len(text)}]
                conn.execute(
                    """
                    INSERT OR IGNORE INTO rfp_projects (
                        id, user_id, title, client_label, input_type, output_language, currency,
                        brief_text, sources_json, blueprint_json, net_tco, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, 'id', 'IDR', ?, ?, NULL, NULL, ?, ?)
                    """,
                    (pid, user_id, title, client, itype, text, json.dumps(sources), now, now),
                )
            conn.execute("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('demo_projects_seeded', '1')")

    def _row_to_dict(self, row: sqlite3.Row) -> dict:
        return {
            "id": row["id"],
            "user_id": row["user_id"],
            "title": row["title"],
            "client_label": row["client_label"],
            "input_type": row["input_type"],
            "output_language": row["output_language"],
            "currency": row["currency"],
            "brief_text": row["brief_text"],
            "sources": json.loads(row["sources_json"] or "[]"),
            "blueprint": json.loads(row["blueprint_json"]) if row["blueprint_json"] else None,
            "net_tco": row["net_tco"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }

    def list_projects(self, user_id: str) -> list[dict]:
        self._seed_demo_projects_if_empty(user_id)
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM rfp_projects WHERE user_id = ? ORDER BY updated_at DESC",
                (user_id,),
            ).fetchall()
        return [self._row_to_dict(r) for r in rows]

    def get_project(self, user_id: str, project_id: str) -> dict | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM rfp_projects WHERE id = ? AND user_id = ?",
                (project_id, user_id),
            ).fetchone()
        return self._row_to_dict(row) if row else None

    def create_project(
        self,
        user_id: str,
        title: str,
        client_label: str = "",
        input_type: str = "kak",
        output_language: str = "id",
        currency: str = "IDR",
        brief_text: str = "",
    ) -> dict:
        pid = f"PRJ-{uuid.uuid4().hex[:8].upper()}"
        now = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO rfp_projects (
                    id, user_id, title, client_label, input_type, output_language, currency,
                    brief_text, sources_json, blueprint_json, net_tco, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', NULL, NULL, ?, ?)
                """,
                (pid, user_id, title.strip() or "New Enterprise Project", client_label.strip(), input_type, output_language, currency, brief_text, now, now),
            )
        return self.get_project(user_id, pid)  # type: ignore[return-value]

    def update_project(
        self,
        user_id: str,
        project_id: str,
        title: str | None = None,
        client_label: str | None = None,
        output_language: str | None = None,
        currency: str | None = None,
        brief_text: str | None = None,
        sources: list[dict] | None = None,
        blueprint: dict | None = None,
    ) -> dict | None:
        existing = self.get_project(user_id, project_id)
        if not existing:
            return None

        next_title = title if title is not None else existing["title"]
        next_client = client_label if client_label is not None else existing["client_label"]
        next_lang = output_language if output_language is not None else existing["output_language"]
        next_cur = currency if currency is not None else existing["currency"]
        next_brief = brief_text if brief_text is not None else existing["brief_text"]
        next_sources = sources if sources is not None else existing["sources"]
        next_bp = blueprint if blueprint is not None else existing["blueprint"]

        next_tco = existing["net_tco"]
        if next_bp and isinstance(next_bp, dict):
            fin = next_bp.get("tco_financials")
            if isinstance(fin, dict) and fin.get("net_contract_tco") is not None:
                next_tco = float(fin["net_contract_tco"])
            if not next_client and next_bp.get("client_label"):
                next_client = str(next_bp["client_label"])

        now = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            conn.execute(
                """
                UPDATE rfp_projects
                SET title = ?, client_label = ?, output_language = ?, currency = ?,
                    brief_text = ?, sources_json = ?, blueprint_json = ?, net_tco = ?, updated_at = ?
                WHERE id = ? AND user_id = ?
                """,
                (
                    next_title,
                    next_client,
                    next_lang,
                    next_cur,
                    next_brief,
                    json.dumps(next_sources),
                    json.dumps(next_bp) if next_bp is not None else None,
                    next_tco,
                    now,
                    project_id,
                    user_id,
                ),
            )
        return self.get_project(user_id, project_id)

    def delete_project(self, user_id: str, project_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute(
                "DELETE FROM rfp_projects WHERE id = ? AND user_id = ?",
                (project_id, user_id),
            )
        return cur.rowcount > 0
