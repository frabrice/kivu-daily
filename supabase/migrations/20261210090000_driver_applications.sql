-- Driver applications.
--
-- A driver applies on the public page /apply (no account): their details,
-- where they live down to the village and its chief, someone to call when
-- they can't be reached, photos of their ID, licence and face, and that
-- they read the agreement. The moment they send it is the application date.
--
-- Fleet reviews it under Fleet -> Applications (accept, ask for something
-- missing, reject). "Start working" then creates the driver from it, puts
-- them on a car, records the first money (a payment spread over the days, or
-- collateral set aside), adds them to the open Recovery week from their start
-- day, and numbers their agreement; the agreement PDF is generated from it.

-- Who handles applications and agreements: the MD, Fleet and IT.
create or replace function public.fleet_staff() returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce(is_managing_director() or current_department_slug() in ('fleet', 'it'), false);
$$;
revoke all on function public.fleet_staff() from public, anon;
grant execute on function public.fleet_staff() to authenticated;

create table if not exists public.driver_applications (
  id uuid primary key default gen_random_uuid(),
  submitted_at timestamptz not null default now(),          -- the application date
  status text not null default 'new' check (status in ('new', 'reviewing', 'missing', 'accepted', 'rejected', 'started')),
  lang text not null default 'rw' check (lang in ('rw', 'en', 'fr')),
  full_name text not null,
  phone text not null,
  phone_alt text,
  email text,
  date_of_birth date,
  national_id text not null,
  licence_number text not null,
  licence_category text not null,
  licence_expiry date,
  district text not null,
  sector text not null,
  cell text not null,
  village text not null,
  address_detail text not null,                            -- exact location: house, landmark
  village_chief_name text,
  village_chief_phone text not null,
  emergency_name text not null,
  emergency_phone text not null,
  emergency_relation text not null,
  years_driving int,
  other_apps text,
  heard_from text,
  files jsonb not null default '{}',                         -- {id_front, id_back, licence_front, licence_back, photo}: storage paths
  agreement_name text not null,                              -- the name they typed to accept
  agreement_at timestamptz not null default now(),
  review_note text,                                          -- what is missing / why rejected
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  driver_id uuid references public.drivers(id) on delete set null,
  contract_number text unique,
  contract_terms jsonb,                                      -- what the agreement was generated from
  started_by uuid references public.profiles(id),
  started_at timestamptz
);
create index if not exists driver_applications_status on public.driver_applications (status, submitted_at desc);
alter table public.driver_applications enable row level security;
drop policy if exists driver_applications_read on public.driver_applications;
create policy driver_applications_read on public.driver_applications for select to authenticated using (fleet_staff());
drop policy if exists driver_applications_update on public.driver_applications;
create policy driver_applications_update on public.driver_applications for update to authenticated using (fleet_staff()) with check (fleet_staff());

-- Documents: a private bucket. Anyone may upload into incoming/ (the form
-- has no account), nobody but Fleet can read.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('driver-applications', 'driver-applications', false, 8388608, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists driver_applications_upload on storage.objects;
create policy driver_applications_upload on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'driver-applications' and name like 'incoming/%');
drop policy if exists driver_applications_files_read on storage.objects;
create policy driver_applications_files_read on storage.objects for select to authenticated
  using (bucket_id = 'driver-applications' and fleet_staff());

-- Sending an application (the public form). Limits: one per phone a day, and
-- 40 an hour in all, so the open form can't be flooded.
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
  where pr.is_active and (pr.role = 'managing_director' or d.slug = 'fleet');
  return v_id;
end $$;
revoke all on function public.submit_driver_application(jsonb) from public;
grant execute on function public.submit_driver_application(jsonb) to anon, authenticated;

