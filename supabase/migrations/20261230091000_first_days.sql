-- The first two weeks of a new person (MD, 25 Dec 2026). Mr. Kivu takes them
-- through the work model, then ten steps follow. A step is done only when
-- Kivu Daily sees the work itself. Starts with the Call Center.

create table if not exists public.new_staff (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  track text not null default 'call_center' check (track in ('call_center')),
  started_on date, until date,                    -- set at the first sign-in
  tour_step int not null default 0, tour_done_at timestamptz, tour_tries int not null default 0,
  score_seen_at timestamptz,
  decided_on date, decision text check (decision in ('ready', 'more_time', 'stopped')), decision_note text,
  closed_at timestamptz,                          -- ready, or stopped
  created_at timestamptz not null default now()
);
create table if not exists public.new_staff_steps (
  profile_id uuid not null references public.new_staff(profile_id) on delete cascade,
  key text not null, pos int not null, owner text not null check (owner in ('them', 'head', 'md')),
  due date not null, task_id uuid references public.tasks(id) on delete set null,
  done_at timestamptz, late_level int not null default 0,
  primary key (profile_id, key)
);
do $$
declare t text;
begin
  foreach t in array array['new_staff', 'new_staff_steps'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists login_code_required on public.%I', t);
    execute format('create policy login_code_required on public.%I as restrictive for all to authenticated using ((select login_ok())) with check ((select login_ok()))', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (profile_id = (select auth.uid()) or (select is_managing_director()) or (select is_cc_head()))', t || '_read', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

-- Everyone who joins the Call Center from now on. The present team is not touched.
create or replace function public.new_staff_row() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if new.role = 'employee' and new.is_active and exists (select 1 from departments d where d.id = new.department_id and d.slug = 'call_center') then
    insert into new_staff (profile_id) values (new.id) on conflict do nothing;
  end if;
  return null;
end $$;
drop trigger if exists new_staff_row_added on public.profiles;
create trigger new_staff_row_added after insert on public.profiles for each row execute function public.new_staff_row();
drop trigger if exists new_staff_row_moved on public.profiles;
create trigger new_staff_row_moved after update of department_id on public.profiles for each row when (old.department_id is distinct from new.department_id) execute function public.new_staff_row();

-- First sign-in: the two weeks start, and the steps become tasks.
create or replace function public.start_first_days() returns void
language plpgsql security definer set search_path to 'public' as $$
declare v_today date := (now() at time zone 'Africa/Kigali')::date; s record; v_task uuid;
begin
  if not login_ok() then raise exception 'Sign in again'; end if;
  update new_staff set started_on = v_today, until = v_today + 13 where profile_id = auth.uid() and started_on is null and closed_at is null;
  if not found then return; end if;
  for s in select * from (values
      ('tour', 1, 'them', 0, 'Finish the tour with Mr. Kivu', 'How we work, with practice and five short questions.', '/', 'Open the tour'),
      ('details', 2, 'them', 0, 'Fill in my details', 'Your ID, address, family contact and salary account, then send them.', '/me/employment', 'My details'),
      ('on_time', 3, 'them', 2, 'Start a shift on time', 'Press "Start my shift" at the computer, at most 10 minutes after the shift begins.', '/call-center/rota', 'My shifts'),
      ('calls', 4, 'them', 2, 'Save every call of one shift', 'Save each call before you take the next one. The number saved must match your shift report.', '/call-center/cases', 'Calls & cases'),
      ('handover', 5, 'them', 2, 'Write a handover', 'When you end the shift, write what the next agent must know: who waits, and for what.', '/call-center', 'Call Center'),
      ('meeting', 6, 'head', 6, 'Have my first meeting', 'With Administration and your head. You fill in the form.', '/call-center/meetings', 'My meetings'),
      ('promise', 7, 'them', 6, 'Keep my first promise', 'Do what you promised in your meeting, by its date.', '/call-center/meetings', 'My promises'),
      ('whole_shift', 8, 'them', 11, 'Do one whole shift right', 'In your second week: on time, every call saved, and a handover written, in the same shift.', '/call-center/rota', 'My shifts'),
      ('score', 9, 'them', 11, 'Look at my own score', 'See what counts, and where you stand.', '/call-center/results', 'My results'),
      ('one_on_one', 10, 'md', 13, 'Private one-on-one with Administration', 'You talk about your first two weeks, and decide what comes next.', '/call-center/meetings', 'My meetings')
    ) v(key, pos, owner, day, title, body, path, label) loop
    insert into tasks (user_id, title, description, date, smart_key, priority, link_path, link_label)
      values (auth.uid(), s.title, s.body, v_today + s.day, 'first_days_' || s.key, 'high', s.path, s.label) returning id into v_task;
    insert into new_staff_steps (profile_id, key, pos, owner, due, task_id) values (auth.uid(), s.key, s.pos, s.owner, v_today + s.day, v_task);
  end loop;
  perform check_first_days(auth.uid());
end $$;

create or replace function public.save_tour_step(p_step int) returns void
language sql security definer set search_path to 'public' as $$
  update new_staff set tour_step = least(greatest(p_step, 0), 30) where profile_id = auth.uid() and tour_done_at is null and login_ok();
$$;

-- The five questions are marked here, so the tour cannot be passed by guessing
-- the page. Gives back the questions to look at again; empty means passed.
create or replace function public.finish_tour(p_answers jsonb, p_role_ok boolean, p_version int default 3) returns text[]
language plpgsql security definer set search_path to 'public' as $$
declare v_wrong text[]; k constant jsonb := '{"shift":"b","call":"c","handover":"a","promise":"c","money":"b"}';
begin
  if not exists (select 1 from new_staff where profile_id = auth.uid() and started_on is not null and closed_at is null and login_ok()) then raise exception 'This tour is for new colleagues'; end if;
  select coalesce(array_agg(q.key), '{}') into v_wrong from jsonb_each_text(k) q where coalesce(p_answers ->> q.key, '') <> q.value;
  update new_staff set tour_tries = tour_tries + 1 where profile_id = auth.uid() and tour_done_at is null;
  if cardinality(v_wrong) > 0 then return v_wrong; end if;
  if not coalesce(p_role_ok, false) then raise exception 'Confirm that you read your role'; end if;
  update new_staff set tour_done_at = coalesce(tour_done_at, now()) where profile_id = auth.uid();
  insert into mr_kivu_tour_seen (profile_id, version, outcome, step_reached, steps) values (auth.uid(), greatest(1, least(p_version, 99)), 'finished', 1, 1) on conflict (profile_id, version) do nothing;
  perform check_first_days(auth.uid());
  return '{}';
end $$;

create or replace function public.saw_my_score() returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  update new_staff set score_seen_at = now() where profile_id = auth.uid() and score_seen_at is null and tour_done_at is not null and closed_at is null and login_ok();
  if found then perform check_first_days(auth.uid()); end if;
end $$;

-- One shift: did they save at least 9 in 10 of the calls they reported?
create or replace function public.shift_calls_saved(p_shift uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select x.reported > 0 and x.saved >= 0.9 * x.reported from (
    select coalesce((s.report->>'calls_received')::numeric, 0) + coalesce((s.report->>'calls_made')::numeric, 0) reported,
      (select count(*) from call_logs c where c.caller_id = s.agent_id and c.created_at between s.started_at and s.ended_at)
    + (select count(*) from call_tickets c where c.created_by = s.agent_id and c.created_at between s.started_at and s.ended_at)
    + (select count(*) from trip_calls c where c.called_by = s.agent_id and c.called_at between s.started_at and s.ended_at)
    + (select count(*) from commission_followups c where c.agent_id = s.agent_id and c.created_at between s.started_at and s.ended_at)
    + (select count(*) from platform_outreach_calls c where c.agent_id = s.agent_id and c.created_at between s.started_at and s.ended_at) saved
    from call_center_shifts s where s.id = p_shift and s.status = 'closed') x;
$$;

-- Looks at the work itself, ticks what is done, and moves what is late to
-- today. One day late: the person. Two: their head. Three: Administration.
create or replace function public.check_first_days(p uuid default null) returns int
language plpgsql security definer set search_path to 'public' as $$
declare
  v_now timestamp := now() at time zone 'Africa/Kigali'; v_today date := v_now::date;
  v_md uuid := (select id from profiles where role = 'managing_director' and is_active limit 1);
  v_head uuid := (select profile_id from responsibilities where key = 'route_call_center');
  n record; s record; v_done boolean; v_due date; v_wait boolean; v_level int; v_to uuid; v_tell jsonb; v_count int := 0; v_t0 timestamptz;
begin
  for n in select ns.* from new_staff ns join profiles pr on pr.id = ns.profile_id and pr.is_active
           where ns.started_on is not null and ns.closed_at is null and (p is null or ns.profile_id = p) for update of ns loop
    v_tell := '{}'; v_t0 := n.started_on::timestamp at time zone 'Africa/Kigali';
    for s in select * from new_staff_steps where profile_id = n.profile_id and done_at is null order by pos loop
      v_due := s.due; v_wait := false;
      v_done := case s.key
        when 'tour' then n.tour_done_at is not null
        when 'details' then exists (select 1 from payroll_employees e where e.linked_profile_id = n.profile_id and e.details_sent_at is not null)
        when 'on_time' then exists (select 1 from call_center_shifts c where c.agent_id = n.profile_id and c.started_at >= v_t0 and c.late_minutes <= 10)
        when 'calls' then exists (select 1 from call_center_shifts c where c.agent_id = n.profile_id and c.started_at >= v_t0 and c.status = 'closed' and shift_calls_saved(c.id))
        when 'handover' then exists (select 1 from call_center_shifts c join shift_handovers h on h.id = c.handover_id where c.agent_id = n.profile_id and c.started_at >= v_t0 and length(trim(coalesce(h.note, ''))) >= 20)
        when 'meeting' then exists (select 1 from check_ins c where c.kind = 'agent' and c.agent_id = n.profile_id and c.status = 'done' and c.day >= n.started_on)
        when 'promise' then exists (select 1 from check_in_promises c join tasks t on t.id = c.task_id where c.owner_id = n.profile_id and t.completed)
        when 'whole_shift' then exists (select 1 from call_center_shifts c join shift_handovers h on h.id = c.handover_id where c.agent_id = n.profile_id and c.started_at >= v_t0 + interval '7 days' and c.status = 'closed'
                                          and c.late_minutes <= 10 and length(trim(coalesce(h.note, ''))) >= 20 and shift_calls_saved(c.id))
        when 'score' then n.score_seen_at is not null
        else false end;                            -- one_on_one: Administration decides
      if v_done then
        update new_staff_steps set done_at = now() where profile_id = n.profile_id and key = s.key;
        update tasks set completed = true, completed_at = now(), auto_completed = true where id = s.task_id and not completed;
        v_count := v_count + 1; continue;
      end if;
      -- Nobody is late for a shift they were not given, or a promise not made yet.
      if s.key in ('on_time', 'calls', 'handover', 'whole_shift') then
        v_wait := not exists (select 1 from call_center_rota r where r.agent_id = n.profile_id and r.day < v_today and r.day >= n.started_on + case when s.key = 'whole_shift' then 7 else 0 end);
      elsif s.key = 'promise' then
        select max(c.due) into v_due from check_in_promises c where c.owner_id = n.profile_id and c.task_id is not null;
        v_wait := v_due is null; v_due := greatest(v_due, s.due);
      end if;
      if v_wait then v_due := greatest(s.due, v_today); end if;
      if v_due <> s.due then update new_staff_steps set due = v_due where profile_id = n.profile_id and key = s.key; end if;
      -- Ticked by hand: the work was not seen, so it opens again.
      update tasks set date = greatest(v_due, v_today), completed = false, completed_at = null where id = s.task_id and (completed or date <> greatest(v_due, v_today));
      v_level := least(v_today - v_due, 3);
      if v_level > s.late_level and v_now::time >= '08:00' then
        update new_staff_steps set late_level = v_level where profile_id = n.profile_id and key = s.key;
        v_to := case when v_level = 3 or s.owner = 'md' then v_md when v_level = 2 then case when s.owner = 'head' then v_md else coalesce(v_head, v_md) end
                     when s.owner = 'head' then coalesce(v_head, v_md) else n.profile_id end;
        v_tell := jsonb_set(v_tell, array[v_to::text], coalesce(v_tell -> v_to::text, '[]') || jsonb_build_array(jsonb_build_object('key', s.key, 'days', v_today - v_due)));
      end if;
    end loop;
    insert into notification_events (rule_key, payload)
      select 'first_days_late', jsonb_build_object('recipient_id', t.key, 'person_id', n.profile_id, 'steps', t.value) from jsonb_each(v_tell) t;
  end loop;
  return v_count;
end $$;

-- After the private one-on-one: ready, or more time. "stopped" ends it for
-- someone who does not need it (it also opens the app at once).
create or replace function public.decide_first_days(p_person uuid, p_decision text, p_note text, p_until date default null) returns void
language plpgsql security definer set search_path to 'public' as $$
declare n new_staff; v_today date := (now() at time zone 'Africa/Kigali')::date;
begin
  if not (login_ok() and is_managing_director()) then raise exception 'Only Administration decides this'; end if;
  select * into n from new_staff where profile_id = p_person for update;
  if n.profile_id is null or n.closed_at is not null then raise exception 'The first two weeks are already closed'; end if;
  if length(trim(coalesce(p_note, ''))) < 5 then raise exception 'Write a short reason'; end if;
  if p_decision in ('ready', 'more_time') and not exists (select 1 from check_ins c where c.kind = 'private' and c.agent_id = p_person and c.status = 'done' and c.day >= coalesce(n.decided_on, n.started_on)) then
    raise exception 'Finish the private one-on-one first'; end if;
  if p_decision = 'more_time' then
    if p_until is null or p_until <= v_today or p_until > v_today + 30 then raise exception 'Choose a day in the next 30 days'; end if;
    update new_staff set decision = 'more_time', decided_on = v_today, decision_note = trim(p_note), until = p_until where profile_id = p_person;
    update new_staff_steps set due = greatest(due, p_until), late_level = 0 where profile_id = p_person and done_at is null;
    perform check_first_days(p_person);
  elsif p_decision in ('ready', 'stopped') then
    update new_staff set decision = p_decision, decided_on = v_today, decision_note = trim(p_note), closed_at = now() where profile_id = p_person;
    update tasks t set completed = true, completed_at = now(), auto_completed = true from new_staff_steps s where s.task_id = t.id and s.profile_id = p_person and s.key = 'one_on_one' and p_decision = 'ready';
    update new_staff_steps set done_at = now() where profile_id = p_person and key = 'one_on_one' and p_decision = 'ready';
    delete from tasks t using new_staff_steps s where s.task_id = t.id and s.profile_id = p_person and s.done_at is null and not t.completed;
  else raise exception 'Choose ready or more time'; end if;
end $$;

revoke all on function public.new_staff_row(), public.check_first_days(uuid), public.shift_calls_saved(uuid), public.guard_own_profile() from public, anon, authenticated;
grant execute on function public.check_first_days(uuid) to service_role;
do $$
declare f text;
begin
  foreach f in array array['start_first_days()', 'save_tour_step(int)', 'finish_tour(jsonb, boolean, int)', 'saw_my_score()', 'decide_first_days(uuid, text, text, date)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;

-- As before, and: a new person's score does not count until they are ready.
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
    v := v || jsonb_build_object('week', v_week, 'score', v_score, 'learning', v_week < (select score_from from cc_settings)
             or exists (select 1 from new_staff n where n.profile_id = p_agent and v_week <= coalesce((n.closed_at at time zone 'Africa/Kigali')::date, v_today)), 'lines', v_lines);
  end loop;
  return v;
end $$;

insert into notification_rules (key, label, description, schedule_label, audience, phase, sort_order, area, in_app, email, delivery) values
  ('first_days_late', 'New colleague: a step is late', 'One day late: the person. Two days: their head. Three days: Administration.', 'From 08:00, when a step is late', array['actor'], 4, 652, 'Call Center tickets', true, true, 'instant')
on conflict (key) do nothing;
