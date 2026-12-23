-- Same rules, checked once per request instead of once per row.
-- "(select f())" lets Postgres ask the question a single time; who may read
-- what does not change. Only the read rules of the five slowest tables.
begin;
alter policy driver_online_log_select on public.driver_online_log
  using ((select is_managing_director()) or (select current_department_slug()) = any (array['call_center','fleet','finance','it']));
alter policy driver_shift_roster_select on public.driver_shift_roster
  using ((select is_managing_director()) or (select current_department_slug()) = any (array['call_center','fleet','finance','it']));
alter policy platform_driver_status_select on public.platform_driver_status
  using ((select is_managing_director()) or (select current_department_slug()) = any (array['call_center','fleet','finance','it']));
alter policy platform_trips_select on public.platform_trips
  using ((select is_managing_director()) or (select current_department_slug()) = any (array['call_center','fleet','finance','it','marketing_sales_bd']));
alter policy drivers_select on public.drivers
  using ((select current_department_slug()) = any (array['fleet','it','finance','call_center']) or (select is_managing_director()));
commit;
