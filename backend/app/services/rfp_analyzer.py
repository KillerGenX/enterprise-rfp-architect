"""V2.1 Bilingual (Bahasa Indonesia & English) Multi-Currency (IDR & USD) RFP Solution Analyzer."""

from __future__ import annotations

import json
import re
import uuid

from app.core.llm_provider import get_llm_provider
from app.schemas.rfp import (
    AnalyzeRFPRequest,
    ArchitectureDecision,
    CatalogCitation,
    CurrencyCode,
    ExtractedRequirement,
    KBCitationHit,
    OutputLanguage,
    RiskItem,
    ServiceCatalogItem,
    ServiceSizingInput,
    SolutionBlueprintResponse,
)
from app.services.document_ingestor import detect_email_thread
from app.services.hybrid_rag import HybridCatalogRetriever
from app.services.knowledge_base import KnowledgeBaseStore
from app.services.pii_guardrail import redact_pii
from app.services.tco_engine import calculate_tco_model, format_currency


def _extract_budget_ceiling(
    rfp_text: str,
    target_currency: CurrencyCode,
    usd_to_idr_rate: float = 16000.0,
) -> float | None:
    """Parse IDR ('Rp 12 Miliar', 'Rp 750 Juta', 'IDR 15.000.000.000') or USD budgets."""
    # 1. Check Indonesian Rupiah with Miliar / Juta multipliers
    m_idr_unit = re.search(
        r"(?:rp\.?|idr)\s*([0-9]+(?:[.,][0-9]+)?)\s*(miliar|milyar|m\b|juta|jt\b)",
        rfp_text,
        flags=re.IGNORECASE,
    )
    if m_idr_unit:
        num = float(m_idr_unit.group(1).replace(",", "."))
        unit = m_idr_unit.group(2).lower()
        idr_val = num * (1_000_000_000.0 if unit.startswith("m") else 1_000_000.0)
        return idr_val if target_currency == "IDR" else round(idr_val / usd_to_idr_rate, 2)

    # 2. Check full numeric Rupiah (e.g. Rp 12.000.000.000)
    m_idr_full = re.search(
        r"(?:rp\.?|idr)\s*([0-9]{1,3}(?:\.[0-9]{3}){2,})",
        rfp_text,
        flags=re.IGNORECASE,
    )
    if m_idr_full:
        idr_val = float(m_idr_full.group(1).replace(".", ""))
        return idr_val if target_currency == "IDR" else round(idr_val / usd_to_idr_rate, 2)

    # 3. Check USD (e.g. USD 750,000 or $750,000)
    m_usd = re.search(
        r"(?:usd|\$)\s*([0-9]{1,3}(?:,[0-9]{3})+)",
        rfp_text,
        flags=re.IGNORECASE,
    )
    if m_usd:
        usd_val = float(m_usd.group(1).replace(",", ""))
        return usd_val * usd_to_idr_rate if target_currency == "IDR" else usd_val

    return None


def _extract_client_label(rfp_text: str, explicit_name: str | None) -> str:
    if explicit_name and explicit_name.strip():
        return explicit_name.strip()
    m = re.search(r"\*\*(?:Client|Instansi|Perusahaan)[^:]*:\*\*\s*(.+)", rfp_text, flags=re.IGNORECASE)
    if m:
        return m.group(1).strip().split("(")[0].strip()
    m_pt = re.search(r"\b(PT\s+[A-Z][A-Za-z0-9\s]{3,45}?)(?:\s*\(|\s*,|\s*Tbk|\s*mengoperasikan|\n|$)", rfp_text)
    if m_pt:
        return m_pt.group(1).strip()
    m_subj = re.search(r"(?mi)^subject:\s*(?:re:\s*)?(.+)$", rfp_text)
    if m_subj:
        return m_subj.group(1).strip()[:65]
    first_line = rfp_text.strip().splitlines()[0].lstrip("#= ").strip()
    return first_line[:65] if first_line else "Klien Enterprise"


