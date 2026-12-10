-- Staff: employment details, contracts and salary payments (MD, Dec 2026).
--
-- The MD and Finance fill each employee's details on Finance → Staff
-- (the existing payroll_employees list): email, the title shown on the
-- website, probation or full-time, net monthly salary, incentives, pay day.
-- From them Kivu Daily drafts the employment contract, already carrying the
-- MD's signature and stamp; the employee downloads it from "My contract &
-- pay", signs it and uploads it back; the MD or Finance confirms it.
-- Each salary payment is recorded as it is made, so everyone sees what has
-- been paid and what is due. Salaries are NET: Kivu Ride pays PAYE, RSSB
-- and (full-time) medical insurance on top.
--
-- Employees only ever see their own record, through my_employment().

create or replace function public.staff_admin() returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce(is_managing_director() or current_department_slug() = 'finance', false);
$$;
revoke all on function public.staff_admin() from public, anon;
grant execute on function public.staff_admin() to authenticated;

-- ------------------------------------------------------------ 1. employment details
alter table public.payroll_employees
  add column if not exists email text,
  add column if not exists phone text,
  add column if not exists national_id text,
  add column if not exists address text,
  add column if not exists title text,                       -- as shown on the website
  add column if not exists employment_type text not null default 'full_time',
  add column if not exists probation_end date,
  add column if not exists incentives numeric not null default 0,
  add column if not exists incentives_note text,
  add column if not exists pay_day int,                       -- null = the shared payroll day
  add column if not exists payment_method text,               -- e.g. "Bank of Kigali" / "MTN MoMo"
  add column if not exists salary_from date,                  -- (unused for now)
  add column if not exists pay_lag int not null default 0,     -- 0: a month is paid within it; 1: paid in the following month
  add column if not exists pay_setup_at timestamptz;           -- when the months already paid and the next pay date were recorded

alter table public.payroll_employees drop constraint if exists payroll_employees_type_check;
alter table public.payroll_employees add constraint payroll_employees_type_check check (employment_type in ('probation', 'full_time'));
alter table public.payroll_employees drop constraint if exists payroll_employees_pay_day_check;
alter table public.payroll_employees add constraint payroll_employees_pay_day_check check (pay_day is null or pay_day between 1 and 31);
alter table public.payroll_employees drop constraint if exists payroll_employees_pay_lag_check;
alter table public.payroll_employees add constraint payroll_employees_pay_lag_check check (pay_lag in (0, 1));
alter table public.payroll_employees drop constraint if exists payroll_employees_probation_check;
alter table public.payroll_employees add constraint payroll_employees_probation_check check (employment_type <> 'probation' or probation_end is not null) not valid;

-- An employee with a Kivu Daily login is linked to it by email.
create or replace function public.payroll_employee_link() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  new.email := nullif(lower(trim(new.email)), '');
  if new.email is not null and (new.linked_profile_id is null or tg_op = 'UPDATE' and new.email is distinct from old.email) then
    new.linked_profile_id := coalesce((select id from profiles where lower(email) = new.email limit 1), new.linked_profile_id);
  end if;
  return new;
end $$;
drop trigger if exists payroll_employee_link on public.payroll_employees;
create trigger payroll_employee_link before insert or update of email on public.payroll_employees
  for each row execute function public.payroll_employee_link();

-- Fill emails from the logins already linked.
update public.payroll_employees pe set email = lower(p.email)
from profiles p where p.id = pe.linked_profile_id and pe.email is null;

-- ------------------------------------------------------------ 2. contracts
create sequence if not exists public.staff_contract_seq;

