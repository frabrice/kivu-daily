-- Undo of 20270102090000_fleet_money.sql. Run placide_page_2_cars_scores.sql first.
-- Money already recorded stays in the ledger (finance_transactions) and in driver_deposits.
-- The files in the fleet-proofs bucket stay too; only the rules to reach them go.
begin;
delete from notification_rules where key in ('fleet_ask', 'fleet_answer');
do $$
declare v text;
begin
  execute replace(pg_get_functiondef('public.sync_vehicle_obligations()'::regprocedure), 'IF NOT fleet_money_staff() THEN', 'IF current_department_slug() <> ''finance'' AND NOT is_managing_director() THEN');
  v := pg_get_functiondef('public.driver_money_guard()'::regprocedure);
  execute regexp_replace(v, 'IF driver_money_closed\(v_driver\)\s+AND NOT .*?\) THEN\s+RAISE EXCEPTION ''This driver was', E'IF driver_money_closed(v_driver) THEN\n    RAISE EXCEPTION ''This driver was');
end $$;
drop policy if exists fleet_proofs_read on storage.objects;
drop policy if exists fleet_proofs_add on storage.objects;
drop function if exists public.save_bank_check(uuid, numeric, text), public.bank_board(), public.account_ledger(uuid), public.record_income(jsonb), public.cancel_old_debt(uuid, numeric, text),
  public.record_old_debt_payment(uuid, date, numeric, text, text), public.old_debts(), public.recovery_day_balances(date, date), public.renew_owner_item(uuid), public.move_owner_item(uuid, date, text),
  public.pay_owner_item(uuid, uuid, text), public.decide_owner_items(uuid[], boolean, text), public.owner_item_post(uuid), public.claim_owner_paid(uuid, date, uuid, text, text), public.send_owner_list(jsonb),
  public.owner_pay_board(date), public.set_expense_limit(numeric), public.correct_expense(uuid, jsonb, text), public.add_expense_receipt(uuid, text), public.pay_expense(uuid, uuid, date, text),
  public.decide_expense(uuid, boolean, text), public.record_expense(jsonb), public.expense_check(jsonb), public.expense_post(uuid), public.expense_service_name(text), public.decide_supplier(uuid, boolean),
  public.save_supplier(uuid, jsonb), public.pay_accounts(), public.rwf_text(numeric), public.fleet_tell(text, text, text, text);
drop table if exists public.bank_checks, public.debts_cancelled, public.owner_pay_items, public.expense_log, public.expenses, public.suppliers, public.fleet_settings;
drop function if exists public.kigali_today(), public.fleet_money_staff();
commit;
