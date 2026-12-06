-- Fresh start for drivers, and the Saturday close (MD, 6 Dec 2026).
--
-- 1. FRESH START. Most drivers start again on Monday 7 Dec 2026 on Solo car
--    (45,000 a day). The driver stays; their old money records (payments,
--    fines and fine payments, the Finance rows those made, days off, payment
--    calls) move to an archive, and the driver starts a new contract on the
--    chosen day with nothing owed and nothing paid. Only the MD does it, one
--    driver at a time, and the MD can undo it (the archive is put back).
--
-- 2. SATURDAY CLOSE. Every week (Sunday to Saturday) is checked and closed:
--    drivers (did everyone pay?), owners (is every payout paid and
--    recorded?) and each department's own weekly checklist. A closed week is
--    locked: driver payments, fine payments and owner payments dated in it
--    can't be added, changed or removed until the MD reopens it, with a reason.

-- ============================================================ 1. Fresh start

create table if not exists public.driver_fresh_starts (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null,
  driver_id uuid not null references public.drivers(id) on delete cascade,
  start_date date not null,
  model text not null,
  daily_rate numeric not null,
  driver_before jsonb not null,           -- the driver's terms before
  archived jsonb not null,                -- {table: [rows]} moved out
  counts jsonb not null,                  -- {table: n}
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  undone_at timestamptz,
  undone_by uuid references auth.users(id)
);
create index if not exists driver_fresh_starts_driver_idx on public.driver_fresh_starts (driver_id, created_at desc);
alter table public.driver_fresh_starts enable row level security;
drop policy if exists driver_fresh_starts_select on public.driver_fresh_starts;
create policy driver_fresh_starts_select on public.driver_fresh_starts for select to authenticated
  using (is_managing_director() or current_department_slug() = any (array['fleet', 'finance', 'it']));

-- What a fresh start would move to the archive, per driver (for the screen).
create or replace function public.driver_fresh_start_preview(p_drivers uuid[])
returns table (driver_id uuid, deposits int, deposits_total numeric, fines int, finance_rows int, pauses int, calls int)
language sql stable security definer set search_path to 'public' as $$
  select d.id,
    (select count(*)::int from driver_deposits x where x.driver_id = d.id),
    (select coalesce(sum(x.amount), 0) from driver_deposits x where x.driver_id = d.id),
    (select count(*)::int from driver_fines x where x.driver_id = d.id),
    (select count(*)::int from finance_transactions x where x.linked_driver_id = d.id and x.type in ('fleet_collection', 'driver_payroll')),
    (select count(*)::int from driver_pauses x where x.driver_id = d.id),
    (select count(*)::int from driver_payment_calls x where x.driver_id = d.id)
  from drivers d where d.id = any (p_drivers)
    and (is_managing_director() or current_department_slug() = any (array['fleet', 'finance', 'it']));
$$;
revoke all on function public.driver_fresh_start_preview(uuid[]) from public, anon;
grant execute on function public.driver_fresh_start_preview(uuid[]) to authenticated;

create or replace function public.driver_fresh_start(p_driver uuid, p_start date, p_model text default 'solo_car', p_batch uuid default gen_random_uuid())
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare
  d drivers%rowtype;
  m driver_models%rowtype;
  v_archived jsonb;
  v_counts jsonb;
  v_id uuid;