def _extract_compliance_frameworks(rfp_text: str, citations: list[CatalogCitation]) -> list[str]:
    lower = rfp_text.lower()
    detected: list[str] = []
    checks = [
        ("Data Residency (PP 71/2019)", ["pp 71", "data residency", "dalam negeri", "lokalisasi data", "in-country", "national borders"]),
        ("ISO 27001", ["iso 27001", "iso27001"]),
        ("UU PDP (Pelindungan Data Pribadi)", ["uu pdp", "data pribadi", "data nasabah"]),
        ("Regulasi OJK / Perbankan", ["ojk", "regulator keuangan", "financial regulator", "banking", "perbankan"]),
        ("Zero-Trust Architecture (ZTNA)", ["zero-trust", "zero trust", "ztna"]),
        ("Zero External Data Retention", ["zero external data retention", "ai publik luar negeri", "private llm", "private ai"]),
        ("OT/IT Segmentation (IEC 62443)", ["ot/it", "tambang", "mining", "industrial", "pit"]),
    ]
    for label, terms in checks:
        if any(t in lower for t in terms):
            detected.append(label)

    for cit in citations:
        for comp in cit.compliance:
            if comp not in detected:
                detected.append(comp)
    return detected[:8]


def _extract_requirements(
    rfp_text: str,
    citations: list[CatalogCitation],
    lang: OutputLanguage,
) -> list[ExtractedRequirement]:
    reqs: list[ExtractedRequirement] = []
    # Pattern 1: Bold numbered markdown items (KAK/TOR/RFP)
    numbered_bold = re.findall(r"(?m)^\s*\d+\.\s+\*\*([^*]+)\*\*:?\s*(.+)$", rfp_text)
    if numbered_bold:
        for idx, (domain, summary) in enumerate(numbered_bold[:6], start=1):
            lower_s = f"{domain} {summary}".lower()
            tags: list[str] = []
            if any(k in lower_s for k in ["iso", "audit", "compliance", "ojk", "uu pdp"]):
                tags.append("ISO 27001 / Regulasi")
            if any(k in lower_s for k in ["residency", "dalam negeri", "pp 71", "sovereign", "luar negeri"]):
                tags.append("Lokalisasi Data")
            if any(k in lower_s for k in ["zero-trust", "zero trust", "ztna", "soc", "ot/it"]):
                tags.append("Zero-Trust / SOC")
            if any(k in lower_s for k in ["rpo", "rto", "99.99", "99,99", "failover", "uptime"]):
                tags.append("High Availability / SLA")

            reqs.append(
                ExtractedRequirement(
                    req_id=f"REQ-{idx:02d}",
                    domain=domain.strip().rstrip(":"),
                    priority="Must-Have" if idx <= 3 else "Should-Have",
                    summary=summary.strip(),
                    compliance_tags=tags or ["SLA Enterprise"],
                )
            )
        return reqs

    # Pattern 2: Plain numbered items (common in email threads / quick briefs)
    numbered_plain = re.findall(r"(?m)^\s*(\d+)\.\s+(.{20,})$", rfp_text)
    if numbered_plain:
        for idx, (_, body) in enumerate(numbered_plain[:6], start=1):
            lower_b = body.lower()
            if any(k in lower_b for k in ["sd-wan", "mpls", "gerai", "cabang", "konektivitas", "5g"]):
                domain = "Konektivitas & Jaringan" if lang == "id" else "Connectivity & WAN"
            elif any(k in lower_b for k in ["zero-trust", "vpn", "soc", "audit", "pdp", "keamanan"]):
                domain = "Keamanan Siber & Kepatuhan" if lang == "id" else "Cybersecurity & Compliance"
            elif any(k in lower_b for k in ["ai", "rag", "llm", "gpu"]):
                domain = "Enterprise AI Berdaulat" if lang == "id" else "Sovereign Enterprise AI"
            elif any(k in lower_b for k in ["cloud", "drc", "rto", "rpo"]):
                domain = "Sovereign Cloud & DRC"
            else:
                domain = f"Kebutuhan #{idx}" if lang == "id" else f"Requirement #{idx}"

            reqs.append(
                ExtractedRequirement(
                    req_id=f"REQ-{idx:02d}",
                    domain=domain,
                    priority="Must-Have" if idx <= 3 else "Should-Have",
                    summary=body.strip(),
                    compliance_tags=["Kepatuhan & SLA" if lang == "id" else "Enterprise SLA"],
                )
            )
        return reqs

    # Fallback mapped from matched services
    for idx, cit in enumerate(citations, start=1):
        summary = (
            f"Implementasi {cit.name} ({cit.recommended_quantity}x {cit.unit}) dengan target SLA {cit.sla_uptime_pct}%."
            if lang == "id"
            else f"Deploy {cit.name} ({cit.recommended_quantity}x {cit.unit}) targeting {cit.sla_uptime_pct}% SLA."
        )
        reqs.append(
            ExtractedRequirement(
                req_id=f"REQ-{idx:02d}",
                domain=cit.category,
                priority="Must-Have" if idx <= 2 else "Should-Have",
                summary=summary,
                compliance_tags=cit.compliance[:2],
            )
        )
    return reqs


