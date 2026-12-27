-- Undo of 20270108091000_studio.sql. Put the old website and functions back first.
-- It deletes the scripts, notes, filming times and scores written since. Files in the bucket "studio" stay; remove them by hand.
begin;
delete from notification_rules where key in ('studio_alarm', 'studio_late', 'studio_week_empty');
drop trigger if exists studio_status on public.content_calendar;
drop policy if exists studio_files_read on storage.objects;
drop policy if exists studio_files_add on storage.objects;
drop function public.cc_lines(uuid, date, date);
alter function public.cc_lines_driver(uuid, date, date) rename to cc_lines;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure::text sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('studio_holder', 'studio_lead', 'studio_status', 'studio_task', 'studio_driver_facts', 'studio_true_cards', 'studio_card_words', 'studio_all_agreed', 'studio_cards_written', 'studio_drivers', 'save_studio_show', 'studio_fill_shows', 'send_idea', 'save_studio_post', 'move_studio_post', 'ask_studio', 'decide_studio', 'post_is_out', 'boost_is_on', 'save_post_numbers',
      'add_studio_note', 'studio_note_done', 'ask_filming', 'decide_filming', 'cancel_filming', 'comments_answered', 'studio_alarm', 'studio_after', 'studio_lines', 'studio_score', 'studio_tick') loop
    execute 'drop function ' || f.sig || ' cascade';
  end loop;
end $$;
CREATE OR REPLACE FUNCTION public.content_vote_open(p_post uuid, p_week date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select extract(isodow from (now() at time zone 'Africa/Kigali'))::int = 7
     and p_week = (now() at time zone 'Africa/Kigali')::date - 6
     and exists (select 1 from content_calendar c where c.id = p_post and c.status = 'posted'
                 and c.post_date between p_week and p_week + 6);
$function$;
CREATE OR REPLACE FUNCTION public.log_content_activity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  sm_dept_id uuid;
  post_label text;
BEGIN
  SELECT id INTO sm_dept_id FROM departments WHERE slug = 'social_media';
  post_label := COALESCE(NEW.pillar, 'Untitled') || ' · ' || to_char(NEW.post_date, 'Mon DD');
  IF TG_OP = 'INSERT' THEN
    INSERT INTO activity_log (actor_id, department_id, action, entity_type, entity_id, entity_label)
    VALUES (COALESCE(NEW.created_by, auth.uid()), sm_dept_id, 'planned a post', 'content_post', NEW.id, post_label);
  ELSIF TG_OP = 'UPDATE' AND NEW.status <> OLD.status AND NEW.status = 'posted' THEN
    INSERT INTO activity_log (actor_id, department_id, action, entity_type, entity_id, entity_label)
    VALUES (auth.uid(), sm_dept_id, 'posted content', 'content_post', NEW.id, post_label);
  END IF;
  RETURN NEW;
END;
$function$;
delete from tasks where id in (select task_id from content_calendar where show_id is not null) and not completed;
delete from content_calendar where show_id is not null and step <> 'posted';
alter table public.content_calendar drop column show_id, drop column show_day, drop column cards, drop column opens, drop column closes;
drop table public.studio_shows, public.studio_settings, public.studio_notes, public.studio_versions, public.studio_films, public.studio_days, public.studio_weeks;
update content_calendar set post_date = coalesce((created_at at time zone 'Africa/Kigali')::date, current_date) where post_date is null;
alter table public.content_calendar alter column post_date set not null;
alter table public.content_calendar drop column step, drop column step_at, drop column medium, drop column kind, drop column purpose, drop column one_thing, drop column length_s, drop column sound, drop column language, drop column scenes, drop column captions, drop column cover, drop column files, drop column people_in, drop column wait_note, drop column ask, drop column ask_at, drop column answer, drop column answer_yes, drop column answer_at, drop column script_ok_at, drop column post_ok_at, drop column promised_on, drop column post_time, drop column late_at, drop column lesson, drop column boost_yes_at, drop column idea_by, drop column task_id;
create policy content_calendar_insert on public.content_calendar for insert to authenticated with check (is_managing_director() or current_department_slug() = any (array['social_media', 'call_center', 'marketing_sales_bd']));
create policy content_calendar_update on public.content_calendar for update to authenticated using ((select is_managing_director()) or (select current_department_slug()) = any (array['social_media', 'marketing_sales_bd']) or made_by = (select auth.uid()) or created_by = (select auth.uid())) with check ((select is_managing_director()) or (select current_department_slug()) = any (array['social_media', 'marketing_sales_bd']) or made_by = (select auth.uid()) or created_by = (select auth.uid()));
create policy content_calendar_delete on public.content_calendar for delete to authenticated using ((select is_managing_director()) or (select current_department_slug()) = any (array['social_media', 'marketing_sales_bd']) or created_by = (select auth.uid()));
create policy content_post_stats_insert on public.content_post_stats for insert to authenticated with check (source = 'manual' and exists (select 1 from content_calendar c where c.id = content_post_stats.post_id and (is_managing_director() or current_department_slug() = 'social_media' or c.made_by = auth.uid() or c.created_by = auth.uid())));
commit;
