/*
# Driver success (MD, 27 Dec 2026)

1. Every day in the record: was the driver allowed to drive, hours online,
   offers, trips, trips lost after a yes, money from the app.
2. On a working day, the person in charge of driver success gets at most five
   drivers to call, with the first step that fails: online, says yes,
   finishes, earns. A driver kept off for payment is not on the list.
3. After a call: the reason, what was agreed and the date. The date checks itself.
4. A reason that comes back goes to one person, who answers in a day.
5. A trip cancelled after a driver said yes: the agent on shift calls the client.
6. People who apply get a first call. New drivers get four calls in 14 days.
7. The half-from-the-app rule starts on Sunday 10 January 2027.
Undo: supabase/undo/driver_success.sql
*/
begin;

-- ============================================================ tables
create table if not exists public.success_settings (
  one boolean primary key default true check (one), score_from date not null default date '2027-01-17' check (extract(dow from score_from) = 0),
  started_at timestamptz not null default now()
);
insert into public.success_settings (one) values (true) on conflict do nothing;

create table if not exists public.driver_day_log (
  day date not null, driver_id uuid not null references public.drivers(id) on delete cascade, plate text,
  online_min int not null default 0, excused text, offered int not null default 0, accepted int not null default 0, trips int not null default 0, lost int not null default 0,
  fares numeric not null default 0, target numeric, checks int not null default 0, free_checks int not null default 0, updated_at timestamptz not null default now(),
  primary key (day, driver_id)
);
create table if not exists public.success_items (
  day date not null, kind text not null check (kind in ('driver', 'new', 'applicant', 'device')), ref uuid not null, step text, facts jsonb not null default '{}', tries int not null default 0,
  done_at timestamptz, done_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now(), primary key (day, kind, ref)
);
-- The days the list was made for, so a working day has one list.
create table if not exists public.success_days (day date primary key, task_id uuid references public.tasks(id) on delete set null, made_at timestamptz not null default now());
create table if not exists public.driver_talks (
  id uuid primary key default gen_random_uuid(), driver_id uuid not null references public.drivers(id) on delete cascade, day date not null default (now() at time zone 'Africa/Kigali')::date,
  step text not null check (step in ('online', 'yes', 'finish', 'earn', 'new', 'rule', 'other')), result text not null check (result in ('reached', 'no_answer')), reason text, agreed text, check_on date, mark int check (mark in (1, 3, 7, 14)),
  kept boolean, checked_at timestamptz, by_id uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now()
);
create index if not exists driver_talks_driver on public.driver_talks (driver_id, created_at desc);
create table if not exists public.driver_problems (
  id uuid primary key default gen_random_uuid(), driver_id uuid not null references public.drivers(id) on delete cascade, reason text not null, note text, duty text not null, source text not null default 'person' check (source in ('person', 'repeat')),
  state text not null default 'open' check (state in ('open', 'date', 'solved', 'no')), due_at timestamptz not null, answer text, answered_by uuid references public.profiles(id) on delete set null, answered_at timestamptz, late_told_at timestamptz,
  task_id uuid references public.tasks(id) on delete set null, opened_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now()
);
create unique index if not exists driver_problems_one on public.driver_problems (driver_id, reason) where state in ('open', 'date');
create table if not exists public.trip_losses (
  trip_id bigint primary key references public.platform_trips(id) on delete cascade, reason text not null check (reason in ('too_far', 'more_money', 'client_changed', 'client_absent', 'car_problem', 'no_answer', 'other')),
  client text not null check (client in ('sent', 'no', 'no_answer')), note text, by_id uuid references public.profiles(id) on delete set null, at timestamptz not null default now()
);
create table if not exists public.applicant_checks (
  application_id uuid primary key references public.driver_applications(id) on delete cascade, verdict text check (verdict in ('good', 'no')), why text, can_start date, wish text, tries int not null default 0,
  by_id uuid references public.profiles(id) on delete set null, at timestamptz not null default now()
);
create table if not exists public.driver_week_messages (
  week_start date not null check (extract(dow from week_start) = 0), driver_id uuid not null references public.drivers(id) on delete cascade, body text not null, sent_by uuid references public.profiles(id) on delete set null, sent_at timestamptz not null default now(), primary key (week_start, driver_id)
);

