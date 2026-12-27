-- The page of the person in charge of IT (MD, 27 Dec 2026). Almost nothing to
-- write: the work comes from GitHub (it_commits), what is urgent comes from the
-- other pages, and the app is watched every five minutes. The person says one
-- line when something is finished or in the way. Administration says what is live.
begin;

create table if not exists public.it_log (
  id uuid primary key default gen_random_uuid(), kind text not null check (kind in ('done', 'note', 'stuck')), body text not null check (length(body) between 3 and 400),
  by_id uuid references public.profiles(id) on delete set null default auth.uid(), at timestamptz not null default now(),
  reply text, answered_at timestamptz, answered_by uuid references public.profiles(id) on delete set null
);
create index if not exists it_log_at on public.it_log (at desc);
create table if not exists public.it_first (
  id uuid primary key default gen_random_uuid(), title text not null check (length(title) between 4 and 120), state text not null default 'open' check (state in ('open', 'ready', 'live', 'dropped')),
  note text, by_id uuid references public.profiles(id) on delete set null default auth.uid(), created_at timestamptz not null default now(), ready_at timestamptz, closed_at timestamptz
);
create table if not exists public.it_watch (one boolean primary key default true check (one), down_since timestamptz, told_at timestamptz);
insert into it_watch (one) values (true) on conflict do nothing;
alter table public.it_issues add column if not exists live_check text check (live_check in ('live', 'working', 'not_yet')), add column if not exists live_hint text, add column if not exists live_checked_at timestamptz, add column if not exists live_checked_by uuid references public.profiles(id) on delete set null;

do $$
declare t text;
begin
  foreach t in array array['it_log', 'it_first', 'it_watch'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('drop policy if exists login_code_required on public.%I', t);
    execute format('create policy login_code_required on public.%I as restrictive for all to authenticated using ((select login_ok())) with check ((select login_ok()))', t);
  end loop;
end $$;

create or replace function public.it_holder() returns uuid language sql stable security definer set search_path to 'public' as $$ select profile_id from responsibilities where key = 'route_it' $$;
create or replace function public.it_hand() returns boolean language sql stable security definer set search_path to 'public' as $$ select login_ok() and (is_managing_director() or holds_duty('route_it')) $$;
-- The person in charge of IT answers the requests too, not only the "head" in it_members.
create or replace function public.is_it_lead() returns boolean language sql stable security definer set search_path to 'public' as $$
  select is_managing_director() or holds_duty('route_it') or exists (select 1 from it_members where profile_id = auth.uid() and role in ('head', 'md')) $$;

-- Saves in GitHub of the person in charge: by the linked account, or by the first name written in git.
create or replace function public.it_saves(p_from date) returns table (day date, message text, at timestamptz, url text, repo text)
language sql stable security definer set search_path to 'public' as $$
  select (c.committed_at at time zone 'Africa/Kigali')::date, split_part(c.message, E'\n', 1), c.committed_at, c.url, c.repo
    from it_commits c join profiles p on p.id = it_holder()
   where (c.profile_id = p.id or (c.profile_id is null and lower(c.author_name) like lower(split_part(trim(p.full_name), ' ', 1)) || '%'))
     and c.message !~* '^merge' and (c.committed_at at time zone 'Africa/Kigali')::date >= p_from
$$;

create or replace function public.it_desk() returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare t date := kigali_today(); v uuid := it_holder(); wk date := kigali_today() - 6;
begin
  if not it_hand() then raise exception 'You cannot see this'; end if;
  return jsonb_build_object(
    'name', person_short(v), 'mine', v is not distinct from auth.uid(),
    'days', (select jsonb_agg(jsonb_build_object('d', g::date, 'n', (select count(*) from it_saves(t - 27) s where s.day = g::date)) order by g) from generate_series(t - 27, t, interval '1 day') g),
    'week', (select count(*) from it_saves(wk)), 'total', (select count(*) from it_saves('2026-10-15')),
    'areas', (select coalesce(jsonb_agg(jsonb_build_object('a', a, 'n', n) order by n desc), '[]') from (select coalesce(lower(substring(message from '^[a-zA-Z]+\(([^)]+)\)')), 'other') a, count(*) n from it_saves(wk) group by 1 order by 2 desc limit 6) x),
    'latest', (select coalesce(jsonb_agg(jsonb_build_object('m', message, 'at', at, 'url', url) order by at desc), '[]') from (select * from it_saves(t - 27) order by at desc limit 6) x),
    'github', (select max(taken_at) from it_health_snapshots where source = 'github' and ok),
    'app', (select jsonb_build_object('ok_at', s.last_ok_at, 'down', w.down_since) from it_watch w left join platform_sync_state s on s.key = 'trips' limit 1),
    'trips', (select jsonb_build_object('asked', count(*), 'done', count(*) filter (where status = 'completed')) from platform_trips where (coalesce(requested_at, created_at) at time zone 'Africa/Kigali')::date = t),
    'online', (select count(*) from platform_driver_status where is_online),
    'requests', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'details', i.details, 'who', person_short(i.submitted_by), 'at', i.submitted_at) order by i.submitted_at), '[]') from it_inbox i where i.status = 'new'),
    'refunds', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.customer_name, 'amount', r.amount, 'state', r.status, 'at', coalesce(r.decided_at, r.requested_at)) order by r.requested_at), '[]') from refund_requests r where r.status in ('requested', 'approved') and exists (select 1 from responsibilities where key = 'refund_approver' and profile_id = v)),
    'cases', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'ref', c.reference, 'name', c.caller_name, 'what', left(coalesce(c.situation, c.details), 120), 'at', coalesce(c.assigned_at, c.created_at), 'urgent', c.priority in ('emergency', 'urgent')) order by c.created_at), '[]') from call_tickets c where c.assignee_id = v and c.status in ('open', 'in_progress', 'waiting_on_caller')),
    'first', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'title', f.title, 'state', f.state, 'note', f.note, 'ready_at', f.ready_at) order by f.created_at), '[]') from it_first f where f.state in ('open', 'ready')),
    'said', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'body', l.body, 'at', l.at, 'reply', l.reply, 'answered_at', l.answered_at) order by l.at desc), '[]') from (select * from it_log order by (kind = 'stuck' and answered_at is null) desc, at desc limit 6) l),
    'live_left', (select count(*) from it_issues where status not in ('done', 'wont_do') and live_check is null));
