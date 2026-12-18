-- Driver applications: an answer like "5 years" in Years driving no longer fails the whole application.
-- Keep only its digits (at most 2); dates that are not YYYY-MM-DD are left empty instead of failing.
CREATE OR REPLACE FUNCTION public.submit_driver_application(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    case when p->>'date_of_birth' ~ '^\d{4}-\d{2}-\d{2}$' then (p->>'date_of_birth')::date end, trim(p->>'national_id'), trim(p->>'licence_number'), trim(p->>'licence_category'), case when p->>'licence_expiry' ~ '^\d{4}-\d{2}-\d{2}$' then (p->>'licence_expiry')::date end,
    trim(p->>'district'), trim(p->>'sector'), trim(p->>'cell'), trim(p->>'village'), trim(p->>'address_detail'), nullif(trim(p->>'village_chief_name'), ''),
    trim(p->>'village_chief_phone'), trim(p->>'emergency_name'), trim(p->>'emergency_phone'), trim(p->>'emergency_relation'),
    nullif(left(regexp_replace(coalesce(p->>'years_driving', ''), '\D', '', 'g'), 2), '')::int, nullif(trim(p->>'other_apps'), ''), nullif(trim(p->>'heard_from'), ''),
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
end $function$;
