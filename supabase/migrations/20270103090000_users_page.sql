-- The Users page (Insights > Users), 26 Dec 2026: how many different people
-- use Kivu Ride, on every channel, counted once by phone number.
-- Administration sees names and phone numbers. Marketing sees totals only:
-- the list itself is refused here, not only hidden in the menu.
-- Undo: supabase/undo/users_page.sql
begin;
set local lock_timeout = '5s';

-- 1. The key people are compared by: 9 digits for a Rwandan mobile number,
--    everything for a foreign one (same rule as mr-kivu-whatsapp/who.ts).
--    A number typed wrong gives 'bad:...' and is never counted as a person.
create or replace function public.user_key(p text) returns text
language sql immutable parallel safe set search_path to 'public' as $$
  select case
    when d = '' then null
    when d ~ '^(00)?2500?7\d{8}$' or d ~ '^0?7\d{8}$' then right(d, 9)
    when d ~ '^0[^0]' or d ~ '^(00)?250' or length(d) < 8 then 'bad:' || d
    else regexp_replace(d, '^00', '') end
  from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) x
$$;

-- 2. One row per WhatsApp number and day it wrote to Mr. Kivu, so "active"
--    has a history. Filled by itself; it can never stop his answer.
create table if not exists public.mr_kivu_wa_days (
  wa_phone text not null,
  day date not null,
  primary key (wa_phone, day)
);
alter table public.mr_kivu_wa_days enable row level security;  -- no rules: read through the functions below only
revoke all on public.mr_kivu_wa_days from anon, authenticated;

create or replace function public.note_mr_kivu_wa_day() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if new.wa_phone is not null and new.last_message_at is not null then
    insert into mr_kivu_wa_days (wa_phone, day) values (new.wa_phone, (new.last_message_at at time zone 'Africa/Kigali')::date) on conflict do nothing;
  end if;
  return null;
exception when others then return null;
end $$;
revoke all on function public.note_mr_kivu_wa_day() from public, anon, authenticated;
drop trigger if exists mr_kivu_wa_contacts_day on public.mr_kivu_wa_contacts;
create trigger mr_kivu_wa_contacts_day after insert or update of last_message_at on public.mr_kivu_wa_contacts for each row execute function public.note_mr_kivu_wa_day();
drop trigger if exists mr_kivu_whatsapp_day on public.mr_kivu_whatsapp;
create trigger mr_kivu_whatsapp_day after insert or update of last_message_at on public.mr_kivu_whatsapp for each row execute function public.note_mr_kivu_wa_day();

-- The days we already know about.
insert into public.mr_kivu_wa_days (wa_phone, day)
  select wa_phone, (t at time zone 'Africa/Kigali')::date from (
    select wa_phone, created_at t from mr_kivu_wa_contacts union all select wa_phone, last_message_at from mr_kivu_wa_contacts
    union all select wa_phone, created_at from mr_kivu_wa_log
    union all select wa_phone, last_message_at from mr_kivu_whatsapp
    union all select w.wa_phone, q.created_at from assistant_questions q join mr_kivu_whatsapp w on w.profile_id = q.user_id where q.page = 'WhatsApp'
    union all select split_part(message_id, ':', 2), seen_at from mr_kivu_whatsapp_seen where message_id like 'hello:%'
  ) x where wa_phone is not null and t is not null
on conflict do nothing;

-- 3. App downloads, as each store shows them on a day (all downloads since
--    the start). Typed in by Administration: never estimated.
create table if not exists public.app_download_counts (
  store text not null check (store in ('ios', 'android')),
  day date not null,
  total integer not null check (total >= 0),
  note text check (length(note) <= 300),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (store, day)
);
alter table public.app_download_counts enable row level security;
revoke all on public.app_download_counts from anon, authenticated;
grant select, insert, update, delete on public.app_download_counts to authenticated;
drop policy if exists app_download_counts_read on public.app_download_counts;
create policy app_download_counts_read on public.app_download_counts for select to authenticated
  using ((select login_ok()) and ((select is_managing_director()) or (select current_department_slug()) = 'marketing_sales_bd'));
drop policy if exists app_download_counts_insert on public.app_download_counts;
create policy app_download_counts_insert on public.app_download_counts for insert to authenticated
  with check ((select login_ok()) and (select is_managing_director()) and day <= (select kigali_today()));
drop policy if exists app_download_counts_update on public.app_download_counts;
create policy app_download_counts_update on public.app_download_counts for update to authenticated
  using ((select login_ok()) and (select is_managing_director()))
  with check ((select login_ok()) and (select is_managing_director()) and day <= (select kigali_today()));
