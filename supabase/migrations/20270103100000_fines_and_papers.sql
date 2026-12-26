/*
# Fines car by car, and the papers of cars and drivers (MD, 26 Dec 2026)

1. Every day every car gets an answer: no fine, the same fines, new or cleared
   ones, or "can't check" with the reason. Totals are counted, never typed.
   No picture is kept of a fine.
2. Car papers: yellow card, insurance, contrôle technique and RURA. A 2026 car
   needs no contrôle technique for two years. Old papers are kept.
3. Driver papers: the contract and the ending letter with their dates. One
   person adds the paper, the other one confirms it.
4. The fines tracker's score counts this work from 10 January 2027.
Undo: supabase/undo/fines_and_papers.sql
*/
begin;

-- ============================================================ 1. fines
create table if not exists public.fine_days (
  day date primary key,
  sent_at timestamptz, sent_by uuid references public.profiles(id) on delete set null, note text,
  busy boolean not null default false, busy_by uuid references public.profiles(id) on delete set null
);
create table if not exists public.car_fine_checks (
  id uuid primary key default gen_random_uuid(),
  day date not null default kigali_today(),
  vehicle_id uuid not null references public.vehicles(id) on delete cascade,
  result text not null check (result in ('none', 'same', 'changed', 'cant')),
  reason text, shown int not null default 0, new_count int not null default 0, cleared_count int not null default 0,
  detail jsonb not null default '{}',  -- what was written, kept even when the answer is changed later
  by_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  undone_at timestamptz, undone_by uuid references public.profiles(id) on delete set null,
  check (result <> 'cant' or nullif(trim(reason), '') is not null)
);
create unique index if not exists car_fine_checks_one on public.car_fine_checks (day, vehicle_id) where undone_at is null;
create index if not exists car_fine_checks_vehicle on public.car_fine_checks (vehicle_id, day desc);

alter table public.driver_fines
  add column if not exists fine_time time,
  add column if not exists cleared_on date,
  add column if not exists cleared_by uuid references public.profiles(id) on delete set null,
  add column if not exists found_check uuid references public.car_fine_checks(id) on delete set null,
  add column if not exists cleared_check uuid references public.car_fine_checks(id) on delete set null,
  add column if not exists drove_id uuid references public.drivers(id) on delete set null,
  add column if not exists needs_driver boolean not null default false,
  add column if not exists paid_by text check (paid_by in ('driver', 'company')),
  add column if not exists told_at timestamptz,
  add column if not exists driver_log jsonb not null default '[]';
create index if not exists driver_fines_open on public.driver_fines (vehicle_id) where cleared_on is null;

do $$
declare t text;
begin
  foreach t in array array['fine_days', 'car_fine_checks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists login_code_required on public.%I', t);
    execute format('create policy login_code_required on public.%I as restrictive for all to authenticated using ((select login_ok())) with check ((select login_ok()))', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select driver_money_viewer()))', t || '_read', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

