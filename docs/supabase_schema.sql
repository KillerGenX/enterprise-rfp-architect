-- ============================================================================
-- Supabase Schema & Row Level Security (RLS) for Enterprise RFP Architect
-- Run this inside your Supabase project's SQL Editor to enable private
-- authenticated blueprint persistence for Live Mode users.
-- ============================================================================

create table if not exists public.rfp_blueprints (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  blueprint_id text not null,
  client_label text not null,
  mode_used text not null check (mode_used in ('demo', 'live')),
  net_three_year_tco_usd numeric(14, 2) not null,
  provider_gross_margin_pct numeric(6, 2) not null,
  payload jsonb not null,
  created_at timestamptz not null default now()
);

-- Enable Row Level Security (strict multi-tenant isolation)
alter table public.rfp_blueprints enable row level security;

create policy "Users can view their own blueprints"
  on public.rfp_blueprints
  for select
  using (auth.uid() = user_id);

create policy "Users can insert their own blueprints"
  on public.rfp_blueprints
  for insert
  with check (auth.uid() = user_id);

create policy "Users can delete their own blueprints"
  on public.rfp_blueprints
  for delete
  using (auth.uid() = user_id);

create index if not exists idx_rfp_blueprints_user_created
  on public.rfp_blueprints (user_id, created_at desc);
