-- Access rules checked once per request instead of once per row; same meaning.
-- To go back: supabase/undo/faster_rules_2_other_lists.sql
begin;
alter policy "ag_select" on public."access_grants"
  using (((profile_id = (select auth.uid())) OR (select is_managing_director())));
alter policy "ag_write" on public."access_grants"
  using ((select is_managing_director()))
  with check ((select is_managing_director()));
alter policy "activity_log_select" on public."activity_log"
  using (((select is_managing_director()) OR ((md_only = false) AND ((department_id IS NULL) OR (department_id = (select current_department_id()))))));
alter policy "app_match_rejects_select" on public."app_match_rejects"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'finance'::text, 'it'::text]))));
alter policy "assistant_questions_read" on public."assistant_questions"
  using (((user_id = (select auth.uid())) OR (select is_managing_director()) OR ((select current_department_slug()) = 'it'::text)));
alter policy "bt_write" on public."booking_types"
  using ((select is_managing_director()))
  with check ((select is_managing_director()));
alter policy "bk_select" on public."bookings"
  using (((booked_by = (select auth.uid())) OR (select is_managing_director()) OR (EXISTS ( SELECT 1
   FROM booking_types t
  WHERE ((t.id = bookings.type_id) AND (t.host_id = (select auth.uid())))))));
alter policy "bs_select" on public."branding_signups"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['finance'::text, 'fleet'::text, 'call_center'::text])) OR (EXISTS ( SELECT 1
   FROM responsibilities r
  WHERE ((r.key = 'branding_signups'::text) AND (r.profile_id = (select auth.uid())))))));
alter policy "bcr_select" on public."business_client_riders"
  using (((select can_tag_trips()) OR ((select current_department_slug()) = ANY (ARRAY['it'::text, 'marketing_sales_bd'::text])) OR (select has_access_grant('business'::text))));
alter policy "bcr_write" on public."business_client_riders"
  using ((select can_tag_trips()))
  with check ((select can_tag_trips()));
alter policy "bctl_select" on public."business_client_trip_log"
  using (((select can_tag_trips()) OR ((select current_department_slug()) = ANY (ARRAY['it'::text, 'marketing_sales_bd'::text])) OR (select has_access_grant('business'::text))));
alter policy "bc_select" on public."business_clients"
  using (((select can_tag_trips()) OR ((select current_department_slug()) = ANY (ARRAY['it'::text, 'marketing_sales_bd'::text])) OR (select has_access_grant('business'::text))));
alter policy "bc_write" on public."business_clients"
  using ((select can_bill()))
  with check ((select can_bill()));
alter policy "bip_select" on public."business_invoice_payments"
  using (((select can_bill()) OR (select has_access_grant('business'::text))));
alter policy "bi_select" on public."business_invoices"
  using (((select can_bill()) OR (select has_access_grant('business'::text))));
alter policy "call_logs_select" on public."call_logs"
  using ((((select current_department_slug()) = ANY (ARRAY['call_center'::text, 'it'::text])) OR (select is_managing_director()) OR (select recovery_staff())));
alter policy "call_logs_write" on public."call_logs"
  using ((((select current_department_slug()) = 'call_center'::text) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = 'call_center'::text) OR (select is_managing_director())));
alter policy "call_outcomes_select" on public."call_outcomes"
  using ((((select current_department_slug()) = ANY (ARRAY['call_center'::text, 'it'::text])) OR (select is_managing_director()) OR (select recovery_staff())));
alter policy "call_outcomes_write" on public."call_outcomes"
  using ((select is_managing_director()))
  with check ((select is_managing_director()));
alter policy "call_reasons_select" on public."call_reasons"
  using ((((select current_department_slug()) = ANY (ARRAY['call_center'::text, 'it'::text])) OR (select is_managing_director()) OR (select recovery_staff())));
alter policy "call_reasons_write" on public."call_reasons"
  using ((select is_managing_director()))
  with check ((select is_managing_director()));
alter policy "call_scripts_select" on public."call_scripts"
  using ((((select current_department_slug()) = 'call_center'::text) OR (select is_managing_director())));
alter policy "call_scripts_write" on public."call_scripts"
  using ((((select current_department_slug()) = 'call_center'::text) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = 'call_center'::text) OR (select is_managing_director())));