do $$
declare t text;
begin
  foreach t in array array['success_settings', 'driver_day_log', 'success_items', 'success_days', 'driver_talks', 'driver_problems', 'trip_losses', 'applicant_checks', 'driver_week_messages'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('drop policy if exists login_code_required on public.%I', t);
    execute format('create policy login_code_required on public.%I as restrictive for all to authenticated using ((select login_ok())) with check ((select login_ok()))', t);
  end loop;
end $$;

-- Someone who left us: said once, corrected the same day.
alter table public.driver_offline_reasons drop constraint if exists driver_offline_reasons_reason_check;
alter table public.driver_offline_reasons add constraint driver_offline_reasons_reason_check check (reason in ('garage', 'sick', 'day_off', 'phone', 'accident', 'payment', 'left', 'other'));

-- ============================================================ who
create or replace function public.success_holder() returns uuid language sql stable security definer set search_path to 'public' as $$ select profile_id from responsibilities where key = 'driver_success' $$;
create or replace function public.success_lead() returns boolean language sql stable security definer set search_path to 'public' as $$ select login_ok() and (is_managing_director() or is_cc_head() or holds_duty('driver_success')) $$;
create or replace function public.success_viewer() returns boolean language sql stable security definer set search_path to 'public' as $$ select success_lead() or (login_ok() and holds_duty('car_recovery')) $$;
-- A day with driver calls: the person works, and not at night. Without a plan for the day, every day counts.
create or replace function public.success_works(p_day date) returns boolean language sql stable security definer set search_path to 'public' as $$
  select not exists (select 1 from call_center_rota where day = p_day) or exists (select 1 from call_center_rota where day = p_day and agent_id = success_holder() and slot in ('morning', 'afternoon'))
$$;
-- Kept off the road now because of payment.
create or replace function public.driver_kept_off(p uuid) returns boolean language sql stable security definer set search_path to 'public' as $$ select coalesce(bool_or(blocked is not null), false) from driver_shift_roster where driver_id = p $$;

-- ============================================================ 1. the record of each day
-- Minutes online between two moments, on any of the driver's accounts. Same rule as the website: before the first change we know, the opposite of it.
create or replace function public.driver_online_min(p_driver uuid, p_from timestamptz, p_to timestamptz) returns int language sql stable security definer set search_path to 'public' as $$
  with ids as (select platform_driver_id pid, is_online from platform_driver_status where kivu_driver_id = p_driver),
  ev as (
    select i.pid, p_from at, coalesce((select l.is_online from driver_online_log l where l.platform_driver_id = i.pid and l.at <= p_from order by l.at desc limit 1),
        (select not l.is_online from driver_online_log l where l.platform_driver_id = i.pid and l.at > p_from order by l.at limit 1), i.is_online, false) on_ from ids i
    union all select l.platform_driver_id, l.at, l.is_online from driver_online_log l join ids i on i.pid = l.platform_driver_id where l.at > p_from and l.at < least(p_to, now())),
  seg as (select on_, tstzrange(at, greatest(at, lead(at, 1, greatest(p_from, least(p_to, now()))) over (partition by pid order by at))) r from ev),
  joined as (select unnest(range_agg(r)) r from seg where on_ and not isempty(r))
  select coalesce(round(sum(extract(epoch from upper(r) - lower(r))) / 60), 0)::int from joined
$$;

create or replace function public.success_log(p_day date) returns void language sql security definer set search_path to 'public' as $$
  insert into driver_day_log as g (day, driver_id, plate, online_min, excused, offered, accepted, trips, lost, fares, target, checks, free_checks)
  select p_day, d.id, v.plate_number, driver_online_min(d.id, p_day::timestamp at time zone 'Africa/Kigali', (p_day + 1)::timestamp at time zone 'Africa/Kigali'),
      coalesce(a.excused, case when exists (select 1 from driver_pauses p where p.driver_id = d.id and p.approval_status = 'approved' and p.start_date <= p_day and coalesce(p.end_date, p_day) >= p_day) then 'Approved day off' end),
      coalesce(a.offered, 0), coalesce(a.accepted, 0), coalesce(a.trips, 0),
      (select count(*) from platform_trips t where t.kivu_driver_id = d.id and t.status = 'cancelled' and t.accepted_at is not null and t.dispatch_method is distinct from 'driver_initiated' and (t.created_at at time zone 'Africa/Kigali')::date = p_day),
      coalesce(a.fares, 0), a.target, case when p_day = kigali_today() and k.seen then 1 else 0 end, case when p_day = kigali_today() and k.seen and not k.off then 1 else 0 end
    from drivers d join vehicles v on v.id = d.vehicle_id
    left join lateral (select * from driver_app_days(p_day, p_day) x where x.driver_id = d.id order by x.fares desc limit 1) a on true
    left join lateral (select count(*) > 0 seen, coalesce(bool_or(blocked is not null), false) off from driver_shift_roster r where r.driver_id = d.id) k on true
   where d.contract_status = 'active' and coalesce(d.start_date, p_day) <= p_day
  on conflict (day, driver_id) do update set plate = excluded.plate, online_min = excluded.online_min, excused = excluded.excused, offered = excluded.offered, accepted = excluded.accepted, trips = excluded.trips, lost = excluded.lost,
      fares = excluded.fares, target = excluded.target, checks = g.checks + excluded.checks, free_checks = g.free_checks + excluded.free_checks, updated_at = now()
$$;
-- Null: nobody looked that day.
create or replace function public.may_drive(g public.driver_day_log) returns boolean language sql immutable as $$ select case when g.checks > 0 then g.free_checks * 2 > g.checks end $$;

-- The first step that fails for each driver, from the days that are finished.
create or replace function public.success_steps() returns table (driver_id uuid, step text, facts jsonb) language sql stable security definer set search_path to 'public' as $$
  with y as (select * from driver_day_log where day = kigali_today() - 1),
  w as (select g.driver_id, sum(offered) filter (where day >= kigali_today() - 3) off3, sum(accepted) filter (where day >= kigali_today() - 3) acc3, sum(lost) lost7, sum(trips) trips7, sum(fares) fares7,
      count(*) filter (where online_min < 480 and excused is null and may_drive(g) is not false) low7, count(*) n7 from driver_day_log g where day between kigali_today() - 7 and kigali_today() - 1 group by 1)
  select y.driver_id, s.step, jsonb_build_object('online', y.online_min, 'offered', w.off3, 'accepted', w.acc3, 'lost', w.lost7, 'trips', w.trips7, 'fares', w.fares7, 'low_days', w.low7, 'days', w.n7, 'flag', f.id)
    from y join w on w.driver_id = y.driver_id join drivers d on d.id = y.driver_id and d.contract_status = 'active' and d.vehicle_id is not null
    left join lateral (select id from driver_flags f where f.driver_id = y.driver_id and f.kind = 'app_money' and f.step = 'help' and f.plan_until is null limit 1) f on true
    cross join lateral (select case when driver_kept_off(y.driver_id) then 'pay' when y.excused is null and may_drive(y) is not false and y.online_min < 480 then 'online'
        when w.off3 >= 5 and w.acc3 * 10 < w.off3 then 'yes' when w.lost7 >= 2 then 'finish' when f.id is not null then 'earn' end step) s
   where s.step is not null
$$;

-- ============================================================ 4. a problem goes to one person
create or replace function public.open_driver_problem(p_driver uuid, p_reason text, p_note text, p_source text) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_duty text := case when p_reason = 'phone' then 'route_it' else 'car_recovery' end; v_to uuid; v_id uuid; v_task uuid; v_name text := (select trim(full_name) from drivers where id = p_driver); v_title text;
  v_words text := case p_reason when 'phone' then 'phone or app problem' when 'payment' then 'payment' when 'garage' then 'the car is in the garage' when 'accident' then 'accident' when 'sick' then 'sick, write the days off' when 'day_off' then 'day off, write it' when 'left' then 'not our driver any more, correct the list' end;
begin
  if v_words is null then return null; end if;
  select id into v_id from driver_problems where driver_id = p_driver and reason = p_reason and state in ('open', 'date');
  if v_id is not null then return v_id; end if;
  select profile_id into v_to from responsibilities where key = v_duty;
  v_title := v_name || ': ' || v_words;
  if v_to is not null then
    insert into tasks (user_id, title, description, date, assigned_by, priority, link_path, link_label)
      values (v_to, v_title, nullif(trim(coalesce(p_note, '')), ''), kigali_today(), coalesce(auth.uid(), success_holder()), 'high', '/driver-problems', 'Answer') returning id into v_task;
  end if;
  insert into driver_problems (driver_id, reason, note, duty, source, due_at, task_id, opened_by) values (p_driver, p_reason, nullif(left(trim(p_note), 500), ''), v_duty, p_source, now() + case when p_reason = 'accident' then interval '2 hours' else interval '1 day' end, v_task, auth.uid()) returning id into v_id;
  perform tell_person(v_to, v_title, coalesce(nullif(trim(p_note), ''), 'Answer in one day'), 'driver_problems');
  if p_reason = 'accident' then insert into notification_events (rule_key, payload) values ('success_accident', jsonb_build_object('problem_id', v_id)); end if;
  return v_id;
end $$;

create or replace function public.answer_driver_problem(p_id uuid, p_state text, p_note text, p_until date default null) returns void language plpgsql security definer set search_path to 'public' as $$
declare x driver_problems;
begin
  select * into x from driver_problems where id = p_id for update;
  if x.id is null or not login_ok() or not (is_managing_director() or holds_duty(x.duty)) then raise exception 'This one is not yours to answer'; end if;
  if x.state not in ('open', 'date') then raise exception 'This one is already answered'; end if;
  if p_state is null or p_state not in ('date', 'solved', 'no') then raise exception 'Choose the answer'; end if;
  if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Write what you did, or what is needed'; end if;
  if p_state = 'date' and (p_until is null or p_until < kigali_today() or p_until > kigali_today() + 21) then raise exception 'Choose a date in the next three weeks'; end if;
  update driver_problems set state = p_state, answer = left(trim(p_note), 500), answered_by = auth.uid(), answered_at = now(), late_told_at = null,
      due_at = case when p_state = 'date' then (p_until + time '20:00') at time zone 'Africa/Kigali' else due_at end where id = p_id;
  if p_state <> 'date' and x.task_id is not null then update tasks set completed = true, completed_at = now() where id = x.task_id and not completed; end if;
  perform tell_person(success_holder(), (select trim(full_name) from drivers where id = x.driver_id) || case p_state when 'solved' then ': solved' when 'date' then ': solved on ' || to_char(p_until, 'DD Mon') else ': not possible' end, trim(p_note), 'driver_success');
end $$;

create or replace function public.problem_rows(p_mine boolean) returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'driver', trim(d.full_name), 'phone', d.phone, 'plate', v.plate_number, 'reason', x.reason, 'note', x.note, 'state', x.state, 'source', x.source, 'answer', x.answer, 'due', x.due_at, 'at', x.created_at, 'answered_at', x.answered_at,
      'who', person_short((select profile_id from responsibilities where key = x.duty)), 'mine', holds_duty(x.duty) or is_managing_director()) order by (x.state in ('open', 'date')) desc, x.due_at), '[]')
    from driver_problems x join drivers d on d.id = x.driver_id left join vehicles v on v.id = d.vehicle_id
   where (x.state in ('open', 'date') or x.answered_at > now() - interval '3 days') and (not p_mine or holds_duty(x.duty) or is_managing_director())
