-- Call Center: every driver under management who has a car, with the car,
-- when they started and their status. No money: no deposits, balances,
-- rates, fines or collateral. The drivers and vehicles tables stay closed to
-- the Call Center; this function hands out only these fields.
-- (MD, 15 Dec 2026: only drivers with a car assigned are listed.)

create or replace function public.call_center_our_drivers()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'Africa/Kigali')::date;
begin
  if not (login_ok() and (is_managing_director() or current_department_slug() in ('call_center', 'fleet', 'finance', 'it'))) then
    raise exception 'Only the Call Center, Fleet, Finance, IT and Administration can see this list.';
  end if;

  return coalesce((
    select jsonb_agg(x order by x->>'name')
    from (
      select jsonb_build_object(
        'id', d.id,
        'name', d.full_name,
        'phone', d.phone,
        'phone_alt', d.phone_alt,
        'gender', d.gender,
        'started', d.start_date,
        'plate', v.plate_number,
        'make', v.make,
        'model', v.model,
        'color', v.color,
        'year', v.year,
        -- On hold: an approved pause that covers today.
        'on_hold', exists (
          select 1 from driver_pauses p
           where p.driver_id = d.id and p.approval_status = 'approved'
             and p.start_date <= today and (p.end_date is null or p.end_date >= today)),
        -- Not cleared to drive right now (no amount given).
        'not_cleared', exists (
          select 1 from driver_shift_roster r
           where r.driver_id = d.id and r.blocked is not null
             and r.starts_at <= now() and now() < r.ends_at),
        'app_ids', coalesce((
          select jsonb_agg(distinct s.platform_driver_id)
            from platform_driver_status s where s.kivu_driver_id = d.id), '[]'::jsonb)
      ) x
      from drivers d
      join vehicles v on v.id = d.vehicle_id
      where d.contract_status <> 'ended'
    ) t
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.call_center_our_drivers() from public, anon;
grant execute on function public.call_center_our_drivers() to authenticated;
