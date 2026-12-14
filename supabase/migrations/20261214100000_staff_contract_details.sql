-- Employment contracts for everyone (MD, 14 Dec 2026).
--
-- Each employee fills in their own details on My contract & pay ("Get my
-- contract"): legal name, ID or passport, date of birth, nationality,
-- where they live, next of kin, the account their salary goes to, and the
-- day they started. The MD fills in the job and pay terms (position,
-- probation, start date as confirmed, salary, incentives, pay day) on
-- Finance -> Staff & contracts, then issues the contract with the MD's
-- signature and stamp; the employee is told, signs and uploads it.
--
-- Everyone with an active Kivu Daily account (except the MD) is on the
-- staff list: the ones missing are added now, new accounts are added as
-- they are created, and a switched-off account takes its person off the
-- list on the day recorded.

-- ------------------------------------------------------------ 1. the details
alter table public.payroll_employees
  add column if not exists date_of_birth date,
  add column if not exists nationality text,
  add column if not exists id_type text not null default 'national_id',
  add column if not exists next_of_kin_name text,
  add column if not exists next_of_kin_relationship text,
  add column if not exists next_of_kin_phone text,
  add column if not exists pay_to text,                     -- 'bank' or 'momo': where their salary goes
  add column if not exists bank_name text,
  add column if not exists bank_account_name text,
  add column if not exists bank_account_number text,
  add column if not exists momo_number text,
  add column if not exists momo_name text,
  add column if not exists rssb_number text,                -- if they already have one
  add column if not exists stated_start_date date,          -- the day they say they started; the MD confirms start_date
  add column if not exists details_sent_at timestamptz,     -- when they sent their details
  add column if not exists salary_after_probation numeric;  -- the MD's own note; not printed (a new contract follows probation)

alter table public.payroll_employees drop constraint if exists payroll_employees_id_type_check;
alter table public.payroll_employees add constraint payroll_employees_id_type_check check (id_type in ('national_id', 'passport'));
alter table public.payroll_employees drop constraint if exists payroll_employees_pay_to_check;
alter table public.payroll_employees add constraint payroll_employees_pay_to_check check (pay_to is null or pay_to in ('bank', 'momo'));

-- ------------------------------------------------------------ 2. linking by email: the account in use
-- Angel's old account (switched off 3 Oct) and the new one share an email;
-- the link picked the old one. Prefer the active, newest account.
create or replace function public.payroll_employee_link() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  new.email := nullif(lower(trim(new.email)), '');
  if new.email is not null and (new.linked_profile_id is null or tg_op = 'UPDATE' and new.email is distinct from old.email) then
    new.linked_profile_id := coalesce((select id from profiles where lower(email) = new.email order by is_active desc, created_at desc limit 1), new.linked_profile_id);
  end if;
  return new;
end $$;

update public.payroll_employees pe set linked_profile_id = np.id, updated_at = now()
from profiles op, profiles np
where op.id = pe.linked_profile_id and not op.is_active and pe.status = 'active'
  and np.is_active and lower(np.email) = lower(op.email) and np.id <> op.id;

-- ------------------------------------------------------------ 3. who has left
-- Uwera Janviere (account switched off 9 Dec) and Ndekwe Jean Bertrand have left.
update public.payroll_employees pe set status = 'inactive', end_date = coalesce(pe.end_date, p.terminated_at, current_date), updated_at = now()
from profiles p where p.id = pe.linked_profile_id and pe.status = 'active' and not p.is_active and p.role <> 'managing_director';
update public.payroll_employees set status = 'inactive', updated_at = now()
where id = '13d12abf-e5b1-4707-81a5-797fb1fee56f' and status = 'active';   -- NDEKWE Jean Bertrand (no login linked)

-- ------------------------------------------------------------ 4. everyone with an account is on the list
create or replace function public.staff_row_for_profile(p profiles) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not p.is_active or p.role = 'managing_director' or p.email is null then return; end if;
  if exists (select 1 from payroll_employees where status = 'active' and (linked_profile_id = p.id or lower(email) = lower(p.email))) then return; end if;
  insert into payroll_employees (full_name, email, linked_profile_id, status, monthly_salary)
  values (coalesce(nullif(trim(p.full_name), ''), p.email), lower(p.email), p.id, 'active', 0);
end $$;
revoke all on function public.staff_row_for_profile(profiles) from public, anon, authenticated;

do $$ declare r profiles; begin
  for r in select * from profiles where is_active and role <> 'managing_director'
    and id <> '506b0eb6-3ef4-4257-b1e9-42b6896be928'   -- Ndekwe has left; his account is switched off from Departments
  loop perform staff_row_for_profile(r); end loop;
end $$;

-- New accounts join the list; a switched-off account leaves it on its termination day.
create or replace function public.profiles_staff_row() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'INSERT' then
    perform staff_row_for_profile(new);
  elsif old.is_active and not new.is_active then
    update payroll_employees set status = 'inactive', end_date = coalesce(end_date, new.terminated_at, current_date), updated_at = now()
    where linked_profile_id = new.id and status = 'active';
  elsif not old.is_active and new.is_active then
    perform staff_row_for_profile(new);
  end if;
  return null;
end $$;
drop trigger if exists profiles_staff_row on public.profiles;
create trigger profiles_staff_row after insert or update of is_active on public.profiles
  for each row execute function public.profiles_staff_row();

-- ------------------------------------------------------------ 5. the employee's own details
-- Saves what they typed (blanks keep what is there). With send = true it
-- checks everything the contract needs is there, stamps details_sent_at
-- and tells the MD and Finance.
drop function if exists public.update_my_employment_details(jsonb);
create or replace function public.update_my_employment_details(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare e payroll_employees; v_missing text[] := '{}'; v_send boolean := coalesce((p->>'send')::boolean, false);
  t text := null;
begin
  select * into e from payroll_employees where linked_profile_id = auth.uid() and status = 'active' order by created_at desc limit 1;
  if e.id is null then raise exception 'You are not on the staff list. Ask the MD or Finance to add you.'; end if;
  if nullif(p->>'id_type', '') is not null and p->>'id_type' not in ('national_id', 'passport') then raise exception 'ID type'; end if;
  if nullif(p->>'pay_to', '') is not null and p->>'pay_to' not in ('bank', 'momo') then raise exception 'Salary account type'; end if;
  if nullif(p->>'date_of_birth', '') is not null and (p->>'date_of_birth')::date > current_date - interval '16 years' then raise exception 'Check your date of birth'; end if;
  if nullif(p->>'stated_start_date', '') is not null and (p->>'stated_start_date')::date > current_date + 60 then raise exception 'Check the day you started'; end if;

  update payroll_employees set
    full_name = coalesce(nullif(trim(p->>'full_name'), ''), full_name),
    date_of_birth = coalesce(nullif(p->>'date_of_birth', '')::date, date_of_birth),
    nationality = coalesce(nullif(trim(p->>'nationality'), ''), nationality),
    id_type = coalesce(nullif(p->>'id_type', ''), id_type),
    national_id = coalesce(nullif(trim(p->>'national_id'), ''), national_id),
    phone = coalesce(nullif(trim(p->>'phone'), ''), phone),
    address = coalesce(nullif(trim(p->>'address'), ''), address),
    next_of_kin_name = coalesce(nullif(trim(p->>'next_of_kin_name'), ''), next_of_kin_name),
    next_of_kin_relationship = coalesce(nullif(trim(p->>'next_of_kin_relationship'), ''), next_of_kin_relationship),
    next_of_kin_phone = coalesce(nullif(trim(p->>'next_of_kin_phone'), ''), next_of_kin_phone),
    pay_to = coalesce(nullif(p->>'pay_to', ''), pay_to),
    bank_name = coalesce(nullif(trim(p->>'bank_name'), ''), bank_name),
    bank_account_name = coalesce(nullif(trim(p->>'bank_account_name'), ''), bank_account_name),
    bank_account_number = coalesce(nullif(trim(p->>'bank_account_number'), ''), bank_account_number),
    momo_number = coalesce(nullif(trim(p->>'momo_number'), ''), momo_number),
    momo_name = coalesce(nullif(trim(p->>'momo_name'), ''), momo_name),
    rssb_number = coalesce(nullif(trim(p->>'rssb_number'), ''), rssb_number),
    stated_start_date = coalesce(nullif(p->>'stated_start_date', '')::date, stated_start_date),
    updated_at = now()
  where id = e.id
  returning * into e;

  if not v_send then return jsonb_build_object('sent', false); end if;

  if nullif(trim(e.full_name), '') is null then v_missing := array_append(v_missing, 'full name'::text); end if;
  if e.national_id is null then v_missing := array_append(v_missing, case when e.id_type = 'passport' then 'passport number' else 'national ID number' end::text); end if;
  if e.date_of_birth is null then v_missing := array_append(v_missing, 'date of birth'::text); end if;
  if e.nationality is null then v_missing := array_append(v_missing, 'nationality'::text); end if;
  if e.phone is null then v_missing := array_append(v_missing, 'phone'::text); end if;
  if e.address is null then v_missing := array_append(v_missing, 'home address'::text); end if;
  if e.next_of_kin_name is null or e.next_of_kin_phone is null or e.next_of_kin_relationship is null then v_missing := array_append(v_missing, 'next of kin'::text); end if;
  if e.pay_to is null
    or e.pay_to = 'bank' and (e.bank_name is null or e.bank_account_number is null or e.bank_account_name is null)
    or e.pay_to = 'momo' and (e.momo_number is null or e.momo_name is null) then v_missing := array_append(v_missing, 'salary account'::text); end if;
  if e.stated_start_date is null and e.start_date is null then v_missing := array_append(v_missing, 'the day you started'::text); end if;
  if array_length(v_missing, 1) > 0 then raise exception 'Still missing: %', array_to_string(v_missing, ', '); end if;

  if e.details_sent_at is null then t := 'sent their details for their contract'; else t := 'updated their contract details'; end if;
  update payroll_employees set details_sent_at = now() where id = e.id;
  insert into notifications (user_id, type, title, message, link, tone, dedupe_key)
  select pr.id, 'staff_details', 'Contract details received', e.full_name || ' ' || t || '. Add their job and pay, then issue the contract.',
    '/finance/staff?view=contracts&employee=' || e.id, 'info', 'staff-details-' || e.id || '-' || pr.id || '-' || extract(epoch from now())::bigint
  from profiles pr left join departments d on d.id = pr.department_id
  where pr.is_active and (pr.role = 'managing_director' or d.slug = 'finance') and pr.id <> auth.uid();
  return jsonb_build_object('sent', true);
end $$;
revoke all on function public.update_my_employment_details(jsonb) from public, anon;
grant execute on function public.update_my_employment_details(jsonb) to authenticated;

-- ------------------------------------------------------------ 6. what they see
create or replace function public.my_employment()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare e payroll_employees;
begin
  select * into e from payroll_employees where linked_profile_id = auth.uid() and status = 'active' order by created_at desc limit 1;
  if e.id is null then return null; end if;
  return jsonb_build_object(
    'employee', jsonb_build_object('id', e.id, 'full_name', e.full_name, 'position', e.position, 'title', e.title, 'email', e.email, 'phone', e.phone,
      'national_id', e.national_id, 'address', e.address, 'id_type', e.id_type, 'date_of_birth', e.date_of_birth, 'nationality', e.nationality,
      'next_of_kin_name', e.next_of_kin_name, 'next_of_kin_relationship', e.next_of_kin_relationship, 'next_of_kin_phone', e.next_of_kin_phone,
      'pay_to', e.pay_to, 'bank_name', e.bank_name, 'bank_account_name', e.bank_account_name, 'bank_account_number', e.bank_account_number,
      'momo_number', e.momo_number, 'momo_name', e.momo_name, 'rssb_number', e.rssb_number, 'stated_start_date', e.stated_start_date, 'details_sent_at', e.details_sent_at,
      'start_date', e.start_date, 'employment_type', e.employment_type, 'probation_end', e.probation_end, 'monthly_salary', e.monthly_salary,
      'incentives', e.incentives, 'incentives_note', e.incentives_note, 'pay_day', e.pay_day, 'payment_method', e.payment_method, 'salary_from', e.salary_from,
      'pay_lag', e.pay_lag, 'pay_setup_at', e.pay_setup_at),
    'pay_day_default', (select internal_payment_day from payroll_settings limit 1),
    'contracts', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'number', number, 'issued_on', issued_on, 'status', status, 'issued_file', issued_file,
      'signed_file', signed_file, 'signed_at', signed_at, 'confirmed_at', confirmed_at) order by created_at desc) from staff_contracts where employee_id = e.id), '[]'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'period', period, 'kind', kind, 'amount', amount, 'paid_on', paid_on, 'method', method)
      order by paid_on desc, created_at desc) from staff_salary_payments where employee_id = e.id), '[]'),
    'changes', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'effective_from', effective_from, 'before', before, 'after', after, 'note', note)
      order by effective_from desc, created_at desc) from staff_changes where employee_id = e.id), '[]'));
end $$;

-- ------------------------------------------------------------ 7. asking people for their details
-- The MD or Finance asks chosen people (or everyone who hasn't sent them)
-- to fill in their details; each gets a notification linking to the form.
create or replace function public.request_staff_details(p_employees uuid[] default null)
returns int language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  if not staff_admin() then raise exception 'Only the MD or Finance can ask for details'; end if;
  insert into notifications (user_id, type, title, message, link, tone, dedupe_key)
  select pe.linked_profile_id, 'staff_details_request', 'Get your employment contract',
    'Fill in your details (ID, date of birth, address, next of kin, salary account, start date) so your contract can be made.',
    '/me/employment', 'attention', 'staff-details-request-' || pe.id || '-' || current_date
  from payroll_employees pe join profiles pr on pr.id = pe.linked_profile_id
  where pe.status = 'active' and pr.is_active and pr.role <> 'managing_director' and pe.details_sent_at is null
    and (p_employees is null or pe.id = any(p_employees))
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.request_staff_details(uuid[]) from public, anon;
grant execute on function public.request_staff_details(uuid[]) to authenticated;
