-- Access rules checked once per request instead of once per row; same meaning.
-- To go back: supabase/undo/faster_rules_3_changes.sql
begin;
alter policy "announcements_delete" on public."announcements"
  using ((select is_managing_director()));
alter policy "assistant_questions_rate" on public."assistant_questions"
  using ((user_id = (select auth.uid())))
  with check ((user_id = (select auth.uid())));
alter policy "bct_delete" on public."business_client_trips"
  using (((invoice_id IS NULL) AND ((select can_bill()) OR ((select can_tag_trips()) AND (status = 'pending'::text)))));
alter policy "charging_station_guns_md_delete" on public."charging_station_guns"
  using ((select is_managing_director()));
alter policy "charging_station_photos_md_delete" on public."charging_station_photos"
  using ((select is_managing_director()));
alter policy "charging_stations_md_delete" on public."charging_stations"
  using ((select is_managing_director()));
alter policy "charging_stations_md_update" on public."charging_stations"
  using ((select is_managing_director()))
  with check ((select is_managing_director()));
alter policy "comments_delete" on public."comments"
  using ((((select auth.uid()) = author_id) OR (select is_managing_director())));
alter policy "comments_update" on public."comments"
  using (((select auth.uid()) = author_id))
  with check (((select auth.uid()) = author_id));
alter policy "ce_delete" on public."commission_exemptions"
  using ((select can_bill()));
alter policy "ce_update" on public."commission_exemptions"
  using ((select can_bill()))
  with check ((select can_bill()));
alter policy "cf_delete" on public."commission_followups"
  using (((select is_managing_director()) OR ((agent_id = (select auth.uid())) AND (day = ((now() AT TIME ZONE 'Africa/Kigali'::text))::date))));
alter policy "cf_update" on public."commission_followups"
  using (((select is_managing_director()) OR (agent_id = (select auth.uid()))))
  with check (((select is_managing_director()) OR (agent_id = (select auth.uid()))));
alter policy "cb_delete" on public."company_budgets"
  using (((select is_plan_admin()) OR ((status = 'draft'::text) AND (created_by = (select auth.uid())))));
alter policy "cb_update" on public."company_budgets"
  using (can_edit_company_budget(id))
  with check (((select is_plan_admin()) OR ((department_slug IS NOT NULL) AND (department_slug = (select plan_head_dept())))));
alter policy "cp_delete" on public."company_priorities"
  using ((select is_plan_admin()));
alter policy "cp_update" on public."company_priorities"
  using (((select is_plan_admin()) OR ((created_by = (select auth.uid())) AND (status = 'proposed'::text))))
  with check (((select is_plan_admin()) OR ((status = 'proposed'::text) AND ((select plan_head_dept()) = ANY (departments)))));
alter policy "cv_update" on public."company_vision"
  using ((select is_plan_admin()))
  with check ((select is_plan_admin()));
alter policy "content_calendar_delete" on public."content_calendar"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['social_media'::text, 'marketing_sales_bd'::text])) OR (created_by = (select auth.uid()))));
alter policy "content_calendar_update" on public."content_calendar"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['social_media'::text, 'marketing_sales_bd'::text])) OR (made_by = (select auth.uid())) OR (created_by = (select auth.uid()))))
  with check (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['social_media'::text, 'marketing_sales_bd'::text])) OR (made_by = (select auth.uid())) OR (created_by = (select auth.uid()))));
alter policy "content_votes_delete" on public."content_votes"
  using (((voter_id = (select auth.uid())) AND ((EXTRACT(isodow FROM (now() AT TIME ZONE 'Africa/Kigali'::text)))::integer = 7)));
alter policy "content_votes_update" on public."content_votes"
  using ((voter_id = (select auth.uid())))
  with check (((voter_id = (select auth.uid())) AND content_vote_open(post_id, week_start)));
alter policy "contract_documents_delete" on public."contract_documents"
  using ((select is_managing_director()));
