"""Persistent Per-Project RFP Thread Store synced 2-way with Supabase `public.rfp_projects` (RLS).

- Authenticated users start clean (`0` demo clutter) and automatically receive 1-click Handoffs from App #2 (AccountPilot)!
- Unauthenticated public visitors (`demo-public`) get 2 synthetic Indonesian enterprise demo RFPs to explore safely.
"""

from __future__ import annotations

import json
import re
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

from app.core.config import Settings, get_settings
from app.schemas.rfp import PortfolioMetrics, ProjectRecord, RfpAnalysisResult

_VALID_STAGES = {"INTAKE", "SHREDDED", "SOLUTIONING", "DEAL_DESK", "READY"}
_PREC_STOPWORDS = {
    "dan", "yang", "untuk", "dari", "pada", "dengan", "atau", "dalam", "akan", "tidak", "dapat",
    "ini", "itu", "oleh", "sebagai", "serta", "juga", "the", "and", "for", "with", "from", "that",
    "this", "are", "was", "were", "has", "have", "per", "pt", "tbk", "kak", "tor", "rfp", "proyek",
}


def _simple_tokens(text: str) -> set[str]:
    words = re.findall(r"[a-z0-9][a-z0-9\-/+]{1,}", (text or "").lower())
    return {w for w in words if w not in _PREC_STOPWORDS and len(w) >= 2}


