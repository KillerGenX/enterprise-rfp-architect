"""Multi-User Dynamic Product Catalog Store & Multi-Source Pricelist/Quotation Importer.

Supports:
- 5 Enterprise Commercial Treatments: Connectivity, Cloud & DC, ICT Service, License Software, Hardware / CPE
- 4 Billing Models: OTC+MRC, ARC (Annual Recurring), One-Time, Man-Day
- 3 Input Channels: Manual CRUD, Excel (.xlsx) / CSV Pricelist import, PDF/DOCX/Text Quotation extraction
"""

from __future__ import annotations

import csv
import io
import json
import re
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path

from openpyxl import load_workbook

from app.core.config import get_settings
from app.schemas.rfp import BillingModel, ProductTreatment, ServiceCatalogItem
from app.services.document_ingestor import extract_docx_bytes, extract_pdf_bytes, extract_text_bytes


def classify_treatment(text: str) -> tuple[ProductTreatment, BillingModel, float]:
    """Heuristically classify a product description into Treatment, Billing Model, and default COGS ratio."""
    low = text.lower()
    if any(k in low for k in ["license", "lisensi", "software", "saas", "microsoft", "ztna", "sase", "subscription", "seat", "user/tahun", "per year"]):
        return ("License Software", "ARC", 0.84)
    if any(k in low for k in ["sd-wan", "sdwan", "mpls", "metro", "fiber", "internet", "dia ", "bandwidth", "mbps", "gbps", "5g", "link", "konektivitas"]):
        return ("Connectivity", "OTC+MRC", 0.56)
    if any(k in low for k in ["cloud", "gpu", "drc", "colocation", "rack", "vps", "iaas", "paas", "cluster", "vm ", "storage", "data center"]):
        return ("Cloud & DC", "OTC+MRC", 0.56)
    if any(k in low for k in ["router", "switch", "server", "cpe", "hardware", "perangkat", "appliance", "gateway", "sensor", "unit"]):
        return ("Hardware / CPE", "One-Time", 0.78)
    if any(k in low for k in ["man-day", "manday", "migrasi", "jasa", "implementasi", "integrasi", "install", "consult"]):
        return ("ICT Service", "Man-Day", 0.48)
    return ("ICT Service", "OTC+MRC", 0.52)


def _parse_money_number(raw: str) -> float:
    cleaned = re.sub(r"[^0-9.,]", "", str(raw or "")).strip()
    if not cleaned:
        return 0.0
    # Indonesian thousands format e.g. 13.500.000
    if cleaned.count(".") >= 2 or (cleaned.count(".") == 1 and len(cleaned.split(".")[-1]) == 3 and "," not in cleaned):
        cleaned = cleaned.replace(".", "").replace(",", ".")
    else:
        cleaned = cleaned.replace(",", "")
    try:
        return float(cleaned)
    except ValueError:
        return 0.0