alter policy "document_categories_delete" on public."document_categories"
  using (((NOT is_default) AND ((created_by = (select auth.uid())) OR (select is_managing_director()))));
alter policy "documents_delete" on public."documents"
  using ((((select auth.uid()) = uploader_id) OR (select is_managing_director())));
alter policy "driver_applications_update" on public."driver_applications"
  using ((select fleet_staff()))
  with check ((select fleet_staff()));
alter policy "driver_contract_events_delete" on public."driver_contract_events"
  using ((((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text])) OR (select is_managing_director())));
alter policy "driver_contract_events_update" on public."driver_contract_events"
  using ((((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text])) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text])) OR (select is_managing_director())));
alter policy "driver_deposits_delete" on public."driver_deposits"
  using ((select recovery_staff()));
alter policy "driver_deposits_update" on public."driver_deposits"
  using ((select recovery_staff()))
  with check ((select recovery_staff()));
alter policy "driver_documents_delete" on public."driver_documents"
  using ((((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text])) OR (select is_managing_director())));
alter policy "driver_documents_update" on public."driver_documents"
  using ((((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text])) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text])) OR (select is_managing_director())));
alter policy "driver_fine_payments_delete" on public."driver_fine_payments"
  using ((select recovery_staff()));
alter policy "driver_fine_payments_update" on public."driver_fine_payments"
  using ((select recovery_staff()))
  with check ((select recovery_staff()));
alter policy "driver_fines_delete" on public."driver_fines"
  using ((select recovery_staff()));
alter policy "driver_fines_update" on public."driver_fines"
  using ((select recovery_staff()))
  with check ((select recovery_staff()));
alter policy "dpc_delete" on public."driver_payment_calls"
  using (((select is_managing_director()) OR ((created_by = (select auth.uid())) AND (created_at > (now() - '1 day'::interval)))));
alter policy "dpc_update" on public."driver_payment_calls"
  using (((select is_managing_director()) OR ((created_by = (select auth.uid())) AND (created_at > (now() - '1 day'::interval)))))
  with check (((select is_managing_director()) OR (created_by = (select auth.uid()))));
alter policy "drivers_delete" on public."drivers"
  using ((((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text])) OR (select is_managing_director())));
alter policy "drivers_update" on public."drivers"
  using ((((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text])) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text])) OR (select is_managing_director())));
alter policy "email_preferences_own_update" on public."email_preferences"
  using ((user_id = (select auth.uid())))
  with check ((user_id = (select auth.uid())));
alter policy "finance_reconciliations_delete" on public."finance_reconciliations"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "finance_reconciliations_update" on public."finance_reconciliations"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "finance_transactions_delete" on public."finance_transactions"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "finance_transactions_update" on public."finance_transactions"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "fleet_shift_hours_update" on public."fleet_shift_hours"
  using (((select is_managing_director()) OR ((select current_department_slug()) = 'fleet'::text)))
  with check (((select is_managing_director()) OR ((select current_department_slug()) = 'fleet'::text)));
alter policy "is_update" on public."invoice_settings"
  using ((select can_bill()))
  with check ((select can_bill()));
alter policy "itdec_delete" on public."it_decisions"
  using ((select is_it_lead()));
alter policy "itdec_update" on public."it_decisions"
  using (((select is_it_lead()) OR ((created_by = (select auth.uid())) AND (status = 'proposed'::text))))
  with check ((select is_it_member()));
alter policy "ithset_update" on public."it_health_settings"
  using ((select is_it_lead()))
  with check ((select is_it_lead()));
alter policy "itin2_delete" on public."it_initiatives"
  using ((select is_managing_director()));
alter policy "itin2_update" on public."it_initiatives"
  using ((select is_it_lead()))
  with check ((select is_it_lead()));
alter policy "iti_delete" on public."it_issues"
  using ((select is_it_lead()));