class ProjectStore:
    """Stores KAK / TOR / RFP / Email deal threads locally + syncs 2-way with Supabase `rfp_projects`."""

    def __init__(self, db_path: Path | None = None, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()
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
                    current_stage TEXT NOT NULL DEFAULT 'INTAKE',
                    discussion_json TEXT NOT NULL DEFAULT '[]',
                    shred_summary_json TEXT,
                    outcome_status TEXT NOT NULL DEFAULT '',
                    outcome_reason TEXT NOT NULL DEFAULT '',
                    ppn_pct REAL NOT NULL DEFAULT 11.0,
                    usd_fx_rate REAL NOT NULL DEFAULT 16000.0,
                    chunk_count INTEGER NOT NULL DEFAULT 0,
                    ocr_pages_count INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            # Auto-migrate existing v5.0 local SQLite tables safely
            existing_cols = {
                row["name"] for row in conn.execute("PRAGMA table_info(rfp_projects)").fetchall()
            }
            migrations = [
                ("current_stage", "TEXT NOT NULL DEFAULT 'INTAKE'"),
                ("discussion_json", "TEXT NOT NULL DEFAULT '[]'"),
                ("shred_summary_json", "TEXT"),
                ("outcome_status", "TEXT NOT NULL DEFAULT ''"),
                ("outcome_reason", "TEXT NOT NULL DEFAULT ''"),
                ("ppn_pct", "REAL NOT NULL DEFAULT 11.0"),
                ("usd_fx_rate", "REAL NOT NULL DEFAULT 16000.0"),
                ("chunk_count", "INTEGER NOT NULL DEFAULT 0"),
                ("ocr_pages_count", "INTEGER NOT NULL DEFAULT 0"),
            ]
            for col_name, col_def in migrations:
                if col_name not in existing_cols:
                    conn.execute(f"ALTER TABLE rfp_projects ADD COLUMN {col_name} {col_def}")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_projects_user ON rfp_projects(user_id, updated_at DESC)")
            conn.execute("CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)")

    def _sb_headers(self, access_token: str) -> dict[str, str]:
        return {
            "apikey": self.settings.supabase_publishable_key,
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates,return=minimal",
        }

    def _seed_demo_projects_if_empty(self, user_id: str) -> None:
        if user_id != "demo-public":
            return
        with self._connect() as conn:
            seeded = conn.execute("SELECT value FROM app_meta WHERE key = 'demo_v5_seeded'").fetchone()
            if seeded:
                return
            count = conn.execute("SELECT COUNT(*) FROM rfp_projects WHERE user_id = ?", (user_id,)).fetchone()[0]
            if count > 0:
                conn.execute("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('demo_v5_seeded', '1')")
                return

        samples_dir = self.settings.data_dir / "sample_rfps"
        seeds = [
            (
                "PRJ-DEMO-BANK",
                "KAK Bank Nusantara — Sovereign Hybrid Cloud, SD-WAN 45 Cabang & SOC 24x7",
                "PT Bank Nusantara Digital Tbk",
                "kak",
                "kak_bank_hybrid_cloud_id.md",
            ),
            (
                "PRJ-DEMO-MINE",
                "TOR Borneo Mining — Private 5G Site Tambang & Industrial Edge IoT",
                "PT Borneo Resource Mining",
                "tor",
                "tor_mining_private_5g_id.md",
            ),
        ]
        now = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            for pid, title, client, itype, fname in seeds:
                fpath = samples_dir / fname
                text = (
                    fpath.read_text(encoding="utf-8")
                    if fpath.exists()
                    else f"KAK/TOR Enterprise untuk {client}: kebutuhan modernisasi konektivitas, cloud domestik patuh UU PDP, SLA 99.95%, kontrak 36 bulan."
                )
                sources = [{"filename": fname, "source_type": itype, "page_count": 1, "char_count": len(text), "excerpt": text[:280]}]
                conn.execute(
                    """
                    INSERT OR IGNORE INTO rfp_projects (
                        id, user_id, title, client_label, input_type, output_language, currency,
                        brief_text, sources_json, blueprint_json, net_tco, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, 'id', 'IDR', ?, ?, NULL, NULL, ?, ?)
                    """,
                    (pid, user_id, title, client, itype, text, json.dumps(sources), now, now),
                )
            conn.execute("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('demo_v5_seeded', '1')")

    def _parse_analysis(self, raw_bp: Any) -> RfpAnalysisResult | None:
        if not raw_bp:
            return None
        try:
            obj = json.loads(raw_bp) if isinstance(raw_bp, str) else raw_bp
            if isinstance(obj, dict) and obj.get("run_id"):
                return RfpAnalysisResult.model_validate(obj)
        except Exception:
            return None
        return None

    def _dict_to_record(self, d: dict[str, Any]) -> ProjectRecord:
        pid = str(d.get("id") or "")
        title = str(d.get("title") or "Untitled Project")
        is_handoff = pid.startswith("rfp-handoff-") or "[pitch handoff]" in title.lower()
        raw_sources = d.get("sources") if "sources" in d else d.get("sources_json")
        if isinstance(raw_sources, str):
            try:
                raw_sources = json.loads(raw_sources)
            except Exception:
                raw_sources = []
        analysis = self._parse_analysis(d.get("analysis") if "analysis" in d else d.get("blueprint_json"))
        raw_discussion = d.get("discussion") if "discussion" in d else d.get("discussion_json")
        if isinstance(raw_discussion, str):
            try:
                raw_discussion = json.loads(raw_discussion)
            except Exception:
                raw_discussion = []
        raw_shred = d.get("shred_summary") if "shred_summary" in d else d.get("shred_summary_json")
        if isinstance(raw_shred, str):
            try:
                raw_shred = json.loads(raw_shred)
            except Exception:
                raw_shred = None
        if not isinstance(raw_shred, dict):
            raw_shred = None

        raw_stage = str(d.get("current_stage") or "INTAKE").upper()
        stage = raw_stage if raw_stage in _VALID_STAGES else "INTAKE"

        try:
            ppn_pct = float(d["ppn_pct"]) if d.get("ppn_pct") is not None else (analysis.ppn_pct if analysis else 11.0)
        except (TypeError, ValueError):
            ppn_pct = 11.0
        try:
            usd_fx_rate = (
                float(d["usd_fx_rate"]) if d.get("usd_fx_rate") is not None else (analysis.usd_fx_rate if analysis else 16000.0)
            )
        except (TypeError, ValueError):
            usd_fx_rate = 16000.0
        if usd_fx_rate <= 0:
            usd_fx_rate = 16000.0
        try:
            chunk_count = int(d["chunk_count"]) if d.get("chunk_count") is not None else 0
        except (TypeError, ValueError):
            chunk_count = 0
        try:
            ocr_pages_count = int(d["ocr_pages_count"]) if d.get("ocr_pages_count") is not None else 0
        except (TypeError, ValueError):
            ocr_pages_count = 0

        net_tco = d.get("net_tco")
        if analysis and analysis.net_tco_idr > 0:
            net_tco = analysis.net_tco_idr if d.get("currency", "IDR") == "IDR" else analysis.net_tco_usd
        return ProjectRecord(
            id=pid,
            user_id=str(d.get("user_id") or ""),
            title=title,
            client_label=str(d.get("client_label") or ""),
            input_type=str(d.get("input_type") or ("handoff" if is_handoff else "kak")),
            output_language="en" if d.get("output_language") == "en" else "id",
            currency="USD" if d.get("currency") == "USD" else "IDR",
            brief_text=str(d.get("brief_text") or ""),
            sources=raw_sources if isinstance(raw_sources, list) else [],
            analysis=analysis,
            net_tco=float(net_tco) if net_tco is not None else None,
            source_origin="accountpilot_handoff" if is_handoff else "rfp_architect",
            current_stage=stage,  # type: ignore[arg-type]
            discussion=raw_discussion if isinstance(raw_discussion, list) else [],
            shred_summary=raw_shred,
            outcome_status=str(d.get("outcome_status") or ""),
            outcome_reason=str(d.get("outcome_reason") or ""),
            ppn_pct=ppn_pct,
            usd_fx_rate=usd_fx_rate,
            chunk_count=max(0, chunk_count),
            ocr_pages_count=max(0, ocr_pages_count),
            created_at=str(d.get("created_at") or ""),
            updated_at=str(d.get("updated_at") or ""),
        )

    def _pull_supabase_projects(self, user_id: str, access_token: str) -> None:
        """Pull user's `rfp_projects` from Supabase RLS (including AccountPilot App #2 handoffs!) into local cache."""
        if user_id == "demo-public" or not (access_token and self.settings.supabase_configured):
            return
        url = (
            f"{self.settings.supabase_url.rstrip('/')}/rest/v1/rfp_projects"
            f"?select=*&order=updated_at.desc&limit=80"
        )
        try:
            with httpx.Client(timeout=6.0) as client:
                resp = client.get(url, headers=self._sb_headers(access_token))
            if resp.status_code != 200:
                return
            rows = resp.json() or []
            with self._connect() as conn:
                for r in rows:
                    pid = str(r.get("id") or "")
                    if not pid:
                        continue
                    existing = conn.execute("SELECT updated_at FROM rfp_projects WHERE id = ? AND user_id = ?", (pid, user_id)).fetchone()
                    rem_upd = str(r.get("updated_at") or "")
                    if existing and existing["updated_at"] >= rem_upd:
                        continue
                    bp_val = r.get("blueprint_json")
                    bp_str = json.dumps(bp_val) if isinstance(bp_val, dict) else (bp_val if isinstance(bp_val, str) else None)
                    src_val = r.get("sources_json") or []
                    src_str = json.dumps(src_val) if not isinstance(src_val, str) else src_val
                    disc_val = r.get("discussion_json")
                    disc_str = json.dumps(disc_val, ensure_ascii=False) if isinstance(disc_val, list) else (disc_val if isinstance(disc_val, str) else None)
                    shred_val = r.get("shred_summary_json")
                    shred_str = json.dumps(shred_val, ensure_ascii=False) if isinstance(shred_val, dict) else (shred_val if isinstance(shred_val, str) else None)
                    raw_stage = str(r.get("current_stage") or "INTAKE").upper()
                    stage_val = raw_stage if raw_stage in _VALID_STAGES else "INTAKE"
                    conn.execute(
                        """
                        INSERT INTO rfp_projects (
                            id, user_id, title, client_label, input_type, output_language, currency,
                            brief_text, sources_json, blueprint_json, net_tco,
                            current_stage, discussion_json, shred_summary_json,
                            outcome_status, outcome_reason, ppn_pct, usd_fx_rate,
                            chunk_count, ocr_pages_count, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT(id) DO UPDATE SET
                            title = excluded.title,
                            client_label = excluded.client_label,
                            input_type = excluded.input_type,
                            output_language = excluded.output_language,
                            currency = excluded.currency,
                            brief_text = excluded.brief_text,
                            sources_json = excluded.sources_json,
                            blueprint_json = excluded.blueprint_json,
                            net_tco = excluded.net_tco,
                            current_stage = COALESCE(NULLIF(excluded.current_stage, ''), rfp_projects.current_stage),
                            discussion_json = CASE WHEN ? THEN excluded.discussion_json ELSE rfp_projects.discussion_json END,
                            shred_summary_json = CASE WHEN ? THEN excluded.shred_summary_json ELSE rfp_projects.shred_summary_json END,
                            outcome_status = CASE WHEN ? THEN excluded.outcome_status ELSE rfp_projects.outcome_status END,
                            outcome_reason = CASE WHEN ? THEN excluded.outcome_reason ELSE rfp_projects.outcome_reason END,
                            ppn_pct = CASE WHEN ? THEN excluded.ppn_pct ELSE rfp_projects.ppn_pct END,
                            usd_fx_rate = CASE WHEN ? THEN excluded.usd_fx_rate ELSE rfp_projects.usd_fx_rate END,
                            chunk_count = CASE WHEN ? THEN excluded.chunk_count ELSE rfp_projects.chunk_count END,
                            ocr_pages_count = CASE WHEN ? THEN excluded.ocr_pages_count ELSE rfp_projects.ocr_pages_count END,
                            updated_at = excluded.updated_at
                        """,
                        (
                            pid,
                            user_id,
                            str(r.get("title") or "Untitled RFP"),
                            str(r.get("client_label") or ""),
                            str(r.get("input_type") or "rfp"),
                            str(r.get("output_language") or "id"),
                            str(r.get("currency") or "IDR"),
                            str(r.get("brief_text") or ""),
                            src_str,
                            bp_str,
                            float(r["net_tco"]) if r.get("net_tco") is not None else None,
                            stage_val,
                            disc_str if disc_str is not None else "[]",
                            shred_str,
                            str(r.get("outcome_status") or ""),
                            str(r.get("outcome_reason") or ""),
                            float(r["ppn_pct"]) if r.get("ppn_pct") is not None else 11.0,
                            float(r["usd_fx_rate"]) if r.get("usd_fx_rate") is not None else 16000.0,
                            int(r["chunk_count"]) if r.get("chunk_count") is not None else 0,
                            int(r["ocr_pages_count"]) if r.get("ocr_pages_count") is not None else 0,
                            str(r.get("created_at") or rem_upd or datetime.now(timezone.utc).isoformat()),
                            rem_upd or datetime.now(timezone.utc).isoformat(),
                            1 if "discussion_json" in r and disc_str is not None else 0,
                            1 if "shred_summary_json" in r else 0,
                            1 if "outcome_status" in r else 0,
                            1 if "outcome_reason" in r else 0,
                            1 if "ppn_pct" in r and r.get("ppn_pct") is not None else 0,
                            1 if "usd_fx_rate" in r and r.get("usd_fx_rate") is not None else 0,
                            1 if "chunk_count" in r and r.get("chunk_count") is not None else 0,
                            1 if "ocr_pages_count" in r and r.get("ocr_pages_count") is not None else 0,
                        ),
                    )
        except Exception:
            pass

    def _push_supabase_project(self, rec: ProjectRecord, access_token: str) -> None:
        if rec.user_id == "demo-public" or not (access_token and self.settings.supabase_configured):
            return
        url = f"{self.settings.supabase_url.rstrip('/')}/rest/v1/rfp_projects"
        base_payload = {
            "id": rec.id,
            "user_id": rec.user_id,
            "title": rec.title,
            "client_label": rec.client_label,
            "input_type": rec.input_type,
            "output_language": rec.output_language,
            "currency": rec.currency,
            "brief_text": rec.brief_text,
            "sources_json": rec.sources,
            "blueprint_json": rec.analysis.model_dump() if rec.analysis else None,
            "net_tco": rec.net_tco,
            "created_at": rec.created_at,
            "updated_at": rec.updated_at,
        }
        v6_payload = {
            **base_payload,
            "current_stage": rec.current_stage,
            "discussion_json": rec.discussion,
            "shred_summary_json": rec.shred_summary,
            "outcome_status": rec.outcome_status,
            "outcome_reason": rec.outcome_reason,
            "ppn_pct": rec.ppn_pct,
            "usd_fx_rate": rec.usd_fx_rate,
            "chunk_count": rec.chunk_count,
            "ocr_pages_count": rec.ocr_pages_count,
        }
        try:
            with httpx.Client(timeout=6.0) as client:
                resp = client.post(url, headers=self._sb_headers(access_token), json=v6_payload)
                if resp.status_code == 400:
                    client.post(url, headers=self._sb_headers(access_token), json=base_payload)
        except Exception:
            pass

    def list_projects(self, user_id: str, access_token: str = "") -> list[ProjectRecord]:
        self._seed_demo_projects_if_empty(user_id)
        self._pull_supabase_projects(user_id, access_token)
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM rfp_projects WHERE user_id = ? ORDER BY updated_at DESC",
                (user_id,),
            ).fetchall()
        return [self._dict_to_record(dict(r)) for r in rows]

    def get_project(self, user_id: str, project_id: str, access_token: str = "") -> ProjectRecord | None:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM rfp_projects WHERE id = ? AND user_id = ?", (project_id, user_id)).fetchone()
        if not row and access_token:
            self._pull_supabase_projects(user_id, access_token)
            with self._connect() as conn:
                row = conn.execute("SELECT * FROM rfp_projects WHERE id = ? AND user_id = ?", (project_id, user_id)).fetchone()
        return self._dict_to_record(dict(row)) if row else None

    def create_project(
        self,
        user_id: str,
        title: str,
        client_label: str = "",
        input_type: str = "kak",
        output_language: str = "id",
        currency: str = "IDR",
        brief_text: str = "",
        sources: list[dict[str, Any]] | None = None,
        access_token: str = "",
    ) -> ProjectRecord:
        pid = f"PRJ-{uuid.uuid4().hex[:8].upper()}"
        now = datetime.now(timezone.utc).isoformat()
        src_list = sources or []
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO rfp_projects (
                    id, user_id, title, client_label, input_type, output_language, currency,
                    brief_text, sources_json, blueprint_json, net_tco, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)
                """,
                (
                    pid,
                    user_id,
                    title.strip() or "New Enterprise RFP",
                    client_label.strip(),
                    input_type,
                    output_language,
                    currency,
                    brief_text,
                    json.dumps(src_list, ensure_ascii=False),
                    now,
                    now,
                ),
            )
        rec = self.get_project(user_id, pid)
        assert rec is not None
        self._push_supabase_project(rec, access_token)
        return rec

    def update_project(
        self,
        user_id: str,
        project_id: str,
        *,
        title: str | None = None,
        client_label: str | None = None,
        output_language: str | None = None,
        currency: str | None = None,
        brief_text: str | None = None,
        sources: list[dict[str, Any]] | None = None,
        analysis: RfpAnalysisResult | None = None,
        access_token: str = "",
    ) -> ProjectRecord | None:
        existing = self.get_project(user_id, project_id, access_token=access_token)
        if not existing:
            return None

        next_title = title if title is not None else existing.title
        next_client = client_label if client_label is not None else existing.client_label
        next_lang = output_language if output_language is not None else existing.output_language
        next_cur = currency if currency is not None else existing.currency
        next_brief = brief_text if brief_text is not None else existing.brief_text
        next_sources = sources if sources is not None else existing.sources
        next_analysis = analysis if analysis is not None else existing.analysis

        next_tco = existing.net_tco
        if next_analysis is not None:
            next_tco = next_analysis.net_tco_idr if next_cur == "IDR" else next_analysis.net_tco_usd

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
                    json.dumps(next_sources, ensure_ascii=False),
                    next_analysis.model_dump_json() if next_analysis else None,
                    next_tco,
                    now,
                    project_id,
                    user_id,
                ),
            )
        updated = self.get_project(user_id, project_id)
        if updated:
            self._push_supabase_project(updated, access_token)
        return updated

    def update_project_fields(
        self,
        user_id: str,
        project_id: str,
        access_token: str = "",
        **fields: Any,
    ) -> ProjectRecord | None:
        """Update arbitrary v6.0 project fields cleanly in SQLite + best-effort Supabase PATCH."""
        existing = self.get_project(user_id, project_id, access_token=access_token)
        if not existing:
            return None

        col_updates: dict[str, Any] = {}
        sb_patch: dict[str, Any] = {}
        base_cols = {
            "title", "client_label", "input_type", "output_language", "currency",
            "brief_text", "sources_json", "blueprint_json", "net_tco", "updated_at",
        }

        for key, val in fields.items():
            if key in ("title", "client_label", "input_type", "output_language", "currency", "brief_text", "outcome_status", "outcome_reason"):
                col_updates[key] = str(val or "")
                sb_patch[key] = col_updates[key]
            elif key == "current_stage":
                st = str(val or "INTAKE").upper()
                if st not in _VALID_STAGES:
                    st = "INTAKE"
                col_updates["current_stage"] = st
                sb_patch["current_stage"] = st
            elif key in ("sources", "sources_json"):
                parsed = val if isinstance(val, list) else (json.loads(val) if isinstance(val, str) and val else [])
                col_updates["sources_json"] = json.dumps(parsed, ensure_ascii=False)
                sb_patch["sources_json"] = parsed
            elif key in ("discussion", "discussion_json"):
                parsed = val if isinstance(val, list) else (json.loads(val) if isinstance(val, str) and val else [])
                col_updates["discussion_json"] = json.dumps(parsed, ensure_ascii=False)
                sb_patch["discussion_json"] = parsed
            elif key in ("shred_summary", "shred_summary_json"):
                if val is None:
                    col_updates["shred_summary_json"] = None
                    sb_patch["shred_summary_json"] = None
                else:
                    parsed = val if isinstance(val, dict) else (json.loads(val) if isinstance(val, str) and val else None)
                    col_updates["shred_summary_json"] = json.dumps(parsed, ensure_ascii=False) if parsed is not None else None
                    sb_patch["shred_summary_json"] = parsed
            elif key in ("analysis", "blueprint_json"):
                if val is None:
                    col_updates["blueprint_json"] = None
                    sb_patch["blueprint_json"] = None
                elif isinstance(val, RfpAnalysisResult):
                    col_updates["blueprint_json"] = val.model_dump_json()
                    sb_patch["blueprint_json"] = val.model_dump()
                    eff_cur = col_updates.get("currency", existing.currency)
                    nt = val.net_tco_idr if eff_cur == "IDR" else val.net_tco_usd
                    col_updates["net_tco"] = float(nt)
                    sb_patch["net_tco"] = float(nt)
                elif isinstance(val, dict):
                    col_updates["blueprint_json"] = json.dumps(val, ensure_ascii=False)
                    sb_patch["blueprint_json"] = val
                elif isinstance(val, str):
                    col_updates["blueprint_json"] = val
                    try:
                        sb_patch["blueprint_json"] = json.loads(val)
                    except Exception:
                        sb_patch["blueprint_json"] = None
            elif key == "net_tco":
                col_updates["net_tco"] = float(val) if val is not None else None
                sb_patch["net_tco"] = col_updates["net_tco"]
            elif key in ("ppn_pct", "usd_fx_rate"):
                if val is not None:
                    col_updates[key] = float(val)
                    sb_patch[key] = float(val)
            elif key in ("chunk_count", "ocr_pages_count"):
                if val is not None:
                    col_updates[key] = max(0, int(val))
                    sb_patch[key] = max(0, int(val))

        if not col_updates:
            return existing

        now = datetime.now(timezone.utc).isoformat()
        col_updates["updated_at"] = now
        sb_patch["updated_at"] = now

        set_clause = ", ".join(f"{col} = ?" for col in col_updates)
        params = list(col_updates.values()) + [project_id, user_id]
        with self._connect() as conn:
            conn.execute(f"UPDATE rfp_projects SET {set_clause} WHERE id = ? AND user_id = ?", params)

        if user_id != "demo-public" and access_token and self.settings.supabase_configured:
            url = f"{self.settings.supabase_url.rstrip('/')}/rest/v1/rfp_projects?id=eq.{project_id}"
            headers = {
                "apikey": self.settings.supabase_publishable_key,
                "Authorization": f"Bearer {access_token}",
                "Content-Type": "application/json",
                "Prefer": "return=minimal",
            }
            try:
                with httpx.Client(timeout=6.0) as client:
                    resp = client.patch(url, headers=headers, json=sb_patch)
                    if resp.status_code == 400:
                        safe_patch = {k: v for k, v in sb_patch.items() if k in base_cols}
                        if safe_patch:
                            client.patch(url, headers=headers, json=safe_patch)
            except Exception:
                pass

        return self.get_project(user_id, project_id)

    def find_precedent_projects(
        self,
        user_id: str,
        query_text: str,
        exclude_project_id: str = "",
        limit: int = 3,
    ) -> list[dict[str, Any]]:
        """Find similar analyzed/closed RFP projects using token overlap, boosting 'Won' outcomes."""
        q_tokens = _simple_tokens(query_text)
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM rfp_projects WHERE user_id = ? ORDER BY updated_at DESC LIMIT 80",
                (user_id,),
            ).fetchall()

        scored: list[tuple[float, dict[str, Any]]] = []
        for row in rows:
            rec = self._dict_to_record(dict(row))
            if exclude_project_id and rec.id == exclude_project_id:
                continue
            if not rec.analysis and not rec.outcome_status:
                continue

            industry = rec.analysis.detected_industry if rec.analysis else ""
            doc_text = " ".join(
                [
                    rec.title,
                    rec.client_label,
                    industry,
                    rec.brief_text[:1200],
                    rec.outcome_status,
                    rec.outcome_reason,
                ]
            )
            doc_tokens = _simple_tokens(doc_text)
            if not doc_tokens:
                continue
            if q_tokens:
                overlap = len(q_tokens & doc_tokens)
                denom = max(1, min(len(q_tokens), len(doc_tokens)))
                base_sim = overlap / denom
            else:
                base_sim = 0.1

            is_won = rec.outcome_status.lower() == "won"
            is_lost = rec.outcome_status.lower().startswith("lost")
            boost = 0.35 if is_won else (0.05 if is_lost else 0.0)
            score = round(min(1.5, base_sim + boost), 3)
            if q_tokens and base_sim <= 0.0 and not is_won:
                continue

            scored.append(
                (
                    score,
                    {
                        "project_id": rec.id,
                        "title": rec.title,
                        "client_label": rec.client_label or rec.title,
                        "industry": industry or "Enterprise",
                        "outcome_status": rec.outcome_status or "Analyzed",
                        "outcome_reason": rec.outcome_reason,
                        "contract_months": rec.analysis.contract_months if rec.analysis else 36,
                        "net_tco_idr": round(rec.analysis.net_tco_idr, 0) if rec.analysis else float(rec.net_tco or 0.0),
                        "blended_margin_pct": rec.analysis.blended_margin_pct if rec.analysis else None,
                        "bid_readiness_score": rec.analysis.bid_readiness_score if rec.analysis else None,
                        "similarity_score": score,
                        "summary": (
                            f"{rec.title} ({rec.outcome_status or 'Analyzed'})"
                            + (f" — {rec.outcome_reason[:140]}" if rec.outcome_reason else "")
                        ),
                    },
                )
            )

        scored.sort(key=lambda pair: pair[0], reverse=True)
        return [item for _, item in scored[: max(1, limit)]]

    def delete_project(self, user_id: str, project_id: str, access_token: str = "") -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM rfp_projects WHERE id = ? AND user_id = ?", (project_id, user_id))
            deleted = cur.rowcount > 0
        if user_id != "demo-public" and access_token and self.settings.supabase_configured:
            try:
                url = f"{self.settings.supabase_url.rstrip('/')}/rest/v1/rfp_projects?id=eq.{project_id}"
                with httpx.Client(timeout=5.0) as client:
                    r = client.delete(url, headers=self._sb_headers(access_token))
                    if r.status_code in (200, 204):
                        deleted = True
            except Exception:
                pass
        return deleted

    def compute_metrics(self, projects: list[ProjectRecord]) -> PortfolioMetrics:
        total_tco = 0.0
        scores: list[int] = []
        margins: list[float] = []
        strong = 0
        cond = 0
        draft = 0
        handoffs = 0
        for p in projects:
            if p.source_origin == "accountpilot_handoff":
                handoffs += 1
            if p.analysis:
                total_tco += p.analysis.net_tco_idr
                scores.append(p.analysis.bid_readiness_score)
                margins.append(p.analysis.blended_margin_pct)
                if p.analysis.bid_recommendation == "Strong Bid":
                    strong += 1
                else:
                    cond += 1
            else:
                if p.net_tco:
                    total_tco += p.net_tco
                draft += 1
        return PortfolioMetrics(
            total_projects=len(projects),
            total_net_tco_idr=round(total_tco, 0),
            avg_bid_readiness=round(sum(scores) / len(scores)) if scores else None,
            avg_margin_pct=round(sum(margins) / len(margins), 1) if margins else None,
            strong_bid_count=strong,
            conditional_count=cond,
            draft_count=draft,
            handoff_count=handoffs,
        )
