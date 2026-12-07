-- Recovery: the driver money week by week (MD, 7 Dec 2026).
--
-- A week runs Sunday to Saturday. It is OPENED (every driver driving that
-- week is confirmed with their car, their daily rate - 45,000, 50,000,
-- 60,000... it depends on the car - and the balance they carry in from the
-- week before), payments are recorded during the week and spread over its
-- days at the driver's rate, and it is CLOSED on Saturday: what each driver
-- owes is carried into the next week. Old payment records stay as history.
--
-- A day not paid can carry a reason (car in the garage, didn't work...),
-- shown on that day; a reason can also mean the day isn't charged.
-- A payment says what it covers: this week's days, or the balance carried
-- in from before (with the date the driver promised to clear it).

create table if not exists public.recovery_weeks (
  week_start date primary key check (extract(isodow from week_start) = 7),  -- a Sunday
  status text not null default 'open' check (status in ('open', 'closed')),
  opened_by uuid references auth.users(id),
  opened_at timestamptz not null default now(),
  closed_by uuid references auth.users(id),
  closed_at timestamptz,
  note text,
  summary jsonb,              -- the numbers when closed
  reopened_by uuid references auth.users(id),
  reopened_at timestamptz,
  reopen_reason text
);

create table if not exists public.recovery_driver_weeks (
  id uuid primary key default gen_random_uuid(),
  week_start date not null references public.recovery_weeks(week_start) on delete cascade,
  driver_id uuid not null references public.drivers(id) on delete cascade,
  vehicle_id uuid references public.vehicles(id) on delete set null,
  plate text,                                    -- as on the week (cars change hands)
  daily_rate numeric not null check (daily_rate >= 0),
  carried numeric not null default 0,            -- owed from before (+) or credit (-)
  carried_promise date,                          -- when they promised to clear it
  carried_note text,
  joined_on date,                                -- started during the week
  left_on date,                                  -- stopped during the week
  left_reason text,
  closing_balance numeric,                       -- set when the week closes
  closing jsonb,                                 -- expected, paid, days... at close
  confirmed_by uuid references auth.users(id),
  confirmed_at timestamptz not null default now(),
  unique (week_start, driver_id)
);
create index if not exists recovery_driver_weeks_driver_idx on public.recovery_driver_weeks (driver_id, week_start desc);

-- A day's reason (garage, didn't work...). charged = the day is still owed.
create table if not exists public.recovery_day_notes (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete cascade,
  day date not null,
  kind text not null default 'other' check (kind in ('garage', 'off', 'sick', 'accident', 'police', 'counted', 'other')),
  reason text,
  charged boolean not null default false,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (driver_id, day)
);

-- What a payment covers.
alter table public.driver_deposits add column if not exists covers text not null default 'days'
  check (covers in ('days', 'balance'));

-- Who works Recovery.
create or replace function public.recovery_staff()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select is_managing_director() or coalesce(current_department_slug() = any (array['fleet', 'finance', 'it']), false);
$$;
grant execute on function public.recovery_staff() to authenticated;

alter table public.recovery_weeks enable row level security;
alter table public.recovery_driver_weeks enable row level security;
alter table public.recovery_day_notes enable row level security;
drop policy if exists recovery_weeks_read on public.recovery_weeks;
create policy recovery_weeks_read on public.recovery_weeks for select to authenticated using (true);
drop policy if exists recovery_driver_weeks_read on public.recovery_driver_weeks;
create policy recovery_driver_weeks_read on public.recovery_driver_weeks for select to authenticated using (recovery_staff());
drop policy if exists recovery_day_notes_read on public.recovery_day_notes;
create policy recovery_day_notes_read on public.recovery_day_notes for select to authenticated using (recovery_staff());

-- Is the week holding this day closed?
create or replace function public.recovery_week_closed(p_day date)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select p_day is not null and exists (
    select 1 from recovery_weeks where status = 'closed' and week_start = p_day - (extract(isodow from p_day)::int % 7));
$$;
grant execute on function public.recovery_week_closed(date) to authenticated;

-- Day reasons: recovery staff, while the week is open.
create or replace function public.recovery_set_day(p_driver uuid, p_day date, p_kind text, p_reason text, p_charged boolean)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not recovery_staff() then raise exception 'Only Recovery can do this'; end if;
  if recovery_week_closed(p_day) then raise exception 'That week is closed. The MD can reopen it.'; end if;
  if p_kind is null then
    delete from recovery_day_notes where driver_id = p_driver and day = p_day;
  else
    insert into recovery_day_notes (driver_id, day, kind, reason, charged, created_by)
    values (p_driver, p_day, p_kind, nullif(trim(p_reason), ''), coalesce(p_charged, false), auth.uid())
    on conflict (driver_id, day) do update set kind = excluded.kind, reason = excluded.reason, charged = excluded.charged, created_by = excluded.created_by, created_at = now();
  end if;
end $$;
revoke all on function public.recovery_set_day(uuid, date, text, text, boolean) from public, anon;
grant execute on function public.recovery_set_day(uuid, date, text, text, boolean) to authenticated;

