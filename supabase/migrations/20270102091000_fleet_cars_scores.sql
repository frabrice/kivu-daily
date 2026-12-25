/*
# Placide's cars, meetings and score (MD, 25 Dec 2026)

- A form each time a car changes hands, a check of every car each week, and
  repairs with the day the car comes back.
- A car marked garage, maintenance, battery or accident stops the driver's
  daily charge by itself, for states set from now on.
- The new week opens by itself on Sunday once the week before is closed, with
  every balance carried over.
- Meetings between Administration and Placide (daily, weekly, private monthly),
  with the same forms as the Call Center. A score of 100 a week.
Needs 20270102090000. Undo: supabase/undo/fleet_cars_scores.sql
*/

-- ============================================================ 1. cars
create table if not exists public.car_handovers (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  driver_id uuid references public.drivers(id) on delete set null,
  kind text not null check (kind in ('given', 'taken')),
  km int not null check (km between 0 and 2000000),
  battery int check (battery between 0 and 100),       -- charge or fuel, in %
  damage text check (length(damage) <= 1000),
  papers text[] not null default '{}',
  photos text[] not null default '{}' check (cardinality(photos) between 1 and 12),
  driver_agrees boolean not null default false,
  driver_note text check (length(driver_note) <= 500), -- what the driver says when they do not agree
  day date not null,
  by_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists car_handovers_vehicle_idx on public.car_handovers (vehicle_id, created_at desc);
create index if not exists car_handovers_driver_idx on public.car_handovers (driver_id);

create table if not exists public.car_checks (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  day date not null,
  items jsonb not null,                                 -- {tyres: 'ok' | 'problem' | 'none'}
  km int check (km between 0 and 2000000),
  note text check (length(note) <= 1000),
  photos text[] not null default '{}' check (cardinality(photos) <= 12),
  by_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (vehicle_id, day)
);

create table if not exists public.car_repairs (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  supplier_id uuid references public.suppliers(id) on delete set null,
  what text not null check (length(trim(what)) between 3 and 500),
  stopped boolean not null default true,                -- the car does not work meanwhile
  in_on date not null, due_on date not null, first_due_on date not null, moved_reason text,
  out_on date, result text check (length(result) <= 500),
  by_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (due_on >= in_on)
);
create index if not exists car_repairs_vehicle_idx on public.car_repairs (vehicle_id, in_on desc);
create index if not exists car_repairs_supplier_idx on public.car_repairs (supplier_id);
create unique index if not exists car_repairs_one_open on public.car_repairs (vehicle_id) where out_on is null;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'expenses_repair_id_fkey') then
    alter table public.expenses add constraint expenses_repair_id_fkey foreign key (repair_id) references public.car_repairs(id) on delete set null;
  end if;
end $$;
create index if not exists expenses_repair_idx on public.expenses (repair_id);

do $$
declare t text;
begin
  foreach t in array array['car_handovers', 'car_checks', 'car_repairs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists login_code_required on public.%I', t);
    execute format('create policy login_code_required on public.%I as restrictive for all to authenticated using ((select login_ok())) with check ((select login_ok()))', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select fleet_money_staff()) or (select can_edit_fleet()))', t || '_read', t);
  end loop;
end $$;

create or replace function public.car_staff() returns boolean
language sql stable security definer set search_path to 'public' as $$ select fleet_money_staff() or can_edit_fleet() $$;
revoke all on function public.car_staff() from public, anon;
grant execute on function public.car_staff() to authenticated;

