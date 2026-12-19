-- ============================================================================
-- Supabase Shared Suite Schema (v3.0) — Enterprise AI Solutions Suite
-- 1 Supabase Project serving all 4 portfolio applications cleanly via prefixes
-- & strict PostgreSQL Row Level Security (auth.uid() = user_id).
--
-- Paste this into Supabase Dashboard -> SQL Editor -> Run.
-- ============================================================================

create extension if not exists vector;

-- ----------------------------------------------------------------------------
-- APP #1: Enterprise RFP Architect — Persistent Per-Project Thread History
-- ----------------------------------------------------------------------------
create table if not exists public.rfp_projects (
  id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  client_label text not null default '',
  input_type text not null default 'kak',
  output_language text not null default 'id',
  currency text not null default 'IDR',
  brief_text text not null default '',
  sources_json jsonb not null default '[]'::jsonb,
  blueprint_json jsonb,
  net_tco numeric(18, 2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.rfp_projects enable row level security;

drop policy if exists "Users manage own rfp_projects" on public.rfp_projects;
create policy "Users manage own rfp_projects"
  on public.rfp_projects
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists idx_rfp_projects_user_updated
  on public.rfp_projects (user_id, updated_at desc);

-- ----------------------------------------------------------------------------
-- SHARED ACROSS APPS: Multi-Treatment Product Catalog & Rate Card
-- ----------------------------------------------------------------------------
create table if not exists public.product_catalog (
  user_id uuid not null references auth.users (id) on delete cascade,
  service_id text not null,
  treatment text not null default 'ICT Service',
  billing_model text not null default 'OTC+MRC',
  payload_json jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, service_id)
);

alter table public.product_catalog enable row level security;

drop policy if exists "Users manage own product_catalog" on public.product_catalog;
create policy "Users manage own product_catalog"
  on public.product_catalog
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- SHARED ACROSS 4 APPS: Encrypted BYOK Credential Vault
-- ----------------------------------------------------------------------------
create table if not exists public.user_credentials (
  user_id uuid primary key references auth.users (id) on delete cascade,
  encrypted_blob text not null,
  default_provider text not null default 'gemini',
  embedding_mode text not null default 'local_free',
  updated_at timestamptz not null default now()
);

alter table public.user_credentials enable row level security;

drop policy if exists "Users manage own credentials" on public.user_credentials;
create policy "Users manage own credentials"
  on public.user_credentials
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- SHARED ACROSS 4 APPS: Dynamic Multi-User Knowledge Base (RAG + pgvector)
-- ----------------------------------------------------------------------------
create table if not exists public.kb_documents (
  doc_id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  filename text not null,
  source_type text not null,
  page_count int not null default 1,
  chunk_count int not null default 0,
  embedding_mode text not null check (embedding_mode in ('local_free', 'byok_api')),
  created_at timestamptz not null default now()
);

create table if not exists public.kb_chunks (
  chunk_id text primary key,
  doc_id text not null references public.kb_documents (doc_id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  filename text not null,
  page_number int not null default 1,
  content text not null,
  embedding vector(768),
  created_at timestamptz not null default now()
);

alter table public.kb_documents enable row level security;
alter table public.kb_chunks enable row level security;

drop policy if exists "Users manage own kb_documents" on public.kb_documents;
create policy "Users manage own kb_documents"
  on public.kb_documents
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own kb_chunks" on public.kb_chunks;
create policy "Users manage own kb_chunks"
  on public.kb_chunks
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists idx_kb_chunks_user
  on public.kb_chunks (user_id, doc_id);
