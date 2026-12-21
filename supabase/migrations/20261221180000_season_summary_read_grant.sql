-- 20261217100000_matches_ttr_delta_float.sql dropped and recreated this view
-- but only granted it to service_role again. A database built from scratch
-- therefore refused the player pages' read of it. Production already allows
-- this read, so there it changes nothing.
grant select on public.player_season_summary to anon, authenticated;