create or replace function public.save_handover(p jsonb)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid; v_photos text[] := coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p->'photos', '[]')) x), '{}'); v_day date := coalesce(nullif(p->>'day', '')::date, kigali_today());
begin
  if not (login_ok() and car_staff()) then raise exception 'You cannot hand over cars'; end if;
  if p->>'kind' is null or p->>'kind' not in ('given', 'taken') then raise exception 'Say if the car is given or taken back'; end if;
  if nullif(p->>'driver_id', '') is null then raise exception 'Choose the driver'; end if;
  if nullif(p->>'km', '') is null then raise exception 'Write the kilometres'; end if;
  if cardinality(v_photos) < 4 then raise exception 'Take four photos: front, back and both sides'; end if;
  if v_day > kigali_today() or v_day < kigali_today() - 7 then raise exception 'Choose the day of the handover'; end if;
  if not coalesce((p->>'driver_agrees')::boolean, false) and length(trim(coalesce(p->>'driver_note', ''))) < 3 then raise exception 'Write what the driver does not agree with'; end if;
  insert into car_handovers (vehicle_id, driver_id, kind, km, battery, damage, papers, photos, driver_agrees, driver_note, day, by_id)
  values ((p->>'vehicle_id')::uuid, (p->>'driver_id')::uuid, p->>'kind', (p->>'km')::int, nullif(p->>'battery', '')::int, nullif(trim(p->>'damage'), ''),
    coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p->'papers', '[]')) x), '{}'), v_photos, coalesce((p->>'driver_agrees')::boolean, false), nullif(trim(p->>'driver_note'), ''), v_day, auth.uid()) returning id into v_id;
  return v_id;
end $$;

create or replace function public.save_car_check(p jsonb)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid; v_car uuid := (p->>'vehicle_id')::uuid; k text;
begin
  if not (login_ok() and car_staff()) then raise exception 'You cannot check cars'; end if;
  foreach k in array array['tyres', 'brakes', 'lights', 'battery', 'clean', 'body', 'dashcam', 'phone', 'papers'] loop
    if coalesce(p->'items'->>k, '') not in ('ok', 'problem', 'none') then raise exception 'Answer every line of the check'; end if;
  end loop;
  if exists (select 1 from jsonb_each_text(p->'items') where value = 'problem') and length(trim(coalesce(p->>'note', ''))) < 3 then raise exception 'Write what the problem is'; end if;
  insert into car_checks (vehicle_id, day, items, km, note, photos, by_id)
  values (v_car, kigali_today(), p->'items', nullif(p->>'km', '')::int, nullif(trim(p->>'note'), ''), coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p->'photos', '[]')) x), '{}'), auth.uid())
  on conflict (vehicle_id, day) do update set items = excluded.items, km = excluded.km, note = excluded.note, photos = car_checks.photos || excluded.photos, by_id = excluded.by_id, created_at = now()
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.open_repair(p_vehicle uuid, p_what text, p_supplier uuid, p_in date, p_due date, p_stopped boolean)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid;
begin
  if not (login_ok() and can_edit_fleet()) then raise exception 'Only Fleet sends cars to the garage'; end if;
  if length(trim(coalesce(p_what, ''))) < 3 then raise exception 'Write what is wrong'; end if;
  if p_in is null or p_in > kigali_today() or p_in < kigali_today() - 60 then raise exception 'Choose the day it went in'; end if;
  if p_due is null or p_due < kigali_today() or p_due < p_in then raise exception 'Choose the day it comes back'; end if;
  if exists (select 1 from car_repairs where vehicle_id = p_vehicle and out_on is null) then raise exception 'This car already has a repair open'; end if;
  insert into car_repairs (vehicle_id, supplier_id, what, stopped, in_on, due_on, first_due_on, by_id) values (p_vehicle, p_supplier, trim(p_what), coalesce(p_stopped, true), p_in, p_due, p_due, auth.uid()) returning id into v_id;
  if coalesce(p_stopped, true) then perform set_car_idle_reason(p_vehicle, 'garage', trim(p_what), p_in); end if;
  return v_id;
end $$;