alter policy "campaigns_select" on public."campaigns"
  using ((((select current_department_slug()) = 'marketing_sales_bd'::text) OR (select is_managing_director())));
alter policy "campaigns_write" on public."campaigns"
  using ((((select current_department_slug()) = 'marketing_sales_bd'::text) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = 'marketing_sales_bd'::text) OR (select is_managing_director())));
alter policy "car_state_log_read" on public."car_state_log"
  using ((select fleet_staff()));
alter policy "charging_station_guns_md_select" on public."charging_station_guns"
  using ((select is_managing_director()));
alter policy "charging_station_photos_md_select" on public."charging_station_photos"
  using ((select is_managing_director()));
alter policy "charging_stations_md_select" on public."charging_stations"
  using ((select is_managing_director()));
alter policy "comments_select" on public."comments"
  using ((((select auth.uid()) = target_user_id) OR ((select auth.uid()) = author_id) OR (select is_managing_director())));
alter policy "cel_select" on public."commission_exemption_log"
  using (((select can_bill()) OR ((select current_department_slug()) = ANY (ARRAY['call_center'::text, 'it'::text]))));
alter policy "ce_select" on public."commission_exemptions"
  using (((select can_bill()) OR ((select current_department_slug()) = ANY (ARRAY['call_center'::text, 'it'::text]))));
alter policy "cf_select" on public."commission_followups"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['call_center'::text, 'finance'::text])) OR (select is_plan_admin())));
alter policy "cb_select" on public."company_budgets"
  using (((select is_plan_admin()) OR ((select current_department_slug()) = 'finance'::text) OR ((department_slug IS NOT NULL) AND (department_slug = (select plan_head_dept())))));
alter policy "company_cash_checks_admin" on public."company_cash_checks"
  using ((select is_plan_admin()))
  with check ((select is_plan_admin()));
alter policy "cd_select" on public."company_decisions"
  using (((select is_plan_admin()) OR ((select plan_head_dept()) = ANY (departments))));
alter policy "cd_write" on public."company_decisions"
  using ((select is_plan_admin()))
  with check ((select is_plan_admin()));
alter policy "company_expansion_gates_read" on public."company_expansion_gates"
  using ((select is_plan_member()));
alter policy "company_expansion_gates_write" on public."company_expansion_gates"
  using ((select is_plan_admin()))
  with check ((select is_plan_admin()));
alter policy "company_expansion_needs_read" on public."company_expansion_needs"
  using ((select is_plan_member()));
alter policy "company_expansion_needs_write" on public."company_expansion_needs"
  using ((select is_plan_admin()))
  with check ((select is_plan_admin()));
alter policy "company_expansion_stages_read" on public."company_expansion_stages"
  using ((select is_plan_member()));
alter policy "company_expansion_stages_write" on public."company_expansion_stages"
  using ((select is_plan_admin()))
  with check ((select is_plan_admin()));
alter policy "company_funding_admin" on public."company_funding"
  using ((select is_plan_admin()))
  with check ((select is_plan_admin()));
alter policy "company_funding_uses_admin" on public."company_funding_uses"
  using ((select is_plan_admin()))
  with check ((select is_plan_admin()));
alter policy "ckr_select" on public."company_key_results"
  using ((select is_plan_member()));
alter policy "ckr_write" on public."company_key_results"
  using ((select is_plan_admin()))
  with check ((select is_plan_admin()));
alter policy "cma_select" on public."company_marketing_activities"
  using (((select is_plan_admin()) OR ((select plan_head_dept()) = ANY (departments))));
alter policy "cma_write" on public."company_marketing_activities"
  using (((select is_plan_admin()) OR ((select plan_head_dept()) = ANY (departments))))
  with check (((select is_plan_admin()) OR ((select plan_head_dept()) = ANY (departments))));
alter policy "company_money_settings_admin" on public."company_money_settings"
  using ((select is_plan_admin()))
  with check ((select is_plan_admin()));
alter policy "cmr_admin" on public."company_monthly_reviews"
  using ((select is_plan_admin()))
  with check ((select is_plan_admin()));
