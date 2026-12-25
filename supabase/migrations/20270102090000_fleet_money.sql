/*
# Placide's money: suppliers, expenses, owner payments, old debts, bank check (MD, 25 Dec 2026)

- Whoever takes cars back (duty car_recovery) also pays the car owners and
  records every expense. Administration records the other income.
- Suppliers are saved once. A new one, or a changed payment number, needs a yes.
- An expense above the limit needs a yes before it is paid. A paid expense is
  one line of the ledger. It is corrected or cancelled, never deleted: every
  version stays in expense_log.
- Owners are paid from a list approved for the week. Old payments that were
  made but never marked are claimed with proof, then confirmed.
- A driver who leaves owing money stays on the old debts list. Only
  Administration cancels a debt.
- Bank check: what the bank really shows, against what Kivu Daily expects.
Written only through the functions. Undo: supabase/undo/fleet_money.sql
*/

-- ============================================================ 1. who
create or replace function public.fleet_money_staff() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select is_managing_director() or holds_duty('car_recovery') or coalesce(current_department_slug() = 'finance', false);
$$;
revoke all on function public.fleet_money_staff() from public, anon;
grant execute on function public.fleet_money_staff() to authenticated;

-- ============================================================ 2. tables
create table if not exists public.fleet_settings (
  id int primary key default 1 check (id = 1),
  expense_limit numeric not null default 50000 check (expense_limit >= 0),
  score_from date not null,                    -- scores before this day are for learning
  garage_from timestamptz not null default now() -- car states set after this moment stop the driver's daily charge
);
insert into public.fleet_settings (id, score_from) values (1, (now() at time zone 'Africa/Kigali')::date + 14) on conflict do nothing;

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 120),
  phone text check (length(phone) <= 40),
  services text[] not null default '{}',
  pay_method text check (pay_method in ('momo', 'bank', 'cash')),
  pay_number text check (length(pay_number) <= 80),
  pay_name text check (length(pay_name) <= 120),
  note text check (length(note) <= 500),
  status text not null default 'waiting' check (status in ('waiting', 'approved', 'stopped')),
  new_pay jsonb,                               -- a changed payment number, waiting for a yes
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz
);
create unique index if not exists suppliers_name_once on public.suppliers (lower(trim(name)));

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  service text not null check (service in ('garage', 'parts', 'tyres', 'battery', 'towing', 'painting', 'body', 'branding', 'washing', 'gps', 'dashcam', 'phone', 'sim', 'uniforms',
    'insurance', 'inspection', 'rura', 'charging', 'transport', 'airtime', 'office', 'other')),
  supplier_id uuid references public.suppliers(id) on delete restrict,
  paid_to text check (length(paid_to) <= 120), -- small daily costs with no saved supplier
  vehicle_id uuid references public.vehicles(id) on delete set null, -- empty: the office
  what text check (length(what) <= 500),
  amount numeric not null check (amount > 0),
  spent_on date not null,
  account_id uuid references public.finance_accounts(id),
  bears text not null default 'kivu' check (bears in ('kivu', 'owner', 'driver')),
  driver_id uuid references public.drivers(id) on delete set null,
  owner_left numeric not null default 0,       -- the owner's part, still to take off their next payments
  receipt_path text, receipt_at timestamptz,
  status text not null check (status in ('waiting', 'approved', 'paid', 'refused', 'cancelled')),
  decision_note text, decided_by uuid references public.profiles(id) on delete set null, decided_at timestamptz,
  transaction_id uuid references public.finance_transactions(id) on delete set null,
  fine_id uuid references public.driver_fines(id) on delete set null,
  repair_id uuid,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  check ((bears = 'driver') <= (driver_id is not null or status in ('refused', 'cancelled'))),
  check ((bears = 'owner') <= (vehicle_id is not null))
);
create index if not exists expenses_day_idx on public.expenses (spent_on desc);
create index if not exists expenses_vehicle_idx on public.expenses (vehicle_id, spent_on desc);
create index if not exists expenses_supplier_idx on public.expenses (supplier_id, spent_on desc);
create index if not exists expenses_transaction_idx on public.expenses (transaction_id);

create table if not exists public.expense_log (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.expenses(id) on delete cascade,
  action text not null, before jsonb, note text,
  by_id uuid references public.profiles(id) on delete set null,
  at timestamptz not null default now()
);
create index if not exists expense_log_expense_idx on public.expense_log (expense_id, at);

create table if not exists public.owner_pay_items (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null unique references public.finance_transactions(id) on delete cascade,
  owner_id uuid references public.vehicle_owners(id) on delete set null,
  status text not null check (status in ('sent', 'approved', 'claimed', 'paid')),
  amount numeric not null,                     -- what the owner is owed
  deduct numeric not null default 0,           -- costs the owner bears
  deduct_from jsonb not null default '[]',
  pay_on date,                                 -- the owner's day
  first_pay_on date,                           -- before it was moved
  moved_reason text, moved_at timestamptz,
  pay_to text,                                 -- the owner's account when it was approved
  proof_path text, account_id uuid references public.finance_accounts(id),
  paid_on date, paid_by uuid references public.profiles(id) on delete set null, paid_at timestamptz,
  note text,
  sent_by uuid references public.profiles(id) on delete set null, sent_at timestamptz not null default now(),
  decided_by uuid references public.profiles(id) on delete set null, decided_at timestamptz,
  check (deduct >= 0 and deduct <= amount)
);
create index if not exists owner_pay_items_owner_idx on public.owner_pay_items (owner_id, pay_on desc);
create index if not exists owner_pay_items_status_idx on public.owner_pay_items (status) where status <> 'paid';

create table if not exists public.debts_cancelled (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete cascade,
  amount numeric not null check (amount > 0),
  reason text not null check (length(trim(reason)) between 5 and 500),
  by_id uuid references public.profiles(id) on delete set null,
  at timestamptz not null default now()
);
create index if not exists debts_cancelled_driver_idx on public.debts_cancelled (driver_id);

create table if not exists public.bank_checks (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.finance_accounts(id) on delete cascade,
  shown numeric not null,                      -- what the bank shows
  ledger numeric not null,                     -- the sum of our records at that moment
  expected numeric,                            -- last check + what we recorded since; empty the first time
  note text check (length(note) <= 500),
  by_id uuid references public.profiles(id) on delete set null,
  at timestamptz not null default now()
);
create index if not exists bank_checks_account_idx on public.bank_checks (account_id, at desc);

