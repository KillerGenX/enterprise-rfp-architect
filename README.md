# Enterprise RFP & Solution Architect Copilot (`v4.0 — Functional MVP`)

> **Applied AI Workbench for Enterprise Solution Architects** — Transforming raw multi-format client inputs (PDF KAK/TOR/RFP, DOCX specs, email threads) into grounded solution blueprints, 5-treatment commercial P&L models, and executive deliverables (`.pptx`, `.pdf`, `.xlsx`, `.md`).

[![CI](https://github.com/KillerGenX/enterprise-rfp-architect/actions/workflows/ci.yml/badge.svg)](https://github.com/KillerGenX/enterprise-rfp-architect/actions/workflows/ci.yml)
[![Status](https://img.shields.io/badge/Maturity-~30%25%20MVP%20(Active%20Roadmap)-F59E0B)](#current-maturity--honest-assessment)
[![Backend](https://img.shields.io/badge/Backend-Python%203.12%20%7C%20FastAPI-10B981)](#tech-stack)
[![Frontend](https://img.shields.io/badge/Frontend-Next.js%2015%20%7C%20Framer%20Motion-111827)](#tech-stack)
[![Security](https://img.shields.io/badge/Security-Supabase%20RLS%20%2B%20AES--256%20BYOK-059669)](#what-is-built--verified-today-v40)

---

## Current Maturity & Honest Assessment

This repository currently represents **~30% of the full target enterprise vision (Functional MVP v4.0)**. It establishes the core full-stack architecture, security model, multi-treatment commercial logic, and visual-first UI foundation—while intentionally documenting the remaining **~70% engineering roadmap** required to reach true production-grade Enterprise Solution Architect standards.

> **Confidentiality Notice:** All pre-loaded demo KAK/TOR scenarios and rate cards in `data/` are **100% synthetic**. No proprietary company, client, or pricing data is included in this repository.

---

## What Is Built & Verified Today (`v4.0`)

### 1. Visual-First Enterprise App Shell (`Next.js 15` + `Framer Motion` + `Recharts`)
- **Persistent Collapsible Sidebar** (`Expanded` / `Collapsed` / `Expand on hover`) with Supabase-inspired **Light & Dark Mode**.
- **Projects Hub (`Deals & Workspaces`):** Live pipeline KPI cards (zero hardcoded placeholders), per-deal bar chart, Core vs Reseller margin mix, Stage & Input Channel Donut charts, Search/Filter, Grid/Table switcher, and persistent **Per-Project Thread History**.
- **5-Step Project Studio:** `1. Sources` → `2. Overview & Slides` (**Live Interactive 7-Slide 16:9 Pitch Deck Preview**) → `3. Architecture & RAG` (Mermaid Topology + Progressive Disclosure Accordions) → `4. Financials (IDR/USD)` → `5. Export`.

### 2. Multi-Treatment Product Catalog & Deal Desk P&L Engine (`Python`)
- **5 Distinct Commercial Treatments:**
  - `Connectivity` (`OTC + MRC`)
  - `Cloud & DC` (`OTC + MRC`)
  - `ICT Service` (`Man-Day` / `OTC + MRC`)
  - `License Software` (`ARC` Annual Subscription — distinct reseller margin treatment)
  - `Hardware / CPE` (`One-Time` / `OTC + MRC`)
- **Multi-Source Pricing Input:** Manual SKU CRUD, Excel (`.xlsx`) / CSV Pricelist import, and PDF/DOCX/Text Vendor Quotation extraction with live preview & UoM/Qty/Margin controls.
- **Bilingual & Multi-Currency:** Modern English UI with **Bahasa Indonesia Profesional + Rupiah (`IDR`)** default output (toggleable to `EN` / `USD`).

### 3. Multi-Format Ingestion, Guardrails & Dynamic Multi-User RAG
- **Document & Thread Ingestor:** Parses PDF (page-by-page `[Halaman X]`), DOCX, TXT/MD, and pasted Email Threads.
- **Pre-LLM PII Redaction Guardrail:** Automatically masks emails, phone numbers, IPv4 addresses, and NPWP/National IDs prior to synthesis.
- **Dynamic Per-User RAG Studio:** Upload custom PDF/DOCX/MD references with **Dual Embedding** (`Local Free 0-Cost` or `BYOK API Embedding`) + live **Hybrid BM25 + Vector RRF Hit Testing**.
- **Multi-User Security:** Live **Supabase Auth** JWT verification, PostgreSQL **Row Level Security (`docs/supabase_schema.sql`)**, isolated clean private workspaces (`0` sample clutter on login), and **AES-256 Fernet Encrypted BYOK Credential Vault** (Gemini, OpenAI, or custom sovereign endpoints).

### 4. Multi-Format Deliverables & Quality Engineering
- **Exporters:** 7-slide editable PowerPoint (`.pptx` with native chart), Formal A4 PDF (`.pdf`), Commercial BOM Excel (`.xlsx` with live `=SUM()` formulas), and Markdown (`.md`).
- **Automated Verification:** `16/16` backend `pytest` unit & integration tests passing + GitHub Actions CI + non-root Hugging Face Spaces `Dockerfile` & Cloudflare Pages static export.

---

## Known Limitations (Current MVP Gaps)
To keep this portfolio transparent and engineering-honest, the current MVP has clear boundaries:
1. **Deliverable Polish:** Current `.pptx` and `.pdf` outputs are functional structural drafts—not yet boardroom/agency-grade branded corporate decks with custom slide masters, high-res architecture diagrams, or rich visual charts.
2. **Document Extraction Depth:** PDF/DOCX parsing handles standard digital text well, but does not yet perform OCR on scanned Indonesian government/BUMN tender PDFs or extract complex nested multi-page BoQ/KAK specification tables.
3. **Stateless AI Reasoning:** While per-user RAG retrieval works, the system does not yet possess a true *long-term continuous learning loop* that automatically distills patterns from every newly added RFP/KAK/TOR, historical pricing, and won/lost proposal.
4. **Hybrid Persistence:** Local development currently uses SQLite alongside Supabase Auth + RLS sync; full cloud production requires migrating all operational reads/writes directly to Supabase PostgreSQL + `pgvector`.

---

## Product Vision & Future Roadmap (`v4.0 → Enterprise 1.0`)

The long-term goal of **Enterprise RFP Architect** is to evolve into a **cross-industry Enterprise Solution Architect Copilot** that maximizes **Python's deterministic engineering power** alongside **adaptive, self-improving per-user AI**—delivering boardroom-ready proposals regardless of industry vertical (Banking/Fintech, Mining/Energy, Telco, Manufacturing, Retail, Healthcare, Public Sector).

### Strategic Roadmap Pillars

| Phase | Pillar | Target Capabilities |
| :--- | :--- | :--- |
| **Phase 1** | **Deep Document & Table Extraction (Python-First)** | Upgrade ingestion using layout-aware document parsers (`Docling` / `pdfplumber` / `Unstructured` + OCR) to accurately extract scanned PDFs, complex nested KAK/TOR specification tables, and multi-sheet Excel BoQs with exact clause & page traceability. |
| **Phase 2** | **Boardroom-Grade Deliverable Engine** | Support uploading custom corporate `.pptx` Slide Masters & `.docx`/HTML-to-PDF (`WeasyPrint`) brand templates; render publication-grade Python architecture & financial visuals (`diagrams`, `matplotlib`/`plotly` high-DPI SVG/PNG) structured via consulting *Pyramid Principle (SCQA)*. |
| **Phase 3** | **Dual Execution Engine (Zero-Cost Python + Frontier AI)** | Maximize native Python capabilities (deterministic rule engines, BoQ validation, sensitivity analysis, Monte Carlo margin/risk simulation, and graph topology verification) so **Free Python Mode** delivers high analytical precision while **Live AI Mode (BYOK)** elevates narrative synthesis and cross-industry reasoning. |
| **Phase 4** | **Continuous Learning Per-User RAG & Price Intelligence** | Turn every uploaded RFP, KAK, TOR, quotation, and completed project into structured institutional memory inside each user's isolated `pgvector` Knowledge Graph—so the AI grows progressively smarter about the user's product catalog, pricing behavior, technical playbooks, and domain nuances across any industry. |
| **Phase 5** | **Enterprise Governance, Eval & Deal Desk Workflow** | *(1)* **Mandatory Clause Compliance Cross-Check** (*gugur/mandatory* requirement verification so zero disqualifying tender clauses are missed); *(2)* **Win/Loss & Pricing Intelligence Loop** (learn winning discount & margin patterns by industry); *(3)* **Automated AI Evaluation Suite** (citation faithfulness score, Python-verified math checks, token FinOps per deal); *(4)* **Multi-Role Deal Desk Approval** (SA → Commercial → Finance P&L → Executive Sign-off) fully backed by Supabase PostgreSQL + `pgvector`. |

---

## System Architecture

```mermaid
flowchart LR
    UI["Solution Studio — Next.js 15\n(Supabase Light/Dark · Framer Motion)"] --> API["FastAPI Python Engine\n(HF Spaces Docker :7860)"]
    UI <--> AUTH["Supabase Auth + PostgreSQL RLS"]
    API --> ING["Multi-Format Ingestor\n(PDF · DOCX · Email Thread)"]
    ING --> PII["PII Redaction Guardrail"]
    PII --> RAG["Per-User Dynamic RAG\n(Local Free + BYOK Embeddings)"]
    API --> CAT["5-Treatment Product Catalog\n(Manual · XLSX/CSV · Quotation)"]
    API --> VAULT["AES-256 Encrypted BYOK Vault"]
    RAG --> LLM["Dual Execution Engine\n(Deterministic Python | Live BYOK AI)"]
    CAT --> TCO["Treatment-Aware Deal Desk P&L"]
    LLM --> EXP["Deliverables\n(.pptx · .pdf · .xlsx · .md)"]
```

Reference Docs:
- [Product Requirements Document (PRD)](docs/PRD.md)
- [System Architecture & ADRs](docs/ARCHITECTURE.md)
- [Zero-Cost Cloud Deployment Guide](docs/DEPLOYMENT.md)
- [Supabase Shared Suite RLS + `pgvector` Schema](docs/supabase_schema.sql)

---

## Tech Stack
- **Backend & Python Engine:** Python 3.12, FastAPI, Pydantic v2, `pypdf`, `python-docx`, `python-pptx`, `reportlab`, `openpyxl`, `cryptography` (AES-256 Fernet), `PyJWT`, `pytest`
- **Frontend:** Next.js 15 (App Router, Static Export), TypeScript, Tailwind CSS v4, Framer Motion, Recharts, Mermaid, Lucide Icons
- **Auth, Data & Deployment:** Supabase (Auth + PostgreSQL RLS + `pgvector`), Docker (Hugging Face Spaces `CPU Basic` 16GB Free), Cloudflare Pages, GitHub Actions CI

---

## Quickstart (Local Full Stack)

### 1. Backend (`http://localhost:8000`)
```bash
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# Run all 16 automated tests
$env:PYTHONPATH = "."
pytest -v

# Launch FastAPI
uvicorn app.main:app --reload --port 8000
```

### 2. Frontend (`http://localhost:3000`)
```bash
cd frontend
npm install
npm run dev
```

For **$0/month cloud deployment** (Hugging Face Spaces + Cloudflare Pages + Supabase), see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

---

## Part of the Enterprise AI Solutions Portfolio Suite
1. **`enterprise-rfp-architect`** *(v4.0 MVP — Active Roadmap)* — Applied AI: Multi-Input RFP/KAK/TOR to Architecture, 5-Treatment P&L & Executive Deliverables
2. `autonomous-account-strategy-agent` *(Next)* — Autonomous AI: Multi-Agent B2B Account Strategy & Human-in-the-Loop Automation
3. `enterprise-data-to-deck` *(Planned)* — AI Data Intelligence: Medallion Data Pipeline (DuckDB) to Executive `.pptx` Presentation Deck
4. `enterprise-ai-gateway` *(Planned)* — System Architecture: Multi-Tenant AI Gateway, Guardrails & FinOps Control Plane