def _build_mermaid_architecture(
    client_label: str,
    citations: list[CatalogCitation],
    lang: OutputLanguage,
) -> str:
    ids = {c.service_id for c in citations}
    safe_client = re.sub(r'["\[\]()]', "", client_label)[:40]

    edge_title = f"{safe_client} — Lokasi & Pengguna" if lang == "id" else f"{safe_client} — Sites & Users"
    access_title = "Konektivitas & Perimeter Zero-Trust" if lang == "id" else "Connectivity & Zero-Trust Perimeter"
    core_title = "Sovereign Cloud & Core AI (Dalam Negeri)" if lang == "id" else "In-Country Sovereign Cloud & AI Core"

    lines = ["flowchart LR", f'    subgraph Edge["{edge_title}"]']
    if "CONN-5G-PRIV-02" in ids:
        lines.append('        SITE["Area Tambang / Site Industri & Armada"]')
    else:
        lines.append('        SITE["Kantor Cabang / Gerai & Pengguna Internal"]' if lang == "id" else '        SITE["Enterprise Branches & Workforce"]')

    if "HW-IOT-01" in ids or "IOT-EDGE-01" in ids:
        lines.append('        IOT["Sensor IoT Industri & Edge Gateway"]')
    lines.append("    end")

    lines.append(f'    subgraph Access["{access_title}"]')
    if "CONN-SDWAN-01" in ids:
        lines.append('        CONN["Managed SD-WAN (Fiber Utama + Backup 5G HA)"]')
    elif "CONN-5G-PRIV-02" in ids:
        lines.append('        CONN["Private 5G Campus Network (Latensi <15ms)"]')
    else:
        lines.append('        CONN["Enterprise Private WAN Backbone"]')

    if "ICT-SOC-01" in ids or "LIC-ZTNA-01" in ids or "SEC-ZTA-01" in ids:
        lines.append('        SEC["Zero-Trust SASE License & Managed SOC 24/7"]')
    lines.append("    end")

    lines.append(f'    subgraph Core["{core_title}"]')
    if "CLD-SOV-01" in ids:
        lines.append('        CLD["Sovereign Hybrid Cloud + Active-Passive DRC"]')
    if "AI-GPU-01" in ids:
        lines.append('        AI["Klaster GPU Berdaulat + Private RAG & PII Guardrail"]')
    if "HW-IOT-01" in ids or "IOT-EDGE-01" in ids:
        lines.append('        TEL["Hub Telemetri Real-Time & Predictive Maintenance"]')
    if "CLD-SOV-01" not in ids and "AI-GPU-01" not in ids and "HW-IOT-01" not in ids and "IOT-EDGE-01" not in ids:
        lines.append('        CLD["Platform Layanan Enterprise Terkelola"]')
    lines.append("    end")

    lines.append("    SITE --> CONN")
    if "HW-IOT-01" in ids or "IOT-EDGE-01" in ids:
        lines.append("    IOT --> CONN")

    ingress = "SEC" if ("ICT-SOC-01" in ids or "LIC-ZTNA-01" in ids or "SEC-ZTA-01" in ids) else None
    if ingress:
        lines.append("    CONN --> SEC")

    src = ingress or "CONN"
    if "CLD-SOV-01" in ids:
        lines.append(f"    {src} --> CLD")
    if "AI-GPU-01" in ids:
        lines.append("    CLD --> AI" if "CLD-SOV-01" in ids else f"    {src} --> AI")
    if "HW-IOT-01" in ids or "IOT-EDGE-01" in ids:
        lines.append(f"    {src} --> TEL")
        if "AI-GPU-01" in ids:
            lines.append("    TEL --> AI")
    if "CLD-SOV-01" not in ids and "AI-GPU-01" not in ids and "HW-IOT-01" not in ids and "IOT-EDGE-01" not in ids:
        lines.append(f"    {src} --> CLD")

    return "\n".join(lines)


