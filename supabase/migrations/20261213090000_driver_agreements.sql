-- Driver agreements kept on file (MD, Dec 2026).
--
-- 1. Finance works on Fleet → Applications too (with Fleet, IT and the
--    Call Center).
-- 2. Every driver agreement Kivu Daily issues is stored: the PDF already
--    signed by the MD and stamped, then the copy the driver signed, uploaded
--    back. An agreement can come from an application (Start working) or be
--    made directly on Fleet → Driver agreements, for a driver already
--    working or anyone else, by filling in the details.

create or replace function public.fleet_staff() returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce(is_managing_director() or current_department_slug() in ('fleet', 'it', 'call_center', 'finance'), false);
$$;

create table if not exists public.driver_agreements (
  id uuid primary key default gen_random_uuid(),
  number text not null,
  lang text not null check (lang in ('rw', 'en', 'fr')),
  driver_name text not null,
  driver_phone text,
  driver_id uuid references public.drivers(id) on delete set null,
  application_id uuid references public.driver_applications(id) on delete set null,
  data jsonb not null,                       -- everything the agreement says, as issued
  issued_file text not null,                 -- signed by the MD and stamped
  status text not null default 'issued' check (status in ('issued', 'signed', 'replaced')),
  signed_file text,
  signed_at timestamptz,
  signed_uploaded_by uuid references public.profiles(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists driver_agreements_number on public.driver_agreements(number);
create index if not exists driver_agreements_driver on public.driver_agreements(driver_id);
alter table public.driver_agreements enable row level security;
drop policy if exists driver_agreements_read on public.driver_agreements;
create policy driver_agreements_read on public.driver_agreements for select to authenticated using (fleet_staff());

-- A number for an agreement made directly (applications get theirs at Start working).
create or replace function public.next_driver_agreement_number() returns text language plpgsql security definer set search_path to 'public' as $$
begin
  if not fleet_staff() then raise exception 'Not allowed'; end if;
  return 'KR-DRV-' || to_char(current_date, 'YYYY') || '-' || lpad(nextval('driver_agreement_seq')::text, 4, '0');
end $$;
revoke all on function public.next_driver_agreement_number() from public, anon;
grant execute on function public.next_driver_agreement_number() to authenticated;

-- Store an issued agreement. Earlier ones for the same driver or application,
-- in the same language, not signed yet, are replaced.
create or replace function public.issue_driver_agreement(p jsonb)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid; v_driver uuid := nullif(p->>'driver_id', '')::uuid; v_app uuid := nullif(p->>'application_id', '')::uuid;
begin
  if not fleet_staff() then raise exception 'Not allowed'; end if;
  if coalesce(p->>'issued_file', '') not like 'issued/%' then raise exception 'file'; end if;
  if nullif(trim(p->>'driver_name'), '') is null or nullif(p->>'number', '') is null then raise exception 'missing'; end if;
  update driver_agreements set status = 'replaced'
  where status = 'issued' and lang = p->>'lang'
    and ((v_driver is not null and driver_id = v_driver) or (v_app is not null and application_id = v_app) or number = p->>'number');
  insert into driver_agreements (number, lang, driver_name, driver_phone, driver_id, application_id, data, issued_file)
  values (p->>'number', p->>'lang', trim(p->>'driver_name'), nullif(trim(p->>'driver_phone'), ''), v_driver, v_app, p->'data', p->>'issued_file')
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.issue_driver_agreement(jsonb) from public, anon;
grant execute on function public.issue_driver_agreement(jsonb) to authenticated;

-- The copy the driver signed, scanned or photographed, uploaded by staff.
create or replace function public.attach_signed_driver_agreement(p_id uuid, p_file text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not fleet_staff() then raise exception 'Not allowed'; end if;
  if p_file not like 'signed/%' then raise exception 'file'; end if;
  update driver_agreements set signed_file = p_file, signed_at = now(), signed_uploaded_by = auth.uid(), status = 'signed'
  where id = p_id and status <> 'replaced';
  if not found then raise exception 'This agreement was replaced; upload the signature on the newer one'; end if;
end $$;
revoke all on function public.attach_signed_driver_agreement(uuid, text) from public, anon;
grant execute on function public.attach_signed_driver_agreement(uuid, text) to authenticated;

-- Drivers working now, with what an agreement needs (and their application, if any),
-- for staff who can't read the drivers table themselves.
create or replace function public.agreement_drivers()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not fleet_staff() then raise exception 'Not allowed'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', d.id, 'full_name', d.full_name, 'phone', d.phone, 'phone_alt', d.phone_alt, 'licence_number', d.license_number,
      'start_date', d.start_date, 'model', d.model, 'rest_day', d.rest_day, 'rate_history', d.rate_history,
      'collateral_amount', d.collateral_amount, 'plate', v.plate_number, 'car_model', v.model,
      'application', (select to_jsonb(a) - 'files' - 'review_note' from driver_applications a where a.driver_id = d.id order by a.submitted_at desc limit 1)
    ) order by d.full_name)
    from drivers d left join vehicles v on v.id = d.vehicle_id
    where d.contract_status = 'active' and d.stage <> 'inactive'), '[]');
end $$;
revoke all on function public.agreement_drivers() from public, anon;
grant execute on function public.agreement_drivers() to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('driver-agreements', 'driver-agreements', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;
drop policy if exists driver_agreements_files_read on storage.objects;
create policy driver_agreements_files_read on storage.objects for select to authenticated
  using (bucket_id = 'driver-agreements' and fleet_staff());
drop policy if exists driver_agreements_files_write on storage.objects;
create policy driver_agreements_files_write on storage.objects for insert to authenticated
  with check (bucket_id = 'driver-agreements' and fleet_staff());

-- Agreement numbers carry on from the last one actually issued.
select setval('public.driver_agreement_seq',
  coalesce((select max(split_part(contract_number, '-', 4)::int) from public.driver_applications where contract_number ~ '^KR-DRV-\d{4}-\d+$'), 0) + 1, false);
