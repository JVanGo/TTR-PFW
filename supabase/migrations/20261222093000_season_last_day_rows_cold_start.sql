-- The first call of season_last_day_rows after a quiet spell took 4.3 s on
-- production (0.3-0.5 s after that), more than the 3 s public visitors get.
--
-- The index holds everything the function reads, already in the order it
-- needs, so it no longer has to load the whole matches table from disk.
create index matches_season_last_day_idx
  on public.matches (season, player_id, match_date)
  include (ttr_delta, new_ttr, created_at);

-- The API applies this limit to calls of this function instead of the
-- caller's own (see "Function level" in Supabase's timeouts guide).
alter function public.season_last_day_rows(text) set statement_timeout = '15s';