drop policy if exists app_download_counts_delete on public.app_download_counts;
create policy app_download_counts_delete on public.app_download_counts for delete to authenticated
  using ((select login_ok()) and (select is_managing_director()));

-- 4. Every time a phone number used one of our channels. Nobody can call
--    this directly: only the two functions under it do.
--    ch: app = booked in the Kivu Ride app, calls = booked by our team, on
--    Dispatch, or a Call Center case, street = picked up by a driver,
--    whatsapp = wrote to Mr. Kivu.
create or replace function public.user_events()
returns table (k text, ch text, at timestamptz, booked boolean, finished boolean, phone text, name text)
language sql stable security definer set search_path to 'public' as $$
  select e.k, e.ch, e.at, e.booked, e.finished, e.phone, nullif(btrim(e.name), '') from (
    select user_key(rider_phone) k, case when dispatch_method in ('manual', 'recorded') or exists (select 1 from dispatches d where d.platform_trip_id = t.id) then 'calls'
        when dispatch_method = 'driver_initiated' then 'street' else 'app' end ch,
      created_at at, true booked, status = 'completed' finished, rider_phone phone, rider_name name
      from platform_trips t where not exists (select 1 from dispatches d where d.platform_trip_id = t.id and (d.wa_phone is not null or d.sandbox))
    union all select user_key(client_phone), 'calls', created_at, true, status = 'completed', client_phone, client_name from dispatches where wa_phone is null and not coalesce(sandbox, false)
    union all select user_key(caller_phone), 'calls', created_at, false, false, caller_phone, caller_name from call_tickets
    union all select user_key(wa_phone), 'whatsapp', created_at, not coalesce(sandbox, false), status = 'completed' and not coalesce(sandbox, false), wa_phone, null from dispatches where wa_phone is not null
    union all select user_key(wa_phone), 'whatsapp', created_at, false, false, wa_phone, name from mr_kivu_wa_contacts
    union all select user_key(wa_phone), 'whatsapp', last_message_at, false, false, wa_phone, name from mr_kivu_wa_contacts
    union all select user_key(wa_phone), 'whatsapp', linked_at, false, false, wa_phone, null from mr_kivu_whatsapp
    union all select user_key(wa_phone), 'whatsapp', last_message_at, false, false, wa_phone, null from mr_kivu_whatsapp
    union all select user_key(split_part(message_id, ':', 2)), 'whatsapp', seen_at, false, false, split_part(message_id, ':', 2), null from mr_kivu_whatsapp_seen where message_id like 'hello:%'
    union all select user_key(wa_phone), 'whatsapp', (day + time '12:00') at time zone 'Africa/Kigali', false, false, wa_phone, null from mr_kivu_wa_days
      where day < kigali_today()
  ) e where e.k is not null and e.at is not null
$$;
revoke all on function public.user_events() from public, anon, authenticated;

-- Whose number it is, when it is not a customer's. Staff first, then our
-- drivers (now or before), car owners, and the numbers used to test Mr. Kivu.
create or replace function public.user_known()
returns table (k text, kind text, name text)
language sql stable security definer set search_path to 'public' as $$
  select distinct on (x.k) x.k, x.kind, x.name from (
    select user_key(phone) k, 'staff' kind, full_name name, 1 o from payroll_employees
    union all select user_key(w.wa_phone), 'staff', p.full_name, 1 from mr_kivu_whatsapp w join profiles p on p.id = w.profile_id
    union all select user_key(l.phone), 'staff', p.full_name, 1 from login_phones l left join profiles p on p.id = l.profile_id
    union all select user_key(phone), 'driver', full_name, 2 from drivers
    union all select user_key(phone_alt), 'driver', full_name, 3 from drivers
    union all select user_key(phone), 'driver', full_name, 4 from platform_drivers
    union all select user_key(phone), 'driver', null, 5 from platform_driver_status
    union all select user_key(phone), 'owner', full_name, 6 from vehicle_owners
    union all select user_key(wa_phone), 'test', null, 7 from dispatches where sandbox and wa_phone is not null
  ) x where x.k is not null and x.k not like 'bad:%' order by x.k, x.o, x.name nulls last
$$;
revoke all on function public.user_known() from public, anon, authenticated;