-- A message to one person, written by the system.
create or replace function public.tell_person(p_to uuid, p_title text, p_note text, p_link text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if p_to is null or p_to is not distinct from auth.uid() then return; end if;
  insert into notification_events (rule_key, payload) values ('fleet_answer', jsonb_build_object('recipient_id', p_to, 'title', p_title, 'note', p_note, 'link', p_link));
end $$;
revoke all on function public.tell_person(uuid, text, text, text) from public, anon, authenticated;

create or replace function public.save_fine_check(p_vehicle uuid, p_result text, p_reason text default null, p_shown int default null, p_cleared uuid[] default '{}', p_new jsonb default '[]')
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare
  v_id uuid; v_plate text; v_open int; v_clear uuid[] := coalesce(p_cleared, '{}'); v_new jsonb := coalesce(p_new, '[]'); x jsonb;
  v_date date; v_time time; v_amount numeric; v_who text; v_driver uuid; v_company boolean; v_unknown boolean; v_big text := ''; v_list text := ''; v_name text; v_reason text;
begin
  if not (login_ok() and fines_staff()) then raise exception 'Only the person who follows the fines can do this'; end if;
  select plate_number into v_plate from vehicles where id = p_vehicle for update;
  if not found then raise exception 'Car not found'; end if;
  if exists (select 1 from car_fine_checks where vehicle_id = p_vehicle and day = kigali_today() and undone_at is null) then raise exception '% already has an answer today. Open it to change the answer', v_plate; end if;
  if jsonb_typeof(v_new) <> 'array' or jsonb_array_length(v_new) > 30 then raise exception 'Add at most 30 fines at a time'; end if;
  select count(*) into v_open from driver_fines where vehicle_id = p_vehicle and kind = 'fine' and cleared_on is null;
  if p_result = 'none' and v_open > 0 then raise exception 'This car still has % fine(s). Press Same or Cleared', v_open; end if;
  if p_result = 'same' and v_open = 0 then raise exception 'This car has no fine. Press No fine'; end if;
  if p_result = 'cant' and nullif(trim(p_reason), '') is null then raise exception 'Say why you cannot check it'; end if;
  if p_result <> 'changed' then v_clear := '{}'; v_new := '[]'; end if;
  if p_result = 'changed' then
    select coalesce(array_agg(distinct c), '{}') into v_clear from unnest(v_clear) c;
    if (select count(*) from driver_fines where id = any (v_clear) and vehicle_id = p_vehicle and kind = 'fine' and cleared_on is null) <> cardinality(v_clear) then raise exception 'One of these fines is already cleared. Reload the page'; end if;
    if cardinality(v_clear) = 0 and jsonb_array_length(v_new) = 0 then raise exception 'Nothing changed. Press Same'; end if;
    if p_shown is distinct from v_open - cardinality(v_clear) + jsonb_array_length(v_new) then raise exception 'The website shows % and the list has %', coalesce(p_shown, 0), v_open - cardinality(v_clear) + jsonb_array_length(v_new); end if;
  end if;

  insert into car_fine_checks (vehicle_id, result, reason, shown, new_count, cleared_count, detail, by_id)
  values (p_vehicle, p_result, nullif(trim(p_reason), ''), case when p_result = 'changed' then p_shown else v_open end, jsonb_array_length(v_new), cardinality(v_clear), jsonb_build_object('new', v_new, 'cleared', to_jsonb(v_clear)), auth.uid())
  returning id into v_id;

  perform set_config('kivu.recovery_opening', 'on', true);  -- gone from the website, even when Administration confirmed the fine before
  update driver_fines set cleared_on = kigali_today(), cleared_by = auth.uid(), cleared_check = v_id, updated_at = now() where id = any (v_clear);
  perform set_config('kivu.recovery_opening', '', true);
  update fine_alerts set outcome = 'paid', outcome_note = 'Gone from the website', closed_by = auth.uid(), closed_at = now() where fine_id = any (v_clear) and closed_at is null;

  for x in select * from jsonb_array_elements(v_new) loop
    v_date := nullif(x->>'date', '')::date; v_time := nullif(x->>'time', '')::time; v_amount := nullif(x->>'amount', '')::numeric; v_who := x->>'driver';
    v_reason := nullif(left(trim(x->>'reason'), 200), '');
    if v_date is null or v_date > kigali_today() or v_date < date '2020-01-01' then raise exception 'Check the date of the fine'; end if;
    if v_amount is null or v_amount <= 0 or v_amount > 10000000 then raise exception 'Check the amount of the fine'; end if;
    if nullif(v_who, '') is null then raise exception 'Choose who had the car'; end if;
    if exists (select 1 from driver_fines where vehicle_id = p_vehicle and kind = 'fine' and cleared_on is null and fine_date = v_date and amount = v_amount and fine_time is not distinct from v_time) then raise exception 'This fine is already on the car: same day, time and amount'; end if;
    v_unknown := v_who = 'unknown'; v_company := v_who in ('unknown', 'company');
    v_driver := case when v_company then null else v_who::uuid end;
    v_name := case when v_unknown then 'driver not known yet' when v_company then 'Kivu Ride pays' else (select trim(full_name) from drivers where id = v_driver) end;
    if v_name is null then raise exception 'Driver not found'; end if;
    -- The money of a driver who left is closed: the fine stays with Kivu Ride, with their name on it.
    insert into driver_fines (vehicle_id, driver_id, drove_id, charged_to, needs_driver, amount, fine_date, fine_time, reason, kind, created_by, found_check)
    values (p_vehicle, case when driver_money_closed(v_driver) then null else v_driver end, v_driver, case when v_company or driver_money_closed(v_driver) then 'company' else 'driver' end, v_unknown, v_amount, v_date, v_time, v_reason, 'fine', auth.uid(), v_id);
    v_list := v_list || case when v_list = '' then '' else '; ' end || to_char(v_amount, 'FM999,999,999') || ' RWF, ' || to_char(v_date, 'FMDD Mon') || ', ' || v_name;
    if v_amount > 100000 or (v_company and not v_unknown) or driver_money_closed(v_driver) then v_big := v_big || case when v_big = '' then '' else '; ' end || to_char(v_amount, 'FM999,999,999') || ' RWF, ' || v_name; end if;
  end loop;
  if v_list <> '' then perform fleet_tell('placide', 'New fine on ' || v_plate, v_list, 'fines'); end if;
  if v_big <> '' then perform fleet_tell('md', 'Fine to look at: ' || v_plate, v_big, 'fines'); end if;
  return v_id;
end $$;

-- Changing today's answer: the first one stays written, its fines are taken back.
create or replace function public.undo_fine_check(p_vehicle uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare c car_fine_checks;
begin
  if not (login_ok() and fines_staff()) then raise exception 'Only the person who follows the fines can do this'; end if;
  select * into c from car_fine_checks where vehicle_id = p_vehicle and day = kigali_today() and undone_at is null for update;
  if not found then raise exception 'This car has no answer today'; end if;
  if exists (select 1 from driver_fines f where f.found_check = c.id and ((f.charged_to = 'driver' and f.status = 'confirmed') or f.cleared_on is not null or exists (select 1 from driver_fine_payments p where p.fine_id = f.id))) then
    raise exception 'A fine you added is already confirmed or paid, so this answer stays. Ask Administration'; end if;
  if exists (select 1 from driver_fines f where f.cleared_check = c.id and f.paid_by is not null) then raise exception 'It is already written who paid the cleared fine, so this answer stays. Ask Administration'; end if;
  delete from driver_fines where found_check = c.id;
  update fine_alerts a set outcome = null, outcome_note = null, closed_by = null, closed_at = null from driver_fines f
    where f.id = a.fine_id and f.cleared_check = c.id and a.outcome_note = 'Gone from the website' and a.closed_at >= c.created_at;
  perform set_config('kivu.recovery_opening', 'on', true);
  update driver_fines set cleared_on = null, cleared_by = null, cleared_check = null, updated_at = now() where cleared_check = c.id;
  perform set_config('kivu.recovery_opening', '', true);
  update car_fine_checks set undone_at = now(), undone_by = auth.uid() where id = c.id;
  update fine_days set sent_at = null, sent_by = null where day = c.day;
end $$;

create or replace function public.send_fine_report(p_note text default null)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_left int;
begin
  if not (login_ok() and fines_staff()) then raise exception 'Only the person who follows the fines can do this'; end if;
  select count(*) into v_left from vehicles v where not exists (select 1 from car_fine_checks c where c.vehicle_id = v.id and c.day = kigali_today() and c.undone_at is null);
  if v_left > 0 then raise exception '% car(s) still need an answer', v_left; end if;
  if exists (select 1 from fine_days where day = kigali_today() and sent_at is not null) then raise exception 'Today''s report is already sent'; end if;
  insert into fine_days (day, sent_at, sent_by, note) values (kigali_today(), now(), auth.uid(), nullif(left(trim(p_note), 500), ''))
    on conflict (day) do update set sent_at = now(), sent_by = auth.uid(), note = excluded.note;
  insert into notification_events (rule_key, payload) values ('fine_report', jsonb_build_object('day', kigali_today(), 'actor_id', auth.uid()));
end $$;

-- Who had the car. The name written before stays in driver_log.
create or replace function public.set_fine_driver(p_fine uuid, p_driver uuid, p_company boolean default false)
returns void language plpgsql security definer set search_path to 'public' as $$
declare f driver_fines; v_company boolean; v_name text;
begin
  if not (login_ok() and fines_staff()) then raise exception 'Only the person who follows the fines can do this'; end if;
  select * into f from driver_fines where id = p_fine and kind = 'fine' for update;
  if not found then raise exception 'Fine not found'; end if;
  if (p_driver is null) <> coalesce(p_company, false) then raise exception 'Choose who had the car'; end if;
  if exists (select 1 from driver_fine_payments where fine_id = p_fine) then raise exception 'Money is already recorded on this fine. Ask Administration'; end if;
  if f.status = 'confirmed' and f.charged_to = 'driver' and not is_managing_director() then raise exception 'Administration confirmed this fine, so only Administration can change the driver'; end if;
  if p_driver is not null then select trim(full_name) into v_name from drivers where id = p_driver; if not found then raise exception 'Driver not found'; end if; end if;
  v_company := p_driver is null or driver_money_closed(p_driver);
  perform set_config('kivu.recovery_opening', 'on', true);
  update driver_fines set driver_id = case when v_company then null else p_driver end, drove_id = p_driver, charged_to = case when v_company then 'company' else 'driver' end, needs_driver = false,
    status = case when v_company or is_managing_director() then 'confirmed' else 'pending' end, confirmed_by = case when v_company or is_managing_director() then auth.uid() end, confirmed_at = case when v_company or is_managing_director() then now() end,
    told_at = now(), updated_at = now(),
    driver_log = driver_log || jsonb_build_object('from', coalesce(f.driver_id, f.drove_id), 'unknown', f.needs_driver, 'to', p_driver, 'by', auth.uid(), 'at', now())
  where id = p_fine;
  perform set_config('kivu.recovery_opening', '', true);
  delete from fine_alerts where fine_id = p_fine and closed_at is null;  -- it was about the other person
  if v_company then perform fleet_tell('md', 'Kivu Ride pays a fine: ' || coalesce((select plate_number from vehicles where id = f.vehicle_id), 'no car'), to_char(f.amount, 'FM999,999,999') || ' RWF' || coalesce(', the car was with ' || v_name || ', who has left', ''), 'fines'); end if;
end $$;

-- A cleared fine: did the driver pay it, or did Kivu Ride (then the driver still owes it)?
create or replace function public.settle_cleared_fine(p_fine uuid, p_by text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare f driver_fines; v_left numeric;
begin
  if not (login_ok() and fleet_money_staff()) then raise exception 'Only the person who collects the drivers'' money can do this'; end if;
  select * into f from driver_fines where id = p_fine for update;
  if not found or f.cleared_on is null or f.charged_to <> 'driver' then raise exception 'This is only for a cleared fine of a driver'; end if;
  if f.paid_by is not null then raise exception 'This is already written'; end if;
  if p_by is null or p_by not in ('driver', 'company') then raise exception 'Say who paid it'; end if;
  v_left := fine_left(p_fine);
  if p_by = 'driver' and v_left > 0 then insert into driver_fine_payments (fine_id, amount, paid_date, created_by) values (p_fine, v_left, kigali_today(), auth.uid()); end if;
  perform set_config('kivu.recovery_opening', 'on', true);
  update driver_fines set paid_by = p_by, updated_at = now() where id = p_fine;
  perform set_config('kivu.recovery_opening', '', true);
end $$;

create or replace function public.mark_busy_day(p_day date, p_busy boolean)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not (login_ok() and (is_managing_director() or is_cc_head())) then raise exception 'Only the head of the Call Center can do this'; end if;
  if p_day is null or p_day > kigali_today() or p_day < kigali_today() - 14 then raise exception 'Choose a day of the last two weeks'; end if;
  insert into fine_days (day, busy, busy_by) values (p_day, p_busy, auth.uid()) on conflict (day) do update set busy = p_busy, busy_by = auth.uid();
end $$;

-- An unpaid fine is late the day after the driver was told. Not once it is gone from the website.
do $$
declare v text := pg_get_functiondef('public.flag_unpaid_fines()'::regprocedure);
begin
  if position('fine_due_on(d.fine_date, d.created_at) < v_now::date' in v) = 0 then raise exception 'flag_unpaid_fines changed: check it'; end if;
  execute replace(v, 'fine_due_on(d.fine_date, d.created_at) < v_now::date', 'd.cleared_on is null and fine_due_on(d.fine_date, coalesce(d.told_at, d.created_at)) < v_now::date');
end $$;

-- ============================================================ 2 and 3. papers
create table if not exists public.car_paper_facts (
  vehicle_id uuid primary key references public.vehicles(id) on delete cascade,
  tax_number text check (tax_number ~ '^\d{9}$'),
  not_needed jsonb not null default '{}',  -- {"vehicle_rura_license": {"by": …, "at": …, "why": …}}
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);
alter table public.contract_documents
  add column if not exists effective_on date,   -- the contract starts, or the last day at work
  add column if not exists check_state text check (check_state in ('waiting', 'confirmed', 'returned')),
  add column if not exists checked_by uuid references public.profiles(id) on delete set null,
  add column if not exists checked_at timestamptz,
  add column if not exists check_note text;
alter table public.contract_documents drop constraint contract_documents_kind_check;
alter table public.contract_documents add constraint contract_documents_kind_check check (kind in ('driver_contract', 'driver_contract_amendment', 'driver_termination_letter', 'owner_management_agreement',
  'vehicle_inspection', 'vehicle_yellow_card', 'vehicle_insurance', 'vehicle_rura_license', 'vehicle_control'));

create or replace function public.papers_staff() returns boolean language sql stable security definer set search_path to 'public' as $$
  select can_edit_fleet() or holds_duty('fines_tracker') or holds_duty('car_recovery');
$$;
revoke all on function public.papers_staff() from public, anon;
grant execute on function public.papers_staff() to authenticated;

alter table public.car_paper_facts enable row level security;
drop policy if exists login_code_required on public.car_paper_facts;
create policy login_code_required on public.car_paper_facts as restrictive for all to authenticated using ((select login_ok())) with check ((select login_ok()));
create policy car_paper_facts_read on public.car_paper_facts for select to authenticated using ((select papers_staff()));
revoke all on public.car_paper_facts from anon, authenticated;
grant select on public.car_paper_facts to authenticated;

-- The files: only the papers of cars and drivers, never the owners' agreements.
create policy legal_docs_papers_read on storage.objects for select to authenticated
  using (bucket_id = 'legal-docs' and split_part(name, '/', 1) ~ '^(vehicle|driver)_' and (select login_ok()) and (select holds_duty('fines_tracker')));
create policy legal_docs_papers_add on storage.objects for insert to authenticated
  with check (bucket_id = 'legal-docs' and split_part(name, '/', 1) ~ '^(vehicle|driver)_' and (select login_ok()) and (select holds_duty('fines_tracker')));

-- A contract or an ending letter waits for a second person, whoever adds it and wherever.
create or replace function public.driver_paper_waits() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.kind in ('driver_contract', 'driver_termination_letter') then
    if is_managing_director() then new.check_state := 'confirmed'; new.checked_by := auth.uid(); new.checked_at := now();
    else new.check_state := 'waiting'; new.checked_by := null; new.checked_at := null; end if;
  end if;
  return new;
end $$;
revoke all on function public.driver_paper_waits() from public, anon, authenticated;
create trigger driver_paper_waits before insert on public.contract_documents for each row execute function public.driver_paper_waits();

/* A car of 2026 or later goes for its first contrôle technique two years after it was made. */
create or replace function public.control_needed(p_year int, p_brand_new boolean, p_on date) returns boolean language sql immutable as $$
  select case when p_year is null then not coalesce(p_brand_new, false) else p_year < 2026 or extract(year from p_on) >= p_year + 2 end;
$$;

-- Every paper that must exist, and the one we have, as it was on a day.
create or replace function public.paper_list(p_on date)
returns table (subject text, subject_id uuid, kind text, needed boolean, doc_id uuid, ends_on date) language sql stable security definer set search_path to 'public' as $$
  select 'car', v.id, k.kind, not (k.kind = 'vehicle_control' and not control_needed(v.year, v.brand_new, p_on)) and not coalesce(f.not_needed ? k.kind, false), d.id, d.expires_on
    from vehicles v cross join (values ('vehicle_yellow_card'), ('vehicle_insurance'), ('vehicle_control'), ('vehicle_rura_license')) k(kind)
    left join car_paper_facts f on f.vehicle_id = v.id
    left join lateral (select c.id, c.expires_on from contract_documents c where c.vehicle_id = v.id and c.kind = k.kind and (c.uploaded_at at time zone 'Africa/Kigali')::date <= p_on
                        order by coalesce(c.expires_on, c.document_date) desc, c.uploaded_at desc limit 1) d on true
  union all
  select 'driver', r.id, n.kind, true, d.id, null::date
    from drivers r cross join lateral (select case when r.contract_status = 'ended' then case when r.start_date is not null then 'driver_termination_letter' end when r.vehicle_id is not null then 'driver_contract' end as kind) n
    left join lateral (select c.id from contract_documents c where c.driver_id = r.id and c.kind = n.kind and c.check_state is distinct from 'returned' and (c.period_start is null or r.start_date is null or c.period_start = r.start_date)
                         and (c.uploaded_at at time zone 'Africa/Kigali')::date <= p_on order by c.document_date desc, c.uploaded_at desc limit 1) d on true
   where n.kind is not null;
$$;
revoke all on function public.paper_list(date) from public, anon, authenticated;

create or replace function public.save_car_facts(p_vehicle uuid, p jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_kind text := p->>'kind'; v_tax text := regexp_replace(coalesce(p->>'tax_number', ''), '\D', '', 'g'); v_year int := nullif(p->>'year', '')::int;
begin
  if not (login_ok() and papers_staff()) then raise exception 'You cannot change the car papers'; end if;
  if not exists (select 1 from vehicles where id = p_vehicle) then raise exception 'Car not found'; end if;
  insert into car_paper_facts (vehicle_id, updated_by) values (p_vehicle, auth.uid()) on conflict (vehicle_id) do update set updated_by = auth.uid(), updated_at = now();
  if p ? 'year' then
    if v_year is not null and (v_year < 1990 or v_year > extract(year from kigali_today()) + 1) then raise exception 'Check the year'; end if;
    update vehicles set year = v_year, updated_at = now() where id = p_vehicle;
  end if;
  if p ? 'tax_number' then
    if v_tax <> '' and length(v_tax) <> 9 then raise exception 'A tax number has 9 numbers'; end if;
    update car_paper_facts set tax_number = nullif(v_tax, '') where vehicle_id = p_vehicle;
  end if;
  if v_kind is not null then
    if v_kind not in ('vehicle_yellow_card', 'vehicle_insurance', 'vehicle_control', 'vehicle_rura_license') then raise exception 'Unknown paper'; end if;
    if (p->>'needed')::boolean then update car_paper_facts set not_needed = not_needed - v_kind where vehicle_id = p_vehicle;
    else
      if nullif(trim(p->>'why'), '') is null then raise exception 'Say why this car does not need it'; end if;
      update car_paper_facts set not_needed = not_needed || jsonb_build_object(v_kind, jsonb_build_object('by', auth.uid(), 'at', now(), 'why', left(trim(p->>'why'), 200))) where vehicle_id = p_vehicle;
    end if;
  end if;
end $$;

create or replace function public.add_paper(p jsonb)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare
  v_kind text := p->>'kind'; v_car uuid := nullif(p->>'vehicle', '')::uuid; v_driver uuid := nullif(p->>'driver', '')::uuid; v_path text := p->>'file_path';
  v_date date := nullif(p->>'document_date', '')::date; v_ends date := nullif(p->>'expires_on', '')::date; v_eff date := nullif(p->>'effective_on', '')::date;
  v_id uuid; v_start date; v_event uuid; v_ended boolean; v_seal boolean := coalesce((p->>'sealed')::boolean, false);
begin
  if not (login_ok() and papers_staff()) then raise exception 'You cannot add papers'; end if;
  if v_kind is null or v_kind not in ('vehicle_yellow_card', 'vehicle_insurance', 'vehicle_control', 'vehicle_rura_license', 'driver_contract', 'driver_termination_letter') then raise exception 'Unknown paper'; end if;
  if coalesce(v_path, '') not like v_kind || '/' || coalesce(v_car, v_driver)::text || '/%' or not exists (select 1 from storage.objects where bucket_id = 'legal-docs' and name = v_path) then raise exception 'Add the photo or PDF of the paper'; end if;
  if v_date > kigali_today() then raise exception 'The date on the paper is in the future'; end if;
  if v_kind like 'vehicle\_%' then
    if v_car is null or not exists (select 1 from vehicles where id = v_car) then raise exception 'Car not found'; end if;
    if v_kind <> 'vehicle_yellow_card' and v_ends is null then raise exception 'Type the last day written on the paper'; end if;
    insert into contract_documents (kind, vehicle_id, document_date, expires_on, signed, stamped, file_path, file_name, notes, uploaded_by)
    values (v_kind, v_car, coalesce(v_date, kigali_today()), v_ends, false, false, v_path, coalesce(nullif(p->>'file_name', ''), 'paper'), nullif(trim(p->>'notes'), ''), auth.uid()) returning id into v_id;
    update car_paper_facts set not_needed = not_needed - v_kind where vehicle_id = v_car;
    if v_kind = 'vehicle_rura_license' then update vehicles set rura_license_status = 'provided', rura_license_issued_date = coalesce(v_date, rura_license_issued_date), rura_license_expiry_date = v_ends, updated_at = now() where id = v_car; end if;
  else
    select start_date, contract_status = 'ended' into v_start, v_ended from drivers where id = v_driver;
    if not found then raise exception 'Driver not found'; end if;
    if v_date is null then raise exception 'Type the date written on the paper'; end if;
    if v_eff is null then raise exception '%', case when v_kind = 'driver_contract' then 'Type the day the contract starts' else 'Type the last day of work' end; end if;
    if v_kind = 'driver_contract' and not v_seal then raise exception 'The contract must be signed by both sides and stamped'; end if;
    if v_kind = 'driver_termination_letter' then
      if not v_ended then raise exception 'This driver still works with us in Kivu Daily. Ask Placide to end the contract first'; end if;
      if nullif(p->>'delivered_how', '') is null then raise exception 'Say how the driver got the letter'; end if;
      select id into v_event from driver_contract_events where driver_id = v_driver and event_type = 'ended' order by event_date desc, created_at desc limit 1;
    end if;
    insert into contract_documents (kind, driver_id, contract_event_id, period_start, document_date, effective_on, signed, stamped, delivered_how, file_path, file_name, notes, uploaded_by)
    values (v_kind, v_driver, v_event, v_start, v_date, v_eff, v_seal, v_seal, nullif(p->>'delivered_how', ''), v_path, coalesce(nullif(p->>'file_name', ''), 'paper'), nullif(trim(p->>'notes'), ''), auth.uid()) returning id into v_id;
  end if;
  return v_id;
end $$;

create or replace function public.check_paper(p_doc uuid, p_ok boolean, p_note text default null)
returns void language plpgsql security definer set search_path to 'public' as $$
declare d contract_documents; v_name text;
begin
  if not (login_ok() and (is_managing_director() or holds_duty('car_recovery') or holds_duty('fines_tracker'))) then raise exception 'You cannot confirm this paper'; end if;
  select * into d from contract_documents where id = p_doc for update;
  if not found or d.check_state is distinct from 'waiting' then raise exception 'This paper is not waiting any more'; end if;
  if d.uploaded_by = auth.uid() and not is_managing_director() then raise exception 'You added this paper, so someone else confirms it'; end if;
  if not coalesce(p_ok, false) and nullif(trim(p_note), '') is null then raise exception 'Say what is wrong'; end if;
  update contract_documents set check_state = case when p_ok then 'confirmed' else 'returned' end, checked_by = auth.uid(), checked_at = now(), check_note = nullif(left(trim(p_note), 300), '') where id = p_doc;
  if not p_ok then
    select trim(full_name) into v_name from drivers where id = d.driver_id;
    perform tell_person(coalesce(d.uploaded_by, (select profile_id from responsibilities where key = 'fines_tracker')), 'Paper to correct: ' || coalesce(v_name, 'a driver'), trim(p_note), 'driver_papers');
  end if;
end $$;

do $$
declare v text := pg_get_functiondef('public.add_vehicle_document(uuid, text, jsonb)'::regprocedure); w text;
begin
  w := replace(replace(v, '''vehicle_insurance'', ''vehicle_rura_license'') THEN RAISE EXCEPTION ''Unknown', '''vehicle_insurance'', ''vehicle_rura_license'', ''vehicle_control'') THEN RAISE EXCEPTION ''Unknown'),
               'IF p_kind IN (''vehicle_insurance'', ''vehicle_rura_license'') AND', 'IF p_kind IN (''vehicle_insurance'', ''vehicle_rura_license'', ''vehicle_control'') AND');
  if length(w) - length(v) <> 2 * length(', ''vehicle_control''') then raise exception 'add_vehicle_document changed: check it'; end if;
  execute w;
  v := pg_get_functiondef('public.car_papers()'::regprocedure);
  w := replace(v, ') x order by x.ends_on', '  union all
    select ''control'', max(c.expires_on), ''file'' from contract_documents c where c.vehicle_id = v.id and c.kind = ''vehicle_control'' having max(c.expires_on) is not null
  ) x order by x.ends_on');
  if w = v then raise exception 'car_papers changed: check it'; end if;
  execute w;
end $$;

-- ============================================================ what the pages read
create or replace function public.fine_shift_days(p_from date, p_to date)
returns table (day date) language sql stable security definer set search_path to 'public' as $$
  -- A night shift checks the cars in the morning it ends.
  select distinct x.d from call_center_shifts s join responsibilities r on r.key = 'fines_tracker' and r.profile_id = s.agent_id
    cross join lateral (select case when s.slot = 'night' then ((s.started_at at time zone 'Africa/Kigali') - interval '7 hours')::date + 1 else (s.started_at at time zone 'Africa/Kigali')::date end as d) x
   where x.d between p_from and p_to;
$$;
revoke all on function public.fine_shift_days(date, date) from public, anon, authenticated;

create or replace function public.fine_board()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_today date := kigali_today(); v_staff boolean := fines_staff();
begin
  if not (login_ok() and driver_money_viewer()) then raise exception 'You cannot see the fines'; end if;
  return jsonb_build_object('today', v_today, 'can_write', v_staff, 'can_settle', fleet_money_staff(),
    'sent_at', (select sent_at from fine_days where day = v_today),
    'cars', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'plate', v.plate_number, 'name', trim(concat_ws(' ', v.make, v.model)), 'color', v.color,
        'company', (select c.name from business_clients c where c.id = v.company_client_id), 'yellow', exists (select 1 from contract_documents d where d.vehicle_id = v.id and d.kind = 'vehicle_yellow_card'),
        'tax', case when v_staff then (select tax_number from car_paper_facts f where f.vehicle_id = v.id) end,
        'drivers', (select coalesce(jsonb_agg(jsonb_build_object('id', s.driver_id, 'from', s.from_date, 'to', s.to_date) order by s.from_date), '[]') from driver_car_assignments s where s.vehicle_id = v.id),
        'check', (select jsonb_build_object('result', k.result, 'reason', k.reason, 'new', k.new_count, 'cleared', k.cleared_count, 'at', k.created_at) from car_fine_checks k where k.vehicle_id = v.id and k.day = v_today and k.undone_at is null),
        'last', (select max(k.day) from car_fine_checks k where k.vehicle_id = v.id and k.day < v_today and k.undone_at is null and k.result <> 'cant')) order by v.plate_number), '[]') from vehicles v),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', trim(d.full_name), 'car', d.vehicle_id, 'left', d.contract_status = 'ended') order by trim(d.full_name)), '[]') from drivers d
                where d.vehicle_id is not null or exists (select 1 from driver_car_assignments s where s.driver_id = d.id)),
    'fines', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'car', f.vehicle_id, 'date', f.fine_date, 'time', to_char(f.fine_time, 'HH24:MI'), 'amount', f.amount, 'reason', f.reason, 'driver', f.driver_id, 'drove', f.drove_id,
        'company', f.charged_to = 'company', 'unknown', f.needs_driver, 'confirmed', f.status = 'confirmed' and f.charged_to = 'driver', 'cleared', f.cleared_on, 'paid_by', f.paid_by, 'left', fine_left(f.id)) order by f.fine_date, f.created_at), '[]')
      from driver_fines f where f.kind = 'fine' and f.vehicle_id is not null and (f.cleared_on is null or f.cleared_on > v_today - 90 or (f.paid_by is null and f.charged_to = 'driver' and fine_left(f.id) > 0))),
    'days', (select coalesce(jsonb_agg(jsonb_build_object('day', g.d, 'answered', k.n, 'cant', k.cant, 'new', k.nw, 'cleared', k.cl, 'sent_at', x.sent_at, 'busy', coalesce(x.busy, false), 'shift', exists (select 1 from fine_shift_days(g.d, g.d))) order by g.d desc), '[]')
      from (select (v_today - i) d from generate_series(1, 14) i) g left join fine_days x on x.day = g.d
      cross join lateral (select count(*) n, count(*) filter (where result = 'cant') cant, coalesce(sum(new_count), 0) nw, coalesce(sum(cleared_count), 0) cl from car_fine_checks c where c.day = g.d and c.undone_at is null) k
      where g.d >= (select min(day) from car_fine_checks)));
