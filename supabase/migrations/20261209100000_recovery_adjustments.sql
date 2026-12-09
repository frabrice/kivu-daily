-- Recovery: adjusting a driver's week, approved by the MD (MD, 9 Dec 2026).
--
-- Finance (Rodrigue) and the Recovery team can ask to change a driver's
-- numbers in the open week: the balance carried in, the daily rate, or an
-- adjustment (+ an extra charge, - a discount). The request is recorded with
-- its reason and what the numbers were; nothing changes in the week until
-- the MD approves it. The MD's own adjustments apply at once (still recorded).

alter table public.recovery_driver_weeks add column if not exists adjustment numeric not null default 0;

create table if not exists public.recovery_adjustments (
  id uuid primary key default gen_random_uuid(),
  week_start date not null references public.recovery_weeks(week_start) on delete cascade,
  driver_id uuid not null references public.drivers(id) on delete cascade,
  changes jsonb not null,          -- {carried?, daily_rate?, adjustment?}: the new values
  before jsonb not null,           -- the same fields as they were when asked
  reason text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by uuid references auth.users(id),
  requested_at timestamptz not null default now(),
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  decision_note text
);
create index if not exists recovery_adjustments_week_idx on public.recovery_adjustments (week_start, status);
-- One request waiting per driver and week.
create unique index if not exists recovery_adjustments_one_pending on public.recovery_adjustments (week_start, driver_id) where status = 'pending';

alter table public.recovery_adjustments enable row level security;
drop policy if exists recovery_adjustments_read on public.recovery_adjustments;
create policy recovery_adjustments_read on public.recovery_adjustments for select to authenticated using (recovery_staff());

-- Put the approved numbers into the week.
create or replace function public.recovery_apply_adjustment(p_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare a recovery_adjustments;
begin
  select * into a from recovery_adjustments where id = p_id;
  update recovery_driver_weeks set
    carried = coalesce((a.changes->>'carried')::numeric, carried),
    daily_rate = coalesce((a.changes->>'daily_rate')::numeric, daily_rate),
    adjustment = coalesce((a.changes->>'adjustment')::numeric, adjustment)
  where week_start = a.week_start and driver_id = a.driver_id;
end $$;
revoke all on function public.recovery_apply_adjustment(uuid) from public, anon, authenticated;

create or replace function public.recovery_request_adjustment(p_week date, p_driver uuid, p_changes jsonb, p_reason text)
returns text language plpgsql security definer set search_path to 'public' as $$
declare
  w recovery_driver_weeks;
  v_changes jsonb := '{}'::jsonb;
  v_id uuid;
  v_name text;
  k text;
begin
  if not recovery_staff() then raise exception 'Only Finance and Recovery can adjust a week'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Say why the numbers change'; end if;
  if not exists (select 1 from recovery_weeks where week_start = p_week and status = 'open') then raise exception 'This week is not open'; end if;
  select * into w from recovery_driver_weeks where week_start = p_week and driver_id = p_driver;
  if not found then raise exception 'This driver is not in the week'; end if;
  -- Keep only the numbers that really change.
  foreach k in array array['carried', 'daily_rate', 'adjustment'] loop
    if p_changes ? k and (p_changes->>k) is not null and (p_changes->>k)::numeric is distinct from (to_jsonb(w)->>k)::numeric then
      v_changes := v_changes || jsonb_build_object(k, (p_changes->>k)::numeric);
    end if;
  end loop;
  if v_changes = '{}'::jsonb then raise exception 'Nothing changes'; end if;
  if (v_changes->>'daily_rate')::numeric < 0 then raise exception 'A daily rate can''t be below 0'; end if;
  if exists (select 1 from recovery_adjustments where week_start = p_week and driver_id = p_driver and status = 'pending') then
    raise exception 'An adjustment for this driver is already waiting for the MD';
  end if;

  insert into recovery_adjustments (week_start, driver_id, changes, before, reason, requested_by)
  values (p_week, p_driver, v_changes,
    jsonb_build_object('carried', w.carried, 'daily_rate', w.daily_rate, 'adjustment', w.adjustment), trim(p_reason), auth.uid())
  returning id into v_id;

  if is_managing_director() then
    update recovery_adjustments set status = 'approved', decided_by = auth.uid(), decided_at = now() where id = v_id;
    perform recovery_apply_adjustment(v_id);
    return 'approved';
  end if;

  select full_name into v_name from drivers where id = p_driver;
  insert into notifications (user_id, type, title, message, link, tone, dedupe_key)
  select p.id, 'recovery_adjustment', 'An adjustment waits for you',
    coalesce((select full_name from profiles where id = auth.uid()), 'Someone') || ' asks to adjust ' || coalesce(v_name, 'a driver') || '''s week: ' || trim(p_reason),
    '/recovery?week=' || p_week || '&driver=' || p_driver, 'warning', 'recovery-adjustment-' || v_id
  from profiles p where p.role = 'managing_director';
  return 'pending';
end $$;
revoke all on function public.recovery_request_adjustment(date, uuid, jsonb, text) from public, anon;
grant execute on function public.recovery_request_adjustment(date, uuid, jsonb, text) to authenticated;

create or replace function public.recovery_decide_adjustment(p_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path to 'public' as $$
declare a recovery_adjustments; v_name text;
begin
  if not is_managing_director() then raise exception 'Only the MD approves an adjustment'; end if;
  select * into a from recovery_adjustments where id = p_id;
  if not found or a.status <> 'pending' then raise exception 'This adjustment was already decided'; end if;
  if p_approve and not exists (select 1 from recovery_weeks where week_start = a.week_start and status = 'open') then
    raise exception 'That week is closed. Reopen it first.';
  end if;
  update recovery_adjustments set status = case when p_approve then 'approved' else 'rejected' end,
    decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(p_note), '') where id = p_id;
  if p_approve then perform recovery_apply_adjustment(p_id); end if;
  select full_name into v_name from drivers where id = a.driver_id;
  if a.requested_by is not null then
    insert into notifications (user_id, type, title, message, link, tone, dedupe_key)
    values (a.requested_by, 'recovery_adjustment',
      case when p_approve then 'Adjustment approved' else 'Adjustment not approved' end,
      'Your adjustment of ' || coalesce(v_name, 'a driver') || '''s week was ' || case when p_approve then 'approved' else 'not approved' end
        || coalesce(': ' || nullif(trim(p_note), ''), '.'),
      '/recovery?week=' || a.week_start || '&driver=' || a.driver_id, case when p_approve then 'good' else 'warning' end,
      'recovery-adjustment-decided-' || p_id);
  end if;
end $$;
revoke all on function public.recovery_decide_adjustment(uuid, boolean, text) from public, anon;
grant execute on function public.recovery_decide_adjustment(uuid, boolean, text) to authenticated;
