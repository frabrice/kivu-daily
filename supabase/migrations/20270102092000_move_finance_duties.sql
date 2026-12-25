/*
Finance work moves away from Rodrigue, who helps when free but gets no tasks
(MD, 26 Dec 2026). Access stays, and so does the right to approve money.
  - deposits to confirm, payments to check, salaries, app commissions, month end: Administration
  - branding sign-ups: Joella
  - missing owner agreements: Placide, who may now add a signed one
Undo: supabase/undo/move_finance_duties.sql
*/
begin;
set local lock_timeout = '5s';

-- 1. Who had what, and the repeated tasks cleared below: kept, so it can all be put back.
create table if not exists public.moved_duties_backup (kind text not null, id text not null, row jsonb not null, at timestamptz not null default now(), primary key (kind, id));
alter table public.moved_duties_backup enable row level security;
revoke all on public.moved_duties_backup from anon, authenticated;

do $$
declare
  rod uuid := (select profile_id from responsibilities where key = 'route_finance');
  md uuid := (select id from profiles where role = 'managing_director' and is_active limit 1);
  jo uuid := (select profile_id from responsibilities where key = 'driver_success');
  v_pay uuid := 'f317507d-d7e2-4f61-af67-edc3a521b99f'; n int;
begin
  if rod = md then raise notice 'Already moved'; return; end if;
  if md is null or jo is null then raise exception 'Nobody to receive the duties'; end if;

  insert into moved_duties_backup select 'duty', key, to_jsonb(r) from responsibilities r where key in ('route_finance', 'deposit_confirmation', 'branding_signups') on conflict do nothing;
  insert into moved_duties_backup select 'recurring', id::text, to_jsonb(r) from recurring_tasks r where target_duty = 'route_finance' and is_active on conflict do nothing;
  insert into moved_duties_backup select 'rule', key, to_jsonb(r) from notification_rules r where key in ('payroll_reminder', 'bank_reconciliation', 'finance_daily_digest') on conflict do nothing;
  insert into moved_duties_backup select 'task', id::text, to_jsonb(t) from tasks t where user_id = rod and not completed and (smart_key is not null or recurring_task_id is not null) on conflict do nothing;
  insert into moved_duties_backup select 'child', c.id::text, jsonb_build_object('parent', c.parent_task_id) from tasks c join moved_duties_backup b on b.kind = 'task' and b.id = c.parent_task_id::text on conflict do nothing;

  update responsibilities set profile_id = md where key in ('route_finance', 'deposit_confirmation');
  update responsibilities set profile_id = jo where key = 'branding_signups';

  -- Placide's pages and Administration's home cover these three now.
  update recurring_tasks set is_active = false, updated_at = now() where target_duty = 'route_finance' and is_active
    and (title like 'Record yesterday%income and expenses%' or title like 'Prepare next week%owner payouts%' or title like 'Send the MD 3 money points%');
  get diagnostics n = row_count;
  if n <> 3 then raise exception 'Expected 3 repeated tasks, found %', n; end if;
  update recurring_tasks set title = 'Prepare this month''s salaries', link_path = '/finance/payroll', link_label = 'Open Payroll runs', updated_at = now() where id = v_pay;

  -- This month's salaries were handed out on the 25th: give them to the new person today.
  insert into tasks (user_id, title, date, recurring_task_id, priority, link_path, link_label)
    values (md, 'Prepare this month''s salaries', (now() at time zone 'Africa/Kigali')::date, v_pay, 'high', '/finance/payroll', 'Open Payroll runs') on conflict do nothing;

  -- These went to everyone in Finance. The daily list repeats what the tasks already show.
  update notification_rules set audience = array['md'], updated_at = now() where key in ('payroll_reminder', 'bank_reconciliation');
  update notification_rules set enabled = false, updated_at = now() where key = 'finance_daily_digest';

  delete from tasks t using moved_duties_backup b where b.kind = 'task' and b.id = t.id::text and t.user_id = rod and not t.completed;
end $$;

-- 2. Placide adds a signed owner agreement: the paper only, nothing else about the owner.
drop policy if exists contract_documents_insert_owner_duty on public.contract_documents;
create policy contract_documents_insert_owner_duty on public.contract_documents for insert to authenticated
  with check (owner_id is not null and kind = 'owner_management_agreement' and (select holds_duty('car_recovery')));

create or replace function public.owner_names() returns table (id uuid, full_name text)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not (login_ok() and fleet_money_staff()) then raise exception 'You cannot see this'; end if;
  return query select o.id, o.full_name from vehicle_owners o order by o.full_name;
end $$;
revoke all on function public.owner_names() from public, anon;
grant execute on function public.owner_names() to authenticated;
commit;
