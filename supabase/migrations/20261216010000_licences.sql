-- Licences (trial / monthly / yearly / lifetime), app updates pushed by the super admin, and daily backups.
-- Nothing is enforced until the super admin turns licensing on (platform_settings.licence_on).
-- A farm whose licence ended more than grace_days ago becomes read-only (enforced here, not only in the app).

-- ---------------------------------------------------------------- settings
alter table public.platform_settings
  add column if not exists licence_on boolean not null default false,
  add column if not exists price_monthly numeric not null default 50,
  add column if not exists price_yearly numeric not null default 500,
  add column if not exists price_lifetime numeric not null default 2500,
  add column if not exists trial_days int not null default 30,
  add column if not exists grace_days int not null default 7,
  -- App updates: phones on an older build are told to update; below app_min_code they must.
  add column if not exists app_version_code int not null default 0,
  add column if not exists app_min_code int not null default 0,
  add column if not exists app_notes text,
  add column if not exists backup_keep_days int not null default 14;

-- ---------------------------------------------------------------- licence per farm
alter table public.businesses
  add column if not exists plan text not null default 'trial',
  add column if not exists licence_until date,
  add column if not exists custom_prices jsonb,
  add column if not exists licence_note text;
alter table public.businesses drop constraint if exists businesses_plan_check;
alter table public.businesses add constraint businesses_plan_check check (plan in ('trial', 'monthly', 'yearly', 'lifetime'));

-- Existing farms start a fresh trial so nobody is locked out on the day licensing is switched on.
update public.businesses set licence_until = current_date + (select trial_days from platform_settings where id = 1)
  where licence_until is null and plan = 'trial';

create or replace function public.business_trial() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.licence_until is null and new.plan = 'trial' then
    new.licence_until := current_date + coalesce((select trial_days from platform_settings where id = 1), 30);
  end if;
  return new;
end; $$;
drop trigger if exists business_trial on public.businesses;
create trigger business_trial before insert on public.businesses for each row execute function public.business_trial();

create table if not exists public.licence_payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses on delete cascade,
  plan text not null,
  amount numeric not null default 0,
  method text not null default 'manual',
  ref text,
  until date,
  note text,
  at timestamptz not null default now(),
  by uuid
);
create index if not exists licence_payments_biz on public.licence_payments (business_id, at desc);
alter table public.licence_payments enable row level security;
drop policy if exists "licence payments read" on public.licence_payments;
create policy "licence payments read" on public.licence_payments for select using (is_super() or member_role(business_id) = 'owner');

-- Price of a plan for one farm (its custom price if the super admin set one).
create or replace function public.licence_price(bid uuid, p text) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((b.custom_prices ->> p)::numeric, case p when 'monthly' then s.price_monthly when 'yearly' then s.price_yearly when 'lifetime' then s.price_lifetime end)
  from businesses b, platform_settings s where b.id = bid and s.id = 1;
$$;

-- New end date after paying for a plan: from today, or from the current end date if it has not passed yet.
create or replace function public.licence_extend(bid uuid, p text) returns date
language sql stable security definer set search_path = public as $$
  select case p when 'lifetime' then null
    else greatest(current_date, coalesce(b.licence_until, current_date)) + (case p when 'yearly' then interval '1 year' else interval '1 month' end) end::date
  from businesses b where b.id = bid;
$$;

/** Applies a paid plan (Paystack webhook or super admin). */
create or replace function public.apply_licence(bid uuid, p text, amt numeric, meth text, reference text, note text, actor uuid) returns date
language plpgsql security definer set search_path = public as $$
declare d date := licence_extend(bid, p);
begin
  if p not in ('monthly', 'yearly', 'lifetime') then raise exception 'Unknown plan'; end if;
  if reference is not null and exists (select 1 from licence_payments where ref = reference) then
    return (select licence_until from businesses where id = bid);
  end if;
  update businesses set plan = p, licence_until = d where id = bid;
  insert into licence_payments (business_id, plan, amount, method, ref, until, note, by) values (bid, p, coalesce(amt, 0), meth, reference, d, note, actor);
  return d;
end; $$;
revoke execute on function public.apply_licence(uuid, text, numeric, text, text, text, uuid) from public, anon, authenticated;
revoke execute on function public.licence_price(uuid, text) from public, anon, authenticated;
revoke execute on function public.licence_extend(uuid, text) from public, anon, authenticated;

