# Enterprise RFP & Solution Architect Copilot

> **Applied AI Workbench for B2B Enterprise Solution Architects** — Transform raw client RFPs into grounded solution architectures, compliance matrices, risk registers, and 3-year TCO/ROI financial models.

[![Stack](https://img.shields.io/badge/Backend-FastAPI%20%7C%20Python%203.11-009688)](#tech-stack)
[![Frontend](https://img.shields.io/badge/Frontend-Next.js%20%7C%20Tailwind-000000)](#tech-stack)
[![Auth](https://img.shields.io/badge/Auth%20%26%20DB-Supabase-3ECF8E)](#tech-stack)
[![Mode](https://img.shields.io/badge/Mode-Demo%20%2B%20Live%20LLM-blue)](#dual-mode-design)

---

## Business Problem & Value
Enterprise pre-sales and solution architecture teams spend days manually parsing multi-domain RFPs (Connectivity/SD-WAN, Sovereign Cloud, Cybersecurity, AI Infrastructure, IoT) and aligning technical designs with commercial TCO/margin targets.

**Enterprise RFP Architect** accelerates the discovery-to-blueprint workflow while enforcing enterprise guardrails:
- **PII Redaction Guardrail** before any text leaves your environment to an external LLM.
- **Hybrid RAG (BM25 + Semantic Search)** grounded strictly in your service catalog with explicit citations.
- **Auto-Generated Mermaid Architecture Diagrams** + Risk Register + ADR highlights.
- **3-Year TCO, Gross Margin & Client ROI Payback Simulator**.

> **Disclaimer:** All sample RFPs, service SKUs, and pricing figures in `data/` are **100% synthetic** for portfolio demonstration. No proprietary or client data is used.

---

## System Architecture

```mermaid
flowchart LR
    UI["Next.js Frontend\n(Cloudflare Pages)"] --> API["FastAPI Backend\n(HF Spaces Docker)"]
    UI <--> AUTH["Supabase Auth + PostgreSQL"]
    API --> PII["PII Redaction Guardrail"]
    PII --> RAG["Hybrid RAG\n(BM25 + Vector)"]
    RAG --> LLM["Dual-Mode LLM Adapter\n(Demo | Gemini | OpenAI)"]
    API --> TCO["3-Year TCO / ROI Engine"]
```

Read the full design docs:
- [Product Requirements Document (PRD)](docs/PRD.md)
- [System Architecture & ADRs](docs/ARCHITECTURE.md)

---

## Dual-Mode Design
- **Demo Mode (`APP_DEFAULT_MODE=demo`)**: Runs 100% locally or publicly with **zero API keys** and deterministic enterprise responses—safe for public portfolio demos.
- **Live LLM Mode (`mode=live`)**: Authenticated via Supabase Auth (or local API key) to synthesize custom RFPs with **Google Gemini** or **OpenAI-compatible** models.

---

## Tech Stack
- **Backend & AI Engine:** Python 3.11+, FastAPI, Pydantic v2, Hybrid RAG (BM25 + Vector), Docker
- **Frontend:** Next.js (App Router, TypeScript, Tailwind CSS) → deployable to **Cloudflare Pages**
- **Auth & Persistence:** Supabase (Auth, PostgreSQL + `pgvector`, Row Level Security)
- **Container Hosting:** Hugging Face Spaces (`CPU Basic` 16GB RAM Free) / Cloud Run / VPS

---

## Sprint Progress
- [x] **Sprint 1:** Lean PRD, System Architecture, Synthetic Enterprise Catalog & Sample RFPs, Dual-Mode LLM Adapter, FastAPI Foundation
- [x] **Sprint 2:** PII Guardrail, Hybrid RAG Retriever (BM25 + Semantic RRF), Dual-Mode RFP Analyzer, Mermaid Architecture Generator, 3-Year TCO/ROI Engine, Markdown Exporter, `pytest` Suite (9/9 passing)
- [x] **Sprint 3:** Next.js App Router Workbench UI (Static Export for Cloudflare Pages), Live Mermaid Renderer, Interactive TCO/ROI Sliders, Supabase Auth & Row Level Security SQL (`docs/supabase_schema.sql`)
- [ ] **Sprint 4:** Docker for Hugging Face Spaces, Cloudflare Pages Deploy Config, GitHub Actions CI

---

## Core API Endpoints (v0.2.0)
- `GET /health` — Service status, default mode, and dataset metrics
- `GET /api/v1/catalog` — Synthetic enterprise B2B service catalog
- `GET /api/v1/samples` — Pre-loaded synthetic enterprise RFP scenarios
- `POST /api/v1/guardrail/redact` — Standalone Pre-LLM PII redaction check
- `POST /api/v1/analyze` — End-to-end RFP analysis (`demo` or `live` LLM mode)
- `POST /api/v1/tco/simulate` — Real-time interactive 3-Year TCO, Margin & ROI simulation
- `POST /api/v1/export/markdown` — Export generated blueprint to Markdown

## Quickstart (Full Stack Local)

### 1. Backend (FastAPI — Port 8000)
```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# Run automated test suite
$env:PYTHONPATH = "."
pytest -v

# Start FastAPI server
uvicorn app.main:app --reload --port 8000
```

### 2. Frontend (Next.js — Port 3000)
```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000` in your browser. For optional private workspace persistence, run [docs/supabase_schema.sql](docs/supabase_schema.sql) in Supabase SQL Editor and set `NEXT_PUBLIC_SUPABASE_URL` & `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

Then open `http://localhost:8000/docs` to explore the interactive OpenAPI Swagger UI.

---

## Part of the Enterprise AI Solutions Portfolio Suite
1. **`enterprise-rfp-architect`** *(This repo)* — Applied AI: RFP to Architecture & TCO/ROI
2. `autonomous-account-strategy-agent` — Autonomous AI: Multi-Agent B2B Account Research & Solutioning *(Planned)*
3. `enterprise-data-to-deck` — AI Data Intelligence: Raw Data Pipeline to Executive `.pptx` Deck *(Planned)*
4. `enterprise-ai-gateway` — System Architecture: Multi-Tenant AI Gateway & FinOps Control Plane *(Planned)*