end $$;

create or replace function public.paper_board()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_today date := kigali_today();
begin
  if not (login_ok() and papers_staff()) then raise exception 'You cannot see these papers'; end if;
  return jsonb_build_object('today', v_today, 'can_check', is_managing_director() or holds_duty('car_recovery') or holds_duty('fines_tracker'),
    'cars', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'plate', v.plate_number, 'name', trim(concat_ws(' ', v.make, v.model)), 'year', v.year, 'tax', f.tax_number,
        'cells', (select jsonb_object_agg(l.kind, jsonb_build_object('needed', l.needed, 'why', f.not_needed->l.kind->>'why', 'known', case l.kind
            when 'vehicle_insurance' then (select max(pv.insurance_expiry) from platform_vehicles pv where pv.kivu_vehicle_id = v.id)
            when 'vehicle_rura_license' then case when v.rura_license_expiry_date > date '2020-01-01' then v.rura_license_expiry_date end end,
            'docs', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'date', c.document_date, 'ends', c.expires_on, 'path', c.file_path, 'file', c.file_name, 'by', p.full_name, 'at', c.uploaded_at) order by coalesce(c.expires_on, c.document_date) desc, c.uploaded_at desc), '[]')
                       from contract_documents c left join profiles p on p.id = c.uploaded_by where c.vehicle_id = v.id and c.kind = l.kind))) from paper_list(v_today) l where l.subject = 'car' and l.subject_id = v.id)) order by v.plate_number), '[]')
      from vehicles v left join car_paper_facts f on f.vehicle_id = v.id),
    'drivers', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', trim(d.full_name), 'car', (select plate_number from vehicles where id = d.vehicle_id), 'left', d.contract_status = 'ended', 'start', d.start_date,
        'ended', case when d.contract_status = 'ended' then (select max(e.event_date) from driver_contract_events e where e.driver_id = d.id and e.event_type = 'ended') end, 'needs', l.kind, 'have', l.doc_id is not null,
        'docs', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'date', c.document_date, 'effective', c.effective_on, 'period', c.period_start, 'path', c.file_path, 'file', c.file_name, 'by', p.full_name, 'mine', c.uploaded_by = auth.uid(), 'at', c.uploaded_at,
            'state', c.check_state, 'checked_by', q.full_name, 'note', c.check_note) order by c.document_date desc, c.uploaded_at desc), '[]')
          from contract_documents c left join profiles p on p.id = c.uploaded_by left join profiles q on q.id = c.checked_by where c.driver_id = d.id and c.kind in ('driver_contract', 'driver_termination_letter'))) order by d.contract_status = 'ended', l.doc_id is not null, trim(d.full_name)), '[]')
      from drivers d left join paper_list(v_today) l on l.subject = 'driver' and l.subject_id = d.id
      where d.vehicle_id is not null or d.start_date is not null or exists (select 1 from contract_documents c where c.driver_id = d.id)));
