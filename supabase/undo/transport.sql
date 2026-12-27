-- Undo of 20270105090000_transport.sql. Put the old website and functions back first.
-- It deletes the riders, the rides and the ride requests written since.
begin;
delete from notification_rules where key in ('ride_danger', 'ride_not_home', 'ride_shift_missed', 'ride_list_late', 'transport_month');
drop function public.cc_lines(uuid, date, date);
alter function public.cc_lines_comm(uuid, date, date) rename to cc_lines;
drop trigger if exists moto_after_plan on public.call_center_rota;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure::text sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('transport_holder', 'transport_lead', 'person_short', 'kigali_hm', 'shift_edge', 'rider_ok', 'tell_transport', 'moto_fill', 'moto_sync', 'moto_after_plan', 'moto_list_text', 'my_rides', 'save_my_pickup', 'press_ride', 'can_help_rides', 'rides_now', 'rescue_ride', 'home_check',
      'plan_moto', 'set_travel', 'not_ready', 'send_moto_list', 'rider_says', 'save_rider', 'check_rider', 'stop_rider', 'set_rider_price', 'set_team_car', 'ride_due', 'car_clash', 'free_car', 'ask_ride', 'decide_ride', 'cancel_ride', 'car_km', 'ride_row', 'my_requests', 'moto_week_rows', 'send_moto_week', 'moto_week_paid', 'moto_results', 'transport_board', 'transport_line', 'transport_tick', 'transport_facts') loop
    execute 'drop function ' || f.sig || ' cascade';
  end loop;
end $$;
drop table public.ride_requests, public.moto_weeks, public.moto_lists, public.moto_rides, public.moto_people, public.moto_riders, public.transport_settings;
commit;
