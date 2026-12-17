-- ttr_delta is now an exact per-match float; rounding happens once per
-- competition at settlement (not per individual match). double precision
-- matches JavaScript's number type exactly, avoiding round-trip precision loss.
--
-- player_season_summary depends on ttr_delta, so we drop and recreate it.
-- The view already casts sum(ttr_delta)::int for display, which still works
-- correctly with float values (sums the floats then rounds at the view layer).

drop view if exists public.player_season_summary;

alter table public.matches alter column ttr_delta type double precision;

create or replace view public.player_season_summary as
with halves as (
  select
    player_id,
    season,
    case
      when competition = 'Nachwuchs-Spielstärkezuwachs' then
        case when extract(month from match_date) = 1 then 'hironn' else 'reckronn' end
      when extract(month from match_date) between 8 and 12 then 'hironn'
      else 'reckronn'
    end as half,
    ttr_delta,
    new_ttr,
    match_date,
    -- Mirrors isRealMatchRow() in lib/import/ttr-simulation.ts — keep both in sync.
    upper(competition) not like 'TOU %'
      and upper(competition) <> 'TOU'
      and competition not in (
        'Ersteinstufung-Mindestwert',
        'Nachwuchs-Spielstärkezuwachs',
        'Inaktivitätsabzug'
      ) as is_real_match
  from public.matches
)
select
  player_id,
  season,
  count(*) filter (where is_real_match)::int as matches_played,
  coalesce(sum(ttr_delta) filter (where half = 'hironn'), 0)::int as ttr_change_hironn,
  coalesce(sum(ttr_delta) filter (where half = 'reckronn'), 0)::int as ttr_change_reckronn,
  (
    select new_ttr from public.matches m
    where m.player_id = h.player_id and m.season = h.season
    order by match_date desc, created_at desc
    limit 1
  ) as latest_ttr
from halves h
group by player_id, season;

grant select on public.player_season_summary to service_role;
