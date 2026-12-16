-- Recycle bin: records deleted in the apps stay online for 30 days with data._deleted set,
-- so the daily disease scan must skip them. Only redefines the function; changes no data.

create or replace function public.detect_outbreaks() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  with deaths as (
    select r.business_id, (r.data ->> 'date')::date as d, coalesce((r.data ->> 'dead')::numeric, 0) as dead
    from records r join businesses b on b.id = r.business_id
    where r.data ->> '_deleted' is null and r.col = 'mortality' and b.status = 'active' and not b.is_test and (r.data ->> 'date') >= to_char(current_date - 17, 'YYYY-MM-DD')
  ), per_farm as (
    select business_id,
      sum(dead) filter (where d > current_date - 3) as recent,
      sum(dead) filter (where d <= current_date - 3) / 14.0 as base_per_day
    from deaths group by business_id
  ), live as (
    select r.business_id, sum(coalesce((r.data ->> 'opening')::numeric, (r.data ->> 'placed')::numeric, 0)) as birds
    from records r where r.data ->> '_deleted' is null and r.col = 'flocks' and r.data ->> 'status' = 'active' group by r.business_id
  ), spikes as (
    select b.region, coalesce(nullif(b.district, ''), nullif(b.location, ''), 'Unknown') as district, p.business_id, p.recent, coalesce(l.birds, 0) as birds
    from per_farm p join businesses b on b.id = p.business_id left join live l on l.business_id = p.business_id
    where p.recent >= 20 and p.recent >= greatest(3 * 3 * coalesce(p.base_per_day, 0), 1)
  ), vet as (
    select coalesce(nullif(b.district, ''), nullif(b.location, ''), 'Unknown') as district, string_agg(distinct r.data ->> 'top', ', ') as suspected
    from records r join businesses b on b.id = r.business_id
    where r.data ->> '_deleted' is null and r.col = 'vetCases' and (r.data ->> 'at') >= to_char(current_date - 7, 'YYYY-MM-DD') and (r.data ->> 'serious')::boolean
    group by 1
  ), grouped as (
    select s.district, max(s.region) as region, count(*)::int as farms, sum(s.recent)::int as dead,
      round(100.0 * sum(s.recent) / nullif(sum(s.birds), 0), 2) as rate, jsonb_agg(jsonb_build_object('business', s.business_id, 'dead', s.recent)) as details
    from spikes s group by s.district
  )
  insert into outbreak_signals (region, district, farms, birds_dead, rate_pct, suspected, details)
  select g.region, g.district, g.farms, g.dead, g.rate, v.suspected, g.details from grouped g left join vet v on v.district = g.district
  on conflict (district, detected_on) do update set farms = excluded.farms, birds_dead = excluded.birds_dead, rate_pct = excluded.rate_pct, suspected = excluded.suspected, details = excluded.details
    where outbreak_signals.status = 'new';
  get diagnostics n = row_count;
  return n;
end; $$;
