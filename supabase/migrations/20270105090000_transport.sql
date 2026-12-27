/*
# Internal transport: motos, staff rides and the team car (MD, 27 Dec 2026)

1. Every planned shift gets a ride to work and a ride home, by itself, from
   the shift plan. Agents press Picked up, At work, Home or No moto.
2. Two riders and a spare. The person who checks papers says yes before the
   first ride. Riders do not use Kivu Daily: they get a ready WhatsApp list.
3. Anyone in the team asks for a ride. The team car is never given twice.
4. Once a week the rides go to whoever records the expenses, who pays.
5. A late start because no moto came counts for transport, not for the agent,
   when the agent said so in time.
Undo: supabase/undo/transport.sql
*/
begin;

-- ============================================================ tables
create table if not exists public.transport_settings (
  one boolean primary key default true check (one), score_from date not null default date '2027-01-17' check (extract(dow from score_from) = 0),
  car_id uuid references public.vehicles(id) on delete set null, car_drivers text,
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);
insert into public.transport_settings (one) values (true) on conflict do nothing;

create table if not exists public.moto_riders (
  id uuid primary key default gen_random_uuid(), name text not null, phone text not null, plate text, spare boolean not null default false, active boolean not null default true,
  licence_ends date, insurance_ends date, helmet boolean, checked_by uuid references public.profiles(id) on delete set null, checked_at timestamptz,
  week_price numeric check (week_price > 0 and week_price <= 500000), price_by uuid references public.profiles(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now()
);
-- Where each agent is picked up: a place near home, never the address.
create table if not exists public.moto_people (
  agent_id uuid primary key references public.profiles(id) on delete cascade, point text, phone text, alone boolean not null default false,
  travel int not null default 20 check (travel between 5 and 120), updated_at timestamptz not null default now()
);
create table if not exists public.moto_rides (
  id uuid primary key default gen_random_uuid(),
  day date not null, slot text not null check (slot in ('morning', 'afternoon', 'night')), agent_id uuid not null references public.profiles(id) on delete cascade,
  way text not null check (way in ('in', 'out')), at_change timestamptz not null, pickup_at timestamptz not null,
  rider_id uuid references public.moto_riders(id) on delete set null, by_car boolean not null default false, alone boolean not null default false, hand_set boolean not null default false,
  picked_at timestamptz, arrived_at timestamptz, home_at timestamptz, no_moto_at timestamptz, missed_rider uuid references public.moto_riders(id) on delete set null,
  not_ready_at timestamptz, not_ready_by uuid references public.profiles(id) on delete set null,
  asked_home_at timestamptz, no_answer_at timestamptz, alarmed_at timestamptz, home_by uuid references public.profiles(id) on delete set null, missed_told_at timestamptz,
  unique (day, slot, agent_id, way)
);
create index if not exists moto_rides_change on public.moto_rides (at_change);
create table if not exists public.moto_lists (
  day date not null, rider_id uuid not null references public.moto_riders(id) on delete cascade, body text not null, sent_by uuid references public.profiles(id) on delete set null, sent_at timestamptz not null default now(),
  yes_at timestamptz, primary key (day, rider_id)
);
create table if not exists public.moto_weeks (
  id uuid primary key default gen_random_uuid(), week_start date not null check (extract(dow from week_start) = 0), rider_id uuid not null references public.moto_riders(id) on delete cascade,
  planned int not null, missed int not null, price numeric, amount numeric, sent_by uuid references public.profiles(id) on delete set null, sent_at timestamptz not null default now(),
  expense_id uuid references public.expenses(id) on delete set null, unique (week_start, rider_id)
);
create table if not exists public.ride_requests (
  id uuid primary key default gen_random_uuid(), by_id uuid not null references public.profiles(id) on delete cascade, kind text not null check (kind in ('danger', 'customer', 'meeting', 'errand')),
  from_place text, to_place text not null, why text not null, start_at timestamptz not null, end_at timestamptz not null, far boolean not null default false,
  state text not null default 'waiting' check (state in ('waiting', 'md', 'given', 'no', 'cancelled')), means text check (means in ('car', 'moto')), rider_id uuid references public.moto_riders(id) on delete set null,
  note text, due_at timestamptz not null, answered_at timestamptz, decided_by uuid references public.profiles(id) on delete set null,
  km_out int check (km_out >= 0), km_in int, left_at timestamptz, back_at timestamptz, created_at timestamptz not null default now(),
  check (end_at > start_at and end_at <= start_at + interval '7 days'), check (km_in is null or km_in >= km_out)
);
create index if not exists ride_requests_time on public.ride_requests (start_at desc);
create index if not exists ride_requests_by on public.ride_requests (by_id, start_at desc);

-- Everything is read and written through functions: no table is open to the app.
do $$
declare t text;
begin
  foreach t in array array['transport_settings', 'moto_riders', 'moto_people', 'moto_rides', 'moto_lists', 'moto_weeks', 'ride_requests'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists login_code_required on public.%I', t);
    execute format('create policy login_code_required on public.%I as restrictive for all to authenticated using ((select login_ok())) with check ((select login_ok()))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ============================================================ who, and small helpers
create or replace function public.transport_holder() returns uuid language sql stable security definer set search_path to 'public' as $$ select profile_id from responsibilities where key = 'internal_transport' $$;
create or replace function public.transport_lead() returns boolean language sql stable security definer set search_path to 'public' as $$ select login_ok() and (is_managing_director() or is_cc_head() or holds_duty('internal_transport')) $$;
create or replace function public.person_short(p uuid) returns text language sql stable security definer set search_path to 'public' as $$ select (regexp_split_to_array(trim(full_name), '\s+'))[array_length(regexp_split_to_array(trim(full_name), '\s+'), 1)] from profiles where id = p $$;
create or replace function public.kigali_hm(p timestamptz) returns text language sql immutable as $$ select to_char(p at time zone 'Africa/Kigali', 'HH24:MI') $$;
create or replace function public.shift_edge(p_day date, p_slot text, p_way text) returns timestamptz language sql immutable as $$
  select (p_day + case p_slot when 'morning' then interval '7 hours' when 'afternoon' then interval '15 hours' else interval '23 hours' end + case when p_way = 'out' then interval '8 hours' else interval '0' end) at time zone 'Africa/Kigali'
$$;
-- A rider may drive on a day when the papers are checked and still good.
create or replace function public.rider_ok(r moto_riders, p_day date) returns boolean language sql immutable as $$ select r.active and r.checked_at is not null and coalesce(r.helmet, false) and r.licence_ends >= p_day and r.insurance_ends >= p_day $$;
create or replace function public.tell_transport(p_title text, p_note text) returns void language plpgsql security definer set search_path to 'public' as $$
declare v_who uuid := transport_holder();
begin
  perform tell_person(v_who, p_title, p_note, 'transport');
  -- On a day the person in charge does not work, the head hears it too.
  if exists (select 1 from call_center_rota where day = kigali_today()) and not exists (select 1 from call_center_rota where day = kigali_today() and agent_id = v_who) then
    perform tell_person((select profile_id from responsibilities where key = 'route_call_center'), p_title, p_note, 'transport');
  end if;
end $$;

-- ============================================================ 1. the moto list makes itself
-- Gives each ride without a rider the first one who is free: one passenger per moto, each way.
create or replace function public.moto_fill() returns void language plpgsql security definer set search_path to 'public' as $$
declare r record; v uuid;
begin
  update moto_rides m set rider_id = null from moto_riders x where x.id = m.rider_id and m.pickup_at > now() and m.picked_at is null and not rider_ok(x, m.day + case when m.way = 'out' and m.slot = 'night' then 1 else 0 end);
  for r in select * from moto_rides where rider_id is null and not alone and not by_car and pickup_at > now() and picked_at is null and no_moto_at is null order by at_change, way, agent_id for update loop
    select x.id into v from moto_riders x where rider_ok(x, (r.pickup_at at time zone 'Africa/Kigali')::date)
      and not exists (select 1 from moto_rides o where o.rider_id = x.id and o.at_change = r.at_change and o.way = r.way)
      -- The rider who said no for this day is not asked again.
      and not exists (select 1 from moto_lists l where l.rider_id = x.id and l.day = (r.pickup_at at time zone 'Africa/Kigali')::date and l.body = 'no')
      order by x.spare, x.created_at, x.id limit 1;
    if v is not null then update moto_rides set rider_id = v where id = r.id; end if;
  end loop;
end $$;

create or replace function public.moto_sync() returns void language plpgsql security definer set search_path to 'public' as $$
begin
  perform pg_advisory_xact_lock(hashtext('moto_rides'));
  -- A shift taken out of the plan takes its rides with it, unless they began.
  delete from moto_rides m where m.pickup_at > now() and m.picked_at is null and m.arrived_at is null and m.no_moto_at is null
    and not exists (select 1 from call_center_rota c where c.day = m.day and c.slot = m.slot and c.agent_id = m.agent_id);
  -- Two shifts in a row: nobody goes home in between.
  delete from moto_rides m where m.pickup_at > now() and m.picked_at is null and m.arrived_at is null and m.no_moto_at is null
    and exists (select 1 from call_center_rota c where c.agent_id = m.agent_id and shift_edge(c.day, c.slot, case m.way when 'in' then 'out' else 'in' end) = m.at_change);
  insert into moto_rides (day, slot, agent_id, way, at_change, pickup_at, alone)
    select c.day, c.slot, c.agent_id, w.way, shift_edge(c.day, c.slot, w.way), shift_edge(c.day, c.slot, w.way) - case when w.way = 'in' then make_interval(mins => 10 + coalesce(p.travel, 20)) else interval '0' end, coalesce(p.alone, false)
      from call_center_rota c cross join (values ('in'), ('out')) w(way) left join moto_people p on p.agent_id = c.agent_id
     where c.day >= kigali_today() - 1 and shift_edge(c.day, c.slot, w.way) > now()
       and not exists (select 1 from call_center_rota o where o.agent_id = c.agent_id and shift_edge(o.day, o.slot, case w.way when 'in' then 'out' else 'in' end) = shift_edge(c.day, c.slot, w.way))
    on conflict do nothing;
  perform moto_fill();
end $$;
-- The shift plan is never held back by a transport problem: the same work runs every few minutes too.
create or replace function public.moto_after_plan() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  begin perform moto_sync(); exception when others then raise warning 'moto_sync: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists moto_after_plan on public.call_center_rota;
create trigger moto_after_plan after insert or update or delete on public.call_center_rota for each statement execute function public.moto_after_plan();

-- What one rider does on one day, ready to send. The day of a ride is the day the rider drives.
create or replace function public.moto_list_text(p_day date, p_rider uuid) returns text language sql stable security definer set search_path to 'public' as $$
  select 'Kivu Ride, ' || to_char(p_day, 'DD/MM/YYYY') || E'\n\n' || string_agg(line, E'\n\n' order by t, way) || E'\n\nSubiza YEGO niba uzaza. / Reply YES if you will come.'
    from (select m.pickup_at t, m.way, kigali_hm(m.pickup_at) || case m.way when 'in' then ' Kuzana / Bring to work: ' else ' Gucyura / Take home: ' end || person_short(m.agent_id) || coalesce(', ' || nullif(trim(p.phone), ''), '') || E'\n' || case m.way when 'in' then 'Kuva / From: ' else 'Kujya / To: ' end || coalesce(nullif(trim(p.point), ''), '?')
        || case when m.way = 'in' then E'\nKu kazi / At work: ' || kigali_hm(m.at_change - interval '10 minutes') else '' end line
      from moto_rides m left join moto_people p on p.agent_id = m.agent_id
     where m.rider_id = p_rider and not m.alone and (m.pickup_at at time zone 'Africa/Kigali')::date = p_day and exists (select 1 from profiles x where x.id = m.agent_id)) l
$$;

-- ============================================================ 2. the agent's own part
create or replace function public.my_rides() returns jsonb language sql stable security definer set search_path to 'public' as $$
  select case when login_ok() then jsonb_build_object('agent', coalesce(current_department_slug() = 'call_center', false),
    'me', (select jsonb_build_object('point', point, 'phone', phone, 'alone', alone) from moto_people where agent_id = auth.uid()),
    'ready', exists (select 1 from moto_riders where active and checked_at is not null), 'holder', person_short(transport_holder()),
    'rides', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'day', m.day, 'slot', m.slot, 'way', m.way, 'change', m.at_change, 'at', m.pickup_at, 'alone', m.alone, 'car', m.by_car,
        'rider', case when r.id is not null then jsonb_build_object('name', r.name, 'phone', r.phone, 'plate', r.plate) end, 'picked_at', m.picked_at, 'arrived_at', coalesce(m.arrived_at, case when m.way = 'in' then (select min(s.started_at) from call_center_shifts s where s.agent_id = m.agent_id and s.started_at between m.at_change - interval '2 hours' and m.at_change + interval '7 hours') end), 'home_at', m.home_at, 'no_moto_at', m.no_moto_at, 'not_ready_at', m.not_ready_at) order by m.pickup_at), '[]')
      from moto_rides m left join moto_riders r on r.id = m.rider_id where m.agent_id = auth.uid() and m.at_change > now() - interval '10 hours' and m.day <= kigali_today() + 13)) end