-- Open a week: p_rows = [{driver_id, vehicle_id, plate, daily_rate, carried, carried_promise, carried_note, joined_on}]
-- p_days = [{driver_id, day, kind, reason, charged}] (e.g. a day already counted in the old sheet).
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
    insert into recovery_driver_weeks (week_start, driver_id, vehicle_id, plate, daily_rate, carried, carried_promise, carried_note, joined_on, confirmed_by)
    values (p_week, (r->>'driver_id')::uuid, nullif(r->>'vehicle_id', '')::uuid, nullif(r->>'plate', ''), (r->>'daily_rate')::numeric,
      coalesce((r->>'carried')::numeric, 0), nullif(r->>'carried_promise', '')::date, nullif(r->>'carried_note', ''), nullif(r->>'joined_on', '')::date, auth.uid());
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_days, '[]'::jsonb)) loop
    insert into recovery_day_notes (driver_id, day, kind, reason, charged, created_by)
    values ((r->>'driver_id')::uuid, (r->>'day')::date, r->>'kind', r->>'reason', coalesce((r->>'charged')::boolean, false), auth.uid())
    on conflict (driver_id, day) do nothing;
  end loop;
end $$;
revoke all on function public.recovery_open_week(date, jsonb, jsonb) from public, anon;
grant execute on function public.recovery_open_week(date, jsonb, jsonb) to authenticated;

-- During the week: add a driver who starts, change a driver's terms, or stop one.
create or replace function public.recovery_save_driver_week(p_week date, p_row jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not recovery_staff() then raise exception 'Only Recovery can do this'; end if;
  if not exists (select 1 from recovery_weeks where week_start = p_week and status = 'open') then raise exception 'This week is not open'; end if;
  insert into recovery_driver_weeks (week_start, driver_id, vehicle_id, plate, daily_rate, carried, carried_promise, carried_note, joined_on, left_on, left_reason, confirmed_by)
  values (p_week, (p_row->>'driver_id')::uuid, nullif(p_row->>'vehicle_id', '')::uuid, nullif(p_row->>'plate', ''), (p_row->>'daily_rate')::numeric,
    coalesce((p_row->>'carried')::numeric, 0), nullif(p_row->>'carried_promise', '')::date, nullif(p_row->>'carried_note', ''),
    nullif(p_row->>'joined_on', '')::date, nullif(p_row->>'left_on', '')::date, nullif(p_row->>'left_reason', ''), auth.uid())
  on conflict (week_start, driver_id) do update set
    vehicle_id = excluded.vehicle_id, plate = excluded.plate, daily_rate = excluded.daily_rate, carried = excluded.carried,
    carried_promise = excluded.carried_promise, carried_note = excluded.carried_note, joined_on = excluded.joined_on,
    left_on = excluded.left_on, left_reason = excluded.left_reason, confirmed_by = auth.uid(), confirmed_at = now();
end $$;
revoke all on function public.recovery_save_driver_week(date, jsonb) from public, anon;
grant execute on function public.recovery_save_driver_week(date, jsonb) to authenticated;

-- Close a week: p_rows = [{driver_id, closing_balance, closing}] computed by the app.
create or replace function public.recovery_close_week(p_week date, p_rows jsonb, p_summary jsonb, p_note text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare r jsonb;
begin
  if not recovery_staff() then raise exception 'Only Recovery can close a week'; end if;
  if not exists (select 1 from recovery_weeks where week_start = p_week and status = 'open') then raise exception 'This week is not open'; end if;
  if p_week + 6 > (now() at time zone 'Africa/Kigali')::date then raise exception 'A week can be closed from its Saturday on'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    update recovery_driver_weeks set closing_balance = (r->>'closing_balance')::numeric, closing = r->'closing'
    where week_start = p_week and driver_id = (r->>'driver_id')::uuid;
  end loop;
  update recovery_weeks set status = 'closed', closed_by = auth.uid(), closed_at = now(), note = p_note, summary = p_summary where week_start = p_week;
  -- The Saturday close page and the payment lock read week_closes.
  insert into week_closes (area, week_start, status, summary, note, closed_by, closed_at)
  values ('drivers', p_week, 'closed', p_summary, p_note, auth.uid(), now())
  on conflict (area, week_start) do update set status = 'closed', summary = excluded.summary, note = excluded.note, closed_by = excluded.closed_by, closed_at = excluded.closed_at, updated_at = now();
end $$;
revoke all on function public.recovery_close_week(date, jsonb, jsonb, text) from public, anon;
grant execute on function public.recovery_close_week(date, jsonb, jsonb, text) to authenticated;

create or replace function public.recovery_reopen_week(p_week date, p_reason text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not is_managing_director() then raise exception 'Only the MD can reopen a closed week'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Say why the week is reopened'; end if;
  if exists (select 1 from recovery_weeks where week_start > p_week) then raise exception 'A later week is already open: reopen that one first'; end if;
  update recovery_weeks set status = 'open', reopened_by = auth.uid(), reopened_at = now(), reopen_reason = p_reason where week_start = p_week and status = 'closed';
  if not found then raise exception 'This week is not closed'; end if;
  update week_closes set status = 'open', reopened_by = auth.uid(), reopened_at = now(), reopen_reason = p_reason, updated_at = now()
  where area = 'drivers' and week_start = p_week;
end $$;
revoke all on function public.recovery_reopen_week(date, text) from public, anon;
grant execute on function public.recovery_reopen_week(date, text) to authenticated;