begin
  if auth.uid() is not null and not is_managing_director() then
    raise exception 'Only the MD can start a driver afresh';
  end if;
  select * into d from drivers where id = p_driver for update;
  if not found then raise exception 'Driver not found'; end if;
  select * into m from driver_models where key = p_model;
  if not found then raise exception 'Unknown driver model %', p_model; end if;
  if p_start is null then raise exception 'Pick the day they start'; end if;

  -- Everything moved out, as it was.
  v_archived := jsonb_build_object(
    'driver_deposits', coalesce((select jsonb_agg(to_jsonb(x) order by x.paid_date) from driver_deposits x where x.driver_id = p_driver), '[]'),
    'driver_fines', coalesce((select jsonb_agg(to_jsonb(x) order by x.fine_date) from driver_fines x where x.driver_id = p_driver), '[]'),
    'driver_fine_payments', coalesce((select jsonb_agg(to_jsonb(p) order by p.paid_date) from driver_fine_payments p join driver_fines f on f.id = p.fine_id where f.driver_id = p_driver), '[]'),
    'finance_transactions', coalesce((select jsonb_agg(to_jsonb(x) order by x.transaction_date) from finance_transactions x where x.linked_driver_id = p_driver and x.type in ('fleet_collection', 'driver_payroll')), '[]'),
    'driver_pauses', coalesce((select jsonb_agg(to_jsonb(x) order by x.start_date) from driver_pauses x where x.driver_id = p_driver), '[]'),
    'driver_payment_calls', coalesce((select jsonb_agg(to_jsonb(x) order by x.happened_at) from driver_payment_calls x where x.driver_id = p_driver), '[]')
  );
  select jsonb_object_agg(k, jsonb_array_length(v)) into v_counts from jsonb_each(v_archived) as e(k, v);

  -- Closed weeks and the confirmed-entry guard don't stop a fresh start.
  perform set_config('kivu.fresh_start', 'on', true);
  delete from finance_transactions where linked_driver_id = p_driver and type in ('fleet_collection', 'driver_payroll');
  delete from driver_fine_payments where fine_id in (select id from driver_fines where driver_id = p_driver);
  delete from driver_fines where driver_id = p_driver;
  delete from driver_deposits where driver_id = p_driver;
  delete from driver_pauses where driver_id = p_driver;
  delete from driver_payment_calls where driver_id = p_driver;

  -- The new contract: from the start day, nothing paid and nothing owed.
  perform set_config('kivu.adjusting', 'on', true);
  update drivers set
    model = m.key,
    rest_day = case when m.has_rest_day then rest_day else null end,
    start_date = p_start,
    payments_from = p_start,
    opening_credit = 0,
    initial_deposit_paid = false,
    initial_deposit_amount = null,
    initial_deposit_date = null,
    balance_adjustments = '[]'::jsonb,
    rate_history = jsonb_build_array(jsonb_build_object('from', p_start, 'daily', m.daily_rate, 'model', m.key,
      'rest_day', case when m.has_rest_day then d.rest_day else null end)),
    contract_status = case when contract_status = 'ended' then 'active' else contract_status end,
    updated_at = now()
  where id = p_driver;
  perform set_config('kivu.adjusting', '', true);

  insert into driver_fresh_starts (batch_id, driver_id, start_date, model, daily_rate, driver_before, archived, counts, created_by)
  values (p_batch, p_driver, p_start, m.key, m.daily_rate,
    jsonb_build_object('model', d.model, 'rest_day', d.rest_day, 'shift', d.shift, 'start_date', d.start_date, 'payments_from', d.payments_from,
      'opening_credit', d.opening_credit, 'initial_deposit_paid', d.initial_deposit_paid, 'initial_deposit_amount', d.initial_deposit_amount,
      'initial_deposit_date', d.initial_deposit_date, 'balance_adjustments', d.balance_adjustments, 'rate_history', d.rate_history,
      'contract_status', d.contract_status),
    v_archived, v_counts, auth.uid())
  returning id into v_id;

  -- On the driver's history, as a renewed contract.
  insert into driver_contract_events (driver_id, event_type, reason, details, event_date, created_by, meta)
  values (p_driver, 'renewed', 'Fresh start',
    format('Started afresh on %s at %s RWF a day. Old payments, fines and days off were archived.', m.label, to_char(m.daily_rate, 'FM999,999,999')),
    p_start, auth.uid(), jsonb_build_object('fresh_start', v_id, 'counts', v_counts));

  return v_id;
