-- Takes back 20261229092000. Meetings, promises and flags already written are
-- kept: only the access and the automatic parts are removed.
begin;
drop policy if exists tasks_head_select on public.tasks;
drop policy if exists tasks_head_insert on public.tasks;
drop policy if exists tasks_head_update on public.tasks;
drop policy if exists tasks_head_delete on public.tasks;
drop trigger if exists cc_rota_published on public.call_center_rota_weeks;
update public.cc_settings set app_money_from = null;
revoke execute on function public.open_app_money_flags(), public.flag_late_shifts() from service_role;
delete from public.notification_rules where key in ('shift_late', 'driver_flag', 'ask_answered');
commit;
