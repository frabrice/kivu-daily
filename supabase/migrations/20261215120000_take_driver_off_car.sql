-- Taking a driver off a car, safely (MD, 15 Dec 2026). Fleet, IT, Finance,
-- anyone with Recovery access and Administration can (recovery_staff). Cars → ⋯ → Remove
-- the driver: pick the last day they had the car and why. Their stretch in
-- the car's history closes on that day with the reason, and the car shows
-- "Waiting for a driver" (or "Garage") from the next day. The driver keeps
-- their contract: they still owe their daily payment until it's paused or
-- ended. Moving a driver to another car now also marks the car they left
-- and writes the move into that car's history.

create or replace function public.take_driver_off_car(p_driver uuid, p_last_day date, p_reason text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  d drivers;
  v_today date := (now() at time zone 'Africa/Kigali')::date;
  v_car uuid;
  v_row uuid;
  v_from date;
  v_label text := case p_reason
    when 'garage' then 'The car is going to the garage'
    when 'payments' then 'Not paying'
    when 'conduct' then 'Conduct or safety'
    when 'driver_left' then 'The driver left or stopped'
    when 'rest' then 'Days off or resting'
    when 'other' then 'Other' end;
  v_why text;
begin
  if not recovery_staff() then raise exception 'Only Recovery, Fleet or Administration can do this'; end if;
  select * into d from drivers where id = p_driver for update;
  if d.id is null then raise exception 'Driver not found'; end if;
  if d.vehicle_id is null then raise exception '% is not on a car', d.full_name; end if;
  if v_label is null then raise exception 'Pick why the driver is taken off the car'; end if;
  if p_reason = 'other' and nullif(trim(p_note), '') is null then raise exception 'Say why the driver is taken off the car'; end if;
  if p_last_day is null or p_last_day > v_today then raise exception 'The last day can''t be in the future'; end if;
  v_car := d.vehicle_id;
  select id, from_date into v_row, v_from from driver_car_assignments
   where driver_id = p_driver and vehicle_id = v_car and to_date is null order by from_date desc limit 1;
  if v_from is not null and p_last_day < v_from then
    raise exception '% has been on this car since %: the last day can''t be before that', d.full_name, to_char(v_from, 'DD Mon YYYY');
  end if;
  v_why := 'Taken off: ' || v_label || coalesce(' · ' || nullif(trim(p_note), ''), '');

  -- The history row closes itself (track_driver_car); then set its real last day and why.
  update drivers set vehicle_id = null, updated_at = now() where id = p_driver;
  if v_row is not null then
    update driver_car_assignments set to_date = p_last_day, note = v_why, source = 'manual', updated_by = auth.uid(), updated_at = now()
     where id = v_row;
  end if;

  -- No driver left on the car: it waits for one (or is in the garage) from the next day.
  if not exists (select 1 from drivers where vehicle_id = v_car and contract_status <> 'ended') then
    update vehicles set idle_reason = case when p_reason = 'garage' then 'garage' else 'looking' end,
      idle_note = d.full_name || ' taken off: ' || v_label || coalesce(' · ' || nullif(trim(p_note), ''), ''),
      idle_since = p_last_day + 1, idle_set_by = auth.uid(), idle_set_at = now(), updated_at = now()
     where id = v_car and (idle_reason is null or idle_reason in ('looking', 'rest_day'));
    insert into car_state_log (vehicle_id, state, note, since, set_by)
    values (v_car, case when p_reason = 'garage' then 'garage' else 'looking' end, d.full_name || ' taken off: ' || v_label, p_last_day + 1, auth.uid());
  end if;
end $$;
revoke all on function public.take_driver_off_car(uuid, date, text, text) from public, anon;
grant execute on function public.take_driver_off_car(uuid, date, text, text) to authenticated;

-- Putting a driver on a car: unchanged, plus the car they leave (if any) is
-- marked waiting for a driver and its history says where they went.
create or replace function public.put_driver_on_car(p_driver uuid, p_vehicle uuid, p_from date)
returns void language plpgsql security definer set search_path = public as $$
declare
  d drivers;
  v_today date := (now() at time zone 'Africa/Kigali')::date;
  v_from date := coalesce(p_from, (now() at time zone 'Africa/Kigali')::date);
  v_prev date;
  v_old uuid;
  v_plate text;
begin
  if not can_edit_fleet() then raise exception 'Only Fleet, IT or Administration can do this'; end if;
  if not exists (select 1 from vehicles where id = p_vehicle) then raise exception 'Car not found'; end if;
  select * into d from drivers where id = p_driver for update;
  if d.id is null then raise exception 'Driver not found'; end if;
  if d.contract_status = 'ended' then raise exception '% has no contract running', d.full_name; end if;
  if v_from > v_today then raise exception 'The date can''t be in the future'; end if;
  if exists (select 1 from drivers where vehicle_id = p_vehicle and id <> p_driver and contract_status <> 'ended') then
    raise exception 'This car already has a driver';
  end if;
  v_old := case when d.vehicle_id is distinct from p_vehicle then d.vehicle_id end;
  select plate_number into v_plate from vehicles where id = p_vehicle;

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

  -- The car they left.
  if v_old is not null then
    update driver_car_assignments set note = coalesce(note, 'Moved to ' || v_plate), updated_by = auth.uid(), updated_at = now()
     where id = (select id from driver_car_assignments where driver_id = p_driver and vehicle_id = v_old order by from_date desc limit 1);
    if not exists (select 1 from drivers where vehicle_id = v_old and contract_status <> 'ended') then
      update vehicles set idle_reason = 'looking', idle_note = d.full_name || ' moved to ' || v_plate,
        idle_since = v_today, idle_set_by = auth.uid(), idle_set_at = now(), updated_at = now()
       where id = v_old and idle_reason is null;
      insert into car_state_log (vehicle_id, state, note, since, set_by)
      values (v_old, 'looking', d.full_name || ' moved to ' || v_plate, v_today, auth.uid());
    end if;
  end if;
end $$;
