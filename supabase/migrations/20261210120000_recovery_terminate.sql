-- Recovery: ending the contract of a driver who no longer works with us.
--
-- When the Recovery person opens a driver who has left, they confirm
-- nothing else: they record the date and the reason, and the contract ends
-- exactly as Fleet ends one (driver_contract_events 'ended', the driver off
-- the car, inactive). The driver stays in the open week as stopped from that
-- day, so whatever they still owe is still followed, and leaves My drivers.
-- The MD is told.

alter table public.recovery_openings add column if not exists terminated_on date;
alter table public.recovery_openings add column if not exists terminated_reason text;

-- p: {event_date, reason_key, reason, details, owes}
create or replace function public.recovery_terminate_driver(p_week date, p_driver uuid, p jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  d drivers;
  w recovery_driver_weeks;
  v_date date := (p->>'event_date')::date;
  v_reason text := nullif(trim(p->>'reason'), '');
  v_me text;
begin
  if not recovery_staff() then raise exception 'Only Recovery can do this'; end if;
  if v_date is null then raise exception 'Say when they stopped working'; end if;
  if v_date > (now() at time zone 'Africa/Kigali')::date then raise exception 'The date cannot be in the future'; end if;
  if v_reason is null then raise exception 'Say why'; end if;
  select * into d from drivers where id = p_driver for update;
  if not found then raise exception 'Driver not found'; end if;
  select * into w from recovery_driver_weeks where week_start = p_week and driver_id = p_driver;
  if not found then raise exception 'This driver is not in the week'; end if;

  if d.contract_status <> 'ended' then
    insert into driver_contract_events (driver_id, event_type, reason, reason_key, details, event_date, meta, created_by)
    values (d.id, 'ended', v_reason, nullif(p->>'reason_key', ''), nullif(trim(p->>'details'), ''), v_date,
      jsonb_build_object('vehicle_id', d.vehicle_id, 'shift', d.shift, 'start_date', d.start_date, 'from', 'recovery',
        'owed', nullif(p->>'owes', '')::numeric), auth.uid());
    update drivers set contract_status = 'ended', stage = 'inactive', vehicle_id = null, shift = null, updated_at = now() where id = d.id;
  end if;

  -- Stopped in the week from that day (before the week: not driving at all); the balance stays followed.
  update recovery_driver_weeks
  set left_on = greatest(v_date, p_week - 1), left_reason = 'Contract ended: ' || v_reason
  where id = w.id;

  insert into recovery_openings (driver_id, profile_id, week_start, vehicle_id, owes_before, owes_confirmed, carried_before, carried_after,
    note, terminated_on, terminated_reason)
  values (p_driver, auth.uid(), p_week, w.vehicle_id, coalesce(nullif(p->>'owes', '')::numeric, 0), coalesce(nullif(p->>'owes', '')::numeric, 0),
    w.carried, w.carried, nullif(trim(p->>'details'), ''), v_date, v_reason)
  on conflict (driver_id, profile_id) do update set week_start = excluded.week_start, opened_at = now(), owes_before = excluded.owes_before,
    owes_confirmed = excluded.owes_confirmed, carried_before = excluded.carried_before, carried_after = excluded.carried_after,
    note = excluded.note, terminated_on = excluded.terminated_on, terminated_reason = excluded.terminated_reason;

  select full_name into v_me from profiles where id = auth.uid();
  insert into notifications (user_id, type, title, message, link, tone, dedupe_key)
  select pr.id, 'recovery_terminated', d.full_name || '''s contract ended',
    coalesce(v_me, 'Recovery') || ' ended ' || d.full_name || '''s contract from ' || to_char(v_date, 'FMDD Mon') || ': ' || v_reason
      || case when coalesce(nullif(p->>'owes', '')::numeric, 0) > 0 then '. Still owes ' || to_char((p->>'owes')::numeric, 'FM999,999,999') || ' RWF.' else '.' end,
    '/recovery/drivers?driver=' || p_driver, 'warning', 'recovery-terminated-' || p_driver || '-' || pr.id
  from profiles pr where pr.role = 'managing_director'
  on conflict do nothing;
end $$;
revoke all on function public.recovery_terminate_driver(date, uuid, jsonb) from public, anon;
grant execute on function public.recovery_terminate_driver(date, uuid, jsonb) to authenticated;