$$;

create or replace function public.save_my_pickup(p jsonb) returns void language plpgsql security definer set search_path to 'public' as $$
declare v_point text := nullif(left(trim(p->>'point'), 160), ''); v_phone text := comm_phone(p->>'phone'); v_alone boolean := coalesce((p->>'alone')::boolean, false); v_old boolean;
begin
  if not (login_ok() and coalesce(current_department_slug() = 'call_center', false)) then raise exception 'Only Call Center agents have a moto'; end if;
  if not v_alone and v_point is null then raise exception 'Write the place where the moto finds you'; end if;
  if not v_alone and v_phone is null then raise exception 'Write your phone number, like 0788 123 456'; end if;
  select alone into v_old from moto_people where agent_id = auth.uid();
  insert into moto_people (agent_id, point, phone, alone) values (auth.uid(), v_point, v_phone, v_alone)
    on conflict (agent_id) do update set point = excluded.point, phone = excluded.phone, alone = excluded.alone, updated_at = now();
  if v_alone is distinct from coalesce(v_old, false) then
    update moto_rides set alone = v_alone, rider_id = case when v_alone then null else rider_id end, by_car = by_car and not v_alone where agent_id = auth.uid() and pickup_at > now() and picked_at is null;
    perform moto_fill();
  end if;
end $$;

create or replace function public.press_ride(p_id uuid, p_what text) returns void language plpgsql security definer set search_path to 'public' as $$
declare m moto_rides; v_who text := person_short(auth.uid()); r record;
begin
  select * into m from moto_rides where id = p_id and agent_id = auth.uid() and login_ok() for update;
  if not found then raise exception 'This ride is not yours, or the shift changed'; end if;
  if p_what in ('alone', 'not_alone') then
    if m.picked_at is not null or now() > m.pickup_at then raise exception 'It is too late to change this ride. Call the person in charge of transport'; end if;
    update moto_rides set alone = (p_what = 'alone'), rider_id = null, by_car = false where id = p_id;
    perform moto_fill();
    if m.pickup_at < now() + interval '18 hours' then perform tell_transport(v_who || case when p_what = 'alone' then ' comes alone' else ' needs the moto' end, to_char(m.pickup_at at time zone 'Africa/Kigali', 'Dy HH24:MI') || '. The list changed, send it again'); end if;
    return;
  end if;
  if m.alone then raise exception 'You said you go alone'; end if;
  if p_what = 'picked' then
    if now() < m.pickup_at - interval '45 minutes' or now() > m.at_change + interval '2 hours' then raise exception 'You can press this when the moto is there'; end if;
    update moto_rides set picked_at = coalesce(picked_at, now()) where id = p_id;
  elsif p_what = 'arrived' then
    if m.way <> 'in' or now() < m.pickup_at - interval '45 minutes' or now() > m.at_change + interval '4 hours' then raise exception 'You can press this when you are at the office'; end if;
    update moto_rides set arrived_at = coalesce(arrived_at, now()) where id = p_id;
  elsif p_what = 'home' then
    if m.way <> 'out' or now() < m.pickup_at - interval '30 minutes' then raise exception 'You can press this when you are home'; end if;
    update moto_rides set home_at = coalesce(home_at, now()), home_by = coalesce(home_by, auth.uid()) where id = p_id;
  elsif p_what = 'no_moto' then
    if m.picked_at is not null then raise exception 'You already pressed Picked up'; end if;
    if m.no_moto_at is not null then return; end if;
    if now() < m.pickup_at + interval '10 minutes' then raise exception 'Give the moto until %, then press it', kigali_hm(m.pickup_at + interval '10 minutes'); end if;
    if now() > m.at_change + interval '1 hour' then raise exception 'It is too late for this one'; end if;
    update moto_rides set no_moto_at = now(), missed_rider = rider_id, rider_id = null where id = p_id;
    perform tell_transport('No moto for ' || v_who, 'It should have come at ' || kigali_hm(m.pickup_at) || '. Send another rider or the team car now');
    -- Whoever is on shift helps when the person in charge is not.
    if not exists (select 1 from call_center_shifts where agent_id = transport_holder() and status = 'open') then
      for r in select agent_id from call_center_shifts where status = 'open' and agent_id is distinct from transport_holder() loop
        perform tell_person(r.agent_id, 'No moto for ' || v_who, 'Send another rider or the team car now. The names are on your home page', 'home');
      end loop;
    end if;
  else raise exception 'Unknown button'; end if;
