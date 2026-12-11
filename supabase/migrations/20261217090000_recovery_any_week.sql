-- Recovery: record into any week from the first one (29 Nov 2026), closed
-- weeks included, straight from the week page.
--
-- * A day is clicked: paid (the rate, or another amount) or the reason it
--   wasn't (garage, battery, accident, day off...). "battery" is new.
-- * Any driver who was ever in Kivu Daily can be added to a week, an
--   application can become a driver, or a new name can be typed.
-- * In a closed week nothing is locked for Recovery any more: every change
--   there is written to recovery_week_log (who, when, what) for the MD, and
--   the app works the week's closing out again (recovery_refresh_closing).
--   Later weeks' balances carried in are not changed: adjust them if needed.

-- 1. The day reasons: + battery or charging problem.
alter table recovery_day_notes drop constraint if exists recovery_day_notes_kind_check;
alter table recovery_day_notes add constraint recovery_day_notes_kind_check
  check (kind in ('garage', 'battery', 'off', 'sick', 'accident', 'police', 'counted', 'other'));

-- 2. What was changed in a closed week.
create table if not exists recovery_week_log (
  id uuid primary key default gen_random_uuid(),
  week_start date not null,
  driver_id uuid references drivers(id) on delete set null,
  action text not null,          -- payment | day | add_driver | closing
  detail jsonb not null default '{}'::jsonb,
  done_by uuid references profiles(id) on delete set null,
  done_at timestamptz not null default now()
);
create index if not exists recovery_week_log_week on recovery_week_log (week_start, done_at desc);
alter table recovery_week_log enable row level security;
drop policy if exists recovery_week_log_read on recovery_week_log;
create policy recovery_week_log_read on recovery_week_log for select to authenticated using (recovery_staff());

-- The first week in Kivu Daily: nothing is recorded before it.
create or replace function public.recovery_first_week() returns date language sql immutable as $$ select date '2026-11-29' $$;

-- The week (its Sunday) holding a day, checked for recording. Returns true when it is closed.
create or replace function public.recovery_check_week(p_week date)
returns boolean language plpgsql stable security definer set search_path to 'public' as $$
declare v_status text;
begin
  if not recovery_staff() then raise exception 'Only Recovery can do this'; end if;
  if p_week < recovery_first_week() then raise exception 'Kivu Daily starts with the week of 29 Nov 2026'; end if;
  select status into v_status from recovery_weeks where week_start = p_week;
  if v_status is null then raise exception 'This week has not been opened yet'; end if;
  return v_status = 'closed';
end $$;
revoke all on function public.recovery_check_week(date) from public, anon;
grant execute on function public.recovery_check_week(date) to authenticated;

-- 3. The closed-week lock on payments lets Recovery through when it records
--    on purpose into a past week (the functions below set kivu.past_week).
create or replace function public.closed_week_guard()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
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
    -- Recovery recording into a past week, through recovery_record_payment: logged there.
    if coalesce(current_setting('kivu.past_week', true), '') = 'on' then return coalesce(new, old); end if;
    v_old := case when tg_op <> 'INSERT' then old.paid_date end;
    v_new := case when tg_op <> 'DELETE' then new.paid_date end;
  end if;
  if week_is_closed(v_area, v_old) or week_is_closed(v_area, v_new) then
    raise exception 'The week of % is closed. Ask the MD to reopen it first.',
      to_char(coalesce(v_new, v_old) - (extract(isodow from coalesce(v_new, v_old))::int % 7), 'FMDD Mon YYYY');
  end if;
  return coalesce(new, old);
end $function$;

-- 4. A payment on a day of a week (open or closed).
create or replace function public.recovery_record_payment(p_driver uuid, p_day date, p_amount numeric, p_method text, p_bank text, p_covers text default 'days')
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare
  v_week date := p_day - (extract(isodow from p_day)::int % 7);
  v_closed boolean := recovery_check_week(v_week);
  v_id uuid;
begin
  if p_amount is null or p_amount <= 0 then raise exception 'Enter the amount'; end if;
  if p_method not in ('momo', 'bank') then raise exception 'How was it paid?'; end if;
  if p_day > (now() at time zone 'Africa/Kigali')::date then raise exception 'The day can''t be in the future'; end if;
  if not exists (select 1 from recovery_driver_weeks where week_start = v_week and driver_id = p_driver) then
    raise exception 'Add the driver to this week first';
  end if;
  if v_closed then perform set_config('kivu.past_week', 'on', true); end if;
  insert into driver_deposits (driver_id, amount, paid_date, payment_method, bank_name, covers, created_by)
  values (p_driver, p_amount, p_day, p_method, case when p_method = 'bank' then coalesce(nullif(trim(p_bank), ''), 'Bank') end,
    case when p_covers = 'balance' then 'balance' else 'days' end, auth.uid())
  returning id into v_id;
  if v_closed then
    perform set_config('kivu.past_week', 'off', true);
    insert into recovery_week_log (week_start, driver_id, action, detail, done_by)
    values (v_week, p_driver, 'payment', jsonb_build_object('deposit_id', v_id, 'day', p_day, 'amount', p_amount, 'method', p_method), auth.uid());
  end if;
  return v_id;
end $$;
revoke all on function public.recovery_record_payment(uuid, date, numeric, text, text, text) from public, anon;
grant execute on function public.recovery_record_payment(uuid, date, numeric, text, text, text) to authenticated;

-- 5. The reason a day wasn't paid (null removes it), in an open or closed week.
create or replace function public.recovery_set_day(p_driver uuid, p_day date, p_kind text, p_reason text, p_charged boolean)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  v_week date := p_day - (extract(isodow from p_day)::int % 7);
  v_closed boolean := recovery_check_week(v_week);