def parse_pricelist_or_quotation(
    filename: str = "",
    raw_bytes: bytes | None = None,
    pasted_text: str = "",
    usd_to_idr: float = 16000.0,
) -> list[ServiceCatalogItem]:
    """Extract structured ServiceCatalogItem entries from XLSX, CSV, PDF/DOCX quotation, or pasted text."""
    items: list[ServiceCatalogItem] = []
    lower = filename.lower()

    # 1. Excel (.xlsx) Pricelist
    if raw_bytes and lower.endswith(".xlsx"):
        wb = load_workbook(io.BytesIO(raw_bytes), data_only=True)
        ws = wb.active
        rows = list(ws.iter_rows(values_only=True))
        if len(rows) >= 2:
            headers = [str(h or "").strip().lower() for h in rows[0]]
            for r_idx, row in enumerate(rows[1:], start=1):
                if not any(row):
                    continue
                row_map = {headers[i]: row[i] for i in range(min(len(headers), len(row)))}
                name = str(
                    row_map.get("name")
                    or row_map.get("product")
                    or row_map.get("product_name")
                    or row_map.get("nama layanan")
                    or row_map.get("item")
                    or row[0]
                    or ""
                ).strip()
                if not name:
                    continue
                raw_treat = str(row_map.get("treatment") or row_map.get("category") or row_map.get("kategori") or "")
                inferred_t, inferred_b, inferred_cost = classify_treatment(f"{raw_treat} {name}")
                treatment: ProductTreatment = (
                    raw_treat
                    if raw_treat in ("Connectivity", "Cloud & DC", "ICT Service", "License Software", "Hardware / CPE")
                    else inferred_t
                )  # type: ignore[assignment]
                raw_bill = str(row_map.get("billing_model") or row_map.get("billing") or "").strip()
                billing: BillingModel = (
                    raw_bill
                    if raw_bill in ("OTC+MRC", "ARC", "One-Time", "Man-Day")
                    else inferred_b
                )  # type: ignore[assignment]
                uom = str(row_map.get("uom") or row_map.get("unit") or row_map.get("satuan") or "Unit").strip()
                qty = max(1, int(_parse_money_number(str(row_map.get("qty") or row_map.get("default_qty") or 1)) or 1))
                mrc_idr = _parse_money_number(str(row_map.get("mrc_idr") or row_map.get("monthly_opex_idr") or row_map.get("mrc") or 0))
                otc_idr = _parse_money_number(str(row_map.get("otc_idr") or row_map.get("one_time_capex_idr") or row_map.get("otc") or row_map.get("price_idr") or row_map.get("harga") or 0))
                arc_idr = _parse_money_number(str(row_map.get("arc_idr") or row_map.get("annual_price_idr") or row_map.get("arc") or 0))
                if billing == "ARC" and arc_idr == 0 and otc_idr > 0:
                    arc_idr, otc_idr = otc_idr, 0.0
                if billing == "OTC+MRC" and mrc_idr == 0 and otc_idr > 0:
                    mrc_idr, otc_idr = otc_idr, 0.0
                cogs = _parse_money_number(str(row_map.get("delivery_cost_ratio") or row_map.get("cogs_ratio") or 0))
                if cogs > 1.0:
                    cogs = cogs / 100.0
                if cogs <= 0 or cogs >= 1.0:
                    cogs = inferred_cost

                sku_id = str(row_map.get("service_id") or row_map.get("sku") or f"IMP-{uuid.uuid4().hex[:6].upper()}").strip()
                items.append(
                    ServiceCatalogItem(
                        service_id=sku_id,
                        name=name,
                        name_id=name,
                        category=treatment,
                        category_id=treatment,
                        treatment=treatment,
                        billing_model=billing,
                        description=f"Imported from {filename} (Row {r_idx + 1}).",
                        description_id=f"Diimpor dari {filename} (Baris {r_idx + 1}).",
                        compliance=["ISO 27001"],
                        sla_uptime_pct=99.9,
                        unit=uom,
                        unit_id=uom,
                        default_qty=qty,
                        monthly_opex_idr=mrc_idr,
                        one_time_capex_idr=otc_idr,
                        annual_price_idr=arc_idr,
                        monthly_opex_usd=round(mrc_idr / usd_to_idr, 2),
                        one_time_capex_usd=round(otc_idr / usd_to_idr, 2),
                        annual_price_usd=round(arc_idr / usd_to_idr, 2),
                        delivery_cost_ratio=round(cogs, 2),
                        keywords=[w.lower() for w in re.findall(r"[A-Za-z0-9-]{3,}", f"{name} {treatment}")[:8]],
                    )
                )
        return items

    # 2. CSV Pricelist
    if raw_bytes and lower.endswith(".csv"):
        decoded = raw_bytes.decode("utf-8", errors="replace")
        reader = csv.DictReader(io.StringIO(decoded))
        for r_idx, row in enumerate(reader, start=1):
            norm = {(k or "").strip().lower(): (v or "").strip() for k, v in row.items()}
            name = norm.get("name") or norm.get("product") or norm.get("nama layanan") or norm.get("item") or ""
            if not name:
                continue
            raw_treat = norm.get("treatment") or norm.get("category") or norm.get("kategori") or ""
            inferred_t, inferred_b, inferred_cost = classify_treatment(f"{raw_treat} {name}")
            treatment = raw_treat if raw_treat in ("Connectivity", "Cloud & DC", "ICT Service", "License Software", "Hardware / CPE") else inferred_t
            raw_bill = norm.get("billing_model") or norm.get("billing") or ""
            billing = raw_bill if raw_bill in ("OTC+MRC", "ARC", "One-Time", "Man-Day") else inferred_b
            uom = norm.get("uom") or norm.get("unit") or norm.get("satuan") or "Unit"
            qty = max(1, int(_parse_money_number(norm.get("qty") or "1") or 1))
            mrc_idr = _parse_money_number(norm.get("mrc_idr") or norm.get("monthly_opex_idr") or norm.get("mrc") or "0")
            otc_idr = _parse_money_number(norm.get("otc_idr") or norm.get("one_time_capex_idr") or norm.get("otc") or norm.get("harga") or norm.get("price_idr") or "0")
            arc_idr = _parse_money_number(norm.get("arc_idr") or norm.get("annual_price_idr") or norm.get("arc") or "0")
            if billing == "ARC" and arc_idr == 0 and otc_idr > 0:
                arc_idr, otc_idr = otc_idr, 0.0
            if billing == "OTC+MRC" and mrc_idr == 0 and otc_idr > 0:
                mrc_idr, otc_idr = otc_idr, 0.0

            sku_id = norm.get("service_id") or norm.get("sku") or f"CSV-{uuid.uuid4().hex[:6].upper()}"
            items.append(
                ServiceCatalogItem(
                    service_id=sku_id,
                    name=name,
                    name_id=name,
                    category=treatment,  # type: ignore[arg-type]
                    category_id=treatment,  # type: ignore[arg-type]
                    treatment=treatment,  # type: ignore[arg-type]
                    billing_model=billing,  # type: ignore[arg-type]
                    description=f"Imported from {filename} (Row {r_idx + 1}).",
                    description_id=f"Diimpor dari {filename} (Baris {r_idx + 1}).",
                    compliance=["ISO 27001"],
                    sla_uptime_pct=99.9,
                    unit=uom,
                    unit_id=uom,
                    default_qty=qty,
                    monthly_opex_idr=mrc_idr,
                    one_time_capex_idr=otc_idr,
                    annual_price_idr=arc_idr,
                    monthly_opex_usd=round(mrc_idr / usd_to_idr, 2),
                    one_time_capex_usd=round(otc_idr / usd_to_idr, 2),
                    annual_price_usd=round(arc_idr / usd_to_idr, 2),
                    delivery_cost_ratio=inferred_cost,
                    keywords=[w.lower() for w in re.findall(r"[A-Za-z0-9-]{3,}", f"{name} {treatment}")[:8]],
                )
            )
        return items

    # 3. PDF / DOCX Quotation or Pasted Text Quotation Extraction
    extracted_text = pasted_text.strip()
    if raw_bytes:
        if lower.endswith(".pdf"):
            extracted_text = extract_pdf_bytes(filename, raw_bytes).extracted_text
        elif lower.endswith(".docx"):
            extracted_text = extract_docx_bytes(filename, raw_bytes).extracted_text
        else:
            extracted_text = extract_text_bytes(filename, raw_bytes).extracted_text

    # Parse structured quotation lines containing Rp / IDR / USD prices
    for line in extracted_text.splitlines():
        clean = line.strip(" -•*\t")
        if len(clean) < 10:
            continue
        m_price = re.search(
            r"(?:rp\.?|idr)\s*([0-9]+(?:[.,][0-9]+)*)\s*(juta|jt|miliar|milyar)?",
            clean,
            flags=re.IGNORECASE,
        )
        if not m_price:
            continue
        raw_num = _parse_money_number(m_price.group(1))
        mult = (m_price.group(2) or "").lower()
        if mult in ("juta", "jt"):
            price_idr = raw_num * 1_000_000.0
        elif mult in ("miliar", "milyar"):
            price_idr = raw_num * 1_000_000_000.0
        else:
            price_idr = raw_num
        if price_idr <= 0:
            continue

        # Item name before price or pipe delimiter
        name_part = re.split(r"\||:|—|-\s*(?:rp|idr)", clean, maxsplit=1, flags=re.IGNORECASE)[0].strip()
        name_part = re.sub(r"^\d+[\.)]\s*", "", name_part).strip()[:72]
        if len(name_part) < 3:
            name_part = clean[:50]

        treatment, billing, cogs = classify_treatment(clean)
        # Extract UoM hints
        m_uom = re.search(
            r"(?:/|per\s+)(cabang|site|link|mbps|gbps|user|seat|man-day|manday|node|cluster|unit|bulan|tahun|rack)",
            clean,
            flags=re.IGNORECASE,
        )
        uom = m_uom.group(1).title() if m_uom else ("User / Tahun" if billing == "ARC" else "Unit")
        m_qty = re.search(r"(?:qty|jumlah)\s*[:=]?\s*(\d+)|\b(\d+)\s*(?:x|unit|cabang|site|user|man-day)\b", clean, flags=re.IGNORECASE)
        qty = int(m_qty.group(1) or m_qty.group(2)) if m_qty else 1

        mrc_idr = price_idr if billing == "OTC+MRC" else 0.0
        arc_idr = price_idr if billing == "ARC" else 0.0
        otc_idr = price_idr if billing in ("One-Time", "Man-Day") else 0.0

        items.append(
            ServiceCatalogItem(
                service_id=f"QUO-{uuid.uuid4().hex[:6].upper()}",
                name=name_part,
                name_id=name_part,
                category=treatment,
                category_id=treatment,
                treatment=treatment,
                billing_model=billing,
                description=f"Extracted from quotation ({filename or 'pasted text'}).",
                description_id=f"Diekstrak dari penawaran ({filename or 'teks quotation'}).",
                compliance=["ISO 27001"],
                sla_uptime_pct=99.9,
                unit=uom,
                unit_id=uom,
                default_qty=max(1, qty),
                monthly_opex_idr=mrc_idr,
                one_time_capex_idr=otc_idr,
                annual_price_idr=arc_idr,
                monthly_opex_usd=round(mrc_idr / usd_to_idr, 2),
                one_time_capex_usd=round(otc_idr / usd_to_idr, 2),
                annual_price_usd=round(arc_idr / usd_to_idr, 2),
                delivery_cost_ratio=cogs,
                keywords=[w.lower() for w in re.findall(r"[A-Za-z0-9-]{3,}", f"{name_part} {treatment}")[:8]],
            )
        )
    return items