-- 5. The numbers: totals only, no name and no phone in the answer.
create or replace function public.users_stats() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare v jsonb;
begin
  if not (login_ok() and (is_managing_director() or current_department_slug() = 'marketing_sales_bd')) then raise exception 'You cannot see this page'; end if;
  with e as materialized (
    select ev.*, case when ev.k like 'bad:%' then 'bad' else coalesce(kn.kind, 'customer') end kind from user_events() ev left join user_known() kn on kn.k = ev.k
  ), c as (select * from e where kind = 'customer'),
  person as (select k, min(at) first_at, max(at) last_at, bool_or(finished) done, count(distinct ch) n from c group by k),
  per_ch as (select k, ch, min(at) first_at, max(at) last_at, bool_or(finished) done from c group by k, ch),
  wa as (select k, kind, min(at) first_at, max(at) last_at, bool_or(booked) booked, bool_or(finished) done from e where ch = 'whatsapp' group by k, kind)
  select jsonb_build_object(
    'since', (select min(created_at) from platform_trips),
    'all', (select jsonb_build_object('people', count(*), 'finished', count(*) filter (where done), 'd7', count(*) filter (where last_at > now() - interval '7 days'),
        'd30', count(*) filter (where last_at > now() - interval '30 days'), 'several', count(*) filter (where n > 1)) from person),
    'channels', (select coalesce(jsonb_object_agg(ch, j), '{}') from (select ch, jsonb_build_object('people', count(*), 'finished', count(*) filter (where done),
        'd7', count(*) filter (where last_at > now() - interval '7 days'), 'd30', count(*) filter (where last_at > now() - interval '30 days')) j from per_ch group by ch) x),
    'left_out', (select coalesce(jsonb_object_agg(kind, n), '{}') from (select kind, count(distinct k) n from e where kind <> 'customer' group by kind) x),
    'whatsapp', (select jsonb_build_object('people', count(*), 'd7', count(*) filter (where last_at > now() - interval '7 days'), 'd30', count(*) filter (where last_at > now() - interval '30 days'),
        'booked', count(*) filter (where booked), 'finished', count(*) filter (where done),
        'kinds', (select coalesce(jsonb_object_agg(kind, n), '{}') from (select kind, count(*) n from wa group by kind) y)) from wa),
    -- New people: the day a customer was first seen on a channel ('all' = first seen anywhere; 'whatsapp_everyone' = staff and drivers too).
    'new', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'ch', ch, 'n', n) order by day, ch), '[]') from (
        select (first_at at time zone 'Africa/Kigali')::date as day, ch, count(*) n from (
          select first_at, ch from per_ch union all select first_at, 'all' from person union all select first_at, 'whatsapp_everyone' from wa) f group by 1, 2) z)
  ) into v;
  return v;
end $$;
revoke all on function public.users_stats() from public, anon;
grant execute on function public.users_stats() to authenticated;

-- 6. The people themselves: Administration only.
create or replace function public.users_list()
returns table (k text, phone text, name text, kind text, channels text[], first_at timestamptz, last_at timestamptz, wa_first timestamptz, wa_last timestamptz, questions integer, rides integer, wa_booked integer, wa_rides integer)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not (login_ok() and is_managing_director()) then raise exception 'Only Administration sees names and phone numbers'; end if;
  return query
  with kn as materialized (select * from user_known()),
  ev as materialized (select * from user_events()),
  p as (
    select ev.k, (array_agg(ev.phone order by ev.at desc))[1] phone, (array_agg(ev.name order by ev.at desc) filter (where ev.name is not null))[1] name,
      array_agg(distinct ev.ch) channels, min(ev.at) first_at, max(ev.at) last_at,
      min(ev.at) filter (where ev.ch = 'whatsapp') wa_first, max(ev.at) filter (where ev.ch = 'whatsapp') wa_last,
      (count(*) filter (where ev.ch = 'whatsapp' and ev.booked))::int wa_booked, (count(*) filter (where ev.ch = 'whatsapp' and ev.finished))::int wa_rides
    from ev group by ev.k),
  -- A booking made on Dispatch is also a trip: each finished ride counts once.
  r as (select user_key(t.rider_phone) k, count(*)::int n from platform_trips t where t.status = 'completed' group by 1),
  q as (select x.k, count(*)::int n from (
      select user_key(l.wa_phone) k from mr_kivu_wa_log l
      union all select user_key(w.wa_phone) from assistant_questions a join mr_kivu_whatsapp w on w.profile_id = a.user_id where a.page = 'WhatsApp') x group by x.k)
  select p.k, p.phone, coalesce(kn.name, p.name), case when p.k like 'bad:%' then 'bad' else coalesce(kn.kind, 'customer') end, p.channels, p.first_at, p.last_at, p.wa_first, p.wa_last,
    coalesce(q.n, 0), coalesce(r.n, 0), p.wa_booked, p.wa_rides
  from p left join kn on kn.k = p.k left join r on r.k = p.k left join q on q.k = p.k order by p.last_at desc;
end $$;
revoke all on function public.users_list() from public, anon;
grant execute on function public.users_list() to authenticated;
commit;
