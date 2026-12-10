-- Employees fill in their own personal details (national ID, phone,
-- address) on My contract & pay, so the contract can be drafted. Only
-- those fields, only on their own record; the MD and Finance are told.

create or replace function public.update_my_employment_details(p jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare e payroll_employees;
begin
  select * into e from payroll_employees where linked_profile_id = auth.uid() and status = 'active' order by created_at desc limit 1;
  if e.id is null then raise exception 'You are not on the staff list'; end if;
  update payroll_employees set
    national_id = coalesce(nullif(trim(p->>'national_id'), ''), national_id),
    phone = coalesce(nullif(trim(p->>'phone'), ''), phone),
    address = coalesce(nullif(trim(p->>'address'), ''), address),
    updated_at = now()
  where id = e.id;
  insert into notifications (user_id, type, title, message, link, tone, dedupe_key)
  select pr.id, 'staff_details', 'Details filled in', e.full_name || ' filled in their ID, phone or address.',
    '/finance/staff?employee=' || e.id, 'info', 'staff-details-' || e.id || '-' || pr.id || '-' || extract(epoch from now())::bigint
  from profiles pr left join departments d on d.id = pr.department_id
  where pr.is_active and (pr.role = 'managing_director' or d.slug = 'finance') and pr.id <> auth.uid();
end $$;
revoke all on function public.update_my_employment_details(jsonb) from public, anon;
grant execute on function public.update_my_employment_details(jsonb) to authenticated;

-- my_employment() also returns those details.
create or replace function public.my_employment()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare e payroll_employees;
begin
  select * into e from payroll_employees where linked_profile_id = auth.uid() and status = 'active' order by created_at desc limit 1;
  if e.id is null then return null; end if;
  return jsonb_build_object(
    'employee', jsonb_build_object('id', e.id, 'full_name', e.full_name, 'position', e.position, 'title', e.title, 'email', e.email, 'phone', e.phone,
      'national_id', e.national_id, 'address', e.address,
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
