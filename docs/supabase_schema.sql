-- ============================================================================
-- Supabase Production Schema (v2.2) — Multi-User RLS, Encrypted BYOK Vault & pgvector RAG
-- Run this inside your Supabase project's SQL Editor.
-- ============================================================================

create extension if not exists vector;

-- 1. Saved Solution Blueprints (Isolated per User via RLS)
create table if not exists public.rfp_blueprints (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  blueprint_id text not null,
  client_label text not null,
  mode_used text not null check (mode_used in ('demo', 'live')),
  output_language text not null default 'id',
  currency text not null default 'IDR',
  net_contract_tco numeric(18, 2) not null,
  provider_gross_margin_pct numeric(6, 2) not null,
  payload jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.rfp_blueprints enable row level security;

create policy "Users select own blueprints" on public.rfp_blueprints
  for select using (auth.uid() = user_id);
create policy "Users insert own blueprints" on public.rfp_blueprints
  for insert with check (auth.uid() = user_id);
create policy "Users delete own blueprints" on public.rfp_blueprints
  for delete using (auth.uid() = user_id);

-- 2. Encrypted BYOK Credential Vault (Server-Encrypted Blobs Isolated per User)
create table if not exists public.user_credentials (
  user_id uuid primary key references auth.users (id) on delete cascade,
  encrypted_blob text not null,
  default_provider text not null default 'gemini',
  embedding_mode text not null default 'local_free',
  updated_at timestamptz not null default now()
);

alter table public.user_credentials enable row level security;

create policy "Users manage own encrypted credentials" on public.user_credentials
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 3. Dynamic Multi-User Knowledge Base Chunks (pgvector + BM25 Hybrid RAG)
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

create policy "Users manage own KB documents" on public.kb_documents
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "Users manage own KB chunks" on public.kb_chunks
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create index if not exists idx_rfp_blueprints_user_created
  on public.rfp_blueprints (user_id, created_at desc);
create index if not exists idx_kb_chunks_user
  on public.kb_chunks (user_id, doc_id);