def _build_adrs(citations: list[CatalogCitation], lang: OutputLanguage) -> list[ArchitectureDecision]:
    ids = {c.service_id for c in citations}
    adrs: list[ArchitectureDecision] = []

    if lang == "id":
        if "CONN-SDWAN-01" in ids:
            adrs.append(
                ArchitectureDecision(
                    adr_id="ADR-01",
                    title="Migrasi MPLS Lama ke Managed SD-WAN Dual-Link (Fiber + 5G)",
                    decision="Mengganti tautan MPLS tunggal dengan orkestrasi SD-WAN aktif-aktif berbasis Fiber + backup 5G terkelola.",
                    rationale="Menghilangkan single point of failure di cabang/gerai sekaligus menekan biaya WAN berulang hingga 25–35%.",
                    trade_off="Membutuhkan penjadwalan cutover bertahap per gelombang cabang di luar jam transaksi puncak.",
                )
            )
        if "CONN-5G-PRIV-02" in ids:
            adrs.append(
                ArchitectureDecision(
                    adr_id="ADR-01",
                    title="Adopsi Private 5G Dedicated dengan Local Edge Breakout",
                    decision="Menggunakan jaringan Private 5G seluler alih-alih Wi-Fi mesh outdoor untuk area tambang/industri.",
                    rationale="Menjamin latensi deterministik <15ms, mobilitas mulus armada alat berat, dan SLA uptime 99,99%.",
                    trade_off="Investasi awal perencanaan RF & perangkat site (CAPEX) lebih tinggi dibandingkan access point standar.",
                )
            )
        if "CLD-SOV-01" in ids:
            adrs.append(
                ArchitectureDecision(
                    adr_id="ADR-02",
                    title="Sovereign Hybrid Cloud Dalam Negeri + DRC Active-Passive",
                    decision="Menempatkan beban kerja kritikal pada Data Center Tier-III dalam negeri dengan replikasi lintas zona otomatis.",
                    rationale="Memenuhi kewajiban lokalisasi data PP 71/2019 & OJK serta mencapai RPO <15 menit dan RTO <1 jam.",
                    trade_off="Skema Active-Passive menyeimbangkan biaya dan ketahanan; Active-Active menambah ~40% OPEX komputasi.",
                )
            )
        if "AI-GPU-01" in ids:
            adrs.append(
                ArchitectureDecision(
                    adr_id="ADR-03",
                    title="Private Sovereign AI dengan Guardrail PII Sebelum Inferensi",
                    decision="Menjalankan model Private LLM & RAG pada klaster GPU dalam negeri disertai penyensoran PII otomatis.",
                    rationale="Menghilangkan risiko kebocoran data nasabah/SOP internal ke API AI publik luar negeri (patuh UU PDP).",
                    trade_off="Perlu sizing kapasitas GPU yang presisi agar utilisasi tinggi dan unit economics FinOps tetap sehat.",
                )
            )
        if "SEC-ZTA-01" in ids:
            adrs.append(
                ArchitectureDecision(
                    adr_id=f"ADR-{len(adrs)+1:02d}",
                    title="Perimeter Zero-Trust SASE & Pemantauan Managed SOC 24/7",
                    decision="Seluruh akses pengguna & cabang diverifikasi lewat kebijakan ZTNA terintegrasi SIEM/SOAR 24/7.",
                    rationale="Menutup celah VPN konvensional dan menyediakan jejak audit lengkap untuk ISO 27001 & UU PDP.",
                    trade_off="Integrasi awal dengan Identity Provider (AD/Entra ID) memerlukan workshop bersama tim InfoSec klien.",
                )
            )
    else:
        if "CONN-SDWAN-01" in ids:
            adrs.append(
                ArchitectureDecision(
                    adr_id="ADR-01",
                    title="Adopt Dual-Link Managed SD-WAN over Legacy MPLS",
                    decision="Replace single-carrier MPLS with active-active Fiber + 5G SD-WAN orchestration.",
                    rationale="Eliminates branch single points of failure while lowering recurring WAN OPEX by 25-35%.",
                    trade_off="Requires wave-based cutover windows per branch outside peak business hours.",
                )
            )
        if "CLD-SOV-01" in ids:
            adrs.append(
                ArchitectureDecision(
                    adr_id="ADR-02",
                    title="In-Country Sovereign Cloud with Active-Passive DR",
                    decision="Host regulated workloads in Tier-III local availability zones with automated replication.",
                    rationale="Enforces data residency mandates while delivering RPO < 15m and RTO < 1h.",
                    trade_off="Active-Passive balances cost vs resilience compared to Active-Active compute overhead.",
                )
            )
        if "AI-GPU-01" in ids:
            adrs.append(
                ArchitectureDecision(
                    adr_id="ADR-03",
                    title="Private Sovereign AI Inference with Pre-LLM PII Guardrails",
                    decision="Deploy dedicated in-country GPU inference with automatic PII redaction.",
                    rationale="Prevents sensitive data leakage to external public AI APIs.",
                    trade_off="Requires right-sizing GPU clusters to preserve healthy FinOps unit economics.",
                )
            )

    if not adrs:
        adrs.append(
            ArchitectureDecision(
                adr_id="ADR-01",
                title="Arsitektur Referensi Modular Terkelola" if lang == "id" else "Modular Managed Reference Architecture",
                decision="Menyusun solusi dari blok layanan terstandar dengan batas SLA jelas." if lang == "id" else "Compose solution from standardized managed building blocks.",
                rationale="Mempercepat waktu Go-Live dan menjaga prediktabilitas TCO 3 tahun." if lang == "id" else "Accelerates Go-Live with predictable 3-year TCO.",
                trade_off="Kustomisasi di luar katalog membutuhkan pengelolaan change-request terpisah." if lang == "id" else "Bespoke changes require formal change-request governance.",
            )
        )
    return adrs[:4]


