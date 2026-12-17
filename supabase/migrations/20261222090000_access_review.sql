-- Access review (18 Dec 2026, approved by Administration).
--
-- 1. Driver money: SEEING and CHANGING are now two different checks.
--    recovery_staff()       = who may record, edit or delete driver payments
--                             and fines (and run the Recovery actions):
--                             Administration, Fleet, Finance, and anyone with
--                             the 'recovery' access grant. IT is no longer in it.
--    driver_money_viewer()  = who may SEE them: the above, plus IT and the
--                             Call Center (drivers call to confirm what they
--                             paid; the Call Center can't record anything).
-- 2. The Call Center can read the Insider drivers and cars (to answer about a
--    driver's week), still without any right to change them.
-- 3. Marketing/Sales/BD can read the company clients and their trips.
-- 4. Finance can read the Non-Insider drivers and cars (the Commissions page).
-- Only SELECT rules change here, plus recovery_staff() losing IT.

CREATE OR REPLACE FUNCTION public.recovery_staff()
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  select is_managing_director()
    or coalesce(current_department_slug() = any (array['fleet', 'finance']), false)
    or exists (select 1 from access_grants where profile_id = auth.uid() and area = 'recovery');
$$;

CREATE OR REPLACE FUNCTION public.driver_money_viewer()
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  select recovery_staff()
    or coalesce(current_department_slug() = any (array['it', 'call_center']), false);
$$;
REVOKE ALL ON FUNCTION public.driver_money_viewer() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.driver_money_viewer() TO authenticated;

-- 1. Seeing driver money.
ALTER POLICY driver_deposits_select ON driver_deposits USING (driver_money_viewer());
ALTER POLICY driver_fines_select ON driver_fines USING (driver_money_viewer());
ALTER POLICY driver_fine_payments_select ON driver_fine_payments USING (driver_money_viewer());
ALTER POLICY receipts_read ON receipts USING (driver_money_viewer());
ALTER POLICY recovery_adjustments_read ON recovery_adjustments USING (driver_money_viewer());
ALTER POLICY recovery_assignments_read ON recovery_assignments USING (driver_money_viewer());
ALTER POLICY recovery_day_notes_read ON recovery_day_notes USING (driver_money_viewer());
ALTER POLICY recovery_driver_weeks_read ON recovery_driver_weeks USING (driver_money_viewer());
ALTER POLICY recovery_openings_read ON recovery_openings USING (driver_money_viewer());
ALTER POLICY recovery_week_log_read ON recovery_week_log USING (driver_money_viewer());

-- 2. Insider drivers and cars: the Call Center reads them too.
ALTER POLICY drivers_select ON drivers
  USING ((current_department_slug() = ANY (ARRAY['fleet', 'it', 'finance', 'call_center'])) OR is_managing_director());
ALTER POLICY vehicles_select ON vehicles
  USING ((current_department_slug() = ANY (ARRAY['fleet', 'it', 'finance', 'call_center'])) OR is_managing_director());
ALTER POLICY driver_pauses_select ON driver_pauses
  USING ((current_department_slug() = ANY (ARRAY['fleet', 'it', 'finance', 'call_center'])) OR is_managing_director());
ALTER POLICY driver_car_assignments_select ON driver_car_assignments
  USING (is_managing_director() OR (current_department_slug() = ANY (ARRAY['fleet', 'it', 'finance', 'call_center'])));

-- 3. Company clients and their trips: Marketing/Sales/BD reads them.
ALTER POLICY bc_select ON business_clients
  USING (can_tag_trips() OR (current_department_slug() = ANY (ARRAY['it', 'marketing_sales_bd'])) OR has_access_grant('business'));
ALTER POLICY bct_select ON business_client_trips
  USING (can_tag_trips() OR (current_department_slug() = ANY (ARRAY['it', 'marketing_sales_bd'])) OR has_access_grant('business'));
ALTER POLICY bcr_select ON business_client_riders
  USING (can_tag_trips() OR (current_department_slug() = ANY (ARRAY['it', 'marketing_sales_bd'])) OR has_access_grant('business'));
ALTER POLICY bctl_select ON business_client_trip_log
  USING (can_tag_trips() OR (current_department_slug() = ANY (ARRAY['it', 'marketing_sales_bd'])) OR has_access_grant('business'));
ALTER POLICY platform_trips_select ON platform_trips
  USING (is_managing_director() OR (current_department_slug() = ANY (ARRAY['call_center', 'fleet', 'finance', 'it', 'marketing_sales_bd'])));

-- 4. Non-Insider drivers and cars: Finance reads them (Commissions).
ALTER POLICY platform_drivers_select ON platform_drivers
  USING ((current_department_slug() = ANY (ARRAY['fleet', 'call_center', 'it', 'finance'])) OR is_managing_director());
ALTER POLICY platform_cars_select ON platform_cars
  USING ((current_department_slug() = ANY (ARRAY['fleet', 'call_center', 'it', 'finance'])) OR is_managing_director());
