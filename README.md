# Enterprise RFP & Solution Architect Copilot

> **Applied AI Workbench for B2B Enterprise Solution Architects** — Transform raw client RFPs into grounded solution architectures, compliance matrices, risk registers, and 3-year TCO/ROI financial models.

[![CI](https://github.com/KillerGenX/enterprise-rfp-architect/actions/workflows/ci.yml/badge.svg)](https://github.com/KillerGenX/enterprise-rfp-architect/actions/workflows/ci.yml)
[![Backend](https://img.shields.io/badge/Backend-FastAPI%20%7C%20Python%203.12-009688)](#tech-stack)
[![Frontend](https://img.shields.io/badge/Frontend-Next.js%2015%20%7C%20Tailwind-000000)](#tech-stack)
[![Auth](https://img.shields.io/badge/Auth%20%26%20DB-Supabase%20RLS-3ECF8E)](#tech-stack)
[![Deploy](https://img.shields.io/badge/Deploy-Cloudflare%20Pages%20%2B%20HF%20Spaces-F38020)](docs/DEPLOYMENT.md)

---

## Business Problem & Value
Enterprise pre-sales and solution architecture teams spend days manually parsing multi-domain RFPs (Connectivity/SD-WAN, Sovereign Cloud, Cybersecurity, AI Infrastructure, IoT) and aligning technical designs with commercial TCO/margin targets.

**Enterprise RFP Architect** turns raw discovery briefs into executive-ready solution blueprints while enforcing enterprise guardrails:
- **Pre-LLM PII Redaction Guardrail:** Automatically detects and masks emails, phone numbers, IPv4 addresses, and tax/national IDs before any text touches external LLM providers.
- **Hybrid RAG (BM25 + Semantic RRF):** Retrieves grounded service SKUs with explicit citations (`BM25`, `Semantic Cosine`, and `Hybrid RRF` scores) and auto-infers sizing units from RFP numbers.
- **Live Mermaid Architecture & ADRs:** Synthesizes reference topology diagrams, Architecture Decision Records, and severity-ranked Risk Registers.
- **Interactive 3-Year TCO, Margin & ROI Simulator:** Real-time commercial sliders for discounts, contract term, unit sizing, provider gross margin %, client ROI %, payback period, and budget fit.

> **Confidentiality Notice:** All sample RFPs, service SKUs, and pricing figures in `data/` are **100% synthetic** for portfolio demonstration. No proprietary or client data is used.

---

## Competency Highlights Demonstrated
| Competency | Implementation in This Repository |
| :--- | :--- |
| **AI Engineering** | Hybrid RAG (BM25 + Semantic Cosine + RRF), Pre-LLM PII Guardrails, Dual-Mode LLM Adapter (`Demo` + `Gemini`/`OpenAI`) |
| **System Architecture** | Decoupled Cloudflare Pages + HF Spaces Docker Container + Supabase Auth/RLS, documented ADRs & Mermaid topologies |
| **Automation** | Automated RFP-to-Blueprint pipeline, one-click Markdown proposal export, GitHub Actions CI (`pytest` + Next.js static build) |
| **Business Thinking** | 3-Year CAPEX/OPEX cashflow modeling, Provider Gross Margin %, Client ROI Payback, Budget Variance & Discovery Questions |

---

## System Architecture

```mermaid
flowchart LR
    UI["Next.js 15 Static Export\n(Cloudflare Pages)"] --> API["FastAPI Container\n(HF Spaces Docker :7860)"]
    UI <--> AUTH["Supabase Auth + PostgreSQL RLS"]
    API --> PII["PII Redaction Guardrail"]
    PII --> RAG["Hybrid RAG\n(BM25 + Semantic RRF)"]
    RAG --> LLM["Dual-Mode LLM Adapter\n(Demo | Gemini | OpenAI)"]
    API --> TCO["3-Year TCO / Margin / ROI Engine"]
```

Read the full engineering documentation:
- [Product Requirements Document (PRD)](docs/PRD.md)
- [System Architecture & ADRs](docs/ARCHITECTURE.md)
- [Zero-Cost Production Deployment Guide](docs/DEPLOYMENT.md)
- [Supabase Auth & Row Level Security SQL](docs/supabase_schema.sql)

---

## Sprint Progress (Complete)
- [x] **Sprint 1:** Lean PRD, System Architecture, Synthetic Enterprise Catalog & Sample RFPs, Dual-Mode LLM Adapter, FastAPI Foundation
- [x] **Sprint 2:** PII Guardrail, Hybrid RAG Retriever (BM25 + Semantic RRF), Dual-Mode RFP Analyzer, Mermaid Architecture Generator, 3-Year TCO/ROI Engine, Markdown Exporter, `pytest` Suite (`9/9 passing`)
- [x] **Sprint 3:** Next.js 15 App Router Workbench (Static Export), Live Mermaid SVG Renderer, Interactive TCO/ROI Sliders, Supabase Auth & RLS Schema
- [x] **Sprint 4:** Production `Dockerfile` (Hugging Face Spaces UID 1000 / port `7860`), `docker-compose.yml`, GitHub Actions CI, Zero-Cost Cloud Deployment Guide

---

## Quickstart (Full Stack Local)

### 1. Backend (FastAPI — Port 8000)
```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# Run automated tests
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

Or run the containerized backend via Docker Compose:
```bash
docker compose up --build
```

For **$0/month live cloud hosting** (Hugging Face Spaces + Cloudflare Pages + Supabase), follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

---

## Part of the Enterprise AI Solutions Portfolio Suite
1. **`enterprise-rfp-architect`** *(Complete)* — Applied AI: RFP to Architecture & 3-Year TCO/ROI
2. `autonomous-account-strategy-agent` *(Next)* — Autonomous AI: Multi-Agent B2B Account Research & Solutioning
3. `enterprise-data-to-deck` *(Planned)* — AI Data Intelligence: Medallion Data Pipeline to Executive `.pptx` Deck
4. `enterprise-ai-gateway` *(Planned)* — System Architecture: Multi-Tenant AI Gateway & FinOps Control Plane