end $$;

create or replace function public.it_say(p_kind text, p_body text) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid; b text := trim(coalesce(p_body, ''));
begin
  if not it_hand() then raise exception 'Only the person in charge of IT writes here'; end if;
  if p_kind is null or p_kind not in ('done', 'note', 'stuck') then raise exception 'Choose what it is'; end if;
  if length(b) < 3 then raise exception 'Write a few words'; end if;
  if length(b) > 400 then raise exception 'Keep it short: 400 letters at most'; end if;
  insert into it_log (kind, body, by_id) values (p_kind, b, auth.uid()) returning id into v_id;
  if p_kind = 'stuck' then insert into notification_events (rule_key, payload) values ('it_stuck', jsonb_build_object('id', v_id, 'text', b, 'who', person_short(auth.uid()))); end if;
  return v_id;
end $$;

create or replace function public.it_answer(p_id uuid, p_reply text) returns void language plpgsql security definer set search_path to 'public' as $$
declare l it_log;
begin
  if not (login_ok() and is_managing_director()) then raise exception 'Only Administration answers this'; end if;
  if length(trim(coalesce(p_reply, ''))) < 2 then raise exception 'Write the answer'; end if;
  update it_log set reply = left(trim(p_reply), 400), answered_at = now(), answered_by = auth.uid() where id = p_id and kind = 'stuck' and answered_at is null returning * into l;
  if l.id is null then raise exception 'This one is already answered'; end if;
  perform tell_person(l.by_id, 'Administration answered: ' || left(trim(p_reply), 160), left(trim(p_reply), 400), 'it_desk');
end $$;

create or replace function public.it_first_save(p_title text) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid;
begin
  if not it_hand() then raise exception 'Only the person in charge of IT writes here'; end if;
  if length(trim(coalesce(p_title, ''))) not between 4 and 120 then raise exception 'One short line, please'; end if;
  perform pg_advisory_xact_lock(hashtext('it_first'));
  if (select count(*) from it_first where state = 'open') >= 3 then raise exception 'Three is the most. Finish or remove one first'; end if;
  insert into it_first (title, by_id) values (trim(p_title), auth.uid()) returning id into v_id;
  return v_id;
end $$;

create or replace function public.it_first_move(p_id uuid, p_to text, p_note text default null) returns void language plpgsql security definer set search_path to 'public' as $$
declare f it_first; md boolean := is_managing_director();
begin
  if not it_hand() then raise exception 'Only the person in charge of IT changes this'; end if;
  select * into f from it_first where id = p_id for update;
  if f.id is null or f.state not in ('open', 'ready') then raise exception 'This one is already closed'; end if;
  if p_to = 'ready' and f.state = 'open' then
    update it_first set state = 'ready', ready_at = now(), note = null where id = p_id;
    insert into it_log (kind, body, by_id) values ('done', f.title, auth.uid());
  elsif p_to = 'dropped' and f.state = 'open' then update it_first set state = 'dropped', closed_at = now() where id = p_id;
  elsif p_to in ('live', 'open') and f.state = 'ready' then
    if not md then raise exception 'Administration says if it is live'; end if;
    if p_to = 'open' and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Say what does not work yet'; end if;
    update it_first set state = p_to, note = left(nullif(trim(p_note), ''), 300), closed_at = case when p_to = 'live' then now() end, ready_at = case when p_to = 'live' then ready_at end where id = p_id;
    if it_holder() is distinct from auth.uid() then perform tell_person(it_holder(), case when p_to = 'live' then 'Live: ' || f.title else 'Not yet: ' || f.title end, coalesce(nullif(trim(p_note), ''), 'Seen working. Thank you'), 'it_desk'); end if;
  else raise exception 'This cannot be done now'; end if;
