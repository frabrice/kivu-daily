-- Recovery: the person in charge of it, their cars, and opening each driver
-- (MD, 9 Dec 2026).
--
-- The MD gives someone Recovery (their title can be Business Development):
-- an access grant 'recovery' plus the cars they follow. The drivers on those
-- cars are theirs. Before carrying on, they OPEN each driver once, talking
-- with the driver: they confirm what the driver owes now, the last payment
-- (date, amount, days it covers), when the next payment is due, and every
-- fine (amount and date). What they confirm becomes the driver's numbers from
-- then on (applied at once, with what it was before kept). Each new person
-- given the drivers opens them again.

-- 0. 'recovery' is an area the MD can give.
alter table public.access_grants drop constraint if exists access_grants_area_check;
alter table public.access_grants add constraint access_grants_area_check check (area = any (array['business', 'adjust_balances', 'recovery']));

-- 1. Who works Recovery: MD, Fleet, Finance, IT, and anyone the MD gave it to.
create or replace function public.recovery_staff()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select is_managing_director()
    or coalesce(current_department_slug() = any (array['fleet', 'finance', 'it']), false)
    or exists (select 1 from access_grants where profile_id = auth.uid() and area = 'recovery');
$$;

-- 2. Recovery records and reads driver payments and fines (Finance included:
--    it could see them but not record them). The money guard still makes a
--    non-MD entry "not confirmed" until the MD confirms it.
do $$
declare t text; c text;
begin
  foreach t in array array['driver_deposits', 'driver_fines', 'driver_fine_payments'] loop
    foreach c in array array['select', 'insert', 'update', 'delete'] loop
      execute format('drop policy if exists %I on public.%I', t || '_' || c, t);
    end loop;
    execute format('create policy %I on public.%I for select to authenticated using (recovery_staff())', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (recovery_staff())', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (recovery_staff()) with check (recovery_staff())', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (recovery_staff())', t || '_delete', t);
  end loop;
end $$;

-- 3. Cars given to a Recovery person. One person per car at a time.
create table if not exists public.recovery_assignments (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  assigned_by uuid references auth.users(id),
  assigned_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by uuid references auth.users(id)
);
create unique index if not exists recovery_assignments_one_per_car on public.recovery_assignments (vehicle_id) where ended_at is null;
alter table public.recovery_assignments enable row level security;
drop policy if exists recovery_assignments_read on public.recovery_assignments;
create policy recovery_assignments_read on public.recovery_assignments for select to authenticated using (recovery_staff());

-- The MD sets exactly which cars a person follows (and gives them Recovery).
create or replace function public.recovery_assign_cars(p_profile uuid, p_vehicles uuid[])
returns void language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  if not is_managing_director() then raise exception 'Only the MD gives cars to Recovery'; end if;
  p_vehicles := coalesce(p_vehicles, '{}');
  -- Cars this person no longer follows.
  update recovery_assignments set ended_at = now(), ended_by = auth.uid()
  where profile_id = p_profile and ended_at is null and not (vehicle_id = any (p_vehicles));
  -- Cars moving to this person from someone else.
  update recovery_assignments set ended_at = now(), ended_by = auth.uid()
  where ended_at is null and profile_id <> p_profile and vehicle_id = any (p_vehicles);
  insert into recovery_assignments (vehicle_id, profile_id, assigned_by)
  select v, p_profile, auth.uid() from unnest(p_vehicles) v
  where not exists (select 1 from recovery_assignments a where a.vehicle_id = v and a.profile_id = p_profile and a.ended_at is null);
  get diagnostics n = row_count;
  if cardinality(p_vehicles) > 0 then
    insert into access_grants (profile_id, area, granted_by)
    select p_profile, 'recovery', auth.uid()
    where not exists (select 1 from access_grants where profile_id = p_profile and area = 'recovery');
    if n > 0 then
      insert into notifications (user_id, type, title, message, link, tone, dedupe_key)
      values (p_profile, 'recovery_assigned', 'You have drivers to open',
        n || ' car' || case when n = 1 then '' else 's' end || ' given to you in Recovery. Open each driver with them: confirm what they owe, their last payment, their next one and their fines.',
        '/recovery/drivers', 'info', 'recovery-assigned-' || p_profile || '-' || to_char(now(), 'YYYYMMDDHH24MI'));
    end if;
  end if;
end $$;
revoke all on function public.recovery_assign_cars(uuid, uuid[]) from public, anon;
grant execute on function public.recovery_assign_cars(uuid, uuid[]) to authenticated;

-- 6. The driver money guard lets an opening correct a fine the MD had
--    confirmed (only inside recovery_open_driver, which records before/after).
CREATE OR REPLACE FUNCTION public.driver_money_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_md boolean := is_managing_director();
  r jsonb := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  v_driver uuid;
BEGIN
  IF auth.uid() IS NULL THEN RETURN COALESCE(NEW, OLD); END IF;
  IF coalesce(current_setting('kivu.fresh_start', true), '') = 'on' AND v_md THEN RETURN COALESCE(NEW, OLD); END IF;
  IF coalesce(current_setting('kivu.recovery_opening', true), '') = 'on' AND TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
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

-- 4. When the driver's next payment is due (confirmed with the driver).
alter table public.recovery_driver_weeks add column if not exists next_payment_on date;

-- 5. Opening a driver.
create table if not exists public.recovery_openings (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  week_start date not null references public.recovery_weeks(week_start),
  vehicle_id uuid references public.vehicles(id) on delete set null,
  opened_at timestamptz not null default now(),
  owes_before numeric not null,       -- what Kivu Daily said the driver owed
  owes_confirmed numeric not null,    -- what was confirmed with the driver
  carried_before numeric not null,
  carried_after numeric not null,
  last_payment jsonb,                 -- {date, amount, days, ok, note}
  next_payment_on date,
  fines jsonb not null default '[]',  -- [{id, amount, fine_date, reason, answer, new_amount}]
  new_fines jsonb not null default '[]',
  note text,
  unique (driver_id, profile_id)
);
alter table public.recovery_openings enable row level security;
drop policy if exists recovery_openings_read on public.recovery_openings;
create policy recovery_openings_read on public.recovery_openings for select to authenticated using (recovery_staff());

-- p_data: {owes_before, owes_confirmed, carried_after, last_payment, next_payment_on,
--          fines: [{id, answer: ok|paid|amount|not_his, new_amount}], new_fines: [{amount, fine_date, reason}], note}
create or replace function public.recovery_open_driver(p_week date, p_driver uuid, p_data jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  w recovery_driver_weeks;
  f jsonb; fine driver_fines; v_left numeric;
  v_name text; v_me text; v_not_his int := 0;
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
    last_payment, next_payment_on, fines, new_fines, note)
  values (p_driver, auth.uid(), p_week, w.vehicle_id, (p_data->>'owes_before')::numeric, (p_data->>'owes_confirmed')::numeric, w.carried,
    (p_data->>'carried_after')::numeric, p_data->'last_payment', (p_data->>'next_payment_on')::date, coalesce(p_data->'fines', '[]'),
    coalesce(p_data->'new_fines', '[]'), nullif(trim(p_data->>'note'), ''))
  on conflict (driver_id, profile_id) do update set week_start = excluded.week_start, vehicle_id = excluded.vehicle_id, opened_at = now(),
    owes_before = excluded.owes_before, owes_confirmed = excluded.owes_confirmed, carried_before = excluded.carried_before,
    carried_after = excluded.carried_after, last_payment = excluded.last_payment, next_payment_on = excluded.next_payment_on,
    fines = excluded.fines, new_fines = excluded.new_fines, note = excluded.note;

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