alter policy "co_select" on public."company_objectives"
  using ((select is_plan_member()));
alter policy "co_write" on public."company_objectives"
  using ((select is_plan_admin()))
  with check ((select is_plan_admin()));
alter policy "cpm_select" on public."company_plan_members"
  using (((profile_id = (select auth.uid())) OR (select is_plan_admin())));
alter policy "cpm_write" on public."company_plan_members"
  using ((select is_managing_director()))
  with check ((select is_managing_director()));
alter policy "cp_select" on public."company_priorities"
  using (((select is_plan_admin()) OR ((select plan_head_dept()) = ANY (departments))));
alter policy "company_scenarios_admin" on public."company_scenarios"
  using ((select is_plan_admin()))
  with check ((select is_plan_admin()));
alter policy "company_signing_read" on public."company_signing"
  using (((select fleet_staff()) OR (select staff_admin())));
alter policy "cv_select" on public."company_vision"
  using ((select is_plan_member()));
alter policy "contacts_select" on public."contacts"
  using ((((select current_department_slug()) = 'marketing_sales_bd'::text) OR (select is_managing_director())));
alter policy "contacts_write" on public."contacts"
  using ((((select current_department_slug()) = 'marketing_sales_bd'::text) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = 'marketing_sales_bd'::text) OR (select is_managing_director())));
alter policy "document_categories_select" on public."document_categories"
  using (((select is_managing_director()) OR (is_default AND ((department_id IS NULL) OR (department_id = (select current_department_id())))) OR ((NOT is_default) AND (created_by = (select auth.uid())))));
alter policy "documents_select" on public."documents"
  using (((select is_managing_director()) OR (uploader_id = (select auth.uid())) OR (((department_id IS NULL) OR (department_id = (select current_department_id()))) AND document_category_is_default(category_id))));
alter policy "driver_agreements_read" on public."driver_agreements"
  using ((select fleet_staff()));
alter policy "driver_app_links_select" on public."driver_app_links"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['call_center'::text, 'fleet'::text, 'finance'::text, 'it'::text]))));
alter policy "driver_app_links_write" on public."driver_app_links"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text]))))
  with check ((((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text]))) AND (linked_by = (select auth.uid()))));
alter policy "driver_applications_read" on public."driver_applications"
  using ((select fleet_staff()));
alter policy "driver_car_assignments_select" on public."driver_car_assignments"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text, 'finance'::text, 'call_center'::text]))));
alter policy "driver_contract_events_select" on public."driver_contract_events"
  using ((((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text])) OR (select is_managing_director())));
alter policy "driver_documents_select" on public."driver_documents"
  using ((((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text])) OR (select is_managing_director())));
alter policy "driver_fine_payments_select" on public."driver_fine_payments"
  using ((select driver_money_viewer()));
alter policy "driver_fines_select" on public."driver_fines"
  using ((select driver_money_viewer()));
alter policy "driver_fresh_starts_select" on public."driver_fresh_starts"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'finance'::text, 'it'::text]))));
alter policy "dm_write" on public."driver_models"
  using (((select is_managing_director()) OR ((select current_department_slug()) = 'finance'::text)))
  with check (((select is_managing_director()) OR ((select current_department_slug()) = 'finance'::text)));
alter policy "dmr_select" on public."driver_money_reviews"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text, 'finance'::text]))));
alter policy "driver_offline_reasons_select" on public."driver_offline_reasons"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['call_center'::text, 'fleet'::text, 'finance'::text, 'it'::text]))));
alter policy "driver_offline_reasons_write" on public."driver_offline_reasons"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['call_center'::text, 'fleet'::text]))))
  with check (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['call_center'::text, 'fleet'::text]))));
alter policy "driver_pauses_select" on public."driver_pauses"
  using ((((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text, 'finance'::text, 'call_center'::text])) OR (select is_managing_director())));
alter policy "dpc_select" on public."driver_payment_calls"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text, 'finance'::text, 'call_center'::text])) OR (select is_driver_payment_followup()) OR (created_by = (select auth.uid()))));
alter policy "email_logs_select" on public."email_logs"
  using (((select is_managing_director()) OR ((select current_department_slug()) = 'it'::text)));
