/*
# Call Center roles, weekly shift plan, fines rule (MD, 24 Dec 2026)

1. Each agent holds one role on top of the hotline (responsibilities).
2. The Call Center head plans the shifts of the week (Sunday to Saturday).
   Everyone sees the plan; whoever is affected by a change is emailed.
3. A fine is paid the day the driver gets it, with one more day at most.
   After that the officer who takes cars back (Placide) is alerted, by the
   system or earlier by the fines tracker.
*/

-- ============================================================ 1. roles
insert into responsibilities (key, label, description, profile_id) values
  ('social_media', 'Social media', 'Plans, prepares and measures our posts, and answers comments and messages.', '00174462-0562-4c0e-8b98-c78caf28f81b'),
  ('internal_transport', 'Internal transport', 'Staff transport: the team car, the motos that bring each shift in and take it home, and every request for a ride.', '38fe5bf8-8ede-451a-9b9b-95a900e51bd0'),
  ('communications', 'Communications', 'Administration email and WhatsApp, driver alerts, and news to car owners.', '4f26e216-ee1a-4d6e-b8e6-025971e53b71'),
  ('fines_tracker', 'Fines & documentation', 'Checks every car for fines each day, follows them until paid, and keeps company documents in order.', 'e3eb9be6-7552-4017-b97b-fb69a8f4a3e7'),
  ('driver_success', 'Driver success & quality', 'Keeps as many drivers online as possible, where clients are, and follows drivers who want to join or carry our brand.', '9cb80b1d-d11d-4076-acc7-379384781ed3'),
  ('car_recovery', 'Taking cars back', 'Alerted when a driver has not paid a fine in time, to take the car back until it is paid.', '61ac6acd-7614-4429-9817-d3b6ca36be99')
on conflict (key) do update set label = excluded.label, description = excluded.description, profile_id = excluded.profile_id, updated_at = now();

update responsibilities set profile_id = 'a3676c87-e1c7-447e-9cc2-1eb17ceebaab', label = 'Call Center head',
  description = 'Leads the Call Center: plans the shifts, sees everyone''s day in Team today and gets the 17:30 team-day message.', updated_at = now()
where key = 'route_call_center';

update profiles p set responsibility_label = r.label, updated_at = now()
from responsibilities r
where r.profile_id = p.id and r.key in ('route_call_center', 'social_media', 'internal_transport', 'communications', 'fines_tracker', 'driver_success');

create or replace function public.holds_duty(p_key text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from responsibilities where key = p_key and profile_id = auth.uid());
$$;
revoke all on function public.holds_duty(text) from public, anon;
grant execute on function public.holds_duty(text) to authenticated;