$$;
create or replace function public.my_driver_problems() returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not login_ok() then raise exception 'Sign in first'; end if;
  return problem_rows(true);
end $$;

-- ============================================================ 3. the calls
create or replace function public.save_driver_talk(p jsonb) returns void language plpgsql security definer set search_path to 'public' as $$
declare v_driver uuid := (p->>'driver')::uuid; v_step text := p->>'step'; v_reached boolean := coalesce(p->>'result', '') = 'reached'; v_reason text := nullif(p->>'reason', ''); v_agreed text := nullif(left(trim(p->>'agreed'), 500), '');
  v_on date := nullif(p->>'check_on', '')::date; v_today date := kigali_today(); v_flag uuid; v_kind text := case when p->>'step' = 'new' then 'new' else 'driver' end;
begin
  if not success_lead() then raise exception 'The person in charge of driver success makes these calls'; end if;
  if not exists (select 1 from drivers where id = v_driver and contract_status = 'active') then raise exception 'This driver is not with us now'; end if;
  if v_step is null or v_step not in ('online', 'yes', 'finish', 'earn', 'new', 'rule', 'other') then raise exception 'Choose what the call is about'; end if;
  if not v_reached then
    insert into driver_talks (driver_id, step, result, mark, by_id) values (v_driver, v_step, 'no_answer', nullif(p->>'mark', '')::int, auth.uid());
    -- Two tries in a day count as a call.
    update success_items set tries = tries + 1, done_at = case when tries + 1 >= 2 then coalesce(done_at, now()) end, done_by = case when tries + 1 >= 2 then auth.uid() end where day = v_today and kind = v_kind and ref = v_driver and done_at is null;
    return;
  end if;
  if v_step in ('online', 'yes', 'finish', 'earn') then
    if v_reason is null or v_reason not in ('phone', 'payment', 'garage', 'sick', 'day_off', 'accident', 'left', 'no_app', 'not_heard', 'far', 'price', 'client', 'few_trips', 'other') then raise exception 'Choose the reason'; end if;
    if coalesce(length(v_agreed), 0) < 5 then raise exception 'Write what you agreed with the driver'; end if;
    if v_on is null or v_on <= v_today or v_on > v_today + 14 then raise exception 'Choose the day to look again, in the next two weeks'; end if;
  elsif v_step <> 'rule' and coalesce(length(v_agreed), 0) < 5 then raise exception 'Write what the driver said'; end if;
  insert into driver_talks (driver_id, step, result, reason, agreed, check_on, mark, by_id) values (v_driver, v_step, 'reached', v_reason, v_agreed, case when v_step in ('online', 'yes', 'finish', 'earn') then v_on end, nullif(p->>'mark', '')::int, auth.uid());
  update success_items set done_at = coalesce(done_at, now()), done_by = coalesce(done_by, auth.uid()) where day = v_today and kind = v_kind and ref = v_driver;
  if v_step = 'earn' then
    select id into v_flag from driver_flags where driver_id = v_driver and kind = 'app_money' and step = 'help' limit 1;
    if v_flag is not null then perform move_driver_flag(v_flag, 'plan', v_agreed, v_on); end if;
  end if;
  if coalesce((p->>'send')::boolean, false) or v_reason in ('accident', 'left') then perform open_driver_problem(v_driver, v_reason, v_agreed, 'person'); end if;
end $$;

