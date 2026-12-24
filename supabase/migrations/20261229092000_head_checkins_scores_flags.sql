/*
# The Call Center head's powers, meetings, scores and driver flags (MD, 24 Dec 2026)

- The head gives tasks to the agents, sees and checks them.
- Meetings with a form: MD and head (daily, weekly, monthly), and MD, head and
  one agent. The numbers come from the records; the person responsible (the
  head, or the agent when an agent is there) writes the explanations. Every
  promise becomes a task and comes back at the next meeting.
- A private one-on-one each month, MD and agent only. The head sees nothing of
  it: no row, no promise, no task, and it is not in the scores.
- A score of 100 a week, counted from the records. Nobody types it in.
- Drivers: half of the daily deposit must come from app trips. Agent asks,
  driver success helps, the head checks, Placide decides. The rule starts on
  the day Administration sets.
Needs 20261229090000 (holds_duty, rota) and 20261229091000.
*/

-- ============================================================ 1. who is whose
create or replace function public.is_cc_head() returns boolean
language sql stable security definer set search_path to 'public' as $$ select holds_duty('route_call_center'); $$;

-- The head's agents: active, same department, not the head. Empty for anyone else.
create or replace function public.my_agents() returns uuid[]
language sql stable security definer set search_path to 'public' as $$
  select case when holds_duty('route_call_center') then coalesce((
    select array_agg(p.id) from profiles p join departments d on d.id = p.department_id
    where d.slug = 'call_center' and p.is_active and p.id <> auth.uid()), '{}') else '{}'::uuid[] end;
$$;
create or replace function public.is_cc_agent(p uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from profiles x join departments d on d.id = x.department_id where x.id = p and d.slug = 'call_center' and x.is_active);
$$;
revoke all on function public.is_cc_head(), public.my_agents(), public.is_cc_agent(uuid) from public, anon;
grant execute on function public.is_cc_head(), public.my_agents(), public.is_cc_agent(uuid) to authenticated;

-- Tasks: added beside the existing rules, for the head's agents only.
drop policy if exists tasks_head_select on public.tasks;
create policy tasks_head_select on public.tasks for select to authenticated using (user_id = any ((select my_agents())::uuid[]));
drop policy if exists tasks_head_insert on public.tasks;
create policy tasks_head_insert on public.tasks for insert to authenticated with check (user_id = any ((select my_agents())::uuid[]) and assigned_by = (select auth.uid()));
drop policy if exists tasks_head_update on public.tasks;
create policy tasks_head_update on public.tasks for update to authenticated using (user_id = any ((select my_agents())::uuid[])) with check (user_id = any ((select my_agents())::uuid[]));
drop policy if exists tasks_head_delete on public.tasks;
create policy tasks_head_delete on public.tasks for delete to authenticated using (user_id = any ((select my_agents())::uuid[]) and assigned_by = (select auth.uid()));

-- ============================================================ 2. tables
create table if not exists public.cc_settings (
  id int primary key default 1 check (id = 1),
  score_from date not null,             -- scores before this day are for learning
  app_money_from date,                  -- empty until Administration starts the rule
  app_money_percent int not null default 50 check (app_money_percent between 1 and 100)
);
insert into public.cc_settings (id, score_from) values (1, (now() at time zone 'Africa/Kigali')::date + 14) on conflict do nothing;

alter table public.call_center_rota_weeks add column if not exists published_at timestamptz;
create or replace function public.cc_rota_published() returns trigger language plpgsql set search_path to 'public' as $$
begin
  if new.version > 0 and new.published_at is null then new.published_at := now(); end if;
  return new;
end $$;
drop trigger if exists cc_rota_published on public.call_center_rota_weeks;
create trigger cc_rota_published before insert or update on public.call_center_rota_weeks for each row execute function public.cc_rota_published();

create table if not exists public.check_ins (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('daily', 'agent', 'weekly', 'monthly', 'private')),
  day date not null default (now() at time zone 'Africa/Kigali')::date,
  lead_id uuid not null references public.profiles(id) on delete cascade,
  agent_id uuid references public.profiles(id) on delete cascade,
  recorder_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'done')),
  numbers jsonb not null default '[]',
  answers jsonb not null default '{}',
  md_note text check (length(md_note) <= 4000),
  started_by uuid references public.profiles(id) on delete set null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  finished_by uuid references public.profiles(id) on delete set null,
  check ((kind in ('agent', 'private')) = (agent_id is not null))
);
create unique index if not exists check_ins_once on public.check_ins (day, kind, lead_id, coalesce(agent_id, lead_id));
create index if not exists check_ins_agent_idx on public.check_ins (agent_id, day desc);
create index if not exists check_ins_lead_idx on public.check_ins (lead_id, day desc);

