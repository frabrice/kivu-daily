-- Recovery › This week: "Add a driver" can now find anyone who was ever in
-- Kivu Daily, fill in what their file is missing, put them on a car and
-- set the day they started, in one go (Administration, 21 Dec 2026).

-- 1. Putting a driver on a car: Recovery too, not only Fleet, IT and
-- Administration. The rest of put_driver_on_car is unchanged.
CREATE OR REPLACE FUNCTION public.put_driver_on_car(p_driver uuid, p_vehicle uuid, p_from date, p_shift text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  -- Recovery too (Administration, 21 Dec 2026): they put a driver on a car from Recovery › This week.
  if not (can_edit_fleet() or recovery_staff()) then raise exception 'Only Fleet, Recovery, IT or Administration can do this'; end if;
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
end $function$;

-- 2. A driver's missing details, their model and the day they started.
-- Only fills what is given; the model and the start date only for a
-- driver who never started (a running contract changes on the driver page).
create or replace function public.recovery_driver_details(
  p_driver uuid, p_phone text default null, p_phone_alt text default null,
  p_licence text default null, p_licence_expiry date default null,
  p_model text default null, p_start date default null)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  d drivers;
  v_today date := (now() at time zone 'Africa/Kigali')::date;
begin
  if not (can_edit_fleet() or recovery_staff()) then raise exception 'Only Fleet, Recovery, IT or Administration can do this'; end if;
  select * into d from drivers where id = p_driver for update;
  if d.id is null then raise exception 'Driver not found'; end if;
  if d.contract_status = 'ended' then raise exception '%''s contract ended: start a new one on their page', d.full_name; end if;
  if p_start is not null and p_start > v_today then raise exception 'The start date can''t be in the future'; end if;
  if nullif(trim(p_model), '') is not null and d.start_date is null
     and not exists (select 1 from driver_models where key = p_model and active) then
    raise exception 'Unknown model %', p_model;
  end if;

  update drivers set
    phone = coalesce(nullif(trim(p_phone), ''), phone),
    phone_alt = coalesce(nullif(trim(p_phone_alt), ''), phone_alt),
    license_number = coalesce(nullif(trim(p_licence), ''), license_number),
    license_expiry = coalesce(p_licence_expiry, license_expiry),
    model = case when start_date is null and nullif(trim(p_model), '') is not null then p_model else model end,
    start_date = coalesce(start_date, p_start),
    updated_at = now()
  where id = p_driver;
end;
$function$;

revoke all on function public.recovery_driver_details(uuid, text, text, text, date, text, date) from public, anon;
grant execute on function public.recovery_driver_details(uuid, text, text, text, date, text, date) to authenticated;