-- ============================================================ 5. trips cancelled after a yes
create or replace function public.lost_trips() returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not (login_ok() and (is_managing_director() or coalesce(current_department_slug() = 'call_center', false))) then raise exception 'The Call Center follows these trips'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'at', coalesce(t.cancelled_at, t.created_at), 'yes_at', t.accepted_at, 'client', t.rider_name, 'client_phone', t.rider_phone, 'from', t.pickup_address, 'to', t.destination_address,
      'driver', t.driver_name, 'driver_phone', t.driver_phone, 'plate', t.vehicle_plate, 'ours', t.kivu_driver_id is not null) order by coalesce(t.cancelled_at, t.created_at) desc), '[]')
    from platform_trips t where t.status = 'cancelled' and t.accepted_at is not null and t.dispatch_method is distinct from 'driver_initiated' and t.created_at > greatest(now() - interval '24 hours', (select started_at from success_settings))
     and not exists (select 1 from trip_losses l where l.trip_id = t.id)
     -- The client already asked again: nobody needs to call.
     and not exists (select 1 from platform_trips n where n.rider_phone = t.rider_phone and n.created_at > t.created_at and n.created_at < t.created_at + interval '3 hours'));
end $$;
create or replace function public.save_trip_loss(p_trip bigint, p_reason text, p_client text, p_note text) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not (login_ok() and (is_managing_director() or coalesce(current_department_slug() = 'call_center', false))) then raise exception 'The Call Center follows these trips'; end if;
  if not exists (select 1 from platform_trips where id = p_trip and status = 'cancelled' and accepted_at is not null) then raise exception 'This trip was not cancelled after a yes'; end if;
  if p_reason is null or p_reason not in ('too_far', 'more_money', 'client_changed', 'client_absent', 'car_problem', 'no_answer', 'other') then raise exception 'Choose why it was cancelled'; end if;
  if p_client is null or p_client not in ('sent', 'no', 'no_answer') then raise exception 'Choose what the client said'; end if;
  if p_reason = 'other' and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Write what happened'; end if;
  insert into trip_losses (trip_id, reason, client, note, by_id) values (p_trip, p_reason, p_client, nullif(left(trim(p_note), 500), ''), auth.uid())
    on conflict (trip_id) do nothing;
  if not found then raise exception 'A colleague already called about this trip'; end if;
end $$;

-- ============================================================ 6. people who apply
create or replace function public.save_applicant_call(p jsonb) returns void language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid := (p->>'id')::uuid; v_verdict text := nullif(p->>'verdict', ''); v_why text := nullif(left(trim(p->>'why'), 500), ''); v_name text; v_reached boolean := coalesce(p->>'result', '') = 'reached';
begin
  if not success_lead() then raise exception 'The person in charge of driver success makes these calls'; end if;
  select trim(full_name) into v_name from driver_applications where id = v_id and status in ('new', 'reviewing', 'missing', 'accepted');
  if v_name is null then raise exception 'This application is already closed'; end if;
  if v_reached and (v_verdict is null or v_verdict not in ('good', 'no')) then raise exception 'Say good or not good'; end if;
  if v_reached and coalesce(length(v_why), 0) < 5 then raise exception 'Write why'; end if;
  insert into applicant_checks as c (application_id, verdict, why, can_start, wish, tries, by_id) values (v_id, case when v_reached then v_verdict end, v_why, nullif(p->>'can_start', '')::date, nullif(left(trim(p->>'wish'), 200), ''), 1, auth.uid())
    on conflict (application_id) do update set verdict = coalesce(excluded.verdict, c.verdict), why = coalesce(excluded.why, c.why), can_start = coalesce(excluded.can_start, c.can_start), wish = coalesce(excluded.wish, c.wish), tries = c.tries + 1, by_id = auth.uid(), at = now();
  update success_items set tries = tries + 1, done_at = case when v_reached or tries + 1 >= 2 then now() end, done_by = case when v_reached or tries + 1 >= 2 then auth.uid() end where day = kigali_today() and kind = 'applicant' and ref = v_id and done_at is null;
  if v_reached and v_verdict = 'good' then perform tell_person((select profile_id from responsibilities where key = 'car_recovery'), v_name || ' is ready for a car', v_why, 'applications'); end if;
end $$;

create or replace function public.applicant_rows() returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', trim(a.full_name), 'phone', a.phone, 'at', a.submitted_at, 'years', a.years_driving, 'district', a.district, 'apps', a.other_apps, 'licence_ends', a.licence_expiry, 'status', a.status,
      'verdict', c.verdict, 'why', c.why, 'can_start', c.can_start, 'wish', c.wish, 'tries', coalesce(c.tries, 0)) order by (c.verdict is not null), a.submitted_at), '[]')
    from driver_applications a left join applicant_checks c on c.application_id = a.id where a.status in ('new', 'reviewing', 'missing', 'accepted')
$$;

-- Money for a device or branding is recorded by whoever records money, not by the person who calls.
do $$ begin if to_regprocedure('public.update_branding_signup_all(uuid, text, text, date, numeric, text, date)') is null then
  alter function public.update_branding_signup(uuid, text, text, date, numeric, text, date) rename to update_branding_signup_all; end if; end $$;
create or replace function public.update_branding_signup(p_id uuid, p_action text, p_note text default null, p_appointment date default null, p_amount numeric default null, p_account text default null, p_date date default null)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not login_ok() then raise exception 'Sign in first'; end if;
  if (p_action = 'paid' or (p_action = 'completed' and exists (select 1 from branding_signups where id = p_id and status in ('agreed', 'contacted')))) and not (fleet_money_staff() or coalesce(current_department_slug() = 'fleet', false)) then
    raise exception 'The person who records money writes the payment first'; end if;
  perform update_branding_signup_all(p_id, p_action, p_note, p_appointment, p_amount, p_account, p_date);
end $$;