def _build_risk_register(
    citations: list[CatalogCitation],
    within_budget: bool | None,
    lang: OutputLanguage,
) -> list[RiskItem]:
    ids = {c.service_id for c in citations}
    if lang == "id":
        risks: list[RiskItem] = [
            RiskItem(
                risk_id="RISK-01",
                category="Security/Compliance",
                severity="High",
                description="Potensi paparan data pribadi (PII) atau dokumen rahasia klien selama tahap discovery AI dan migrasi.",
                mitigation="Terapkan guardrail redaksi PII otomatis, isolasi VPC dedicated, dan perjanjian pemrosesan data (DPA) sesuai UU PDP.",
            ),
            RiskItem(
                risk_id="RISK-02",
                category="Delivery",
                severity="Medium",
                description="Keterlambatan rollout multi-lokasi akibat kendala penarikan last-mile fiber atau pembekuan jadwal perubahan (change freeze).",
                mitigation="Jalankan rollout bertahap (Pilot 2 lokasi → Gelombang Produksi) dengan perangkat CPE/edge pra-konfigurasi (zero-touch).",
            ),
        ]
        if "CLD-SOV-01" in ids or "CONN-5G-PRIV-02" in ids:
            risks.append(
                RiskItem(
                    risk_id="RISK-03",
                    category="Technical",
                    severity="High",
                    description="Target failover DRC (RTO < 1 jam) atau handover RF < 15ms belum teruji pada beban produksi puncak.",
                    mitigation="Wajibkan simulasi DR failover drill & uji heat-map RF sebagai syarat resmi serah terima UAT.",
                )
            )
        if within_budget is False:
            risks.append(
                RiskItem(
                    risk_id=f"RISK-{len(risks)+1:02d}",
                    category="Commercial",
                    severity="High",
                    description="Estimasi TCO 3 tahun awal melampaui pagu anggaran indikatif yang diminta klien.",
                    mitigation="Ajukan opsi implementasi bertahap (Fase 1 MVP), skema diskon komitmen multi-tahun, atau konversi sebagian CAPEX ke OPEX.",
                )
            )
        else:
            risks.append(
                RiskItem(
                    risk_id=f"RISK-{len(risks)+1:02d}",
                    category="Commercial",
                    severity="Low",
                    description="Potensi scope creep integrasi kustom atau lonjakan beban inferensi GPU yang menggerus margin proyek.",
                    mitigation="Tetapkan rate card SKU eksplisit, batas kuota pemakaian bulanan dengan notifikasi otomatis, dan mekanisme change order.",
                )
            )
        return risks

    # English risk register
    risks = [
        RiskItem(
            risk_id="RISK-01",
            category="Security/Compliance",
            severity="High",
            description="Sensitive PII or regulated datasets exposed during discovery or migration phases.",
            mitigation="Enforce automated Pre-LLM PII redaction, dedicated VPC isolation, and formal DPA controls.",
        ),
        RiskItem(
            risk_id="RISK-02",
            category="Delivery",
            severity="Medium",
            description="Multi-site rollout delays from last-mile civil works or production change-window freezes.",
            mitigation="Execute wave-based rollout (Pilot 2 sites -> Production Waves) with pre-staged zero-touch CPE.",
        ),
        RiskItem(
            risk_id="RISK-03",
            category="Commercial",
            severity="High" if within_budget is False else "Low",
            description="3-Year TCO exceeds client ceiling." if within_budget is False else "Custom integration scope creep eroding gross margin.",
            mitigation="Propose phased Phase-1 MVP sizing or volume discount tier." if within_budget is False else "Lock explicit SKU rate cards and monthly usage alerts.",
        ),
    ]
    return risks


