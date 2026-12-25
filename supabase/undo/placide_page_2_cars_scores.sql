-- Undo of 20270102091000_fleet_cars_scores.sql. Run this BEFORE placide_page_1_money.sql.
-- It deletes the handover forms, car checks, repairs and Placide's meetings written since.
begin;
delete from notification_rules where key in ('fleet_evening', 'fleet_owners_short', 'fleet_papers');
drop trigger if exists car_accident_tell on public.car_state_log;
delete from public.check_ins where team = 'fleet';
drop policy if exists check_ins_read on public.check_ins;
create policy check_ins_read on public.check_ins for select to authenticated using ((select is_managing_director()) or lead_id = (select auth.uid()) or agent_id = (select auth.uid()) or (kind <> 'private' and (select is_cc_head())));
do $$
begin
  execute replace(pg_get_functiondef('public.finish_check_in(uuid, jsonb)'::regprocedure), '(case when c.team = ''fleet'' then ''/fleet/meetings?m='' else ''/call-center/meetings?m='' end)', '''/call-center/meetings?m=''');
  execute replace(pg_get_functiondef('public.ask_administration(text)'::regprocedure), 'is_cc_head() or holds_duty(''car_recovery'') or current_department_slug()', 'is_cc_head() or current_department_slug()');
end $$;
alter table public.check_ins drop column if exists team;
drop function if exists public.start_fleet_meeting(text), public.fleet_scores(int), public.fleet_lines(date, date), public.fleet_day_facts(date), public.car_papers(), public.car_accident_tell(),
  public.open_next_week_by_itself(), public.excuse_garage_days(), public.close_repair(uuid, date, text), public.move_repair(uuid, date, text), public.open_repair(uuid, text, uuid, date, date, boolean),
  public.save_car_check(jsonb), public.save_handover(jsonb);
alter table public.expenses drop constraint if exists expenses_repair_id_fkey;
drop table if exists public.car_repairs, public.car_checks, public.car_handovers;
drop function if exists public.car_staff();
commit;
