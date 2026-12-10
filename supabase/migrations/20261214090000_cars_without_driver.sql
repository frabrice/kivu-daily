-- Cars without a driver: say why (many fines, in the garage, rest day,
-- looking for a driver, other), and put an existing driver on a car from
-- the Cars page. Fleet, IT and the MD.

alter table vehicles add column if not exists idle_reason text
  check (idle_reason in ('fines', 'garage', 'rest_day', 'looking', 'other'));
alter table vehicles add column if not exists idle_note text;
alter table vehicles add column if not exists idle_since date;
alter table vehicles add column if not exists idle_set_by uuid references profiles(id) on delete set null;
alter table vehicles add column if not exists idle_set_at timestamptz;

create or replace function public.can_edit_fleet()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select is_managing_director() or coalesce(current_department_slug(), '') in ('fleet', 'it');
$$;
revoke all on function public.can_edit_fleet() from public, anon;
grant execute on function public.can_edit_fleet() to authenticated;

-- Why the car has no driver (null reason clears it).
create or replace function public.set_car_idle_reason(p_vehicle uuid, p_reason text, p_note text, p_since date)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not can_edit_fleet() then raise exception 'Only Fleet, IT or the MD can do this'; end if;
  if p_reason is not null and p_reason not in ('fines', 'garage', 'rest_day', 'looking', 'other') then raise exception 'Unknown reason'; end if;
  if p_reason = 'other' and nullif(trim(p_note), '') is null then raise exception 'Say why'; end if;
  update vehicles set
    idle_reason = p_reason,
    idle_note = case when p_reason is null then null else nullif(trim(p_note), '') end,
    idle_since = case when p_reason is null then null else coalesce(p_since, (now() at time zone 'Africa/Kigali')::date) end,
    idle_set_by = auth.uid(), idle_set_at = now(), updated_at = now()
  where id = p_vehicle;
  if not found then raise exception 'Car not found'; end if;
end $$;
revoke all on function public.set_car_idle_reason(uuid, text, text, date) from public, anon;
grant execute on function public.set_car_idle_reason(uuid, text, text, date) to authenticated;

-- Put an existing driver on a car, from a date (today or earlier). The car
-- must have no driver. A driver on another car leaves it. The car's
-- "why no driver" is cleared.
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

  -- The history row the trigger opened starts today: start it on the date given,
  -- but never before the end of the driver's previous car.
  select max(to_date) into v_prev from driver_car_assignments where driver_id = p_driver and to_date is not null;
  update driver_car_assignments
    set from_date = greatest(v_from, coalesce(v_prev + 1, v_from)), source = 'manual', updated_by = auth.uid(), updated_at = now()
  where driver_id = p_driver and to_date is null and vehicle_id = p_vehicle;

  update vehicles set idle_reason = null, idle_note = null, idle_since = null, idle_set_by = auth.uid(), idle_set_at = now(), updated_at = now()
  where id = p_vehicle;
end $$;
revoke all on function public.put_driver_on_car(uuid, uuid, date) from public, anon;
grant execute on function public.put_driver_on_car(uuid, uuid, date) to authenticated;