-- ============================================================ the week in a message
create or replace function public.success_week(p_week date) returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not success_lead() then raise exception 'You cannot see this'; end if;
  return jsonb_build_object('week', p_week,
    -- The three hours with the most trips asked in that week.
    'busy', (select coalesce(jsonb_agg(h order by h), '[]') from (select extract(hour from coalesce(requested_at, created_at) at time zone 'Africa/Kigali')::int h from platform_trips where dispatch_method is distinct from 'driver_initiated' and created_at >= p_week::timestamp at time zone 'Africa/Kigali' and created_at < (p_week + 7)::timestamp at time zone 'Africa/Kigali' group by 1 having count(*) >= 3 order by count(*) desc, 1 limit 3) x),
    'drivers', (select coalesce(jsonb_agg(x order by x->>'name'), '[]') from (
      select jsonb_build_object('id', d.id, 'name', trim(d.full_name), 'phone', d.phone, 'kept_off', driver_kept_off(d.id), 'days', g.days, 'online', g.online, 'low', g.low, 'trips', g.trips, 'offered', g.offered, 'accepted', g.accepted, 'lost', g.lost, 'fares', g.fares, 'target', g.target,
        'before', (select coalesce(sum(b.fares), 0) from driver_day_log b where b.driver_id = d.id and b.day between p_week - 7 and p_week - 1), 'before_days', (select count(*) from driver_day_log b where b.driver_id = d.id and b.day between p_week - 7 and p_week - 1),
        'sent_at', m.sent_at, 'body', m.body) x
      from drivers d join (select driver_id, count(*) filter (where excused is null) days, sum(online_min) online, count(*) filter (where excused is null and online_min < 480) low, sum(trips) trips, sum(offered) offered, sum(accepted) accepted, sum(lost) lost, sum(fares) fares, sum(target) filter (where excused is null) target
          from driver_day_log where day between p_week and p_week + 6 group by 1) g on g.driver_id = d.id left join driver_week_messages m on m.week_start = p_week and m.driver_id = d.id
      where d.contract_status = 'active' and d.vehicle_id is not null) z));
end $$;
create or replace function public.week_message_sent(p_week date, p_driver uuid, p_body text) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not success_lead() then raise exception 'The person in charge of driver success sends these'; end if;
  if extract(dow from p_week) <> 0 or p_week + 6 >= kigali_today() or p_week < kigali_today() - 21 then raise exception 'Choose a week that is finished'; end if;
  if length(trim(coalesce(p_body, ''))) < 10 then raise exception 'The message is empty'; end if;
  insert into driver_week_messages (week_start, driver_id, body, sent_by) values (p_week, p_driver, left(p_body, 2000), auth.uid()) on conflict (week_start, driver_id) do update set body = excluded.body, sent_by = excluded.sent_by, sent_at = now();
end $$;

-- ============================================================ the page
create or replace function public.success_board() returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare t date := kigali_today(); w date := kigali_today() - extract(dow from kigali_today())::int; v_rule date := (select app_money_from from cc_settings); v_lead boolean := success_lead();
begin
  if not success_viewer() then raise exception 'You cannot see this'; end if;
  return jsonb_build_object('today', t, 'lead', v_lead, 'holder', person_short(success_holder()), 'works', success_works(t), 'rule_from', v_rule, 'score_from', (select score_from from success_settings),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('kind', i.kind, 'ref', i.ref, 'step', i.step, 'facts', i.facts, 'tries', i.tries, 'done_at', i.done_at) order by i.created_at, i.kind), '[]') from success_items i where i.day = t),
    'drivers', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', trim(d.full_name), 'phone', d.phone, 'plate', v.plate_number, 'started', d.start_date, 'kept_off', driver_kept_off(d.id),
        'on_now', exists (select 1 from platform_driver_status s where s.kivu_driver_id = d.id and s.is_online), 'in_app', exists (select 1 from platform_driver_status s where s.kivu_driver_id = d.id),
        'step', st.step, 'facts', st.facts, 'fines', (select count(*) from driver_fines f where f.driver_id = d.id and f.fine_date > t - 30), 'rule_told', exists (select 1 from driver_talks k where k.driver_id = d.id and k.step = 'rule' and k.result = 'reached'),
        'days', (select coalesce(jsonb_agg(jsonb_build_object('day', g.day, 'online', g.online_min, 'excused', g.excused, 'may', may_drive(g), 'offered', g.offered, 'accepted', g.accepted, 'trips', g.trips, 'lost', g.lost, 'fares', g.fares, 'target', g.target) order by g.day), '[]') from driver_day_log g where g.driver_id = d.id and g.day between t - 7 and t),
        'talk', (select jsonb_build_object('at', k.created_at, 'step', k.step, 'result', k.result, 'reason', k.reason, 'agreed', k.agreed, 'check_on', k.check_on, 'kept', k.kept, 'by', person_short(k.by_id)) from driver_talks k where k.driver_id = d.id and k.result = 'reached' and k.step <> 'rule' order by k.created_at desc limit 1),
        'pays_on', (select max(c.promised_at) from driver_payment_calls c where c.driver_id = d.id and c.promised_at > now())) order by trim(d.full_name)), '[]')
      from drivers d join vehicles v on v.id = d.vehicle_id left join success_steps() st on st.driver_id = d.id where d.contract_status = 'active'),
    'problems', problem_rows(false), 'applicants', applicant_rows(),
    'devices', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', trim(b.driver_name), 'phone', b.driver_phone, 'plate', b.vehicle_plate, 'status', b.status, 'device', b.wants_device, 'branding', b.wants_branding, 'price', b.price, 'date', b.appointment_date, 'at', b.created_at) order by b.created_at), '[]') from branding_signups b where b.status in ('agreed', 'contacted', 'paid')),
    'idle', (select coalesce(jsonb_agg(jsonb_build_object('plate', v.plate_number, 'state', s.state, 'why', v.idle_reason, 'since', coalesce(v.idle_since, (select max(a.to_date) from driver_car_assignments a where a.vehicle_id = v.id))) order by (coalesce(s.state, v.idle_reason) is not null), v.plate_number), '[]') from vehicles v
        left join lateral (select l.state from car_state_log l where l.vehicle_id = v.id order by l.since desc, l.set_at desc limit 1) s on true
        where v.company_client_id is null and s.state is distinct from 'company' and not exists (select 1 from drivers d where d.vehicle_id = v.id and d.contract_status = 'active')),
    'lost', (select jsonb_build_object('n', count(*), 'open', count(*) filter (where l.trip_id is null), 'reasons', (select coalesce(jsonb_object_agg(reason, n), '{}') from (select reason, count(*) n from trip_losses where at >= w::timestamp at time zone 'Africa/Kigali' group by 1) r),
        'drivers', (select coalesce(jsonb_agg(jsonb_build_object('name', trim(dn), 'n', n) order by n desc), '[]') from (select x.driver_name dn, count(*) n from platform_trips x where x.status = 'cancelled' and x.accepted_at is not null and x.dispatch_method is distinct from 'driver_initiated' and x.created_at >= w::timestamp at time zone 'Africa/Kigali' group by 1 having count(*) >= 2 order by 2 desc limit 5) q))
      from platform_trips p left join trip_losses l on l.trip_id = p.id where p.status = 'cancelled' and p.accepted_at is not null and p.dispatch_method is distinct from 'driver_initiated' and p.created_at >= greatest(w::timestamp at time zone 'Africa/Kigali', (select started_at from success_settings))),
    'asked', (select count(*) from platform_trips where dispatch_method is distinct from 'driver_initiated' and created_at >= greatest(w::timestamp at time zone 'Africa/Kigali', (select started_at from success_settings))),
    'score', (select coalesce(jsonb_agg(jsonb_build_object('key', l.key, 'label', l.label, 'have', l.have, 'total', l.total)), '[]') from cc_lines(success_holder(), w, w + 6) l where l.key in ('drivers_called', 'drivers_online', 'promises')));
