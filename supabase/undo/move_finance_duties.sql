-- Puts the duties, repeated tasks, alerts and cleared tasks back as they were.
begin;
update public.responsibilities r set profile_id = (b.row->>'profile_id')::uuid from public.moved_duties_backup b where b.kind = 'duty' and b.id = r.key;
update public.recurring_tasks r set is_active = true, title = b.row->>'title', link_path = b.row->>'link_path', link_label = b.row->>'link_label' from public.moved_duties_backup b where b.kind = 'recurring' and b.id = r.id::text;
update public.notification_rules r set enabled = (b.row->>'enabled')::boolean, audience = (jsonb_populate_record(null::public.notification_rules, b.row)).audience from public.moved_duties_backup b where b.kind = 'rule' and b.id = r.key;
insert into public.tasks select (jsonb_populate_record(null::public.tasks, b.row)).* from public.moved_duties_backup b where b.kind = 'task' on conflict do nothing;
update public.tasks t set parent_task_id = (b.row->>'parent')::uuid from public.moved_duties_backup b where b.kind = 'child' and b.id = t.id::text;
drop policy if exists contract_documents_insert_owner_duty on public.contract_documents;
drop function if exists public.owner_names();
drop table public.moved_duties_backup;
commit;
