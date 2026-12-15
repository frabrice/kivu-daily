-- 1) Gender for drivers and staff (MD, 15 Dec 2026: "how many female drivers
--    do we have?" had no answer). Filled from a Rwandan national ID where one
--    is on file - its 6th digit is 7 for a woman, 8 for a man - and set by
--    hand on the driver form (Fleet) or the staff contracts board (MD).
--
-- 2) Mr. Kivu's daily task drafts (MD, 15 Dec 2026: "every day we base on
--    data and create tasks"). Each morning Mr. Kivu reads the numbers and
--    drafts tasks for the team; they wait here until the MD approves (they
--    become real tasks) or skips them.

-- ---------------------------------------------------------------- gender
alter table drivers add column if not exists gender text check (gender in ('female', 'male'));
alter table profiles add column if not exists gender text check (gender in ('female', 'male'));

create or replace function rw_gender_of_id(p_id text) returns text
language sql immutable set search_path = public as $$
  select case substr(d, 6, 1) when '7' then 'female' when '8' then 'male' end
  from (select regexp_replace(coalesce(p_id, ''), '\D', '', 'g') d) x
  where length(d) = 16 and left(d, 1) in ('1', '2', '3');
$$;

-- Fill what the IDs on file tell us (only where nobody has set it).
update drivers d set gender = rw_gender_of_id(a.national_id)
from driver_applications a
where a.driver_id = d.id and d.gender is null and rw_gender_of_id(a.national_id) is not null;

update profiles p set gender = rw_gender_of_id(e.national_id)
from payroll_employees e
where e.linked_profile_id = p.id and p.gender is null and coalesce(e.id_type, 'national_id') = 'national_id'
  and rw_gender_of_id(e.national_id) is not null;

-- Keep filling it as applications become drivers and staff add their ID.
create or replace function fill_driver_gender_from_application() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.driver_id is not null and rw_gender_of_id(new.national_id) is not null then
    update drivers set gender = rw_gender_of_id(new.national_id) where id = new.driver_id and gender is null;
  end if;
  return new;
end $$;
drop trigger if exists driver_application_gender on driver_applications;
create trigger driver_application_gender after insert or update of driver_id, national_id on driver_applications
  for each row execute function fill_driver_gender_from_application();

create or replace function fill_staff_gender_from_id() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.linked_profile_id is not null and coalesce(new.id_type, 'national_id') = 'national_id' and rw_gender_of_id(new.national_id) is not null then
    update profiles set gender = rw_gender_of_id(new.national_id) where id = new.linked_profile_id and gender is null;
  end if;
  return new;
end $$;
drop trigger if exists payroll_employee_gender on payroll_employees;
create trigger payroll_employee_gender after insert or update of linked_profile_id, national_id, id_type on payroll_employees
  for each row execute function fill_staff_gender_from_id();

-- ---------------------------------------------------------------- task drafts
create table if not exists mr_kivu_task_drafts (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  user_id uuid not null references profiles(id) on delete cascade,
  title text not null,
  why text,
  priority text not null default 'normal' check (priority in ('normal', 'high')),
  status text not null default 'draft' check (status in ('draft', 'approved', 'skipped')),
  task_id uuid references tasks(id) on delete set null,
  decided_by uuid references profiles(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists mr_kivu_task_drafts_day on mr_kivu_task_drafts (day, status);
alter table mr_kivu_task_drafts enable row level security;
drop policy if exists mr_kivu_task_drafts_md_read on mr_kivu_task_drafts;
create policy mr_kivu_task_drafts_md_read on mr_kivu_task_drafts for select to authenticated using (is_managing_director());
-- The MD may reword, reassign or reprioritise a draft before approving it.
drop policy if exists mr_kivu_task_drafts_md_edit on mr_kivu_task_drafts;
create policy mr_kivu_task_drafts_md_edit on mr_kivu_task_drafts for update to authenticated
  using (is_managing_director() and status = 'draft') with check (is_managing_director());
revoke update on mr_kivu_task_drafts from authenticated;
grant select on mr_kivu_task_drafts to authenticated;
grant update (title, why, user_id, priority) on mr_kivu_task_drafts to authenticated;

-- Approve (they become today's tasks, from the MD) or skip drafts.
create or replace function decide_mr_kivu_drafts(p_ids uuid[], p_approve boolean) returns int
language plpgsql security definer set search_path = public as $$
declare r mr_kivu_task_drafts; n int := 0; v_task uuid;
begin
  if not is_managing_director() then raise exception 'Only the MD can approve Mr. Kivu''s tasks.'; end if;
  for r in select * from mr_kivu_task_drafts where id = any(p_ids) and status = 'draft' for update loop
    if p_approve then
      insert into tasks (user_id, title, description, date, assigned_by, priority, origin)
      values (r.user_id, r.title, r.why, (now() at time zone 'Africa/Kigali')::date, auth.uid(), r.priority,
              jsonb_build_object('kind', 'mr_kivu', 'day', r.day))
      returning id into v_task;
      update mr_kivu_task_drafts set status = 'approved', task_id = v_task, decided_by = auth.uid(), decided_at = now() where id = r.id;
    else
      update mr_kivu_task_drafts set status = 'skipped', decided_by = auth.uid(), decided_at = now() where id = r.id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function decide_mr_kivu_drafts(uuid[], boolean) from public;
grant execute on function decide_mr_kivu_drafts(uuid[], boolean) to authenticated;

-- Every morning at 06:00 Kigali (04:00 UTC), Mr. Kivu drafts the day's tasks.
do $$ begin perform cron.unschedule('mr-kivu-daily'); exception when others then null; end $$;
select cron.schedule('mr-kivu-daily', '0 4 * * *', $cron$
  select net.http_post(
    url := 'https://nwpsfsxuiugtgpgjffnt.supabase.co/functions/v1/mr-kivu-daily',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'notifications_cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 180000
  );
$cron$);