end $$;

create or replace function public.answer_it_request(p_id uuid, p_answer text, p_note text default null) returns void language plpgsql security definer set search_path to 'public' as $$
declare i it_inbox; n text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not it_hand() then raise exception 'Only the person in charge of IT answers this'; end if;
  if p_answer is null or p_answer not in ('solved', 'yes', 'later', 'no') then raise exception 'Choose the answer'; end if;
  if p_answer <> 'yes' and (n is null or length(n) < 3) then raise exception 'Write one line. The person who asked will read it'; end if;
  select * into i from it_inbox where id = p_id for update;
  if i.id is null or i.status <> 'new' then raise exception 'This one is already answered'; end if;
  if p_answer in ('yes', 'solved') then
    perform triage_it_inbox(p_id, 'accept', jsonb_build_object('assignee_id', it_holder(), 'priority', 'p1'), null, n);
    if p_answer = 'solved' then update it_issues set status = 'done' where id = (select issue_id from it_inbox where id = p_id); end if;
  else perform triage_it_inbox(p_id, case p_answer when 'later' then 'park' else 'decline' end, null, null, n); end if;
  if i.submitted_by is not null and i.submitted_by <> auth.uid() then
    perform tell_person(i.submitted_by, case p_answer when 'solved' then 'Solved: ' when 'yes' then 'IT is on it: ' when 'later' then 'Later: ' else 'Not possible: ' end || left(i.title, 120), coalesce(n, 'You will hear when it works'), 'it_desk');
  end if;
end $$;

-- "Is it live?": one press for each job of the old list.
create or replace function public.it_mark(p_issue bigint, p_state text) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not it_hand() then raise exception 'Only Administration or the person in charge of IT says this'; end if;
  if p_state is null or p_state not in ('live', 'working', 'not_yet') then raise exception 'Choose one'; end if;
  update it_issues set live_check = p_state, live_checked_at = now(), live_checked_by = auth.uid(),
      status = case p_state when 'live' then 'done' when 'working' then 'testing' else case when status in ('done', 'testing') then 'backlog' else status end end
   where id = p_issue and status <> 'wont_do';
  if not found then raise exception 'This job is not on the list any more'; end if;
end $$;

-- The Kivu Ride app, watched through the copy of its trips (every two minutes).
create or replace function public.it_tick() returns int language plpgsql security definer set search_path to 'public' as $$
declare s platform_sync_state; w it_watch; n int := 0;
begin
  select * into s from platform_sync_state where key = 'trips';
  select * into w from it_watch for update;
  if s.key is null then return 0; end if;
  if s.last_ok_at < now() - interval '12 minutes' then
    if w.down_since is null then
      update it_watch set down_since = s.last_ok_at, told_at = now();
      insert into notification_events (rule_key, payload) values ('it_app_down', jsonb_build_object('since', to_char(s.last_ok_at at time zone 'Africa/Kigali', 'HH24:MI'))); n := 1;
    end if;
  elsif w.down_since is not null then
    insert into notification_events (rule_key, payload) values ('it_app_back', jsonb_build_object('since', to_char(w.down_since at time zone 'Africa/Kigali', 'HH24:MI'), 'back', to_char(s.last_ok_at at time zone 'Africa/Kigali', 'HH24:MI'))); n := 1;
    update it_watch set down_since = null, told_at = null;
  end if;
  return n;
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure::text sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('it_holder', 'it_hand', 'it_saves', 'it_desk', 'it_say', 'it_answer', 'it_first_save', 'it_first_move', 'answer_it_request', 'it_mark', 'it_tick') loop
    execute 'revoke all on function ' || f.sig || ' from public, anon, authenticated';
    if f.proname = 'it_tick' then execute 'grant execute on function ' || f.sig || ' to service_role';
    elsif f.proname not in ('it_holder', 'it_saves') then execute 'grant execute on function ' || f.sig || ' to authenticated'; end if;
  end loop;
end $$;

insert into notification_rules (key, label, description, schedule_label, audience, phase, sort_order, area, in_app, email, delivery) values
  ('it_stuck', 'IT: something is in the way', 'The person in charge of IT needs Administration.', 'At once', array['md'], 4, 720, 'IT', true, true, 'instant'),
  ('it_app_down', 'IT: the Kivu Ride app does not answer', 'Twelve minutes without an answer.', 'At once', array['md', 'resp:route_it', 'resp:route_call_center'], 4, 721, 'IT', true, true, 'instant'),
  ('it_app_back', 'IT: the Kivu Ride app answers again', 'After an alert.', 'At once', array['md', 'resp:route_it', 'resp:route_call_center'], 4, 722, 'IT', true, true, 'instant')
on conflict (key) do nothing;

-- Asked twice a day for six weeks and never answered: GitHub tells it now.
update it_members set checks_in = false where checks_in;
update recurring_tasks set is_active = false where target_duty = 'route_it' and is_active and title in ('Test the driver and passenger apps: login, booking, payment', 'Send the team a short note on what changed in the apps this week');
commit;