create table if not exists public.staff_contracts (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.payroll_employees(id) on delete cascade,
  number text not null unique,
  issued_on date not null default current_date,
  terms jsonb not null,                    -- what the contract says, frozen when issued
  issued_file text not null,               -- the PDF with the MD's signature and stamp
  status text not null default 'issued' check (status in ('issued', 'signed', 'confirmed', 'replaced')),
  signed_file text,
  signed_at timestamptz,
  confirmed_by uuid references public.profiles(id) on delete set null,
  confirmed_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists staff_contracts_employee on public.staff_contracts(employee_id, created_at desc);
alter table public.staff_contracts enable row level security;
drop policy if exists staff_contracts_admin on public.staff_contracts;
create policy staff_contracts_admin on public.staff_contracts for select to authenticated using (staff_admin());

-- Issue a contract: numbered KR-EMP-YYYY-NNN; earlier contracts are replaced.
create or replace function public.issue_staff_contract(p_employee uuid, p_number text, p_terms jsonb, p_file text)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid; v_profile uuid; v_name text;
begin
  if not staff_admin() then raise exception 'Only the MD or Finance can issue staff contracts'; end if;
  if p_file not like p_employee::text || '/%' then raise exception 'file'; end if;
  update staff_contracts set status = 'replaced' where employee_id = p_employee and status <> 'replaced';
  insert into staff_contracts (employee_id, number, terms, issued_file) values (p_employee, p_number, p_terms, p_file) returning id into v_id;
  select linked_profile_id, full_name into v_profile, v_name from payroll_employees where id = p_employee;
  if v_profile is not null then
    insert into notifications (user_id, type, title, message, link, tone, dedupe_key)
    values (v_profile, 'staff_contract', 'Your employment contract is ready', 'Download it, sign it and upload the signed copy.', '/me/employment', 'info', 'staff-contract-' || v_id);
  end if;
  return v_id;
end $$;
revoke all on function public.issue_staff_contract(uuid, text, jsonb, text) from public, anon;
grant execute on function public.issue_staff_contract(uuid, text, jsonb, text) to authenticated;

create or replace function public.next_staff_contract_number() returns text language plpgsql security definer set search_path to 'public' as $$
begin
  if not staff_admin() then raise exception 'Not allowed'; end if;
  return 'KR-EMP-' || to_char(current_date, 'YYYY') || '-' || lpad(nextval('staff_contract_seq')::text, 3, '0');
end $$;
revoke all on function public.next_staff_contract_number() from public, anon;
grant execute on function public.next_staff_contract_number() to authenticated;

-- The employee uploads the signed copy.
create or replace function public.submit_signed_staff_contract(p_contract uuid, p_file text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare c record;
begin
  select sc.*, pe.full_name, pe.linked_profile_id into c from staff_contracts sc join payroll_employees pe on pe.id = sc.employee_id where sc.id = p_contract;
  if c.id is null or c.linked_profile_id is distinct from auth.uid() then raise exception 'Not your contract'; end if;
  if c.status not in ('issued', 'signed') then raise exception 'This contract can no longer be signed'; end if;
  if p_file not like c.employee_id::text || '/signed-%' then raise exception 'file'; end if;
  update staff_contracts set signed_file = p_file, signed_at = now(), status = 'signed' where id = p_contract;
  insert into notifications (user_id, type, title, message, link, tone, dedupe_key)
  select pr.id, 'staff_contract', 'Signed contract to check', c.full_name || ' uploaded their signed contract ' || c.number || '.',
    '/finance/staff?employee=' || c.employee_id, 'info', 'staff-contract-signed-' || p_contract || '-' || pr.id || '-' || extract(epoch from now())::bigint
  from profiles pr left join departments d on d.id = pr.department_id
  where pr.is_active and (pr.role = 'managing_director' or d.slug = 'finance');
end $$;
revoke all on function public.submit_signed_staff_contract(uuid, text) from public, anon;
grant execute on function public.submit_signed_staff_contract(uuid, text) to authenticated;

-- The MD or Finance confirms the signed copy is right (or sends it back).
create or replace function public.review_signed_staff_contract(p_contract uuid, p_ok boolean, p_note text default null)
returns void language plpgsql security definer set search_path to 'public' as $$
declare c record;
begin
  if not staff_admin() then raise exception 'Only the MD or Finance can confirm contracts'; end if;
  select sc.*, pe.linked_profile_id into c from staff_contracts sc join payroll_employees pe on pe.id = sc.employee_id where sc.id = p_contract;
  if c.status <> 'signed' then raise exception 'Nothing signed to check'; end if;
  if p_ok then
    update staff_contracts set status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = now() where id = p_contract;
  else
    update staff_contracts set status = 'issued', signed_file = null, signed_at = null where id = p_contract;
  end if;
  if c.linked_profile_id is not null then
    insert into notifications (user_id, type, title, message, link, tone, dedupe_key)
    values (c.linked_profile_id, 'staff_contract',
      case when p_ok then 'Your signed contract is confirmed' else 'Please upload your signed contract again' end,
      case when p_ok then 'Kivu Ride has your signed contract ' || c.number || '.' else coalesce(nullif(trim(p_note), ''), 'The signed copy could not be accepted.') end,
      '/me/employment', case when p_ok then 'success' else 'warning' end, 'staff-contract-review-' || p_contract || '-' || extract(epoch from now())::bigint);
  end if;
end $$;
revoke all on function public.review_signed_staff_contract(uuid, boolean, text) from public, anon;
grant execute on function public.review_signed_staff_contract(uuid, boolean, text) to authenticated;

-- ------------------------------------------------------------ 3. salary payments
create table if not exists public.staff_salary_payments (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.payroll_employees(id) on delete cascade,
  period date not null check (extract(day from period) = 1),   -- the month it pays
  kind text not null default 'salary' check (kind in ('salary', 'incentive', 'other')),
  amount numeric not null check (amount > 0),
  paid_on date not null default current_date,
  method text,
  reference text,
  note text,
  source text not null default 'recorded' check (source in ('recorded', 'setup')),   -- setup: months already paid before Kivu Daily
  recorded_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists staff_salary_payments_employee on public.staff_salary_payments(employee_id, period);
alter table public.staff_salary_payments enable row level security;
drop policy if exists staff_salary_payments_read on public.staff_salary_payments;
create policy staff_salary_payments_read on public.staff_salary_payments for select to authenticated using (staff_admin());
drop policy if exists staff_salary_payments_insert on public.staff_salary_payments;
create policy staff_salary_payments_insert on public.staff_salary_payments for insert to authenticated with check (staff_admin());
drop policy if exists staff_salary_payments_update on public.staff_salary_payments;
create policy staff_salary_payments_update on public.staff_salary_payments for update to authenticated using (staff_admin()) with check (staff_admin());
drop policy if exists staff_salary_payments_delete on public.staff_salary_payments;
create policy staff_salary_payments_delete on public.staff_salary_payments for delete to authenticated using (staff_admin());

-- Tell the employee when their pay is recorded.
create or replace function public.staff_salary_paid_notify() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_profile uuid;
begin
  if new.source = 'setup' then return new; end if;
  select linked_profile_id into v_profile from payroll_employees where id = new.employee_id;
  if v_profile is not null then
    insert into notifications (user_id, type, title, message, link, tone, dedupe_key)
    values (v_profile, 'staff_salary', 'Payment recorded',
      to_char(new.amount, 'FM999,999,999') || ' RWF ' || case new.kind when 'salary' then 'salary' when 'incentive' then 'incentive' else 'payment' end
        || ' for ' || to_char(new.period, 'FMMonth YYYY') || ', paid on ' || to_char(new.paid_on, 'FMDD Mon') || '.',
      '/me/employment', 'success', 'staff-salary-' || new.id);
  end if;
  return new;
end $$;
drop trigger if exists staff_salary_paid_notify on public.staff_salary_payments;
create trigger staff_salary_paid_notify after insert on public.staff_salary_payments for each row execute function public.staff_salary_paid_notify();

-- ------------------------------------------------------------ 3b. promotions and pay changes
-- Every change to the job or the pay is kept with the date it takes effect:
-- months before it are owed at the old salary.
create table if not exists public.staff_changes (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.payroll_employees(id) on delete cascade,
  kind text not null check (kind in ('promotion', 'pay', 'confirmed', 'other')),
  effective_from date not null,
  before jsonb not null,
  after jsonb not null,
  note text,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists staff_changes_employee on public.staff_changes(employee_id, effective_from);
alter table public.staff_changes enable row level security;
drop policy if exists staff_changes_read on public.staff_changes;
create policy staff_changes_read on public.staff_changes for select to authenticated using (staff_admin());

create or replace function public.apply_staff_change(p_employee uuid, p jsonb)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare e payroll_employees; v_before jsonb; v_after jsonb; v_id uuid; v_kind text := p->>'kind';
begin
  if not staff_admin() then raise exception 'Only the MD or Finance can change a job or pay'; end if;
  select * into e from payroll_employees where id = p_employee for update;
  if e.id is null then raise exception 'Not found'; end if;
  if nullif(p->>'effective_from', '') is null then raise exception 'effective date'; end if;
  v_before := jsonb_build_object('position', e.position, 'title', e.title, 'monthly_salary', e.monthly_salary, 'incentives', e.incentives,
    'incentives_note', e.incentives_note, 'employment_type', e.employment_type, 'probation_end', e.probation_end);
  v_after := jsonb_build_object(
    'position', coalesce(nullif(trim(p->>'position'), ''), e.position),
    'title', case when p ? 'title' then nullif(trim(p->>'title'), '') else e.title end,
    'monthly_salary', coalesce(nullif(p->>'monthly_salary', '')::numeric, e.monthly_salary),
    'incentives', coalesce(nullif(p->>'incentives', '')::numeric, e.incentives),
    'incentives_note', case when p ? 'incentives_note' then nullif(trim(p->>'incentives_note'), '') else e.incentives_note end,
    'employment_type', coalesce(nullif(p->>'employment_type', ''), e.employment_type),
    'probation_end', case when coalesce(nullif(p->>'employment_type', ''), e.employment_type) = 'probation' then coalesce(nullif(p->>'probation_end', '')::date, e.probation_end) else null end);
  if v_after = v_before then raise exception 'Nothing changes'; end if;
  if (v_after->>'monthly_salary')::numeric <= 0 then raise exception 'salary'; end if;
  insert into staff_changes (employee_id, kind, effective_from, before, after, note)
  values (p_employee, coalesce(v_kind, 'other'), (p->>'effective_from')::date, v_before, v_after, nullif(trim(p->>'note'), '')) returning id into v_id;
  update payroll_employees set position = v_after->>'position', title = v_after->>'title', monthly_salary = (v_after->>'monthly_salary')::numeric,
    incentives = (v_after->>'incentives')::numeric, incentives_note = v_after->>'incentives_note', employment_type = v_after->>'employment_type',
    probation_end = (v_after->>'probation_end')::date, updated_at = now()
  where id = p_employee;
  if e.linked_profile_id is not null then
    insert into notifications (user_id, type, title, message, link, tone, dedupe_key)
    values (e.linked_profile_id, 'staff_change',
      case v_kind when 'promotion' then 'Congratulations on your promotion' when 'confirmed' then 'You are confirmed full-time' else 'Your job or pay changed' end,
      'From ' || to_char((p->>'effective_from')::date, 'FMDD Mon YYYY') || ': ' || (v_after->>'position')
        || case when (v_after->>'monthly_salary')::numeric <> e.monthly_salary then ', net salary ' || to_char((v_after->>'monthly_salary')::numeric, 'FM999,999,999') || ' RWF' else '' end || '.',
      '/me/employment', 'success', 'staff-change-' || v_id);
  end if;
  return v_id;
end $$;
revoke all on function public.apply_staff_change(uuid, jsonb) from public, anon;
grant execute on function public.apply_staff_change(uuid, jsonb) to authenticated;

-- Pay set-up: the months already paid before Kivu Daily (recorded as paid,
-- without notifying anyone) and when the next salary is due.
create or replace function public.setup_staff_pay(p_employee uuid, p_pay_day int, p_lag int, p_paid jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare x jsonb;
begin
  if not staff_admin() then raise exception 'Only the MD or Finance can set up pay'; end if;
  if p_pay_day not between 1 and 31 or p_lag not in (0, 1) then raise exception 'pay day'; end if;
  delete from staff_salary_payments where employee_id = p_employee and source = 'setup';
  for x in select * from jsonb_array_elements(coalesce(p_paid, '[]')) loop
    if (x->>'amount')::numeric > 0 then
      insert into staff_salary_payments (employee_id, period, kind, amount, paid_on, note, source)
      values (p_employee, (x->>'period')::date, 'salary', (x->>'amount')::numeric, (x->>'paid_on')::date, 'Paid before Kivu Daily', 'setup');
    end if;
  end loop;
  update payroll_employees set pay_day = p_pay_day, pay_lag = p_lag, pay_setup_at = now(), updated_at = now() where id = p_employee;
end $$;
revoke all on function public.setup_staff_pay(uuid, int, int, jsonb) from public, anon;
grant execute on function public.setup_staff_pay(uuid, int, int, jsonb) to authenticated;

-- ------------------------------------------------------------ 4. the employee's own view
create or replace function public.my_employment()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare e payroll_employees;
begin
  select * into e from payroll_employees where linked_profile_id = auth.uid() and status = 'active' order by created_at desc limit 1;
  if e.id is null then return null; end if;
  return jsonb_build_object(
    'employee', jsonb_build_object('id', e.id, 'full_name', e.full_name, 'position', e.position, 'title', e.title, 'email', e.email, 'phone', e.phone,
      'start_date', e.start_date, 'employment_type', e.employment_type, 'probation_end', e.probation_end, 'monthly_salary', e.monthly_salary,
      'incentives', e.incentives, 'incentives_note', e.incentives_note, 'pay_day', e.pay_day, 'payment_method', e.payment_method, 'salary_from', e.salary_from, 'pay_lag', e.pay_lag, 'pay_setup_at', e.pay_setup_at),
    'pay_day_default', (select internal_payment_day from payroll_settings limit 1),
    'contracts', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'number', number, 'issued_on', issued_on, 'status', status, 'issued_file', issued_file,
      'signed_file', signed_file, 'signed_at', signed_at, 'confirmed_at', confirmed_at) order by created_at desc) from staff_contracts where employee_id = e.id), '[]'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'period', period, 'kind', kind, 'amount', amount, 'paid_on', paid_on, 'method', method)
      order by paid_on desc, created_at desc) from staff_salary_payments where employee_id = e.id), '[]'),
    'changes', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'effective_from', effective_from, 'before', before, 'after', after, 'note', note)
      order by effective_from desc, created_at desc) from staff_changes where employee_id = e.id), '[]'));
