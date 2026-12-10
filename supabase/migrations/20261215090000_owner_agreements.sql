-- Owner management agreements made in Kivu Daily (MD, 10 Dec 2026).
--
-- Finance (or the MD) fills in a form - the owner, their cars and the terms -
-- and Kivu Daily writes the agreement: Kivu Ride's letterhead, the MD's
-- signature and the stamp, in Kinyarwanda, English or French. Two ways of
-- managing a car:
--   guaranteed - the owner gets the daily rate for 6 days every week, even
--                when a driver misses (Kivu Ride carries the risk);
--   shared     - the owner gets the daily rate only for the days the driver
--                actually paid.
-- One year from the start date; then the parties sit together and decide
-- whether to renew.
--
-- The PDF issued (signed by the MD, stamped) and the copy the owner signs
-- both go in the private 'legal-docs' bucket. Uploading the signed copy also
-- files it as the owner's management agreement (contract_documents), so the
-- owner no longer shows as missing one.
--
-- What the agreement needs that Kivu Daily didn't keep yet is kept now: on
-- the owner (person or company, ID or TIN, who signs for a company, address,
-- language) and on the car (year, chassis number).

alter table public.vehicle_owners add column if not exists owner_type text not null default 'person' check (owner_type in ('person', 'company'));
alter table public.vehicle_owners add column if not exists national_id text;
alter table public.vehicle_owners add column if not exists tin text;
alter table public.vehicle_owners add column if not exists representative_name text;
alter table public.vehicle_owners add column if not exists representative_title text;
alter table public.vehicle_owners add column if not exists address text;
alter table public.vehicle_owners add column if not exists account_name text;
alter table public.vehicle_owners add column if not exists lang text check (lang in ('rw', 'en', 'fr'));

alter table public.vehicles add column if not exists year int check (year between 1980 and 2100);
alter table public.vehicles add column if not exists chassis_number text;

create or replace function public.owner_agreement_staff() returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce(is_managing_director() or current_department_slug() = 'finance', false);
$$;
revoke all on function public.owner_agreement_staff() from public, anon;
grant execute on function public.owner_agreement_staff() to authenticated;

create sequence if not exists public.owner_agreement_seq;

