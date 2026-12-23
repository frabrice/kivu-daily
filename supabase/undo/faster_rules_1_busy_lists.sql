begin;
alter policy "bct_select" on public."business_client_trips"
  using ((can_tag_trips() OR (current_department_slug() = ANY (ARRAY['it'::text, 'marketing_sales_bd'::text])) OR has_access_grant('business'::text)));
alter policy "call_center_shifts_select" on public."call_center_shifts"
  using (((current_department_slug() = 'call_center'::text) OR is_managing_director()));
alter policy "contract_documents_select" on public."contract_documents"
  using ((is_managing_director() OR (current_department_slug() = ANY (ARRAY['fleet'::text, 'it'::text, 'finance'::text]))));
alter policy "dept_write" on public."departments"
  using (is_managing_director())
  with check (is_managing_director());
alter policy "dispatches_select" on public."dispatches"
  using (((created_by = auth.uid()) OR is_managing_director() OR (current_department_slug() = 'call_center'::text)));
alter policy "driver_deposits_select" on public."driver_deposits"
  using (driver_money_viewer());
alter policy "finance_transactions_select" on public."finance_transactions"
  using (((current_department_slug() = 'finance'::text) OR is_managing_director()));
alter policy "fleet_sync_cases_select" on public."fleet_sync_cases"
  using ((is_managing_director() OR (current_department_slug() = ANY (ARRAY['fleet'::text, 'finance'::text, 'it'::text]))));
alter policy "iti_select" on public."it_issues"
  using (is_it_member());
alter policy "itm_select" on public."it_members"
  using (is_it_member());
alter policy "itm_write" on public."it_members"
  using (is_managing_director())
  with check (is_managing_director());
alter policy "notification_outbox_md_select" on public."notification_outbox"
  using ((is_managing_director() OR (current_department_slug() = 'it'::text)));
alter policy "notification_rules_md_select" on public."notification_rules"
  using (is_managing_director());
alter policy "platform_cars_select" on public."platform_cars"
  using (((current_department_slug() = ANY (ARRAY['fleet'::text, 'call_center'::text, 'it'::text, 'finance'::text])) OR is_managing_director()));
alter policy "platform_cars_write" on public."platform_cars"
  using (((current_department_slug() = ANY (ARRAY['fleet'::text, 'it'::text])) OR is_managing_director()))
  with check (((current_department_slug() = ANY (ARRAY['fleet'::text, 'it'::text])) OR is_managing_director()));
alter policy "platform_drivers_select" on public."platform_drivers"
  using (((current_department_slug() = ANY (ARRAY['fleet'::text, 'call_center'::text, 'it'::text, 'finance'::text])) OR is_managing_director()));
alter policy "platform_drivers_write" on public."platform_drivers"
  using (((current_department_slug() = ANY (ARRAY['fleet'::text, 'it'::text])) OR is_managing_director()))
  with check (((current_department_slug() = ANY (ARRAY['fleet'::text, 'it'::text])) OR is_managing_director()));
alter policy "platform_fleet_members_select" on public."platform_fleet_members"
  using ((is_managing_director() OR (current_department_slug() = ANY (ARRAY['fleet'::text, 'finance'::text, 'it'::text]))));
alter policy "platform_outreach_calls_select" on public."platform_outreach_calls"
  using (((current_department_slug() = ANY (ARRAY['call_center'::text, 'fleet'::text, 'it'::text])) OR is_managing_director()));
alter policy "platform_outreach_status_select" on public."platform_outreach_status"
  using (((current_department_slug() = ANY (ARRAY['call_center'::text, 'fleet'::text, 'it'::text])) OR is_managing_director()));
alter policy "tasks_select" on public."tasks"
  using (((auth.uid() = user_id) OR is_managing_director()));
alter policy "tc_select" on public."trip_calls"
  using ((is_managing_director() OR (current_department_slug() = ANY (ARRAY['call_center'::text, 'finance'::text, 'fleet'::text])) OR (EXISTS ( SELECT 1
   FROM responsibilities r
  WHERE ((r.key = 'branding_signups'::text) AND (r.profile_id = auth.uid()))))));
alter policy "vehicles_select" on public."vehicles"
  using (((current_department_slug() = ANY (ARRAY['fleet'::text, 'it'::text, 'finance'::text, 'call_center'::text])) OR is_managing_director()));
commit;