def _build_discovery_questions(citations: list[CatalogCitation], lang: OutputLanguage) -> list[str]:
    ids = {c.service_id for c in citations}
    if lang == "id":
        qs = [
            "Berapa profil trafik puncak harian saat ini dan proyeksi pertumbuhan kapasitas 3 tahun ke depan?",
            "Siapa saja pemangku kepentingan di jalur kritis persetujuan (InfoSec, Audit, Legal, Komite Investasi/CFO)?",
        ]
        if "CONN-SDWAN-01" in ids:
            qs.append("Cabang/gerai mana saja yang sudah memiliki jalur fiber ganda versus lokasi yang membutuhkan backup seluler 5G?")
        if "CLD-SOV-01" in ids:
            qs.append("Aplikasi inti mana yang wajib masuk tier RPO < 15 menit versus tier warm-standby untuk optimasi biaya DRC?")
        if "CONN-5G-PRIV-02" in ids or "IOT-EDGE-01" in ids:
            qs.append("Protokol industri apa (CAN-bus, MQTT, OPC-UA) yang saat ini digunakan sensor armada/alat berat eksisting?")
        if "AI-GPU-01" in ids:
            qs.append("Berapa estimasi volume dokumen SOP/kebijakan dan jumlah pengguna aktif harian untuk pilot Private AI fase pertama?")
        return qs[:5]

    qs = [
        "What are peak concurrent traffic profiles and projected 3-year growth rates?",
        "Which security, audit, and commercial approvals sit on the critical path to Go-Live?",
    ]
    if "CONN-SDWAN-01" in ids:
        qs.append("Which branches already have dual last-mile fiber vs requiring 5G failover?")
    if "AI-GPU-01" in ids:
        qs.append("What is the expected daily prompt volume and document corpus size for the Private AI pilot?")
    return qs[:5]


def _extract_json_block(raw_text: str) -> dict | None:
    cleaned = raw_text.strip()
    fenced = re.search(r"```(?:json)?\s*(\{.*\})\s*```", cleaned, flags=re.DOTALL)
    candidate = fenced.group(1) if fenced else cleaned
    start = candidate.find("{")
    end = candidate.rfind("}")
    if start == -1 or end == -1 or end <= start:
        return None
    try:
        return json.loads(candidate[start : end + 1])
    except json.JSONDecodeError:
        return None