end $$;

-- What whoever is on shift can help with now: a moto that did not come, someone not home yet.
create or replace function public.can_help_rides() returns boolean language sql stable security definer set search_path to 'public' as $$ select transport_lead() or (login_ok() and exists (select 1 from call_center_shifts where agent_id = auth.uid() and status = 'open')) $$;
create or replace function public.rides_now() returns jsonb language sql stable security definer set search_path to 'public' as $$
  select case when can_help_rides() then jsonb_build_object(
    'no_moto', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', person_short(m.agent_id), 'phone', p.phone, 'point', p.point, 'way', m.way, 'at', m.pickup_at, 'change', m.at_change, 'said', m.no_moto_at) order by m.pickup_at), '[]')
      from moto_rides m left join moto_people p on p.agent_id = m.agent_id where m.no_moto_at is not null and m.picked_at is null and m.arrived_at is null and m.home_at is null and m.rider_id is null and not m.by_car and m.at_change > now() - interval '90 minutes' and m.agent_id <> auth.uid()
       and not exists (select 1 from call_center_shifts s where s.agent_id = m.agent_id and m.way = 'in' and s.started_at > m.pickup_at - interval '1 hour')),
    'not_home', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', person_short(m.agent_id), 'phone', p.phone, 'at', m.pickup_at, 'asked', m.asked_home_at, 'no_answer', m.no_answer_at) order by m.pickup_at), '[]')
      from moto_rides m left join moto_people p on p.agent_id = m.agent_id where m.asked_home_at is not null and m.home_at is null and m.at_change > now() - interval '10 hours' and m.agent_id <> auth.uid()),
    'riders', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'phone', phone, 'spare', spare) order by spare, created_at), '[]') from moto_riders r where rider_ok(r, kigali_today())),
    'car', (select jsonb_build_object('plate', v.plate_number, 'drivers', s.car_drivers, 'busy_until', (select max(q.end_at) from ride_requests q where q.means = 'car' and q.state = 'given' and q.back_at is null and now() between q.start_at and q.end_at)) from transport_settings s join vehicles v on v.id = s.car_id)) end
$$;
create or replace function public.rescue_ride(p_id uuid, p_rider uuid) returns void language plpgsql security definer set search_path to 'public' as $$
declare m moto_rides;
begin
  if not can_help_rides() then raise exception 'Only someone on shift or in charge of transport can do this'; end if;
  select * into m from moto_rides where id = p_id and no_moto_at is not null and picked_at is null and rider_id is null and not by_car for update;
  if not found then raise exception 'Somebody already sent help'; end if;
  if p_rider is not null and not exists (select 1 from moto_riders r where r.id = p_rider and rider_ok(r, kigali_today())) then raise exception 'This rider cannot drive today'; end if;
  if p_rider is null and (select car_id from transport_settings) is null then raise exception 'No team car is set yet'; end if;
  update moto_rides set rider_id = p_rider, by_car = p_rider is null where id = p_id;
  perform tell_person(m.agent_id, case when p_rider is null then 'The team car is coming' else 'Another moto is coming: ' || (select name || ', ' || phone from moto_riders where id = p_rider) end, 'Press Picked up when it is there', 'home');
end $$;
create or replace function public.home_check(p_id uuid, p_home boolean) returns void language plpgsql security definer set search_path to 'public' as $$
declare m moto_rides;
begin
  if not can_help_rides() then raise exception 'Only someone on shift or in charge of transport can do this'; end if;
  select * into m from moto_rides where id = p_id and way = 'out' and home_at is null and asked_home_at is not null for update;
  if not found then raise exception 'This is already answered'; end if;
  if p_home then update moto_rides set home_at = now(), home_by = auth.uid() where id = p_id;
  elsif m.alarmed_at is null then
    update moto_rides set no_answer_at = now(), alarmed_at = now() where id = p_id;
    insert into notification_events (rule_key, payload) values ('ride_not_home', jsonb_build_object('ride_id', p_id));
  end if;
end $$;

-- ============================================================ 3. the page of the person in charge
create or replace function public.plan_moto(p_id uuid, p jsonb) returns void language plpgsql security definer set search_path to 'public' as $$
declare m moto_rides; v_rider uuid := nullif(p->>'rider', '')::uuid; v_at timestamptz;
begin
  if not transport_lead() then raise exception 'Only the person in charge of transport can do this'; end if;
  select * into m from moto_rides where id = p_id for update;
  if not found then raise exception 'This shift changed. Reload the page'; end if;
  if m.at_change < now() - interval '1 hour' or m.picked_at is not null then raise exception 'This ride already started'; end if;
  if m.alone then raise exception 'This person comes alone'; end if;
  v_at := coalesce(((m.pickup_at at time zone 'Africa/Kigali')::date + nullif(p->>'at', '')::time) at time zone 'Africa/Kigali', m.pickup_at);
  if v_at <> m.pickup_at and (v_at > m.at_change + case when m.way = 'in' then interval '-5 minutes' else interval '1 hour' end or v_at < m.at_change - case when m.way = 'in' then interval '2 hours' else interval '0' end) then raise exception 'This time does not fit the shift'; end if;
  if v_rider is not null then
    if not exists (select 1 from moto_riders r where r.id = v_rider and rider_ok(r, m.day)) then raise exception 'The papers of this rider are not checked, or they ended'; end if;
    -- One passenger on a moto: the two riders swap.
    update moto_rides set rider_id = m.rider_id where rider_id = v_rider and at_change = m.at_change and way = m.way and id <> p_id and picked_at is null;
    if exists (select 1 from moto_rides where rider_id = v_rider and at_change = m.at_change and way = m.way and id <> p_id) then raise exception 'This rider already takes someone at that time'; end if;
  end if;
  update moto_rides set rider_id = v_rider, by_car = coalesce((p->>'car')::boolean, false) and v_rider is null, pickup_at = v_at, hand_set = hand_set or v_at <> m.pickup_at where id = p_id;
end $$;

-- The person's usual travel time: every coming ride moves with it, except those set by hand.
create or replace function public.set_travel(p_agent uuid, p_minutes int) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not transport_lead() then raise exception 'Only the person in charge of transport can do this'; end if;
  if p_minutes is null or p_minutes not between 5 and 120 then raise exception 'Between 5 and 120 minutes'; end if;
  insert into moto_people (agent_id, travel) values (p_agent, p_minutes) on conflict (agent_id) do update set travel = excluded.travel, updated_at = now();
  update moto_rides set pickup_at = at_change - make_interval(mins => 10 + p_minutes) where agent_id = p_agent and way = 'in' and not hand_set and picked_at is null and pickup_at > now() and at_change - make_interval(mins => 10 + p_minutes) > now();
end $$;

-- The moto came and the person was not there. After "No moto" was pressed, only the head or Administration says so.
create or replace function public.not_ready(p_id uuid) returns void language plpgsql security definer set search_path to 'public' as $$
declare m moto_rides;
begin
  if not transport_lead() then raise exception 'Only the person in charge of transport can do this'; end if;
  select * into m from moto_rides where id = p_id for update;
  if not found or m.pickup_at > now() then raise exception 'This ride has not started yet'; end if;
  if m.agent_id = auth.uid() or (m.no_moto_at is not null and not (is_managing_director() or is_cc_head())) then raise exception 'The agent said no moto came. The head of the Call Center or Administration decides this one'; end if;
  update moto_rides set not_ready_at = now(), not_ready_by = auth.uid() where id = p_id;
  perform tell_person(m.agent_id, 'The moto came at ' || kigali_hm(m.pickup_at) || ' and you were not ready', 'If this is not right, tell the head of the Call Center today', 'home');
