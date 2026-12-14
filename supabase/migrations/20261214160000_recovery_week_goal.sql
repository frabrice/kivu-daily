-- Recovery: each week starts with a goal (MD, 14 Dec 2026). When a week is
-- opened, the cars confirmed for it and the daily amount tied to each car
-- give the money the week should bring in: every driving car's rate for
-- each day of the week it works (from the day it joins, to the day it
-- stops; days already excused at opening are left out). At closing the
-- money collected is compared with it, and week with week.

alter table public.recovery_weeks
  add column if not exists goal numeric,
  add column if not exists goal_cars integer;

-- What the week's cars pay for the week, as they stand now.
create or replace function public.recovery_goal_of(p_week date)
returns table (goal numeric, cars integer) language sql stable security definer set search_path to 'public' as $$
  select coalesce(sum(r.daily_rate * (
      select count(*) from generate_series(p_week, p_week + 6, interval '1 day') d
      where (r.joined_on is null or d::date >= r.joined_on) and (r.left_on is null or d::date <= r.left_on)
        and not exists (select 1 from recovery_day_notes n where n.driver_id = r.driver_id and n.day = d::date and not n.charged))), 0),
    count(*) filter (where r.left_on is null or r.left_on >= p_week)::integer
  from recovery_driver_weeks r where r.week_start = p_week;
$$;
revoke all on function public.recovery_goal_of(date) from public, anon;
grant execute on function public.recovery_goal_of(date) to authenticated;

-- Weeks already opened: their goal from the cars as they stand today.
update recovery_weeks w set goal = g.goal, goal_cars = g.cars
from recovery_weeks x cross join lateral public.recovery_goal_of(x.week_start) g
where w.week_start = x.week_start and w.goal is null;

-- Opening a week sets its goal.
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
  -- The week's goal, fixed now: what the cars pay for the week.
  update recovery_weeks w set goal = g.goal, goal_cars = g.cars from public.recovery_goal_of(p_week) g where w.week_start = p_week;
end $$;
revoke all on function public.recovery_open_week(date, jsonb, jsonb) from public, anon;
grant execute on function public.recovery_open_week(date, jsonb, jsonb) to authenticated;

-- ------------------------------------------------------------------
-- Cars working for a company (CEVR) count too (MD, 14 Dec 2026). They don't
-- pay a daily amount: the company is billed the fares of the trips put on it,
-- less the discount it gets. What a week earns from them is that bill; what
-- a week expects from them is the average of the four weeks before.

alter table public.business_clients add column if not exists fare_discount_pct numeric not null default 0
  check (fare_discount_pct >= 0 and fare_discount_pct < 100);
update public.business_clients set fare_discount_pct = 10 where id = 'f9ad4ed9-920a-4b2a-9e0f-f37b6e646ab0' and fare_discount_pct = 0;  -- CEVR: −10% on the fares

alter table public.recovery_weeks
  add column if not exists company_goal numeric,
  add column if not exists company_cars integer;

-- Each company with cars, and what its trips of one week come to.
create or replace function public.recovery_company_week(p_week date)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select case when not (recovery_staff() or fleet_staff() or auth.uid() is null) then '[]'::jsonb else coalesce(jsonb_agg(jsonb_build_object(
    'client_id', c.id, 'client', c.name, 'discount_pct', c.fare_discount_pct,
    'cars', (select count(*) from vehicles v where v.company_client_id = c.id),
    'trips', coalesce(t.n, 0), 'fares', coalesce(t.fares, 0),
    'earned', round(coalesce(t.fares, 0) * (1 - c.fare_discount_pct / 100))
  ) order by c.name), '[]'::jsonb) end
  from business_clients c
  left join lateral (
    select count(*) n, sum(pt.total_fare) fares
    from business_client_trips b join platform_trips pt on pt.id = b.trip_id
    where b.client_id = c.id and coalesce(b.status, '') <> 'rejected'
      and (coalesce(pt.completed_at, pt.requested_at) at time zone 'Africa/Kigali')::date between p_week and p_week + 6
  ) t on true
  where c.fleet_term is not null and (exists (select 1 from vehicles v where v.company_client_id = c.id) or coalesce(t.n, 0) > 0);
$$;
revoke all on function public.recovery_company_week(date) from public, anon;
grant execute on function public.recovery_company_week(date) to authenticated;

-- What a week expects from the company cars: the average of the four weeks before.
create or replace function public.recovery_company_goal_of(p_week date)
returns table (goal numeric, cars integer) language sql stable security definer set search_path to 'public' as $$
  select round(coalesce(avg(w.earned), 0)),
    (select count(*)::integer from vehicles v join business_clients c on c.id = v.company_client_id where c.fleet_term is not null)
  from (
    select (select coalesce(sum((x->>'earned')::numeric), 0) from jsonb_array_elements(public.recovery_company_week(p_week - 7 * i)) x) earned
    from generate_series(1, 4) i
  ) w;
$$;
revoke all on function public.recovery_company_goal_of(date) from public, anon;
grant execute on function public.recovery_company_goal_of(date) to authenticated;

update recovery_weeks w set company_goal = g.goal, company_cars = g.cars
from recovery_weeks x cross join lateral public.recovery_company_goal_of(x.week_start) g
where w.week_start = x.week_start and w.company_goal is null;

-- Opening a week sets the company cars' goal too.
create or replace function public.recovery_set_company_goal() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.company_goal is null then
    select g.goal, g.cars into new.company_goal, new.company_cars from public.recovery_company_goal_of(new.week_start) g;
  end if;
  return new;
end $$;
drop trigger if exists recovery_weeks_company_goal on public.recovery_weeks;
create trigger recovery_weeks_company_goal before insert on public.recovery_weeks for each row execute function public.recovery_set_company_goal();

-- Weeks already closed: what the company cars billed, into their saved numbers.
update recovery_weeks w set summary = coalesce(w.summary, '{}'::jsonb) || jsonb_build_object('company_goal', w.company_goal,
  'company_earned', (select coalesce(sum((x->>'earned')::numeric), 0) from jsonb_array_elements(public.recovery_company_week(w.week_start)) x))
where w.status = 'closed';
