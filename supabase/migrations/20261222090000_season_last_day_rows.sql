-- season_last_day_rows: every player's rows from their last day of a season.
--
-- A player's final rating only depends on their last day (see pickLatestTtr
-- in lib/supabase/latestTtr.ts), so the ranking has no need to download a
-- whole finished season (82,000 rows over 83 requests for 2025-2026) every
-- time it is recalculated. Returned as one JSON array, because a normal
-- result set is cut off at 1,000 rows per request.
--
-- Runs with the caller's own rights: matches is already publicly readable.
create function public.season_last_day_rows(p_season text)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'player_id', d.player_id,
        'match_date', d.match_date,
        'ttr_delta', d.ttr_delta,
        'new_ttr', d.new_ttr,
        'created_at', d.created_at
      )
    ),
    '[]'::jsonb
  )
  from (
    select
      m.player_id, m.match_date, m.ttr_delta, m.new_ttr, m.created_at,
      max(m.match_date) over (partition by m.player_id) as last_day
    from public.matches m
    where m.season = p_season
  ) d
  where d.match_date = d.last_day;
$$;

grant execute on function public.season_last_day_rows(text) to anon, authenticated, service_role;