class CatalogStore:
    """Multi-user isolated Product Catalog & Rate Card store."""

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
                CREATE TABLE IF NOT EXISTS product_catalog (
                    user_id TEXT NOT NULL,
                    service_id TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (user_id, service_id)
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS catalog_seed_meta (
                    user_id TEXT PRIMARY KEY,
                    seeded_at TEXT NOT NULL
                )
                """
            )

    def _ensure_seeded(self, user_id: str) -> None:
        # Only auto-seed synthetic SKUs for public Demo Mode visitors.
        # Authenticated users start with a clean empty private catalog!
        if user_id != "demo-public":
            return
        with self._connect() as conn:
            row = conn.execute(
                "SELECT 1 FROM catalog_seed_meta WHERE user_id = ?", (user_id,)
            ).fetchone()
            if row:
                return
            self.seed_starter_items(user_id)

    def seed_starter_items(self, user_id: str) -> list[ServiceCatalogItem]:
        """Explicitly load the 8 synthetic starter SKUs into a user's catalog."""
        catalog_path = self.settings.data_dir / "service_catalog.json"
        if not catalog_path.exists():
            return []
        raw = json.loads(catalog_path.read_text(encoding="utf-8"))
        now = datetime.now(timezone.utc).isoformat()
        loaded: list[ServiceCatalogItem] = []
        with self._connect() as conn:
            for item_dict in raw:
                item = ServiceCatalogItem(**item_dict)
                conn.execute(
                    """
                    INSERT OR IGNORE INTO product_catalog (user_id, service_id, payload_json, updated_at)
                    VALUES (?, ?, ?, ?)
                    """,
                    (user_id, item.service_id, item.model_dump_json(), now),
                )
                loaded.append(item)
            conn.execute(
                "INSERT OR REPLACE INTO catalog_seed_meta (user_id, seeded_at) VALUES (?, ?)",
                (user_id, now),
            )
        return loaded

    def clear_all_items(self, user_id: str) -> int:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM product_catalog WHERE user_id = ?", (user_id,))
        return cur.rowcount

    def list_items(self, user_id: str) -> list[ServiceCatalogItem]:
        self._ensure_seeded(user_id)
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT payload_json FROM product_catalog WHERE user_id = ? ORDER BY updated_at DESC",
                (user_id,),
            ).fetchall()
        return [ServiceCatalogItem(**json.loads(r["payload_json"])) for r in rows]

    def upsert_item(self, user_id: str, item: ServiceCatalogItem) -> ServiceCatalogItem:
        self._ensure_seeded(user_id)
        now = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO product_catalog (user_id, service_id, payload_json, updated_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(user_id, service_id) DO UPDATE SET
                    payload_json = excluded.payload_json,
                    updated_at = excluded.updated_at
                """,
                (user_id, item.service_id, item.model_dump_json(), now),
            )
        return item

    def delete_item(self, user_id: str, service_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute(
                "DELETE FROM product_catalog WHERE user_id = ? AND service_id = ?",
                (user_id, service_id),
            )
        return cur.rowcount > 0