do $$
declare t text;
begin
  foreach t in array array['fleet_settings', 'suppliers', 'expenses', 'expense_log', 'owner_pay_items', 'debts_cancelled', 'bank_checks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists login_code_required on public.%I', t);
    execute format('create policy login_code_required on public.%I as restrictive for all to authenticated using ((select login_ok())) with check ((select login_ok()))', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    if t = 'bank_checks' then
      execute 'create policy bank_checks_read on public.bank_checks for select to authenticated using ((select is_managing_director()) or (select current_department_slug()) = ''finance'')';
    else
      execute format('create policy %I on public.%I for select to authenticated using ((select fleet_money_staff()))', t || '_read', t);
    end if;
  end loop;
end $$;

-- Receipts, proofs of payment and car photos.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fleet-proofs', 'fleet-proofs', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']) on conflict (id) do nothing;
drop policy if exists fleet_proofs_read on storage.objects;
create policy fleet_proofs_read on storage.objects for select to authenticated using (bucket_id = 'fleet-proofs' and login_ok() and fleet_money_staff());
drop policy if exists fleet_proofs_add on storage.objects;
create policy fleet_proofs_add on storage.objects for insert to authenticated with check (bucket_id = 'fleet-proofs' and login_ok() and fleet_money_staff());

-- ============================================================ 3. helpers
create or replace function public.kigali_today() returns date
language sql stable set search_path to 'public' as $$ select (now() at time zone 'Africa/Kigali')::date $$;

-- Tells one person: p_to 'md' or 'fleet' (whoever holds the duty).
create or replace function public.fleet_tell(p_to text, p_title text, p_note text, p_link text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_to uuid := case when p_to = 'md' then (select id from profiles where role = 'managing_director' and is_active limit 1)
                          else (select profile_id from responsibilities where key = 'car_recovery') end;
begin
  if v_to is null or v_to is not distinct from auth.uid() then return; end if;
  insert into notification_events (rule_key, payload) values (case when p_to = 'md' then 'fleet_ask' else 'fleet_answer' end,
    jsonb_build_object('recipient_id', v_to, 'title', p_title, 'note', p_note, 'link', p_link));
end $$;
revoke all on function public.fleet_tell(text, text, text, text) from public, anon, authenticated;

create or replace function public.rwf_text(n numeric) returns text
language sql immutable set search_path to 'public' as $$ select trim(to_char(round(n), 'FM999,999,999,999')) || ' RWF' $$;

-- The accounts money is paid from: names only, never a balance.
create or replace function public.pay_accounts()
returns table (id uuid, key text, name text, bank_name text)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not (login_ok() and fleet_money_staff()) then raise exception 'You cannot see this'; end if;
  return query select a.id, a.key, a.name, a.bank_name from finance_accounts a order by (a.key = 'im_bank') desc, a.name;
end $$;

-- ============================================================ 4. suppliers
create or replace function public.save_supplier(p_id uuid, p jsonb)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare
  v_yes boolean := money_approver(); s suppliers; v_id uuid; v_pay jsonb;
  v_method text := nullif(p->>'pay_method', ''); v_number text := nullif(trim(p->>'pay_number'), ''); v_pname text := nullif(trim(p->>'pay_name'), '');
  v_services text[] := coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p->'services', '[]')) x), '{}');
begin
  if not (login_ok() and fleet_money_staff()) then raise exception 'You cannot save suppliers'; end if;
  if length(trim(coalesce(p->>'name', ''))) < 2 then raise exception 'Write the supplier''s name'; end if;
  if cardinality(v_services) = 0 then raise exception 'Choose at least one service'; end if;
  if v_method in ('momo', 'bank') and v_number is null then raise exception 'Write the number to pay'; end if;
  if exists (select 1 from suppliers where lower(trim(name)) = lower(trim(p->>'name')) and id is distinct from p_id) then raise exception 'This supplier is already saved'; end if;
  if p_id is null then
    insert into suppliers (name, phone, services, pay_method, pay_number, pay_name, note, status, created_by, decided_by, decided_at)
    values (trim(p->>'name'), nullif(trim(p->>'phone'), ''), v_services, v_method, v_number, v_pname, nullif(trim(p->>'note'), ''),
      case when v_yes then 'approved' else 'waiting' end, auth.uid(), case when v_yes then auth.uid() end, case when v_yes then now() end) returning id into v_id;
    if not v_yes then perform fleet_tell('md', 'New supplier: ' || trim(p->>'name'), 'Your yes is needed before the first payment', 'approvals'); end if;
    return v_id;
  end if;
  select * into s from suppliers where id = p_id for update;
  if s.id is null then raise exception 'This supplier is not there'; end if;
  update suppliers set name = trim(p->>'name'), phone = nullif(trim(p->>'phone'), ''), services = v_services, note = nullif(trim(p->>'note'), '') where id = p_id;
  if (s.pay_method, s.pay_number, s.pay_name) is distinct from (v_method, v_number, v_pname) then
    if v_yes or s.status = 'waiting' then
      update suppliers set pay_method = v_method, pay_number = v_number, pay_name = v_pname, new_pay = null where id = p_id;
    else
      v_pay := jsonb_build_object('method', v_method, 'number', v_number, 'name', v_pname, 'by', auth.uid(), 'at', now());
      update suppliers set new_pay = v_pay where id = p_id;
      perform fleet_tell('md', 'New payment number for ' || s.name, 'The old number stays until you say yes', 'approvals');
    end if;
  end if;
  return p_id;
end $$;

-- A yes or no on a new supplier, or on their new payment number. Stopping one is a no.
create or replace function public.decide_supplier(p_id uuid, p_yes boolean)
returns void language plpgsql security definer set search_path to 'public' as $$
declare s suppliers;
begin
  if not (login_ok() and money_approver()) then raise exception 'Only Administration decides this'; end if;
  select * into s from suppliers where id = p_id for update;
  if s.id is null then raise exception 'This supplier is not there'; end if;
  if s.new_pay is not null then
    update suppliers set new_pay = null,
      pay_method = case when p_yes then s.new_pay->>'method' else pay_method end,
      pay_number = case when p_yes then s.new_pay->>'number' else pay_number end,
      pay_name = case when p_yes then s.new_pay->>'name' else pay_name end, decided_by = auth.uid(), decided_at = now() where id = p_id;
  else
    update suppliers set status = case when p_yes then 'approved' else 'stopped' end, decided_by = auth.uid(), decided_at = now() where id = p_id;
  end if;
  perform fleet_tell('fleet', s.name || case when p_yes then ': yes' else ': no' end, case when s.new_pay is not null then 'The new payment number' else 'The supplier' end, 'suppliers');