end $$;

create or replace function public.send_moto_list(p_day date, p_rider uuid) returns void language plpgsql security definer set search_path to 'public' as $$
declare v text := moto_list_text(p_day, p_rider);
begin
  if not transport_lead() then raise exception 'Only the person in charge of transport can do this'; end if;
  if v is null then raise exception 'This rider has no ride that day'; end if;
  insert into moto_lists (day, rider_id, body, sent_by) values (p_day, p_rider, v, auth.uid()) on conflict (day, rider_id) do update set body = excluded.body, sent_by = excluded.sent_by, sent_at = now(), yes_at = null;
end $$;
create or replace function public.rider_says(p_day date, p_rider uuid, p_yes boolean) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not transport_lead() then raise exception 'Only the person in charge of transport can do this'; end if;
  if p_yes then
    update moto_lists set yes_at = now() where day = p_day and rider_id = p_rider and body <> 'no';
    if not found then raise exception 'Send the list first'; end if;
  else
    -- The rides go to whoever is free, the spare rider too.
    insert into moto_lists (day, rider_id, body, sent_by) values (p_day, p_rider, 'no', auth.uid()) on conflict (day, rider_id) do update set body = 'no', yes_at = null, sent_at = now();
    update moto_rides set rider_id = null where rider_id = p_rider and picked_at is null and pickup_at > now() and (pickup_at at time zone 'Africa/Kigali')::date = p_day;
    perform moto_fill();
  end if;
end $$;

create or replace function public.save_rider(p jsonb) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid := nullif(p->>'id', '')::uuid; v_name text := nullif(left(trim(p->>'name'), 80), ''); v_phone text := comm_phone(p->>'phone'); v_plate text := nullif(upper(left(trim(p->>'plate'), 20)), ''); o moto_riders;
begin
  if not transport_lead() then raise exception 'Only the person in charge of transport can do this'; end if;
  if v_name is null or v_phone is null or v_plate is null then raise exception 'Write the name, the phone number and the plate of the moto'; end if;
  if exists (select 1 from moto_riders where phone = v_phone and active and id is distinct from v_id) then raise exception 'A rider with this phone number is already here'; end if;
  if v_id is null then insert into moto_riders (name, phone, plate, spare, created_by) values (v_name, v_phone, v_plate, coalesce((p->>'spare')::boolean, false), auth.uid()) returning id into v_id;
    perform tell_person((select profile_id from responsibilities where key = 'fines_tracker'), 'Check the papers of a moto rider', v_name || ', ' || v_plate || '. No ride before your yes', 'riders');
  else
    select * into o from moto_riders where id = v_id for update;
    if not found then raise exception 'This rider is no longer here'; end if;
    -- Another person or another moto: the papers are checked again.
    update moto_riders set name = v_name, phone = v_phone, plate = v_plate, spare = coalesce((p->>'spare')::boolean, false), checked_at = case when plate is distinct from v_plate or name <> v_name then null else checked_at end where id = v_id;
    if o.plate is distinct from v_plate or o.name <> v_name then perform tell_person((select profile_id from responsibilities where key = 'fines_tracker'), 'Check the papers of a moto rider', v_name || ', ' || v_plate, 'riders'); end if;
  end if;
  perform moto_fill();
  return v_id;
end $$;
create or replace function public.check_rider(p jsonb) returns void language plpgsql security definer set search_path to 'public' as $$
declare r moto_riders; l date := nullif(p->>'licence_ends', '')::date; i date := nullif(p->>'insurance_ends', '')::date;
begin
  if not (login_ok() and (is_managing_director() or holds_duty('fines_tracker'))) then raise exception 'The person who checks papers does this'; end if;
  if l is null or i is null then raise exception 'Write both end dates'; end if;
  if l < kigali_today() or i < kigali_today() then raise exception 'This paper has already ended'; end if;
  if not coalesce((p->>'helmet')::boolean, false) then raise exception 'The rider needs a helmet for the passenger'; end if;
  update moto_riders set licence_ends = l, insurance_ends = i, helmet = true, checked_by = auth.uid(), checked_at = now() where id = (p->>'id')::uuid and active returning * into r;
  if not found then raise exception 'This rider is no longer here'; end if;
  perform moto_fill();
  perform tell_transport(r.name || ' can drive', 'The papers are checked until ' || to_char(least(l, i), 'DD/MM/YYYY'));
end $$;
create or replace function public.stop_rider(p_id uuid) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not transport_lead() then raise exception 'Only the person in charge of transport can do this'; end if;
  update moto_riders set active = false where id = p_id;
  perform moto_fill();
end $$;
create or replace function public.set_rider_price(p_id uuid, p_price numeric) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not (login_ok() and fleet_money_staff()) then raise exception 'Only the person who pays, or Administration, sets the price'; end if;
  if p_price is null or p_price <= 0 or p_price > 500000 then raise exception 'Write the price of one week'; end if;
  update moto_riders set week_price = p_price, price_by = auth.uid() where id = p_id;
end $$;
create or replace function public.set_team_car(p_car uuid, p_drivers text) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not transport_lead() then raise exception 'Only the person in charge of transport can do this'; end if;
  if p_car is null or not exists (select 1 from vehicles where id = p_car) then raise exception 'Choose the car'; end if;
  if exists (select 1 from drivers where vehicle_id = p_car and contract_status = 'active') then raise exception 'A driver works with this car. Choose the car of the team'; end if;
  if length(trim(coalesce(p_drivers, ''))) < 2 then raise exception 'Write who may drive it'; end if;
  update transport_settings set car_id = p_car, car_drivers = left(trim(p_drivers), 200), updated_by = auth.uid(), updated_at = now();
end $$;

-- ============================================================ 4. rides for the whole team
-- One hour, between 07:00 and 20:00. A question of the evening or the night is due at 08:00.
create or replace function public.ride_due(p_at timestamptz) returns timestamptz language sql stable as $$
  select case when l::time < time '07:00' then (l::date + time '08:00') when l::time >= time '20:00' then (l::date + 1 + time '08:00') else l + interval '1 hour' end at time zone 'Africa/Kigali' from (select p_at at time zone 'Africa/Kigali' l) x
$$;
create or replace function public.car_clash(p_from timestamptz, p_to timestamptz, p_but uuid) returns uuid language sql stable security definer set search_path to 'public' as $$
  select id from ride_requests where means = 'car' and state in ('given', 'md') and id is distinct from p_but and start_at < p_to and coalesce(back_at, end_at) > p_from order by start_at limit 1
$$;
-- The car is needed for something that comes first: the others wait for a new answer.
create or replace function public.free_car(p_from timestamptz, p_to timestamptz, p_but uuid) returns void language plpgsql security definer set search_path to 'public' as $$
declare r record;
begin
  for r in update ride_requests set state = 'waiting', means = null, answered_at = null, due_at = ride_due(now()), note = 'The car is needed for something urgent' where means = 'car' and state in ('given', 'md') and id is distinct from p_but and start_at < p_to and coalesce(back_at, end_at) > p_from and left_at is null returning * loop
    perform tell_person(r.by_id, 'The team car is needed for something else', 'Your ride to ' || r.to_place || ' waits for a new answer', 'my_rides');
    perform tell_transport('A ride lost the team car', person_short(r.by_id) || ' to ' || r.to_place || ' needs another way');
  end loop;
end $$;

create or replace function public.ask_ride(p jsonb) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid; v_kind text := p->>'kind'; v_from timestamptz; v_to timestamptz; v_mins int := coalesce((p->>'minutes')::int, 60); v_md boolean := is_managing_director(); v_car boolean := exists (select 1 from transport_settings where car_id is not null);
  v_far boolean := coalesce((p->>'far')::boolean, false); v_state text := 'waiting'; r record; v_name text := person_short(auth.uid());
