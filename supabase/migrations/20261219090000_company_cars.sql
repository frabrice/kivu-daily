-- Cars working for a company (e.g. CEVR): no driver paying Kivu Ride every
-- day. The driver is paid monthly and the company pays for the trips. On
-- the Cars page such a car shows "Working for a company" with the company,
-- its driver, and this week's trips and fares (from the ride platform).
--
-- A company's work is ongoing (from a day, no end) or temporary (from - to).
-- Fleet makes a new company, or opens one, in one form: its terms, and its
-- cars with their drivers, picked from Kivu Daily (or a new driver's name).
-- A new company goes into Business's clients, so its trips can be billed.
--
-- The company driver is not put on the car as a daily driver
-- (drivers.vehicle_id): that keeps them out of Recovery's daily payments.

alter table business_clients add column if not exists fleet_term text check (fleet_term in ('ongoing', 'temporary'));
alter table business_clients add column if not exists fleet_from date;
alter table business_clients add column if not exists fleet_until date;

alter table vehicles add column if not exists company_client_id uuid references business_clients(id) on delete set null;
alter table vehicles add column if not exists company_driver_id uuid references drivers(id) on delete set null;
alter table vehicles add column if not exists company_since date;

-- The companies Fleet can choose from, with their terms and how many cars.
drop function if exists public.company_clients();
create function public.company_clients()
returns table (id uuid, name text, contact_name text, contact_phone text, fleet_term text, fleet_from date, fleet_until date, cars bigint)
language sql stable security definer set search_path to 'public' as $$
  select c.id, c.name, c.contact_name, c.contact_phone, c.fleet_term, c.fleet_from, c.fleet_until,
    (select count(*) from vehicles v where v.company_client_id = c.id)
  from business_clients c where fleet_staff() and c.status = 'active' order by c.name;
$$;
revoke all on function public.company_clients() from public, anon;
grant execute on function public.company_clients() to authenticated;

-- Make or update a company's work, and its cars, in one go.
-- p: { id?, name, contact_name, contact_phone, term: 'ongoing'|'temporary',
--      from, until?, cars: [{ vehicle_id, since?, driver_id? | new_driver_name?, new_driver_phone? }] }
-- A car's since: given, or the company's start (new company), or today (car added later).
-- The cars listed work for the company from its start; a car that worked
-- for it and isn't listed any more stops. A car working for another company
-- moves to this one. Returns the company's id.
create or replace function public.save_company_work(p jsonb)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare
  v_id uuid := nullif(p->>'id', '')::uuid;
  v_name text := trim(coalesce(p->>'name', ''));
  v_term text := p->>'term';
  v_from date := nullif(p->>'from', '')::date;
  v_until date := nullif(p->>'until', '')::date;
  v_today date := (now() at time zone 'Africa/Kigali')::date;
  v_car jsonb;
  v_vehicle uuid;
  v_driver uuid;
  v_keep uuid[] := '{}';
  v_note text;
  v_new boolean := (p->>'id') is null or p->>'id' = '';
  v_since date;
begin
  if not can_edit_fleet() then raise exception 'Only Fleet, IT or the MD can do this'; end if;
  if v_term not in ('ongoing', 'temporary') then raise exception 'Say if the work is ongoing or temporary'; end if;
  if v_from is null then raise exception 'Say from when'; end if;
  if v_term = 'temporary' and v_until is null then raise exception 'Say until when'; end if;
  if v_term = 'ongoing' then v_until := null; end if;
  if v_until < v_from then raise exception 'The end date is before the start'; end if;

  if v_id is null then
    if length(v_name) < 2 then raise exception 'Write the company''s name'; end if;
    if exists (select 1 from business_clients where lower(trim(name)) = lower(v_name)) then
      raise exception '% is already a company in Kivu Daily: open it from the list', v_name;
    end if;
    insert into business_clients (name, contact_name, contact_phone, notes, created_by, fleet_term, fleet_from, fleet_until)
    values (v_name, nullif(trim(p->>'contact_name'), ''), nullif(trim(p->>'contact_phone'), ''), 'Added from the Cars page', auth.uid(), v_term, v_from, v_until)
    returning id into v_id;
  else
    update business_clients set fleet_term = v_term, fleet_from = v_from, fleet_until = v_until,
      contact_name = coalesce(nullif(trim(p->>'contact_name'), ''), contact_name),
      contact_phone = coalesce(nullif(trim(p->>'contact_phone'), ''), contact_phone), updated_at = now()
    where id = v_id;
    if not found then raise exception 'Company not found'; end if;
    select name into v_name from business_clients where id = v_id;
  end if;

  for v_car in select * from jsonb_array_elements(coalesce(p->'cars', '[]'::jsonb)) loop
    v_vehicle := (v_car->>'vehicle_id')::uuid;
    if not exists (select 1 from vehicles where id = v_vehicle) then raise exception 'A car was not found'; end if;
    if v_vehicle = any(v_keep) then raise exception 'The same car is listed twice'; end if;
    v_keep := v_keep || v_vehicle;
    v_driver := nullif(v_car->>'driver_id', '')::uuid;
    if v_driver is null and length(trim(coalesce(v_car->>'new_driver_name', ''))) >= 3 then
      insert into drivers (full_name, phone, stage, contract_status, model, notes, created_by)
      values (trim(v_car->>'new_driver_name'), coalesce(trim(v_car->>'new_driver_phone'), ''), 'active', 'active', 'one_shift',
        'Company driver, paid monthly (' || v_name || ')', auth.uid())
      returning id into v_driver;
    end if;
    v_since := coalesce(nullif(v_car->>'since', '')::date, (select company_since from vehicles where id = v_vehicle and company_client_id = v_id),
      case when v_new then v_from else greatest(v_from, v_today) end);
    if v_since < v_from then raise exception 'A car can''t start before the company''s work starts'; end if;
    -- Log only what changed: a new car, another driver, or another company.
    if not exists (select 1 from vehicles where id = v_vehicle and company_client_id = v_id and company_driver_id is not distinct from v_driver) then
      v_note := v_name || coalesce(' · ' || (select full_name from drivers where id = v_driver), '')
        || coalesce(' · until ' || to_char(v_until, 'FMDD Mon YYYY'), ' · ongoing');
      insert into car_state_log (vehicle_id, state, note, since, set_by)
      values (v_vehicle, 'company', v_note, v_since, auth.uid());
    end if;
    update vehicles set company_since = v_since,
      company_client_id = v_id, company_driver_id = v_driver,
      idle_reason = null, idle_note = null, idle_since = null, idle_set_by = auth.uid(), idle_set_at = now(), updated_at = now()
    where id = v_vehicle;
  end loop;

  -- Cars no longer listed stop working for the company.
  insert into car_state_log (vehicle_id, state, note, since, set_by)
  select id, null, 'Stopped working for ' || v_name, v_today, auth.uid() from vehicles where company_client_id = v_id and not (id = any(v_keep));
  update vehicles set company_client_id = null, company_driver_id = null, company_since = null, updated_at = now()
  where company_client_id = v_id and not (id = any(v_keep));
  return v_id;
end $$;
revoke all on function public.save_company_work(jsonb) from public, anon;
grant execute on function public.save_company_work(jsonb) to authenticated;

-- Take one car off its company's work (from the car's state on the Cars page).
create or replace function public.end_car_company(p_vehicle uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not can_edit_fleet() then raise exception 'Only Fleet, IT or the MD can do this'; end if;
  insert into car_state_log (vehicle_id, state, note, since, set_by)
  select v.id, null, 'Stopped working for ' || c.name, (now() at time zone 'Africa/Kigali')::date, auth.uid()
  from vehicles v join business_clients c on c.id = v.company_client_id where v.id = p_vehicle;
  update vehicles set company_client_id = null, company_driver_id = null, company_since = null, updated_at = now() where id = p_vehicle;
end $$;
revoke all on function public.end_car_company(uuid) from public, anon;
grant execute on function public.end_car_company(uuid) to authenticated;

-- Each company car, its company (and terms) and driver, and its finished
-- trips between two days (by the car in Kivu Daily, or its plate): how many,
-- what they came to, and how many are already put on the company.
create or replace function public.company_cars(p_from date, p_to date)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select case when not fleet_staff() then '[]'::jsonb else coalesce(jsonb_agg(jsonb_build_object(
    'vehicle_id', v.id, 'client_id', v.company_client_id, 'client', c.name, 'since', v.company_since,
    'term', c.fleet_term, 'from', c.fleet_from, 'until', c.fleet_until,
    'driver_id', v.company_driver_id, 'driver', d.full_name, 'driver_phone', d.phone,
    'trips', coalesce(t.n, 0), 'fares', coalesce(t.fares, 0), 'tagged', coalesce(t.tagged, 0), 'tagged_fares', coalesce(t.tagged_fares, 0)
  )), '[]'::jsonb) end
  from vehicles v
  join business_clients c on c.id = v.company_client_id
  left join drivers d on d.id = v.company_driver_id
  left join lateral (
    select count(*) n, sum(pt.total_fare) fares,
      count(*) filter (where bct.trip_id is not null) tagged, sum(pt.total_fare) filter (where bct.trip_id is not null) tagged_fares
    from platform_trips pt
    left join business_client_trips bct on bct.trip_id = pt.id and bct.client_id = v.company_client_id
    where pt.status = 'completed'
      and (pt.kivu_vehicle_id = v.id or upper(replace(pt.vehicle_plate, ' ', '')) = upper(replace(v.plate_number, ' ', '')))
      and (pt.completed_at at time zone 'Africa/Kigali')::date between p_from and p_to
  ) t on true;
$$;
revoke all on function public.company_cars(date, date) from public, anon;
grant execute on function public.company_cars(date, date) to authenticated;
