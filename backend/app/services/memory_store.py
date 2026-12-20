"""Cumulative AI Learning Memory Store (`public.agent_memory` — 100% Shared with App #2 AccountPilot).

Every KAK/TOR upload, Commercial BoQ/margin edit, architect note, and company profile update compounds
into institutional memory in Supabase so BOTH App #1 and App #2 get progressively smarter on every run.
"""

from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

from app.core.config import Settings, get_settings


class CumulativeMemoryStore:
    """Stores per-user AI learnings in local SQLite + syncs 2-way with Supabase `public.agent_memory`."""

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
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS agent_memory (
                    memory_id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    account_id TEXT NOT NULL DEFAULT '',
                    company_name TEXT NOT NULL DEFAULT '',
                    industry TEXT NOT NULL DEFAULT '',
                    memory_type TEXT NOT NULL DEFAULT 'rfp_learning',
                    summary TEXT NOT NULL,
                    detail_json TEXT NOT NULL DEFAULT '{}',
                    pinned INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_local_agent_memory_user
                    ON agent_memory (user_id, created_at DESC);
                """
            )
            cols = {row["name"] for row in conn.execute("PRAGMA table_info(agent_memory)").fetchall()}
            if "pinned" not in cols:
                conn.execute("ALTER TABLE agent_memory ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0")
            conn.execute(
                """
                CREATE INDEX IF NOT EXISTS idx_local_agent_memory_user_pinned
                    ON agent_memory (user_id, pinned DESC, created_at DESC)
                """
            )

    def _sb_headers(self, access_token: str) -> dict[str, str]:
        return {
            "apikey": self.settings.supabase_publishable_key,
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates,return=minimal",
        }

    def record_memory(
        self,
        user_id: str,
        memory_type: str,
        summary: str,
        *,
        account_id: str = "",
        company_name: str = "",
        industry: str = "",
        detail: dict[str, Any] | None = None,
        pinned: bool = False,
        access_token: str = "",
    ) -> dict[str, Any]:
        clean_summary = " ".join((summary or "").split()).strip()[:600]
        if not clean_summary:
            return {}
        mem_id = f"mem-{uuid.uuid4().hex[:10]}"
        now = datetime.now(timezone.utc).isoformat()
        detail_obj = detail or {}
        is_pinned = bool(pinned)

        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO agent_memory
                    (memory_id, user_id, account_id, company_name, industry, memory_type, summary, detail_json, pinned, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    mem_id,
                    user_id,
                    account_id,
                    company_name,
                    industry,
                    memory_type,
                    clean_summary,
                    json.dumps(detail_obj, ensure_ascii=False),
                    1 if is_pinned else 0,
                    now,
                ),
            )

        synced = False
        if user_id != "demo-public" and access_token and self.settings.supabase_configured:
            payload = {
                "memory_id": mem_id,
                "user_id": user_id,
                "account_id": account_id,
                "company_name": company_name,
                "industry": industry,
                "memory_type": memory_type,
                "summary": clean_summary,
                "detail_json": detail_obj,
                "pinned": is_pinned,
                "created_at": now,
            }
            try:
                url = f"{self.settings.supabase_url.rstrip('/')}/rest/v1/agent_memory"
                with httpx.Client(timeout=5.0) as client:
                    resp = client.post(url, headers=self._sb_headers(access_token), json=payload)
                    if resp.status_code == 400:
                        payload.pop("pinned", None)
                        resp = client.post(url, headers=self._sb_headers(access_token), json=payload)
                    synced = resp.status_code in (200, 201, 204)
            except Exception:
                synced = False

        return {
            "memory_id": mem_id,
            "account_id": account_id,
            "company_name": company_name,
            "industry": industry,
            "memory_type": memory_type,
            "summary": clean_summary,
            "detail": detail_obj,
            "pinned": is_pinned,
            "created_at": now,
            "synced_to_supabase": synced,
        }

    def list_memories(
        self,
        user_id: str,
        access_token: str = "",
        limit: int = 30,
    ) -> tuple[list[dict[str, Any]], str]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM agent_memory WHERE user_id = ? ORDER BY pinned DESC, created_at DESC LIMIT ?",
                (user_id, limit),
            ).fetchall()
        local_items: list[dict[str, Any]] = []
        for r in rows:
            rd = dict(r)
            local_items.append(
                {
                    "memory_id": rd["memory_id"],
                    "account_id": rd.get("account_id", ""),
                    "company_name": rd.get("company_name", ""),
                    "industry": rd.get("industry", ""),
                    "memory_type": rd.get("memory_type", "rfp_learning"),
                    "summary": rd.get("summary", ""),
                    "detail": json.loads(rd.get("detail_json") or "{}"),
                    "pinned": bool(rd.get("pinned", 0)),
                    "created_at": rd.get("created_at", ""),
                }
            )

        sync_status = "demo_sandbox" if user_id == "demo-public" else "local_only"
        if user_id != "demo-public" and access_token and self.settings.supabase_configured:
            try:
                base_url = f"{self.settings.supabase_url.rstrip('/')}/rest/v1/agent_memory"
                url_with_pin = (
                    f"{base_url}?select=memory_id,account_id,company_name,industry,memory_type,summary,detail_json,pinned,created_at"
                    f"&order=pinned.desc,created_at.desc&limit={limit}"
                )
                url_legacy = (
                    f"{base_url}?select=memory_id,account_id,company_name,industry,memory_type,summary,detail_json,created_at"
                    f"&order=created_at.desc&limit={limit}"
                )
                with httpx.Client(timeout=6.0) as client:
                    resp = client.get(url_with_pin, headers=self._sb_headers(access_token))
                    if resp.status_code == 400:
                        resp = client.get(url_legacy, headers=self._sb_headers(access_token))
                if resp.status_code == 200:
                    sync_status = "supabase_live"
                    remote = resp.json() or []
                    seen = {m["memory_id"] for m in local_items}
                    for r in remote:
                        if r.get("memory_id") not in seen:
                            local_items.append(
                                {
                                    "memory_id": r["memory_id"],
                                    "account_id": r.get("account_id", ""),
                                    "company_name": r.get("company_name", ""),
                                    "industry": r.get("industry", ""),
                                    "memory_type": r.get("memory_type", "rfp_learning"),
                                    "summary": r.get("summary", ""),
                                    "detail": r.get("detail_json") or {},
                                    "pinned": bool(r.get("pinned", False)),
                                    "created_at": r.get("created_at", ""),
                                }
                            )
                    local_items.sort(
                        key=lambda x: (1 if x.get("pinned") else 0, str(x.get("created_at", ""))),
                        reverse=True,
                    )
                elif resp.status_code in (400, 404):
                    sync_status = "schema_missing"
            except Exception:
                sync_status = "local_only"

        return local_items[:limit], sync_status

    def pin_memory(
        self,
        user_id: str,
        memory_id: str,
        pinned: bool,
        access_token: str = "",
    ) -> dict[str, Any] | None:
        is_pinned = bool(pinned)
        with self._connect() as conn:
            cur = conn.execute(
                "UPDATE agent_memory SET pinned = ? WHERE user_id = ? AND memory_id = ?",
                (1 if is_pinned else 0, user_id, memory_id),
            )
            if cur.rowcount == 0:
                return None
            row = conn.execute(
                "SELECT * FROM agent_memory WHERE user_id = ? AND memory_id = ?",
                (user_id, memory_id),
            ).fetchone()
        if row is None:
            return None

        synced = False
        if user_id != "demo-public" and access_token and self.settings.supabase_configured:
            try:
                url = f"{self.settings.supabase_url.rstrip('/')}/rest/v1/agent_memory?memory_id=eq.{memory_id}"
                with httpx.Client(timeout=5.0) as client:
                    resp = client.patch(
                        url,
                        headers=self._sb_headers(access_token),
                        json={"pinned": is_pinned},
                    )
                    synced = resp.status_code in (200, 204)
            except Exception:
                synced = False

        rd = dict(row)
        return {
            "memory_id": rd["memory_id"],
            "account_id": rd.get("account_id", ""),
            "company_name": rd.get("company_name", ""),
            "industry": rd.get("industry", ""),
            "memory_type": rd.get("memory_type", "rfp_learning"),
            "summary": rd.get("summary", ""),
            "detail": json.loads(rd.get("detail_json") or "{}"),
            "pinned": bool(rd.get("pinned", 0)),
            "created_at": rd.get("created_at", ""),
            "synced_to_supabase": synced,
        }

    def record_edit_diff_learning(
        self,
        user_id: str,
        project_id: str,
        title: str,
        industry: str,
        before_items: list[dict[str, Any]],
        after_items: list[dict[str, Any]],
        before_disc: float,
        after_disc: float,
        before_months: int,
        after_months: int,
        access_token: str = "",
    ) -> dict[str, Any] | None:
        changes: list[str] = []

        b_disc = float(before_disc or 0.0)
        a_disc = float(after_disc or 0.0)
        if abs(a_disc - b_disc) >= 0.1:
            changes.append(f"Diskon {b_disc:.1f}% → {a_disc:.1f}%")

        b_mon = int(before_months or 0)
        a_mon = int(after_months or 0)
        if a_mon != b_mon:
            changes.append(f"Tenor {b_mon} bln → {a_mon} bln")

        def _sku_key(it: dict[str, Any]) -> str:
            sku = str(it.get("matched_sku") or "").strip().upper()
            return sku if sku else str(it.get("solution_name") or "").strip().lower()[:40]

        b_map = {_sku_key(it): it for it in (before_items or []) if _sku_key(it)}
        a_map = {_sku_key(it): it for it in (after_items or []) if _sku_key(it)}

        added_keys = [k for k in a_map if k not in b_map]
        removed_keys = [k for k in b_map if k not in a_map]

        if added_keys:
            added_lbls = [str(a_map[k].get("solution_name") or a_map[k].get("matched_sku") or k)[:32] for k in added_keys[:3]]
            changes.append(f"Tambah SKU: {', '.join(added_lbls)}")
        if removed_keys:
            rem_lbls = [str(b_map[k].get("solution_name") or b_map[k].get("matched_sku") or k)[:32] for k in removed_keys[:3]]
            changes.append(f"Hapus SKU: {', '.join(rem_lbls)}")

        margin_deltas: list[str] = []
        qty_deltas: list[str] = []
        for k in a_map:
            if k not in b_map:
                continue
            b_it, a_it = b_map[k], a_map[k]
            label = str(a_it.get("matched_sku") or a_it.get("solution_name") or k)[:20]
            b_mg = float(b_it.get("gross_margin_pct") or ((1.0 - float(b_it.get("delivery_cost_ratio") or 0.58)) * 100.0))
            a_mg = float(a_it.get("gross_margin_pct") or ((1.0 - float(a_it.get("delivery_cost_ratio") or 0.58)) * 100.0))
            if abs(a_mg - b_mg) >= 1.0:
                margin_deltas.append(f"{label} {b_mg:.0f}%→{a_mg:.0f}%")
            b_qty = float(b_it.get("unit_count") or 0)
            a_qty = float(a_it.get("unit_count") or 0)
            if abs(a_qty - b_qty) >= 0.5:
                qty_deltas.append(f"{label} qty {b_qty:g}→{a_qty:g}")

        if margin_deltas:
            changes.append("Margin: " + ", ".join(margin_deltas[:3]))
        if qty_deltas:
            changes.append("Qty: " + ", ".join(qty_deltas[:3]))

        if not changes:
            return None

        summary = f"Koreksi Deal Desk ({title[:48]}): " + "; ".join(changes)
        return self.record_memory(
            user_id=user_id,
            memory_type="edit_diff",
            summary=summary,
            account_id=project_id,
            company_name=title,
            industry=industry,
            detail={
                "before_discount_pct": b_disc,
                "after_discount_pct": a_disc,
                "before_months": b_mon,
                "after_months": a_mon,
                "added_skus": added_keys,
                "removed_skus": removed_keys,
                "changes": changes,
            },
            access_token=access_token,
        )

    def record_win_loss_lesson(
        self,
        user_id: str,
        project_id: str,
        title: str,
        industry: str,
        outcome_status: str,
        outcome_reason: str,
        access_token: str = "",
    ) -> dict[str, Any]:
        status_clean = (outcome_status or "No Decision").strip()
        low = status_clean.lower()
        if "won" in low or "win" in low or "menang" in low:
            tag = "WIN"
        elif "lost" in low or "loss" in low or "kalah" in low:
            tag = "LOSS"
        else:
            tag = "OUTCOME"
        reason_clean = " ".join((outcome_reason or "").split()).strip()[:360] or "Tidak ada catatan tambahan."
        summary = f"[{tag}] {title[:60]} ({industry or 'Umum'}): {status_clean} — {reason_clean}"
        return self.record_memory(
            user_id=user_id,
            memory_type="win_loss",
            summary=summary,
            account_id=project_id,
            company_name=title,
            industry=industry,
            detail={
                "outcome_tag": tag,
                "outcome_status": status_clean,
                "outcome_reason": reason_clean,
                "industry": industry,
            },
            access_token=access_token,
        )

    def delete_memory(self, user_id: str, memory_id: str, access_token: str = "") -> bool:
        with self._connect() as conn:
            cur = conn.execute(
                "DELETE FROM agent_memory WHERE user_id = ? AND memory_id = ?",
                (user_id, memory_id),
            )
            deleted = cur.rowcount > 0
        if user_id != "demo-public" and access_token and self.settings.supabase_configured:
            try:
                url = f"{self.settings.supabase_url.rstrip('/')}/rest/v1/agent_memory?memory_id=eq.{memory_id}"
                with httpx.Client(timeout=5.0) as client:
                    client.delete(url, headers=self._sb_headers(access_token))
            except Exception:
                pass
        return deleted

    def fetch_cross_app_accounts(self, user_id: str, access_token: str = "", limit: int = 6) -> list[dict[str, Any]]:
        """Read proactive Account Strategy context from App #2 (`public.agent_accounts`) via RLS JWT."""
        if user_id == "demo-public" or not (access_token and self.settings.supabase_configured):
            return []
        try:
            url = (
                f"{self.settings.supabase_url.rstrip('/')}/rest/v1/agent_accounts"
                f"?select=account_id,company_name,industry,objective,incumbent_competitor,latest_opportunity_idr"
                f"&order=updated_at.desc&limit={limit}"
            )
            with httpx.Client(timeout=6.0) as client:
                resp = client.get(url, headers=self._sb_headers(access_token))
            if resp.status_code == 200:
                return resp.json() or []
        except Exception:
            pass
        return []

    def build_unified_db_context(
        self,
        *,
        user_id: str,
        project_id: str,
        client_label: str,
        industry: str = "",
        access_token: str = "",
    ) -> tuple[str, list[str]]:
        memories, mem_src = self.list_memories(user_id, access_token=access_token, limit=40)
        app2_accounts = self.fetch_cross_app_accounts(user_id, access_token=access_token, limit=5)

        client_low = (client_label or "").strip().lower()
        ind_low = (industry or "").strip().lower()
        ind_tokens = [tok for tok in ind_low.replace("&", " ").replace("/", " ").split() if len(tok) >= 3]

        def _industry_matches(mem_ind: str) -> bool:
            if not ind_low:
                return False
            mi = (mem_ind or "").strip().lower()
            if not mi:
                return False
            if ind_low in mi or mi in ind_low:
                return True
            if ind_tokens and any(tok in mi for tok in ind_tokens):
                return True
            return len(ind_low) >= 4 and ind_low[:4] in mi

        pinned_mems = [m for m in memories if m.get("pinned")]
        unpinned_mems = [m for m in memories if not m.get("pinned")]

        def _rank(m: dict[str, Any]) -> tuple[int, str]:
            mtype = str(m.get("memory_type") or "")
            same_ind = _industry_matches(str(m.get("industry", "")))
            if m.get("account_id") == project_id or (client_low and client_low in str(m.get("company_name", "")).lower()):
                return (0, str(m.get("created_at", "")))
            if mtype == "win_loss" and same_ind:
                return (1, str(m.get("created_at", "")))
            if mtype == "win_loss":
                return (2, str(m.get("created_at", "")))
            if mtype in ("edit_diff", "sizing_correction", "boq_correction", "company_update"):
                return (2 if same_ind else 3, str(m.get("created_at", "")))
            if same_ind:
                return (3, str(m.get("created_at", "")))
            return (4, str(m.get("created_at", "")))

        ranked_mems = list(unpinned_mems)
        ranked_mems.sort(key=lambda m: str(m.get("created_at", "")), reverse=True)
        ranked_mems.sort(key=lambda m: _rank(m)[0])
        ranked_mems = ranked_mems[:12]

        sections: list[str] = []
        sources_used: list[str] = []
        src_lbl = "Supabase" if mem_src == "supabase_live" else "Local DB"

        if pinned_mems:
            pin_lines = [
                f"- [PINNED SOP · {m['memory_type'].upper()}] ({m.get('company_name') or 'Playbook'}): {m['summary']}"
                for m in pinned_mems[:10]
            ]
            sections.append(
                "### Aturan Wajib Pinned SOP Playbook (RANK 0 — WAJIB DIPATUHI):\n" + "\n".join(pin_lines)
            )
            sources_used.append(f"{min(10, len(pinned_mems))} Pinned SOP Rules ({src_lbl})")

        if ranked_mems:
            lines = [
                f"- [{m['memory_type'].upper()}] ({m.get('company_name') or 'Umum'}): {m['summary']}"
                for m in ranked_mems
            ]
            sections.append("### Pembelajaran, Win/Loss & Koreksi Tersimpan (`agent_memory` — App #1 & #2):\n" + "\n".join(lines))
            sources_used.append(f"{len(ranked_mems)} Learned Memories ({src_lbl})")

        if app2_accounts:
            lines = [
                f"- {a.get('company_name')} ({a.get('industry')}): Fokus {a.get('objective')} | Incumbent: {a.get('incumbent_competitor')}"
                for a in app2_accounts[:4]
            ]
            sections.append("### Konteks Account Strategy dari App #2 (AccountPilot):\n" + "\n".join(lines))
            sources_used.append(f"{min(4, len(app2_accounts))} AccountPilot Accounts")

        return "\n\n".join(sections), sources_used