end $$;

-- ============================================================ 5. expenses
create or replace function public.expense_service_name(s text) returns text
language sql immutable set search_path to 'public' as $$
  select case s when 'garage' then 'Garage' when 'parts' then 'Spare parts' when 'tyres' then 'Tyres' when 'battery' then 'Battery' when 'towing' then 'Towing' when 'painting' then 'Painting'
    when 'body' then 'Body work' when 'branding' then 'Branding' when 'washing' then 'Washing' when 'gps' then 'GPS' when 'dashcam' then 'Dashcam' when 'phone' then 'Phone' when 'sim' then 'SIM card'
    when 'uniforms' then 'Uniforms' when 'insurance' then 'Insurance' when 'inspection' then 'Inspection' when 'rura' then 'RURA' when 'charging' then 'Charging' when 'transport' then 'Transport'
    when 'airtime' then 'Airtime' when 'office' then 'Office supplies' else 'Other cost' end;
$$;

-- Internal: the expense as one ledger line, and the driver's or owner's part.
create or replace function public.expense_post(p_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare e expenses; v_text text; v_to text; v_tx uuid; v_fine uuid;
begin
  select * into e from expenses where id = p_id for update;
  v_text := expense_service_name(e.service) || coalesce(' — ' || (select plate_number from vehicles where id = e.vehicle_id), ' — office') || coalesce('. ' || e.what, '');
  v_to := coalesce((select name from suppliers where id = e.supplier_id), e.paid_to);
  if e.transaction_id is null then
    insert into finance_transactions (type, account_id, direction, amount, transaction_date, description, counterparty, linked_vehicle_id, status, system_generated, prepared_by, created_by)
    values ('supplier_payment', e.account_id, 'out', e.amount, e.spent_on, v_text, v_to, e.vehicle_id, 'posted', true, auth.uid(), auth.uid()) returning id into v_tx;
  else
    update finance_transactions set account_id = e.account_id, amount = e.amount, transaction_date = e.spent_on, description = v_text, counterparty = v_to, linked_vehicle_id = e.vehicle_id, updated_at = now() where id = e.transaction_id;
    v_tx := e.transaction_id;
  end if;
  if e.bears = 'driver' and e.fine_id is null then
    insert into driver_fines (driver_id, vehicle_id, amount, fine_date, reason, kind, created_by) values (e.driver_id, e.vehicle_id, e.amount, e.spent_on, v_text, 'damage', auth.uid()) returning id into v_fine;
  end if;
  update expenses set transaction_id = v_tx, fine_id = coalesce(v_fine, fine_id), owner_left = case when e.bears = 'owner' then e.amount else 0 end,
    status = 'paid', paid_at = coalesce(paid_at, now()) where id = p_id;
end $$;
revoke all on function public.expense_post(uuid) from public, anon, authenticated;

create or replace function public.expense_check(p jsonb)
returns void language plpgsql stable security definer set search_path to 'public' as $$
declare v_day date := (p->>'spent_on')::date; v_sup uuid := nullif(p->>'supplier_id', '')::uuid;
begin
  if coalesce((p->>'amount')::numeric, 0) <= 0 then raise exception 'Write the amount'; end if;
  if v_day is null or v_day > kigali_today() then raise exception 'The day can''t be in the future'; end if;
  if v_day < kigali_today() - 60 and not money_approver() then raise exception 'Ask Administration to record a cost older than two months'; end if;
  if v_sup is null and p->>'service' not in ('charging', 'transport', 'airtime', 'office', 'washing', 'other') then raise exception 'Choose the supplier'; end if;
  if v_sup is null and length(trim(coalesce(p->>'paid_to', ''))) < 2 then raise exception 'Write who was paid'; end if;
  if v_sup is not null and not exists (select 1 from suppliers where id = v_sup and status <> 'stopped') then raise exception 'We no longer work with this supplier'; end if;
  if p->>'service' = 'other' and length(trim(coalesce(p->>'what', ''))) < 3 then raise exception 'Write what it was for'; end if;
  if p->>'bears' = 'owner' and not exists (select 1 from vehicles where id = nullif(p->>'vehicle_id', '')::uuid and owner_id is not null) then raise exception 'Choose the car, so we know its owner'; end if;
  if p->>'bears' = 'driver' and nullif(p->>'driver_id', '') is null then raise exception 'Choose the driver who pays for it'; end if;
end $$;
revoke all on function public.expense_check(jsonb) from public, anon, authenticated;

-- Under the limit, with a supplier we know: paid at once. Otherwise it waits for a yes.
create or replace function public.record_expense(p jsonb)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare
  v_id uuid; v_yes boolean := money_approver(); v_amount numeric := (p->>'amount')::numeric; v_sup uuid := nullif(p->>'supplier_id', '')::uuid;
  v_limit numeric := (select expense_limit from fleet_settings); v_wait boolean; v_day_total numeric; v_account uuid := nullif(p->>'account_id', '')::uuid;
begin
  if not (login_ok() and fleet_money_staff()) then raise exception 'You cannot record expenses'; end if;
  perform expense_check(p);
  -- Two people or two taps: one at a time, so a cost split in two still meets the limit.
  perform pg_advisory_xact_lock(hashtext('fleet_expense'));
  if exists (select 1 from expenses where created_by = auth.uid() and created_at > now() - interval '2 minutes' and amount = v_amount and service = p->>'service' and spent_on = (p->>'spent_on')::date
      and supplier_id is not distinct from v_sup and vehicle_id is not distinct from nullif(p->>'vehicle_id', '')::uuid and status <> 'cancelled') then raise exception 'This expense was just recorded'; end if;
  select coalesce(sum(amount), 0) into v_day_total from expenses where status = 'paid' and spent_on = (p->>'spent_on')::date and decided_at is null
    and ((v_sup is not null and supplier_id = v_sup) or (v_sup is null and supplier_id is null and lower(trim(paid_to)) = lower(trim(p->>'paid_to'))));
  v_wait := not v_yes and (v_amount + v_day_total > v_limit or exists (select 1 from suppliers where id = v_sup and status = 'waiting'));
  if not v_wait and v_account is null then raise exception 'Choose the account it was paid from'; end if;
  insert into expenses (service, supplier_id, paid_to, vehicle_id, what, amount, spent_on, account_id, bears, driver_id, receipt_path, receipt_at, repair_id, status, created_by)
  values (p->>'service', v_sup, case when v_sup is null then trim(p->>'paid_to') end, nullif(p->>'vehicle_id', '')::uuid, nullif(trim(p->>'what'), ''), v_amount, (p->>'spent_on')::date, v_account,
    coalesce(nullif(p->>'bears', ''), 'kivu'), case when p->>'bears' = 'driver' then (p->>'driver_id')::uuid end,
    nullif(p->>'receipt_path', ''), case when nullif(p->>'receipt_path', '') is not null then now() end, nullif(p->>'repair_id', '')::uuid, 'waiting', auth.uid()) returning id into v_id;
  insert into expense_log (expense_id, action, by_id) values (v_id, case when v_wait then 'asked' else 'recorded' end, auth.uid());
  if v_wait then
    perform fleet_tell('md', 'Yes or no: ' || rwf_text(v_amount) || ' for ' || lower(expense_service_name(p->>'service')),
      coalesce((select plate_number from vehicles where id = nullif(p->>'vehicle_id', '')::uuid), 'Office') || coalesce(', ' || (select name from suppliers where id = v_sup), '') || '. Not paid yet', 'approvals');
  else perform expense_post(v_id); end if;
  return v_id;
end $$;

create or replace function public.decide_expense(p_id uuid, p_yes boolean, p_note text default null)
returns void language plpgsql security definer set search_path to 'public' as $$
declare e expenses;
begin
  if not (login_ok() and money_approver()) then raise exception 'Only Administration decides this'; end if;
  select * into e from expenses where id = p_id for update;
  if e.id is null or e.status <> 'waiting' then raise exception 'This was already decided. Reload the page.'; end if;
  if not p_yes and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Say why not, in a few words'; end if;
  if p_yes and exists (select 1 from suppliers where id = e.supplier_id and status = 'waiting') then
    update suppliers set status = 'approved', decided_by = auth.uid(), decided_at = now() where id = e.supplier_id;
  end if;
  update expenses set status = case when p_yes then 'approved' else 'refused' end, decision_note = nullif(trim(p_note), ''), decided_by = auth.uid(), decided_at = now() where id = p_id;
  insert into expense_log (expense_id, action, note, by_id) values (p_id, case when p_yes then 'approved' else 'refused' end, nullif(trim(p_note), ''), auth.uid());
  perform fleet_tell('fleet', case when p_yes then 'Yes: ' else 'No: ' end || rwf_text(e.amount) || ' for ' || lower(expense_service_name(e.service)),
    coalesce(nullif(trim(p_note), ''), case when p_yes then 'You can pay it now' else '' end), 'expenses');
end $$;

create or replace function public.pay_expense(p_id uuid, p_account uuid, p_day date, p_receipt text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare e expenses;
begin
  if not (login_ok() and fleet_money_staff()) then raise exception 'You cannot pay expenses'; end if;
  select * into e from expenses where id = p_id for update;
  if e.id is null or e.status <> 'approved' then raise exception 'This expense is not waiting to be paid. Reload the page.'; end if;
  if p_account is null then raise exception 'Choose the account it was paid from'; end if;
  if p_day is null or p_day > kigali_today() or p_day < kigali_today() - 60 then raise exception 'Choose the day it was paid'; end if;
  update expenses set account_id = p_account, spent_on = p_day, receipt_path = coalesce(nullif(p_receipt, ''), receipt_path), receipt_at = case when nullif(p_receipt, '') is not null then now() else receipt_at end where id = p_id;
  insert into expense_log (expense_id, action, by_id) values (p_id, 'paid', auth.uid());
  perform expense_post(p_id);
end $$;

create or replace function public.add_expense_receipt(p_id uuid, p_receipt text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare e expenses;
begin
  if not (login_ok() and fleet_money_staff()) then raise exception 'You cannot do this'; end if;
  if nullif(p_receipt, '') is null then raise exception 'Add the photo first'; end if;
  select * into e from expenses where id = p_id for update;
  if e.id is null then raise exception 'This expense is not there'; end if;
  insert into expense_log (expense_id, action, before, by_id) values (p_id, 'receipt', case when e.receipt_path is not null then jsonb_build_object('receipt_path', e.receipt_path) end, auth.uid());
  update expenses set receipt_path = p_receipt, receipt_at = now() where id = p_id;
end $$;

-- A mistake: the old version is kept, with who changed it and why. p null cancels it.
create or replace function public.correct_expense(p_id uuid, p jsonb, p_note text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare e expenses; v_yes boolean := money_approver();
begin
  if not (login_ok() and fleet_money_staff()) then raise exception 'You cannot do this'; end if;
  if length(trim(coalesce(p_note, ''))) < 5 then raise exception 'Say what was wrong'; end if;
  perform pg_advisory_xact_lock(hashtext('fleet_expense'));
  select * into e from expenses where id = p_id for update;
  if e.id is null or e.status in ('cancelled', 'refused') then raise exception 'This expense is closed'; end if;
  if e.bears = 'owner' and e.status = 'paid' and e.owner_left < e.amount then raise exception 'Part of this was already taken off an owner''s payment. Ask Administration to put it right there first'; end if;
  if p is not null and e.status <> 'paid' then raise exception 'It is not paid yet: cancel it and record it again'; end if;
  if e.fine_id is not null and exists (select 1 from driver_fine_payments where fine_id = e.fine_id) then raise exception 'The driver already paid part of this'; end if;
  if p is not null then
    perform expense_check(p);
    if not v_yes and (p->>'amount')::numeric > greatest(e.amount, (select expense_limit from fleet_settings)) then raise exception 'This is above your limit. Ask Administration to correct it'; end if;
    if nullif(p->>'account_id', '') is null then raise exception 'Choose the account it was paid from'; end if;
    if not v_yes and exists (select 1 from suppliers where id = nullif(p->>'supplier_id', '')::uuid and status = 'waiting') then raise exception 'This supplier waits for a yes'; end if;
  end if;
  insert into expense_log (expense_id, action, before, note, by_id) values (p_id, case when p is null then 'cancelled' else 'corrected' end,
    to_jsonb(e) - array['id', 'created_by', 'created_at', 'decided_by', 'decided_at', 'transaction_id', 'fine_id'], trim(p_note), auth.uid());
  -- The driver's part goes away with the old version; it is made again if the driver still pays.
  if e.fine_id is not null then update expenses set fine_id = null where id = p_id; delete from driver_fines where id = e.fine_id; end if;
  if p is null then
    update expenses set status = 'cancelled', owner_left = 0 where id = p_id;
    update finance_transactions set status = 'rejected', updated_at = now(), description = left(coalesce(description, '') || ' (cancelled: ' || trim(p_note) || ')', 1000) where id = e.transaction_id;
  else
    update expenses set service = p->>'service', supplier_id = nullif(p->>'supplier_id', '')::uuid, paid_to = case when nullif(p->>'supplier_id', '') is null then trim(p->>'paid_to') end,
      vehicle_id = nullif(p->>'vehicle_id', '')::uuid, what = nullif(trim(p->>'what'), ''), amount = (p->>'amount')::numeric, spent_on = (p->>'spent_on')::date, account_id = (p->>'account_id')::uuid,
      bears = coalesce(nullif(p->>'bears', ''), 'kivu'), driver_id = case when p->>'bears' = 'driver' then (p->>'driver_id')::uuid end where id = p_id;
    perform expense_post(p_id);
  end if;
end $$;

create or replace function public.set_expense_limit(p_limit numeric)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not (login_ok() and is_managing_director()) then raise exception 'Only Administration sets the limit'; end if;
  if p_limit is null or p_limit < 0 or p_limit > 5000000 then raise exception 'Choose a limit between 0 and 5,000,000'; end if;
  update fleet_settings set expense_limit = p_limit where id = 1;
end $$;

-- ============================================================ 6. car owners
-- The weekly amounts are made by sync_vehicle_obligations(); the person who
-- pays the owners may start it too. Everything else in it stays the same.
do $$
declare v text := pg_get_functiondef('public.sync_vehicle_obligations()'::regprocedure); w text;
begin
  if position('car_recovery' in v) = 0 then
    w := replace(v, 'IF current_department_slug() <> ''finance'' AND NOT is_managing_director() THEN', 'IF NOT fleet_money_staff() THEN');
    if w = v then raise exception 'sync_vehicle_obligations has changed: look at it first'; end if;
    execute w;
  end if;
end $$;

-- Every payment still open, and those of the last weeks. The owner's phone and account come with it.
create or replace function public.owner_pay_board(p_from date default null)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not (login_ok() and fleet_money_staff()) then raise exception 'You cannot see this'; end if;
  return coalesce((select jsonb_agg(x order by x->>'due', x->>'plate') from (
    select jsonb_build_object('tx', t.id, 'due', t.transaction_date, 'amount', t.amount, 'tx_status', t.status, 'plate', v.plate_number, 'vehicle_id', v.id,
      'owner_id', o.id, 'owner', o.full_name, 'phone', o.phone, 'pay_day', o.payment_day, 'pay_to', concat_ws(', ', o.bank_name, o.account_number, o.account_name),
      'item', case when i.id is not null then to_jsonb(i) - 'deduct_from' end,
      'owner_costs', case when i.id is null then (select coalesce(sum(e.owner_left), 0) from expenses e join vehicles ev on ev.id = e.vehicle_id where e.bears = 'owner' and e.status = 'paid' and ev.owner_id = o.id) else 0 end) x
    from finance_transactions t join vehicles v on v.id = t.linked_vehicle_id left join vehicle_owners o on o.id = v.owner_id left join owner_pay_items i on i.transaction_id = t.id
    where t.type = 'vehicle_owner_payment' and t.status <> 'rejected' and (t.status in ('pending', 'checked') or t.transaction_date >= coalesce(p_from, kigali_today() - 21) or i.paid_on >= coalesce(p_from, kigali_today() - 21))
  ) y), '[]');
end $$;

-- p_items: [{tx, pay_on}]. Costs the owner bears come off here.
create or replace function public.send_owner_list(p_items jsonb)
returns int language plpgsql security definer set search_path to 'public' as $$
declare x jsonb; t finance_transactions; v_owner uuid; e record; v_left numeric; v_take numeric; v_from jsonb; n int := 0; v_total numeric := 0; v_pay date; v_yes boolean := money_approver();
begin
  if not (login_ok() and fleet_money_staff()) then raise exception 'You cannot send this list'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Choose at least one payment'; end if;
  perform pg_advisory_xact_lock(hashtext('fleet_expense'));
  for x in select * from jsonb_array_elements(p_items) loop
    select * into t from finance_transactions where id = (x->>'tx')::uuid and type = 'vehicle_owner_payment' for update;
    v_pay := (x->>'pay_on')::date;
    if t.id is null or t.status not in ('pending', 'checked') or exists (select 1 from owner_pay_items where transaction_id = t.id) then raise exception 'One of these payments was already handled. Reload the page.'; end if;
    if v_pay is null or v_pay < kigali_today() or v_pay > kigali_today() + 45 then raise exception 'Choose the day to pay each owner'; end if;
    select owner_id into v_owner from vehicles where id = t.linked_vehicle_id;
    if v_owner is null then raise exception 'This car has no owner in Kivu Daily'; end if;
    v_left := t.amount; v_from := '[]';
    for e in select ex.id, ex.owner_left from expenses ex join vehicles ev on ev.id = ex.vehicle_id where ex.bears = 'owner' and ex.status = 'paid' and ex.owner_left > 0 and ev.owner_id = v_owner order by ex.spent_on for update of ex loop
      exit when v_left <= 0;
      v_take := least(v_left, e.owner_left); v_left := v_left - v_take;
      update expenses set owner_left = owner_left - v_take where id = e.id;
      v_from := v_from || jsonb_build_object('expense', e.id, 'amount', v_take);
    end loop;
    insert into owner_pay_items (transaction_id, owner_id, status, amount, deduct, deduct_from, pay_on, first_pay_on, pay_to, sent_by, decided_by, decided_at)
    values (t.id, v_owner, case when v_yes then 'approved' else 'sent' end, t.amount, t.amount - v_left, v_from, v_pay, v_pay,
      (select concat_ws(', ', bank_name, account_number, account_name) from vehicle_owners where id = v_owner), auth.uid(), case when v_yes then auth.uid() end, case when v_yes then now() end);
    n := n + 1; v_total := v_total + v_left;
  end loop;
  if not v_yes then perform fleet_tell('md', 'Owners to pay: ' || rwf_text(v_total), n || ' payment' || case when n = 1 then '' else 's' end || '. Your yes lets Placide pay them', 'approvals'); end if;
  return n;
end $$;

-- Payments made before, never marked: the day they were really paid, with the proof. A yes closes them.
create or replace function public.claim_owner_paid(p_tx uuid, p_paid_on date, p_account uuid, p_proof text, p_note text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare t finance_transactions;
begin
  if not (login_ok() and fleet_money_staff()) then raise exception 'You cannot do this'; end if;
  select * into t from finance_transactions where id = p_tx and type = 'vehicle_owner_payment' for update;
  if t.id is null or t.status not in ('pending', 'checked') or exists (select 1 from owner_pay_items where transaction_id = p_tx) then raise exception 'This payment was already handled. Reload the page.'; end if;
  if p_paid_on is null or p_paid_on > kigali_today() or p_paid_on < t.transaction_date - 14 then raise exception 'Choose the day it was really paid'; end if;
  if p_account is null then raise exception 'Choose the account it was paid from'; end if;
  if nullif(p_proof, '') is null and length(trim(coalesce(p_note, ''))) < 5 then raise exception 'Add the proof, or write where you saw it in the bank statement'; end if;
  insert into owner_pay_items (transaction_id, owner_id, status, amount, paid_on, account_id, proof_path, note, sent_by)
  values (p_tx, (select owner_id from vehicles where id = t.linked_vehicle_id), 'claimed', t.amount, p_paid_on, p_account, nullif(p_proof, ''), nullif(trim(p_note), ''), auth.uid());
end $$;

-- Internal: the ledger line becomes money that left the account. A closed owners' week does not block a late payment.
create or replace function public.owner_item_post(p_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare i owner_pay_items;
begin
  select * into i from owner_pay_items where id = p_id;
  perform set_config('kivu.fresh_start', 'on', true);
  update finance_transactions set status = 'posted', amount = i.amount - i.deduct, account_id = coalesce(i.account_id, account_id), checked_by = auth.uid(), checked_at = now(), updated_at = now(),
    description = case when i.deduct > 0 then coalesce(description, '') || ' (' || rwf_text(i.deduct) || ' of costs taken off)' else description end where id = i.transaction_id;
  perform set_config('kivu.fresh_start', 'off', true);
end $$;
revoke all on function public.owner_item_post(uuid) from public, anon, authenticated;

create or replace function public.decide_owner_items(p_ids uuid[], p_yes boolean, p_note text default null)
returns int language plpgsql security definer set search_path to 'public' as $$
declare i owner_pay_items; n int := 0; d jsonb; v_total numeric := 0;
begin
  if not (login_ok() and money_approver()) then raise exception 'Only Administration decides this'; end if;
  if not p_yes and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Say why not, in a few words'; end if;
  for i in select * from owner_pay_items where id = any (p_ids) and status in ('sent', 'claimed') order by sent_at for update loop
    n := n + 1; v_total := v_total + i.amount - i.deduct;
    if not p_yes then
      -- Back to open: the costs taken off come back too.
      for d in select * from jsonb_array_elements(i.deduct_from) loop update expenses set owner_left = owner_left + (d->>'amount')::numeric where id = (d->>'expense')::uuid; end loop;
      delete from owner_pay_items where id = i.id;
    elsif i.status = 'sent' then
      update owner_pay_items set status = 'approved', decided_by = auth.uid(), decided_at = now(), pay_to = (select concat_ws(', ', bank_name, account_number, account_name) from vehicle_owners where id = i.owner_id) where id = i.id;
    else
      update owner_pay_items set status = 'paid', decided_by = auth.uid(), decided_at = now(), paid_by = i.sent_by, paid_at = now() where id = i.id;
      perform owner_item_post(i.id);
    end if;
  end loop;
  if n = 0 then raise exception 'These were already decided. Reload the page.'; end if;
  perform fleet_tell('fleet', case when p_yes then 'Yes' else 'No' end || ' to ' || n || ' owner payment' || case when n = 1 then '' else 's' end || ', ' || rwf_text(v_total),
    coalesce(nullif(trim(p_note), ''), case when p_yes then 'See each owner''s day' else '' end), 'owners');
  return n;
end $$;

create or replace function public.pay_owner_item(p_id uuid, p_account uuid, p_proof text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare i owner_pay_items; v_now text;
begin
  if not (login_ok() and fleet_money_staff()) then raise exception 'You cannot do this'; end if;
  select * into i from owner_pay_items where id = p_id for update;
  if i.id is null or i.status <> 'approved' then raise exception 'This payment is not approved, or it is already paid. Reload the page.'; end if;
  if p_account is null then raise exception 'Choose the account it was paid from'; end if;
  if nullif(p_proof, '') is null and i.amount > i.deduct then raise exception 'Add the proof of payment'; end if;
  select concat_ws(', ', bank_name, account_number, account_name) into v_now from vehicle_owners where id = i.owner_id;
  if v_now is distinct from i.pay_to then raise exception 'The owner''s account changed after the yes. Ask Administration to approve it again'; end if;
  update owner_pay_items set status = 'paid', account_id = p_account, proof_path = nullif(p_proof, ''), paid_on = kigali_today(), paid_at = now(), paid_by = auth.uid() where id = p_id;
  perform owner_item_post(p_id);
end $$;

-- Not enough money, or the owner asked: a new day, and why. Both the owner and Administration must know.
create or replace function public.move_owner_item(p_id uuid, p_day date, p_reason text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare i owner_pay_items;
begin
  if not (login_ok() and fleet_money_staff()) then raise exception 'You cannot do this'; end if;
  select * into i from owner_pay_items where id = p_id for update;
  if i.id is null or i.status not in ('sent', 'approved') then raise exception 'This payment cannot be moved. Reload the page.'; end if;
  if p_day is null or p_day < kigali_today() or p_day > kigali_today() + 45 or p_day = i.pay_on then raise exception 'Choose the new day'; end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Say why it moves'; end if;
  -- Only the first move told before the day itself counts as on time.
  update owner_pay_items set pay_on = p_day, moved_reason = trim(p_reason), moved_at = coalesce(moved_at, now()) where id = p_id;
  perform fleet_tell('md', (select full_name from vehicle_owners where id = i.owner_id) || ' will be paid later', 'New day: ' || to_char(p_day, 'FMDay DD Mon') || '. ' || trim(p_reason), 'owners');
end $$;

-- The account changed after the yes: approve it again with the new one.
create or replace function public.renew_owner_item(p_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not (login_ok() and money_approver()) then raise exception 'Only Administration decides this'; end if;
  update owner_pay_items i set pay_to = (select concat_ws(', ', bank_name, account_number, account_name) from vehicle_owners where id = i.owner_id), decided_by = auth.uid(), decided_at = now() where id = p_id and status = 'approved';
end $$;

-- ============================================================ 7. drivers' money
-- Each driver of each week, day by day: charged or not, and what they owe when the day ends.
create or replace function public.recovery_day_balances(p_from date, p_to date)
returns table (driver_id uuid, vehicle_id uuid, plate text, week_start date, day date, rate numeric, charged boolean, paid_today numeric, owes numeric)
language sql stable security definer set search_path to 'public' as $$
  with d as (
    select r.driver_id, r.vehicle_id, r.plate, r.week_start, g::date as day, r.daily_rate, r.carried + r.adjustment as base,
      (r.joined_on is null or g::date >= r.joined_on) and (r.left_on is null or g::date <= r.left_on)
        and not exists (select 1 from recovery_day_notes n where n.driver_id = r.driver_id and n.day = g::date and not n.charged) as charged,
      (select coalesce(sum(p.amount), 0) from driver_deposits p where p.driver_id = r.driver_id and p.paid_date = g::date) as paid
    from recovery_driver_weeks r cross join generate_series(r.week_start, r.week_start + 6, interval '1 day') g
    where r.week_start between p_from - 6 and p_to)
  select * from (select d.driver_id, d.vehicle_id, d.plate, d.week_start, d.day, d.daily_rate, d.charged, d.paid,
    d.base + sum(case when d.charged then d.daily_rate else 0 end - d.paid) over (partition by d.driver_id, d.week_start order by d.day) from d) x where x.day between p_from and p_to;
$$;
revoke all on function public.recovery_day_balances(date, date) from public, anon, authenticated;

-- Everyone who stopped driving and still owes: a debt never falls off the list.
create or replace function public.old_debts()
returns table (driver_id uuid, full_name text, phone text, plate text, last_week date, owes numeric, paid_since numeric, cancelled numeric, promised_at timestamptz, promised_amount numeric, last_call timestamptz, followed boolean)
language plpgsql stable security definer set search_path to 'public' as $$
#variable_conflict use_column
declare v_open date := (select max(w.week_start) from recovery_weeks w where w.status = 'open');
begin
  if not (coalesce(auth.role(), '') = 'service_role' or (login_ok() and driver_money_viewer())) then raise exception 'You cannot see this'; end if;
  return query
  with l as (select distinct on (r.driver_id) r.* from recovery_driver_weeks r order by r.driver_id, r.week_start desc),
  b as (
    select l.driver_id, l.plate, l.week_start, l.week_start = v_open as followed,
      case when l.week_start = v_open then coalesce((select x.owes from recovery_day_balances(v_open, least(v_open + 6, kigali_today() - 1)) x where x.driver_id = l.driver_id order by x.day desc limit 1), l.carried + l.adjustment)
                                            - coalesce((select sum(p.amount) from driver_deposits p where p.driver_id = l.driver_id and p.paid_date >= kigali_today() and p.paid_date <= v_open + 6), 0)
           else coalesce(l.closing_balance, 0) end as bal,
      case when l.week_start = v_open then 0 else coalesce((select sum(p.amount) from driver_deposits p where p.driver_id = l.driver_id and p.paid_date > l.week_start + 6), 0) end as since,
      coalesce((select sum(c.amount) from debts_cancelled c where c.driver_id = l.driver_id and c.at > l.week_start), 0) as gone
    from l join drivers d on d.id = l.driver_id
    where l.week_start < coalesce(v_open, 'infinity'::date) or l.left_on is not null or d.vehicle_id is null or d.contract_status = 'ended')
  select b.driver_id, trim(d.full_name), d.phone, b.plate, b.week_start, b.bal - b.since - b.gone, b.since, b.gone, c.promised_at, c.promised_amount, c.happened_at, b.followed
  from b join drivers d on d.id = b.driver_id
  left join lateral (select k.promised_at, k.promised_amount, k.happened_at from driver_payment_calls k where k.driver_id = b.driver_id and k.happened_at > b.week_start order by k.happened_at desc limit 1) c on true
  where b.bal - b.since - b.gone > 0 order by b.bal - b.since - b.gone desc;
end $$;

-- A driver whose file is closed can still pay an old debt, and Administration can confirm that payment.
do $$
declare v text := pg_get_functiondef('public.driver_money_guard()'::regprocedure); w text;
begin
  if position('kivu.old_debt' in v) = 0 then
    w := replace(v, 'IF driver_money_closed(v_driver) THEN', 'IF driver_money_closed(v_driver)
     AND NOT (TG_TABLE_NAME = ''driver_deposits'' AND TG_OP = ''INSERT'' AND coalesce(current_setting(''kivu.old_debt'', true), '''') = ''on'')
     AND NOT (TG_TABLE_NAME = ''driver_deposits'' AND TG_OP = ''UPDATE'' AND v_md AND to_jsonb(NEW) - array[''status'', ''confirmed_by'', ''confirmed_at''] = to_jsonb(OLD) - array[''status'', ''confirmed_by'', ''confirmed_at'']) THEN');
    if w = v then raise exception 'driver_money_guard has changed: look at it first'; end if;
    execute w;
  end if;
end $$;

create or replace function public.record_old_debt_payment(p_driver uuid, p_day date, p_amount numeric, p_method text, p_bank text)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid;
begin
  if not (login_ok() and recovery_staff()) then raise exception 'Only Recovery can record payments'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Enter the amount'; end if;
  if p_method is null or p_method not in ('momo', 'bank') then raise exception 'How was it paid?'; end if;
  if p_day is null or p_day > kigali_today() then raise exception 'The day can''t be in the future'; end if;
  if p_amount > coalesce((select o.owes from old_debts() o where o.driver_id = p_driver), 0) then raise exception 'This is more than the debt'; end if;
  perform set_config('kivu.old_debt', 'on', true);
  insert into driver_deposits (driver_id, amount, paid_date, payment_method, bank_name, covers, created_by)
  values (p_driver, p_amount, p_day, p_method, case when p_method = 'bank' then coalesce(nullif(trim(p_bank), ''), 'Bank') end, 'balance', auth.uid()) returning id into v_id;
  perform set_config('kivu.old_debt', 'off', true);
  return v_id;
end $$;

create or replace function public.cancel_old_debt(p_driver uuid, p_amount numeric, p_reason text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not (login_ok() and is_managing_director()) then raise exception 'Only Administration cancels a debt'; end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Say why'; end if;
  if coalesce(p_amount, 0) <= 0 or p_amount > coalesce((select o.owes from old_debts() o where o.driver_id = p_driver), 0) then raise exception 'Choose an amount up to what the driver owes'; end if;
  if exists (select 1 from old_debts() o where o.driver_id = p_driver and o.followed) then raise exception 'This driver is in the open week: use Adjust in Recovery'; end if;
  insert into debts_cancelled (driver_id, amount, reason, by_id) values (p_driver, p_amount, trim(p_reason), auth.uid());
end $$;

-- ============================================================ 8. Administration's income and the bank check
create or replace function public.record_income(p jsonb)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid; v_type text := p->>'type'; v_car uuid := nullif(p->>'vehicle_id', '')::uuid; v_amount numeric := (p->>'amount')::numeric; v_day date := (p->>'day')::date; v_acc uuid := nullif(p->>'account_id', '')::uuid;
begin
  if not (login_ok() and money_approver()) then raise exception 'Only Administration records this income'; end if;
  if v_type is null or v_type not in ('onboarding_fee', 'revenue', 'other') then raise exception 'Choose the kind of income'; end if;
  if coalesce(v_amount, 0) <= 0 then raise exception 'Write the amount'; end if;
  if v_day is null or v_day > kigali_today() then raise exception 'The day can''t be in the future'; end if;
  if v_acc is null then raise exception 'Choose the account'; end if;
  if v_type = 'onboarding_fee' then
    if v_car is null then raise exception 'Choose the car'; end if;
    if exists (select 1 from finance_transactions where type = 'onboarding_fee' and linked_vehicle_id = v_car and status in ('approved', 'posted')) then raise exception 'The onboarding fee of this car is already recorded'; end if;
    -- A fee that was expected becomes this payment. What the car costs is recorded as it is really spent.
    update finance_transactions set status = 'posted', amount = v_amount, transaction_date = v_day, account_id = v_acc, checked_by = auth.uid(), checked_at = now(), approved_by = auth.uid(), approved_at = now(), updated_at = now()
     where id = (select id from finance_transactions where type = 'onboarding_fee' and linked_vehicle_id = v_car and status in ('pending', 'checked') order by created_at limit 1) returning id into v_id;
    if v_id is not null then return v_id; end if;
  elsif length(trim(coalesce(p->>'who', ''))) < 2 then raise exception 'Write who paid'; end if;
  if exists (select 1 from finance_transactions where created_by = auth.uid() and created_at > now() - interval '2 minutes' and type = v_type and amount = v_amount and transaction_date = v_day and counterparty is not distinct from nullif(trim(p->>'who'), '')) then raise exception 'This income was just recorded'; end if;
  insert into finance_transactions (type, account_id, direction, amount, transaction_date, description, counterparty, linked_vehicle_id, status, prepared_by, approved_by, approved_at, created_by)
  values (v_type, v_acc, 'in', v_amount, v_day, nullif(trim(p->>'note'), ''), nullif(trim(p->>'who'), ''), v_car, 'posted', auth.uid(), auth.uid(), now(), auth.uid()) returning id into v_id;
  return v_id;
end $$;

-- The weekly margin is worked out on paper, never moved between banks: it is not part of what a bank shows.
create or replace function public.account_ledger(p_account uuid) returns numeric
language sql stable security definer set search_path to 'public' as $$
  select coalesce(sum(case when direction = 'in' then amount else -amount end), 0) from finance_transactions where account_id = p_account and status in ('posted', 'approved') and type <> 'management_margin';
$$;
revoke all on function public.account_ledger(uuid) from public, anon, authenticated;

create or replace function public.bank_board()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not (login_ok() and (is_managing_director() or current_department_slug() = 'finance')) then raise exception 'You cannot see this'; end if;
  return (select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'bank', a.bank_name, 'last', case when c.id is not null then to_jsonb(c) end,
      'expected', case when c.id is not null then c.shown + account_ledger(a.id) - c.ledger end) order by a.name)
    from finance_accounts a left join lateral (select * from bank_checks b where b.account_id = a.id order by b.at desc limit 1) c on true);
end $$;

create or replace function public.save_bank_check(p_account uuid, p_shown numeric, p_note text)
returns numeric language plpgsql security definer set search_path to 'public' as $$
declare c bank_checks; v_now numeric := account_ledger(p_account); v_exp numeric;
begin
  if not (login_ok() and (is_managing_director() or current_department_slug() = 'finance')) then raise exception 'You cannot do this'; end if;
  if p_shown is null then raise exception 'Write what the bank shows'; end if;
  if not exists (select 1 from finance_accounts where id = p_account) then raise exception 'Choose the account'; end if;
  select * into c from bank_checks where account_id = p_account order by at desc limit 1;
  if c.id is not null then v_exp := c.shown + v_now - c.ledger; end if;
  if v_exp is not null and v_exp <> p_shown and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'There is a difference of %. Write what you know about it', rwf_text(abs(p_shown - v_exp)); end if;
  insert into bank_checks (account_id, shown, ledger, expected, note, by_id) values (p_account, p_shown, v_now, v_exp, nullif(trim(p_note), ''), auth.uid());
  return p_shown - v_exp;
end $$;

do $$
declare f text;
begin
  foreach f in array array['pay_accounts()', 'save_supplier(uuid, jsonb)', 'decide_supplier(uuid, boolean)', 'record_expense(jsonb)', 'decide_expense(uuid, boolean, text)', 'pay_expense(uuid, uuid, date, text)', 'add_expense_receipt(uuid, text)',
    'correct_expense(uuid, jsonb, text)', 'set_expense_limit(numeric)', 'owner_pay_board(date)', 'send_owner_list(jsonb)', 'claim_owner_paid(uuid, date, uuid, text, text)', 'decide_owner_items(uuid[], boolean, text)',
    'pay_owner_item(uuid, uuid, text)', 'move_owner_item(uuid, date, text)', 'renew_owner_item(uuid)', 'old_debts()', 'record_old_debt_payment(uuid, date, numeric, text, text)', 'cancel_old_debt(uuid, numeric, text)',
    'record_income(jsonb)', 'bank_board()', 'save_bank_check(uuid, numeric, text)', 'kigali_today()', 'rwf_text(numeric)', 'expense_service_name(text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated, service_role';
  end loop;
end $$;

insert into notification_rules (key, label, description, schedule_label, audience, phase, sort_order, area, in_app, email, delivery) values
  ('fleet_ask', 'Fleet: Administration’s yes is needed', 'A large expense, a new supplier, a changed payment number, the owners’ list, or an owner paid later.', 'When it happens', array['actor'], 4, 660, 'Fleet & operations', true, true, 'instant'),
  ('fleet_answer', 'Fleet: Administration answered', 'The yes or no to an expense, a supplier or the owners’ list.', 'When it happens', array['actor'], 4, 661, 'Fleet & operations', true, true, 'instant')
on conflict (key) do nothing;