alter policy "iti_update" on public."it_issues"
  using ((select is_it_member()))
  with check ((select is_it_member()));
alter policy "login_phones_clear" on public."login_phones"
  using ((( SELECT login_ok() AS login_ok) AND (select is_managing_director())));
alter policy "mo_delete" on public."meeting_occurrences"
  using ((select is_managing_director()));
alter policy "meetings_delete" on public."meetings"
  using ((((select auth.uid()) = author_id) OR (select is_managing_director())));
alter policy "meetings_update" on public."meetings"
  using ((((select auth.uid()) = author_id) OR (select is_managing_director())))
  with check ((((select auth.uid()) = author_id) OR (select is_managing_director())));
alter policy "mr_kivu_task_drafts_md_edit" on public."mr_kivu_task_drafts"
  using (((select is_managing_director()) AND (status = 'draft'::text)))
  with check ((select is_managing_director()));
alter policy "mr_kivu_tour_seen_update" on public."mr_kivu_tour_seen"
  using ((profile_id = (select auth.uid())))
  with check ((profile_id = (select auth.uid())));
alter policy "mr_kivu_whatsapp_delete" on public."mr_kivu_whatsapp"
  using (((profile_id = (select auth.uid())) OR (select is_managing_director())));
alter policy "notification_rules_md_update" on public."notification_rules"
  using ((select is_managing_director()))
  with check ((select is_managing_director()));
alter policy "notif_delete" on public."notifications"
  using (((select auth.uid()) = user_id));
alter policy "notif_update" on public."notifications"
  using (((select auth.uid()) = user_id))
  with check (((select auth.uid()) = user_id));
alter policy "omr_delete" on public."other_money_received"
  using (((driver_id IS NULL) AND ((select is_managing_director()) OR ((created_by = (select auth.uid())) AND (created_at > (now() - '1 day'::interval))))));
alter policy "omr_update" on public."other_money_received"
  using (((select is_managing_director()) OR ((created_by = (select auth.uid())) AND (created_at > (now() - '1 day'::interval)))))
  with check (((select is_managing_director()) OR (created_by = (select auth.uid()))));
alter policy "payroll_employees_delete" on public."payroll_employees"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "payroll_employees_update" on public."payroll_employees"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "payroll_lines_delete" on public."payroll_lines"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "payroll_lines_update" on public."payroll_lines"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "payroll_runs_delete" on public."payroll_runs"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "payroll_runs_update" on public."payroll_runs"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "payroll_settings_update" on public."payroll_settings"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "profiles_delete" on public."profiles"
  using ((select is_managing_director()));
alter policy "profiles_update" on public."profiles"
  using ((((select auth.uid()) = id) OR (select is_managing_director())))
  with check ((((select auth.uid()) = id) OR (select is_managing_director())));
alter policy "responsibilities_md_update" on public."responsibilities"
  using ((select is_managing_director()))
  with check ((select is_managing_director()));
alter policy "staff_salary_payments_delete" on public."staff_salary_payments"
  using ((select staff_admin()));
alter policy "staff_salary_payments_update" on public."staff_salary_payments"
  using ((select staff_admin()))
  with check ((select staff_admin()));
alter policy "tasks_delete" on public."tasks"
  using ((((select auth.uid()) = user_id) OR (select is_managing_director())));
alter policy "tasks_update" on public."tasks"
  using ((((select auth.uid()) = user_id) OR (select is_managing_director())))
  with check ((((select auth.uid()) = user_id) OR (select is_managing_director())));
alter policy "vehicle_owners_delete" on public."vehicle_owners"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "vehicle_owners_update" on public."vehicle_owners"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "vehicles_delete" on public."vehicles"
  using ((((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text])) OR (select is_managing_director())));
alter policy "vehicles_update" on public."vehicles"
  using ((((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text])) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text])) OR (select is_managing_director())));
commit;
