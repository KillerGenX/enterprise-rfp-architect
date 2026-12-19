# System Architecture — Enterprise RFP & Solution Architect Copilot

## 1. High-Level Architecture

The platform follows a decoupled, cloud-native **Frontend + API Engine + Managed Data/Auth** architecture designed to run **100% free** on modern cloud tiers while remaining fully portable via Docker.

```mermaid
flowchart LR
    subgraph Client["Client Browser"]
        UI["Next.js App Router\n(Cloudflare Pages)"]
    end

    subgraph AuthDB["Supabase (Auth & Data)"]
        AUTH["Supabase Auth\n(JWT Verification)"]
        PG["PostgreSQL + pgvector\n(Workspaces & RLS)"]
    end

    subgraph Backend["Python FastAPI Container (HF Spaces / Docker)"]
        API["FastAPI Gateway\n(/api/v1/*)"]
        PII["PII Redaction\nGuardrail"]
        RAG["Hybrid RAG Engine\n(BM25 + Vector Search)"]
        TCO["TCO / ROI / Margin\nFinancial Engine"]
        LLM["Dual-Mode LLM Adapter\n(Demo Mock | Gemini | OpenAI)"]
    end

    UI -->|"Public Demo / Auth Token"| API
    UI <-->|"Login / Save Workspace"| AUTH
    AUTH --> PG
    API -->|"Verify JWT (Live Mode)"| AUTH
    API --> PII
    PII --> RAG
    RAG --> LLM
    API --> TCO
    API -.->|"Persist Blueprints"| PG
```

---

## 2. Dual-Mode Execution Flow (Demo vs Live LLM)

To protect LLM API quotas while allowing anyone on GitHub to test the platform immediately:

```mermaid
sequenceDiagram
    participant U as User (Browser)
    participant FE as Next.js Frontend
    participant BE as FastAPI Backend
    participant PII as PII Guardrail
    participant RAG as Hybrid RAG
    participant LLM as LLM Provider

    U->>FE: Submit RFP Brief + Commercial Params
    FE->>BE: POST /api/v1/analyze (Mode: demo | live, JWT?)
    BE->>PII: Scan & Redact PII (emails, phones, IDs)
    PII-->>BE: Sanitized RFP Text + Redaction Report
    BE->>RAG: Retrieve Top-K Services (BM25 + Vector)
    RAG-->>BE: Grounded Catalog Items + Citations
    alt Mode == "demo" (Public / No Key)
        BE->>LLM: Call Deterministic Demo Adapter
        LLM-->>BE: Structured Enterprise Blueprint (Zero Cost)
    else Mode == "live" (Authenticated + API Key)
        BE->>BE: Verify Supabase JWT / API Key
        BE->>LLM: Call Gemini / OpenAI with Pydantic Schema
        LLM-->>BE: Grounded Structured Blueprint
    end
    BE->>BE: Compute 3-Year TCO, ROI & Gross Margin
    BE-->>FE: Complete JSON Blueprint + Mermaid Diagram
    FE-->>U: Render Architecture, Citations & Interactive Financials
```

---

## 3. Security & Governance Design

1. **Zero-Trust Mode Separation:**
   - Public visitors can only invoke `mode="demo"`, which uses deterministic local synthesis and never consumes paid LLM tokens.
   - `mode="live"` requires either a valid Supabase session (for your personal hosted workspace) or a user-provided API key when running locally.
2. **Pre-LLM PII Redaction Guardrail:**
   - Before any RFP text reaches an external LLM provider, regex/pattern guardrails redact emails, phone numbers, IP addresses, and national/tax IDs into placeholders (`[REDACTED_EMAIL]`, `[REDACTED_PHONE]`).
3. **Row Level Security (RLS) in Supabase:**
   - Saved RFP blueprints and financial scenarios are scoped by `auth.uid() = user_id` so each authenticated user can only read/write their own workspaces.
4. **Grounded Citations:**
   - Every recommended service SKU in the generated solution must reference a valid `service_id` from the retrieved catalog chunks.

---

## 4. Repository Structure

```text
enterprise-rfp-architect/
├── docs/
│   ├── PRD.md                    # Product Requirements & Business Case
│   └── ARCHITECTURE.md           # System Design & Security Diagrams
├── data/
│   ├── service_catalog.json      # Synthetic Enterprise B2B Service Catalog
│   └── sample_rfps/              # Synthetic Multi-Industry RFP Scenarios
├── backend/
│   ├── app/
│   │   ├── main.py               # FastAPI Entrypoint
│   │   ├── core/
│   │   │   ├── config.py         # Environment & Mode Settings
│   │   │   └── llm_provider.py   # Dual-Mode Adapter (Demo | Gemini | OpenAI)
│   │   ├── schemas/              # Pydantic v2 Request/Response Models
│   │   └── services/             # PII Guardrail, Hybrid RAG, TCO Engine (Sprint 2)
│   ├── tests/                    # pytest Automated Test Suite
│   ├── requirements.txt
│   └── Dockerfile                # Ready for Hugging Face Spaces / Cloud Run
├── frontend/                     # Next.js App Router + Tailwind + Supabase (Sprint 3)
├── .env.example
├── .gitignore
└── README.md
```

---

## 5. Architecture Decision Records (ADRs)

| ID | Decision | Rationale | Trade-off |
| :--- | :--- | :--- | :--- |
| **ADR-01** | Decouple Next.js (Cloudflare Pages) from Python FastAPI (HF Spaces Docker) | Cloudflare Pages excels at edge frontend delivery but cannot run Python AI/data runtimes; HF Spaces provides 16GB RAM free Docker hosting. | Requires CORS configuration and handling cold start after 48h inactivity. |
| **ADR-02** | Dual-Mode LLM Adapter (`demo` vs `live`) | Allows zero-friction public demos on GitHub without exposing personal API keys or incurring runaway costs. | Demo mode responses are deterministic templates rather than free-form generation. |
| **ADR-03** | Hybrid Retrieval (BM25 + Semantic Search) | Enterprise RFPs mix exact technical terms (e.g., `MPLS`, `ISO 27001`, `GPU H100`) with conceptual business goals; hybrid search outperforms pure vector search. | Slightly more indexing code than single-method retrieval. |