-- Reviewing: accept, ask for something missing, reject, or back to review.
create or replace function public.review_driver_application(p_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not fleet_staff() then raise exception 'Only Fleet can review applications'; end if;
  if p_status not in ('reviewing', 'missing', 'accepted', 'rejected') then raise exception 'Unknown status'; end if;
  if p_status in ('missing', 'rejected') and nullif(trim(p_note), '') is null then raise exception 'Say what is missing or why'; end if;
  update driver_applications set status = p_status, review_note = nullif(trim(p_note), ''), reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_id and status <> 'started';
  if not found then raise exception 'This application has already started working'; end if;
end $$;
revoke all on function public.review_driver_application(uuid, text, text) from public, anon;
grant execute on function public.review_driver_application(uuid, text, text) to authenticated;

-- Agreement numbers: KR-DRV-2026-0001.
create sequence if not exists public.driver_agreement_seq;

-- Start working.
-- p: {model, shift day|night|full, rest_day, vehicle_id, start_date, daily, rhythm daily|weekly, outside_kigali,
--     money: {kind payment|collateral|none, amount, date, method momo|bank, bank}, lang}
create or replace function public.start_driver_from_application(p_id uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  a driver_applications;
  v_driver uuid;
  v_start date := (p->>'start_date')::date;
  v_daily numeric := (p->>'daily')::numeric;
  v_model text := p->>'model';
  v_vehicle uuid := nullif(p->>'vehicle_id', '')::uuid;
  v_shift text := nullif(p->>'shift', '');
  v_rest text := nullif(p->>'rest_day', '');
  v_kind text := coalesce(p->'money'->>'kind', 'none');
  v_amount numeric := coalesce(nullif(p->'money'->>'amount', '')::numeric, 0);
  v_paid_on date := coalesce(nullif(p->'money'->>'date', '')::date, v_start);
  v_plate text;
  v_number text;
  w recovery_weeks;
begin
  if not fleet_staff() then raise exception 'Only Fleet can start a driver'; end if;
  select * into a from driver_applications where id = p_id for update;
  if not found then raise exception 'Application not found'; end if;
  if a.status = 'started' then raise exception 'This driver has already started'; end if;
  if a.status <> 'accepted' then raise exception 'Accept the application first'; end if;
  if v_start is null then raise exception 'Choose the start date'; end if;
  if v_daily is null or v_daily <= 0 then raise exception 'Choose the daily rate'; end if;
  if v_model not in ('one_shift', 'both_shifts', 'solo_car') then raise exception 'Choose the model'; end if;
  if v_vehicle is not null and v_shift is null then raise exception 'Choose the shift'; end if;
  if v_kind in ('payment', 'collateral') and v_amount <= 0 then raise exception 'Enter the amount'; end if;
  if v_kind = 'payment' and coalesce(p->'money'->>'method', '') not in ('momo', 'bank') then raise exception 'How was it paid?'; end if;
  if v_vehicle is not null then
    select plate_number into v_plate from vehicles where id = v_vehicle;
    if exists (select 1 from drivers where vehicle_id = v_vehicle and contract_status = 'active' and stage not in ('inactive')
               and (shift = 'full' or v_shift = 'full' or shift = v_shift)) then
      raise exception 'That car (%) already has a driver on that shift', v_plate;
    end if;
  end if;

  insert into drivers (full_name, phone, phone_alt, email, license_number, license_expiry, stage, contract_status, vehicle_id, shift, rest_day,
    model, start_date, rate_history, collateral_amount, collateral_date, notes, created_by)
  values (a.full_name, a.phone, a.phone_alt, a.email, a.licence_number, a.licence_expiry, 'active', 'active', v_vehicle,
    case when v_vehicle is null then null else v_shift end, v_rest, v_model, v_start,
    jsonb_build_array(jsonb_build_object('from', v_start, 'daily', v_daily, 'model', v_model, 'rest_day', v_rest)),
    case when v_kind = 'collateral' then v_amount end, case when v_kind = 'collateral' then v_paid_on end,
    'From application of ' || to_char(a.submitted_at at time zone 'Africa/Kigali', 'FMDD Mon YYYY'), auth.uid())
  returning id into v_driver;

  -- The first money: a payment covers days at the rate; collateral is set aside on the driver.
  if v_kind = 'payment' then
    insert into driver_deposits (driver_id, amount, paid_date, payment_method, bank_name, covers, created_by)
    values (v_driver, v_amount, v_paid_on, p->'money'->>'method',
      case when p->'money'->>'method' = 'bank' then coalesce(nullif(trim(p->'money'->>'bank'), ''), 'Bank') end, 'days', auth.uid());
  end if;

  -- In the open Recovery week that holds the start day (or a later open week), from that day.
  for w in select * from recovery_weeks where status = 'open' and week_start + 6 >= v_start loop
    insert into recovery_driver_weeks (week_start, driver_id, vehicle_id, plate, daily_rate, carried, joined_on, carried_note, confirmed_by)
    values (w.week_start, v_driver, v_vehicle, v_plate, v_daily, 0, greatest(v_start, w.week_start), 'New driver', auth.uid())
    on conflict do nothing;
  end loop;

  v_number := 'KR-DRV-' || to_char(v_start, 'YYYY') || '-' || lpad(nextval('driver_agreement_seq')::text, 4, '0');
  update driver_applications set status = 'started', driver_id = v_driver, contract_number = v_number, started_by = auth.uid(), started_at = now(),
    contract_terms = p || jsonb_build_object('plate', v_plate, 'model_name', (select model from vehicles where id = v_vehicle), 'issued_on', (now() at time zone 'Africa/Kigali')::date)
  where id = p_id;
  return jsonb_build_object('driver_id', v_driver, 'contract_number', v_number);
end $$;
revoke all on function public.start_driver_from_application(uuid, jsonb) from public, anon;
grant execute on function public.start_driver_from_application(uuid, jsonb) to authenticated;

-- The MD's signature and the company stamp for agreements: only the MD and
-- Fleet can read them (they are never in the public site).
create table if not exists public.company_signing (
  key text primary key check (key in ('md_signature', 'company_stamp')),
  image text not null,          -- data:image/png;base64,...
  updated_at timestamptz not null default now()
);
alter table public.company_signing enable row level security;
drop policy if exists company_signing_read on public.company_signing;
create policy company_signing_read on public.company_signing for select to authenticated using (fleet_staff());