end $$;
revoke all on function public.driver_fresh_start(uuid, date, text, uuid) from public, anon;
grant execute on function public.driver_fresh_start(uuid, date, text, uuid) to authenticated;

-- Undo: the driver's old terms and records come back. Payments logged since
-- the fresh start stay.
create or replace function public.driver_fresh_start_undo(p_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  f driver_fresh_starts%rowtype;
  b jsonb;
  r jsonb;
begin
  if auth.uid() is not null and not is_managing_director() then
    raise exception 'Only the MD can undo a fresh start';
  end if;
  select * into f from driver_fresh_starts where id = p_id for update;
  if not found or f.undone_at is not null then raise exception 'Nothing to undo'; end if;
  if exists (select 1 from driver_fresh_starts where driver_id = f.driver_id and undone_at is null and created_at > f.created_at) then
    raise exception 'Undo the later fresh start of this driver first';
  end if;
  b := f.driver_before;
  perform set_config('kivu.fresh_start', 'on', true);

  -- Records, with their original ids, status and who confirmed them.
  insert into driver_deposits select * from jsonb_populate_recordset(null::driver_deposits, f.archived->'driver_deposits') on conflict (id) do nothing;
  -- Re-inserting a deposit posts it to Finance again: drop those, the originals come back below.
  delete from finance_transactions where system_generated and type = 'fleet_collection'
    and source_deposit_id in (select (x->>'id')::uuid from jsonb_array_elements(f.archived->'driver_deposits') x);
  insert into finance_transactions select * from jsonb_populate_recordset(null::finance_transactions, f.archived->'finance_transactions') on conflict (id) do nothing;
  insert into driver_fines select * from jsonb_populate_recordset(null::driver_fines, f.archived->'driver_fines') on conflict (id) do nothing;
  insert into driver_fine_payments select * from jsonb_populate_recordset(null::driver_fine_payments, f.archived->'driver_fine_payments') on conflict (id) do nothing;
  insert into driver_pauses select * from jsonb_populate_recordset(null::driver_pauses, f.archived->'driver_pauses') on conflict (id) do nothing;
  insert into driver_payment_calls select * from jsonb_populate_recordset(null::driver_payment_calls, f.archived->'driver_payment_calls') on conflict (id) do nothing;
  -- The money guard marks new rows pending/confirmed: put each status back.
  for r in select * from jsonb_array_elements(f.archived->'driver_deposits') loop
    update driver_deposits set status = r->>'status', confirmed_by = (r->>'confirmed_by')::uuid, confirmed_at = (r->>'confirmed_at')::timestamptz where id = (r->>'id')::uuid;
  end loop;
  for r in select * from jsonb_array_elements(f.archived->'driver_fines') loop
    update driver_fines set status = r->>'status', confirmed_by = (r->>'confirmed_by')::uuid, confirmed_at = (r->>'confirmed_at')::timestamptz where id = (r->>'id')::uuid;
  end loop;
  for r in select * from jsonb_array_elements(f.archived->'driver_fine_payments') loop
    update driver_fine_payments set status = r->>'status', confirmed_by = (r->>'confirmed_by')::uuid, confirmed_at = (r->>'confirmed_at')::timestamptz where id = (r->>'id')::uuid;
  end loop;

  perform set_config('kivu.adjusting', 'on', true);
  update drivers set
    model = b->>'model',
    rest_day = b->>'rest_day',
    start_date = (b->>'start_date')::date,
    payments_from = (b->>'payments_from')::date,
    opening_credit = (b->>'opening_credit')::numeric,
    initial_deposit_amount = (b->>'initial_deposit_amount')::numeric,
    initial_deposit_date = (b->>'initial_deposit_date')::date,
    balance_adjustments = coalesce(b->'balance_adjustments', '[]'::jsonb),
    rate_history = coalesce(b->'rate_history', '[]'::jsonb),
    contract_status = b->>'contract_status',
    updated_at = now()
  where id = f.driver_id;
  -- Set last, so the initial-deposit trigger finds its original row already back.
  update drivers set initial_deposit_paid = coalesce((b->>'initial_deposit_paid')::boolean, false) where id = f.driver_id;
  perform set_config('kivu.adjusting', '', true);

  update driver_fresh_starts set undone_at = now(), undone_by = auth.uid() where id = p_id;
end $$;
revoke all on function public.driver_fresh_start_undo(uuid) from public, anon;
grant execute on function public.driver_fresh_start_undo(uuid) to authenticated;

-- ============================================================ 2. Saturday close

-- area: 'drivers', 'owners', or a department slug (its weekly checklist).
create table if not exists public.week_closes (
  id uuid primary key default gen_random_uuid(),
  area text not null,
  week_start date not null check (extract(isodow from week_start) = 7),  -- a Sunday
  status text not null default 'open' check (status in ('open', 'closed')),
  checks jsonb not null default '{}'::jsonb,   -- checklist ticks {key: {by, at}}
  summary jsonb,                               -- the numbers when closed
  note text,
  closed_by uuid references auth.users(id),
  closed_at timestamptz,
  reopened_by uuid references auth.users(id),
  reopened_at timestamptz,
  reopen_reason text,
  updated_at timestamptz not null default now(),
  unique (area, week_start)
);
alter table public.week_closes enable row level security;
drop policy if exists week_closes_select on public.week_closes;
create policy week_closes_select on public.week_closes for select to authenticated using (true);

-- Who may tick and close an area.
create or replace function public.can_close_area(p_area text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select is_managing_director() or case p_area
    when 'drivers' then current_department_slug() = any (array['fleet', 'finance'])
    when 'owners' then current_department_slug() = 'finance'
    else current_department_slug() = p_area
  end;
$$;
grant execute on function public.can_close_area(text) to authenticated;

-- Save the checklist, and close the week when p_close.
create or replace function public.week_close_save(p_area text, p_week date, p_checks jsonb, p_note text, p_summary jsonb, p_close boolean)
returns week_closes language plpgsql security definer set search_path to 'public' as $$
declare w week_closes%rowtype;
begin
  if not can_close_area(p_area) then raise exception 'You can''t close this part of the week'; end if;
  if extract(isodow from p_week) <> 7 then raise exception 'A week starts on a Sunday'; end if;
  select * into w from week_closes where area = p_area and week_start = p_week for update;
  if found and w.status = 'closed' then raise exception 'This week is closed. The MD can reopen it.'; end if;
  if p_close and p_week + 6 > (now() at time zone 'Africa/Kigali')::date then
    raise exception 'A week can be closed from its Saturday on';
  end if;
  insert into week_closes (area, week_start, checks, note, summary, status, closed_by, closed_at, updated_at)
  values (p_area, p_week, coalesce(p_checks, '{}'), p_note, p_summary,
    case when p_close then 'closed' else 'open' end,
    case when p_close then auth.uid() end, case when p_close then now() end, now())
  on conflict (area, week_start) do update set
    checks = excluded.checks, note = excluded.note, summary = coalesce(excluded.summary, week_closes.summary),
    status = excluded.status, closed_by = excluded.closed_by, closed_at = excluded.closed_at, updated_at = now()
  returning * into w;
  return w;
end $$;
revoke all on function public.week_close_save(text, date, jsonb, text, jsonb, boolean) from public, anon;
grant execute on function public.week_close_save(text, date, jsonb, text, jsonb, boolean) to authenticated;

create or replace function public.week_reopen(p_area text, p_week date, p_reason text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not is_managing_director() then raise exception 'Only the MD can reopen a closed week'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Say why the week is reopened'; end if;
  update week_closes set status = 'open', reopened_by = auth.uid(), reopened_at = now(), reopen_reason = p_reason, updated_at = now()
  where area = p_area and week_start = p_week and status = 'closed';
  if not found then raise exception 'This week is not closed'; end if;
end $$;
revoke all on function public.week_reopen(text, date, text) from public, anon;
grant execute on function public.week_reopen(text, date, text) to authenticated;

-- Is the week holding this day closed for this area?
create or replace function public.week_is_closed(p_area text, p_day date)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select p_day is not null and exists (
    select 1 from week_closes where area = p_area and status = 'closed'
      and week_start = p_day - (extract(isodow from p_day)::int % 7)
  );
$$;
grant execute on function public.week_is_closed(text, date) to authenticated;

-- The lock.
create or replace function public.closed_week_guard()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  v_area text; v_old date; v_new date;
begin
  if coalesce(current_setting('kivu.fresh_start', true), '') = 'on' then return coalesce(new, old); end if;
  if tg_table_name = 'finance_transactions' then
    if coalesce(new.type, old.type) <> 'vehicle_owner_payment' then return coalesce(new, old); end if;
    -- The weekly payouts the system adds for a car are not "recorded by hand".
    if tg_op = 'INSERT' and new.system_generated then return new; end if;
    v_area := 'owners';
    v_old := case when tg_op <> 'INSERT' then old.transaction_date end;
    v_new := case when tg_op <> 'DELETE' then new.transaction_date end;
  else
    v_area := 'drivers';
    v_old := case when tg_op <> 'INSERT' then old.paid_date end;
    v_new := case when tg_op <> 'DELETE' then new.paid_date end;
  end if;
  if week_is_closed(v_area, v_old) or week_is_closed(v_area, v_new) then
    raise exception 'The week of % is closed. Ask the MD to reopen it first.',
      to_char(coalesce(v_new, v_old) - (extract(isodow from coalesce(v_new, v_old))::int % 7), 'FMDD Mon YYYY');
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists closed_week_guard on public.driver_deposits;
create trigger closed_week_guard before insert or update or delete on public.driver_deposits
  for each row execute function closed_week_guard();
drop trigger if exists closed_week_guard on public.driver_fine_payments;
create trigger closed_week_guard before insert or update or delete on public.driver_fine_payments
  for each row execute function closed_week_guard();
drop trigger if exists closed_week_guard on public.finance_transactions;
create trigger closed_week_guard before insert or update or delete on public.finance_transactions
  for each row execute function closed_week_guard();

-- The fresh start and its undo move confirmed rows: let the money guard know.
create or replace function public.driver_money_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
DECLARE
  v_md boolean := is_managing_director();
  r jsonb := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  v_driver uuid;
BEGIN
  IF auth.uid() IS NULL THEN RETURN COALESCE(NEW, OLD); END IF;
  IF coalesce(current_setting('kivu.fresh_start', true), '') = 'on' AND v_md THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_TABLE_NAME = 'driver_fine_payments' THEN
    SELECT driver_id INTO v_driver FROM driver_fines WHERE id = (r->>'fine_id')::uuid;
  ELSE
    v_driver := (r->>'driver_id')::uuid;
  END IF;
  IF driver_money_closed(v_driver) THEN
    RAISE EXCEPTION 'This driver was confirmed terminated: their money records are closed';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF v_md THEN
      NEW.status := 'confirmed'; NEW.confirmed_by := auth.uid(); NEW.confirmed_at := now();
    ELSE
      NEW.status := 'pending'; NEW.confirmed_by := NULL; NEW.confirmed_at := NULL;
    END IF;
    RETURN NEW;
  END IF;
  IF v_md THEN RETURN COALESCE(NEW, OLD); END IF;
  IF OLD.status = 'confirmed' THEN
    RAISE EXCEPTION 'The MD has confirmed this entry: only the MD can change or remove it';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.confirmed_by IS DISTINCT FROM OLD.confirmed_by) THEN
    RAISE EXCEPTION 'Only the MD confirms driver money';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $function$;