begin
  if not (login_ok() and exists (select 1 from profiles where id = auth.uid() and is_active and role in ('employee', 'managing_director'))) then raise exception 'You cannot ask for a ride'; end if;
  if v_kind is null or v_kind not in ('danger', 'customer', 'meeting', 'errand') then raise exception 'Choose what the ride is for'; end if;
  if length(trim(coalesce(p->>'to', ''))) < 2 then raise exception 'Write where you go'; end if;
  if length(trim(coalesce(p->>'why', ''))) < 3 then raise exception 'Write why, in a few words'; end if;
  if v_mins not between 15 and 10080 then raise exception 'Choose how long you need it'; end if;
  v_from := case when v_kind = 'danger' then now() else ((p->>'day')::date + (p->>'at')::time) at time zone 'Africa/Kigali' end; v_to := v_from + make_interval(mins => v_mins);
  if v_from is null or v_from < now() - interval '15 minutes' or v_from > now() + interval '60 days' then raise exception 'Choose a day and time that is still to come'; end if;
  if exists (select 1 from ride_requests where by_id = auth.uid() and state in ('waiting', 'md', 'given') and start_at = v_from and lower(trim(to_place)) = lower(trim(p->>'to'))) then raise exception 'You already asked for this ride'; end if;
  v_far := v_far or (v_to at time zone 'Africa/Kigali')::date > (v_from at time zone 'Africa/Kigali')::date;
  perform pg_advisory_xact_lock(hashtext('team_car'));
  -- Danger comes before everything, and Administration's own trips need no yes.
  if v_kind = 'danger' or v_md then v_state := case when v_car or v_kind = 'danger' then 'given' else 'waiting' end; end if;
  insert into ride_requests (by_id, kind, from_place, to_place, why, start_at, end_at, far, state, means, due_at, answered_at, decided_by)
    values (auth.uid(), v_kind, nullif(left(trim(p->>'from'), 160), ''), left(trim(p->>'to'), 160), left(trim(p->>'why'), 400), v_from, v_to, v_far, v_state, case when v_state = 'given' and v_car then 'car' end, ride_due(now()), case when v_state = 'given' then now() end, case when v_state = 'given' then auth.uid() end) returning id into v_id;
  if v_state = 'given' and v_car then perform free_car(v_from, v_to, v_id); end if;
  if v_kind = 'danger' then
    insert into notification_events (rule_key, payload) values ('ride_danger', jsonb_build_object('request_id', v_id, 'actor_id', auth.uid()));
    for r in select agent_id from call_center_shifts where status = 'open' loop perform tell_person(r.agent_id, 'Danger: ' || v_name || ' needs help now', left(trim(p->>'why'), 160) || '. Going to ' || left(trim(p->>'to'), 100), 'home'); end loop;
  end if;
  perform tell_transport(case when v_kind = 'danger' then 'Danger: ' || v_name || ' takes the car now' when v_state = 'given' then 'The team car is kept for ' || v_name else v_name || ' needs a ride' end, to_char(v_from at time zone 'Africa/Kigali', 'Dy DD/MM HH24:MI') || ' to ' || left(trim(p->>'to'), 100));
  return jsonb_build_object('id', v_id, 'state', v_state);
end $$;

create or replace function public.decide_ride(p_id uuid, p jsonb) returns text language plpgsql security definer set search_path to 'public' as $$
declare q ride_requests; v_how text := p->>'how'; v_note text := nullif(left(trim(p->>'note'), 300), ''); v_rider uuid := nullif(p->>'rider', '')::uuid; c ride_requests; v_state text; v_md boolean := is_managing_director();
begin
  if not transport_lead() then raise exception 'Only the person in charge of transport can do this'; end if;
  perform pg_advisory_xact_lock(hashtext('team_car'));
  select * into q from ride_requests where id = p_id for update;
  if not found or q.state not in ('waiting', 'md', 'given') or q.left_at is not null then raise exception 'This ride is already finished or cancelled'; end if;
  if q.state = 'md' and not v_md then raise exception 'This one waits for Administration'; end if;
  if q.end_at < now() then raise exception 'The time of this ride is over'; end if;
  if v_how = 'no' then
    if v_note is null then raise exception 'Say why, or propose another time'; end if;
    v_state := 'no';
  elsif v_how = 'car' then
    if not exists (select 1 from transport_settings where car_id is not null) then raise exception 'Choose the team car first'; end if;
    select * into c from ride_requests where id = car_clash(q.start_at, q.end_at, p_id);
    if found then raise exception 'The car is taken from % to %, by %', kigali_hm(c.start_at), kigali_hm(c.end_at), person_short(c.by_id); end if;
    v_state := case when q.far and not v_md then 'md' else 'given' end;
  elsif v_how = 'moto' then
    if q.far then raise exception 'A moto does not go out of Kigali'; end if;
    if v_rider is null or not exists (select 1 from moto_riders r where r.id = v_rider and rider_ok(r, (q.start_at at time zone 'Africa/Kigali')::date)) then raise exception 'Choose a rider whose papers are good'; end if;
    if exists (select 1 from moto_rides m where m.rider_id = v_rider and m.pickup_at < q.end_at and m.pickup_at + interval '45 minutes' > q.start_at) or exists (select 1 from ride_requests o where o.rider_id = v_rider and o.state = 'given' and o.id <> p_id and o.start_at < q.end_at and o.end_at > q.start_at) then raise exception 'This rider takes an agent at that time'; end if;
    v_state := 'given';
  else raise exception 'Choose the car, a moto, or no'; end if;
  update ride_requests set state = v_state, means = case when v_how in ('car', 'moto') then v_how end, rider_id = case when v_how = 'moto' then v_rider end, note = v_note, answered_at = coalesce(answered_at, now()), decided_by = auth.uid() where id = p_id;
  if v_state = 'md' then
    perform tell_person((select id from profiles where role = 'managing_director' and is_active limit 1), 'Yes or no: the team car leaves Kigali', person_short(q.by_id) || ' to ' || q.to_place || ', ' || to_char(q.start_at at time zone 'Africa/Kigali', 'Dy DD/MM HH24:MI'), 'transport');
  end if;
  perform tell_person(q.by_id, case v_state when 'no' then 'No ride to ' || q.to_place when 'md' then 'Your ride waits for Administration' else 'Your ride is ready: ' || case v_how when 'car' then 'the team car' else 'a moto' end end,
    coalesce(v_note, case v_state when 'given' then to_char(q.start_at at time zone 'Africa/Kigali', 'Dy DD/MM HH24:MI') || ' to ' || q.to_place else 'You hear from us soon' end), 'my_rides');
  return v_state;
end $$;
create or replace function public.cancel_ride(p_id uuid) returns void language plpgsql security definer set search_path to 'public' as $$
declare q ride_requests;
begin
  update ride_requests set state = 'cancelled' where id = p_id and login_ok() and by_id = auth.uid() and state in ('waiting', 'md', 'given') and left_at is null returning * into q;
  if not found then raise exception 'This ride can no longer be cancelled'; end if;
  perform tell_transport(person_short(q.by_id) || ' cancelled a ride', to_char(q.start_at at time zone 'Africa/Kigali', 'Dy DD/MM HH24:MI') || ' to ' || q.to_place);
end $$;
create or replace function public.car_km(p_id uuid, p_km int) returns text language plpgsql security definer set search_path to 'public' as $$
declare q ride_requests; v_last int;
begin
  select * into q from ride_requests where id = p_id and means = 'car' and state = 'given' for update;
  if not found or not login_ok() or not (q.by_id = auth.uid() or transport_lead()) then raise exception 'You cannot write the kilometres of this ride'; end if;
  if p_km is null or p_km < 0 or p_km > 2000000 then raise exception 'Write the number on the dashboard'; end if;
  if q.left_at is null then
    if now() < q.start_at - interval '1 hour' then raise exception 'You can write this when the car leaves'; end if;
    select max(coalesce(km_in, km_out)) into v_last from ride_requests where id <> p_id;
    if p_km < v_last then raise exception 'The last number was %. Look again', v_last; end if;
    update ride_requests set km_out = p_km, left_at = now() where id = p_id; return 'left';
  end if;
  if q.back_at is not null then raise exception 'The car is already back'; end if;
  if p_km < q.km_out then raise exception 'It was % when the car left. Look again', q.km_out; end if;
  if p_km > q.km_out + 1500 then raise exception 'That is more than 1,500 km. Look again'; end if;
  update ride_requests set km_in = p_km, back_at = now() where id = p_id; return 'back';
end $$;

create or replace function public.ride_row(q ride_requests) returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('id', q.id, 'by', trim((select full_name from profiles where id = q.by_id)), 'by_id', q.by_id, 'kind', q.kind, 'from', q.from_place, 'to', q.to_place, 'why', q.why, 'start', q.start_at, 'end', q.end_at, 'far', q.far, 'state', q.state, 'means', q.means,
    'rider', (select jsonb_build_object('name', name, 'phone', phone, 'plate', plate) from moto_riders where id = q.rider_id), 'note', q.note, 'due', q.due_at, 'answered', q.answered_at, 'km_out', q.km_out, 'km_in', q.km_in, 'left_at', q.left_at, 'back_at', q.back_at, 'asked', q.created_at)
