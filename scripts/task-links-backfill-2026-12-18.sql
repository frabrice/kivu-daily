-- Task links: proposed links for what exists today (dry run, 18 Dec 2026).
-- Run AFTER migration 20261222110000_task_links.sql. As written it changes
-- nothing (ends in rollback) and lists what it would set. To keep it, once
-- Administration has said yes, change the last line to "commit;".
--
--   npx --yes supabase@latest db query --remote --yes -f scripts/task-links-backfill-2026-12-18.sql
--
-- Left without a link on purpose: Administration's own to-dos from Claude
-- sessions (testing, deciding, Tahura: no Kivu Daily page), "Send the MD 3
-- money points", "Send the team a note on what changed", "Test the driver and
-- passenger apps". Automatic (smart) tasks get theirs from notifications-run.

begin;

-- 1. Standing duties: each day's task gets the link from now on.
with v(id, path, label) as (values
  ('fca57537-656c-4e9b-9355-8aa0dca3d2c3'::uuid, '/recovery', 'Open This week'),                    -- Call every driver on the Sunday call list
  ('4be20a5f-66da-481c-b9e0-d7756ce553c0'::uuid, '/recovery', 'Open This week'),                    -- Call every driver still unpaid for the coming week
  ('ef5ef5d7-f399-4b9c-a47c-f3781757b9e4'::uuid, '/recovery', 'Open This week'),                    -- Log every driver payment received since yesterday
  ('351a06b6-0f37-4852-8e88-b6ee305f8bd0'::uuid, '/call-center/commissions', 'Open Commission follow-up'), -- Commission: call drivers who owe
  ('1d8961fa-685a-47c4-8923-e6e9c2c56209'::uuid, '/call-center/on-shift', 'Open Ours On Shift'),    -- First thing: put every driver online
  ('a0b6261a-69fe-45e4-b832-4aca781640eb'::uuid, '/fleet/cars', 'Open Cars'),                       -- Confirm every car's status
  ('d12d6a17-3272-4895-a144-8f064aefe3b1'::uuid, '/fleet', 'Open Fleet overview'),                  -- Fleet housekeeping
  ('c45585cc-cea2-46f1-a554-46909c53279d'::uuid, '/fleet/applications', 'Open Applications'),       -- Review the Onboarding queue
  ('191958c5-07ba-47b3-92d3-6bcca859511e'::uuid, '/finance/owners', 'Open Vehicle owners'),         -- Prepare next week's owner payouts
  ('f317507d-d7e2-4f61-af67-edc3a521b99f'::uuid, '/finance/payroll', 'Open Payroll runs'),          -- Prepare this month's payroll run
  ('f1e2237f-590c-42d5-b9dd-e340bd648014'::uuid, '/finance/reconciliation', 'Open Reconciliation'), -- Reconcile every bank account
  ('4661f681-f810-4501-bd07-0923612f3a27'::uuid, '/finance/ledger', 'Open the Ledger'),             -- Record yesterday's income and expenses
  ('1b1c0196-ea6a-4a93-b062-37bd57884a05'::uuid, '/company/priorities', 'Open Priorities')          -- Weekly report and this week's 3 priorities
)
update recurring_tasks r set link_path = v.path, link_label = v.label
from v where r.id = v.id and r.link_path is null;

-- 2. Their open tasks of the last few days get the same link.
update tasks t set link_path = r.link_path, link_label = r.link_label
from recurring_tasks r
where t.recurring_task_id = r.id and r.link_path is not null and t.link_path is null
  and not t.completed and t.date >= (now() at time zone 'Africa/Kigali')::date - 7;

-- 3. Mr. Kivu's open tasks of 15 Dec, by title.
update tasks set link_path = '/recovery/weeks', link_label = 'Open & close weeks'
 where origin->>'kind' = 'mr_kivu' and not completed and link_path is null and title like 'Open the Recovery week of 13 Dec 2026%';
update tasks set link_path = '/recovery', link_label = 'Open This week'
 where origin->>'kind' = 'mr_kivu' and not completed and link_path is null and title like 'Call 5 drivers who paid nothing in 7 days%';
update tasks set link_path = '/fleet/drivers', link_label = 'Open Drivers'
 where origin->>'kind' = 'mr_kivu' and not completed and link_path is null and title like 'Link Nyirinkwaya Athanase%';
update tasks set link_path = '/fleet/drivers/3b6f47d3-3b96-43aa-8852-6a4681d823cc', link_label = 'Open Niyonkuru''s page'
 where origin->>'kind' = 'mr_kivu' and not completed and link_path is null and title like 'Call Niyonkuru Fabrice (RAK 342 M)%';

-- What it would set.
select 'duty' as what, r.title, r.link_path, r.link_label, null::date as day, null::text as who
  from recurring_tasks r where r.link_path is not null
union all
select 'task', t.title, t.link_path, t.link_label, t.date, p.full_name
  from tasks t left join profiles p on p.id = t.user_id
 where t.link_path is not null and not t.completed and t.smart_key is null
order by 1, 5 desc nulls first, 2;

rollback;