alter policy "email_preferences_own_select" on public."email_preferences"
  using ((user_id = (select auth.uid())));
alter policy "email_prefs_select_view_as" on public."email_preferences"
  using ((user_id = (select viewing_as())));
alter policy "features_select" on public."features"
  using ((((select current_department_slug()) = 'it'::text) OR (select is_managing_director())));
alter policy "features_write" on public."features"
  using ((((select current_department_slug()) = 'it'::text) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = 'it'::text) OR (select is_managing_director())));
alter policy "finance_accounts_select" on public."finance_accounts"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "finance_adjustments_select" on public."finance_adjustments"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director()) OR (select can_adjust_balances())));
alter policy "finance_reconciliations_select" on public."finance_reconciliations"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "finance_reference_counters_select" on public."finance_reference_counters"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "fleet_admin_requests_select" on public."fleet_admin_requests"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'finance'::text, 'it'::text]))));
alter policy "fleet_admin_requests_write" on public."fleet_admin_requests"
  using (((select is_managing_director()) OR ((select current_department_slug()) = 'fleet'::text)))
  with check (((select is_managing_director()) OR ((select current_department_slug()) = 'fleet'::text)));
alter policy "fleet_shift_hours_select" on public."fleet_shift_hours"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['call_center'::text, 'fleet'::text, 'finance'::text, 'it'::text]))));
alter policy "fleet_sync_log_select" on public."fleet_sync_log"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'finance'::text, 'it'::text]))));
alter policy "freelance_drivers_read" on public."freelance_drivers"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'finance'::text, 'it'::text]))));
alter policy "freelance_drivers_write" on public."freelance_drivers"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'finance'::text]))))
  with check (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'finance'::text]))));
alter policy "freelance_shifts_read" on public."freelance_shifts"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'finance'::text, 'it'::text]))));
alter policy "freelance_shifts_write" on public."freelance_shifts"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'finance'::text]))))
  with check (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'finance'::text]))));
alter policy "ha_write" on public."host_availability"
  using (((host_id = (select auth.uid())) OR (select is_managing_director())))
  with check (((host_id = (select auth.uid())) OR (select is_managing_director())));
alter policy "hb_select" on public."host_blocked"
  using (((host_id = (select auth.uid())) OR (select is_managing_director())));
alter policy "hb_write" on public."host_blocked"
  using (((host_id = (select auth.uid())) OR (select is_managing_director())))
  with check (((host_id = (select auth.uid())) OR (select is_managing_director())));
alter policy "is_select" on public."invoice_settings"
  using (((select can_bill()) OR (select has_access_grant('business'::text))));
alter policy "ita_write" on public."it_areas"
  using ((select is_it_lead()))
  with check ((select is_it_lead()));
alter policy "itbl_select" on public."it_budget_lines"
  using (((select is_it_member()) OR ((select current_department_slug()) = 'finance'::text)));
alter policy "itbl_write" on public."it_budget_lines"
  using ((select is_it_lead()))
  with check ((select is_it_lead()));
alter policy "itc_select" on public."it_checkins"
  using ((select is_it_member()));
alter policy "itcommit_select" on public."it_commits"
  using ((select is_it_member()));
alter policy "itdec_select" on public."it_decisions"
  using ((select is_it_member()));
alter policy "itt_select" on public."it_feature_ticks"
  using ((select is_it_member()));
alter policy "itt_write" on public."it_feature_ticks"
  using ((select is_it_lead()))
  with check ((select is_it_lead()));
alter policy "itf_select" on public."it_features"
  using ((select is_it_member()));
alter policy "itf_write" on public."it_features"
  using ((select is_it_lead()))
  with check ((select is_it_lead()));
alter policy "ithset_select" on public."it_health_settings"
  using ((select is_it_member()));
alter policy "ithsnap_select" on public."it_health_snapshots"
  using ((select is_it_member()));
alter policy "itin_select" on public."it_inbox"
  using (((select is_it_member()) OR (submitted_by = (select auth.uid()))));
alter policy "itin2_select" on public."it_initiatives"
  using (((select is_it_member()) OR ((select current_department_slug()) = 'finance'::text)));
alter policy "itie_select" on public."it_issue_events"
  using ((select is_it_member()));
