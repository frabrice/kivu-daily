/*
# Reminders from the Call Center head (MD, 24 Dec 2026)

The head reminds an agent of the work still open today, or of a shift not
started. The agent gets an email and a notification. One reminder of a kind
per person every two hours, so nobody is flooded.
Needs 20261224120000 (holds_duty).
*/

create table if not exists public.work_reminders (
  id uuid primary key default gen_random_uuid(),
  to_id uuid not null references public.profiles(id) on delete cascade,
  from_id uuid references public.profiles(id) on delete set null,
  kind text not null check (kind in ('work', 'shift')),
  created_at timestamptz not null default now()
);
create index if not exists work_reminders_to_idx on public.work_reminders (to_id, created_at desc);
create index if not exists work_reminders_from_idx on public.work_reminders (from_id);
alter table public.work_reminders enable row level security;
drop policy if exists login_code_required on public.work_reminders;
create policy login_code_required on public.work_reminders as restrictive for all to authenticated using ((select login_ok())) with check ((select login_ok()));
drop policy if exists work_reminders_select on public.work_reminders;
create policy work_reminders_select on public.work_reminders for select to authenticated
  using (to_id = (select auth.uid()) or (select is_managing_director()) or (select holds_duty('route_call_center')));
revoke all on public.work_reminders from anon;
-- Written only through the function below.
revoke insert, update, delete on public.work_reminders from authenticated;

create or replace function public.remind_colleagues(p_ids uuid[], p_kind text)
returns int language plpgsql security definer set search_path to 'public' as $$
declare v_to uuid; v_id uuid; v_count int := 0;
begin
  if not (login_ok() and (is_managing_director() or holds_duty('route_call_center'))) then
    raise exception 'Only the Call Center head and Administration send these reminders';
  end if;
  if p_kind is null or p_kind not in ('work', 'shift') then raise exception 'Say what the reminder is about'; end if;
  -- Two clicks at the same moment must not send twice.
  perform pg_advisory_xact_lock(hashtext('remind_colleagues'));
  for v_to in
    select p.id from profiles p join departments d on d.id = p.department_id
    where p.id = any (p_ids) and p.is_active and d.slug = 'call_center' and p.id <> auth.uid()
      and not exists (select 1 from work_reminders r where r.to_id = p.id and r.kind = p_kind and r.created_at > now() - interval '2 hours')
  loop
    insert into work_reminders (to_id, from_id, kind) values (v_to, auth.uid(), p_kind) returning id into v_id;
    insert into notification_events (rule_key, payload) values ('work_reminder',
      jsonb_build_object('reminder_id', v_id, 'recipient_id', v_to, 'actor_id', auth.uid(), 'kind', p_kind));
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
revoke all on function public.remind_colleagues(uuid[], text) from public, anon;
grant execute on function public.remind_colleagues(uuid[], text) to authenticated;

insert into notification_rules (key, label, description, schedule_label, audience, phase, sort_order, area, in_app, email, delivery) values
  ('work_reminder', 'Reminder from the Call Center head', 'The head reminds an agent of the work still open today, or of a shift not started.', 'When it happens', array['actor'], 4, 648, 'Call Center tickets', true, true, 'instant')
on conflict (key) do nothing;
