-- ttr_delta is now an exact per-match float; rounding happens once per
-- competition at settlement (not per individual match). double precision
-- matches JavaScript's number type exactly, avoiding round-trip precision loss.
alter table public.matches alter column ttr_delta type double precision;