$$;
-- For everyone: my own requests, and when the car is taken (no names, no reasons).
create or replace function public.my_requests() returns jsonb language sql stable security definer set search_path to 'public' as $$
  select case when login_ok() then jsonb_build_object('holder', person_short(transport_holder()), 'car', (select jsonb_build_object('plate', v.plate_number, 'drivers', s.car_drivers) from transport_settings s join vehicles v on v.id = s.car_id),
    'mine', (select coalesce(jsonb_agg(ride_row(q) order by q.start_at desc), '[]') from ride_requests q where q.by_id = auth.uid() and q.start_at > now() - interval '60 days'),
    'busy', (select coalesce(jsonb_agg(jsonb_build_object('start', start_at, 'end', end_at) order by start_at), '[]') from ride_requests where means = 'car' and state in ('given', 'md') and back_at is null and end_at > now() and start_at < now() + interval '30 days')) end
$$;

-- ============================================================ 5. the week, for whoever pays
create or replace function public.moto_week_rows(p_week date) returns table (rider_id uuid, name text, phone text, planned int, missed int, price numeric, amount numeric) language sql stable security definer set search_path to 'public' as $$
  select r.id, r.name, r.phone, x.p, x.m, r.week_price, case when x.p > 0 then round(r.week_price * (x.p - x.m) / x.p / 100) * 100 end
    from moto_riders r cross join lateral (select count(*)::int p, count(*) filter (where m.missed_rider = r.id and m.not_ready_at is null)::int m from moto_rides m
      where (m.rider_id = r.id or m.missed_rider = r.id) and not m.alone and (m.pickup_at at time zone 'Africa/Kigali')::date between p_week and p_week + 6) x
   where x.p > 0
$$;
create or replace function public.send_moto_week(p_week date) returns int language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  if not transport_lead() then raise exception 'Only the person in charge of transport can do this'; end if;
  if p_week is null or extract(dow from p_week) <> 0 or p_week + 7 > kigali_today() then raise exception 'This week is not finished yet'; end if;
  insert into moto_weeks (week_start, rider_id, planned, missed, price, amount, sent_by) select p_week, w.rider_id, w.planned, w.missed, w.price, w.amount, auth.uid() from moto_week_rows(p_week) w
    on conflict (week_start, rider_id) do update set planned = excluded.planned, missed = excluded.missed, price = excluded.price, amount = excluded.amount, sent_by = excluded.sent_by, sent_at = now() where moto_weeks.expense_id is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'There is nothing to send for this week'; end if;
  perform tell_person((select profile_id from responsibilities where key = 'car_recovery'), 'The moto rides of the week are ready to pay', to_char(p_week, 'DD/MM') || ' to ' || to_char(p_week + 6, 'DD/MM'), 'riders_pay');
  return n;
end $$;
create or replace function public.moto_week_paid(p_id uuid, p_expense uuid) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not (login_ok() and fleet_money_staff()) then raise exception 'You cannot record expenses'; end if;
  if not exists (select 1 from expenses where id = p_expense and service = 'transport' and status not in ('refused', 'cancelled')) or exists (select 1 from moto_weeks where expense_id = p_expense) then raise exception 'This expense does not fit'; end if;
  update moto_weeks w set expense_id = p_expense where id = p_id and (expense_id is null or exists (select 1 from expenses e where e.id = w.expense_id and e.status in ('refused', 'cancelled')));
  if not found then raise exception 'This week is already paid'; end if;
end $$;

-- ============================================================ 6. boards, one line, score
-- How each ride to work ended: 'ok', 'late' (counts for transport), or nothing when it cannot be said.
create or replace function public.moto_results(p_from date, p_to date) returns table (agent_id uuid, day date, slot text, result text, excused boolean) language sql stable security definer set search_path to 'public' as $$
  select m.agent_id, m.day, m.slot,
    case when m.alone or m.not_ready_at is not null then null
      when m.arrived_at <= m.at_change or s.started_at <= m.at_change + interval '10 minutes' then case when m.rider_id is not null or m.by_car or m.missed_rider is not null then 'ok' end
      when (m.picked_at is not null or m.no_moto_at is not null) and now() > m.at_change + interval '10 minutes' then 'late' end,
    m.no_moto_at <= m.at_change and m.not_ready_at is null and not coalesce(m.arrived_at <= m.at_change, false) and coalesce(s.started_at > m.at_change + interval '10 minutes', true)
   from moto_rides m left join lateral (select min(x.started_at) started_at from call_center_shifts x where x.agent_id = m.agent_id and x.started_at between m.at_change - interval '2 hours' and m.at_change + interval '7 hours') s on true
  where m.way = 'in' and m.day between p_from and p_to
$$;

create or replace function public.transport_board() returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_lead boolean := transport_lead(); v_papers boolean := login_ok() and (is_managing_director() or holds_duty('fines_tracker')); v_pay boolean := login_ok() and fleet_money_staff(); w date := kigali_today() - extract(dow from kigali_today())::int;
begin
  if not (v_lead or v_papers or v_pay) then raise exception 'You cannot see this'; end if;
  return jsonb_build_object('lead', v_lead, 'papers', v_papers, 'pay', v_pay, 'md', is_managing_director(), 'head', is_cc_head(), 'holds', holds_duty('internal_transport'), 'me', auth.uid(), 'holder', person_short(transport_holder()), 'last_week', w - 7,
    'riders', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'phone', phone, 'plate', plate, 'spare', spare, 'ok', rider_ok(r, kigali_today()), 'licence_ends', licence_ends, 'insurance_ends', insurance_ends, 'checked_at', checked_at, 'price', case when v_lead or v_pay then week_price end) order by spare, created_at), '[]') from moto_riders r where active),
    'weeks', case when v_lead or v_pay then (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'week', m.week_start, 'rider', r.name, 'phone', r.phone, 'planned', m.planned, 'missed', m.missed, 'price', coalesce(r.week_price, m.price), 'amount', case when e.id is not null and e.status not in ('refused', 'cancelled') then e.amount else round(coalesce(r.week_price, m.price) * (m.planned - m.missed) / m.planned / 100) * 100 end, 'paid', case when e.status in ('refused', 'cancelled') then null else e.status end) order by m.week_start desc, r.name), '[]') from moto_weeks m join moto_riders r on r.id = m.rider_id left join expenses e on e.id = m.expense_id where m.week_start > w - 60) else '[]' end)
  || case when not v_lead then '{}'::jsonb else jsonb_build_object(
    'rides', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'day', m.day, 'slot', m.slot, 'way', m.way, 'agent_id', m.agent_id, 'name', person_short(m.agent_id), 'phone', p.phone, 'point', p.point, 'change', m.at_change, 'at', m.pickup_at, 'rider_id', m.rider_id, 'car', m.by_car, 'alone', m.alone,
        'picked_at', m.picked_at, 'arrived_at', coalesce(m.arrived_at, case when m.way = 'in' then (select min(s.started_at) from call_center_shifts s where s.agent_id = m.agent_id and s.started_at between m.at_change - interval '2 hours' and m.at_change + interval '7 hours') end), 'home_at', m.home_at, 'no_moto_at', m.no_moto_at, 'not_ready_at', m.not_ready_at, 'asked_home_at', m.asked_home_at) order by m.pickup_at, m.way, m.agent_id), '[]')
      from moto_rides m left join moto_people p on p.agent_id = m.agent_id where m.at_change > now() - interval '8 hours' and m.day <= kigali_today() + 7),
    'lists', (select coalesce(jsonb_agg(jsonb_build_object('day', d.d, 'rider_id', r.id, 'text', t.t, 'sent_at', case when l.body <> 'no' then l.sent_at end, 'no', coalesce(l.body = 'no', false), 'yes_at', l.yes_at, 'changed', l.body <> 'no' and l.body is distinct from t.t)), '[]')
      from (values (kigali_today()), (kigali_today() + 1)) d(d) cross join moto_riders r cross join lateral (select moto_list_text(d.d, r.id) t) t left join moto_lists l on l.day = d.d and l.rider_id = r.id where r.active and (t.t is not null or l.body is not null)),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', person_short(x.id), 'point', p.point, 'phone', p.phone, 'alone', coalesce(p.alone, false), 'travel', coalesce(p.travel, 20), 'real', (select round(percentile_cont(0.8) within group (order by extract(epoch from m.arrived_at - m.picked_at) / 60))::int from moto_rides m where m.agent_id = x.id and m.way = 'in' and m.picked_at < m.arrived_at and m.arrived_at < m.picked_at + interval '2 hours' and m.day > kigali_today() - 30 having count(*) >= 3)) order by person_short(x.id)), '[]')
      from profiles x join departments d on d.id = x.department_id left join moto_people p on p.agent_id = x.id where d.slug = 'call_center' and x.is_active),
    'requests', (select coalesce(jsonb_agg(ride_row(q) order by q.start_at), '[]') from ride_requests q where (q.state in ('waiting', 'md') and q.end_at > now()) or (q.state = 'given' and q.left_at is not null and q.back_at is null) or q.start_at > now() - interval '14 days'),
    'car', (select jsonb_build_object('id', s.car_id, 'plate', v.plate_number, 'drivers', s.car_drivers) from transport_settings s join vehicles v on v.id = s.car_id),
    'cars', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'plate', v.plate_number) order by v.plate_number), '[]') from vehicles v where not exists (select 1 from drivers d where d.vehicle_id = v.id and d.contract_status = 'active')),
    'to_send', (select count(*) from moto_week_rows(w - 7) x where not exists (select 1 from moto_weeks m where m.week_start = w - 7 and m.rider_id = x.rider_id)),
    'week', (select jsonb_build_object('ok', count(*) filter (where result = 'ok'), 'of', count(*) filter (where result is not null), 'late_moto', count(*) filter (where result = 'late')) from moto_results(w, kigali_today())),
    'late_self', (select count(*) from call_center_shifts s where s.started_at >= w::timestamp at time zone 'Africa/Kigali' and s.late_minutes > 10 and not exists (select 1 from moto_results(w, kigali_today()) x where x.agent_id = s.agent_id and x.slot = s.slot and x.result = 'late' and x.day = (s.started_at at time zone 'Africa/Kigali' - case when s.slot = 'night' then interval '7 hours' else interval '0' end)::date)),
    'plan_until', (select max(day) from call_center_rota where day >= kigali_today())) end;
