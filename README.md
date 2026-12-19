# RFP Architect — Enterprise RFP & Solution Architect Copilot (`v5.0`)

> **Enterprise AI Solutions Portfolio Suite · App #1 (Applied AI, Multi-Agent RAG & Commercial Deal Desk)**
> Transforms multi-format enterprise bid documents (**PDF KAK/TOR/RFP, DOCX specs, XLSX BoQs, PPTX briefs, and Email/WhatsApp threads**) into grounded solution architectures, **Mandatory Clause (`Gugur`) Compliance Matrices**, **Aanwijzing Pre-Bid Clarification Packs**, **Flexible Commercial BoQ & Margin Models**, and consulting deliverables (`.pptx`, `.pdf`, `.xlsx`, `.md`) — **synced 2-way with App #2 ([`autonomous-account-strategy-agent`](https://github.com/KillerGenX/autonomous-account-strategy-agent)) via a shared Supabase RLS suite.**

[![CI](https://github.com/KillerGenX/enterprise-rfp-architect/actions/workflows/ci.yml/badge.svg)](https://github.com/KillerGenX/enterprise-rfp-architect/actions/workflows/ci.yml)
[![Status](https://img.shields.io/badge/Maturity-~50%25%20Enterprise%20v5.0-10B981)](#honest-current-status-v50--50--roadmap-to-production)
[![Backend](https://img.shields.io/badge/Backend-Python%203.12%20%7C%20FastAPI-10B981)](#tech-stack)
[![Frontend](https://img.shields.io/badge/Frontend-Next.js%2015%20%7C%20Recharts%20%7C%20Mermaid-111827)](#tech-stack)
[![Security](https://img.shields.io/badge/Security-Supabase%20RLS%20%2B%20AES--256%20Vertex%2FBYOK-059669)](#key-capabilities-implemented-v50)

---

## Portfolio Suite Continuity (Reactive RFP Execution + Proactive Account Hunting)

| Portfolio Pillar | Application | Enterprise Pre-Sales Stage | Shared Supabase Tables (`enterprise-ai-suite`) |
|---|---|---|---|
| **App #1 — Applied AI (This Repo)** | **`enterprise-rfp-architect`** | **Reactive / Inbound** (Client sends KAK / TOR / RFP / Email brief) | `rfp_projects`, `product_catalog`, `kb_documents`, `kb_chunks`, `seller_profiles`, `agent_memory`, `user_credentials` |
| **App #2 — Autonomous AI** | [`autonomous-account-strategy-agent`](https://github.com/KillerGenX/autonomous-account-strategy-agent) | **Proactive / Outbound** (Account hunting, KYC & C-level pitching *before* RFP) | 1-click Handoff writes directly to `public.rfp_projects` → appears automatically in App #1 with **`From AccountPilot`** badge |

---

## 4-Agent Real-Time SSE Architecture (`v5.0`)

```mermaid
flowchart LR
    Intake["Multi-Format Intake<br/>PDF · DOCX · PPTX · XLSX<br/>Email / WhatsApp Thread<br/>AccountPilot Handoff"] --> PII["PII Redaction Guardrail<br/>Email · Phone · NPWP · IPv4"]
    PII --> A1["Agent 1 · Extractor<br/>Scope · Tenor · Scale<br/>Mandatory (Gugur) Clauses"]
    A1 --> A2["Agent 2 · Architect & BoQ<br/>My Company + Chunked RAG KB<br/>Product Catalog + Shared Memory<br/>Mermaid Topology · Compliance · BoQ"]
    A2 --> A3["Agent 3 · Procurement Red-Team<br/>Bid Readiness Score (0–100)<br/>Aanwijzing Q&A Pack · Risks"]
    A3 -->|"Readiness < 78<br/>(Surgical Fast Revision)"| A2
    A3 -->|"Readiness >= 78"| A4["Agent 4 · Deliverables<br/>8-Slide Deck (.pptx) · Proposal (.pdf)<br/>Live-Formula Excel BoQ (.xlsx) · .md"]
```

---

## Key Capabilities Implemented (`v5.0`)

### 1. Anti-Slop Executive Studio UI (`Next.js 15` + `Tailwind v4` + `Recharts` + `Mermaid`)
- Rebuilt from scratch to match App #2's design system ([DESIGN.md](DESIGN.md)): Light & Dark mode, collapsible 3-item sidebar (**`RFP Projects` · `My Company` · `API Keys`**), 1-Box Multi-Input RFP Command Bar, real-time SSE per-agent progress feed with live elapsed seconds, and zero placeholder analytics.

### 2. 100% Pure Live AI + Shared Encrypted Vertex AI / BYOK Vault (`AES-256`)
- **Public Demo Sandbox (`Rp 0`, No Login):** Isolated synthetic KAK/TOR projects for instant portfolio exploration.
- **Authenticated Supabase RLS Workspace:** Starts cleanly at `0` deals, runs **100% Pure Live AI** (zero silent template fallback), and shares `public.user_credentials` with App #2 — supporting **Google Cloud Vertex AI (Service Account JSON with native RS256 OAuth2 JWT minting)**, **Gemini AI Studio**, and **OpenAI-Compatible** endpoints with live model scanning and thinking-model (`thought: true`) filtering.

### 3. Unified `My Company` Hub (Synced 2-Way with App #2)
- **Seller Company Profile + 1-Box AI Auto-Research** (`public.seller_profiles`).
- **Chunked RAG Knowledge Base** (`public.kb_documents` + `public.kb_chunks`) with page/slide chunking for PDF, DOCX, PPTX, XLSX, CSV, TXT + BM25 Top-8 retrieval + interactive **`Test RAG search`**.
- **Universal AI Product Catalog & Pricing Importer** (`public.product_catalog`): upload any PDF quotation, Word proposal, Excel BoQ, PPTX deck, CSV, or paste raw email/WhatsApp quotes → Live AI extracts structured SKUs into an editable review table → 1-click bulk save to Supabase.
- **Cumulative Cross-App AI Memory** (`public.agent_memory`): BoQ adjustments, KAK/TOR uploads, and architect steering notes continuously improve both App #1 and App #2.

### 4. Enterprise Bid & Tender Superpowers
- **Mandatory Clause Compliance Matrix (`Gugur` vs `Optional`):** Tracks critical tender clauses (TKDN, UU PDP, POJK, SLA, Data Residency) with `Comply / Partial / Gap` filters, evidence citations, and mitigation actions.
- **Aanwijzing (Pre-Bid Clarification) Q&A Pack:** Automatically produces 5–8 practical clarification questions for procurement committees — with commercial/technical risk rationale, protective default assumptions, and **1-Click Copy All Questions**.
- **Flexible Commercial BoQ & Deal Desk Builder:** Editable contract duration (**`1–5 Yr` / `1–120 months`**), **Discount (%)**, **Gross Margin Guardrail** (`Healthy >= 30%`, `Tight 18–29%`, `Approval Needed < 18%`), `+ From Catalog`, `+ Custom Item`, row deletion, inline Qty/UoM/OTC/MRC/Margin%/Treatment/Billing editing, and **`Save BoQ & Teach AI`**.
- **Consulting Exporters:** 8-Slide 16:9 Proposal Deck (`.pptx` with native chart + 1:1 live browser studio), Formal Multi-Page Proposal (`.pdf`), **3-Sheet Editable Excel BoQ (`.xlsx` with live `=SUM()` & discount formulas)**, and Markdown (`.md`).

---

## Tech Stack
- **Backend & Python Engine:** Python 3.12, FastAPI, Pydantic v2, `httpx`, `pypdf`, `python-docx`, `python-pptx`, `reportlab`, `openpyxl`, `cryptography` (AES-256 Fernet), `PyJWT`, `pytest`
- **Frontend:** Next.js 15 (App Router, Static Export), TypeScript, Tailwind CSS v4, Framer Motion, Recharts, Mermaid, Lucide Icons
- **Auth & Data:** Supabase Auth + PostgreSQL Row Level Security (`docs/supabase_schema.sql`), Local SQLite cache, GitHub Actions CI

---

## Quick Start (Local Development)

### 1. Backend (`http://127.0.0.1:8000`)
```bash
cd backend
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# Run automated pytest suite
$env:PYTHONPATH = "."
pytest -v

# Start FastAPI
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

### 2. Frontend (`http://localhost:3000`)
```bash
cd frontend
cp .env.example .env.local
npm install
npm run dev
```
Open **`http://localhost:3000`** — test instantly in Demo Sandbox or click **Sign in** to connect your shared Supabase workspace (credentials, `My Company`, RAG KB, and Catalog from App #2 sync automatically).

---

## Honest Current Status (`v5.0` ≈ 50%) & Roadmap to Production

**Verified Working Today (`v5.0`):**
- Unified Anti-Slop UI, Real-Time SSE 4-Agent RFP pipeline, shared Vertex AI/BYOK Vault, 2-way Supabase sync (`rfp_projects`, `seller_profiles`, `kb_chunks`, `product_catalog`, `agent_memory`), Mandatory Compliance Matrix, Aanwijzing Q&A Pack, Flexible BoQ Deal Desk Builder with Margin Guardrail, and `.pptx` / `.pdf` / live-formula `.xlsx` exports (`6/6 pytest` + clean `next build`).

**Remaining 50% — Planned Production Enterprise Roadmap (`v6.0+`):**
1. **Layout-Aware OCR & Complex Table Extraction:** Integrate `Docling` / `pdfplumber` + OCR for scanned BUMN/government tender PDFs and nested multi-page BoQ tables.
2. **Dense Vector + Hybrid Reranker (`pgvector`):** Upgrade BM25 chunk search on `public.kb_chunks` to true hybrid semantic + lexical retrieval with inline page citations.
3. **Custom Corporate PPTX/DOCX Brand Templates:** Upload corporate `.pptx` Slide Masters and render high-DPI architecture diagrams directly into exported slides & proposals.
4. **Multi-Role Deal Desk Approval Workflow:** Formal SA → Commercial Pricing → Finance P&L → Executive Sign-Off audit trail backed directly by Supabase PostgreSQL.

---

## Confidentiality & License
All demo scenarios, pricing figures, and KAK/TOR samples in `data/` are **100% synthetic** and contain zero proprietary employer, client, or GCP credential data. Licensed under MIT.