create table if not exists public.owner_agreements (
  id uuid primary key default gen_random_uuid(),
  number text not null,
  lang text not null check (lang in ('rw', 'en', 'fr')),
  owner_id uuid not null references public.vehicle_owners(id) on delete cascade,
  model text not null check (model in ('guaranteed', 'shared')),
  start_date date not null,
  end_date date not null,
  data jsonb not null,                       -- everything the agreement says, as issued
  issued_file text not null,                 -- signed by the MD and stamped
  status text not null default 'issued' check (status in ('issued', 'signed', 'replaced')),
  signed_file text,
  signed_at timestamptz,
  signed_uploaded_by uuid references public.profiles(id) on delete set null,
  document_id uuid references public.contract_documents(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists owner_agreements_owner on public.owner_agreements(owner_id);
alter table public.owner_agreements enable row level security;
drop policy if exists owner_agreements_read on public.owner_agreements;
create policy owner_agreements_read on public.owner_agreements for select to authenticated using (owner_agreement_staff());

create or replace function public.next_owner_agreement_number() returns text language plpgsql security definer set search_path to 'public' as $$
begin
  if not owner_agreement_staff() then raise exception 'Only Finance or the MD can do this'; end if;
  return 'KR-OWN-' || to_char(current_date, 'YYYY') || '-' || lpad(nextval('owner_agreement_seq')::text, 4, '0');
end $$;
revoke all on function public.next_owner_agreement_number() from public, anon;
grant execute on function public.next_owner_agreement_number() to authenticated;

-- Store an issued agreement, and keep the details it was made from on the
-- owner and the cars. An earlier one for the same owner, in the same
-- language, not signed yet, is replaced.
create or replace function public.issue_owner_agreement(p jsonb)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare
  v_id uuid;
  v_owner uuid := (p->>'owner_id')::uuid;
  o jsonb := p->'data'->'owner';
  c jsonb;
begin
  if not owner_agreement_staff() then raise exception 'Only Finance or the MD can do this'; end if;
  if coalesce(p->>'issued_file', '') not like 'owner_agreement_issued/%' then raise exception 'file'; end if;
  if nullif(p->>'number', '') is null or p->>'lang' not in ('rw', 'en', 'fr') or p->>'model' not in ('guaranteed', 'shared') then raise exception 'missing'; end if;
  if not exists (select 1 from vehicle_owners where id = v_owner) then raise exception 'Owner not found'; end if;

  update vehicle_owners set
    owner_type = coalesce(nullif(o->>'type', ''), owner_type),
    full_name = coalesce(nullif(trim(o->>'full_name'), ''), full_name),
    national_id = coalesce(nullif(trim(o->>'national_id'), ''), national_id),
    tin = coalesce(nullif(trim(o->>'tin'), ''), tin),
    representative_name = coalesce(nullif(trim(o->>'representative_name'), ''), representative_name),
    representative_title = coalesce(nullif(trim(o->>'representative_title'), ''), representative_title),
    address = coalesce(nullif(trim(o->>'address'), ''), address),
    phone = coalesce(nullif(trim(o->>'phone'), ''), phone),
    email = coalesce(nullif(trim(o->>'email'), ''), email),
    bank_name = coalesce(nullif(trim(p->'data'->'bank'->>'bank_name'), ''), bank_name),
    account_number = coalesce(nullif(trim(p->'data'->'bank'->>'account_number'), ''), account_number),
    account_name = coalesce(nullif(trim(p->'data'->'bank'->>'account_name'), ''), account_name),
    payment_day = coalesce(nullif(p->'data'->>'payDay', ''), payment_day),
    lang = p->>'lang',
    updated_at = now()
  where id = v_owner;

  for c in select * from jsonb_array_elements(coalesce(p->'data'->'cars', '[]'::jsonb)) loop
    if nullif(c->>'vehicle_id', '') is not null then
      update vehicles set
        year = coalesce(nullif(c->>'year', '')::int, year),
        chassis_number = coalesce(nullif(trim(c->>'chassis'), ''), chassis_number),
        updated_at = now()
      where id = (c->>'vehicle_id')::uuid and owner_id = v_owner;
    end if;
  end loop;

  update owner_agreements set status = 'replaced' where owner_id = v_owner and status = 'issued' and lang = p->>'lang';
  insert into owner_agreements (number, lang, owner_id, model, start_date, end_date, data, issued_file)
  values (p->>'number', p->>'lang', v_owner, p->>'model', (p->'data'->>'startDate')::date, (p->'data'->>'endDate')::date, p->'data', p->>'issued_file')
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.issue_owner_agreement(jsonb) from public, anon;
grant execute on function public.issue_owner_agreement(jsonb) to authenticated;

-- The copy the owner signed. It is also filed as the owner's management
-- agreement (signed by both, stamped), which clears "Agreement missing".
create or replace function public.attach_signed_owner_agreement(p_id uuid, p_file text, p_file_name text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare a owner_agreements; v_doc uuid;
begin
  if not owner_agreement_staff() then raise exception 'Only Finance or the MD can do this'; end if;
  if p_file not like 'owner_management_agreement/%' then raise exception 'file'; end if;
  select * into a from owner_agreements where id = p_id for update;
  if a.id is null then raise exception 'Agreement not found'; end if;
  if a.status = 'replaced' then raise exception 'This agreement was replaced; upload the signature on the newer one'; end if;
  insert into contract_documents (kind, owner_id, period_start, document_date, signed, stamped, file_path, file_name, notes)
  values ('owner_management_agreement', a.owner_id, a.start_date, (a.data->>'issuedOn')::date, true, true, p_file,
          coalesce(nullif(p_file_name, ''), a.number || '.pdf'), 'Agreement ' || a.number || ' made in Kivu Daily')
  returning id into v_doc;
  update owner_agreements set signed_file = p_file, signed_at = now(), signed_uploaded_by = auth.uid(), status = 'signed', document_id = v_doc
  where id = p_id;
end $$;
revoke all on function public.attach_signed_owner_agreement(uuid, text, text) from public, anon;
grant execute on function public.attach_signed_owner_agreement(uuid, text, text) to authenticated;
