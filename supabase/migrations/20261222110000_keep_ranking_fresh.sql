-- Recalculate the ranking when its data changed, not every 5 minutes.
--
-- ranking_data_version() adds up Postgres's own per-table counters of
-- inserted, updated and deleted rows, so it changes after any write (weekly
-- update, admin edit, script) without reading a table or needing triggers.
-- The counters can restart after a database crash; that only causes one
-- extra recalculation.
create function public.ranking_data_version()
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select string_agg(
    (
      pg_catalog.pg_stat_get_tuples_inserted(c.oid)
      + pg_catalog.pg_stat_get_tuples_updated(c.oid)
      + pg_catalog.pg_stat_get_tuples_deleted(c.oid)
    )::text,
    '-' order by c.relname
  )
  from pg_catalog.pg_class c
  where c.oid in (
    'public.players'::regclass,
    'public.matches'::regclass,
    'public.verbandsrangliste_snapshots'::regclass
  );
$$;

grant execute on function public.ranking_data_version() to anon, authenticated, service_role;

-- Same name as before, so this replaces the job from 20261222090100.
-- /clubs keeps the pages' server awake; /api/refresh-ranking does the check.
select cron.schedule(
  'keep-site-awake',
  '*/5 * * * *',
  $$
    select net.http_get(url := 'https://ttr-pfw.vercel.app/clubs', timeout_milliseconds := 30000);
    select net.http_get(url := 'https://ttr-pfw.vercel.app/api/refresh-ranking', timeout_milliseconds := 30000);
  $$
);