begin
  if p_kind is null then
    delete from recovery_day_notes where driver_id = p_driver and day = p_day;
  else
    if p_kind not in ('garage', 'battery', 'off', 'sick', 'accident', 'police', 'other') then raise exception 'Unknown reason'; end if;
    insert into recovery_day_notes (driver_id, day, kind, reason, charged, created_by)
    values (p_driver, p_day, p_kind, nullif(trim(p_reason), ''), coalesce(p_charged, false), auth.uid())
    on conflict (driver_id, day) do update set kind = excluded.kind, reason = excluded.reason, charged = excluded.charged, created_by = excluded.created_by, created_at = now();
  end if;
  if v_closed then
    insert into recovery_week_log (week_start, driver_id, action, detail, done_by)
    values (v_week, p_driver, 'day', jsonb_build_object('day', p_day, 'kind', p_kind, 'reason', nullif(trim(p_reason), ''), 'charged', p_charged), auth.uid());
  end if;
end $$;
revoke all on function public.recovery_set_day(uuid, date, text, text, boolean) from public, anon;
grant execute on function public.recovery_set_day(uuid, date, text, text, boolean) to authenticated;

-- 6. Put a driver in a week (open or closed): their car, rate and first day.
--    Already in the week: car, rate and first day are updated.
create or replace function public.recovery_add_to_week(p_week date, p_row jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  v_closed boolean := recovery_check_week(p_week);
  v_driver uuid := (p_row->>'driver_id')::uuid;
  v_vehicle uuid := nullif(p_row->>'vehicle_id', '')::uuid;
  v_rate numeric := (p_row->>'daily_rate')::numeric;
  v_from date := nullif(p_row->>'joined_on', '')::date;
  v_plate text;
begin
  if not exists (select 1 from drivers where id = v_driver) then raise exception 'Driver not found'; end if;
  if v_rate is null or v_rate < 0 then raise exception 'Enter the daily rate'; end if;
  if v_from is not null and (v_from < p_week or v_from > p_week + 6) then raise exception 'The first day must be in this week'; end if;
  if v_vehicle is not null then select plate_number into v_plate from vehicles where id = v_vehicle; end if;
  insert into recovery_driver_weeks (week_start, driver_id, vehicle_id, plate, daily_rate, carried, joined_on, carried_note, confirmed_by)
  values (p_week, v_driver, v_vehicle, v_plate, v_rate, 0, case when v_from > p_week then v_from end,
    case when v_closed then 'Added after the week closed' else 'Added to the week' end, auth.uid())
  on conflict (week_start, driver_id) do update set vehicle_id = excluded.vehicle_id, plate = excluded.plate, daily_rate = excluded.daily_rate,
    joined_on = excluded.joined_on, confirmed_by = auth.uid(), confirmed_at = now();
  if v_closed then
    insert into recovery_week_log (week_start, driver_id, action, detail, done_by)
    values (p_week, v_driver, 'add_driver', jsonb_build_object('plate', v_plate, 'daily_rate', v_rate, 'joined_on', v_from), auth.uid());
  end if;
end $$;
revoke all on function public.recovery_add_to_week(date, jsonb) from public, anon;
grant execute on function public.recovery_add_to_week(date, jsonb) to authenticated;

-- 7. A driver who isn't in Kivu Daily yet: from their application, or just a name.
create or replace function public.recovery_new_driver(p_name text, p_phone text, p_application uuid default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare
  a driver_applications;
  v_id uuid;
begin
  if not recovery_staff() then raise exception 'Only Recovery can do this'; end if;
  if p_application is not null then
    select * into a from driver_applications where id = p_application for update;
    if not found then raise exception 'Application not found'; end if;
    if a.driver_id is not null then return a.driver_id; end if;
    insert into drivers (full_name, phone, phone_alt, email, license_number, license_expiry, stage, contract_status, model, notes, created_by)
    values (a.full_name, a.phone, a.phone_alt, a.email, a.licence_number, a.licence_expiry, 'raw', 'active', 'one_shift',
      'Added from Recovery, from the application of ' || to_char(a.submitted_at at time zone 'Africa/Kigali', 'FMDD Mon YYYY'), auth.uid())
    returning id into v_id;
    update driver_applications set driver_id = v_id where id = p_application;
    return v_id;
  end if;
  if length(trim(coalesce(p_name, ''))) < 3 then raise exception 'Write the driver''s full name'; end if;
  insert into drivers (full_name, phone, stage, contract_status, model, notes, created_by)
  values (trim(p_name), coalesce(trim(p_phone), ''), 'raw', 'active', 'one_shift', 'Added from Recovery by name', auth.uid())
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.recovery_new_driver(text, text, uuid) from public, anon;
grant execute on function public.recovery_new_driver(text, text, uuid) to authenticated;

-- 8. A closed week, worked out again after a change: same rows and summary as at closing.
create or replace function public.recovery_refresh_closing(p_week date, p_rows jsonb, p_summary jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare r jsonb;
begin
  if not recovery_check_week(p_week) then return; end if;  -- open: nothing to refresh
  for r in select * from jsonb_array_elements(p_rows) loop
    update recovery_driver_weeks set closing_balance = (r->>'closing_balance')::numeric, closing = r->'closing'
    where week_start = p_week and driver_id = (r->>'driver_id')::uuid;
  end loop;
  update recovery_weeks set summary = p_summary where week_start = p_week;
  update week_closes set summary = p_summary, updated_at = now() where area = 'drivers' and week_start = p_week;
  insert into recovery_week_log (week_start, action, detail, done_by) values (p_week, 'closing', p_summary, auth.uid());
end $$;
revoke all on function public.recovery_refresh_closing(date, jsonb, jsonb) from public, anon;
grant execute on function public.recovery_refresh_closing(date, jsonb, jsonb) to authenticated;