create or replace function public.move_repair(p_id uuid, p_due date, p_reason text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not (login_ok() and can_edit_fleet()) then raise exception 'Only Fleet does this'; end if;
  if p_due is null or p_due < kigali_today() then raise exception 'Choose the new day'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why it takes longer'; end if;
  update car_repairs set due_on = p_due, moved_reason = trim(p_reason) where id = p_id and out_on is null;
  if not found then raise exception 'This repair is closed'; end if;
end $$;

create or replace function public.close_repair(p_id uuid, p_out date, p_result text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare r car_repairs;
begin
  if not (login_ok() and can_edit_fleet()) then raise exception 'Only Fleet does this'; end if;
  select * into r from car_repairs where id = p_id for update;
  if r.id is null or r.out_on is not null then raise exception 'This repair is closed'; end if;
  if p_out is null or p_out > kigali_today() or p_out < r.in_on then raise exception 'Choose the day it came back'; end if;
  update car_repairs set out_on = p_out, result = nullif(trim(p_result), '') where id = p_id;
  if r.stopped and exists (select 1 from vehicles where id = r.vehicle_id and idle_reason in ('garage', 'maintenance', 'battery', 'accident')) then
    perform set_car_idle_reason(r.vehicle_id, null, null, null);
    -- The day it came back is worked again.
    update car_state_log set since = p_out where id = (select id from car_state_log where vehicle_id = r.vehicle_id order by set_at desc limit 1);
  end if;
end $$;

-- Days the car could not work are taken off the driver's week, only for states
-- set after this went live. A day that is not true any more is charged again.
create or replace function public.excuse_garage_days()
returns int language plpgsql security definer set search_path to 'public' as $$
declare v_week date := (select max(week_start) from recovery_weeks where status = 'open'); v_mark constant text := 'Car not working: not charged'; n int := 0;
begin
  if v_week is null then return 0; end if;
  create temp table if not exists _garage_days (driver_id uuid, day date, kind text) on commit drop;
  truncate _garage_days;
  insert into _garage_days
  select r.driver_id, g::date, case s.state when 'maintenance' then 'garage' else s.state end
    from recovery_driver_weeks r cross join generate_series(r.week_start, least(r.week_start + 6, kigali_today()), interval '1 day') g
    cross join lateral (select l.state, l.set_at from car_state_log l where l.vehicle_id = r.vehicle_id and l.since <= g::date order by l.since desc, l.set_at desc limit 1) s
   where r.week_start = v_week and s.state in ('garage', 'maintenance', 'battery', 'accident') and s.set_at >= (select garage_from from fleet_settings)
     and (r.joined_on is null or g::date >= r.joined_on) and (r.left_on is null or g::date <= r.left_on);
  delete from recovery_day_notes x where x.reason = v_mark and x.day between v_week and v_week + 6 and not exists (select 1 from _garage_days g where g.driver_id = x.driver_id and g.day = x.day);
  insert into recovery_day_notes (driver_id, day, kind, reason, charged) select driver_id, day, kind, v_mark, false from _garage_days on conflict (driver_id, day) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- Sunday from 05:00, once the week before is closed: everyone still driving, and
-- whoever stopped but has a balance (their days are not charged).
create or replace function public.open_next_week_by_itself()
returns date language plpgsql security definer set search_path to 'public' as $$
declare w recovery_weeks; v_next date;
begin
  select * into w from recovery_weeks order by week_start desc limit 1;
  v_next := w.week_start + 7;
  if w.status is distinct from 'closed' or v_next <> kigali_today() - extract(dow from kigali_today())::int or now() < (v_next + time '05:00') at time zone 'Africa/Kigali' then return null; end if;
  insert into recovery_weeks (week_start, note) values (v_next, null) on conflict do nothing;
  if not found then return null; end if;
  insert into recovery_driver_weeks (week_start, driver_id, vehicle_id, plate, daily_rate, carried, left_on, left_reason)
  select v_next, r.driver_id, coalesce(d.vehicle_id, r.vehicle_id), coalesce((select plate_number from vehicles where id = d.vehicle_id), r.plate), r.daily_rate, coalesce(r.closing_balance, 0),
         case when stopped then v_next - 1 end, case when stopped then 'Not driving: balance followed up' end
    from recovery_driver_weeks r join drivers d on d.id = r.driver_id cross join lateral (select r.left_on is not null or d.vehicle_id is null or d.contract_status = 'ended' as stopped) x
   where r.week_start = w.week_start and (not stopped or coalesce(r.closing_balance, 0) <> 0);
  update recovery_weeks x set goal = g.goal, goal_cars = g.cars from recovery_goal_of(v_next) g where x.week_start = v_next;
  return v_next;
end $$;

-- An accident reaches Administration at once.
create or replace function public.car_accident_tell() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.state = 'accident' then perform fleet_tell('md', 'Accident: ' || (select plate_number from vehicles where id = new.vehicle_id), coalesce(new.note, 'The car is stopped'), 'cars'); end if;
  return new;
end $$;
drop trigger if exists car_accident_tell on public.car_state_log;
create trigger car_accident_tell after insert on public.car_state_log for each row execute function public.car_accident_tell();

-- Each paper of each car, with the day it ends: what we have on file first, then the app's record.
create or replace function public.car_papers()
returns table (vehicle_id uuid, plate text, kind text, ends_on date, source text)
language plpgsql stable security definer set search_path to 'public' as $$
#variable_conflict use_column
begin
  if not (coalesce(auth.role(), '') = 'service_role' or (login_ok() and car_staff())) then raise exception 'You cannot see this'; end if;
  return query
  select v.id, v.plate_number, x.kind, x.ends_on, x.source from vehicles v cross join lateral (
    select 'insurance'::text as kind, coalesce(f.d, p.d) as ends_on, case when f.d is not null then 'file' when p.d is not null then 'app' end as source
      from (select max(c.expires_on) d from contract_documents c where c.vehicle_id = v.id and c.kind = 'vehicle_insurance') f,
           (select max(pv.insurance_expiry) d from platform_vehicles pv where pv.kivu_vehicle_id = v.id) p
    union all
    -- A licence never lasts from before 2020: such a date was typed wrong.
    select 'rura', case when v.rura_license_expiry_date > date '2020-01-01' then v.rura_license_expiry_date end, case when v.rura_license_expiry_date > date '2020-01-01' then 'file' end
  ) x order by x.ends_on nulls last, v.plate_number;
end $$;

-- ============================================================ 2. the score
create or replace function public.fleet_lines(p_from date, p_to date)
returns table (key text, label text, area text, max_points int, have numeric, total numeric, target numeric)
language plpgsql stable security definer set search_path to 'public' as $$
declare
  v_today date := kigali_today(); v_end date := least(p_to, v_today - 1); a numeric; b numeric; c numeric; d numeric;
  v_who uuid := (select profile_id from responsibilities r where r.key = 'car_recovery');
begin
  area := 'team';
  -- Money of the days so far against what those days cost. Payments of old balances are left out.
  select coalesce(sum(x.rate) filter (where x.charged), 0) into b from recovery_day_balances(p_from, v_end) x;
  select coalesce(sum(p.amount), 0) into a from driver_deposits p where p.covers = 'days' and p.paid_date between p_from and p_to
    and exists (select 1 from recovery_driver_weeks r where r.driver_id = p.driver_id and p.paid_date between r.week_start and r.week_start + 6);
  key := 'collected'; label := 'Money collected from drivers'; max_points := 15; have := least(a, b); total := b; target := 0.95; return next;

  -- Owners: paid by their day. One moved before the day, with everybody told, is not counted against anyone.
  select count(*) filter (where i.status = 'paid' and i.paid_on <= coalesce(i.first_pay_on, i.pay_on, t.transaction_date + 1)), count(*) into a, b
    from finance_transactions t left join owner_pay_items i on i.transaction_id = t.id
   where t.type = 'vehicle_owner_payment' and t.system_generated and t.status <> 'rejected' and coalesce(i.first_pay_on, t.transaction_date) between p_from and v_end
     and not (i.moved_at is not null and (i.moved_at at time zone 'Africa/Kigali')::date < i.first_pay_on) and i.status is distinct from 'sent';
  key := 'owners'; label := 'Owners paid on their day'; max_points := 15; have := a; total := b; target := 1; return next;

  select count(*) into b from vehicles v where v.created_at::date <= p_to;
  select count(distinct v.id) into a from vehicles v where (v.company_client_id is not null and coalesce(v.company_since, p_from) <= p_to)
     or exists (select 1 from recovery_driver_weeks r join driver_deposits p on p.driver_id = r.driver_id and p.paid_date between r.week_start and r.week_start + 6
                 where r.vehicle_id = v.id and p.paid_date between p_from and p_to);
  key := 'earning'; label := 'Cars that brought money'; max_points := 10; have := a; total := case when p_to - p_from >= 6 then b end; target := 0.8; return next;

  area := 'duties';
  -- A day with nothing paid while money is owed: called, or paid, the next day (Monday for a Saturday).
  select count(*) filter (where exists (select 1 from driver_payment_calls k where k.driver_id = x.driver_id and (k.happened_at at time zone 'Africa/Kigali')::date between x.day + 1 and x.day + x.wait)
       or exists (select 1 from driver_deposits p where p.driver_id = x.driver_id and p.paid_date between x.day + 1 and x.day + x.wait)), count(*) into a, b
    from (select y.*, case when extract(dow from y.day) = 6 then 2 else 1 end as wait from recovery_day_balances(p_from, v_end) y where y.charged and y.owes > 0 and y.paid_today = 0
            -- An agreed day still to come, or a promise that has not run out: nobody has to call again.
            and not exists (select 1 from recovery_driver_weeks w where w.driver_id = y.driver_id and w.week_start = y.week_start and w.next_payment_on > y.day)
            and not exists (select 1 from driver_payment_calls k where k.driver_id = y.driver_id and (k.happened_at at time zone 'Africa/Kigali')::date <= y.day and (k.promised_at at time zone 'Africa/Kigali')::date > y.day)) x where x.day + x.wait < v_today;
  key := 'called'; label := 'Missed days called the next day'; max_points := 10; have := a; total := b; target := 0.9; return next;

  select count(distinct vehicle_id) into a from car_checks where day between p_from and p_to;
  if p_to - p_from > 7 then select count(*) into a from (select distinct vehicle_id, day - extract(dow from day)::int as w from car_checks where day between p_from and p_to) z; end if;
  select count(*) into b from vehicles; b := b * greatest(1, round((p_to - p_from + 1) / 7.0));
  select count(*), count(*) filter (where exists (select 1 from car_handovers h where h.vehicle_id = s.vehicle_id and h.driver_id = s.driver_id and h.day between s.from_date - 1 and s.from_date + 1)) into d, c
    from driver_car_assignments s where s.from_date between p_from and v_end;
  key := 'checked'; label := 'Cars checked, and forms at handover'; max_points := 10; have := a + c; total := case when p_to - p_from >= 5 then b + d when d > 0 then d end;
  if p_to - p_from < 5 then have := c; end if; target := 0.9; return next;

  select count(*) filter (where (created_at at time zone 'Africa/Kigali')::date <= paid_date), count(*) into a, b from driver_deposits where created_by = v_who and (created_at at time zone 'Africa/Kigali')::date between p_from and p_to;
  select count(*) filter (where (created_at at time zone 'Africa/Kigali')::date <= spent_on and receipt_at is not null and receipt_at < ((spent_on + 2)::timestamp at time zone 'Africa/Kigali')), count(*) into c, d
    from expenses where created_by = v_who and status = 'paid' and (created_at at time zone 'Africa/Kigali')::date between p_from and p_to and spent_on < v_today;
  key := 'same_day'; label := 'Money written the same day, with receipts'; max_points := 10; have := a + c; total := b + d; target := 0.9; return next;

  -- Flags and fines: decided within two days. Waiting for Administration's yes does not count.
  select count(*) filter (where x.done <= x.at + interval '2 days'), count(*) into a, b from (
    select l.at, (select min(n.at) from driver_flag_log n where n.flag_id = l.flag_id and n.at > l.at) done from driver_flag_log l where l.step = 'placide'
    union all select f.created_at, f.closed_at from fine_alerts f) x
   where (x.at at time zone 'Africa/Kigali')::date between p_from - 2 and p_to and (x.done is not null or x.at + interval '2 days' < now()) and (coalesce(x.done, x.at + interval '2 days') at time zone 'Africa/Kigali')::date between p_from and p_to;
  key := 'decided'; label := 'Flags and fines decided in two days'; have := a; total := b; target := 0.9; return next;

  area := 'promises';
  select count(*) filter (where t.completed and (t.completed_at at time zone 'Africa/Kigali')::date <= p.due), count(*) into a, b
    from check_in_promises p join tasks t on t.id = p.task_id where p.owner_id = v_who and p.due between p_from and v_end;
  key := 'promises'; label := 'Promises kept on time'; max_points := 20; have := a; total := b; target := 0.9; return next;
end $$;
revoke all on function public.fleet_lines(date, date) from public, anon, authenticated;

create or replace function public.fleet_scores(p_weeks int default 4)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_week date; v jsonb := '[]'; v_lines jsonb; v_score int; i int;
begin
  if not (login_ok() and (is_managing_director() or holds_duty('car_recovery'))) then raise exception 'You cannot see this score'; end if;
  for i in 0 .. least(greatest(p_weeks, 1), 8) - 1 loop
    v_week := kigali_today() - extract(dow from kigali_today())::int - 7 * i;
    select jsonb_agg(jsonb_build_object('key', l.key, 'label', l.label, 'area', l.area, 'max', l.max_points, 'have', l.have, 'total', l.total,
             'ok', l.total is null or l.total = 0 or l.have >= l.target * l.total, 'points', case when l.total > 0 then round(l.max_points * least(1, l.have / l.total), 1) end)),
           round(100 * sum(l.max_points * least(1, l.have / l.total)) filter (where l.total > 0) / nullif(sum(l.max_points) filter (where l.total > 0), 0))
      into v_lines, v_score from fleet_lines(v_week, v_week + 6) l;
    v := v || jsonb_build_object('week', v_week, 'score', v_score, 'learning', v_week < (select score_from from fleet_settings), 'lines', v_lines);
  end loop;
  return v;
end $$;

-- ============================================================ 3. meetings
alter table public.check_ins add column if not exists team text not null default 'call_center' check (team in ('call_center', 'fleet'));
-- The Call Center head never sees Placide's meetings.
drop policy if exists check_ins_read on public.check_ins;
create policy check_ins_read on public.check_ins for select to authenticated using ((select is_managing_director()) or lead_id = (select auth.uid()) or agent_id = (select auth.uid()) or (team = 'call_center' and kind <> 'private' and (select is_cc_head())));

create or replace function public.start_fleet_meeting(p_kind text)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare
  v_today date := kigali_today(); v_who uuid := (select profile_id from responsibilities where key = 'car_recovery'); v_md boolean := is_managing_director();
  v_lead uuid; v_agent uuid; v_id uuid; v_from date; v_to date; v_numbers jsonb := '[]';
begin
  if not (login_ok() and (v_md or auth.uid() = v_who)) then raise exception 'Only Administration and Placide start this meeting'; end if;
  if p_kind is null or p_kind not in ('daily', 'weekly', 'private') then raise exception 'Say which meeting this is'; end if;
  if v_who is null then raise exception 'Nobody holds this work yet'; end if;
  if p_kind = 'private' and not v_md then raise exception 'Only Administration holds a one-on-one'; end if;
  v_lead := case when p_kind = 'private' then auth.uid() else v_who end; v_agent := case when p_kind = 'private' then v_who end;
  select id into v_id from check_ins where day = v_today and kind = p_kind and lead_id = v_lead and agent_id is not distinct from v_agent;
  if v_id is not null then return v_id; end if;
  v_to := case when p_kind = 'weekly' then v_today else v_today - 1 end;
  v_from := case p_kind when 'daily' then greatest(v_today - 7, least(v_today - 1, coalesce((select max(day) from check_ins where kind = 'daily' and lead_id = v_who and status = 'done'), v_today - 1)))
                        when 'weekly' then v_today - extract(dow from v_today)::int else v_today - 28 end;
  select coalesce(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'have', have, 'total', total, 'ok', total is null or total = 0 or have >= target * total)), '[]') into v_numbers
    from fleet_lines(v_from, v_to) where key <> 'promises' and total > 0;
  insert into check_ins (kind, day, lead_id, agent_id, recorder_id, numbers, answers, started_by, team)
    values (p_kind, v_today, v_lead, v_agent, v_who, v_numbers, jsonb_build_object('_from', v_from, '_to', v_to), auth.uid(), 'fleet') on conflict do nothing returning id into v_id;
  return coalesce(v_id, (select id from check_ins where day = v_today and kind = p_kind and lead_id = v_lead and agent_id is not distinct from v_agent));
