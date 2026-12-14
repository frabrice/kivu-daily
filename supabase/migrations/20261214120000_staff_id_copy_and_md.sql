-- A copy of the ID or passport, and the MD on the contracts list (MD, 14 Dec 2026).
--
-- Employees add a photo or scan of their ID (front, and the back if they
-- want) with their details; it's kept for the records, in the private
-- staff-contracts files, readable by them, the MD and Finance. Sending
-- their details now needs the copy.
--
-- The MD is on the contracts list too (to test the process with his own
-- contract): his net salary is set to 3,000,000 RWF.

alter table public.payroll_employees
  add column if not exists id_copy_file text,
  add column if not exists id_copy_back_file text;

-- The employee adds the signed contract and their ID copy to their own folder.
drop policy if exists staff_contracts_files_own_write on storage.objects;
create policy staff_contracts_files_own_write on storage.objects for insert to authenticated
  with check (bucket_id = 'staff-contracts' and (name ~ '/signed-' or name ~ '/id-') and exists (select 1 from payroll_employees pe where pe.linked_profile_id = auth.uid() and (storage.foldername(name))[1] = pe.id::text));

create or replace function public.update_my_employment_details(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare e payroll_employees; v_missing text[] := '{}'; v_send boolean := coalesce((p->>'send')::boolean, false);
  t text := null;
begin
  select * into e from payroll_employees where linked_profile_id = auth.uid() and status = 'active' order by created_at desc limit 1;
  if e.id is null then raise exception 'You are not on the staff list. Ask the MD or Finance to add you.'; end if;
  if nullif(p->>'id_type', '') is not null and p->>'id_type' not in ('national_id', 'passport') then raise exception 'ID type'; end if;
  if nullif(p->>'id_copy_file', '') is not null and p->>'id_copy_file' not like e.id::text || '/id-%' then raise exception 'ID copy file'; end if;
  if nullif(p->>'id_copy_back_file', '') is not null and p->>'id_copy_back_file' not like e.id::text || '/id-%' then raise exception 'ID copy file'; end if;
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
    id_copy_file = coalesce(nullif(p->>'id_copy_file', ''), id_copy_file),
    id_copy_back_file = coalesce(nullif(p->>'id_copy_back_file', ''), id_copy_back_file),
    stated_start_date = coalesce(nullif(p->>'stated_start_date', '')::date, stated_start_date),
    updated_at = now()
  where id = e.id
  returning * into e;

  if not v_send then return jsonb_build_object('sent', false); end if;

  if nullif(trim(e.full_name), '') is null then v_missing := array_append(v_missing, 'full name'::text); end if;
  if e.national_id is null then v_missing := array_append(v_missing, case when e.id_type = 'passport' then 'passport number' else 'national ID number' end::text); end if;
  if e.id_copy_file is null then v_missing := array_append(v_missing, 'a copy of your ' || case when e.id_type = 'passport' then 'passport' else 'ID' end); end if;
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
      'momo_number', e.momo_number, 'momo_name', e.momo_name, 'rssb_number', e.rssb_number, 'stated_start_date', e.stated_start_date, 'details_sent_at', e.details_sent_at, 'id_copy_file', e.id_copy_file, 'id_copy_back_file', e.id_copy_back_file,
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
  where pe.status = 'active' and pr.is_active and pe.details_sent_at is null
    and (p_employees is null or pe.id = any(p_employees))
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.request_staff_details(uuid[]) from public, anon;
grant execute on function public.request_staff_details(uuid[]) to authenticated;

update public.payroll_employees set monthly_salary = 3000000, updated_at = now()
where linked_profile_id = '7641b7b3-4288-427a-b72b-f53c6f0a54c2' and status = 'active';