alter policy "itkr_select" on public."it_key_results"
  using (((select is_it_member()) OR ((select current_department_slug()) = 'finance'::text)));
alter policy "itkr_write" on public."it_key_results"
  using ((select is_it_lead()))
  with check ((select is_it_lead()));
alter policy "itms_select" on public."it_milestones"
  using ((select is_it_member()));
alter policy "itms_write" on public."it_milestones"
  using ((select is_it_lead()))
  with check ((select is_it_lead()));
alter policy "ito_select" on public."it_objectives"
  using (((select is_it_member()) OR ((select current_department_slug()) = 'finance'::text)));
alter policy "ito_write" on public."it_objectives"
  using ((select is_it_lead()))
  with check ((select is_it_lead()));
alter policy "itp_select" on public."it_products"
  using ((select is_it_member()));
alter policy "itp_write" on public."it_products"
  using ((select is_it_lead()))
  with check ((select is_it_lead()));
alter policy "itrel_write" on public."it_releases"
  using ((select is_it_lead()))
  with check ((select is_it_lead()));
alter policy "itwr_select" on public."it_weekly_reviews"
  using ((select is_it_member()));
alter policy "itwr_write" on public."it_weekly_reviews"
  using ((select is_it_member()))
  with check ((select is_it_member()));
alter policy "kivuride_admin_accounts_select" on public."kivuride_admin_accounts"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['call_center'::text, 'finance'::text]))));
alter policy "kivuride_admin_accounts_write" on public."kivuride_admin_accounts"
  using ((select is_managing_director()))
  with check ((select is_managing_director()));
alter policy "login_phones_read" on public."login_phones"
  using ((( SELECT login_ok() AS login_ok) AND ((profile_id = (select auth.uid())) OR (select is_managing_director()))));
alter policy "ms_select" on public."meeting_series"
  using (((select is_managing_director()) OR ((select auth.uid()) = ANY (expected)) OR (host_id = (select auth.uid())) OR (note_taker_id = (select auth.uid())) OR (with_profile = (select auth.uid()))));
alter policy "ms_write" on public."meeting_series"
  using ((select is_managing_director()))
  with check ((select is_managing_director()));
alter policy "msl_write" on public."meeting_slots"
  using ((select is_managing_director()))
  with check ((select is_managing_director()));
alter policy "meetings_select" on public."meetings"
  using ((((select auth.uid()) = author_id) OR (visibility = 'company'::text) OR ((visibility = 'md'::text) AND (select is_managing_director())) OR ((visibility = 'department'::text) AND ((department_id = (select current_department_id())) OR (select is_managing_director())))));
alter policy "milestones_select" on public."milestones"
  using ((((select current_department_slug()) = 'it'::text) OR (select is_managing_director())));
alter policy "milestones_write" on public."milestones"
  using ((((select current_department_slug()) = 'it'::text) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = 'it'::text) OR (select is_managing_director())));
alter policy "mr_kivu_task_drafts_md_read" on public."mr_kivu_task_drafts"
  using ((select is_managing_director()));
alter policy "mr_kivu_tour_seen_read" on public."mr_kivu_tour_seen"
  using (((profile_id = (select auth.uid())) OR (select is_managing_director())));
alter policy "mr_kivu_whatsapp_read" on public."mr_kivu_whatsapp"
  using (((profile_id = (select auth.uid())) OR (select is_managing_director())));
alter policy "newsletter_sends_finance_all" on public."newsletter_sends"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "newsletter_vehicle_reports_finance_all" on public."newsletter_vehicle_reports"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "newsletter_vehicle_reports_fleet_read" on public."newsletter_vehicle_reports"
  using (((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text])));
alter policy "newsletters_finance_all" on public."newsletters"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "notif_select" on public."notifications"
  using (((select auth.uid()) = user_id));
alter policy "notif_select_view_as" on public."notifications"
  using ((user_id = (select viewing_as())));
alter policy "omr_select" on public."other_money_received"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'it'::text, 'finance'::text])) OR (select is_driver_payment_followup())));
alter policy "outreach_rounds_select" on public."outreach_rounds"
  using ((((select current_department_slug()) = ANY (ARRAY['call_center'::text, 'fleet'::text, 'it'::text, 'finance'::text])) OR (select is_managing_director())));
