-- The Call Center handles driver applications too (MD, 11 Dec 2026): they
-- review applications, start drivers working on a car and generate the
-- agreement, like Fleet.
--
-- They don't get all of drivers / vehicles / invoice settings: the page reads
-- only what it needs through two functions (the cars with who is on each,
-- and the company details printed on the agreement).

create or replace function public.fleet_staff() returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce(is_managing_director() or current_department_slug() in ('fleet', 'it', 'call_center'), false);
$$;

-- Cars for Start working: plate, model and the drivers on it now.
create or replace function public.application_cars()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not fleet_staff() then raise exception 'Not allowed'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', v.id, 'plate_number', v.plate_number, 'model', v.model,
      'drivers', coalesce((select jsonb_agg(jsonb_build_object('full_name', d.full_name, 'shift', d.shift))
                           from drivers d where d.vehicle_id = v.id and d.contract_status = 'active' and d.stage <> 'inactive'), '[]'))
      order by v.plate_number)
    from vehicles v), '[]');
end $$;
revoke all on function public.application_cars() from public, anon;
grant execute on function public.application_cars() to authenticated;

-- The company details printed on the agreement.
create or replace function public.agreement_company()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select case when fleet_staff() then (select jsonb_build_object('legal_name', legal_name, 'tin', tin, 'address', address, 'phone', phone, 'email', email, 'website', website)
    from invoice_settings limit 1) end;
$$;
revoke all on function public.agreement_company() from public, anon;
grant execute on function public.agreement_company() to authenticated;

-- New applications are announced to the Call Center as well.
create or replace function public.submit_driver_application(p jsonb)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare
  v_id uuid;
  v_phone text := regexp_replace(coalesce(p->>'phone', ''), '\D', '', 'g');
  k text;
begin
  foreach k in array array['full_name', 'phone', 'national_id', 'licence_number', 'licence_category', 'district', 'sector', 'cell', 'village',
    'address_detail', 'village_chief_phone', 'emergency_name', 'emergency_phone', 'emergency_relation', 'agreement_name'] loop
    if nullif(trim(p->>k), '') is null then raise exception 'missing: %', k; end if;
  end loop;
  if length(v_phone) < 9 then raise exception 'phone'; end if;
  foreach k in array array['id_front', 'id_back', 'licence_front', 'photo'] loop
    if coalesce(p->'files'->>k, '') not like 'incoming/%' then raise exception 'missing file: %', k; end if;
  end loop;
  if exists (select 1 from driver_applications where regexp_replace(phone, '\D', '', 'g') = v_phone and submitted_at > now() - interval '1 day') then
    raise exception 'already sent';
  end if;
  if (select count(*) from driver_applications where submitted_at > now() - interval '1 hour') >= 40 then
    raise exception 'busy';
  end if;

  insert into driver_applications (lang, full_name, phone, phone_alt, email, date_of_birth, national_id, licence_number, licence_category, licence_expiry,
    district, sector, cell, village, address_detail, village_chief_name, village_chief_phone, emergency_name, emergency_phone, emergency_relation,
    years_driving, other_apps, heard_from, files, agreement_name)
  values (coalesce(nullif(p->>'lang', ''), 'rw'), trim(p->>'full_name'), trim(p->>'phone'), nullif(trim(p->>'phone_alt'), ''), nullif(trim(p->>'email'), ''),
    nullif(p->>'date_of_birth', '')::date, trim(p->>'national_id'), trim(p->>'licence_number'), trim(p->>'licence_category'), nullif(p->>'licence_expiry', '')::date,
    trim(p->>'district'), trim(p->>'sector'), trim(p->>'cell'), trim(p->>'village'), trim(p->>'address_detail'), nullif(trim(p->>'village_chief_name'), ''),
    trim(p->>'village_chief_phone'), trim(p->>'emergency_name'), trim(p->>'emergency_phone'), trim(p->>'emergency_relation'),
    nullif(p->>'years_driving', '')::int, nullif(trim(p->>'other_apps'), ''), nullif(trim(p->>'heard_from'), ''),
    jsonb_strip_nulls(jsonb_build_object('id_front', p->'files'->>'id_front', 'id_back', p->'files'->>'id_back', 'licence_front', p->'files'->>'licence_front',
      'licence_back', nullif(p->'files'->>'licence_back', ''), 'photo', p->'files'->>'photo')),
    trim(p->>'agreement_name'))
  returning id into v_id;

  insert into notifications (user_id, type, title, message, link, tone, dedupe_key)
  select pr.id, 'driver_application', 'New driver application', trim(p->>'full_name') || ' applied to drive with Kivu Ride.',
    '/fleet/applications?app=' || v_id, 'info', 'driver-application-' || v_id || '-' || pr.id
  from profiles pr left join departments d on d.id = pr.department_id
  where pr.is_active and (pr.role = 'managing_director' or d.slug in ('fleet', 'call_center'));
  return v_id;
end $$;
revoke all on function public.submit_driver_application(jsonb) from public;
grant execute on function public.submit_driver_application(jsonb) to anon, authenticated;
