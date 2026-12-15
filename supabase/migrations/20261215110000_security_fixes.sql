-- Security fixes (15 Dec 2026). Apply after 20261206120100_login_codes_required.sql.

-- 1. New tables get the login-code rule too. The rule was added to every
--    table that existed; this adds it to any table that later turns on row
--    rules, so no new table is readable with a password alone.
create or replace function public.add_login_code_rule()
returns event_trigger language plpgsql security definer set search_path = public, pg_catalog as $$
declare t record;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
             and c.relname not in ('login_codes', 'login_sessions')
             and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname and p.policyname = 'login_code_required') loop
    execute format('create policy login_code_required on public.%I as restrictive for all to authenticated using ((select public.login_ok())) with check ((select public.login_ok()))', t.relname);
  end loop;
end $$;

drop event trigger if exists add_login_code_rule;
create event trigger add_login_code_rule on ddl_command_end
  when tag in ('CREATE TABLE', 'ALTER TABLE') execute function public.add_login_code_rule();

-- 2. Notifications: staff can no longer write a notification to someone else
--    with any text or link (a fake "Administration" message). Only the system
--    writes to others. The one thing the app did itself, telling someone a
--    task was given to them, is now a function that builds the message from
--    the task: only its giver can call it, once, right after giving it.
drop policy if exists notif_insert on public.notifications;
create policy notif_insert on public.notifications for insert to authenticated
  with check (user_id = auth.uid());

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
  insert into notifications (user_id, type, message, dedupe_key)
  values (t.user_id, 'task_assigned',
    case when v_meeting is not null
      then format('A task was created from the meeting "%s": "%s"', v_meeting, t.title)
      else format('%s assigned you a task: "%s"', coalesce(v_by, 'Administration'), t.title) end,
    'task_assigned:' || t.id);
end $$;
revoke all on function public.notify_task_assigned(uuid) from public, anon;
grant execute on function public.notify_task_assigned(uuid) to authenticated;

-- 3. Survey photos: uploads already need an active survey link; now they must
--    also be a photo of at most 10 MB (today's are about 2.5 MB each).
update storage.buckets
   set file_size_limit = 10485760,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
 where id = 'survey-uploads';
