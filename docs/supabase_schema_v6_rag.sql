-- ============================================================================
-- Supabase Shared Suite Migration (v6.0) — RFP Architect Hybrid RAG & Workbench
-- Safe, idempotent upgrade on top of existing `enterprise-ai-suite` schema.
-- Zero breaking changes to App #2 (AccountPilot) or App #3 (DeckArchitect).
--
-- Paste into Supabase Dashboard -> SQL Editor -> Run ONCE.
-- ============================================================================

create extension if not exists vector;

-- ----------------------------------------------------------------------------
-- 1. NEW TABLE: Per-Project Full-Document Tender RAG (`rfp_project_chunks`)
--    Indexes entire 100-300 page KAK/TOR PDFs, tables, & OCR pages per tender.
-- ----------------------------------------------------------------------------
create table if not exists public.rfp_project_chunks (
  chunk_id text primary key,
  project_id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  filename text not null,
  page_number int not null default 1,
  section_title text not null default '',
  chunk_type text not null default 'text',
  content text not null,
  embedding vector(768),
  tsv tsvector generated always as (
    to_tsvector('simple', coalesce(section_title, '') || ' ' || coalesce(content, ''))
  ) stored,
  created_at timestamptz not null default now()
);

alter table public.rfp_project_chunks enable row level security;

drop policy if exists "Users manage own rfp_project_chunks" on public.rfp_project_chunks;
create policy "Users manage own rfp_project_chunks"
  on public.rfp_project_chunks
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create index if not exists idx_rfp_project_chunks_user_proj
  on public.rfp_project_chunks (user_id, project_id, page_number);

create index if not exists idx_rfp_project_chunks_tsv
  on public.rfp_project_chunks using gin (tsv);

create or replace function public.match_project_chunks_hybrid(
  p_project_id text,
  p_query_text text,
  p_query_embedding vector(768) default null,
  p_match_count int default 8
)
returns table (
  chunk_id text,
  project_id text,
  filename text,
  page_number int,
  section_title text,
  chunk_type text,
  content text,
  score double precision
)
language sql
stable
security invoker
as $$
  with fts as (
    select
      c.chunk_id,
      row_number() over (
        order by ts_rank_cd(c.tsv, plainto_tsquery('simple', coalesce(p_query_text, ''))) desc
      ) as rnk
    from public.rfp_project_chunks c
    where c.user_id = auth.uid()
      and c.project_id = p_project_id
      and c.tsv @@ plainto_tsquery('simple', coalesce(p_query_text, ''))
    limit greatest(p_match_count * 3, 20)
  ),
  vec as (
    select
      c.chunk_id,
      row_number() over (order by c.embedding <=> p_query_embedding) as rnk
    from public.rfp_project_chunks c
    where p_query_embedding is not null
      and c.user_id = auth.uid()
      and c.project_id = p_project_id
      and c.embedding is not null
    limit greatest(p_match_count * 3, 20)
  ),
  combined as (
    select
      coalesce(f.chunk_id, v.chunk_id) as chunk_id,
      coalesce(1.0 / (60 + f.rnk), 0.0) + coalesce(1.0 / (60 + v.rnk), 0.0) as rrf_score
    from fts f
    full outer join vec v on f.chunk_id = v.chunk_id
  )
  select
    c.chunk_id,
    c.project_id,
    c.filename,
    c.page_number,
    c.section_title,
    c.chunk_type,
    c.content,
    comb.rrf_score as score
  from combined comb
  join public.rfp_project_chunks c on c.chunk_id = comb.chunk_id
  where c.user_id = auth.uid()
  order by comb.rrf_score desc
  limit p_match_count;
$$;

-- ----------------------------------------------------------------------------
-- 2. UPGRADE `kb_chunks`: Add section_title, category, generated FTS `tsv`
--    + Hybrid Semantic/Keyword RPC (`match_kb_chunks_hybrid`)
-- ----------------------------------------------------------------------------
alter table public.kb_chunks
  add column if not exists section_title text not null default '',
  add column if not exists category text not null default 'general';

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'kb_chunks' and column_name = 'tsv'
  ) then
    alter table public.kb_chunks
      add column tsv tsvector generated always as (
        to_tsvector('simple', coalesce(section_title, '') || ' ' || coalesce(content, ''))
      ) stored;
  end if;
end $$;

create index if not exists idx_kb_chunks_tsv
  on public.kb_chunks using gin (tsv);

create or replace function public.match_kb_chunks_hybrid(
  p_query_text text,
  p_query_embedding vector(768) default null,
  p_category text default null,
  p_match_count int default 8
)
returns table (
  chunk_id text,
  doc_id text,
  filename text,
  page_number int,
  section_title text,
  category text,
  content text,
  score double precision
)
language sql
stable
security invoker
as $$
  with fts as (
    select
      c.chunk_id,
      row_number() over (
        order by ts_rank_cd(c.tsv, plainto_tsquery('simple', coalesce(p_query_text, ''))) desc
      ) as rnk
    from public.kb_chunks c
    where c.user_id = auth.uid()
      and (p_category is null or p_category = '' or c.category = p_category)
      and c.tsv @@ plainto_tsquery('simple', coalesce(p_query_text, ''))
    limit greatest(p_match_count * 3, 20)
  ),
  vec as (
    select
      c.chunk_id,
      row_number() over (order by c.embedding <=> p_query_embedding) as rnk
    from public.kb_chunks c
    where p_query_embedding is not null
      and c.user_id = auth.uid()
      and (p_category is null or p_category = '' or c.category = p_category)
      and c.embedding is not null
    limit greatest(p_match_count * 3, 20)
  ),
  combined as (
    select
      coalesce(f.chunk_id, v.chunk_id) as chunk_id,
      coalesce(1.0 / (60 + f.rnk), 0.0) + coalesce(1.0 / (60 + v.rnk), 0.0) as rrf_score
    from fts f
    full outer join vec v on f.chunk_id = v.chunk_id
  )
  select
    c.chunk_id,
    c.doc_id,
    c.filename,
    c.page_number,
    c.section_title,
    c.category,
    c.content,
    comb.rrf_score as score
  from combined comb
  join public.kb_chunks c on c.chunk_id = comb.chunk_id
  where c.user_id = auth.uid()
  order by comb.rrf_score desc
  limit p_match_count;
$$;

-- ----------------------------------------------------------------------------
-- 3. UPGRADE `rfp_projects`: Stage state, AI Discussion, Shred Summary,
--    Commercial Settings (PPN 11%, FX USD), & Win/Loss Post-Mortem tracking
-- ----------------------------------------------------------------------------
alter table public.rfp_projects
  add column if not exists current_stage text not null default 'INTAKE',
  add column if not exists discussion_json jsonb not null default '[]'::jsonb,
  add column if not exists shred_summary_json jsonb,
  add column if not exists commercial_settings_json jsonb not null default '{}'::jsonb,
  add column if not exists outcome_status text not null default '',
  add column if not exists outcome_reason text not null default '';

-- ----------------------------------------------------------------------------
-- 4. UPGRADE `agent_memory`: Pinned Permanent SOP Playbook Rules
-- ----------------------------------------------------------------------------
alter table public.agent_memory
  add column if not exists pinned boolean not null default false;