end $$;

-- One line for the homes.
create or replace function public.success_line() returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare t date := kigali_today(); v_lead boolean := success_lead(); v_money boolean := login_ok() and holds_duty('car_recovery');
begin
  if not login_ok() then raise exception 'Sign in first'; end if;
  return jsonb_build_object('mine', (select count(*) from driver_problems x where x.state = 'open' and holds_duty(x.duty)), 'mine_late', (select count(*) from driver_problems x where x.state in ('open', 'date') and x.due_at < now() and holds_duty(x.duty)))
   || case when coalesce(current_department_slug() = 'call_center', false) and not is_managing_director() then jsonb_build_object('lost_open', jsonb_array_length(lost_trips())) else '{}' end
   || case when v_lead or v_money then (select jsonb_build_object('ready', count(*) filter (where c.verdict = 'good'), 'applicants', count(*) filter (where c.verdict is null)) from driver_applications a left join applicant_checks c on c.application_id = a.id where a.status in ('new', 'reviewing', 'missing', 'accepted'))
        || jsonb_build_object('idle', (select count(*) from vehicles v left join lateral (select l.state from car_state_log l where l.vehicle_id = v.id order by l.since desc, l.set_at desc limit 1) s on true where v.company_client_id is null and s.state is null and v.idle_reason is null and not exists (select 1 from drivers d where d.vehicle_id = v.id and d.contract_status = 'active'))) else '{}' end
   || case when v_lead then jsonb_build_object('left', (select count(*) from success_items where day = t and done_at is null), 'total', (select count(*) from success_items where day = t),
        'drivers', (select count(*) from drivers where contract_status = 'active' and vehicle_id is not null), 'may', (select count(*) from drivers d where contract_status = 'active' and vehicle_id is not null and not driver_kept_off(d.id)),
        'online8', (select count(*) from driver_day_log where day = t - 1 and online_min >= 480), 'lost', (select count(*) from platform_trips where status = 'cancelled' and accepted_at is not null and dispatch_method is distinct from 'driver_initiated' and (created_at at time zone 'Africa/Kigali')::date = t - 1),
        'late', (select count(*) from driver_problems where state in ('open', 'date') and due_at < now()),
        'to_send', (select count(*) from drivers d where d.contract_status = 'active' and d.vehicle_id is not null and not driver_kept_off(d.id) and exists (select 1 from driver_day_log g where g.driver_id = d.id and g.day between t - extract(dow from t)::int - 7 and t - extract(dow from t)::int - 1) and not exists (select 1 from driver_week_messages m where m.driver_id = d.id and m.week_start = t - extract(dow from t)::int - 7) and extract(dow from t) between 1 and 3)) else '{}' end;
end $$;

-- ============================================================ how it is counted
alter function public.cc_lines(uuid, date, date) rename to cc_lines_moto;
create function public.cc_lines(p_agent uuid, p_from date, p_to date)
returns table (key text, label text, area text, max_points int, have numeric, total numeric, target numeric) language plpgsql stable security definer set search_path to 'public' as $$
#variable_conflict use_column
declare v_mine boolean := p_agent is not null and p_agent = success_holder(); v_counts boolean; v_calls int; a numeric; b numeric; t0 timestamptz := p_from::timestamp at time zone 'Africa/Kigali'; t1 timestamptz := least((p_to + 1)::timestamp at time zone 'Africa/Kigali', now());
begin
  -- Calls to drivers, to people who apply and about lost trips are calls saved too.
  select (select count(*) from driver_talks where created_at >= t0 and created_at < t1 and (p_agent is null or by_id = p_agent)) + (select count(*) from trip_losses where at >= t0 and at < t1 and (p_agent is null or by_id = p_agent)) + (select count(*) from applicant_checks where at >= t0 and at < t1 and (p_agent is null or by_id = p_agent)) into v_calls;
  v_counts := v_mine and p_from >= (select score_from from success_settings);
  return query select l.key, l.label, l.area, case when not v_counts then l.max_points when l.key in ('on_time', 'logged') then 20 else 0 end, case when l.key = 'logged' then least(l.have + v_calls, l.total) else l.have end, l.total, l.target
    from cc_lines_moto(p_agent, p_from, p_to) l where not v_mine or l.area <> 'promises';
  if not v_mine then return; end if;
  select count(*) filter (where (done_at at time zone 'Africa/Kigali')::date = day), count(*) into a, b from success_items where day between p_from and p_to and (day < kigali_today() or done_at is not null);
  return query select 'drivers_called'::text, 'Drivers and applicants called the same day'::text, 'duties'::text, case when v_counts then 20 else 0 end, a, nullif(b, 0), 0.9;
  select count(*) filter (where g.online_min >= 480), count(*) into a, b from driver_day_log g where g.day between p_from and least(p_to, kigali_today() - 1) and g.excused is null and may_drive(g);
  return query select 'drivers_online'::text, 'Our drivers online 8 hours or more'::text, 'duties'::text, case when v_counts then 20 else 0 end, a, nullif(b, 0), 0.8;
  return query select l.key, l.label, l.area, case when v_counts then 20 else l.max_points end, l.have, l.total, l.target from cc_lines_moto(p_agent, p_from, p_to) l where l.area = 'promises';
end $$;