end $$;

create or replace function public.transport_line() returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare w date := kigali_today() - extract(dow from kigali_today())::int; v_tom date := kigali_today() + 1; v_hour int := extract(hour from now() at time zone 'Africa/Kigali');
begin
  if not login_ok() then return null; end if;
  return jsonb_build_object(
    'riders_check', case when holds_duty('fines_tracker') or is_managing_director() then (select count(*) from moto_riders where active and (checked_at is null or least(licence_ends, insurance_ends) < kigali_today() + 14)) else 0 end,
    'to_pay', case when holds_duty('car_recovery') or is_managing_director() then (select count(*) from moto_weeks m left join expenses e on e.id = m.expense_id where e.id is null or e.status in ('refused', 'cancelled')) else 0 end,
    'no_price', case when holds_duty('car_recovery') or is_managing_director() then (select count(*) from moto_riders where active and checked_at is not null and week_price is null) else 0 end)
  || case when not transport_lead() then '{}'::jsonb else (select jsonb_build_object('ok', count(*) filter (where result = 'ok'), 'of', count(*) filter (where result is not null), 'late_moto', count(*) filter (where result = 'late')) from moto_results(w, kigali_today()))
    || jsonb_build_object('waiting', (select count(*) from ride_requests where state = 'waiting' and end_at > now()), 'late', (select count(*) from ride_requests where state = 'waiting' and end_at > now() and due_at < now()), 'md', (select count(*) from ride_requests where state = 'md' and end_at > now()),
      'car_used', (select count(*) from ride_requests where means = 'car' and state = 'given' and left_at >= w::timestamp at time zone 'Africa/Kigali'),
      'riders', (select count(*) from moto_riders r where rider_ok(r, kigali_today())), 'no_rider', (select count(*) from moto_rides where pickup_at between now() and now() + interval '36 hours' and rider_id is null and not alone and not by_car),
      'to_send', case when v_hour >= 12 then (select count(distinct m.rider_id) from moto_rides m left join moto_lists l on l.day = v_tom and l.rider_id = m.rider_id where (m.pickup_at at time zone 'Africa/Kigali')::date = v_tom and m.rider_id is not null and not m.alone and (l.yes_at is null or l.body is distinct from moto_list_text(v_tom, m.rider_id))) else 0 end,
      'week_to_send', (select count(*) from moto_week_rows(w - 7) x where not exists (select 1 from moto_weeks m where m.week_start = w - 7 and m.rider_id = x.rider_id)),
      'no_point', (select count(distinct c.agent_id) from call_center_rota c left join moto_people p on p.agent_id = c.agent_id where c.day >= kigali_today() and not coalesce(p.alone, false) and (p.point is null or p.phone is null)),
      'car_set', exists (select 1 from transport_settings where car_id is not null)) end;
end $$;

alter function public.cc_lines(uuid, date, date) rename to cc_lines_comm;
create function public.cc_lines(p_agent uuid, p_from date, p_to date)
returns table (key text, label text, area text, max_points int, have numeric, total numeric, target numeric) language plpgsql stable security definer set search_path to 'public' as $$
#variable_conflict use_column
declare v_mine boolean := p_agent is not null and p_agent = transport_holder(); v_counts boolean; v_off int := 0; a numeric; b numeric; t0 timestamptz := p_from::timestamp at time zone 'Africa/Kigali'; t1 timestamptz := least((p_to + 1)::timestamp at time zone 'Africa/Kigali', now());
begin
  -- A late start because no moto came, said in time, is not the agent's. The team's own number keeps it.
  if p_agent is not null then
    select count(*) into v_off from moto_results(p_from, p_to) x join call_center_rota c on c.day = x.day and c.slot = x.slot and c.agent_id = x.agent_id where x.agent_id = p_agent and x.excused and shift_edge(x.day, x.slot, 'in') + interval '15 minutes' < now();
  end if;
  v_counts := v_mine and p_from >= (select score_from from transport_settings);
  return query select l.key, l.label, l.area, case when not v_counts or l.area = 'promises' then case when v_counts then 20 else l.max_points end when l.key in ('on_time', 'logged') then 20 else 0 end, l.have,
      case when l.key = 'on_time' and v_off > 0 then nullif(greatest(l.total - v_off, l.have), 0) else l.total end, l.target from cc_lines_comm(p_agent, p_from, p_to) l where not v_mine or l.area <> 'promises';
  if not v_mine then return; end if;
  select count(*) filter (where result = 'ok'), count(*) filter (where result is not null) into a, b from moto_results(p_from, p_to);
  return query select 'moto_on_time'::text, 'People brought to work on time'::text, 'duties'::text, case when v_counts then 20 else 0 end, a, nullif(b, 0), 0.95;
  -- A request that came on a rest day is the head's.
  select count(*) filter (where answered_at <= due_at), count(*) into a, b from ride_requests q where q.kind <> 'danger' and q.by_id <> p_agent and q.state <> 'cancelled' and q.created_at >= t0 and q.created_at < t1 and (q.answered_at is not null or q.due_at < now())
    and not (q.by_id = q.decided_by and q.answered_at = q.created_at)
    and (not exists (select 1 from call_center_rota c where c.day = (q.created_at at time zone 'Africa/Kigali')::date) or exists (select 1 from call_center_rota c where c.day = (q.created_at at time zone 'Africa/Kigali')::date and c.agent_id = p_agent));
  return query select 'rides_answered'::text, 'Ride requests answered in one hour'::text, 'duties'::text, case when v_counts then 20 else 0 end, a, nullif(b, 0), 0.95;
  return query select l.key, l.label, l.area, case when v_counts then 20 else l.max_points end, l.have, l.total, l.target from cc_lines_comm(p_agent, p_from, p_to) l where l.area = 'promises';
end $$;

