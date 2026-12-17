-- Department dashboards review (18 Dec 2026). Read rules only, plus one
-- write rule for the Content calendar. Nothing here changes data.
--
-- 1. IT reads "Mr. Kivu answers" (assistant_questions): IT owns Mr. Kivu.
-- 2. Marketing/Sales/BD edits and deletes Content calendar posts (Social
--    Media has nobody; Marketing already could add posts).
-- 3. IT reads the email log and the notification outbox: the "messages that
--    didn't arrive" panel on IT Health.
-- 4. Fleet and IT read each car's mileage and km to its next service from
--    the owner newsletter reports (newsletter_vehicle_reports). Finance
--    still writes them.
-- 5. One call log between Recovery and the Call Center:
--    - the Call Center reads driver payment calls (it could already add them);
--    - Recovery (recovery_staff()) and IT read the Call Center's driver calls,
--      with their reasons and outcomes.

-- 1
ALTER POLICY assistant_questions_read ON assistant_questions
  USING ((user_id = auth.uid()) OR is_managing_director() OR (current_department_slug() = 'it'));

-- 2
ALTER POLICY content_calendar_update ON content_calendar
  USING (is_managing_director() OR (current_department_slug() = ANY (ARRAY['social_media', 'marketing_sales_bd'])) OR (made_by = auth.uid()) OR (created_by = auth.uid()))
  WITH CHECK (is_managing_director() OR (current_department_slug() = ANY (ARRAY['social_media', 'marketing_sales_bd'])) OR (made_by = auth.uid()) OR (created_by = auth.uid()));
ALTER POLICY content_calendar_delete ON content_calendar
  USING (is_managing_director() OR (current_department_slug() = ANY (ARRAY['social_media', 'marketing_sales_bd'])) OR (created_by = auth.uid()));

-- 3
ALTER POLICY email_logs_select ON email_logs USING (is_managing_director() OR (current_department_slug() = 'it'));
ALTER POLICY notification_outbox_md_select ON notification_outbox USING (is_managing_director() OR (current_department_slug() = 'it'));

-- 4
DROP POLICY IF EXISTS newsletter_vehicle_reports_fleet_read ON newsletter_vehicle_reports;
CREATE POLICY newsletter_vehicle_reports_fleet_read ON newsletter_vehicle_reports FOR SELECT TO authenticated
  USING (current_department_slug() = ANY (ARRAY['fleet', 'it']));

-- 5
ALTER POLICY dpc_select ON driver_payment_calls
  USING (is_managing_director() OR (current_department_slug() = ANY (ARRAY['fleet', 'it', 'finance', 'call_center'])) OR is_driver_payment_followup() OR (created_by = auth.uid()));
ALTER POLICY call_logs_select ON call_logs
  USING ((current_department_slug() = ANY (ARRAY['call_center', 'it'])) OR is_managing_director() OR recovery_staff());
ALTER POLICY call_reasons_select ON call_reasons
  USING ((current_department_slug() = ANY (ARRAY['call_center', 'it'])) OR is_managing_director() OR recovery_staff());
ALTER POLICY call_outcomes_select ON call_outcomes
  USING ((current_department_slug() = ANY (ARRAY['call_center', 'it'])) OR is_managing_director() OR recovery_staff());