alter policy "owner_agreements_read" on public."owner_agreements"
  using ((select owner_agreement_staff()));
alter policy "payroll_employees_select" on public."payroll_employees"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "payroll_lines_select" on public."payroll_lines"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "payroll_runs_select" on public."payroll_runs"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "platform_fleet_companies_select" on public."platform_fleet_companies"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'finance'::text, 'it'::text]))));
alter policy "platform_sync_state_select" on public."platform_sync_state"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['call_center'::text, 'fleet'::text, 'finance'::text, 'it'::text]))));
alter policy "platform_trip_offers_select" on public."platform_trip_offers"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['call_center'::text, 'fleet'::text, 'finance'::text, 'it'::text]))));
alter policy "platform_trip_status_log_select" on public."platform_trip_status_log"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['call_center'::text, 'fleet'::text, 'finance'::text, 'it'::text]))));
alter policy "platform_vehicles_select" on public."platform_vehicles"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'finance'::text, 'it'::text]))));
alter policy "products_select" on public."products"
  using ((((select current_department_slug()) = 'it'::text) OR (select is_managing_director())));
alter policy "products_write" on public."products"
  using ((((select current_department_slug()) = 'it'::text) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = 'it'::text) OR (select is_managing_director())));
alter policy "receipts_read" on public."receipts"
  using ((select driver_money_viewer()));
alter policy "recovery_adjustments_read" on public."recovery_adjustments"
  using ((select driver_money_viewer()));
alter policy "recovery_assignments_read" on public."recovery_assignments"
  using ((select driver_money_viewer()));
alter policy "recovery_day_notes_read" on public."recovery_day_notes"
  using ((select driver_money_viewer()));
alter policy "recovery_driver_weeks_read" on public."recovery_driver_weeks"
  using ((select driver_money_viewer()));
alter policy "recovery_openings_read" on public."recovery_openings"
  using ((select driver_money_viewer()));
alter policy "recovery_week_log_read" on public."recovery_week_log"
  using ((select driver_money_viewer()));
alter policy "recurring_tasks_md_write" on public."recurring_tasks"
  using ((select is_managing_director()))
  with check ((select is_managing_director()));
alter policy "script_cards_md_write" on public."script_cards"
  using ((select is_managing_director()))
  with check ((select is_managing_director()));
alter policy "script_cards_select" on public."script_cards"
  using ((approved OR (select is_managing_director())));
alter policy "shift_handovers_select" on public."shift_handovers"
  using ((((select current_department_slug()) = 'call_center'::text) OR (select is_managing_director())));
alter policy "staff_changes_read" on public."staff_changes"
  using ((select staff_admin()));
alter policy "staff_contracts_admin" on public."staff_contracts"
  using ((select staff_admin()));
alter policy "staff_salary_payments_read" on public."staff_salary_payments"
  using ((select staff_admin()));
alter policy "survey_cases_md_all" on public."survey_cases"
  using ((select is_managing_director()))
  with check ((select is_managing_director()));
alter policy "survey_collectors_md_all" on public."survey_collectors"
  using ((select is_managing_director()))
  with check ((select is_managing_director()));
alter policy "user_stories_select" on public."user_stories"
  using ((((select current_department_slug()) = 'it'::text) OR (select is_managing_director())));
alter policy "user_stories_write" on public."user_stories"
  using ((((select current_department_slug()) = 'it'::text) OR (select is_managing_director())))
  with check ((((select current_department_slug()) = 'it'::text) OR (select is_managing_director())));
alter policy "vehicle_app_links_select" on public."vehicle_app_links"
  using (((select is_managing_director()) OR ((select current_department_slug()) = ANY (ARRAY['fleet'::text, 'finance'::text, 'it'::text]))));
alter policy "vehicle_owners_select" on public."vehicle_owners"
  using ((((select current_department_slug()) = 'finance'::text) OR (select is_managing_director())));
alter policy "view_as_actions_select" on public."view_as_actions"
  using ((select is_managing_director()));
alter policy "view_as_sessions_select" on public."view_as_sessions"
  using ((select is_managing_director()));
commit;
