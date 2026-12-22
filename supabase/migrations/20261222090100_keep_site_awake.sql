-- Keep the site's server awake, from the database.
--
-- Vercel's free plan puts the server to sleep when nobody visits, and the
-- next visitor waits while it wakes up. A GitHub Action was meant to open
-- the site every 10 minutes, but GitHub only started it 2-3 times a day.
--
-- /clubs without a club is opened on purpose: it runs on the site's server
-- but reads nothing from the database, so 288 visits a day stay well inside
-- the free allowances of Vercel and Supabase. Opening /ranking or / instead
-- would recalculate the ranking around the clock.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'keep-site-awake',
  '*/5 * * * *',
  $$select net.http_get(url := 'https://ttr-pfw.vercel.app/clubs', timeout_milliseconds := 30000)$$
);

-- pg_cron logs every run and never tidies up after itself.
select cron.schedule(
  'trim-cron-log',
  '17 3 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$
);