end $$;
revoke all on function public.my_employment() from public, anon;
grant execute on function public.my_employment() to authenticated;

-- ------------------------------------------------------------ 5. files
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('staff-contracts', 'staff-contracts', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

drop policy if exists staff_contracts_files_admin_read on storage.objects;
create policy staff_contracts_files_admin_read on storage.objects for select to authenticated
  using (bucket_id = 'staff-contracts' and staff_admin());
drop policy if exists staff_contracts_files_admin_write on storage.objects;
create policy staff_contracts_files_admin_write on storage.objects for insert to authenticated
  with check (bucket_id = 'staff-contracts' and staff_admin());
-- The employee reads their own folder and adds the signed copy to it.
drop policy if exists staff_contracts_files_own_read on storage.objects;
create policy staff_contracts_files_own_read on storage.objects for select to authenticated
  using (bucket_id = 'staff-contracts' and exists (select 1 from payroll_employees pe where pe.linked_profile_id = auth.uid() and (storage.foldername(name))[1] = pe.id::text));
drop policy if exists staff_contracts_files_own_write on storage.objects;
create policy staff_contracts_files_own_write on storage.objects for insert to authenticated
  with check (bucket_id = 'staff-contracts' and name ~ '/signed-' and exists (select 1 from payroll_employees pe where pe.linked_profile_id = auth.uid() and (storage.foldername(name))[1] = pe.id::text));

-- ------------------------------------------------------------ 6. signature, stamp and company details for Finance too
drop policy if exists company_signing_read on public.company_signing;
create policy company_signing_read on public.company_signing for select to authenticated using (fleet_staff() or staff_admin());

create or replace function public.agreement_company()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select case when fleet_staff() or staff_admin() then (select jsonb_build_object('legal_name', legal_name, 'tin', tin, 'address', address, 'phone', phone, 'email', email, 'website', website)
    from invoice_settings limit 1) end;
$$;