end $$;

-- One line for the homes.
create or replace function public.fines_papers_line()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_today date := kigali_today(); v jsonb;
begin
  if not (coalesce(auth.role(), '') = 'service_role' or (login_ok() and (papers_staff() or is_cc_head()))) then raise exception 'You cannot see this'; end if;
  select jsonb_build_object('cars', (select count(*) from vehicles), 'answered', count(*), 'new', coalesce(sum(new_count), 0), 'cleared', coalesce(sum(cleared_count), 0)) into v from car_fine_checks where day = v_today and undone_at is null;
  return v || jsonb_build_object('sent', exists (select 1 from fine_days where day = v_today and sent_at is not null),
    'open', (select count(*) from driver_fines where kind = 'fine' and vehicle_id is not null and cleared_on is null), 'open_total', (select coalesce(sum(amount), 0) from driver_fines where kind = 'fine' and vehicle_id is not null and cleared_on is null),
    'unknown', (select count(*) from driver_fines where needs_driver and cleared_on is null), 'unsettled', (select count(*) from driver_fines f where f.cleared_on is not null and f.paid_by is null and f.charged_to = 'driver' and fine_left(f.id) > 0),
    'on_file', (select count(*) from paper_list(v_today) where needed and doc_id is not null), 'needed', (select count(*) from paper_list(v_today) where needed),
    'ending', (select count(*) from paper_list(v_today) where needed and ends_on <= v_today + 30),
    'to_confirm', (select count(*) from contract_documents where check_state = 'waiting' and uploaded_by is distinct from auth.uid()),
    'returned', (select count(*) from contract_documents c where c.check_state = 'returned' and c.uploaded_by = auth.uid() and not exists (select 1 from contract_documents n where n.driver_id = c.driver_id and n.kind = c.kind and n.uploaded_at > c.uploaded_at)));
