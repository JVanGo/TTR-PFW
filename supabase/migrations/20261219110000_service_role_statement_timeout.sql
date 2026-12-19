-- Give the service_role (used only by our own admin/update scripts, never by
-- site visitors) a 5-minute statement timeout.
--
-- commit_season_draft() swaps a whole season's match rows in one
-- transaction. For 2025-2026 (~82k rows) that took longer than the default
-- API statement timeout and was cancelled (2026-12-19); 2026-2027 will reach
-- the same size later in the season. anon/authenticated keep their defaults.
alter role service_role set statement_timeout = '5min';

-- Make PostgREST pick up the new role setting.
notify pgrst, 'reload config';
