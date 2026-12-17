-- season_draft: staging table for atomic season simulation writes.
--
-- The simulation inserts all new computed rows here while the previous
-- season's data remains live and readable. Once every row is written,
-- commit_season_draft() swaps old → new inside a single Postgres
-- transaction. If the write phase is interrupted, the old ranking is
-- completely unaffected.
--
-- No FK constraints, indexes, or RLS policies: this is a short-lived
-- staging area cleared after each successful commit. RLS is enabled
-- with no permissive policies so only service_role (which bypasses RLS)
-- can touch it.

create table public.season_draft (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null,
  match_date date not null,
  competition text not null,
  opponent_name text not null,
  opponent_player_id uuid,
  opponent_ttr integer,
  score text,
  result text not null,
  ttr_delta double precision not null,
  new_ttr integer not null,
  season text not null,
  created_at timestamptz not null default now(),
  k_factor integer,
  k_age_bonus integer,
  k_is_newcomer_bonus boolean,
  k_is_returning_bonus boolean
);

alter table public.season_draft enable row level security;

-- Atomically replaces the live season data with the draft rows.
-- Runs entirely inside one transaction: if anything fails, the old
-- ranking is left intact and the draft rows are rolled back too.
create or replace function public.commit_season_draft(p_season text)
returns integer
language plpgsql
security definer
as $$
declare
  inserted_count integer;
begin
  delete from public.matches where season = p_season;

  insert into public.matches (
    id, player_id, match_date, competition, opponent_name,
    opponent_player_id, opponent_ttr, score, result,
    ttr_delta, new_ttr, season, created_at,
    k_factor, k_age_bonus, k_is_newcomer_bonus, k_is_returning_bonus
  )
  select
    id, player_id, match_date, competition, opponent_name,
    opponent_player_id, opponent_ttr, score, result,
    ttr_delta, new_ttr, season, created_at,
    k_factor, k_age_bonus, k_is_newcomer_bonus, k_is_returning_bonus
  from public.season_draft
  where season = p_season;

  get diagnostics inserted_count = row_count;

  delete from public.season_draft where season = p_season;

  return inserted_count;
end;
$$;

grant execute on function public.commit_season_draft(text) to service_role;