end $$;

create or replace function public.fine_day_facts(p_day date)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Only the system reads this'; end if;
  return jsonb_build_object('cars', (select count(*) from vehicles), 'shift', exists (select 1 from fine_shift_days(p_day, p_day)), 'started', (select min(day) from car_fine_checks) <= p_day,
    'busy', coalesce((select busy from fine_days where day = p_day), false), 'note', (select note from fine_days where day = p_day),
    'answered', (select count(*) from car_fine_checks where day = p_day and undone_at is null),
    'cant', (select coalesce(jsonb_agg(jsonb_build_object('plate', v.plate_number, 'why', c.reason) order by v.plate_number), '[]') from car_fine_checks c join vehicles v on v.id = c.vehicle_id where c.day = p_day and c.undone_at is null and c.result = 'cant'),
    'changed', (select coalesce(jsonb_agg(jsonb_build_object('plate', v.plate_number, 'amount', f.amount, 'date', f.fine_date, 'who', coalesce(trim(d.full_name), case when f.needs_driver then 'Not known yet' else 'Kivu Ride' end), 'new', coalesce(f.found_check = c.id, false)) order by coalesce(f.found_check = c.id, false) desc, v.plate_number), '[]')
       from car_fine_checks c join driver_fines f on f.found_check = c.id or f.cleared_check = c.id join vehicles v on v.id = c.vehicle_id left join drivers d on d.id = coalesce(f.driver_id, f.drove_id) where c.day = p_day and c.undone_at is null),
    'open', (select count(*) from driver_fines where kind = 'fine' and vehicle_id is not null and cleared_on is null), 'open_total', (select coalesce(sum(amount), 0) from driver_fines where kind = 'fine' and vehicle_id is not null and cleared_on is null));