-- ============================================================ 7. what runs by itself, and what the emails say
create or replace function public.success_tick() returns int language plpgsql security definer set search_path to 'public' as $$
declare t date := kigali_today(); h int := extract(hour from now() at time zone 'Africa/Kigali'); r record; n int := 0; v_task uuid; v_start timestamptz := (select started_at from success_settings);
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Only the system runs this'; end if;
  perform success_log(t);
  if h < 10 or not exists (select 1 from driver_day_log where day = t - 1) then perform success_log(t - 1); end if;
  -- The day agreed with the driver: did it happen? Looked at the morning after.
  if h >= 5 then
    update driver_talks k set checked_at = now(), kept = case k.step when 'online' then g.online_min >= 480 when 'yes' then g.accepted > 0 when 'finish' then g.lost = 0 else g.target is not null and g.fares >= g.target end
      from driver_day_log g where k.checked_at is null and k.check_on < t and g.day = k.check_on and g.driver_id = k.driver_id;
    get diagnostics n = row_count;
  end if;
  -- A reason that comes back the next day. Kept off for payment is already with the person who follows the money.
  for r in select distinct on (o.driver_id, o.reason) o.driver_id, o.reason, o.note from driver_offline_reasons o join drivers d on d.id = o.driver_id
      where o.recorded_at >= greatest(v_start, now() - interval '20 hours') and o.day >= t - 1 and (o.reason = 'accident' or not driver_kept_off(o.driver_id)) and (d.contract_status = 'active' or o.reason = 'left')
        and (o.reason in ('accident', 'left') or (o.reason in ('phone', 'payment', 'garage', 'sick', 'day_off') and exists (select 1 from driver_offline_reasons p where p.driver_id = o.driver_id and p.reason = o.reason and p.day = o.day - 1)))
        -- Already excused: the garage or the days off are written.
        and not (o.reason in ('garage', 'sick', 'day_off') and exists (select 1 from driver_day_log g where g.driver_id = o.driver_id and g.day = t and g.excused is not null))
        and not exists (select 1 from driver_problems x where x.driver_id = o.driver_id and x.reason = o.reason and (x.state in ('open', 'date') or x.answered_at > o.recorded_at)) order by o.driver_id, o.reason, o.recorded_at desc loop
    perform open_driver_problem(r.driver_id, r.reason, coalesce(nullif(trim(r.note), ''), case when r.reason in ('accident', 'left') then 'Written by the agent on shift' else 'The same reason two days in a row' end), 'repeat'); n := n + 1;
  end loop;
  for r in select x.id from driver_problems x where x.state in ('open', 'date') and x.due_at < now() and x.late_told_at is null loop
    update driver_problems set late_told_at = now() where id = r.id; n := n + 1;
    insert into notification_events (rule_key, payload) values ('success_problem_late', jsonb_build_object('problem_id', r.id));
  end loop;
  -- The list of a working day, made once in the morning.
  if h between 6 and 16 and success_works(t) then
    if not exists (select 1 from success_days where day = t) then
      insert into success_days (day) values (t);
      insert into success_items (day, kind, ref, step, facts)
        select t, 'driver', s.driver_id, s.step, s.facts from success_steps() s where s.step <> 'pay'
          and not exists (select 1 from driver_talks k where k.driver_id = s.driver_id and k.result = 'reached' and k.check_on >= t) and not exists (select 1 from driver_problems x where x.driver_id = s.driver_id and x.state in ('open', 'date'))
          and not exists (select 1 from drivers d where d.id = s.driver_id and d.start_date > t - 3)
        order by exists (select 1 from driver_talks k where k.driver_id = s.driver_id and k.kept = false and k.check_on >= t - 3) desc, array_position(array['online', 'yes', 'finish', 'earn'], s.step), (s.facts->>'online')::int limit 5 on conflict do nothing;
      -- The first 14 days of a new driver: day 1, 3, 7 and 14. A call that was not made is replaced by the next one.
      insert into success_items (day, kind, ref, step)
        select t, 'new', d.id, m.mark::text from drivers d cross join lateral (select max(x) mark from unnest(array[1, 3, 7, 14]) x where x <= t - d.start_date + 1) m
         where d.contract_status = 'active' and d.vehicle_id is not null and d.start_date between t - 16 and t and m.mark is not null and not exists (select 1 from driver_talks k where k.driver_id = d.id and k.step = 'new' and k.mark = m.mark and k.result = 'reached') and d.start_date + m.mark - 1 >= t - 2 on conflict do nothing;
      insert into success_items (day, kind, ref) select t, 'device', id from branding_signups where status = 'agreed' on conflict do nothing;
      select count(*) into n from success_items where day = t;
    end if;
    insert into success_items (day, kind, ref) select t, 'applicant', a.id from driver_applications a left join applicant_checks c on c.application_id = a.id where a.status in ('new', 'reviewing', 'missing', 'accepted') and c.verdict is null and coalesce(c.tries, 0) < 4 on conflict do nothing;
    if success_holder() is not null and exists (select 1 from success_items where day = t) and exists (select 1 from success_days where day = t and task_id is null) then
      insert into tasks (user_id, title, description, date, assigned_by, priority, link_path, link_label) values (success_holder(), 'Call the drivers of today', 'The list is ready, the most urgent first.', t, null, 'high', '/call-center/driver-success', 'Open the list') returning id into v_task;
      update success_days set task_id = v_task where day = t;
    end if;
  end if;
  update success_items i set done_at = b.contacted_at, done_by = success_holder() from branding_signups b where i.day = t and i.kind = 'device' and i.done_at is null and b.id = i.ref and b.contacted_at is not null;
  update success_items i set done_at = now() from branding_signups b where i.day = t and i.kind = 'device' and i.done_at is null and b.id = i.ref and b.status = 'cancelled';
  update tasks k set completed = true, completed_at = now() from success_days d where d.day = t and k.id = d.task_id and not k.completed and not exists (select 1 from success_items where day = t and done_at is null);
  return n;
end $$;

