-- Benefits and incentives per person (MD, 14 Dec 2026): housing rent,
-- transport, medical insurance, gym, airtime, meals, training or anything
-- else, each with what it costs (a month or a year). With them the app works
-- out the gross salary (Kivu Ride pays PAYE, RSSB and CBHI on top of the
-- net), the monthly cost of each person, and lists them on the contract.
--
-- benefits: [{ kind, label, amount, per: 'month' | 'year', taxable }]

alter table public.payroll_employees
  add column if not exists benefits jsonb not null default '[]'::jsonb;
alter table public.payroll_employees drop constraint if exists payroll_employees_benefits_check;
alter table public.payroll_employees add constraint payroll_employees_benefits_check check (jsonb_typeof(benefits) = 'array');

-- my_employment() also returns them.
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
      'incentives', e.incentives, 'incentives_note', e.incentives_note, 'benefits', e.benefits, 'pay_day', e.pay_day, 'payment_method', e.payment_method, 'salary_from', e.salary_from,
      'pay_lag', e.pay_lag, 'pay_setup_at', e.pay_setup_at),
    'pay_day_default', (select internal_payment_day from payroll_settings limit 1),
    'contracts', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'number', number, 'issued_on', issued_on, 'status', status, 'issued_file', issued_file,
      'signed_file', signed_file, 'signed_at', signed_at, 'confirmed_at', confirmed_at) order by created_at desc) from staff_contracts where employee_id = e.id), '[]'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'period', period, 'kind', kind, 'amount', amount, 'paid_on', paid_on, 'method', method)
      order by paid_on desc, created_at desc) from staff_salary_payments where employee_id = e.id), '[]'),
    'changes', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'effective_from', effective_from, 'before', before, 'after', after, 'note', note)
      order by effective_from desc, created_at desc) from staff_changes where employee_id = e.id), '[]'));
end $$;