end $$;

-- ============================================================ 4. the score
create table if not exists public.paper_plan (one boolean primary key default true check (one), from_day date not null, until_day date not null, base int not null, score_from date not null);
alter table public.paper_plan enable row level security;
drop policy if exists login_code_required on public.paper_plan;
create policy login_code_required on public.paper_plan as restrictive for all to authenticated using ((select login_ok())) with check ((select login_ok()));
revoke all on public.paper_plan from anon, authenticated;
insert into public.paper_plan (from_day, until_day, base, score_from) select kigali_today(), date '2027-02-07', count(*) filter (where needed and doc_id is not null), date '2027-01-10' from paper_list(kigali_today()) on conflict do nothing;

alter function public.cc_lines(uuid, date, date) rename to cc_lines_base;
create function public.cc_lines(p_agent uuid, p_from date, p_to date)
returns table (key text, label text, area text, max_points int, have numeric, total numeric, target numeric) language plpgsql stable security definer set search_path to 'public' as $$
#variable_conflict use_column
declare
  v_tracker boolean := p_agent is not null and p_agent = (select r.profile_id from responsibilities r where r.key = 'fines_tracker');
  s paper_plan; v_counts boolean; v_end date := least(p_to, kigali_today()); a numeric; b numeric; c numeric; n int;