create or replace function public.success_facts(p_what text, p_id uuid default null) returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare t date := kigali_today(); w date := kigali_today() - extract(dow from kigali_today())::int - 7; m date := (date_trunc('month', kigali_today()) - interval '1 month')::date; e date := date_trunc('month', kigali_today())::date;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Only the system reads this'; end if;
  return case p_what
    when 'problem' then (select jsonb_build_object('driver', trim(d.full_name), 'phone', d.phone, 'plate', v.plate_number, 'reason', x.reason, 'note', x.note, 'state', x.state, 'answer', x.answer, 'who', person_short((select profile_id from responsibilities where key = x.duty)), 'to', (select profile_id from responsibilities where key = x.duty)) from driver_problems x join drivers d on d.id = x.driver_id left join vehicles v on v.id = d.vehicle_id where x.id = p_id)
    when 'online' then (select jsonb_build_object('may', count(*), 'on', count(*) filter (where on_), 'off', coalesce(jsonb_agg(jsonb_build_object('name', name, 'phone', phone, 'plate', plate)) filter (where not on_), '[]')) from (select trim(d.full_name) name, d.phone, v.plate_number plate, exists (select 1 from platform_driver_status s where s.kivu_driver_id = d.id and s.is_online) on_
        from drivers d join vehicles v on v.id = d.vehicle_id where d.contract_status = 'active' and exists (select 1 from driver_shift_roster r where r.driver_id = d.id and r.starts_at <= now() and r.ends_at > now()) and not driver_kept_off(d.id)
          and not exists (select 1 from driver_day_log g where g.driver_id = d.id and g.day = t and g.excused is not null)) z)
    when 'week' then (select jsonb_build_object('week', w, 'drivers', count(*), 'half', count(*) filter (where target > 0 and fares >= target), 'fares', coalesce(sum(fares), 0), 'days', coalesce(sum(may), 0), 'online8', coalesce(sum(on8), 0),
        'lost', (select count(*) from platform_trips where status = 'cancelled' and accepted_at is not null and dispatch_method is distinct from 'driver_initiated' and created_at >= w::timestamp at time zone 'Africa/Kigali' and created_at < (w + 7)::timestamp at time zone 'Africa/Kigali'),
        'why', (select coalesce(jsonb_object_agg(reason, n), '{}') from (select l.reason, count(*) n from trip_losses l join platform_trips p on p.id = l.trip_id where p.created_at >= w::timestamp at time zone 'Africa/Kigali' and p.created_at < (w + 7)::timestamp at time zone 'Africa/Kigali' group by 1) q),
        'rows', coalesce(jsonb_agg(jsonb_build_object('name', name, 'hours', round(online / 60.0), 'trips', trips, 'fares', fares, 'target', target) order by fares desc, name), '[]')) from (select trim(d.full_name) name, sum(g.online_min) online, sum(g.trips) trips, sum(g.fares) fares, sum(g.target) filter (where g.excused is null) target, count(*) filter (where g.excused is null and may_drive(g)) may, count(*) filter (where g.excused is null and may_drive(g) and g.online_min >= 480) on8
        from driver_day_log g join drivers d on d.id = g.driver_id where g.day between w and w + 6 group by d.id, d.full_name) z)
    when 'month' then jsonb_build_object('month', m, 'started', (select coalesce(jsonb_agg(trim(full_name)), '[]') from drivers where start_date >= m and start_date < e),
        'ended', (select coalesce(jsonb_agg(jsonb_build_object('name', trim(d.full_name), 'why', coalesce(nullif(c.reason, ''), replace(c.reason_key, '_', ' '), 'not written'))), '[]') from driver_contract_events c join drivers d on d.id = c.driver_id where c.event_type = 'ended' and c.event_date >= m and c.event_date < e),
        'applied', (select count(*) from driver_applications where submitted_at >= m::timestamp at time zone 'Africa/Kigali' and submitted_at < e::timestamp at time zone 'Africa/Kigali'), 'calls', (select count(*) from driver_talks where day >= m and day < e and result = 'reached' and step <> 'rule'),
        'kept', (select jsonb_build_object('ok', count(*) filter (where kept), 'of', count(*)) from driver_talks where check_on >= m and check_on < e and kept is not null),
        'idle', (select coalesce(jsonb_agg(v.plate_number order by v.plate_number), '[]') from vehicles v left join lateral (select l.state from car_state_log l where l.vehicle_id = v.id order by l.since desc, l.set_at desc limit 1) s on true where v.company_client_id is null and s.state is distinct from 'company' and not exists (select 1 from drivers d where d.vehicle_id = v.id and d.contract_status = 'active'))) end;
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure::text sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('success_holder', 'success_lead', 'success_viewer', 'success_works', 'driver_kept_off', 'driver_online_min', 'success_log', 'may_drive', 'success_steps', 'open_driver_problem', 'answer_driver_problem', 'problem_rows', 'my_driver_problems',
      'save_driver_talk', 'lost_trips', 'save_trip_loss', 'save_applicant_call', 'applicant_rows', 'update_branding_signup', 'update_branding_signup_all', 'success_week', 'week_message_sent', 'success_board', 'success_line', 'cc_lines', 'success_tick', 'success_facts') loop
    execute 'revoke all on function ' || f.sig || ' from public, anon, authenticated';
    if f.proname in ('success_tick', 'success_facts') then execute 'grant execute on function ' || f.sig || ' to service_role';
    elsif f.proname in ('answer_driver_problem', 'my_driver_problems', 'save_driver_talk', 'lost_trips', 'save_trip_loss', 'save_applicant_call', 'update_branding_signup', 'success_week', 'week_message_sent', 'success_board', 'success_line') then
      execute 'grant execute on function ' || f.sig || ' to authenticated'; end if;
  end loop;
end $$;

insert into notification_rules (key, label, description, schedule_label, audience, phase, sort_order, area, in_app, email, delivery) values
  ('success_accident', 'Drivers: an accident', 'An agent wrote that a driver had an accident.', 'At once', array['md', 'resp:route_call_center', 'resp:car_recovery', 'resp:driver_success'], 4, 690, 'Call Center', true, true, 'instant'),
  ('success_problem_late', 'Drivers: a problem without an answer', 'A phone, payment, garage or list problem of a driver that nobody answered in time.', 'After one day', array['resp:route_call_center', 'resp:driver_success'], 4, 691, 'Call Center', true, true, 'instant'),
  ('success_few_online', 'Drivers: fewer than half are online', 'Of the drivers who may drive now.', 'Every day at 17:00', array['md', 'resp:route_call_center', 'resp:driver_success'], 4, 692, 'Call Center', true, true, 'instant'),
  ('success_week', 'Drivers: the week in numbers', 'Hours online, trips, lost trips, and who earns half of the deposit in the app.', 'Every Monday at 08:15', array['md', 'resp:route_call_center', 'resp:driver_success', 'resp:car_recovery'], 4, 693, 'Call Center', true, true, 'instant'),
  ('success_month', 'Drivers: the month in numbers', 'New drivers, drivers who left and why, and cars without a driver.', 'The 1st of the month at 08:50', array['md', 'resp:route_call_center'], 4, 694, 'Call Center', true, true, 'instant')
on conflict (key) do nothing;

-- Half of the daily deposit from the app (MD, 27 Dec 2026): from this Sunday.
update cc_settings set app_money_from = date '2027-01-10' where id = 1 and app_money_from is null;

-- The last two weeks, so the page is not empty on the first day.
do $$ begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  for i in 0..14 loop perform success_log(kigali_today() - i); end loop;
  perform set_config('request.jwt.claims', '', true);
end $$;
commit;
