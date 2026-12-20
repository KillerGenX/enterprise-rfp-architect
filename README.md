# RFP Architect v6.0 — Enterprise Tender Workbench & Deal Desk

> **Part of the Unified Enterprise AI Solutions Portfolio Suite (App #1 of 4)** — built with a **5-Step Guided Tender Journey**, **Full-Document PDF/Table Shredding (up to 300 pages)**, **Automatic Multimodal Vision OCR**, **Hybrid RAG (`pgvector` + SQLite FTS5) with Verifiable `E1` / `[Hal X]` Citations**, **Two-Way Self-Learning Playbook**, **Precision Deal Desk (Exact Rupiah, PPN 11%, COGS, FX USD)**, and **Dual-Mode 4-Format Enterprise Deliverables (`.pdf`, `.docx`, `.pptx`, `.xlsx`)**.

**Repository:** `https://github.com/KillerGenX/enterprise-rfp-architect`  
**Design System:** **Warm Boutique Executive 2026** (Warm Archival Ivory `#FAF9F6` default + Warm Obsidian `#0F0F0E` dark mode, charcoal CTAs, restrained deep emerald accents, optical `framer-motion` transitions, global `Ctrl+K` Command Palette).

---

## 1. Shared Portfolio Suite (`enterprise-ai-suite`)

| App | Product | Shared Supabase Tables |
|---|---|---|
| **App #1** *(this repo)* | **RFP Architect v6.0** — Tender Shredding, RAG, Deal Desk & Dual-Mode Proposals | `rfp_projects`, `rfp_project_chunks`, `user_credentials`, `seller_profiles`, `product_catalog`, `kb_documents`, `kb_chunks`, `agent_memory` |
| **App #2** | **AccountPilot** (`autonomous-account-strategy-agent`) — Proactive Account Strategy & Pitch Handoffs | `agent_accounts`, plus shared `user_credentials`, `seller_profiles`, `product_catalog`, `kb_documents`, `kb_chunks`, `agent_memory` |
| **App #3** | **DeckArchitect** (`enterprise-data-to-deck`) — Universal DuckDB Data-to-Deck Studio | `deck_projects`, plus shared suite tables |
| **App #4** *(Planned)* | **Enterprise AI Gateway** (`enterprise-ai-gateway`) — Unified Governance, Routing & Audit Layer | Shared `user_credentials`, `agent_memory` & audit tables |

---

## 2. Architecture & Flow Overview

```mermaid
flowchart LR
    U["Multi-File Tender Intake<br/>PDF / DOCX / PPTX / XLSX / EML / TXT"] --> OCR["300p Parser & Table Shredder<br/>PyMuPDF + pdfplumber + Vision OCR"]
    OCR --> RAG["Dual-Layer Hybrid RAG<br/>kb_chunks + rfp_project_chunks<br/>pgvector + FTS5 RRF"]
    RAG --> S1["1. Bahan & Tanya<br/>E1 / Hal X Citations"]
    S1 --> S2["2. Bedah & Diskusi AI<br/>Go/No-Go + Interactive Chat"]
    S2 --> S3["3. Solusi & Risiko<br/>Compliance + Architecture + 3-Persona Critique"]
    S3 --> S4["4. Precision Deal Desk<br/>Exact IDR, PPN 11%, COGS, FX USD"]
    S4 --> S5["5. Pitch & Dual-Mode Export<br/>Client-Safe vs Internal CFO"]
    S5 --> OUT["4-Format Deliverables<br/>PDF / DOCX / PPTX / XLSX"]
    S4 -.->|"Edit-Diff Learning"| MEM["Two-Way Self-Learning<br/>agent_memory + Pinned SOPs"]
    S5 -.->|"Win / Loss Lessons"| MEM
    MEM -.->|"Rank #0 Playbook & Precedents"| S2
```

---

## 3. What Is New in v6.0

### A. 5-Step Guided Tender Journey (Anti-Clutter Flow)
1. **Step 1 — Bahan & Tanya:** Multi-file intake (`.pdf`, `.docx`, `.pptx`, `.xlsx`, `.csv`, `.eml`, `.txt`, `.md`), OCR/chunk counters, plus **"Tanya Dokumen Tender Ini"** instant Q&A grounded in `rfp_project_chunks` with verifiable `[Hal X]` page citations.
2. **Step 2 — Bedah & Diskusi AI:** Multi-angle tender shredding (zero 18K truncation!) producing a **Go/No-Go Scorecard**, Mandatory (`Gugur`) clause list with source pages, and an **Interactive AI Discussion** chat with clickable **Quick-Reply Chips** before generating full solutions and pricing.
3. **Step 3 — Solusi & Risiko:** Sub-tabs for **Compliance Matrix Heatmap + Verifiable `E1` Evidence Drawer**, **Architecture Blueprint** (`MermaidDiagram`), **Implementation Plan**, **Aanwijzing Pre-Bid War-Room + 4×3 Risk Matrix**, **3-Persona Adversarial Critique** (`Procurement · CIO · CFO`), and **Past-Tender Precedents**.
4. **Step 4 — Precision Deal Desk:** Clean 2-column financial strip (**Contract Value Waterfall Chart** + **Calibrated Margin Guardrail Ruler** with spring needle + PPN 11% + editable USD FX + Tenor/Discount levers) over a **Stripe-style 6-column BoQ table** — clicking any row opens a **Slide-Over Row Editor** (eliminating 40+ cramped inline inputs!).
5. **Step 5 — Pitch & Dual-Mode Export:** **Boardroom 16:9 Pitch Studio** (with `Client Pitch` privacy curtain & `F` Theater Mode) + clean download cards separating **Client-Safe Pack** vs **Internal CFO Pack**.

### B. Full-Document Parsing, Vision OCR & Hybrid RAG
- **300-Page PDF + Markdown Table Extraction:** `PyMuPDF` (`fitz`) + `pdfplumber` (no 60-page cutoff), DOCX XML document-order parsing (headings stay coupled to tables), Excel up to 2,500 rows/sheet across 20 sheets, and MIME-safe `.eml` parsing.
- **Automatic Scanned-Page Vision OCR:** Detects low-text scanned PDF pages and renders 150 DPI images to **Gemini / Vertex AI Native Multimodal Vision** (auto-enabled for Live BYOK sessions).
- **Hybrid RAG (Two Layers):**
  - **Company RAG (`kb_chunks`):** Categorized docs (`Company Profile`, `Product Spec & SLA`, `Sertifikat ISO/TKDN`, `Case Study`, `Legal`) + interactive **RAG Grounding Q&A Playground**.
  - **Project Tender RAG (`rfp_project_chunks`):** Indexes full 100+ page tenders locally via SQLite FTS5 BM25 and in Supabase via **`pgvector` (`vector(768)`) + PostgreSQL FTS Reciprocal Rank Fusion**.

### C. Two-Way Self-Learning Intelligence (`agent_memory`)
- **Pinned Permanent SOP Playbook:** Pin golden rules (`PUT /api/v1/memory/{id}/pin`) that always rank #0 across every agent run.
- **Edit-Diff Learning:** Saving edits in the Deal Desk automatically extracts *Before → After* diffs (discount, tenor, margin, SKU changes) into `edit_diff` memory.
- **Win / Loss Post-Mortem Loop:** Record `Won / Lost (Price) / Lost (Technical) / No Decision` outcomes with lessons learned for future bids in the same industry.
- **Past-Tender Precedents:** Automatically retrieves similar historical tenders (boosting `Won` projects).

### D. Dual-Mode 4-Format Enterprise Deliverables (`Client-Safe` vs `Internal CFO`)
| Format | `Client-Safe` (`?mode=client`) | `Internal CFO` (`?mode=internal`) |
|---|---|---|
| **PDF (`.pdf`)** | Branded Cover Page, Doc Control, TOC, running `Page X of Y`, **2× supersampled Architecture Diagram PNG**, exact BoQ + **PPN 11%**, Assumptions & Sign-Off (**ZERO margin / COGS / readiness / LLM leaks!**) | Adds Bid Readiness, Margin Guardrail, & 3-Persona Critique |
| **Word (`.docx`)** | **100% Native Editable Microsoft Word** matching executive PDF structure + embedded diagram PNG + repeated headers + Sign-Off block | Adds internal deal notes & risk/margin summary |
| **PowerPoint (`.pptx`)** | **Warm Boutique Executive 16:9**, **Native Editable Tables** (auto-paginated > 7 rows — zero truncation!), **Styled Native Clustered Chart**, Architecture Diagram PNG, Brand Logo + **Corporate `.pptx` Template** | Includes internal margin, speaker notes & critique slide |
| **Excel (`.xlsx`)** | 3 clean procurement sheets (`Executive Summary`, `Commercial BoQ` w/ PPN 11%, `Compliance & Clarification`) | **5-sheet CFO Financial Model** (`Assumptions & FX`, `Internal BoQ & P&L` w/ **live COGS, Margin `%`, & Guardrail `=IF()` formulas**, `Cashflow YoY Y1–Y5`, `Discount Sensitivity 0–20%`, `Compliance & Risks`) |

### E. Smart `My Company` Hub
- **Brand Kit:** Upload company logo (PNG/JPG/SVG), brand hex color, and corporate `.pptx` master template **once** — applied globally to PDF, DOCX, and PPTX exports.
- **Proof Points & Win Themes:** Interactive list injected into executive summaries & compliance responses.
- **Per-SKU Currency (`IDR`/`USD`) & Floor Margin `%`:** Catalog matching lifted past 35 SKUs with semantic pre-ranking.

---

## 4. Key API Endpoints (v6.0)

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/api/v1/projects/shred` | Ingest multi-file tenders (300p PDF + tables + auto Vision OCR), index chunks & generate Go/No-Go brief |
| `POST` | `/api/v1/projects/{id}/discuss` | Interactive pre-proposal AI strategy discussion with quick-reply chips |
| `POST` | `/api/v1/projects/{id}/ask` | Hybrid RAG Q&A grounded in `rfp_project_chunks` with verifiable `[Hal X]` citations |
| `POST` | `/api/v1/projects/{id}/analyze-stream` | Real-time SSE 4-agent pipeline (Compliance, Solution, Deal Desk, 3-Persona Critique) |
| `PUT` | `/api/v1/projects/{id}/outcome` | Record `Won / Lost / No Decision` post-mortem lessons into `agent_memory` |
| `PUT` | `/api/v1/memory/{id}/pin` | Pin/unpin permanent SOP playbook rules (always ranked #0) |
| `POST` | `/api/v1/company/kb/qa` | Test company RAG grounding via interactive Q&A Playground |
| `POST` | `/api/v1/company/template` | Upload corporate `.pptx` master template for branded slide exports |
| `GET` | `/api/v1/projects/{id}/export/{pdf\|docx\|pptx\|xlsx}?mode=client\|internal` | Download Dual-Mode deliverables (`client` scrubs margins/COGS/readiness/LLM refs) |

---

## 5. Supabase Database Migration (One-Time Setup)

Run these idempotent SQL scripts in your shared Supabase project (`enterprise-ai-suite`) **SQL Editor**:
1. Existing base tables (if fresh DB): [`docs/supabase_schema.sql`](docs/supabase_schema.sql)
2. **New v6.0 Hybrid RAG & Workbench upgrade:** [`docs/supabase_schema_v6_rag.sql`](docs/supabase_schema_v6_rag.sql) *(safe to run on top of existing App #1/#2/#3 tables — adds `rfp_project_chunks`, `match_kb_chunks_hybrid`, `current_stage`, `discussion_json`, `shred_summary_json`, `outcome_status`, and `pinned` on `agent_memory`).*

---

## 6. Local Setup & Verification

### Backend (FastAPI + PyMuPDF + pdfplumber + Hybrid RAG)
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\pip.exe install -r requirements.txt
.\.venv\Scripts\python.exe -m pytest -v
.\.venv\Scripts\uvicorn.exe app.main:app --reload --host 127.0.0.1 --port 8000
```

### Frontend (Next.js 15 + Tailwind v4 + Framer Motion + Recharts)
```powershell
cd frontend
npm install
npm run build
npm run dev
```

Open `http://localhost:3000`. Press **`Ctrl+K`** anytime to open the global Command Palette.

---

## 7. Current Status & Verification (v6.0)

- **Backend Test Suite:** Verified **8/8 passed** (`test_rfp_v5_suite.py` 6/6 + `test_rfp_v6_suite.py` 2/2) covering ingestion, Hybrid RAG, exact Rupiah calculations, two-way self-learning, and zero client-mode leaks across all 4 export formats.
- **Frontend Production Build:** Clean Next.js 15 TypeScript/ESLint build (`npm run build`, 0 errors).
- **Live E2E Test (BYOK Vertex AI):** Verified end-to-end shredding (`POST /api/v1/projects/shred`) and 4-pass multi-agent SSE analysis (`POST /api/v1/projects/{id}/analyze-stream`) on `vertex:gemini-4-neon` returning `200 OK` (~25s shred + ~158s full multi-agent pipeline).
- **Graceful Local Fallback:** If `docs/supabase_schema_v6_rag.sql` has not yet been applied in Supabase (or during transient Supabase `ConnectError`), Hybrid RAG automatically falls back to local **SQLite FTS5** without interrupting analysis.

---

## 8. Roadmap (Next Milestones)

- **Multi-User RBAC & Approval Workflow:** Role-based bid review gates (Solution Architect → Commercial/CFO → Executive Sign-Off) with audit trails.
- **Enterprise Cloud Connectors:** Direct ingestion from SharePoint, Google Drive, and email inboxes.
- **Automated Bid-Portal Tracking:** Deadlines, addendum monitoring, and versioned tender delta comparisons.
- **Custom DOCX Corporate Templates:** Upload branded Word master templates alongside `.pptx` templates.