begin
  if not v_tracker then return query select * from cc_lines_base(p_agent, p_from, p_to); return; end if;
  select * into s from paper_plan;
  v_counts := p_from >= s.score_from;
  return query select l.key, l.label, l.area, case when not v_counts then l.max_points when l.key in ('on_time', 'logged', 'promises') then 20 else 0 end, l.have, l.total, l.target from cc_lines_base(p_agent, p_from, p_to) l where l.area <> 'promises';
  select count(*) into n from vehicles where (created_at at time zone 'Africa/Kigali')::date <= p_to;
  select count(*) * n, coalesce(sum((select count(*) from car_fine_checks k where k.day = d.day and k.undone_at is null)), 0) into b, a
    from fine_shift_days(greatest(p_from, coalesce((select min(k.day) from car_fine_checks k), p_to + 1)), least(p_to, kigali_today() - 1)) d
   where not exists (select 1 from fine_days x where x.day = d.day and x.busy);
  return query select 'cars_checked'::text, 'Every car checked for fines'::text, 'duties'::text, case when v_counts then 20 else 0 end, least(a, b), b, 0.95;
  -- The papers fill up as planned until early February. After that a paper that ended counts as missing.
  if v_end >= s.from_day then
    select count(*) filter (where l.needed), count(*) filter (where l.needed and l.doc_id is not null and (v_end <= s.until_day or l.ends_on is null or l.ends_on >= v_end)) into b, a from paper_list(v_end) l;
    c := case when v_end >= s.until_day then b else ceil(least(b, s.base) + (b - least(b, s.base)) * (v_end - s.from_day)::numeric / (s.until_day - s.from_day)) end;
    return query select 'papers'::text, 'Papers of cars and drivers, against the plan'::text, 'duties'::text, case when v_counts then 20 else 0 end, least(a, c), nullif(c, 0), 0.95;
  end if;
  return query select l.key, l.label, l.area, case when v_counts then 20 else l.max_points end, l.have, l.total, l.target from cc_lines_base(p_agent, p_from, p_to) l where l.area = 'promises';
