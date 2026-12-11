-- The state of every car, for Fleet's daily follow-up. A car is "on the road"
-- when it has a driver and nothing is wrong; otherwise Fleet says what is
-- going on, whether or not a driver is on it: in the garage, maintenance,
-- battery or charging problem, accident, stopped for fines, rest day, waiting
-- for a driver, or something else. Every change is kept in car_state_log, so
-- the follow-up can see how long a car has been off the road and why.
--
-- The columns stay idle_reason / idle_note / idle_since (added by
-- 20261214090000_cars_without_driver); only the list widens, and the state
-- may now be set on a car that has a driver.

alter table vehicles drop constraint if exists vehicles_idle_reason_check;
alter table vehicles add constraint vehicles_idle_reason_check
  check (idle_reason in ('garage', 'maintenance', 'battery', 'accident', 'fines', 'rest_day', 'looking', 'other'));

create table if not exists car_state_log (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references vehicles(id) on delete cascade,
  state text,                -- null: back on the road / reason cleared
  note text,
  since date,
  set_by uuid references profiles(id) on delete set null,
  set_at timestamptz not null default now()
);
create index if not exists car_state_log_vehicle on car_state_log (vehicle_id, set_at desc);
alter table car_state_log enable row level security;
drop policy if exists car_state_log_read on car_state_log;
create policy car_state_log_read on car_state_log for select to authenticated using (fleet_staff());

-- Set or clear the car's state (null clears it: the car is fine).
create or replace function public.set_car_idle_reason(p_vehicle uuid, p_reason text, p_note text, p_since date)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_since date;
begin
  if not can_edit_fleet() then raise exception 'Only Fleet, IT or the MD can do this'; end if;
  if p_reason is not null and p_reason not in ('garage', 'maintenance', 'battery', 'accident', 'fines', 'rest_day', 'looking', 'other') then
    raise exception 'Unknown state';
  end if;
  if p_reason = 'other' and nullif(trim(p_note), '') is null then raise exception 'Say what is going on'; end if;
  if p_since > (now() at time zone 'Africa/Kigali')::date then raise exception 'The date can''t be in the future'; end if;
  v_since := case when p_reason is null then null else coalesce(p_since, (now() at time zone 'Africa/Kigali')::date) end;
  update vehicles set
    idle_reason = p_reason,
    idle_note = case when p_reason is null then null else nullif(trim(p_note), '') end,
    idle_since = v_since,
    idle_set_by = auth.uid(), idle_set_at = now(), updated_at = now()
  where id = p_vehicle;
  if not found then raise exception 'Car not found'; end if;
  insert into car_state_log (vehicle_id, state, note, since, set_by)
  values (p_vehicle, p_reason, case when p_reason is null then null else nullif(trim(p_note), '') end, coalesce(v_since, (now() at time zone 'Africa/Kigali')::date), auth.uid());
end $$;
revoke all on function public.set_car_idle_reason(uuid, text, text, date) from public, anon;
grant execute on function public.set_car_idle_reason(uuid, text, text, date) to authenticated;

-- Put an existing driver on a car. As before, except that only "waiting for
-- a driver" (and "rest day") is cleared: a car in the garage or with a
-- battery problem stays so until Fleet says it is fixed.
create or replace function public.put_driver_on_car(p_driver uuid, p_vehicle uuid, p_from date)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  d drivers;
  v_today date := (now() at time zone 'Africa/Kigali')::date;
  v_from date := coalesce(p_from, (now() at time zone 'Africa/Kigali')::date);
  v_prev date;
begin
  if not can_edit_fleet() then raise exception 'Only Fleet, IT or the MD can do this'; end if;
  if not exists (select 1 from vehicles where id = p_vehicle) then raise exception 'Car not found'; end if;
  select * into d from drivers where id = p_driver for update;
  if d.id is null then raise exception 'Driver not found'; end if;
  if d.contract_status = 'ended' then raise exception '% has no contract running', d.full_name; end if;
  if v_from > v_today then raise exception 'The date can''t be in the future'; end if;
  if exists (select 1 from drivers where vehicle_id = p_vehicle and id <> p_driver and contract_status <> 'ended') then
    raise exception 'This car already has a driver';
  end if;

  update drivers set vehicle_id = p_vehicle, shift = 'full',
    stage = case when stage in ('ready', 'raw') then 'active' else stage end, updated_at = now()
  where id = p_driver;

  select max(to_date) into v_prev from driver_car_assignments where driver_id = p_driver and to_date is not null;
  update driver_car_assignments
    set from_date = greatest(v_from, coalesce(v_prev + 1, v_from)), source = 'manual', updated_by = auth.uid(), updated_at = now()
  where driver_id = p_driver and to_date is null and vehicle_id = p_vehicle;

  if exists (select 1 from vehicles where id = p_vehicle and idle_reason in ('looking', 'rest_day')) then
    update vehicles set idle_reason = null, idle_note = null, idle_since = null, idle_set_by = auth.uid(), idle_set_at = now(), updated_at = now()
    where id = p_vehicle;
    insert into car_state_log (vehicle_id, state, note, since, set_by) values (p_vehicle, null, 'Driver put on the car', v_from, auth.uid());
  end if;
end $$;
revoke all on function public.put_driver_on_car(uuid, uuid, date) from public, anon;
grant execute on function public.put_driver_on_car(uuid, uuid, date) to authenticated;
