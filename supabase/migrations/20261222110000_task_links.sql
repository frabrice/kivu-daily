-- Task links (18 Dec 2026): every task can carry the page where it is done,
-- (Applied to production on 18 Dec 2026, first named 20261221090000_task_links.sql.)
-- e.g. "Approve the payroll run" opens Payroll runs, "Call Jean" opens Jean's
-- line in This week. The app shows a button that opens it.
--
-- A link is only ever an address inside Kivu Daily ("/finance/payroll",
-- "/fleet/drivers/<id>", "/recovery?driver=<id>"): never another site, so a
-- task can't send staff to a fake page. The database refuses anything else.
--
-- Apply with: npx --yes supabase@latest db query --remote --yes -f <this file>

-- 1. The columns, on tasks, Mr. Kivu's drafts and standing duties.
create or replace function public.is_app_path(p text) returns boolean
language sql immutable as $$
  select p is null or (
    length(p) <= 300
    and p ~ '^/'                 -- starts at the app's root
    and p !~ '^//'               -- not "//other-site.com"
    and p !~ '[\\[:space:]<>"''`]' -- no backslashes, spaces or quotes
    and p !~* '^/[a-z][a-z0-9+.-]*:' -- no "/javascript:" tricks
  )
$$;

alter table public.tasks
  add column if not exists link_path text,
  add column if not exists link_label text;
alter table public.mr_kivu_task_drafts
  add column if not exists link_path text,
  add column if not exists link_label text;
alter table public.recurring_tasks
  add column if not exists link_path text,
  add column if not exists link_label text;

do $$
declare t text;
begin
  foreach t in array array['tasks', 'mr_kivu_task_drafts', 'recurring_tasks'] loop
    if not exists (select 1 from pg_constraint where conname = t || '_link_in_app') then
      execute format('alter table public.%I add constraint %I check (public.is_app_path(link_path) and (link_label is null or length(link_label) between 1 and 60))', t, t || '_link_in_app');
    end if;
  end loop;
end $$;

-- 2. Standing duties hand their link to each day's task (both the morning
--    generator and the Call Center shift start insert with recurring_task_id).
create or replace function public.tasks_link_from_duty() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.link_path is null and new.recurring_task_id is not null then
    select r.link_path, r.link_label into new.link_path, new.link_label
      from recurring_tasks r where r.id = new.recurring_task_id;
  end if;
  return new;
end $$;
drop trigger if exists tasks_link_from_duty on public.tasks;
create trigger tasks_link_from_duty before insert on public.tasks
  for each row execute function public.tasks_link_from_duty();

-- 3. An approved Mr. Kivu draft keeps its link. The MD may change or clear it first.
grant update (link_path, link_label) on public.mr_kivu_task_drafts to authenticated;

create or replace function decide_mr_kivu_drafts(p_ids uuid[], p_approve boolean) returns int
language plpgsql security definer set search_path = public as $$
declare r mr_kivu_task_drafts; n int := 0; v_task uuid;
begin
  if not is_managing_director() then raise exception 'Only the MD can approve Mr. Kivu''s tasks.'; end if;
  for r in select * from mr_kivu_task_drafts where id = any(p_ids) and status = 'draft' for update loop
    if p_approve then
      insert into tasks (user_id, title, description, date, assigned_by, priority, origin, link_path, link_label)
      values (r.user_id, r.title, r.why, (now() at time zone 'Africa/Kigali')::date, auth.uid(), r.priority,
              jsonb_build_object('kind', 'mr_kivu', 'day', r.day), r.link_path, r.link_label)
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

-- 4. "You have a new task": the notification opens the task's page when it
--    has one (its button says what the task's button says), else My tasks.
create or replace function public.notify_task_assigned(p_task uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t record; v_by text; v_meeting text;
begin
  select * into t from tasks where id = p_task;
  if t.id is null or t.assigned_by is distinct from auth.uid() or t.user_id = auth.uid()
     or t.created_at < now() - interval '10 minutes' then return; end if;
  if exists (select 1 from notifications where dedupe_key = 'task_assigned:' || t.id) then return; end if;
  select full_name into v_by from profiles where id = auth.uid();
  if t.source_meeting_id is not null then
    select title into v_meeting from meetings where id = t.source_meeting_id;
  end if;
  insert into notifications (user_id, type, message, dedupe_key, link, action_label)
  values (t.user_id, 'task_assigned',
    case when v_meeting is not null
      then format('A task was created from the meeting "%s": "%s"', v_meeting, t.title)
      else format('%s assigned you a task: "%s"', coalesce(v_by, 'Administration'), t.title) end,
    'task_assigned:' || t.id,
    coalesce(t.link_path, '/me/tasks'),
    case when t.link_path is not null then coalesce(t.link_label, 'Open the page for this task') else 'Open My tasks' end);
end $$;
revoke all on function public.notify_task_assigned(uuid) from public, anon;
grant execute on function public.notify_task_assigned(uuid) to authenticated;