async def analyze_rfp(
    request: AnalyzeRFPRequest,
    catalog: list[ServiceCatalogItem],
    user_id: str = "demo-public",
    kb_store: KnowledgeBaseStore | None = None,
    vault_creds: dict[str, str] | None = None,
) -> SolutionBlueprintResponse:
    """Execute the V2.2 Bilingual, Multi-Currency & Dynamic KB Enterprise RFP Pipeline."""
    lang: OutputLanguage = request.output_language
    currency: CurrencyCode = request.currency

    sanitization = redact_pii(request.rfp_text)
    safe_rfp = sanitization.sanitized_text
    detected_mode = (
        "multi_source"
        if len(request.input_sources) > 1
        else (
            request.input_sources[0].source_type
            if request.input_sources
            else ("email_thread" if detect_email_thread(safe_rfp) else "text")
        )
    )

    # Resolve BYOK credentials (request override takes precedence over encrypted user vault)
    creds = vault_creds or {}
    effective_provider = request.llm_provider or creds.get("default_provider") or "gemini"
    effective_api_key = request.api_key_override or (
        creds.get("gemini_api_key", "") if effective_provider == "gemini" else creds.get("openai_api_key", "")
    )

    retriever = HybridCatalogRetriever(catalog)
    citations = retriever.retrieve(safe_rfp, top_k=request.top_k, output_language=lang)

    # Query user's own uploaded Knowledge Base documents (Dynamic Multi-User RAG!)
    kb_hits: list[KBCitationHit] = []
    if kb_store is not None:
        raw_hits = await kb_store.search(
            user_id=user_id,
            query=safe_rfp,
            top_k=4,
            api_provider="gemini" if effective_provider == "gemini" else "openai",
            api_key=effective_api_key,
            openai_base_url=creds.get("openai_base_url") or "https://api.openai.com/v1",
        )
        kb_hits = [
            KBCitationHit(
                chunk_id=h.chunk_id,
                doc_id=h.doc_id,
                filename=h.filename,
                page_number=h.page_number,
                snippet=h.snippet,
                bm25_score=h.bm25_score,
                vector_score=h.vector_score,
                hybrid_rrf_score=h.hybrid_rrf_score,
                embedding_mode=h.embedding_mode,
            )
            for h in raw_hits
        ]
    if not citations and catalog:
        fb = catalog[0]
        citations = [
            CatalogCitation(
                service_id=fb.service_id,
                name=fb.localized_name(lang),
                category=fb.localized_category(lang),
                unit=fb.localized_unit(lang),
                sla_uptime_pct=fb.sla_uptime_pct,
                compliance=fb.compliance,
                bm25_score=0.0,
                semantic_score=0.0,
                hybrid_rrf_score=0.0,
                matched_terms=[],
                recommended_quantity=1,
                rationale="Fallback katalog dasar.",
            )
        ]

    catalog_by_id = {item.service_id: item for item in catalog}
    client_label = _extract_client_label(safe_rfp, request.client_name)
    budget_ceiling = (
        request.budget_ceiling
        if request.budget_ceiling is not None
        else _extract_budget_ceiling(safe_rfp, currency, request.usd_to_idr_rate)
    )

    sizing_inputs = [
        ServiceSizingInput(service_id=c.service_id, quantity=c.recommended_quantity)
        for c in citations
    ]
    baseline_savings = 4_500_000_000.0 if currency == "IDR" else 280_000.0
    prelim_tco = calculate_tco_model(
        catalog_by_id=catalog_by_id,
        sizing_items=sizing_inputs,
        currency=currency,
        output_language=lang,
        usd_to_idr_rate=request.usd_to_idr_rate,
        discount_pct=request.discount_pct,
        estimated_annual_client_savings=request.estimated_annual_client_savings or baseline_savings,
        budget_ceiling=budget_ceiling,
    )

    if request.estimated_annual_client_savings is None:
        min_floor = 1_800_000_000.0 if currency == "IDR" else 120_000.0
        derived_savings = round(max(min_floor, prelim_tco.net_contract_tco * 0.48), 2)
        tco_model = calculate_tco_model(
            catalog_by_id=catalog_by_id,
            sizing_items=sizing_inputs,
            currency=currency,
            output_language=lang,
            usd_to_idr_rate=request.usd_to_idr_rate,
            discount_pct=request.discount_pct,
            estimated_annual_client_savings=derived_savings,
            budget_ceiling=budget_ceiling,
        )
    else:
        tco_model = prelim_tco

    requirements = _extract_requirements(safe_rfp, citations, lang)
    compliance_frameworks = _extract_compliance_frameworks(safe_rfp, citations)
    mermaid_diagram = _build_mermaid_architecture(client_label, citations, lang)
    adrs = _build_adrs(citations, lang)
    risks = _build_risk_register(citations, tco_model.within_budget, lang)
    discovery_questions = _build_discovery_questions(citations, lang)

    service_names = ", ".join(f"{c.name} [{c.service_id}]" for c in citations)
    tco_str = format_currency(tco_model.net_contract_tco, currency, compact=True)
    if lang == "id":
        budget_sentence = ""
        if tco_model.budget_ceiling is not None:
            ceil_str = format_currency(tco_model.budget_ceiling, currency, compact=True)
            posisi = "berada dalam batas" if tco_model.within_budget else "melampaui"
            budget_sentence = f" Total TCO bersih 3 tahun sebesar {tco_str} {posisi} pagu indikatif klien ({ceil_str})."
        executive_summary = (
            f"Usulan arsitektur solusi enterprise terintegrasi untuk {client_label} yang memadukan {service_names}. "
            f"Dirancang khusus memenuhi standar {', '.join(compliance_frameworks[:3])} dengan proyeksi ROI klien 3 tahun "
            f"sebesar {tco_model.client_roi_pct:.1f}% (payback {tco_model.payback_months or '-'} bulan) dan estimasi "
            f"gross margin penyedia {tco_model.provider_gross_margin_pct:.1f}%.{budget_sentence}"
        )
    else:
        budget_sentence = ""
        if tco_model.budget_ceiling is not None:
            ceil_str = format_currency(tco_model.budget_ceiling, currency, compact=True)
            status = "within" if tco_model.within_budget else "above"
            budget_sentence = f" Net 3-year TCO of {tco_str} sits {status} the indicative ceiling ({ceil_str})."
        executive_summary = (
            f"Integrated enterprise solution blueprint for {client_label} combining {service_names}. "
            f"Aligned with {', '.join(compliance_frameworks[:3])} while targeting {tco_model.client_roi_pct:.1f}% "
            f"3-year client ROI and {tco_model.provider_gross_margin_pct:.1f}% provider gross margin.{budget_sentence}"
        )

    provider = get_llm_provider(
        mode=request.mode,
        api_key_override=effective_api_key or None,
        provider_override="gemini" if effective_provider == "gemini" else "openai",
    )
    # Apply custom OpenAI-compatible base URL or model from user vault if present
    if request.mode == "live" and effective_provider == "openai" and creds.get("openai_base_url"):
        setattr(provider, "base_url", creds["openai_base_url"].rstrip("/"))
        if creds.get("openai_model"):
            setattr(provider, "model", creds["openai_model"])
    elif request.mode == "live" and effective_provider == "gemini" and creds.get("gemini_model"):
        setattr(provider, "model", creds["gemini_model"])

    llm_notes: str | None = None

    if request.mode == "live":
        lang_instruction = (
            "Write ALL output values strictly in authoritative Indonesian Enterprise B2B consulting language (Bahasa Indonesia Profesional)."
            if lang == "id"
            else "Write ALL output values in concise executive English."
        )
        catalog_context = json.dumps(
            [
                {
                    "service_id": c.service_id,
                    "name": c.name,
                    "category": c.category,
                    "sla_uptime_pct": c.sla_uptime_pct,
                    "recommended_quantity": c.recommended_quantity,
                }
                for c in citations
            ],
            indent=2,
        )
        kb_context = (
            json.dumps(
                [{"source": h.filename, "page": h.page_number, "excerpt": h.snippet} for h in kb_hits],
                indent=2,
            )
            if kb_hits
            else "None uploaded yet."
        )
        system_prompt = (
            f"You are a Principal Enterprise Solution Architect. {lang_instruction} "
            "Respond ONLY with valid JSON containing keys: "
            "'executive_summary' (string), 'discovery_questions' (list of 4-5 sharp questions), "
            "and 'llm_notes' (string highlighting win themes & commercial positioning). "
            "Reference ONLY service_ids in the provided catalog context and cite uploaded KB documents when relevant."
        )
        user_prompt = (
            f"SANITIZED INPUT ({detected_mode}):\n{safe_rfp}\n\n"
            f"GROUNDED CATALOG MATCHES:\n{catalog_context}\n\n"
            f"USER UPLOADED KNOWLEDGE BASE EXCERPTS:\n{kb_context}\n\n"
            f"FINANCIALS ({currency}): Net 3Y TCO = {tco_str}, ROI = {tco_model.client_roi_pct:.1f}%, "
            f"Provider Margin = {tco_model.provider_gross_margin_pct:.1f}%."
        )
        raw_completion = await provider.generate(system_prompt=system_prompt, user_prompt=user_prompt)
        parsed = _extract_json_block(raw_completion)
        if parsed:
            if isinstance(parsed.get("executive_summary"), str) and parsed["executive_summary"].strip():
                executive_summary = parsed["executive_summary"].strip()
            if isinstance(parsed.get("discovery_questions"), list) and parsed["discovery_questions"]:
                discovery_questions = [str(q).strip() for q in parsed["discovery_questions"][:6] if str(q).strip()]
            llm_notes = str(parsed.get("llm_notes") or "Sintesis Live LLM tervalidasi terhadap katalog layanan.")
        else:
            llm_notes = f"Catatan Live LLM: {raw_completion[:280]}"
    else:
        llm_notes = (
            "Dihasilkan dalam Mode Demo Gratis (deterministik Hybrid RAG + Finansial Rupiah). "
            "Masuk dengan akun Supabase & kunci API (BYOK) untuk analisis Live LLM penuh."
            if lang == "id"
            else "Generated in Zero-Cost Demo Mode using deterministic Hybrid RAG + Financial Modeling."
        )

    return SolutionBlueprintResponse(
        blueprint_id=f"BP-{uuid.uuid4().hex[:8].upper()}",
        mode_used=request.mode,
        provider_used=provider.provider_name,
        output_language=lang,
        currency=currency,
        detected_input_mode=detected_mode,
        input_sources=request.input_sources,
        client_label=client_label,
        executive_summary=executive_summary,
        pii_report=sanitization.report,
        requirements=requirements,
        compliance_frameworks=compliance_frameworks,
        matched_services=citations,
        kb_citations=kb_hits,
        mermaid_architecture=mermaid_diagram,
        architecture_decisions=adrs,
        risk_register=risks,
        tco_financials=tco_model,
        discovery_questions=discovery_questions,
        llm_notes=llm_notes,
    )
