-- Putting a one-shift driver on a car (MD, 15 Dec 2026): "Put a driver on"
-- always gave the whole car, which a one-shift driver can't have ("One shift
-- is the day or the night shift, not the whole car"). Now the day or night
-- seat is chosen (or kept from the driver's last shift), and a car with one
-- shift filled can take a driver on the other.

drop function if exists public.put_driver_on_car(uuid, uuid, date);
create or replace function public.put_driver_on_car(p_driver uuid, p_vehicle uuid, p_from date, p_shift text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  d drivers;
  v_today date := (now() at time zone 'Africa/Kigali')::date;
  v_from date := coalesce(p_from, (now() at time zone 'Africa/Kigali')::date);
  v_prev date;
  v_old uuid;
  v_plate text;
  m driver_models;
  v_shift text;
  v_taken text;
begin
  if not can_edit_fleet() then raise exception 'Only Fleet, IT or Administration can do this'; end if;
  if not exists (select 1 from vehicles where id = p_vehicle) then raise exception 'Car not found'; end if;
  select * into d from drivers where id = p_driver for update;
  if d.id is null then raise exception 'Driver not found'; end if;
  if d.contract_status = 'ended' then raise exception '% has no contract running', d.full_name; end if;
  if v_from > v_today then raise exception 'The date can''t be in the future'; end if;
  select * into m from driver_models where key = d.model;
  -- The seat: the whole car, or the day or night shift for a one-shift driver.
  if m.whole_car then v_shift := 'full';
  else
    v_shift := coalesce(nullif(p_shift, ''), case when d.shift in ('day', 'night') then d.shift end);
    if v_shift is null or v_shift not in ('day', 'night') then raise exception 'Pick the day or the night shift for %', d.full_name; end if;
  end if;
  select full_name into v_taken from drivers
   where vehicle_id = p_vehicle and id <> p_driver and contract_status <> 'ended'
     and (v_shift = 'full' or shift = 'full' or shift = v_shift or shift is null) limit 1;
  if v_taken is not null then
    raise exception '%', case when v_shift = 'full' then 'This car already has a driver: ' || v_taken
      else 'The ' || v_shift || ' shift on this car is taken by ' || v_taken end;
  end if;
  v_old := case when d.vehicle_id is distinct from p_vehicle then d.vehicle_id end;
  select plate_number into v_plate from vehicles where id = p_vehicle;

  update drivers set vehicle_id = p_vehicle, shift = v_shift,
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
revoke all on function public.put_driver_on_car(uuid, uuid, date, text) from public, anon;
grant execute on function public.put_driver_on_car(uuid, uuid, date, text) to authenticated;