end $$;
revoke all on function public.cc_lines(uuid, date, date) from public, anon, authenticated;

-- ============================================================ who may call, and the alerts
do $$
declare f text;
begin
  foreach f in array array['save_fine_check(uuid, text, text, int, uuid[], jsonb)', 'undo_fine_check(uuid)', 'send_fine_report(text)', 'set_fine_driver(uuid, uuid, boolean)', 'settle_cleared_fine(uuid, text)', 'mark_busy_day(date, boolean)',
    'save_car_facts(uuid, jsonb)', 'add_paper(jsonb)', 'check_paper(uuid, boolean, text)', 'fine_board()', 'paper_board()', 'fines_papers_line()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated, service_role';
  end loop;
end $$;
revoke all on function public.fine_day_facts(date) from public, anon, authenticated;
grant execute on function public.fine_day_facts(date) to service_role;
revoke all on function public.control_needed(int, boolean, date) from public, anon;
grant execute on function public.control_needed(int, boolean, date) to authenticated, service_role;

insert into notification_rules (key, label, description, schedule_label, audience, phase, sort_order, area, in_app, email, delivery) values
  ('fine_report', 'Fines: the report of the day', 'Every car checked: new fines, cleared fines and what is still open.', 'When it is sent', array['md', 'resp:route_call_center', 'resp:car_recovery'], 4, 665, 'Fleet & operations', true, true, 'instant'),
  ('fine_check_missed', 'Fines: no car was checked', 'A day with a shift and no car checked at all.', 'Every day at 08:00, for the day before', array['md', 'resp:route_call_center'], 4, 666, 'Fleet & operations', true, true, 'instant'),
  ('papers_week', 'Papers: what ends in 30 days', 'Car papers that end soon or ended, and how many are still missing.', 'Every Monday at 08:30', array['md'], 4, 667, 'Fleet & operations', true, true, 'instant')
on conflict (key) do nothing;
update notification_rules set audience = array['resp:car_recovery', 'resp:fines_tracker'], label = 'Fleet: car papers that end soon', description = 'Insurance, contrôle technique and RURA: 30, 14 and 3 days before, and every Monday once ended.' where key = 'fleet_papers';
commit;
