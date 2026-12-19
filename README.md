# Enterprise RFP & Solution Architect Copilot (v2.2 Enterprise Edition)

> **Executive Solution Studio for B2B Enterprise Architects** — Transform multi-format RFPs, KAK/TOR PDFs, DOCX specs, and messy email threads into grounded solution blueprints, live Mermaid topologies, Rupiah (`IDR`)/`USD` financial models, and boardroom deliverables (`.pptx`, `.pdf`, `.xlsx`).

[![CI](https://github.com/KillerGenX/enterprise-rfp-architect/actions/workflows/ci.yml/badge.svg)](https://github.com/KillerGenX/enterprise-rfp-architect/actions/workflows/ci.yml)
[![Backend](https://img.shields.io/badge/Backend-FastAPI%20%7C%20Python%203.12-0D9488)](#tech-stack)
[![Frontend](https://img.shields.io/badge/Frontend-Next.js%2015%20%7C%20Recharts-111315)](#tech-stack)
[![Auth](https://img.shields.io/badge/Security-Supabase%20RLS%20%2B%20AES--256%20BYOK-0F766E)](#security--multi-user-architecture)
[![Deploy](https://img.shields.io/badge/Deploy-Cloudflare%20Pages%20%2B%20HF%20Spaces-D97706)](docs/DEPLOYMENT.md)

---

## Key Capabilities (v2.2)

### 1. Multi-Format Document & Thread Ingestion
- Upload **PDF** (RFP, KAK, TOR with page-by-page `[Halaman X]` attribution), **DOCX**, **TXT/MD**, or paste **Email Threads / Meeting Notes (MoM)**.
- **Pre-LLM PII Redaction Guardrail** strips emails, phone numbers, IPv4 addresses, and NPWP/National IDs automatically before synthesis.

### 2. Dynamic Multi-User RAG Studio (Zero Hardcoded Templates)
- Upload your own enterprise reference documents (product brochures, SLA guides, rate cards, architecture playbooks).
- Supports **Dual Embedding**:
  - **`Local Free (0 Cost)`**: Deterministic 256-dim multilingual vector + BM25 Hybrid RRF.
  - **`BYOK API Embedding`**: Google Gemini `text-embedding-004` or OpenAI `text-embedding-3-small` using your own encrypted key.
- Includes live **RAG Hit Testing** and strict per-user isolation.

### 3. Bahasa Indonesia & Rupiah (`IDR`) Native Deliverables
- Modern English App Shell (`Warm Paper` Light Mode + `Obsidian Graphite` Dark Mode) with toggleable output language (**Bahasa Indonesia Profesional** default / **English**) and currency (**IDR Rp** default / **USD $**).
- **1-Click Executive Exports:**
  - **7-Slide Executive Pitch Deck (`.pptx`)** with native editable PowerPoint cashflow charts & speaker notes.
  - **Formal A4 Boardroom Proposal (`.pdf`)**.
  - **Commercial BOM & 3-Year TCO Workbook (`.xlsx`)** with **live Excel formulas (`=SUM(...)`)**.
  - **Structured Markdown (`.md`)**.

### 4. Security & Multi-User Architecture
- **Public Demo Mode:** Zero-friction portfolio sandbox with Indonesian KAK/TOR/Email samples and zero API spend.
- **Authenticated Multi-User Mode (Supabase JWT + RLS):** Strict workspace isolation plus an **AES-256 Fernet Encrypted BYOK Vault** supporting Gemini, OpenAI, and custom sovereign endpoints (vLLM / Ollama / OpenRouter). Plaintext keys never return to the browser.

> **Confidentiality Notice:** All pre-loaded sample RFPs/KAK/TORs and pricing figures in `data/` are **100% synthetic**.

---

## System Architecture

```mermaid
flowchart LR
    UI["Solution Studio UI — Next.js 15\n(Light/Dark · Cloudflare Pages)"] --> API["FastAPI Engine\n(HF Spaces Docker :7860)"]
    UI <--> AUTH["Supabase Auth + PostgreSQL RLS"]
    API --> ING["Multi-Format Ingestor\n(PDF · DOCX · Email Thread)"]
    ING --> PII["PII Redaction Guardrail"]
    PII --> RAG["Dynamic Multi-User RAG\n(Local Free + BYOK Embeddings)"]
    API --> VAULT["AES-256 Encrypted BYOK Vault"]
    RAG --> LLM["Dual-Mode LLM\n(Demo | Gemini | OpenAI / Custom)"]
    API --> EXP["Deliverable Exporters\n(.pptx · .pdf · .xlsx · .md)"]
```

Documentation:
- [PRD](docs/PRD.md) · [System Architecture](docs/ARCHITECTURE.md) · [Zero-Cost Cloud Deployment](docs/DEPLOYMENT.md) · [Supabase RLS + pgvector SQL](docs/supabase_schema.sql)

---

## Quickstart (Full Stack Local)

### 1. Backend (FastAPI — Port 8000)
```bash
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# Run all 13 automated tests (Ingestion, PII, RAG, Vault, IDR TCO, PPTX/PDF/XLSX)
$env:PYTHONPATH = "."
pytest -v

# Start server
uvicorn app.main:app --reload --port 8000
```

### 2. Frontend (Next.js 15 — Port 3000)
```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000` to launch **Solution Studio**.

---

## Part of the Enterprise AI Solutions Portfolio Suite
1. **`enterprise-rfp-architect`** *(v2.2 Enterprise Edition — Complete)* — Applied AI: Multi-Input RFP/KAK/TOR to Architecture, Dynamic RAG & `.pptx`/`.pdf`/`.xlsx`
2. `autonomous-account-strategy-agent` *(Next)* — Autonomous AI: Multi-Agent B2B Account Strategy & HITL Automation
3. `enterprise-data-to-deck` *(Planned)* — AI Data Intelligence: Medallion Data Pipeline (DuckDB) to Executive `.pptx` Deck
4. `enterprise-ai-gateway` *(Planned)* — System Architecture: Multi-Tenant AI Gateway & FinOps Control Plane