-- ============================================================ 2. shift plan
create table if not exists public.call_center_rota_weeks (
  week_start date primary key check (extract(dow from week_start) = 0),
  version int not null default 0,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
create table if not exists public.call_center_rota (
  id uuid primary key default gen_random_uuid(),
  week_start date not null references public.call_center_rota_weeks(week_start) on delete cascade,
  day date not null check (day between week_start and week_start + 6),
  slot text not null check (slot in ('morning', 'afternoon', 'night')),
  agent_id uuid not null references public.profiles(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (day, slot, agent_id)
);
create index if not exists call_center_rota_week_idx on public.call_center_rota (week_start);
create index if not exists call_center_rota_agent_idx on public.call_center_rota (agent_id, day);

alter table public.call_center_rota_weeks enable row level security;
alter table public.call_center_rota enable row level security;
do $$
declare t text;
begin
  foreach t in array array['call_center_rota_weeks', 'call_center_rota'] loop
    execute format('drop policy if exists login_code_required on public.%I', t);
    execute format('create policy login_code_required on public.%I as restrictive for all to authenticated using ((select login_ok())) with check ((select login_ok()))', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select current_department_slug()) = ''call_center'' or (select is_managing_director()))', t || '_select', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- Saves a whole week. Only what changed is written, and each person whose
-- shifts changed from today on gets one message. p_version is the version the
-- planner opened: if someone else saved since, nothing is written.
create or replace function public.save_call_center_rota(p_week date, p_version int, p_entries jsonb)
returns int language plpgsql security definer set search_path to 'public' as $$
declare
  v_today date := (now() at time zone 'Africa/Kigali')::date;
  v_version int;
  v_agent uuid;
  v_added jsonb;
  v_removed jsonb;
begin
  if not (login_ok() and (is_managing_director() or holds_duty('route_call_center'))) then
    raise exception 'Only the Call Center head and Administration plan the shifts';
  end if;
  if p_week is null or extract(dow from p_week) <> 0 then raise exception 'A week starts on Sunday'; end if;
  if jsonb_typeof(p_entries) is distinct from 'array' then raise exception 'No shifts were sent'; end if;

  create temporary table if not exists _rota_new (day date, slot text, agent_id uuid) on commit drop;
  truncate _rota_new;
  insert into _rota_new select distinct (e->>'day')::date, e->>'slot', (e->>'agent_id')::uuid from jsonb_array_elements(p_entries) e;
  if exists (select 1 from _rota_new where day is null or agent_id is null or slot is null
             or day not between p_week and p_week + 6 or slot not in ('morning', 'afternoon', 'night')) then
    raise exception 'One of the shifts is not valid for this week';
  end if;

  insert into call_center_rota_weeks (week_start) values (p_week) on conflict do nothing;
  select version into v_version from call_center_rota_weeks where week_start = p_week for update;
  if v_version <> p_version then raise exception 'Someone else changed this week. Open it again to see their changes first.'; end if;

  -- People who left keep their old shifts, but cannot be given new ones.
  if exists (select 1 from _rota_new n
             where not exists (select 1 from call_center_rota r where r.day = n.day and r.slot = n.slot and r.agent_id = n.agent_id)
               and not exists (select 1 from profiles p join departments d on d.id = p.department_id
                               where p.id = n.agent_id and p.is_active and d.slug = 'call_center')) then
    raise exception 'Only active Call Center agents can be given a shift';
  end if;

  for v_agent in
    select agent_id from _rota_new union select agent_id from call_center_rota where week_start = p_week
  loop
    select coalesce(jsonb_agg(jsonb_build_object('day', n.day, 'slot', n.slot) order by n.day, n.slot), '[]') into v_added
      from _rota_new n where n.agent_id = v_agent and n.day >= v_today
       and not exists (select 1 from call_center_rota r where r.day = n.day and r.slot = n.slot and r.agent_id = n.agent_id);
    select coalesce(jsonb_agg(jsonb_build_object('day', r.day, 'slot', r.slot) order by r.day, r.slot), '[]') into v_removed
      from call_center_rota r where r.agent_id = v_agent and r.week_start = p_week and r.day >= v_today
       and not exists (select 1 from _rota_new n where n.day = r.day and n.slot = r.slot and n.agent_id = r.agent_id);
    if v_added <> '[]' or v_removed <> '[]' then
      insert into notification_events (rule_key, payload) values ('rota_changed',
        jsonb_build_object('recipient_id', v_agent, 'week', p_week, 'added', v_added, 'removed', v_removed));
    end if;
  end loop;

  delete from call_center_rota r where r.week_start = p_week
    and not exists (select 1 from _rota_new n where n.day = r.day and n.slot = r.slot and n.agent_id = r.agent_id);
  insert into call_center_rota (week_start, day, slot, agent_id, created_by)
    select p_week, day, slot, agent_id, auth.uid() from _rota_new
    on conflict (day, slot, agent_id) do nothing;
  update call_center_rota_weeks set version = version + 1, updated_by = auth.uid(), updated_at = now() where week_start = p_week
    returning version into v_version;
  return v_version;
end $$;
revoke all on function public.save_call_center_rota(date, int, jsonb) from public, anon;
grant execute on function public.save_call_center_rota(date, int, jsonb) to authenticated;

-- ============================================================ 3. fines
-- The fines tracker records fines and proof of payment. Administration still
-- confirms both, and only Recovery can delete them.
create or replace function public.fines_staff() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select recovery_staff() or holds_duty('fines_tracker');
$$;
revoke all on function public.fines_staff() from public, anon;
grant execute on function public.fines_staff() to authenticated;

drop policy if exists driver_fines_insert on public.driver_fines;
create policy driver_fines_insert on public.driver_fines for insert to authenticated with check ((select fines_staff()));
drop policy if exists driver_fines_update on public.driver_fines;
create policy driver_fines_update on public.driver_fines for update to authenticated using ((select fines_staff())) with check ((select fines_staff()));
drop policy if exists driver_fine_payments_insert on public.driver_fine_payments;
create policy driver_fine_payments_insert on public.driver_fine_payments for insert to authenticated with check ((select fines_staff()));

-- Last day to pay: the day after the driver got the fine. A fine found late
-- counts from the day it was recorded, so nobody loses a car without notice.
create or replace function public.fine_due_on(p_fine_date date, p_created_at timestamptz) returns date
language sql immutable as $$
  select greatest(p_fine_date, (p_created_at at time zone 'Africa/Kigali')::date) + 1;
$$;

create table if not exists public.fine_alerts (
  id uuid primary key default gen_random_uuid(),
  fine_id uuid not null references public.driver_fines(id) on delete cascade,
  source text not null check (source in ('system', 'person')),
  note text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  outcome text check (outcome in ('car_taken', 'paid', 'agreed')),
  outcome_note text,
  closed_by uuid references public.profiles(id) on delete set null,
  closed_at timestamptz,
  check ((closed_at is null) = (outcome is null))
);
create unique index if not exists fine_alerts_one_open on public.fine_alerts (fine_id) where closed_at is null;
alter table public.fine_alerts enable row level security;
drop policy if exists login_code_required on public.fine_alerts;
create policy login_code_required on public.fine_alerts as restrictive for all to authenticated using ((select login_ok())) with check ((select login_ok()));
drop policy if exists fine_alerts_select on public.fine_alerts;
create policy fine_alerts_select on public.fine_alerts for select to authenticated using ((select driver_money_viewer()));
revoke all on public.fine_alerts from anon;

create or replace function public.fine_left(p_fine uuid) returns numeric
language sql stable security definer set search_path to 'public' as $$
  select greatest(f.amount - coalesce((select sum(p.amount) from driver_fine_payments p where p.fine_id = f.id), 0), 0)
  from driver_fines f where f.id = p_fine;
$$;
revoke all on function public.fine_left(uuid) from public, anon, authenticated;

create or replace function public.alert_unpaid_fine(p_fine uuid, p_note text default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid; f driver_fines;
begin
  if not (login_ok() and fines_staff()) then raise exception 'Only the fines tracker and Recovery can send this alert'; end if;
  select * into f from driver_fines where id = p_fine;
  if not found or f.driver_id is null or f.charged_to = 'company' or f.kind <> 'fine' then raise exception 'This alert is only for a fine a driver must pay'; end if;
  if fine_left(p_fine) <= 0 then raise exception 'This fine is already paid'; end if;
  insert into fine_alerts (fine_id, source, note, created_by) values (p_fine, 'person', nullif(trim(p_note), ''), auth.uid())
    on conflict (fine_id) where closed_at is null do nothing returning id into v_id;
  if v_id is null then raise exception 'An alert is already open for this fine'; end if;
  insert into notification_events (rule_key, payload) values ('fine_unpaid_alert', jsonb_build_object('alert_id', v_id));
  return v_id;
end $$;
revoke all on function public.alert_unpaid_fine(uuid, text) from public, anon;
grant execute on function public.alert_unpaid_fine(uuid, text) to authenticated;

create or replace function public.close_fine_alert(p_alert uuid, p_outcome text, p_note text default null)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not (login_ok() and (recovery_staff() or holds_duty('car_recovery'))) then raise exception 'Only Recovery can answer this alert'; end if;
  if p_outcome is null or p_outcome not in ('car_taken', 'agreed') then raise exception 'Say what happened'; end if;
  if p_outcome = 'agreed' and nullif(trim(p_note), '') is null then raise exception 'Write what was agreed'; end if;
  update fine_alerts set outcome = p_outcome, outcome_note = nullif(trim(p_note), ''), closed_by = auth.uid(), closed_at = now()
    where id = p_alert and closed_at is null;
  if not found then raise exception 'This alert is already closed'; end if;
  insert into notification_events (rule_key, payload) values ('fine_alert_answered', jsonb_build_object('alert_id', p_alert, 'actor_id', auth.uid()));
end $$;
revoke all on function public.close_fine_alert(uuid, text, text) from public, anon;
grant execute on function public.close_fine_alert(uuid, text, text) to authenticated;

-- Called by notifications-run. From 08:00: one alert per fine past its last
-- day. Alerts whose fine has been paid close by themselves, at any hour.
create or replace function public.flag_unpaid_fines() returns int
language plpgsql security definer set search_path to 'public' as $$
declare
  v_now timestamp := now() at time zone 'Africa/Kigali';
  v_count int := 0;
  v_id uuid;
  f record;
begin
  update fine_alerts set outcome = 'paid', closed_at = now() where closed_at is null and fine_left(fine_id) <= 0;
  if v_now::time < '08:00' then return 0; end if;
  for f in
    select d.id from driver_fines d
    where d.kind = 'fine' and d.driver_id is not null and coalesce(d.charged_to, 'driver') <> 'company'
      and fine_due_on(d.fine_date, d.created_at) < v_now::date
      and fine_left(d.id) > 0
      and not exists (select 1 from fine_alerts a where a.fine_id = d.id)
  loop
    insert into fine_alerts (fine_id, source) values (f.id, 'system') on conflict (fine_id) where closed_at is null do nothing returning id into v_id;
    if v_id is not null then
      insert into notification_events (rule_key, payload) values ('fine_unpaid_alert', jsonb_build_object('alert_id', v_id));
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end $$;
revoke all on function public.flag_unpaid_fines() from public, anon, authenticated;
grant execute on function public.flag_unpaid_fines() to service_role;

-- ============================================================ 4. messages
insert into notification_rules (key, label, description, schedule_label, audience, phase, sort_order, area, in_app, email, delivery) values
  ('rota_changed', 'Your shifts changed', 'Sent to each Call Center agent whose planned shifts changed, with their week.', 'When it happens', array['actor'], 4, 645, 'Call Center tickets', true, true, 'instant'),
  ('fine_unpaid_alert', 'Fine not paid in time', 'A driver did not pay a fine by the day after getting it: take the car back until it is paid.', 'When it happens', array['resp:car_recovery', 'resp:fines_tracker'], 4, 646, 'Fleet & operations', true, true, 'instant'),
  ('fine_alert_answered', 'Fine alert answered', 'What was done after a fine alert: car taken back, or an agreement.', 'When it happens', array['resp:fines_tracker'], 4, 647, 'Fleet & operations', true, false, 'instant')
on conflict (key) do nothing;

-- ============================================================ 5. the timetable in use
-- "Kivu Ride Weekly Shift Timetable" given by the MD on 24 Dec 2026, for this
-- week and the next (S1 morning, S2 afternoon, S3 night). Entered quietly: it
-- is the plan the agents already follow, so nobody is emailed.
do $$
declare
  w date;
  r record;
  a record;
begin
  foreach w in array array['2026-12-20'::date, '2026-12-27'::date] loop
    if exists (select 1 from call_center_rota_weeks where week_start = w) then continue; end if;
    insert into call_center_rota_weeks (week_start, version) values (w, 1);
    -- One letter a day, Sunday first: 1 morning, 2 afternoon, 3 night, - rest.
    for r in select * from (values
      ('00174462-0562-4c0e-8b98-c78caf28f81b'::uuid, '113211-'),  -- Benitha
      ('4f26e216-ee1a-4d6e-b8e6-025971e53b71'::uuid, '2322-21'),  -- Simbi
      ('9cb80b1d-d11d-4076-acc7-379384781ed3'::uuid, '121-232'),  -- Joella
      ('a3676c87-e1c7-447e-9cc2-1eb17ceebaab'::uuid, '-221111'),  -- Angel
      ('e3eb9be6-7552-4017-b97b-fb69a8f4a3e7'::uuid, '3-11233'),  -- Joseph
      ('38fe5bf8-8ede-451a-9b9b-95a900e51bd0'::uuid, '21-3322')   -- Renette
    ) v(agent, code) loop
      for a in select n - 1 as offs, substr(r.code, n, 1) as c from generate_series(1, 7) n loop
        if a.c <> '-' then
          insert into call_center_rota (week_start, day, slot, agent_id)
          values (w, w + a.offs, case a.c when '1' then 'morning' when '2' then 'afternoon' else 'night' end, r.agent);
        end if;
      end loop;
    end loop;
  end loop;
end $$;