end $$;

-- The promise's task opens the right page; Placide may ask Administration too. Nothing else changes in these two.
do $$
declare v text; w text;
begin
  v := pg_get_functiondef('public.finish_check_in(uuid, jsonb)'::regprocedure);
  if position('/fleet/meetings' in v) = 0 then
    w := replace(v, '''/call-center/meetings?m=''', '(case when c.team = ''fleet'' then ''/fleet/meetings?m='' else ''/call-center/meetings?m='' end)');
    if w = v then raise exception 'finish_check_in has changed: look at it first'; end if;
    execute w;
  end if;
  v := pg_get_functiondef('public.ask_administration(text)'::regprocedure);
  if position('car_recovery' in v) = 0 then
    w := replace(v, 'is_cc_head() or current_department_slug()', 'is_cc_head() or holds_duty(''car_recovery'') or current_department_slug()');
    if w = v then raise exception 'ask_administration has changed: look at it first'; end if;
    execute w;
  end if;
end $$;

-- ============================================================ 4. the evening report, for the notification job
create or replace function public.fleet_day_facts(p_day date)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_week date := p_day - extract(dow from p_day)::int;
begin
  return jsonb_build_object(
    'collected', (select coalesce(sum(amount), 0) from driver_deposits where paid_date = p_day),
    'collected_week', (select coalesce(sum(amount), 0) from driver_deposits where paid_date between v_week and p_day),
    'spent', (select coalesce(sum(amount), 0) from expenses where status = 'paid' and spent_on = p_day),
    'owners_paid', (select coalesce(sum(amount - deduct), 0) from owner_pay_items where paid_on = p_day and status = 'paid'),
    'owners_late', (select coalesce(jsonb_agg(jsonb_build_object('owner', o.full_name, 'plate', v.plate_number, 'amount', i.amount - i.deduct, 'day', i.pay_on) order by i.pay_on), '[]')
        from owner_pay_items i left join vehicle_owners o on o.id = i.owner_id join finance_transactions t on t.id = i.transaction_id left join vehicles v on v.id = t.linked_vehicle_id where i.status in ('sent', 'approved') and i.pay_on <= p_day),
    'owners_open', (select coalesce(sum(amount), 0) from finance_transactions where type = 'vehicle_owner_payment' and status in ('pending', 'checked') and transaction_date <= v_week + 6),
    'no_receipt', (select count(*) from expenses where status = 'paid' and receipt_path is null and spent_on < p_day),
    'called', (select count(distinct driver_id) from driver_payment_calls where (happened_at at time zone 'Africa/Kigali')::date = p_day and outcome not in ('car_taken', 'car_returned')),
    'cars', (select count(*) from vehicles),
    'stopped', (select coalesce(jsonb_agg(jsonb_build_object('plate', v.plate_number, 'state', v.idle_reason, 'since', v.idle_since) order by v.plate_number), '[]') from vehicles v
        where v.company_client_id is null and (v.idle_reason is not null or not exists (select 1 from drivers d where d.vehicle_id = v.id and d.contract_status <> 'ended'))),
    'repairs_late', (select coalesce(jsonb_agg(jsonb_build_object('plate', v.plate_number, 'due', r.due_on) order by r.due_on), '[]') from car_repairs r join vehicles v on v.id = r.vehicle_id where r.out_on is null and r.due_on < p_day),
    'checked', (select count(distinct vehicle_id) from car_checks where day between v_week and p_day));
