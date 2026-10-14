-- ============================================================================
-- DeepPebble AI Pulse: database schema (v2)
-- Run in Supabase Dashboard > SQL Editor. Safe to re-run.
--
-- All objects are prefixed ai_pulse_ so this can live safely inside a shared
-- Supabase project (it currently shares the LEW project).
--
-- Access model: only the backend (service-role key) touches these tables.
-- RLS is enabled with NO anon/authenticated policies, so the public anon key
-- cannot read or write anything. The website reads data through the API.
-- ============================================================================

-- ── signals: analysed stories shown on the site ──────────────────────────────
create table if not exists public.ai_pulse_signals (
  id               uuid primary key default gen_random_uuid(),
  article_key      text not null unique,
  original_title   text not null,
  headline         text not null,
  summary          text not null,
  why_it_matters   text not null default '',
  take             text not null default '',
  company          text not null check (company in ('openai','anthropic','google','meta','microsoft','nvidia','research','industry')),
  category         text not null,
  impact_score     smallint not null check (impact_score between 0 and 100),
  relevance_score  smallint not null check (relevance_score between 0 and 100),
  importance       text not null check (importance in ('low','medium','high','critical')),
  trend            text not null check (trend in ('up','stable','watch')),
  audiences        text[] not null default '{}',
  source_id        text not null,
  source_name      text not null,
  source_url       text not null,
  published_at     timestamptz not null,
  is_major         boolean not null default false,
  is_hidden        boolean not null default false,
  is_pinned        boolean not null default false,
  edited_by_admin  boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists ai_pulse_signals_published_idx on public.ai_pulse_signals (published_at desc);
create index if not exists ai_pulse_signals_visible_recent_idx on public.ai_pulse_signals (is_pinned desc, published_at desc) where is_hidden = false;
create index if not exists ai_pulse_signals_company_idx on public.ai_pulse_signals (company, published_at desc);

-- ── processed_articles: every article we've looked at (prevents re-analysis) ─
create table if not exists public.ai_pulse_processed_articles (
  article_key      text primary key,
  url              text not null,
  title            text not null,
  source_id        text not null,
  status           text not null check (status in ('saved','rejected','duplicate','failed')),
  attempts         smallint not null default 1,
  last_error       text,
  signal_id        uuid references public.ai_pulse_signals(id) on delete set null,
  relevance_score  smallint,
  first_seen_at    timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists ai_pulse_processed_updated_idx on public.ai_pulse_processed_articles (updated_at);

-- ── pipeline_runs: run history + cross-instance lock ─────────────────────────
create table if not exists public.ai_pulse_runs (
  id           uuid primary key default gen_random_uuid(),
  trigger      text not null,
  status       text not null check (status in ('running','succeeded','partial','failed')),
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  stats        jsonb not null default '{}'::jsonb,
  error        text
);

create index if not exists ai_pulse_runs_started_idx on public.ai_pulse_runs (started_at desc);
-- At most one running pipeline at a time, enforced by the database.
create unique index if not exists ai_pulse_runs_single_running on public.ai_pulse_runs ((true)) where status = 'running';

-- ── updated_at triggers ──────────────────────────────────────────────────────
create or replace function public.ai_pulse_set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists ai_pulse_signals_set_updated_at on public.ai_pulse_signals;
create trigger ai_pulse_signals_set_updated_at before update on public.ai_pulse_signals
  for each row execute function public.ai_pulse_set_updated_at();

drop trigger if exists ai_pulse_processed_set_updated_at on public.ai_pulse_processed_articles;
create trigger ai_pulse_processed_set_updated_at before update on public.ai_pulse_processed_articles
  for each row execute function public.ai_pulse_set_updated_at();

-- ── Row Level Security: lock everything to the service role ──────────────────
alter table public.ai_pulse_signals enable row level security;
alter table public.ai_pulse_processed_articles enable row level security;
alter table public.ai_pulse_runs enable row level security;

revoke all on public.ai_pulse_signals, public.ai_pulse_processed_articles, public.ai_pulse_runs from anon, authenticated;

select 'AI Pulse schema ready' as status;
