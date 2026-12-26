-- Undo of 20270103100000_fines_and_papers.sql. It removes the daily checks and
-- the tax numbers written since. Fines and papers themselves stay, except
-- contrôle technique papers: move or delete them first (the constraint refuses).
begin;
delete from notification_rules where key in ('fine_report', 'fine_check_missed', 'papers_week');
update notification_rules set audience = array['resp:car_recovery'], description = 'Insurance and RURA: 30, 14 and 3 days before, and every Monday once ended.' where key = 'fleet_papers';
drop function public.cc_lines(uuid, date, date);
alter function public.cc_lines_base(uuid, date, date) rename to cc_lines;
do $$
declare v text;
begin
  v := pg_get_functiondef('public.flag_unpaid_fines()'::regprocedure);
  execute replace(v, 'd.cleared_on is null and fine_due_on(d.fine_date, coalesce(d.told_at, d.created_at)) < v_now::date', 'fine_due_on(d.fine_date, d.created_at) < v_now::date');
  v := pg_get_functiondef('public.add_vehicle_document(uuid, text, jsonb)'::regprocedure);
  execute replace(v, ', ''vehicle_control''', '');
  v := pg_get_functiondef('public.car_papers()'::regprocedure);
  execute regexp_replace(v, '  union all\s+select ''control''.*?is not null\s+\) x order', ') x order');
end $$;
drop trigger driver_paper_waits on public.contract_documents;
drop policy legal_docs_papers_read on storage.objects;
drop policy legal_docs_papers_add on storage.objects;
drop function public.driver_paper_waits(), public.fine_board(), public.paper_board(), public.fines_papers_line(), public.fine_day_facts(date), public.save_fine_check(uuid, text, text, int, uuid[], jsonb), public.undo_fine_check(uuid),
  public.send_fine_report(text), public.set_fine_driver(uuid, uuid, boolean), public.settle_cleared_fine(uuid, text), public.mark_busy_day(date, boolean), public.save_car_facts(uuid, jsonb), public.add_paper(jsonb),
  public.check_paper(uuid, boolean, text), public.paper_list(date), public.control_needed(int, boolean, date), public.fine_shift_days(date, date), public.tell_person(uuid, text, text, text);
alter table public.driver_fines drop column fine_time, drop column cleared_on, drop column cleared_by, drop column found_check, drop column cleared_check, drop column drove_id, drop column needs_driver, drop column paid_by, drop column told_at, drop column driver_log;
drop table public.car_fine_checks, public.fine_days, public.paper_plan, public.car_paper_facts;
drop function public.papers_staff();
alter table public.contract_documents drop column effective_on, drop column check_state, drop column checked_by, drop column checked_at, drop column check_note;
alter table public.contract_documents drop constraint contract_documents_kind_check;
alter table public.contract_documents add constraint contract_documents_kind_check check (kind in ('driver_contract', 'driver_contract_amendment', 'driver_termination_letter', 'owner_management_agreement', 'vehicle_inspection', 'vehicle_yellow_card', 'vehicle_insurance', 'vehicle_rura_license'));
commit;
