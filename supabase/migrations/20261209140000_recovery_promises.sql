-- Opening a driver, part two: money paid during the call, the promise to
-- clear what is left, and the plan the driver will follow.
--
-- paid_now:  {amount, method momo|bank, bank} recorded as a payment on the
--            balance today (not confirmed until the MD, like any payment)
-- promise_on: the date the driver promised to have cleared the balance
-- plan:      {pays: daily|weekly|other, amount, works: full_time|part_time|not_driving, note}

alter table public.recovery_openings add column if not exists paid_now jsonb;
alter table public.recovery_openings add column if not exists promise_on date;
alter table public.recovery_openings add column if not exists plan jsonb;

create or replace function public.recovery_open_driver(p_week date, p_driver uuid, p_data jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  w recovery_driver_weeks;
  f jsonb; fine driver_fines; v_left numeric;
  v_name text; v_me text; v_not_his int := 0;
  v_paid numeric := coalesce(nullif(p_data->'paid_now'->>'amount', '')::numeric, 0);
begin
  if not recovery_staff() then raise exception 'Only Recovery can open a driver'; end if;
  if not exists (select 1 from recovery_weeks where week_start = p_week and status = 'open') then raise exception 'This week is not open'; end if;
  select * into w from recovery_driver_weeks where week_start = p_week and driver_id = p_driver;
  if not found then raise exception 'This driver is not in the week'; end if;
  if (p_data->>'owes_confirmed') is null or (p_data->>'carried_after') is null then raise exception 'Confirm what the driver owes'; end if;
  if nullif(p_data->>'next_payment_on', '') is null then raise exception 'Say when the next payment is due'; end if;

  -- Money owed: the balance carried in moves so that "owes now" is what was confirmed.
  update recovery_driver_weeks set carried = (p_data->>'carried_after')::numeric, next_payment_on = (p_data->>'next_payment_on')::date,
    carried_note = trim(both ' ·' from coalesce(carried_note, '') || ' · Confirmed with the driver ' || to_char((now() at time zone 'Africa/Kigali')::date, 'FMDD Mon'))
  where id = w.id;

  -- Paid during the call: a payment on the balance, today.
  if v_paid > 0 then
    insert into driver_deposits (driver_id, amount, paid_date, payment_method, bank_name, covers, created_by)
    values (p_driver, v_paid, (now() at time zone 'Africa/Kigali')::date,
      case when p_data->'paid_now'->>'method' = 'bank' then 'bank' else 'momo' end,
      case when p_data->'paid_now'->>'method' = 'bank' then coalesce(nullif(trim(p_data->'paid_now'->>'bank'), ''), 'Bank') end,
      'balance', auth.uid());
  end if;

  -- Fines, one by one.
  for f in select * from jsonb_array_elements(coalesce(p_data->'fines', '[]')) loop
    select * into fine from driver_fines where id = (f->>'id')::uuid and driver_id = p_driver;
    if not found then continue; end if;
    if f->>'answer' = 'amount' and (f->>'new_amount')::numeric > 0 then
      perform set_config('kivu.recovery_opening', 'on', true);
      update driver_fines set amount = (f->>'new_amount')::numeric, updated_at = now() where id = fine.id;
      perform set_config('kivu.recovery_opening', 'off', true);
    elsif f->>'answer' = 'paid' then
      select fine.amount - coalesce(sum(amount), 0) into v_left from driver_fine_payments where fine_id = fine.id;
      if v_left > 0 then
        insert into driver_fine_payments (fine_id, amount, paid_date, created_by)
        values (fine.id, v_left, (now() at time zone 'Africa/Kigali')::date, auth.uid());
      end if;
    elsif f->>'answer' = 'not_his' then
      v_not_his := v_not_his + 1;
    end if;
  end loop;
  for f in select * from jsonb_array_elements(coalesce(p_data->'new_fines', '[]')) loop
    if (f->>'amount')::numeric > 0 then
      insert into driver_fines (driver_id, vehicle_id, amount, fine_date, reason, kind, created_by)
      values (p_driver, w.vehicle_id, (f->>'amount')::numeric, coalesce(nullif(f->>'fine_date', '')::date, (now() at time zone 'Africa/Kigali')::date),
        coalesce(nullif(trim(f->>'reason'), ''), 'Fine (confirmed at opening)'), 'fine', auth.uid());
    end if;
  end loop;

  insert into recovery_openings (driver_id, profile_id, week_start, vehicle_id, owes_before, owes_confirmed, carried_before, carried_after,
    last_payment, next_payment_on, fines, new_fines, note, paid_now, promise_on, plan)
  values (p_driver, auth.uid(), p_week, w.vehicle_id, (p_data->>'owes_before')::numeric, (p_data->>'owes_confirmed')::numeric, w.carried,
    (p_data->>'carried_after')::numeric, p_data->'last_payment', (p_data->>'next_payment_on')::date, coalesce(p_data->'fines', '[]'),
    coalesce(p_data->'new_fines', '[]'), nullif(trim(p_data->>'note'), ''),
    case when v_paid > 0 then p_data->'paid_now' end, nullif(p_data->>'promise_on', '')::date, p_data->'plan')
  on conflict (driver_id, profile_id) do update set week_start = excluded.week_start, vehicle_id = excluded.vehicle_id, opened_at = now(),
    owes_before = excluded.owes_before, owes_confirmed = excluded.owes_confirmed, carried_before = excluded.carried_before,
    carried_after = excluded.carried_after, last_payment = excluded.last_payment, next_payment_on = excluded.next_payment_on,
    fines = excluded.fines, new_fines = excluded.new_fines, note = excluded.note,
    paid_now = excluded.paid_now, promise_on = excluded.promise_on, plan = excluded.plan;

  -- A fine said not to be the driver's, or a last payment said wrong: the MD looks.
  if v_not_his > 0 or coalesce((p_data->'last_payment'->>'ok')::boolean, true) = false then
    select full_name into v_name from drivers where id = p_driver;
    select full_name into v_me from profiles where id = auth.uid();
    insert into notifications (user_id, type, title, message, link, tone, dedupe_key)
    select p.id, 'recovery_opening', 'Check ' || coalesce(v_name, 'a driver') || '''s records',
      coalesce(v_me, 'Recovery') || ' opened ' || coalesce(v_name, 'a driver') || ': '
        || concat_ws(' and ',
             case when v_not_his > 0 then v_not_his || ' fine' || case when v_not_his = 1 then ' is' else 's are' end || ' not theirs' end,
             case when (p_data->'last_payment'->>'ok')::boolean = false then 'the last payment is not right' || coalesce(' (' || nullif(trim(p_data->'last_payment'->>'note'), '') || ')', '') end) || '.',
      '/recovery/drivers?driver=' || p_driver, 'warning', 'recovery-opening-' || p_driver || '-' || auth.uid() || '-' || to_char(now(), 'YYYYMMDDHH24MI')
    from profiles p where p.role = 'managing_director';
  end if;
end $$;
revoke all on function public.recovery_open_driver(date, uuid, jsonb) from public, anon;
grant execute on function public.recovery_open_driver(date, uuid, jsonb) to authenticated;