-- Super admin: record a cash/MoMo payment, set any plan or date, or change a farm's prices.
create or replace function public.admin_set_licence(bid uuid, p text, until date, amt numeric, meth text, note text, mode text default 'pay') returns date
language plpgsql security definer set search_path = public as $$
declare d date;
begin
  if not is_super() then raise exception 'Super admin only'; end if;
  if mode = 'pay' then
    d := apply_licence(bid, p, amt, coalesce(nullif(meth, ''), 'manual'), null, note, auth.uid());
  else -- 'set': exact plan and date, no payment
    update businesses set plan = p, licence_until = case when p = 'lifetime' then null else until end, licence_note = note where id = bid;
    insert into licence_payments (business_id, plan, amount, method, until, note, by) values (bid, p, 0, 'set by admin', case when p = 'lifetime' then null else until end, note, auth.uid());
    d := until;
  end if;
  perform audit(bid, 'licence', format('%s %s until %s %s', mode, p, coalesce(d::text, 'forever'), coalesce(note, '')));
  return d;
end; $$;

create or replace function public.admin_set_prices(bid uuid, prices jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_super() then raise exception 'Super admin only'; end if;
  update businesses set custom_prices = nullif(prices, '{}'::jsonb) where id = bid;
end; $$;

create or replace function public.set_licence_settings(s jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_super() then raise exception 'Super admin only'; end if;
  update platform_settings set
    licence_on = coalesce((s ->> 'licence_on')::boolean, licence_on),
    price_monthly = coalesce((s ->> 'price_monthly')::numeric, price_monthly),
    price_yearly = coalesce((s ->> 'price_yearly')::numeric, price_yearly),
    price_lifetime = coalesce((s ->> 'price_lifetime')::numeric, price_lifetime),
    trial_days = coalesce((s ->> 'trial_days')::int, trial_days),
    grace_days = coalesce((s ->> 'grace_days')::int, grace_days),
    app_version_code = coalesce((s ->> 'app_version_code')::int, app_version_code),
    app_min_code = coalesce((s ->> 'app_min_code')::int, app_min_code),
    app_notes = coalesce(s ->> 'app_notes', app_notes),
    backup_keep_days = coalesce((s ->> 'backup_keep_days')::int, backup_keep_days),
    updated_at = now()
  where id = 1;
  perform audit(null, 'licence_settings', s::text);
end; $$;

-- ---------------------------------------------------------------- read-only when the licence has ended
create or replace function public.licence_writable(bid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select not s.licence_on or b.plan = 'lifetime' or b.licence_until is null or b.licence_until + s.grace_days >= current_date
    from businesses b, platform_settings s where b.id = bid and s.id = 1), true);
$$;

drop policy if exists "records insert" on public.records;
create policy "records insert" on public.records for insert with check (
  licence_writable(business_id) and (
    member_role(business_id) = 'owner'
    or (member_role(business_id) in ('manager', 'worker') and col not in ('payruns', 'advances', 'settings'))
    or (member_role(business_id) = 'customer' and (
      col in ('walletTx', 'notifications', 'audit', 'smsLog')
      or (col in ('orders', 'payments') and owner_uid = auth.uid())
    ))
  )
);

drop policy if exists "records update" on public.records;
create policy "records update" on public.records for update using (
  member_role(business_id) = 'owner'
  or (member_role(business_id) in ('manager', 'worker') and col not in ('payruns', 'advances', 'settings', 'walletTx'))
  or (member_role(business_id) = 'customer' and owner_uid = auth.uid() and col in ('notifications', 'customers'))
) with check (
  licence_writable(business_id) and (
    member_role(business_id) = 'owner'
    or (member_role(business_id) in ('manager', 'worker') and col not in ('payruns', 'advances', 'settings', 'walletTx'))
    or (member_role(business_id) = 'customer' and owner_uid = auth.uid() and col in ('notifications', 'customers'))
  )
);

drop policy if exists "records delete" on public.records;
create policy "records delete" on public.records for delete using (
  licence_writable(business_id) and (
    member_role(business_id) = 'owner'
    or (member_role(business_id) = 'manager' and col not in ('payruns', 'advances', 'settings', 'walletTx'))
  )
);

-- ---------------------------------------------------------------- daily backups (private bucket)
insert into storage.buckets (id, name, public) values ('backups', 'backups', false) on conflict (id) do nothing;
drop policy if exists "owner reads own backups" on storage.objects;
create policy "owner reads own backups" on storage.objects for select using (
  bucket_id = 'backups' and (is_super() or member_role(((storage.foldername(name))[1])::uuid) = 'owner')
);

select cron.unschedule('farm-backups') where exists (select 1 from cron.job where jobname = 'farm-backups');
select cron.schedule('farm-backups', '30 1 * * *', $$
  select net.http_post(
    url := 'https://tzslrrptbmhdlhxbfujq.supabase.co/functions/v1/backup',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select value from private.settings where name = 'cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
$$);
