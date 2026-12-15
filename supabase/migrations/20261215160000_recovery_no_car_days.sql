-- Recovery: a driver without a car is not charged (MD, 15 Dec 2026).
-- In a week, the days a driver had no car in Kivu Daily get a "No car" day
-- note that is not charged, so the week page, closing the week and Mr. Kivu
-- all count them the same way. Recovery then decides: put them on a car,
-- on hold, stopped driving or end the contract.

alter table public.recovery_day_notes drop constraint if exists recovery_day_notes_kind_check;
alter table public.recovery_day_notes add constraint recovery_day_notes_kind_check
  check (kind = any (array['garage', 'battery', 'off', 'sick', 'accident', 'police', 'counted', 'other', 'no_car']));

create or replace function public.recovery_sync_no_car_days(p_week date)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'Africa/Kigali')::date;
  last_day date := least(p_week + 6, today);
  n integer := 0;
  k integer;
begin
  if not recovery_staff() then raise exception 'Only Recovery can do this'; end if;
  if not exists (select 1 from recovery_weeks where week_start = p_week and status = 'open') then return 0; end if;

  -- A driver back on a car: no "No car" days from the day the car was given.
  delete from recovery_day_notes n2
   using drivers d, driver_car_assignments a
   where n2.kind = 'no_car' and n2.day between p_week and p_week + 6
     and d.id = n2.driver_id and d.vehicle_id is not null
     and a.driver_id = d.id and a.vehicle_id = d.vehicle_id and a.to_date is null and n2.day >= a.from_date;

  -- Every day without a car, from the day after the last car ended (or the
  -- start of the week), up to today. A day that already has a note keeps it.
  with gone as (
    select r.driver_id,
           greatest(p_week, coalesce(r.joined_on, p_week),
                    coalesce((select max(a.to_date) + 1 from driver_car_assignments a where a.driver_id = r.driver_id and a.to_date is not null), p_week)) as from_day
      from recovery_driver_weeks r
      join drivers d on d.id = r.driver_id
     where r.week_start = p_week and r.left_on is null
       and d.vehicle_id is null and d.contract_status <> 'ended'
  )
  insert into recovery_day_notes (driver_id, day, kind, reason, charged, created_by)
  select g.driver_id, s::date, 'no_car', 'No car in Kivu Daily: not charged', false, auth.uid()
    from gone g, generate_series(g.from_day, last_day, interval '1 day') s
   where g.from_day <= last_day
  on conflict (driver_id, day) do nothing;
  get diagnostics k = row_count;
  n := n + k;
  return n;
end;
$$;

revoke all on function public.recovery_sync_no_car_days(date) from public, anon;
grant execute on function public.recovery_sync_no_car_days(date) to authenticated;