end $$;

revoke all on function public.excuse_garage_days(), public.open_next_week_by_itself(), public.fleet_day_facts(date), public.car_accident_tell() from public, anon, authenticated;
grant execute on function public.excuse_garage_days(), public.open_next_week_by_itself(), public.fleet_day_facts(date) to service_role;
do $$
declare f text;
begin
  foreach f in array array['save_handover(jsonb)', 'save_car_check(jsonb)', 'open_repair(uuid, text, uuid, date, date, boolean)', 'move_repair(uuid, date, text)', 'close_repair(uuid, date, text)', 'car_papers()', 'fleet_scores(int)', 'start_fleet_meeting(text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated, service_role';
  end loop;
end $$;

insert into notification_rules (key, label, description, schedule_label, audience, phase, sort_order, area, in_app, email, delivery) values
  ('fleet_evening', 'Fleet: the evening report', 'Money in and out, owners not paid, cars not working and receipts missing. It writes itself.', 'Every day at 18:30', array['md'], 4, 662, 'Fleet & operations', true, true, 'instant'),
  ('fleet_owners_short', 'Fleet: not enough money for this week’s owners', 'What the owners need this week against what came in.', 'Tuesday at 12:00, only when money is short', array['md', 'resp:car_recovery'], 4, 663, 'Fleet & operations', true, true, 'instant'),
  ('fleet_papers', 'Fleet: car papers that end soon', 'Insurance and RURA: 30, 14 and 3 days before, and every Monday once ended.', 'Every day at 08:00, only when a paper needs it', array['resp:car_recovery'], 4, 664, 'Fleet & operations', true, true, 'instant')
on conflict (key) do nothing;
