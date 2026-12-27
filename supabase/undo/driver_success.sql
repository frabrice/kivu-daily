-- Undo of 20270107090000_driver_success.sql. Put the old website and functions back first.
-- It deletes the calls, problems, applicant calls and lost-trip reasons written since.
begin;
delete from notification_rules where key in ('success_accident', 'success_problem_late', 'success_few_online', 'success_week', 'success_month');
drop function public.cc_lines(uuid, date, date);
alter function public.cc_lines_moto(uuid, date, date) rename to cc_lines;
drop function public.update_branding_signup(uuid, text, text, date, numeric, text, date);
alter function public.update_branding_signup_all(uuid, text, text, date, numeric, text, date) rename to update_branding_signup;
grant execute on function public.update_branding_signup(uuid, text, text, date, numeric, text, date) to authenticated;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure::text sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('success_holder', 'success_lead', 'success_viewer', 'success_works', 'driver_kept_off', 'driver_online_min', 'success_log', 'may_drive', 'success_steps', 'open_driver_problem', 'answer_driver_problem', 'problem_rows', 'my_driver_problems',
      'save_driver_talk', 'lost_trips', 'save_trip_loss', 'save_applicant_call', 'applicant_rows', 'success_week', 'week_message_sent', 'success_board', 'success_line', 'success_tick', 'success_facts') loop
    execute 'drop function ' || f.sig || ' cascade';
  end loop;
end $$;
update driver_offline_reasons set reason = 'other', note = coalesce(nullif(trim(note), ''), 'Not our driver any more') where reason = 'left';
alter table public.driver_offline_reasons drop constraint driver_offline_reasons_reason_check;
alter table public.driver_offline_reasons add constraint driver_offline_reasons_reason_check check (reason in ('garage', 'sick', 'day_off', 'phone', 'accident', 'payment', 'other'));
update cc_settings set app_money_from = null where id = 1 and app_money_from = date '2027-01-10';
drop table public.driver_week_messages, public.applicant_checks, public.trip_losses, public.driver_problems, public.driver_talks, public.success_days, public.success_items, public.driver_day_log, public.success_settings;
commit;
