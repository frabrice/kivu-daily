-- Undo of 20270109090000_it_desk.sql. Put the old website and functions back first.
-- It deletes the lines, the first things and the answers to "is it live?". Jobs already marked done stay done.
begin;
delete from notification_events where rule_key in ('it_stuck', 'it_app_down', 'it_app_back') and processed_at is null;
delete from notification_rules where key in ('it_stuck', 'it_app_down', 'it_app_back');
drop function if exists public.it_tick(), public.it_mark(bigint, text), public.answer_it_request(uuid, text, text), public.it_first_move(uuid, text, text), public.it_first_save(text), public.it_answer(uuid, text), public.it_say(text, text), public.it_desk(), public.it_saves(date);
create or replace function public.is_it_lead() returns boolean language sql stable security definer set search_path to 'public' as $$
  SELECT is_managing_director() OR EXISTS (SELECT 1 FROM it_members WHERE profile_id = auth.uid() AND role IN ('head', 'md'));
$$;
drop function if exists public.it_hand(), public.it_holder();
drop table if exists public.it_log, public.it_first, public.it_watch;
alter table public.it_issues drop column if exists live_check, drop column if exists live_hint, drop column if exists live_checked_at, drop column if exists live_checked_by;
update it_members set checks_in = true where role <> 'md';
update recurring_tasks set is_active = true where target_duty = 'route_it' and title in ('Test the driver and passenger apps: login, booking, payment', 'Send the team a short note on what changed in the apps this week');
commit;