-- ============================================================ 7. what runs by itself, and what the emails say
create or replace function public.transport_tick() returns int language plpgsql security definer set search_path to 'public' as $$
declare m record; n int := 0; r record;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Only the system runs this'; end if;
  perform moto_sync();
  -- Home after a shift that ends at 23:00: only people who worked it and were given a ride.
  for m in select x.* from moto_rides x where x.way = 'out' and x.slot = 'afternoon' and x.home_at is null and not x.alone and (x.rider_id is not null or x.by_car or x.no_moto_at is not null) and now() between x.at_change + interval '1 hour' and x.at_change + interval '6 hours'
      and exists (select 1 from call_center_shifts s where s.agent_id = x.agent_id and s.started_at between x.at_change - interval '9 hours' and x.at_change) loop
    if m.asked_home_at is null then
      update moto_rides set asked_home_at = now() where id = m.id; n := n + 1;
      perform tell_person(m.agent_id, 'Are you home?', 'Press Home in Kivu Daily, so nobody worries', 'home');
      for r in select agent_id from call_center_shifts where status = 'open' and agent_id <> m.agent_id loop
        perform tell_person(r.agent_id, 'Call ' || person_short(m.agent_id) || ': not home yet', coalesce((select phone from moto_people where agent_id = m.agent_id), 'No phone number written') || '. Then press Home or No answer on your home page', 'home');
      end loop;
    elsif m.alarmed_at is null and now() > m.asked_home_at + interval '30 minutes' then
      update moto_rides set alarmed_at = now() where id = m.id; n := n + 1;
      insert into notification_events (rule_key, payload) values ('ride_not_home', jsonb_build_object('ride_id', m.id));
    end if;
  end loop;
  -- A shift nobody works because no moto came.
  for m in select x.* from moto_rides x where x.way = 'in' and x.no_moto_at is not null and x.not_ready_at is null and x.missed_told_at is null and now() between x.at_change + interval '30 minutes' and x.at_change + interval '4 hours'
      and not exists (select 1 from call_center_shifts s where s.status = 'open') loop
    update moto_rides set missed_told_at = now() where id = m.id; n := n + 1;
    insert into notification_events (rule_key, payload) values ('ride_shift_missed', jsonb_build_object('ride_id', m.id));
  end loop;
  return n;
end $$;

create or replace function public.transport_facts(p_what text, p_id uuid default null) returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare m date := (date_trunc('month', kigali_today()) - interval '1 month')::date; e date := date_trunc('month', kigali_today())::date; v_car uuid := (select car_id from transport_settings);
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Only the system reads this'; end if;
  return case p_what
    when 'ride' then (select jsonb_build_object('name', trim(p.full_name), 'phone', x.phone, 'point', x.point, 'slot', r.slot, 'left', kigali_hm(r.at_change), 'at', kigali_hm(r.pickup_at), 'no_answer', r.no_answer_at is not null, 'rider', (select name || ', ' || phone from moto_riders where id = coalesce(r.rider_id, r.missed_rider)), 'home', r.home_at is not null) from moto_rides r join profiles p on p.id = r.agent_id left join moto_people x on x.agent_id = r.agent_id where r.id = p_id)
    when 'request' then (select ride_row(q) from ride_requests q where q.id = p_id)
    when 'list_late' then (select coalesce(jsonb_agg(jsonb_build_object('rider', r.name, 'rides', x.n, 'why', case when l.rider_id is null then 'The list is not sent' when l.body is distinct from moto_list_text(kigali_today() + 1, r.id) then 'The list changed, send it again' else 'The rider has not said yes' end)), '[]') from (select rider_id, count(*) n from moto_rides where (pickup_at at time zone 'Africa/Kigali')::date = kigali_today() + 1 and not alone and rider_id is not null group by 1) x join moto_riders r on r.id = x.rider_id left join moto_lists l on l.day = kigali_today() + 1 and l.rider_id = r.id where l.yes_at is null or l.body is distinct from moto_list_text(kigali_today() + 1, r.id))
      || (select case when count(*) = 0 or not exists (select 1 from moto_riders where active) then '[]'::jsonb else jsonb_build_array(jsonb_build_object('rider', 'Nobody yet', 'rides', count(*), 'why', 'No rider is free')) end from moto_rides where (pickup_at at time zone 'Africa/Kigali')::date = kigali_today() + 1 and not alone and not by_car and rider_id is null)
    when 'month' then (select jsonb_build_object('month', m, 'motos', (select coalesce(sum(x.amount), 0) from moto_weeks w join expenses x on x.id = w.expense_id where x.status = 'paid' and x.spent_on >= m and x.spent_on < e),
        'car_cost', (select coalesce(sum(amount), 0) from expenses where v_car is not null and vehicle_id = v_car and status = 'paid' and spent_on >= m and spent_on < e), 'rides', (select count(*) from moto_rides r where r.day >= m and r.day < e and (r.picked_at is not null or r.arrived_at is not null or r.home_at is not null)),
        'results', (select jsonb_build_object('ok', count(*) filter (where result = 'ok'), 'of', count(*) filter (where result is not null)) from moto_results(m, e - 1)),
        'trips', (select count(*) from ride_requests where means = 'car' and left_at is not null and start_at >= m and start_at < e), 'km', (select coalesce(sum(km_in - km_out), 0) from ride_requests where means = 'car' and start_at >= m and start_at < e),
        'who', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'n', n, 'km', km) order by n desc), '[]') from (select trim(p.full_name) name, count(*) n, coalesce(sum(km_in - km_out), 0) km from ride_requests q join profiles p on p.id = q.by_id where means = 'car' and left_at is not null and start_at >= m and start_at < e group by 1 order by 2 desc limit 10) z))) end;
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure::text sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('transport_holder', 'transport_lead', 'person_short', 'kigali_hm', 'shift_edge', 'rider_ok', 'tell_transport', 'moto_fill', 'moto_sync', 'moto_after_plan', 'moto_list_text', 'my_rides', 'save_my_pickup', 'press_ride', 'can_help_rides', 'rides_now', 'rescue_ride', 'home_check',
      'plan_moto', 'set_travel', 'not_ready', 'send_moto_list', 'rider_says', 'save_rider', 'check_rider', 'stop_rider', 'set_rider_price', 'set_team_car', 'ride_due', 'car_clash', 'free_car', 'ask_ride', 'decide_ride', 'cancel_ride', 'car_km', 'ride_row', 'my_requests', 'moto_week_rows', 'send_moto_week', 'moto_week_paid', 'moto_results', 'transport_board', 'transport_line', 'cc_lines', 'transport_tick', 'transport_facts') loop
    execute 'revoke all on function ' || f.sig || ' from public, anon, authenticated';
    if f.proname in ('transport_tick', 'transport_facts') then execute 'grant execute on function ' || f.sig || ' to service_role';
    elsif f.proname in ('my_rides', 'save_my_pickup', 'press_ride', 'rides_now', 'rescue_ride', 'home_check', 'plan_moto', 'set_travel', 'not_ready', 'send_moto_list', 'rider_says', 'save_rider', 'check_rider', 'stop_rider', 'set_rider_price', 'set_team_car', 'ask_ride', 'decide_ride', 'cancel_ride', 'car_km', 'my_requests', 'send_moto_week', 'moto_week_paid', 'transport_board', 'transport_line') then
      execute 'grant execute on function ' || f.sig || ' to authenticated'; end if;
  end loop;
end $$;

insert into notification_rules (key, label, description, schedule_label, audience, phase, sort_order, area, in_app, email, delivery) values
  ('ride_danger', 'Transport: someone took the car because of a danger', 'An accident or a danger. The car goes at once, without a yes.', 'At once', array['md', 'resp:route_call_center', 'resp:internal_transport'], 4, 680, 'Call Center', true, true, 'instant'),
  ('ride_not_home', 'Transport: an agent is not home and does not answer', 'After a shift that ends at 23:00.', 'At once', array['md', 'resp:route_call_center'], 4, 681, 'Call Center', true, true, 'instant'),
  ('ride_shift_missed', 'Transport: a shift with nobody, because no moto came', 'Nobody is on shift 30 minutes after it should start.', 'At once', array['md', 'resp:route_call_center', 'resp:internal_transport'], 4, 682, 'Call Center', true, true, 'instant'),
  ('ride_list_late', 'Transport: tomorrow''s motos are not ready', 'Which rider has not said yes, or which ride has no rider.', 'Every day at 19:00', array['resp:internal_transport', 'resp:route_call_center'], 4, 683, 'Call Center', true, true, 'instant'),
  ('transport_month', 'Transport: the month in numbers', 'What motos and the team car cost, and who used the car.', 'The 1st of the month at 08:45', array['md', 'resp:route_call_center'], 4, 684, 'Call Center', true, true, 'instant')
on conflict (key) do nothing;
commit;
