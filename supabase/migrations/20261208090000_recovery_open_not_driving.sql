-- Recovery: opening a week keeps drivers who aren't driving but still owe
-- (MD, 8 Dec 2026). Their row carries the balance with left_on set to the day
-- before the week, so no day of the week is charged and Recovery keeps
-- following the money up.

create or replace function public.recovery_open_week(p_week date, p_rows jsonb, p_days jsonb default '[]'::jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare r jsonb;
begin
  if not recovery_staff() then raise exception 'Only Recovery can open a week'; end if;
  if extract(isodow from p_week) <> 7 then raise exception 'A week starts on a Sunday'; end if;
  if exists (select 1 from recovery_weeks where week_start = p_week) then raise exception 'This week is already open'; end if;
  if exists (select 1 from recovery_weeks where week_start < p_week and status = 'open') then
    raise exception 'Close the week before first';
  end if;
  insert into recovery_weeks (week_start, opened_by) values (p_week, auth.uid());
  for r in select * from jsonb_array_elements(p_rows) loop
    insert into recovery_driver_weeks (week_start, driver_id, vehicle_id, plate, daily_rate, carried, carried_promise, carried_note, joined_on, left_on, left_reason, confirmed_by)
    values (p_week, (r->>'driver_id')::uuid, nullif(r->>'vehicle_id', '')::uuid, nullif(r->>'plate', ''), (r->>'daily_rate')::numeric,
      coalesce((r->>'carried')::numeric, 0), nullif(r->>'carried_promise', '')::date, nullif(r->>'carried_note', ''), nullif(r->>'joined_on', '')::date,
      nullif(r->>'left_on', '')::date, nullif(r->>'left_reason', ''), auth.uid());
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_days, '[]'::jsonb)) loop
    insert into recovery_day_notes (driver_id, day, kind, reason, charged, created_by)
    values ((r->>'driver_id')::uuid, (r->>'day')::date, r->>'kind', r->>'reason', coalesce((r->>'charged')::boolean, false), auth.uid())
    on conflict (driver_id, day) do nothing;
  end loop;
end $$;
revoke all on function public.recovery_open_week(date, jsonb, jsonb) from public, anon;
grant execute on function public.recovery_open_week(date, jsonb, jsonb) to authenticated;