create table if not exists public.check_in_promises (
  id uuid primary key default gen_random_uuid(),
  check_in_id uuid not null references public.check_ins(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  text text not null check (length(trim(text)) between 3 and 300),
  due date not null,
  task_id uuid references public.tasks(id) on delete set null,
  done_at timestamptz,                  -- private promises only: they have no task
  created_at timestamptz not null default now()
);
create index if not exists check_in_promises_owner_idx on public.check_in_promises (owner_id, due desc);
create index if not exists check_in_promises_check_in_idx on public.check_in_promises (check_in_id);
create index if not exists check_in_promises_task_idx on public.check_in_promises (task_id);

-- What someone needs from Administration, and how long it has waited.
create table if not exists public.md_asks (
  id uuid primary key default gen_random_uuid(),
  from_id uuid not null references public.profiles(id) on delete cascade,
  check_in_id uuid references public.check_ins(id) on delete set null,
  text text not null check (length(trim(text)) between 3 and 1000),
  created_at timestamptz not null default now(),
  answer text check (length(answer) <= 1000),
  answered_at timestamptz
);
create index if not exists md_asks_from_idx on public.md_asks (from_id, created_at desc);
create index if not exists md_asks_open_idx on public.md_asks (created_at) where answered_at is null;
create index if not exists md_asks_check_in_idx on public.md_asks (check_in_id);

create table if not exists public.cc_late_alerts (
  day date not null, slot text not null, agent_id uuid not null references public.profiles(id) on delete cascade,
  level int not null, created_at timestamptz not null default now(), primary key (day, slot, agent_id, level)
);

-- One call to a driver about a day under the app money.
create table if not exists public.driver_app_calls (
  driver_id uuid not null references public.drivers(id) on delete cascade,
  day date not null,
  reason text not null check (reason in ('few_trips', 'not_online', 'outside_app', 'car_problem', 'sick', 'other', 'no_answer')),
  note text check (length(note) <= 500),
  called_by uuid references public.profiles(id) on delete set null,
  called_at timestamptz not null default now(),
  primary key (driver_id, day)
);
create index if not exists driver_app_calls_by_idx on public.driver_app_calls (called_by);

create table if not exists public.driver_flags (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.drivers(id) on delete cascade,
  vehicle_id uuid references public.vehicles(id) on delete set null,
  kind text not null check (kind in ('app_money', 'complaint', 'accident', 'not_found', 'other')),
  step text not null check (step in ('help', 'check', 'placide', 'approve', 'closed')),
  outcome text check (outcome in ('improved', 'more_time', 'continue', 'warning', 'car_taken')),
  plan_until date,
  opened_by uuid references public.profiles(id) on delete set null,  -- empty: the system
  created_at timestamptz not null default now(),
  moved_at timestamptz not null default now(),
  closed_at timestamptz
);
create unique index if not exists driver_flags_one_open on public.driver_flags (driver_id, kind) where step <> 'closed';
create index if not exists driver_flags_vehicle_idx on public.driver_flags (vehicle_id);
create table if not exists public.driver_flag_log (
  id uuid primary key default gen_random_uuid(),
  flag_id uuid not null references public.driver_flags(id) on delete cascade,
  step text not null, action text not null, note text, by_id uuid references public.profiles(id) on delete set null,
  at timestamptz not null default now()
);
create index if not exists driver_flag_log_flag_idx on public.driver_flag_log (flag_id, at);

do $$
declare t text;
begin
  foreach t in array array['cc_settings', 'check_ins', 'check_in_promises', 'md_asks', 'cc_late_alerts', 'driver_app_calls', 'driver_flags', 'driver_flag_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists login_code_required on public.%I', t);
    execute format('create policy login_code_required on public.%I as restrictive for all to authenticated using ((select login_ok())) with check ((select login_ok()))', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
-- Everything below is written only through the functions.
create policy cc_settings_read on public.cc_settings for select to authenticated using (true);
create policy check_ins_read on public.check_ins for select to authenticated using ((select is_managing_director()) or lead_id = (select auth.uid()) or agent_id = (select auth.uid()) or (kind <> 'private' and (select is_cc_head())));
create policy check_in_promises_read on public.check_in_promises for select to authenticated using (check_in_id in (select id from public.check_ins));
create policy md_asks_read on public.md_asks for select to authenticated using ((select is_managing_director()) or from_id = (select auth.uid()));
create policy cc_late_alerts_read on public.cc_late_alerts for select to authenticated using ((select is_managing_director()) or (select is_cc_head()));
create policy driver_app_calls_read on public.driver_app_calls for select to authenticated using ((select driver_money_viewer()));
create policy driver_flags_read on public.driver_flags for select to authenticated using ((select driver_money_viewer()));
create policy driver_flag_log_read on public.driver_flag_log for select to authenticated using ((select driver_money_viewer()));

-- ============================================================ 3. the numbers
-- p_agent empty: the whole team, with the head's own duties. Each line is
-- "have of total"; no total means a plain count, shown but never scored.
create or replace function public.cc_lines(p_agent uuid, p_from date, p_to date)
returns table (key text, label text, area text, max_points int, have numeric, total numeric, target numeric)
language plpgsql stable security definer set search_path to 'public' as $$
declare
  t0 timestamptz := p_from::timestamp at time zone 'Africa/Kigali';
  t1 timestamptz := least((p_to + 1)::timestamp at time zone 'Africa/Kigali', now());
  v_head uuid := (select profile_id from responsibilities where responsibilities.key = 'route_call_center');
  v_ids uuid[];
  a numeric; b numeric;
begin
  select coalesce(array_agg(p.id), '{}') into v_ids from profiles p join departments d on d.id = p.department_id
    where d.slug = 'call_center' and p.is_active and (p_agent is null or p.id = p_agent);

  -- Shifts started on time, against the plan (or the shifts worked, before there was a plan).
  select count(*), count(*) filter (where exists (
      select 1 from call_center_shifts s where s.agent_id = r.agent_id and s.slot = r.slot and s.late_minutes <= 10
        and (s.started_at at time zone 'Africa/Kigali' - case when r.slot = 'night' then interval '7 hours' else interval '0' end)::date = r.day))
    into b, a
    from call_center_rota r where r.agent_id = any (v_ids) and r.day between p_from and p_to
     and (r.day + case r.slot when 'morning' then time '07:15' when 'afternoon' then time '15:15' else time '23:15' end) at time zone 'Africa/Kigali' < now();
  if b = 0 then
    select count(*), count(*) filter (where late_minutes <= 10) into b, a from call_center_shifts where agent_id = any (v_ids) and started_at >= t0 and started_at < t1;
  end if;
  key := 'on_time'; label := 'Shifts started on time'; area := 'team'; max_points := case when p_agent is null then 10 else 25 end; have := a; total := b; target := 0.9; return next;

  -- Calls written in shift reports against calls saved one by one.
  select coalesce(sum(coalesce((report->>'calls_received')::numeric, 0) + coalesce((report->>'calls_made')::numeric, 0)), 0) into b
    from call_center_shifts where agent_id = any (v_ids) and started_at >= t0 and started_at < t1 and status <> 'open';
  select (select count(*) from call_logs where caller_id = any (v_ids) and created_at >= t0 and created_at < t1)
       + (select count(*) from call_tickets where created_by = any (v_ids) and created_at >= t0 and created_at < t1)
       + (select count(*) from trip_calls where called_by = any (v_ids) and called_at >= t0 and called_at < t1)
       + (select count(*) from commission_followups where agent_id = any (v_ids) and created_at >= t0 and created_at < t1)
       + (select count(*) from platform_outreach_calls where agent_id = any (v_ids) and created_at >= t0 and created_at < t1) into a;
  key := 'logged'; label := 'Calls saved in Kivu Daily'; have := least(a, b); total := b; return next;

  if p_agent is null then
    select count(*) filter (where status = 'done'), count(*) filter (where status in ('done', 'missed')) into a, b from trip_calls where trip_completed_at >= t0 and trip_completed_at < t1;
    key := 'after_trip'; label := 'Calls after trips done'; have := a; total := b; target := 0.8; return next;
    select count(*) filter (where first_response_at <= created_at + interval '15 minutes'), count(*) into a, b
      from call_tickets where created_at >= t0 and created_at < t1 and not coalesce(resolved_on_call, false) and (first_response_at is not null or created_at < now() - interval '15 minutes');
    key := 'answered'; label := 'Clients answered within 15 minutes'; have := a; total := b; target := 0.9; return next;

    area := 'duties';
    -- Plans of the weeks that start right after a Friday 15:00 in this period.
    select count(*), count(*) filter (where w.published_at < ((d.d + 5) + time '15:00') at time zone 'Africa/Kigali') into b, a
      from generate_series(p_from - 6, p_to, interval '1 day') g cross join lateral (select g::date d) d
      left join call_center_rota_weeks w on w.week_start = d.d + 7
      where extract(dow from d.d) = 0 and d.d + 5 between p_from and p_to and ((d.d + 5) + time '15:00') at time zone 'Africa/Kigali' < now();
    key := 'published'; label := 'Next week''s shifts ready by Friday 15:00'; have := a; total := b; target := 1; return next;
    select count(*) filter (where acknowledged_at is not null), count(*) into a, b from shift_handovers where created_at >= t0 and created_at < least(t1, now() - interval '4 hours');
    key := 'handovers'; label := 'Handovers read'; have := a; total := b; target := 0.9; return next;
    select count(distinct agent_id) into a from check_ins where kind = 'agent' and status = 'done' and day between p_from and p_to;
    b := greatest(coalesce(array_length(v_ids, 1), 0) - 1, 0) * greatest(1, round((p_to - p_from + 1) / 7.0));
    if p_to - p_from < 5 then b := null; end if;
    if p_to - p_from > 7 then select count(*) into a from (select distinct agent_id, extract(week from day + 1) from check_ins where kind = 'agent' and status = 'done' and day between p_from and p_to) x; end if;
    key := 'met'; label := 'Agents met each week'; have := a; total := b; target := 1; return next;
    select count(*) filter (where coalesce(resolved_on_call, false) or resolved_at <= created_at + interval '24 hours'), count(*) into a, b
      from call_tickets where created_at >= t0 and created_at < least(t1, now() - interval '24 hours');
    key := 'solved'; label := 'Problems solved within a day'; have := a; total := b; target := 0.8; return next;
  else
    select count(*) filter (where completed), count(*) into a, b from tasks where user_id = p_agent and date between p_from and least(p_to, (now() at time zone 'Africa/Kigali')::date - 1);
    key := 'tasks'; label := 'Tasks finished'; have := a; total := b; target := 0.8; return next;
    select count(*) into a from trip_calls where called_by = p_agent and status = 'done' and called_at >= t0 and called_at < t1;
    key := 'after_trip'; label := 'Calls after trips made'; max_points := 0; have := a; total := null; return next;
  end if;

  area := 'promises';
  select count(*) filter (where t.completed and (t.completed_at at time zone 'Africa/Kigali')::date <= p.due), count(*) into a, b
    from check_in_promises p left join tasks t on t.id = p.task_id
    where p.task_id is not null and p.owner_id = coalesce(p_agent, v_head) and p.due between p_from and least(p_to, (now() at time zone 'Africa/Kigali')::date - 1);
  key := 'promises'; label := 'Promises kept on time'; max_points := case when p_agent is null then 20 else 25 end; have := a; total := b; target := 0.9; return next;
end $$;
revoke all on function public.cc_lines(uuid, date, date) from public, anon, authenticated;

-- The last weeks, newest first. Parts with nothing to count are left out, so
-- the rest still adds up to 100.
create or replace function public.cc_scores(p_agent uuid default null, p_weeks int default 4)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_today date := (now() at time zone 'Africa/Kigali')::date; v_week date; v jsonb := '[]'; v_lines jsonb; v_score int; i int;
begin
  if not (login_ok() and (is_managing_director() or is_cc_head() or coalesce(p_agent = auth.uid(), false))) then raise exception 'You cannot see this score'; end if;
  if p_agent is not null and not is_cc_agent(p_agent) then raise exception 'This is not a Call Center agent'; end if;
  for i in 0 .. least(greatest(p_weeks, 1), 8) - 1 loop
    v_week := v_today - extract(dow from v_today)::int - 7 * i;
    select jsonb_agg(jsonb_build_object('key', l.key, 'label', l.label, 'area', l.area, 'max', l.max_points, 'have', l.have, 'total', l.total,
             'ok', l.total is null or l.total = 0 or l.have >= l.target * l.total,
             'points', case when l.total > 0 then round(l.max_points * least(1, l.have / l.total), 1) end)),
           round(100 * sum(l.max_points * least(1, l.have / l.total)) filter (where l.total > 0) / nullif(sum(l.max_points) filter (where l.total > 0), 0))
      into v_lines, v_score from cc_lines(p_agent, v_week, v_week + 6) l;
    v := v || jsonb_build_object('week', v_week, 'score', v_score, 'learning', v_week < (select score_from from cc_settings), 'lines', v_lines);
  end loop;
  return v;
end $$;
revoke all on function public.cc_scores(uuid, int) from public, anon;
grant execute on function public.cc_scores(uuid, int) to authenticated;

-- ============================================================ 4. meetings
create or replace function public.start_check_in(p_kind text, p_agent uuid default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare
  v_today date := (now() at time zone 'Africa/Kigali')::date;
  v_head uuid := (select profile_id from responsibilities where key = 'route_call_center');
  v_id uuid; v_from date; v_to date; v_numbers jsonb; v_lead uuid := case when p_kind = 'private' then auth.uid() else (select profile_id from responsibilities where key = 'route_call_center') end;
begin
  if not (login_ok() and (is_managing_director() or is_cc_head())) then raise exception 'The Call Center head or Administration starts the meeting'; end if;
  if p_kind is null or p_kind not in ('daily', 'agent', 'weekly', 'monthly', 'private') then raise exception 'Say which meeting this is'; end if;
  if v_head is null then raise exception 'Nobody leads the Call Center yet'; end if;
  if p_kind = 'private' and not is_managing_director() then raise exception 'Only Administration holds a one-on-one'; end if;
  if (p_kind in ('agent', 'private')) <> (p_agent is not null) then raise exception 'Choose the agent for this meeting'; end if;
  if p_agent is not null and (p_agent = v_head or not is_cc_agent(p_agent)) then raise exception 'Choose one of the Call Center agents'; end if;

  select id into v_id from check_ins where day = v_today and kind = p_kind and lead_id = v_lead and agent_id is not distinct from p_agent;
  if v_id is not null then return v_id; end if;

  -- Daily: since the last daily meeting (at most a week). Agent: 7 days. Weekly: this week. Monthly: 28 days.
  v_to := case when p_kind <> 'weekly' then v_today - 1 else v_today end;
  v_from := case p_kind
    when 'daily' then greatest(v_today - 7, least(v_today - 1, coalesce((select max(day) from check_ins where kind = 'daily' and lead_id = v_head and status = 'done'), v_today - 1)))
    when 'agent' then v_today - 7 when 'weekly' then v_today - extract(dow from v_today)::int else v_today - 28 end;
  select coalesce(jsonb_agg(jsonb_build_object('key', key, 'label', label, 'have', have, 'total', total,
           'ok', total is null or total = 0 or have >= target * total)), '[]') into v_numbers
    from cc_lines(p_agent, v_from, v_to) where key <> 'promises' and (total is null or total > 0) and not (key = 'met' and total is null);
  insert into check_ins (kind, day, lead_id, agent_id, recorder_id, numbers, answers, started_by)
    values (p_kind, v_today, v_lead, p_agent, coalesce(p_agent, v_head), v_numbers, jsonb_build_object('_from', v_from, '_to', v_to), auth.uid())
    on conflict do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from check_ins where day = v_today and kind = p_kind and lead_id = v_lead and agent_id is not distinct from p_agent;
  end if;
  return v_id;
end $$;

-- The person responsible writes. The head may also write for an agent.
-- p_why explains a number ({key: text}); p_said is their own count when it differs.
create or replace function public.save_check_in(p_id uuid, p_why jsonb, p_said jsonb, p_answers jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare c check_ins;
begin
  select * into c from check_ins where id = p_id for update;
  if c.id is null or not login_ok() or not (auth.uid() = c.recorder_id or (c.kind = 'agent' and is_cc_head())) then
    raise exception 'Only the person responsible fills in this form';
  end if;
  if c.status = 'done' then raise exception 'This meeting is finished'; end if;
  if length(coalesce(p_why, '{}')::text) + length(coalesce(p_said, '{}')::text) + length(coalesce(p_answers, '{}')::text) > 20000 then raise exception 'This is too long to save'; end if;
  update check_ins set
    numbers = (select coalesce(jsonb_agg(n || jsonb_build_object('why', left(coalesce(p_why ->> (n->>'key'), ''), 1000), 'said', left(coalesce(p_said ->> (n->>'key'), ''), 60)) order by i), '[]') from jsonb_array_elements(c.numbers) with ordinality x(n, i)),
    answers = jsonb_build_object('_from', c.answers->'_from', '_to', c.answers->'_to') || (coalesce(p_answers, '{}') - '_from' - '_to')
  where id = p_id;
end $$;

create or replace function public.note_check_in(p_id uuid, p_note text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not (login_ok() and is_managing_director()) then raise exception 'Only Administration writes this note'; end if;
  update check_ins set md_note = nullif(trim(p_note), '') where id = p_id;
end $$;

-- p_promises: [{text, due}]. Each becomes a task of the person responsible.
create or replace function public.finish_check_in(p_id uuid, p_promises jsonb)
returns void language plpgsql security definer set search_path to 'public' as $$
declare c check_ins; x jsonb; v_task uuid; v_due date; v_today date := (now() at time zone 'Africa/Kigali')::date;
begin
  select * into c from check_ins where id = p_id for update;
  if c.id is null or not login_ok() or not (auth.uid() = c.recorder_id or is_managing_director() or (c.kind = 'agent' and is_cc_head())) then raise exception 'You cannot finish this meeting'; end if;
  if c.status = 'done' then raise exception 'This meeting is already finished'; end if;
  if c.kind <> 'private' and exists (select 1 from jsonb_array_elements(c.numbers) n where not (n->>'ok')::boolean and length(trim(coalesce(n->>'why', ''))) < 3) then
    raise exception 'Explain each number that is below the goal first';
  end if;
  if jsonb_typeof(p_promises) is distinct from 'array' or jsonb_array_length(p_promises) not between (case when c.kind = 'private' then 0 else 1 end) and 3 then raise exception 'End with one to three promises'; end if;
  for x in select * from jsonb_array_elements(p_promises) loop
    v_due := (x->>'due')::date;
    if length(trim(coalesce(x->>'text', ''))) < 3 then raise exception 'Write what is promised'; end if;
    if v_due is null or v_due < v_today or v_due > v_today + 45 then raise exception 'Choose a date for each promise, within 45 days'; end if;
    v_task := null;
    if c.kind <> 'private' then
    insert into tasks (user_id, title, description, date, assigned_by, priority, link_path, link_label)
      values (c.recorder_id, left(trim(x->>'text'), 300), 'Promised in the meeting of ' || to_char(c.day, 'DD Mon YYYY') || '.', v_due,
        -- Whoever checks it later: the head for an agent, Administration for the head.
        case when c.kind = 'agent' then c.lead_id else (select id from profiles where role = 'managing_director' and is_active limit 1) end, 'high', '/call-center/meetings?m=' || c.id, 'See the meeting') returning id into v_task;
    end if;
    insert into check_in_promises (check_in_id, owner_id, text, due, task_id) values (c.id, c.recorder_id, left(trim(x->>'text'), 300), v_due, v_task);
  end loop;
  if length(trim(coalesce(c.answers->>'needs_md', ''))) >= 3 then
    insert into md_asks (from_id, check_in_id, text) values (c.recorder_id, c.id, left(trim(c.answers->>'needs_md'), 1000));
  end if;
  update check_ins set status = 'done', finished_at = now(), finished_by = auth.uid() where id = p_id;
end $$;

-- A private promise has no task (the head would see it), so it is ticked here.
create or replace function public.tick_promise(p_id uuid, p_done boolean)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not login_ok() then raise exception 'Sign in again'; end if;
  update check_in_promises set done_at = case when p_done then now() end where id = p_id and task_id is null and (owner_id = auth.uid() or is_managing_director());
end $$;

create or replace function public.ask_administration(p_text text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not (login_ok() and (is_cc_head() or current_department_slug() = 'call_center')) then raise exception 'You cannot send this'; end if;
  if length(trim(coalesce(p_text, ''))) < 3 then raise exception 'Write what you need'; end if;
  insert into md_asks (from_id, text) values (auth.uid(), left(trim(p_text), 1000));
end $$;
create or replace function public.answer_ask(p_id uuid, p_answer text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_from uuid;
begin
  if not (login_ok() and is_managing_director()) then raise exception 'Only Administration answers this'; end if;
  if length(trim(coalesce(p_answer, ''))) < 2 then raise exception 'Write your answer'; end if;
  update md_asks set answer = left(trim(p_answer), 1000), answered_at = now() where id = p_id and answered_at is null returning from_id into v_from;
  if v_from is not null then insert into notification_events (rule_key, payload) values ('ask_answered', jsonb_build_object('recipient_id', v_from, 'ask_id', p_id)); end if;
end $$;

-- ============================================================ 5. app money and driver flags
create or replace function public.driver_app_days(p_from date, p_to date)
returns table (driver_id uuid, full_name text, phone text, plate text, vehicle_id uuid, day date, target numeric, fares numeric, trips int, offered int, accepted int, excused text,
               call_reason text, call_note text, called_by uuid)
language plpgsql stable security definer set search_path to 'public' as $$
#variable_conflict use_column
declare v_pct int := (select app_money_percent from cc_settings);
begin
  if not (coalesce(auth.role(), '') = 'service_role' or (login_ok() and driver_money_viewer())) then raise exception 'You cannot see this'; end if;
  if p_to - p_from > 40 then raise exception 'Choose at most 40 days'; end if;
  return query
  with days as (select g::date d from generate_series(p_from, p_to, interval '1 day') g),
  on_car as (
    select w.driver_id, w.vehicle_id, w.plate, days.d, w.daily_rate from days
      join recovery_driver_weeks w on w.week_start = days.d - extract(dow from days.d)::int
     where w.daily_rate between 1 and 60000 and (w.joined_on is null or w.joined_on <= days.d) and (w.left_on is null or w.left_on > days.d)),
  t as (select kivu_driver_id id, (coalesce(completed_at, created_at) at time zone 'Africa/Kigali')::date d, sum(total_fare) f, count(*)::int n from platform_trips
     where status = 'completed' and kivu_driver_id is not null and coalesce(completed_at, created_at) >= p_from::timestamp at time zone 'Africa/Kigali' and coalesce(completed_at, created_at) < (p_to + 1)::timestamp at time zone 'Africa/Kigali' group by 1, 2),
  o as (select s.kivu_driver_id id, (f.offered_at at time zone 'Africa/Kigali')::date d, count(distinct f.trip_id)::int n, count(distinct f.trip_id) filter (where f.status = 'accepted')::int ok
     from platform_trip_offers f join platform_driver_status s on s.platform_driver_id = f.platform_driver_id
     where s.kivu_driver_id is not null and f.offered_at >= p_from::timestamp at time zone 'Africa/Kigali' and f.offered_at < (p_to + 1)::timestamp at time zone 'Africa/Kigali' group by 1, 2)
  select c.driver_id, trim(dr.full_name), dr.phone, coalesce(c.plate, v.plate_number), c.vehicle_id, c.d, round(c.daily_rate * v_pct / 100.0), coalesce(t.f, 0), coalesce(t.n, 0), coalesce(o.n, 0), coalesce(o.ok, 0),
    case when exists (select 1 from driver_pauses p where p.driver_id = c.driver_id and p.approval_status = 'approved' and p.start_date <= c.d and coalesce(p.end_date, c.d) >= c.d) then 'Approved day off'
         when (select l.state from car_state_log l where l.vehicle_id = c.vehicle_id and l.since <= c.d order by l.since desc, l.set_at desc limit 1) = 'garage' then 'Car in the garage' end,
    k.reason, k.note, k.called_by
  from on_car c join drivers dr on dr.id = c.driver_id left join vehicles v on v.id = c.vehicle_id
  left join t on t.id = c.driver_id and t.d = c.d left join o on o.id = c.driver_id and o.d = c.d
  left join driver_app_calls k on k.driver_id = c.driver_id and k.day = c.d
  order by c.d desc, coalesce(t.f, 0), 2;
end $$;

create or replace function public.save_driver_app_call(p_driver uuid, p_day date, p_reason text, p_note text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not (login_ok() and (is_managing_director() or current_department_slug() = 'call_center')) then raise exception 'The Call Center makes these calls'; end if;
  if p_day > (now() at time zone 'Africa/Kigali')::date or p_day < (now() at time zone 'Africa/Kigali')::date - 7 then raise exception 'Choose one of the last seven days'; end if;
  if p_reason = 'other' and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Write what the driver said'; end if;
  insert into driver_app_calls (driver_id, day, reason, note, called_by) values (p_driver, p_day, p_reason, nullif(left(trim(p_note), 500), ''), auth.uid())
    on conflict (driver_id, day) do update set reason = excluded.reason, note = excluded.note, called_by = excluded.called_by, called_at = now();
end $$;

create or replace function public.start_app_money_rule(p_from date)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not (login_ok() and is_managing_director()) then raise exception 'Only Administration starts this rule'; end if;
  if p_from is not null and p_from < (now() at time zone 'Africa/Kigali')::date then raise exception 'The rule cannot start in the past'; end if;
  update cc_settings set app_money_from = p_from where id = 1;
end $$;

-- Internal: moves a flag, writes the history and tells whoever acts next.
create or replace function public.driver_flag_to(p_flag uuid, p_step text, p_action text, p_note text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v_to uuid[]; v_md uuid := (select id from profiles where role = 'managing_director' and is_active limit 1); f driver_flags; r uuid;
  duty constant jsonb := '{"help":"driver_success","check":"route_call_center","placide":"car_recovery"}';
begin
  update driver_flags set step = p_step, moved_at = now(), closed_at = case when p_step = 'closed' then now() end where id = p_flag returning * into f;
  insert into driver_flag_log (flag_id, step, action, note, by_id) values (p_flag, p_step, p_action, nullif(trim(coalesce(p_note, '')), ''), auth.uid());
  v_to := case when p_step = 'approve' then array[v_md] when p_step = 'closed' then array[(select profile_id from responsibilities where key = 'route_call_center')]
               else array[(select profile_id from responsibilities where key = duty ->> p_step)] end;
  if f.kind in ('accident', 'not_found') and p_action = 'opened' then v_to := v_to || v_md || (select profile_id from responsibilities where key = 'route_call_center'); end if;
  for r in select distinct x from unnest(v_to) x where x is not null and x is distinct from auth.uid() loop
    insert into notification_events (rule_key, payload) values ('driver_flag', jsonb_build_object('recipient_id', r, 'flag_id', p_flag, 'step', p_step, 'action', p_action));
  end loop;
end $$;
revoke all on function public.driver_flag_to(uuid, text, text, text) from public, anon, authenticated;

create or replace function public.flag_driver(p_driver uuid, p_kind text, p_note text)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid; v_step text;
begin
  if not (login_ok() and (is_managing_director() or current_department_slug() in ('call_center', 'fleet'))) then raise exception 'The Call Center and Placide flag drivers'; end if;
  if p_kind is null or p_kind not in ('app_money', 'complaint', 'accident', 'not_found', 'other') then raise exception 'Choose the reason'; end if;
  if length(trim(coalesce(p_note, ''))) < 5 then raise exception 'Write what happened'; end if;
  if exists (select 1 from driver_flags where driver_id = p_driver and kind = p_kind and step <> 'closed') then raise exception 'This driver is already flagged for this'; end if;
  -- Danger goes straight to Placide. The rest is checked first.
  v_step := case when p_kind in ('accident', 'not_found') or is_managing_director() then 'placide' when p_kind = 'app_money' then 'help' when is_cc_head() then 'placide' else 'check' end;
  insert into driver_flags (driver_id, vehicle_id, kind, step, opened_by, plan_until) values (p_driver, (select vehicle_id from drivers where id = p_driver), p_kind, v_step, auth.uid(),
    case when v_step = 'placide' then (now() at time zone 'Africa/Kigali')::date + 2 end) returning id into v_id;
  perform driver_flag_to(v_id, v_step, 'opened', p_note);
  return v_id;
end $$;

create or replace function public.move_driver_flag(p_flag uuid, p_action text, p_note text, p_until date default null)
returns void language plpgsql security definer set search_path to 'public' as $$
declare f driver_flags; md boolean := is_managing_director(); head boolean := is_cc_head(); today date := (now() at time zone 'Africa/Kigali')::date;
begin
  select * into f from driver_flags where id = p_flag for update;
  if f.id is null or not login_ok() then raise exception 'This flag is not there'; end if;
  if f.step = 'closed' then raise exception 'This flag is already closed'; end if;
  if length(trim(coalesce(p_note, ''))) < 5 then raise exception 'Write a short explanation'; end if;
  if p_until is not null and (p_until <= today or p_until > today + 21) then raise exception 'Choose a date in the next three weeks'; end if;

  if p_action = 'plan' and f.step = 'help' and (md or head or holds_duty('driver_success')) then
    if p_until is null then raise exception 'Choose the date you agreed with the driver'; end if;
    update driver_flags set plan_until = p_until where id = p_flag;
    insert into driver_flag_log (flag_id, step, action, note, by_id) values (p_flag, 'help', 'plan', trim(p_note), auth.uid());
  elsif p_action = 'to_check' and f.step = 'help' and (md or head or holds_duty('driver_success')) then
    perform driver_flag_to(p_flag, 'check', 'to_check', p_note);
  elsif p_action = 'improved' and f.step in ('help', 'check') and (md or head or (f.step = 'help' and holds_duty('driver_success'))) then
    update driver_flags set outcome = 'improved' where id = p_flag; perform driver_flag_to(p_flag, 'closed', 'improved', p_note);
  elsif p_action = 'more_time' and f.step = 'check' and (md or head) then
    if p_until is null then raise exception 'Choose the new date'; end if;
    update driver_flags set plan_until = p_until where id = p_flag; perform driver_flag_to(p_flag, 'help', 'more_time', p_note);
  elsif p_action = 'to_placide' and f.step in ('help', 'check') and (md or head) then
    update driver_flags set plan_until = today + 2 where id = p_flag; perform driver_flag_to(p_flag, 'placide', 'to_placide', p_note);
  elsif p_action in ('continue', 'warning') and f.step in ('placide', 'approve') and (md or (f.step = 'placide' and holds_duty('car_recovery'))) then
    update driver_flags set outcome = p_action where id = p_flag; perform driver_flag_to(p_flag, 'closed', p_action, p_note);
  elsif p_action = 'car_taken' and f.step = 'placide' and (md or holds_duty('car_recovery')) then
    -- For too little app money, Administration says yes first.
    if f.kind = 'app_money' and not md then
      if not exists (select 1 from driver_flag_log where flag_id = p_flag and action = 'approved') then raise exception 'Ask Administration before taking a car for this reason'; end if;
    end if;
    update driver_flags set outcome = 'car_taken' where id = p_flag; perform driver_flag_to(p_flag, 'closed', 'car_taken', p_note);
  elsif p_action = 'ask_md' and f.step = 'placide' and f.kind = 'app_money' and (md or holds_duty('car_recovery')) then
    perform driver_flag_to(p_flag, 'approve', 'ask_md', p_note);
  elsif p_action in ('approved', 'refused') and f.step = 'approve' and md then
    perform driver_flag_to(p_flag, 'placide', p_action, p_note);
  else
    raise exception 'This step is not yours, or someone already moved it. Reload the page.';
  end if;
end $$;

-- Every five minutes, from 08:00: three days under in the week goes to driver
-- success; a plan past its date without improvement goes to the head.
create or replace function public.open_app_money_flags()
returns int language plpgsql security definer set search_path to 'public' as $$
declare v_today date := (now() at time zone 'Africa/Kigali')::date; v_start date; r record; v_id uuid; n int := 0; v_from date;
begin
  select app_money_from into v_start from cc_settings;
  if v_start is null or v_start >= v_today or extract(hour from now() at time zone 'Africa/Kigali') < 8 then return 0; end if;
  v_from := greatest(v_start, v_today - 7);
  for r in select d.driver_id, d.vehicle_id, count(*) c from driver_app_days(v_from, v_today - 1) d
           where d.excused is null and d.fares < d.target
             and d.day > coalesce((select max((f.closed_at at time zone 'Africa/Kigali')::date) from driver_flags f where f.driver_id = d.driver_id and f.kind = 'app_money'), date '2000-01-01')
             and not exists (select 1 from driver_flags f where f.driver_id = d.driver_id and f.kind = 'app_money' and f.step <> 'closed')
           group by 1, 2 having count(*) >= 3 loop
    insert into driver_flags (driver_id, vehicle_id, kind, step) values (r.driver_id, r.vehicle_id, 'app_money', 'help') on conflict do nothing returning id into v_id;
    if v_id is not null then perform driver_flag_to(v_id, 'help', 'opened', r.c || ' days under the app money in the last week'); n := n + 1; end if;
  end loop;
  for r in select f.id, f.plan_until from driver_flags f where f.kind = 'app_money' and f.step = 'help' and f.plan_until < v_today loop
    perform driver_flag_to(r.id, 'check', 'plan_ended', 'The date agreed with the driver has passed'); n := n + 1;
  end loop;
  return n;
end $$;

-- ============================================================ 6. late starts
-- 10 minutes late: the head. 30 minutes: Administration. When the head rests
-- or is the one who is late, Administration is told the first time.
create or replace function public.flag_late_shifts()
returns int language plpgsql security definer set search_path to 'public' as $$
declare r record; v_md uuid := (select id from profiles where role = 'managing_director' and is_active limit 1);
  v_head uuid := (select profile_id from responsibilities where key = 'route_call_center'); v_to uuid; v_level int; n int := 0; v_nobody boolean;
begin
  for r in select x.*, floor(extract(epoch from now() - x.starts) / 60)::int mins from (
      select a.*, (a.day + case a.slot when 'morning' then time '07:00' when 'afternoon' then time '15:00' else time '23:00' end) at time zone 'Africa/Kigali' starts from call_center_rota a
       where a.day between (now() at time zone 'Africa/Kigali')::date - 1 and (now() at time zone 'Africa/Kigali')::date) x
     where now() between x.starts + interval '10 minutes' and x.starts + interval '3 hours'
       and exists (select 1 from profiles p where p.id = x.agent_id and p.is_active)
       and not exists (select 1 from call_center_shifts s where s.agent_id = x.agent_id and (s.status = 'open' or s.started_at > x.starts - interval '2 hours')) loop
    v_level := case when r.mins >= 30 then 2 else 1 end;
    v_to := case when v_level = 2 or v_head is null or v_head = r.agent_id or not exists (select 1 from call_center_rota h where h.agent_id = v_head and h.day = r.day) then v_md else v_head end;
    insert into cc_late_alerts (day, slot, agent_id, level) values (r.day, r.slot, r.agent_id, v_level) on conflict do nothing;
    if found then
      v_nobody := not exists (select 1 from call_center_shifts where status = 'open');
      insert into notification_events (rule_key, payload) values ('shift_late', jsonb_build_object('recipient_id', v_to, 'agent_id', r.agent_id, 'slot', r.slot, 'minutes', r.mins, 'nobody', v_nobody));
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

revoke all on function public.open_app_money_flags(), public.flag_late_shifts() from public, anon, authenticated;
grant execute on function public.open_app_money_flags(), public.flag_late_shifts() to service_role;
do $$
declare f text;
begin
  foreach f in array array['start_check_in(text, uuid)', 'save_check_in(uuid, jsonb, jsonb, jsonb)', 'note_check_in(uuid, text)', 'finish_check_in(uuid, jsonb)', 'tick_promise(uuid, boolean)', 'ask_administration(text)', 'answer_ask(uuid, text)',
    'driver_app_days(date, date)', 'save_driver_app_call(uuid, date, text, text)', 'start_app_money_rule(date)', 'flag_driver(uuid, text, text)', 'move_driver_flag(uuid, text, text, date)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated, service_role';
  end loop;
end $$;

insert into notification_rules (key, label, description, schedule_label, audience, phase, sort_order, area, in_app, email, delivery) values
  ('shift_late', 'Agent late for a shift', '10 minutes late: the Call Center head. 30 minutes late: Administration.', 'When it happens', array['actor'], 4, 649, 'Call Center tickets', true, true, 'instant'),
  ('driver_flag', 'Driver flagged', 'Tells the person who acts next: driver success, the Call Center head, Placide or Administration.', 'When it happens', array['actor'], 4, 650, 'Call Center tickets', true, true, 'instant'),
  ('ask_answered', 'Administration answered', 'Administration answered something you asked for in a meeting.', 'When it happens', array['actor'], 4, 651, 'Call Center tickets', true, true, 'instant')
on conflict (key) do nothing;
