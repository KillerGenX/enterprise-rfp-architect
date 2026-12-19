# Product Requirements Document (PRD) — Enterprise RFP & Solution Architect Copilot

## 1. Executive Summary
**Enterprise RFP & Solution Architect Copilot** (`enterprise-rfp-architect`) is an Applied AI workbench designed for B2B Enterprise Solution Architects and Pre-Sales Engineers. It transforms raw client Request for Proposal (RFP) documents and discovery briefs into validated solution blueprints—complete with **requirement & compliance extraction**, **Hybrid RAG service catalog mapping**, **auto-generated Mermaid system architecture**, **risk registers**, and a **3-year TCO / ROI / Gross Margin financial model**.

> **Confidentiality Notice:** All sample RFPs, pricing models, and service catalogs in this repository are **100% synthetic** and created solely for educational and portfolio demonstration purposes.

---

## 2. Problem Statement & Business Value
Enterprise B2B pre-sales teams face recurring bottlenecks when responding to complex multi-domain RFPs (Cloud, Connectivity/SD-WAN, Cybersecurity, Sovereign AI, IoT):
- **Slow discovery-to-proposal cycles:** Manually parsing 50–100+ page RFPs and mapping them to internal service catalogs takes days.
- **Inconsistent architecture quality:** Solution designs vary widely across architects and often miss compliance, HA/DR, or security guardrails early in the deal.
- **Disconnected commercial sizing:** Technical designs are frequently built without immediate visibility into 3-year TCO, gross margin, and client ROI payback.

### Target Business Impact
| Metric | Baseline (Manual) | Target (AI-Assisted) |
| :--- | :--- | :--- |
| Initial RFP Requirement & Gap Analysis | 6–12 hours | < 5 minutes |
| Draft Reference Architecture + Risk Register | 1–2 days | < 10 minutes |
| Preliminary TCO / ROI & Margin Simulation | 4–6 hours | Real-time interactive |

---

## 3. Target Users & Access Modes
1. **Public Portfolio Visitor (`Demo Mode`):**
   - No login or API key required.
   - Runs against deterministic synthetic responses & pre-loaded enterprise RFP scenarios.
   - Zero LLM API cost exposure.
2. **Authenticated Architect (`Live LLM Mode` via Supabase Auth):**
   - Logs in via Supabase Auth to unlock Live LLM synthesis (Google Gemini or OpenAI-compatible API).
   - Can upload custom RFP text/documents, customize commercial assumptions, and persist proposal workspaces securely with PostgreSQL Row Level Security (RLS).

---

## 4. Functional Scope

### Core Capabilities
1. **RFP Ingestion & PII Guardrail:**
   - Accepts pasted RFP brief, Markdown/TXT, or PDF upload.
   - Automatically detects and redacts sensitive PII (emails, phone numbers, tax/ID numbers) before sending prompts to any external LLM.
2. **Requirement & Compliance Extractor:**
   - Extracts structured functional requirements, non-functional requirements (SLA, RPO/RTO, latency), and regulatory/compliance constraints (e.g., data residency, ISO 27001, zero-trust).
3. **Hybrid RAG Service Catalog Mapper:**
   - Combines keyword retrieval (**BM25**) + semantic vector search (**ChromaDB / pgvector**) against a synthetic enterprise service catalog.
   - Every recommended service includes **explicit source citations** to prevent hallucinations.
4. **Solution Architecture & Risk Generator:**
   - Generates a valid **Mermaid architecture diagram** tailored to the RFP topology.
   - Outputs an Architecture Decision Record (ADR) summary and a technical/delivery **Risk Register** with mitigations.
5. **Commercial TCO / ROI & Margin Simulator:**
   - Interactive financial modeling (CAPEX, monthly OPEX, implementation fees, 3-year TCO, provider gross margin %, and client ROI payback months).
6. **Structured Export:**
   - Export full Solution Blueprint as Markdown (`.md`) or JSON for downstream proposals.

---

## 5. Non-Functional Requirements
- **Dual-Mode Architecture:** Must run 100% locally in `Demo Mode` without external API keys.
- **Security:** Strict PII masking before LLM calls; Supabase Auth + RLS for multi-user isolation; no hardcoded secrets.
- **Portability:** Containerized Python FastAPI backend (`Dockerfile`) deployable to Hugging Face Spaces (`CPU Basic` 16GB Free), Google Cloud Run, Render, or any VPS; Next.js frontend deployable to Cloudflare Pages.
- **Observability & Quality:** Automated `pytest` suite covering PII guardrails, RAG retrieval, TCO math, and API contracts + GitHub Actions CI.

---

## 6. Sprint Roadmap

| Sprint | Milestone | Key Deliverables |
| :--- | :--- | :--- |
| **Sprint 1** | **PRD, Architecture & Foundation** | `PRD.md`, `ARCHITECTURE.md`, repo skeleton, synthetic service catalog & sample RFPs, Dual-Mode LLM adapter (`Demo` + `Gemini`/`OpenAI`), FastAPI base app. |
| **Sprint 2** | **Core AI & Commercial Engine** | PII Guardrail, Hybrid RAG retriever (BM25 + Vector), Structured RFP Analyzer, Mermaid Architecture Generator, 3-Year TCO/ROI Engine, unit tests. |
| **Sprint 3** | **Next.js Frontend & Supabase Auth** | Next.js (App Router + Tailwind) interactive workbench, Mermaid diagram renderer, interactive TCO sliders, Demo Mode banner, Supabase Auth & RLS persistence. |
| **Sprint 4** | **Enterprise Polish & Free Cloud Deploy** | `Dockerfile` for Hugging Face Spaces, Cloudflare Pages config, GitHub Actions CI, demo screenshots, polished `README.md`. |
