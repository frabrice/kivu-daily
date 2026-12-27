-- Undo for 20270106090000_live_updates_everywhere.sql: stops the live updates it turned on.
do $$ declare t text; begin
  foreach t in array string_to_array('notifications comments call_tickets call_ticket_updates call_logs call_center_shifts call_scripts drivers vehicles vehicle_owners driver_deposits driver_fines driver_fine_payments driver_contract_events driver_documents driver_pauses finance_transactions finance_reconciliations finance_adjustments payroll_runs payroll_lines payroll_employees payroll_settings contract_documents documents document_categories profiles announcements meetings activity_log trip_calls platform_drivers platform_cars branding_signups products milestones features user_stories campaigns contacts tasks', ' ') loop
    begin execute format('alter publication supabase_realtime drop table public.%I', t); exception when undefined_object then null; end;
  end loop; end $$;
