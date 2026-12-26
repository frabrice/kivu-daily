/*
# Communications: answers, messages, car owners and team news (MD, 26 Dec 2026)

1. One list of people who wait for an answer. Any agent passes a question on;
   a department is asked with a time; accidents, danger and press go to the
   head of the Call Center and Administration only.
2. A book of good answers. Mr. Kivu uses the ones that are approved.
3. Ready messages. A new text needs the head of the Call Center, or
   Administration when it is about money or rules, or goes to all car owners.
   SMS stays off until Administration sets a price and a monthly limit.
4. Weekly news to each car owner. The money must be checked first.
5. News to the team, with who has read it.
6. The score of the person in charge counts this from 10 January 2027.
Undo: supabase/undo/communications.sql
*/
begin;

-- ============================================================ tables
create table if not exists public.comm_settings (
  one boolean primary key default true check (one), score_from date not null default date '2027-01-10',
  sms_price numeric check (sms_price > 0 and sms_price <= 1000), sms_limit numeric check (sms_limit >= 0 and sms_limit <= 5000000),
  updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now()
);
insert into public.comm_settings (one) values (true) on conflict do nothing;

create table if not exists public.comm_asks (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('whatsapp', 'phone', 'email', 'mr_kivu', 'other')),
  from_kind text not null check (from_kind in ('customer', 'driver', 'owner', 'client', 'other')),
  name text, phone text, email text,
  topic text not null check (topic in ('booking', 'fare', 'app', 'lost', 'driver', 'car', 'money', 'fine', 'join', 'other')),
  question text not null check (length(question) between 3 and 2000),
  urgent text check (urgent in ('danger', 'press', 'leaving')),
  created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now(),
  due_at timestamptz not null,
  with_key text references public.responsibilities(key), with_note text, with_at timestamptz, with_by uuid references public.profiles(id) on delete set null, with_task uuid references public.tasks(id) on delete set null,
  with_reply text, with_replied_at timestamptz, with_replied_by uuid references public.profiles(id) on delete set null,
  answer text, answered_at timestamptz, answered_by uuid references public.profiles(id) on delete set null
);
create index if not exists comm_asks_open on public.comm_asks (due_at) where answered_at is null;
create index if not exists comm_asks_created on public.comm_asks (created_at desc);

-- Simple questions answered at once: one press, no form.
create table if not exists public.comm_counts (day date not null, agent_id uuid not null references public.profiles(id) on delete cascade, n int not null default 0 check (n between 0 and 500), primary key (day, agent_id));

create table if not exists public.comm_answers (
  id uuid primary key default gen_random_uuid(),
  topic text not null check (topic in ('booking', 'fare', 'app', 'lost', 'driver', 'car', 'money', 'fine', 'join', 'other')),
  question text not null check (length(question) between 5 and 300), rw text, en text, fr text,
  sensitive boolean not null default false, for_mr_kivu boolean not null default true,
  state text not null default 'live' check (state in ('waiting', 'live', 'returned', 'old')),
  note text, replaces uuid references public.comm_answers(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now(),
  decided_by uuid references public.profiles(id) on delete set null, decided_at timestamptz,
  check (coalesce(rw, en, fr) is not null)
);

create table if not exists public.comm_texts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 3 and 80), audience text not null check (audience in ('drivers', 'app_drivers', 'owners', 'clients')),
  about text not null default 'general' check (about in ('general', 'rules', 'money')),
  rw text, en text, fr text,
  state text not null check (state in ('waiting_head', 'waiting_md', 'live', 'returned', 'old')),
  note text, replaces uuid references public.comm_texts(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now(),
  decided_by uuid references public.profiles(id) on delete set null, decided_at timestamptz,
  check (coalesce(rw, en, fr) is not null)
);

create table if not exists public.comm_sends (
  id uuid primary key default gen_random_uuid(),
  text_id uuid references public.comm_texts(id) on delete set null, title text not null,
  audience text not null check (audience in ('drivers', 'app_drivers', 'owners', 'clients', 'owner_news', 'test')),
  channel text not null check (channel in ('sms', 'email')),
  send_at timestamptz not null default now(), status text not null default 'planned' check (status in ('planned', 'sending', 'sent', 'stopped')),
  cost numeric not null default 0, created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now(), finished_at timestamptz
);
create index if not exists comm_sends_open on public.comm_sends (send_at) where status in ('planned', 'sending');
create table if not exists public.comm_send_people (
  id uuid primary key default gen_random_uuid(),
  send_id uuid not null references public.comm_sends(id) on delete cascade,
  person_id uuid, name text not null, address text not null, lang text not null, body text not null, parts int not null default 1,
  status text not null default 'waiting' check (status in ('waiting', 'sending', 'sent', 'failed')), error text, at timestamptz,
  unique (send_id, address)
);
create index if not exists comm_send_people_waiting on public.comm_send_people (send_id) where status in ('waiting', 'sending');
create index if not exists comm_send_people_address on public.comm_send_people (address, at desc);
create table if not exists public.comm_stops (address text primary key, why text, by_id uuid references public.profiles(id) on delete set null, at timestamptz not null default now());

create table if not exists public.owner_news (
  id uuid primary key default gen_random_uuid(),
  week_start date not null check (extract(dow from week_start) = 0), owner_id uuid not null references public.vehicle_owners(id) on delete cascade,
  money jsonb, note text, checked_by uuid references public.profiles(id) on delete set null, checked_at timestamptz,
  sent_at timestamptz, sent_how text check (sent_how in ('email', 'whatsapp')), sent_by uuid references public.profiles(id) on delete set null, send_id uuid references public.comm_sends(id) on delete set null,
  unique (week_start, owner_id)
);
create table if not exists public.owner_calls (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.vehicle_owners(id) on delete cascade, reached boolean not null, note text,
  letter boolean, meeting boolean, wrong_phone text, by_id uuid references public.profiles(id) on delete set null, at timestamptz not null default now()
);
create index if not exists owner_calls_owner on public.owner_calls (owner_id, at desc);
create table if not exists public.comm_months (month date primary key check (extract(day from month) = 1), change text not null, by_id uuid references public.profiles(id) on delete set null, at timestamptz not null default now());

create table if not exists public.announcement_reads (announcement_id uuid not null references public.announcements(id) on delete cascade, profile_id uuid not null references public.profiles(id) on delete cascade, at timestamptz not null default now(), primary key (announcement_id, profile_id));

-- Everything is read and written through functions: no table is open to the app.
do $$
declare t text;
begin
  foreach t in array array['comm_settings', 'comm_asks', 'comm_counts', 'comm_answers', 'comm_texts', 'comm_sends', 'comm_send_people', 'comm_stops', 'owner_news', 'owner_calls', 'comm_months', 'announcement_reads'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists login_code_required on public.%I', t);
    execute format('create policy login_code_required on public.%I as restrictive for all to authenticated using ((select login_ok())) with check ((select login_ok()))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ============================================================ who, and when
create or replace function public.comm_holder() returns uuid language sql stable security definer set search_path to 'public' as $$ select profile_id from responsibilities where key = 'communications' $$;
-- The person in charge, the head of the Call Center, and Administration.
create or replace function public.comm_lead() returns boolean language sql stable security definer set search_path to 'public' as $$ select login_ok() and (is_managing_director() or is_cc_head() or holds_duty('communications')) $$;
-- Whoever may see a car owner's name and phone: not the head, not the agents.
create or replace function public.comm_owner_staff() returns boolean language sql stable security definer set search_path to 'public' as $$ select login_ok() and (fleet_money_staff() or holds_duty('communications')) $$;

-- The same day; the next noon when it came after 17:00; after the rest day when there is one.
create or replace function public.comm_due(p_at timestamptz) returns timestamptz language plpgsql stable security definer set search_path to 'public' as $$
declare v_who uuid := comm_holder(); l timestamp := p_at at time zone 'Africa/Kigali'; d date := l::date; v_next boolean := extract(hour from l) >= 17; i int; s text;
begin
  if v_next then d := d + 1; end if;
  for i in 1 .. 4 loop
    exit when not exists (select 1 from call_center_rota where day = d); -- no plan for that day
    select slot into s from call_center_rota where day = d and agent_id = v_who order by slot limit 1;
    if s = 'night' then return ((d + 1) + time '08:00') at time zone 'Africa/Kigali'; end if; -- the end of the night shift
    exit when s is not null;
    d := d + 1; v_next := true;
  end loop;
  return (d + case when v_next then time '12:00' else time '20:00' end) at time zone 'Africa/Kigali';
end $$;

create or replace function public.comm_phone(p text) returns text language sql immutable as $$
  select case when d ~ '^07[2389][0-9]{7}$' then '25' || d when d ~ '^7[2389][0-9]{7}$' then '250' || d when d ~ '^2507[2389][0-9]{7}$' then d end from (select regexp_replace(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '^00', '') d) x
$$;
-- How many SMS a text costs: letters outside the simple alphabet make it longer.
create or replace function public.sms_parts(p text) returns int language sql immutable as $$
  select case when p ~ '^[A-Za-z0-9 \n\r@£$¥èéùìòÇØøÅå_ÆæßÉ!"#%&''()*+,./:;<=>?¡ÄÖÑÜ§¿äöñüà-]*$' then case when length(p) <= 160 then 1 else ceil(length(p) / 153.0)::int end else case when length(p) <= 70 then 1 else ceil(length(p) / 67.0)::int end end
$$;

-- ============================================================ 1. people who wait
create or replace function public.add_comm_ask(p jsonb) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid; v_who uuid := comm_holder(); v_name text := nullif(left(trim(p->>'name'), 120), ''); v_urgent text := nullif(p->>'urgent', '');
begin
  if not (login_ok() and (comm_lead() or coalesce(current_department_slug() = 'call_center', false))) then raise exception 'Only the Call Center passes a question on'; end if;
  if length(trim(coalesce(p->>'question', ''))) < 3 then raise exception 'Write what the person asks'; end if;
  if nullif(trim(p->>'phone'), '') is null and nullif(trim(p->>'email'), '') is null then raise exception 'Add a phone number or an email, so we can answer'; end if;
  insert into comm_asks (source, from_kind, name, phone, email, topic, question, urgent, created_by, due_at)
    values (coalesce(nullif(p->>'source', ''), 'whatsapp'), coalesce(nullif(p->>'from_kind', ''), 'customer'), v_name, nullif(left(trim(p->>'phone'), 30), ''), nullif(left(trim(p->>'email'), 200), ''), coalesce(nullif(p->>'topic', ''), 'other'), left(trim(p->>'question'), 2000), v_urgent, auth.uid(), comm_due(now()))
    returning id into v_id;
  if v_urgent is not null then insert into notification_events (rule_key, payload) values ('comm_urgent', jsonb_build_object('ask_id', v_id, 'actor_id', auth.uid())); end if;
  perform tell_person(v_who, 'Someone waits for an answer', coalesce(v_name, 'No name') || ': ' || left(trim(p->>'question'), 160), 'messages');
  -- A car owner on a day the person in charge does not work: the head takes it.
  if p->>'from_kind' = 'owner' and exists (select 1 from call_center_rota where day = kigali_today()) and not exists (select 1 from call_center_rota where day = kigali_today() and agent_id = v_who) then
    perform tell_person((select profile_id from responsibilities where key = 'route_call_center'), 'A car owner waits for an answer', coalesce(v_name, 'No name') || ': ' || left(trim(p->>'question'), 160), 'messages');
  end if;
  return v_id;
end $$;

create or replace function public.ask_comm_dept(p_id uuid, p_key text, p_note text default null) returns void language plpgsql security definer set search_path to 'public' as $$
declare a comm_asks; v_to uuid; v_task uuid;
begin
  if not comm_lead() then raise exception 'Only the person in charge of messages can do this'; end if;
  select * into a from comm_asks where id = p_id and answered_at is null for update;
  if not found then raise exception 'This one is already answered'; end if;
  if a.with_key is not null and a.with_replied_at is null then raise exception 'Another person is already asked'; end if;
  if p_key not in ('car_recovery', 'fines_tracker', 'driver_success', 'route_it', 'refund_approver', 'internal_transport', 'route_md') then raise exception 'Choose who can answer'; end if;
  select profile_id into v_to from responsibilities where key = p_key;
  if v_to is null then raise exception 'Nobody holds this role now'; end if;
  if v_to = auth.uid() then raise exception 'This is your own role: you can answer it yourself'; end if;
  insert into tasks (user_id, title, description, date, assigned_by, priority, link_path, link_label)
    values (v_to, 'Answer a question from ' || coalesce(a.name, 'someone who wrote to us'), left(a.question, 500) || coalesce(E'\n' || nullif(trim(p_note), ''), ''), case when extract(hour from now() at time zone 'Africa/Kigali') >= 16 then kigali_today() + 1 else kigali_today() end, auth.uid(), 'high', '/call-center/messages?m=' || a.id, 'Answer')
    returning id into v_task;
  update comm_asks set with_key = p_key, with_note = nullif(left(trim(p_note), 500), ''), with_at = now(), with_by = auth.uid(), with_task = v_task, with_reply = null, with_replied_at = null, with_replied_by = null where id = p_id;
  perform tell_person(v_to, 'We need your answer', left(a.question, 200), 'messages');
end $$;

create or replace function public.reply_comm_ask(p_id uuid, p_reply text) returns void language plpgsql security definer set search_path to 'public' as $$
declare a comm_asks;
begin
  select * into a from comm_asks where id = p_id and answered_at is null and with_key is not null and with_replied_at is null for update;
  if not found then raise exception 'This question is no longer waiting for you'; end if;
  if not (login_ok() and (is_managing_director() or holds_duty(a.with_key))) then raise exception 'This question is for another person'; end if;
  if length(trim(coalesce(p_reply, ''))) < 2 then raise exception 'Write the answer'; end if;
  -- The time a department needed does not count against the person who asked.
  update comm_asks set with_reply = left(trim(p_reply), 2000), with_replied_at = now(), with_replied_by = auth.uid(), due_at = greatest(due_at, now() + interval '4 hours') where id = p_id;
  update tasks set completed = true, completed_at = now() where id = a.with_task and not completed;
  perform tell_person(a.with_by, 'Your question is answered', left(trim(p_reply), 200), 'messages');
end $$;

create or replace function public.answer_comm_ask(p_id uuid, p_answer text) returns void language plpgsql security definer set search_path to 'public' as $$
declare a comm_asks;
begin
  select * into a from comm_asks where id = p_id and answered_at is null for update;
  if not found then raise exception 'This one is already answered'; end if;
  if not comm_lead() then raise exception 'Only the person in charge of messages can do this'; end if;
  if a.urgent in ('danger', 'press') and not (is_managing_director() or is_cc_head()) then raise exception 'The head of the Call Center or Administration answers this one'; end if;
  if length(trim(coalesce(p_answer, ''))) < 2 then raise exception 'Write what you answered'; end if;
  update comm_asks set answer = left(trim(p_answer), 2000), answered_at = now(), answered_by = auth.uid() where id = p_id;
  update tasks set completed = true, completed_at = now() where id = a.with_task and not completed;
  perform tell_person(a.created_by, 'Answered: ' || coalesce(a.name, 'the person you passed on'), left(trim(p_answer), 200), 'messages');
end $$;

create or replace function public.count_comm(p_by int) returns int language plpgsql security definer set search_path to 'public' as $$
declare v int;
begin
  if not (login_ok() and coalesce(current_department_slug() = 'call_center', false)) then raise exception 'Only the Call Center counts messages'; end if;
  if p_by not in (1, -1) then raise exception 'One at a time'; end if;
  insert into comm_counts (day, agent_id, n) values (kigali_today(), auth.uid(), greatest(p_by, 0)) on conflict (day, agent_id) do update set n = greatest(comm_counts.n + p_by, 0) returning n into v;
  return v;
end $$;

-- A question Mr. Kivu could not answer. Only the WhatsApp function calls this.
create or replace function public.mr_kivu_pass_question(p jsonb) returns boolean language plpgsql security definer set search_path to 'public' as $$
declare v_phone text := left(trim(p->>'phone'), 30); v_q text := left(trim(p->>'question'), 1500);
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Only the system writes this'; end if;
  if length(coalesce(v_q, '')) < 3 or v_phone is null then return false; end if;
  -- One open question per number is enough, and three a day at most.
  if exists (select 1 from comm_asks where source = 'mr_kivu' and phone = v_phone and answered_at is null and created_at > now() - interval '24 hours') then return true; end if;
  if (select count(*) from comm_asks where source = 'mr_kivu' and phone = v_phone and created_at > now() - interval '24 hours') >= 3 then return false; end if;
  insert into comm_asks (source, from_kind, name, phone, topic, question, due_at)
    values ('mr_kivu', case when p->>'kind' in ('driver', 'owner') then p->>'kind' else 'customer' end, nullif(left(trim(p->>'name'), 120), ''), v_phone, case when p->>'topic' in ('booking', 'fare', 'app', 'lost', 'driver', 'car', 'money', 'fine', 'join') then p->>'topic' else 'other' end, v_q, comm_due(now()));
  perform tell_person(comm_holder(), 'Mr. Kivu could not answer', left(v_q, 200), 'messages');
  return true;
end $$;

-- ============================================================ 2. good answers
create or replace function public.save_good_answer(p jsonb) returns text language plpgsql security definer set search_path to 'public' as $$
declare v_old uuid := nullif(p->>'id', '')::uuid; o comm_answers; v_sens boolean := coalesce((p->>'sensitive')::boolean, false) or p->>'topic' in ('money', 'fine'); v_state text;
begin
  if not comm_lead() then raise exception 'Only the person in charge of messages can do this'; end if;
  if length(trim(coalesce(p->>'question', ''))) < 5 then raise exception 'Write the question people ask'; end if;
  if coalesce(nullif(trim(p->>'rw'), ''), nullif(trim(p->>'en'), ''), nullif(trim(p->>'fr'), '')) is null then raise exception 'Write the answer in at least one language'; end if;
  if v_old is not null then select * into o from comm_answers where id = v_old and state <> 'old'; if not found then raise exception 'This answer was changed. Reload the page'; end if; v_sens := v_sens or o.sensitive; end if;
  v_state := case when v_sens and not is_managing_director() then 'waiting' else 'live' end;
  insert into comm_answers (topic, question, rw, en, fr, sensitive, for_mr_kivu, state, replaces, created_by, decided_by, decided_at)
    values (coalesce(nullif(p->>'topic', ''), 'other'), left(trim(p->>'question'), 300), nullif(left(trim(p->>'rw'), 1500), ''), nullif(left(trim(p->>'en'), 1500), ''), nullif(left(trim(p->>'fr'), 1500), ''), v_sens, coalesce((p->>'for_mr_kivu')::boolean, true), v_state, v_old, auth.uid(), case when v_state = 'live' then auth.uid() end, case when v_state = 'live' then now() end);
  if v_old is not null and (v_state = 'live' or o.state <> 'live') then update comm_answers set state = 'old' where id = v_old; end if;
  if v_state = 'waiting' then perform tell_person((select profile_id from responsibilities where key = 'route_md'), 'A good answer waits for your yes', left(trim(p->>'question'), 200), 'messages'); end if;
  return v_state;
end $$;

create or replace function public.decide_good_answer(p_id uuid, p_yes boolean, p_note text default null) returns void language plpgsql security definer set search_path to 'public' as $$
declare a comm_answers;
begin
  if not (login_ok() and is_managing_director()) then raise exception 'Only Administration decides this'; end if;
  select * into a from comm_answers where id = p_id and state = 'waiting' for update;
  if not found then raise exception 'This was already decided'; end if;
  if not p_yes and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Say what to change, in a few words'; end if;
  update comm_answers set state = case when p_yes then 'live' else 'returned' end, note = nullif(trim(p_note), ''), decided_by = auth.uid(), decided_at = now() where id = p_id;
  if p_yes and a.replaces is not null then update comm_answers set state = 'old' where id = a.replaces; end if;
  perform tell_person(a.created_by, case when p_yes then 'Your answer is approved' else 'Change your answer' end, coalesce(nullif(trim(p_note), ''), a.question), 'messages');
end $$;
create or replace function public.drop_good_answer(p_id uuid) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not comm_lead() then raise exception 'Only the person in charge of messages can do this'; end if;
  update comm_answers set state = 'old' where id = p_id and state <> 'old';
end $$;

create or replace function public.message_board() returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_lead boolean := comm_lead(); v_me uuid := auth.uid(); v_cc boolean := coalesce(current_department_slug() = 'call_center', false); v_keys text[];
begin
  if not login_ok() then raise exception 'Sign in first'; end if;
  select coalesce(array_agg(key), '{}') into v_keys from responsibilities where profile_id = v_me;
  return jsonb_build_object('lead', v_lead, 'agent', v_cc, 'md', is_managing_director(), 'head', is_cc_head(), 'me', v_me, 'holder', (select trim(full_name) from profiles where id = comm_holder()), 'holds', holds_duty('communications'),
    'asks', (select coalesce(jsonb_agg(x order by x->>'answered_at' desc nulls first, x->>'due_at'), '[]') from (
      select to_jsonb(a) - 'with_task' - 'with_by' - 'with_replied_by' || jsonb_build_object('by', trim(c.full_name), 'with_name', trim(w.full_name), 'with_label', r.label, 'answered_name', trim(d.full_name), 'mine', a.with_key = any (v_keys) and a.with_replied_at is null) x
        from comm_asks a left join profiles c on c.id = a.created_by left join responsibilities r on r.key = a.with_key left join profiles w on w.id = r.profile_id left join profiles d on d.id = a.answered_by
       where (a.answered_at is null or a.answered_at > now() - interval '30 days') and (v_lead or a.created_by = v_me or a.with_key = any (v_keys))
       order by a.answered_at desc nulls first, a.due_at limit 300) q),
    'answers', case when v_lead or v_cc then (select coalesce(jsonb_agg(to_jsonb(a) || jsonb_build_object('by', trim(c.full_name)) order by a.state = 'waiting' desc, a.topic, a.question), '[]') from comm_answers a left join profiles c on c.id = a.created_by where a.state = 'live' or (v_lead and a.state in ('waiting', 'returned'))) else '[]' end,
    'counted', (select n from comm_counts where day = kigali_today() and agent_id = v_me),
    'counts', case when v_lead then (select coalesce(sum(n), 0) from comm_counts where day > kigali_today() - 7) end,
    'topics', case when v_lead then (select coalesce(jsonb_object_agg(topic, n), '{}') from (select topic, count(*) n from comm_asks where created_at > now() - interval '30 days' group by 1) t) end,
    'change', case when v_lead then (select change from comm_months where month = date_trunc('month', kigali_today())::date) end);
end $$;

create or replace function public.save_month_change(p_text text) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not (login_ok() and holds_duty('communications')) then raise exception 'Only the person in charge of messages writes this'; end if;
  if length(trim(coalesce(p_text, ''))) < 5 then raise exception 'Write what we should change'; end if;
  insert into comm_months (month, change, by_id) values (date_trunc('month', kigali_today())::date, left(trim(p_text), 1000), auth.uid()) on conflict (month) do update set change = excluded.change, by_id = excluded.by_id, at = now();
end $$;

-- ============================================================ 3. ready messages
create or replace function public.save_comm_text(p jsonb) returns text language plpgsql security definer set search_path to 'public' as $$
declare v_old uuid := nullif(p->>'id', '')::uuid; o comm_texts; v_md boolean; v_state text; v_to uuid; l text;
begin
  if not comm_lead() then raise exception 'Only the person in charge of messages can do this'; end if;
  if length(trim(coalesce(p->>'title', ''))) < 3 then raise exception 'Give the message a short name'; end if;
  if coalesce(p->>'audience', '') not in ('drivers', 'app_drivers', 'owners', 'clients') then raise exception 'Choose who gets it'; end if;
  if coalesce(nullif(trim(p->>'rw'), ''), nullif(trim(p->>'en'), ''), nullif(trim(p->>'fr'), '')) is null then raise exception 'Write the message in at least one language'; end if;
  foreach l in array array['rw', 'en', 'fr'] loop
    if p->>'audience' in ('drivers', 'app_drivers') and length(coalesce(p->>l, '')) > 450 then raise exception 'An SMS must stay under 450 letters'; end if;
  end loop;
  if v_old is not null then select * into o from comm_texts where id = v_old and state <> 'old'; if not found then raise exception 'This message was changed. Reload the page'; end if; end if;
  v_md := p->>'about' in ('rules', 'money') or coalesce(o.about in ('rules', 'money'), false) or p->>'audience' = 'owners';
  v_state := case when is_managing_director() or (is_cc_head() and not v_md) then 'live' when v_md then 'waiting_md' else 'waiting_head' end;
  insert into comm_texts (title, audience, about, rw, en, fr, state, replaces, created_by, decided_by, decided_at)
    values (left(trim(p->>'title'), 80), p->>'audience', coalesce(nullif(p->>'about', ''), 'general'), nullif(left(trim(p->>'rw'), 5000), ''), nullif(left(trim(p->>'en'), 5000), ''), nullif(left(trim(p->>'fr'), 5000), ''), v_state, v_old, auth.uid(), case when v_state = 'live' then auth.uid() end, case when v_state = 'live' then now() end);
  if v_old is not null and (v_state = 'live' or o.state <> 'live') then update comm_texts set state = 'old' where id = v_old; end if;
  if v_state <> 'live' then
    select profile_id into v_to from responsibilities where key = case v_state when 'waiting_md' then 'route_md' else 'route_call_center' end;
    perform tell_person(v_to, 'A message waits for your yes', left(trim(p->>'title'), 80), 'write');
  end if;
  return v_state;
end $$;

create or replace function public.decide_comm_text(p_id uuid, p_yes boolean, p_note text default null) returns void language plpgsql security definer set search_path to 'public' as $$
declare t comm_texts;
begin
  select * into t from comm_texts where id = p_id and state in ('waiting_head', 'waiting_md') for update;
  if not found then raise exception 'This was already decided'; end if;
  if not (login_ok() and (is_managing_director() or (t.state = 'waiting_head' and is_cc_head()))) then raise exception 'Another person decides this'; end if;
  if not p_yes and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Say what to change, in a few words'; end if;
  update comm_texts set state = case when p_yes then 'live' else 'returned' end, note = nullif(trim(p_note), ''), decided_by = auth.uid(), decided_at = now() where id = p_id;
  if p_yes and t.replaces is not null then update comm_texts set state = 'old' where id = t.replaces; end if;
  perform tell_person(t.created_by, case when p_yes then 'Your message is approved' else 'Change your message' end, t.title || coalesce(': ' || nullif(trim(p_note), ''), ''), 'write');
end $$;
create or replace function public.drop_comm_text(p_id uuid) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not comm_lead() then raise exception 'Only the person in charge of messages can do this'; end if;
  update comm_texts set state = 'old' where id = p_id and state <> 'old';
end $$;

create or replace function public.set_sms_limit(p_price numeric, p_limit numeric) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not (login_ok() and is_managing_director()) then raise exception 'Only Administration sets the limit'; end if;
  if p_limit is not null and (p_price is null or p_price <= 0) then raise exception 'Write the price of one SMS first'; end if;
  update comm_settings set sms_price = p_price, sms_limit = p_limit, updated_by = auth.uid(), updated_at = now();
end $$;

-- Money for SMS in one month: what went out, and what is planned.
create or replace function public.sms_spent(p_month date) returns numeric language sql stable security definer set search_path to 'public' as $$
  select coalesce(sum(p.parts), 0) * coalesce((select sms_price from comm_settings), 0) from comm_send_people p join comm_sends s on s.id = p.send_id
   where s.channel = 'sms' and s.status <> 'stopped' and p.status <> 'failed' and (s.send_at at time zone 'Africa/Kigali') between date_trunc('month', p_month) and date_trunc('month', p_month) + interval '1 month' - interval '1 microsecond'
$$;

-- Who would get it now, each with an address and a language.
create or replace function public.comm_people(p_audience text) returns table (person_id uuid, name text, address text, lang text) language sql stable security definer set search_path to 'public' as $$
  select * from (
    select distinct on (address) person_id, name, address, lang from (
      select d.id person_id, trim(d.full_name) name, comm_phone(d.phone) address, 'rw' lang from drivers d where p_audience = 'drivers' and d.contract_status = 'active' and d.stage in ('active', 'flagged')
      union all select null, trim(s.full_name), comm_phone(s.phone), 'rw' from platform_driver_status s where p_audience = 'app_drivers' and s.is_approved and not coalesce(s.is_rejected, false) and s.last_seen_at > now() - interval '30 days'
      union all select o.id, trim(o.full_name), lower(trim(o.email)), coalesce(o.lang, 'en') from vehicle_owners o where p_audience = 'owners' and exists (select 1 from vehicles v where v.owner_id = o.id)
      union all select b.id, trim(b.name), lower(trim(b.billing_emails[1])), 'en' from business_clients b where p_audience = 'clients' and b.status = 'active'
    ) q where address is not null and address <> '' order by address
  ) z where not exists (select 1 from comm_stops x where x.address = z.address)
$$;

create or replace function public.send_comm_text(p_text uuid, p_fill jsonb default '{}', p_at timestamptz default null) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare t comm_texts; s comm_settings; v_id uuid := gen_random_uuid(); v_at timestamptz := greatest(coalesce(p_at, now()), now()); v_local timestamp; v_sms boolean; k text; v text; v_rw text; v_en text; v_fr text; n int; v_skip int; v_cost numeric := 0;
begin
  if not comm_lead() then raise exception 'Only the person in charge of messages can send'; end if;
  perform pg_advisory_xact_lock(hashtext('comm_send'));
  select * into t from comm_texts where id = p_text and state = 'live';
  if not found then raise exception 'This message is not approved yet'; end if;
  select * into s from comm_settings;
  v_sms := t.audience in ('drivers', 'app_drivers');
  v_local := v_at at time zone 'Africa/Kigali';
  if v_local::time < time '06:00' or v_local::time >= time '20:00' then raise exception 'Messages go out between 06:00 and 20:00. Choose another time'; end if;
  if v_local::date > kigali_today() + 14 then raise exception 'Choose a day in the next two weeks'; end if;
  if v_sms and (s.sms_price is null or s.sms_limit is null) then raise exception 'SMS is off. Administration sets the price and the monthly limit first'; end if;
  if v_sms and not exists (select 1 from comm_send_people p join comm_sends x on x.id = p.send_id where x.audience = 'test' and p.status = 'sent') then raise exception 'Send a test to your own phone first'; end if;
  if t.audience = 'app_drivers' and exists (select 1 from comm_sends where audience = 'app_drivers' and status <> 'stopped' and send_at > v_at - interval '7 days' and send_at < v_at + interval '7 days') then raise exception 'App drivers get one message a week at most'; end if;
  v_rw := coalesce(t.rw, t.en, t.fr); v_en := coalesce(t.en, t.fr, t.rw); v_fr := coalesce(t.fr, t.en, t.rw);
  for k, v in select key, left(trim(value), 80) from jsonb_each_text(coalesce(p_fill, '{}')) loop
    if v ~ '[{}]' then raise exception 'Remove { and } from "%"', k; end if;
    if v <> '' then v_rw := replace(v_rw, '{' || k || '}', v); v_en := replace(v_en, '{' || k || '}', v); v_fr := replace(v_fr, '{' || k || '}', v); end if;
  end loop;
  if v_rw || v_en || v_fr ~ '\{[^}]+\}' then raise exception 'Fill in %', substring(v_rw || v_en || v_fr from '\{([^}]+)\}'); end if;
  insert into comm_sends (id, text_id, title, audience, channel, send_at, created_by) values (v_id, t.id, t.title, t.audience, case when v_sms then 'sms' else 'email' end, v_at, auth.uid());
  -- One general message a day for each person, at most.
  insert into comm_send_people (send_id, person_id, name, address, lang, body, parts)
    select v_id, p.person_id, p.name, p.address, p.lang, x.body, case when v_sms then sms_parts(x.body) else 1 end
      from comm_people(t.audience) p cross join lateral (select case p.lang when 'rw' then v_rw when 'fr' then v_fr else v_en end body) x
     where not exists (select 1 from comm_send_people q join comm_sends r on r.id = q.send_id where q.address = p.address and r.audience not in ('test', 'owner_news') and r.status <> 'stopped' and q.status <> 'failed' and (r.send_at at time zone 'Africa/Kigali')::date = v_local::date);
  get diagnostics n = row_count;
  select count(*) - n into v_skip from comm_people(t.audience);
  if n = 0 then raise exception 'Nobody left to send to: they already get a message that day'; end if;
  if v_sms then
    select sum(parts) * s.sms_price into v_cost from comm_send_people where send_id = v_id;
    if sms_spent(v_local::date) > s.sms_limit then raise exception 'This passes the SMS limit of the month (% RWF)', to_char(s.sms_limit, 'FM999,999,999'); end if;
    update comm_sends set cost = v_cost where id = v_id;
  end if;
  return jsonb_build_object('id', v_id, 'people', n, 'skipped', v_skip, 'cost', v_cost);
end $$;

-- One SMS to the phone of whoever presses, before anyone else gets one.
create or replace function public.test_comm_sms(p_text uuid) returns text language plpgsql security definer set search_path to 'public' as $$
declare t comm_texts; v_phone text; v_id uuid; b text;
begin
  if not comm_lead() then raise exception 'Only the person in charge of messages can do this'; end if;
  select * into t from comm_texts where id = p_text and state <> 'old' and audience in ('drivers', 'app_drivers');
  if not found then raise exception 'Choose a message for drivers'; end if;
  select phone into v_phone from login_phones where profile_id = auth.uid();
  if v_phone is null then raise exception 'Kivu Daily does not have your phone. Add it in Settings, for sign-in codes'; end if;
  if (select count(*) from comm_sends where audience = 'test' and created_by = auth.uid() and created_at > now() - interval '24 hours') >= 5 then raise exception 'Five tests a day at most'; end if;
  b := coalesce(t.rw, t.en, t.fr);
  insert into comm_sends (text_id, title, audience, channel, created_by) values (t.id, t.title, 'test', 'sms', auth.uid()) returning id into v_id;
  insert into comm_send_people (send_id, person_id, name, address, lang, body, parts) values (v_id, auth.uid(), 'Test', v_phone, 'rw', b, sms_parts(b));
  return right(v_phone, 3);
end $$;

create or replace function public.stop_comm_send(p_id uuid) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not comm_lead() then raise exception 'Only the person in charge of messages can do this'; end if;
  update comm_sends set status = 'stopped', finished_at = now() where id = p_id and status = 'planned';
  if not found then raise exception 'It is already going out'; end if;
  update owner_news set sent_at = null, sent_how = null, sent_by = null, send_id = null where send_id = p_id;
end $$;
create or replace function public.stop_messages_to(p_address text, p_why text) returns void language plpgsql security definer set search_path to 'public' as $$
declare v text := coalesce(comm_phone(p_address), lower(trim(p_address)));
begin
  if not comm_lead() then raise exception 'Only the person in charge of messages can do this'; end if;
  if length(coalesce(v, '')) < 6 then raise exception 'Write the phone or the email'; end if;
  insert into comm_stops (address, why, by_id) values (v, nullif(left(trim(p_why), 200), ''), auth.uid()) on conflict (address) do nothing;
end $$;

-- The sender takes a few at a time; two runs never take the same person.
create or replace function public.claim_comm_people(p_limit int default 60) returns table (id uuid, channel text, address text, name text, title text, body text, lang text, audience text) language plpgsql security definer set search_path to 'public' as $$
#variable_conflict use_column
declare v_time time := (now() at time zone 'Africa/Kigali')::time;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Only the system sends'; end if;
  -- A run that broke off: we cannot know if it went, so it is never sent twice.
  update comm_send_people p set status = 'failed', error = 'Not sure it went. Ask the person' where p.status = 'sending' and p.at < now() - interval '15 minutes';
  update comm_sends s set status = 'sending' where s.status = 'planned' and s.send_at <= now() and (s.audience = 'test' or (v_time >= time '06:00' and v_time < time '20:00'));
  return query with c as (
    select p.id from comm_send_people p join comm_sends s on s.id = p.send_id where p.status = 'waiting' and s.status = 'sending' and (s.audience = 'test' or (v_time >= time '06:00' and v_time < time '20:00')) order by s.send_at, p.name limit p_limit for update of p skip locked
  ), u as (update comm_send_people p set status = 'sending', at = now() from c where p.id = c.id returning p.*)
  select u.id, s.channel, u.address, u.name, s.title, u.body, u.lang, s.audience from u join comm_sends s on s.id = u.send_id;
end $$;
create or replace function public.finish_comm_people(p jsonb) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Only the system sends'; end if;
  update comm_send_people x set status = case when (r->>'ok')::boolean then 'sent' else 'failed' end, error = r->>'error', at = now() from jsonb_array_elements(p) r where x.id = (r->>'id')::uuid and x.status = 'sending';
  update comm_sends s set status = 'sent', finished_at = now() where s.status = 'sending' and not exists (select 1 from comm_send_people x where x.send_id = s.id and x.status in ('waiting', 'sending'));
  -- News that did not arrive is not "sent" for the owner.
  update owner_news n set sent_at = null, sent_how = null, sent_by = null, send_id = null from comm_send_people x where x.send_id = n.send_id and x.person_id = n.owner_id and x.status = 'failed';
end $$;

create or replace function public.write_board() returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare s comm_settings;
begin
  if not comm_lead() then raise exception 'You cannot see this'; end if;
  select * into s from comm_settings;
  return jsonb_build_object('md', is_managing_director(), 'head', is_cc_head(), 'price', s.sms_price, 'limit', s.sms_limit, 'spent', sms_spent(kigali_today()),
    'tested', exists (select 1 from comm_send_people p join comm_sends x on x.id = p.send_id where x.audience = 'test' and p.status = 'sent'),
    'people', (select jsonb_object_agg(a, (select count(*) from comm_people(a))) from unnest(array['drivers', 'app_drivers', 'owners', 'clients']) a),
    'texts', (select coalesce(jsonb_agg(to_jsonb(t) || jsonb_build_object('by', trim(c.full_name), 'last', (select max(send_at) from comm_sends x where x.text_id = t.id and x.status <> 'stopped' and x.audience <> 'test')) order by t.state = 'live', t.audience, t.title), '[]') from comm_texts t left join profiles c on c.id = t.created_by where t.state <> 'old'),
    'sends', (select coalesce(jsonb_agg(x order by x->>'send_at' desc), '[]') from (select to_jsonb(y) || jsonb_build_object('by', trim(c.full_name), 'people', q.n, 'ok', q.ok, 'bad', q.bad, 'failed', q.failed, 'example', q.example) x from comm_sends y left join profiles c on c.id = y.created_by
        left join lateral (select count(*) n, count(*) filter (where p.status = 'sent') ok, count(*) filter (where p.status = 'failed') bad, (select coalesce(jsonb_agg(f.name), '[]') from (select z.name from comm_send_people z where z.send_id = y.id and z.status = 'failed' order by z.name limit 20) f) failed,
          case when y.audience <> 'owner_news' then min(p.body) end example from comm_send_people p where p.send_id = y.id) q on true order by y.send_at desc limit 60) w));
end $$;

-- ============================================================ 4. car owners
-- What one owner's week looks like. The money comes from the owner payments.
create or replace function public.owner_week(p_owner uuid, p_week date) returns jsonb language sql stable security definer set search_path to 'public' as $$
  with t as (select x.amount, x.transaction_date d, (x.status in ('approved', 'posted') or coalesce(i.status = 'paid', false)) paid from finance_transactions x join vehicles v on v.id = x.linked_vehicle_id left join owner_pay_items i on i.transaction_id = x.id
              where v.owner_id = p_owner and x.type = 'vehicle_owner_payment' and x.status <> 'rejected' and x.transaction_date <= p_week + 6)
  select jsonb_build_object(
    'money', jsonb_build_object('due', (select coalesce(sum(amount), 0) from t where d >= p_week), 'paid', (select coalesce(sum(amount), 0) from t where d >= p_week and paid), 'old', (select coalesce(sum(amount), 0) from t where d < p_week and not paid),
      'costs', (select coalesce(sum(e.amount), 0) from expenses e join vehicles v on v.id = e.vehicle_id where v.owner_id = p_owner and e.bears = 'owner' and e.status = 'paid' and e.spent_on between p_week and p_week + 6)),
    'cars', (select coalesce(jsonb_agg(jsonb_build_object('plate', v.plate_number, 'driver', exists (select 1 from drivers r where r.vehicle_id = v.id and r.contract_status = 'active'),
        'trips', (select count(*) from platform_trips p where (p.kivu_vehicle_id = v.id or replace(upper(p.vehicle_plate), ' ', '') = replace(upper(v.plate_number), ' ', '')) and p.status = 'completed' and (p.completed_at at time zone 'Africa/Kigali')::date between p_week and p_week + 6)) order by v.plate_number), '[]') from vehicles v where v.owner_id = p_owner))
$$;

create or replace function public.owner_news_text(p_owner uuid, p_week date, p_note text, p_lang text) returns text language plpgsql stable security definer set search_path to 'public' as $$
declare w jsonb := owner_week(p_owner, p_week); m jsonb := w->'money'; o vehicle_owners; l text := coalesce(p_lang, 'en'); c jsonb; r text; v_days text := to_char(p_week, 'DD/MM') || ' - ' || to_char(p_week + 6, 'DD/MM/YYYY'); f text := 'FM999,999,999'; v_left numeric := (m->>'due')::numeric - (m->>'paid')::numeric;
begin
  select * into o from vehicle_owners where id = p_owner;
  r := case l when 'rw' then 'Muraho ' || trim(o.full_name) || E',\n\nAya ni amakuru y''icyumweru cya ' || v_days || '.' when 'fr' then 'Bonjour ' || trim(o.full_name) || E',\n\nVoici les nouvelles de la semaine du ' || v_days || '.' else 'Hello ' || trim(o.full_name) || E',\n\nHere is the news of the week ' || v_days || '.' end || E'\n';
  for c in select * from jsonb_array_elements(w->'cars') loop
    -- Most drivers also work outside the app: trips are named only when there are some.
    r := r || E'\n' || (c->>'plate') || ': ' || case when (c->>'driver')::boolean then case l when 'rw' then 'ifite umushoferi' when 'fr' then 'avec un chauffeur' else 'working with a driver' end
      else case l when 'rw' then 'nta mushoferi ifite ubu' when 'fr' then 'sans chauffeur en ce moment' else 'no driver at the moment' end end
      || case when (c->>'trips')::int > 0 then case l when 'rw' then ', ingendo ' || (c->>'trips') || ' zanyuze muri porogaramu' when 'fr' then ', ' || (c->>'trips') || ' courses par l''application' else ', ' || (c->>'trips') || ' trips through the app' end else '' end || '.';
  end loop;
  r := r || E'\n\n' || case l when 'rw' then 'Amafaranga y''iki cyumweru: ' when 'fr' then 'Paiement de cette semaine : ' else 'Payment for this week: ' end || to_char((m->>'due')::numeric, f) || ' RWF. '
    || case l when 'rw' then 'Yishyuwe: ' when 'fr' then 'Payé : ' else 'Paid: ' end || to_char((m->>'paid')::numeric, f) || ' RWF. ' || case l when 'rw' then 'Asigaye: ' when 'fr' then 'Reste : ' else 'Still to pay: ' end || to_char(greatest(v_left, 0), f) || ' RWF.';
  if (m->>'old')::numeric > 0 then r := r || E'\n' || case l when 'rw' then 'Ayasigaye y''ibyumweru byashize: ' when 'fr' then 'Reste des semaines passées : ' else 'Still to pay from earlier weeks: ' end || to_char((m->>'old')::numeric, f) || ' RWF.'; end if;
  if (m->>'costs')::numeric > 0 then r := r || E'\n' || case l when 'rw' then 'Ibyakoreshejwe ku modoka byishyurwa na nyirayo: ' when 'fr' then 'Frais de la voiture à votre charge : ' else 'Car costs on your side: ' end || to_char((m->>'costs')::numeric, f) || ' RWF.'; end if;
  if nullif(trim(p_note), '') is not null then r := r || E'\n\n' || trim(p_note); end if;
  return r || E'\n\n' || case l when 'rw' then 'Ufite ikibazo? Twandikire kuri WhatsApp 0799 526 948 cyangwa uduhamagare kuri 6023.' when 'fr' then 'Une question ? WhatsApp 0799 526 948 ou appelez le 6023.' else 'Any question? WhatsApp 0799 526 948 or call 6023.' end || E'\n\nKivu Ride\nBeyond Transport, Into the Future';
end $$;

create or replace function public.news_week() returns date language sql stable security definer set search_path to 'public' as $$ select kigali_today() - extract(dow from kigali_today())::int - 7 $$;

create or replace function public.owner_news_board() returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare w date := news_week();
begin
  if not comm_owner_staff() then raise exception 'You cannot see the car owners'; end if;
  return jsonb_build_object('week', w, 'can_check', login_ok() and fleet_money_staff(), 'can_send', holds_duty('communications') or is_managing_director(),
    'owners', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', trim(o.full_name), 'phone', o.phone, 'wa', comm_phone(o.phone), 'email', o.email, 'lang', o.lang, 'cars', x.d->'cars', 'money', x.d->'money', 'note', n.note,
        'checked_at', n.checked_at, 'checked_by', trim(c.full_name), 'changed', n.checked_at is not null and n.sent_at is null and n.money is distinct from x.d->'money', 'sent_at', n.sent_at, 'sent_how', n.sent_how,
        'text', owner_news_text(o.id, w, n.note, o.lang),
        'last_call', (select max(at) from owner_calls k where k.owner_id = o.id and k.reached), 'letter', (select letter from owner_calls k where k.owner_id = o.id and k.letter is not null order by at desc limit 1), 'meeting', (select meeting from owner_calls k where k.owner_id = o.id and k.meeting is not null order by at desc limit 1),
        'calls', (select coalesce(jsonb_agg(jsonb_build_object('at', k.at, 'by', trim(p.full_name), 'reached', k.reached, 'note', k.note) order by k.at desc), '[]') from (select * from owner_calls where owner_id = o.id order by at desc limit 5) k left join profiles p on p.id = k.by_id)) order by o.full_name), '[]')
      from vehicle_owners o cross join lateral (select owner_week(o.id, w) d) x left join owner_news n on n.owner_id = o.id and n.week_start = w left join profiles c on c.id = n.checked_by where exists (select 1 from vehicles v where v.owner_id = o.id)));
end $$;

create or replace function public.check_owner_news(p_owners uuid[]) returns int language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  if not (login_ok() and fleet_money_staff()) then raise exception 'Only the person who pays the owners checks the money'; end if;
  insert into owner_news (week_start, owner_id, money, checked_by, checked_at) select news_week(), o.id, owner_week(o.id, news_week())->'money', auth.uid(), now() from vehicle_owners o where o.id = any (p_owners) and exists (select 1 from vehicles v where v.owner_id = o.id)
    on conflict (week_start, owner_id) do update set money = excluded.money, checked_by = excluded.checked_by, checked_at = excluded.checked_at where owner_news.sent_at is null;
  get diagnostics n = row_count;
  if n > 0 then perform tell_person(comm_holder(), 'Owners'' news is ready to send', n || ' checked', 'owner_news'); end if;
  return n;
end $$;

create or replace function public.note_owner_news(p_owner uuid, p_note text) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not (login_ok() and (holds_duty('communications') or is_managing_director())) then raise exception 'Only the person in charge of messages can do this'; end if;
  if length(coalesce(p_note, '')) > 600 then raise exception 'Keep it under 600 letters'; end if;
  -- The money lines are written by Kivu Daily only.
  if p_note ~* '(rwf|frw|amafaranga)' or p_note ~ '[0-9][0-9., ]{3,}' then raise exception 'Do not write money here. The amounts come by themselves'; end if;
  insert into owner_news (week_start, owner_id, note) values (news_week(), p_owner, nullif(trim(p_note), '')) on conflict (week_start, owner_id) do update set note = excluded.note where owner_news.sent_at is null;
end $$;

-- By email Kivu Daily sends it; by WhatsApp the person sends it and says so.
create or replace function public.send_owner_news(p_owners uuid[], p_how text) returns int language plpgsql security definer set search_path to 'public' as $$
declare r record; w date := news_week(); v_id uuid; n int := 0; v_now timestamp := now() at time zone 'Africa/Kigali';
begin
  if not (login_ok() and (holds_duty('communications') or is_managing_director())) then raise exception 'Only the person in charge of messages can send'; end if;
  if p_how not in ('email', 'whatsapp') then raise exception 'Choose email or WhatsApp'; end if;
  if p_how = 'email' then
    insert into comm_sends (title, audience, channel, send_at, created_by) values ('Kivu Ride: ' || to_char(w, 'DD/MM') || ' - ' || to_char(w + 6, 'DD/MM/YYYY'), 'owner_news', 'email',
      case when v_now::time >= time '20:00' then (v_now::date + 1 + time '07:00') at time zone 'Africa/Kigali' when v_now::time < time '06:00' then (v_now::date + time '07:00') at time zone 'Africa/Kigali' else now() end, auth.uid()) returning id into v_id;
  end if;
  for r in select o.*, x.id news_id, x.note news_note, x.money news_money, x.checked_at from vehicle_owners o join owner_news x on x.owner_id = o.id and x.week_start = w and x.sent_at is null where o.id = any (p_owners) for update of x loop
    if r.checked_at is null then raise exception 'The money of % is not checked yet', trim(r.full_name); end if;
    if r.news_money is distinct from owner_week(r.id, w)->'money' then raise exception 'The money of % changed after the check. It must be checked again', trim(r.full_name); end if;
    if p_how = 'email' then
      if nullif(trim(r.email), '') is null then raise exception '% has no email', trim(r.full_name); end if;
      insert into comm_send_people (send_id, person_id, name, address, lang, body) values (v_id, r.id, trim(r.full_name), lower(trim(r.email)), coalesce(r.lang, 'en'), owner_news_text(r.id, w, r.news_note, r.lang)) on conflict (send_id, address) do nothing;
      if not found then raise exception 'Two owners share the email %. Send one by WhatsApp', trim(r.email); end if;
    end if;
    update owner_news set sent_at = now(), sent_how = p_how, sent_by = auth.uid(), send_id = v_id where id = r.news_id;
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Nothing to send: check the money first, or it is already sent'; end if;
  return n;
end $$;

create or replace function public.log_owner_call(p jsonb) returns void language plpgsql security definer set search_path to 'public' as $$
declare v_owner uuid := (p->>'owner')::uuid; o vehicle_owners; v_wrong text := nullif(left(trim(p->>'phone'), 30), ''); v_mail text := nullif(lower(left(trim(p->>'email'), 200)), '');
begin
  if not (login_ok() and (holds_duty('communications') or is_managing_director())) then raise exception 'Only the person in charge of messages can do this'; end if;
  select * into o from vehicle_owners where id = v_owner;
  if not found then raise exception 'Choose the owner'; end if;
  if v_mail is not null and v_mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'This email does not look right'; end if;
  if nullif(p->>'lang', '') is not null and p->>'lang' not in ('rw', 'en', 'fr') then raise exception 'Choose a language'; end if;
  insert into owner_calls (owner_id, reached, note, letter, meeting, wrong_phone, by_id) values (v_owner, coalesce((p->>'reached')::boolean, true), nullif(left(trim(p->>'note'), 1000), ''), (p->>'letter')::boolean, (p->>'meeting')::boolean, v_wrong, auth.uid());
  update vehicle_owners set lang = coalesce(nullif(p->>'lang', ''), lang), email = coalesce(v_mail, email), updated_at = now() where id = v_owner and (nullif(p->>'lang', '') is not null or v_mail is not null);
  -- Money may go to that number: the person who pays the owners changes it.
  if v_wrong is not null then perform tell_person((select profile_id from responsibilities where key = 'car_recovery'), 'Check the phone of ' || trim(o.full_name), 'The owner says the number is now ' || v_wrong || '. Call the owner yourself before you change it.', 'owners'); end if;
  if coalesce((p->>'leaving')::boolean, false) then
    insert into comm_asks (source, from_kind, name, phone, topic, question, urgent, created_by, due_at) values ('phone', 'owner', trim(o.full_name), o.phone, 'car', coalesce(nullif(left(trim(p->>'note'), 1000), ''), 'Wants to stop working with us'), 'leaving', auth.uid(), comm_due(now())) returning id into v_owner;
    insert into notification_events (rule_key, payload) values ('comm_urgent', jsonb_build_object('ask_id', v_owner, 'actor_id', auth.uid()));
  end if;
end $$;

-- ============================================================ 5. news to the team
alter table public.announcements add column if not exists state text not null default 'live' check (state in ('waiting', 'live', 'returned')), add column if not exists note text, add column if not exists live_at timestamptz default now(), add column if not exists decided_by uuid references public.profiles(id) on delete set null;
drop policy if exists announcements_select on public.announcements;
create policy announcements_select on public.announcements for select to authenticated using (state = 'live' or author_id = (select auth.uid()) or (select comm_lead()));
drop policy if exists announcements_insert on public.announcements;
create policy announcements_insert on public.announcements for insert to authenticated with check (auth.uid() = author_id and (select is_managing_director()) and state = 'live');

create or replace function public.write_news(p_title text, p_body text) returns text language plpgsql security definer set search_path to 'public' as $$
declare v_live boolean := is_managing_director() or is_cc_head();
begin
  if not comm_lead() then raise exception 'Only the person in charge of messages can do this'; end if;
  if length(trim(coalesce(p_title, ''))) < 3 or length(trim(coalesce(p_body, ''))) < 5 then raise exception 'Write a title and the news'; end if;
  insert into announcements (author_id, title, body, state, live_at) values (auth.uid(), left(trim(p_title), 120), left(trim(p_body), 4000), case when v_live then 'live' else 'waiting' end, case when v_live then now() end);
  if not v_live then perform tell_person((select profile_id from responsibilities where key = 'route_call_center'), 'News for the team waits for your yes', left(trim(p_title), 120), 'news'); end if;
  return case when v_live then 'live' else 'waiting' end;
end $$;
create or replace function public.decide_news(p_id uuid, p_yes boolean, p_note text default null) returns void language plpgsql security definer set search_path to 'public' as $$
declare a announcements;
begin
  if not (login_ok() and (is_managing_director() or is_cc_head())) then raise exception 'The head of the Call Center or Administration decides this'; end if;
  if not p_yes and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Say what to change, in a few words'; end if;
  update announcements set state = case when p_yes then 'live' else 'returned' end, live_at = case when p_yes then now() end, note = nullif(trim(p_note), ''), decided_by = auth.uid() where id = p_id and state = 'waiting' returning * into a;
  if not found then raise exception 'This was already decided'; end if;
  perform tell_person(a.author_id, case when p_yes then 'Your news is live' else 'Change your news' end, a.title || coalesce(': ' || nullif(trim(p_note), ''), ''), 'news');
end $$;
create or replace function public.read_news(p_id uuid) returns void language sql security definer set search_path to 'public' as $$
  insert into announcement_reads (announcement_id, profile_id) select a.id, auth.uid() from announcements a where a.id = p_id and a.state = 'live' and login_ok() on conflict do nothing
$$;
-- What this person has not read, since they joined; the last three weeks only.
create or replace function public.unread_news() returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'body', a.body, 'at', a.live_at) order by a.live_at), '[]') from announcements a join profiles p on p.id = auth.uid()
   where login_ok() and a.state = 'live' and a.author_id is distinct from p.id and a.live_at > greatest(now() - interval '21 days', p.created_at) and not exists (select 1 from announcement_reads r where r.announcement_id = a.id and r.profile_id = p.id)
$$;
create or replace function public.news_reads() returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not comm_lead() then return '{}'; end if;
  return (select coalesce(jsonb_object_agg(a.id, jsonb_build_object('read', (select count(*) from announcement_reads r where r.announcement_id = a.id),
    'not_read', (select coalesce(jsonb_agg(trim(p.full_name) order by p.full_name), '[]') from profiles p where p.is_active and p.role = 'employee' and p.created_at < a.live_at and p.id is distinct from a.author_id and not exists (select 1 from announcement_reads r where r.announcement_id = a.id and r.profile_id = p.id)))), '{}')
    from (select * from announcements where state = 'live' order by live_at desc limit 40) a);
end $$;

-- ============================================================ 6. one line, the score and the alerts
create or replace function public.comm_line() returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare w date := news_week(); v_cc boolean := coalesce(current_department_slug() = 'call_center', false); v_all boolean;
begin
  if not (login_ok() or coalesce(auth.role(), '') = 'service_role') then return null; end if;
  v_all := v_cc or comm_lead() or fleet_money_staff() or coalesce(auth.role(), '') = 'service_role';
  return jsonb_build_object('mine', (select count(*) from comm_asks a join responsibilities r on r.key = a.with_key and r.profile_id = auth.uid() where a.answered_at is null and a.with_replied_at is null))
    || case when not v_all then '{}'::jsonb else jsonb_build_object('waiting', (select count(*) from comm_asks where answered_at is null), 'oldest', (select min(created_at) from comm_asks where answered_at is null),
      'late', (select count(*) from comm_asks where answered_at is null and due_at < now() and not (with_key is not null and with_replied_at is null)),
      'urgent', (select count(*) from comm_asks where answered_at is null and urgent in ('danger', 'press')),
      'owners', (select count(distinct owner_id) from vehicles where owner_id is not null), 'heard', (select count(*) from owner_news where week_start = w and sent_at is not null), 'checked', (select count(*) from owner_news where week_start = w and checked_at is not null),
      'to_check', case when fleet_money_staff() then (select count(distinct v.owner_id) from vehicles v where v.owner_id is not null and not exists (select 1 from owner_news n where n.owner_id = v.owner_id and n.week_start = w and (n.checked_at is not null or n.sent_at is not null))) else 0 end,
      'texts_wait', case when is_managing_director() then (select count(*) from comm_texts where state = 'waiting_md') when is_cc_head() then (select count(*) from comm_texts where state = 'waiting_head') else 0 end,
      'answers_wait', case when is_managing_director() then (select count(*) from comm_answers where state = 'waiting') else 0 end, 'news_wait', case when is_cc_head() and not is_managing_director() then (select count(*) from announcements where state = 'waiting') else 0 end,
      'returned', (select count(*) from comm_texts where state = 'returned' and created_by = auth.uid()) + (select count(*) from comm_answers where state = 'returned' and created_by = auth.uid()),
      'sms_on', (select sms_limit is not null from comm_settings)) end;
end $$;

create or replace function public.comm_facts(p_what text, p_id uuid default null) returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare m date := (date_trunc('month', kigali_today()) - interval '1 month')::date;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Only the system reads this'; end if;
  return case p_what
    when 'ask' then (select to_jsonb(a) || jsonb_build_object('by', trim(p.full_name)) from comm_asks a left join profiles p on p.id = a.created_by where a.id = p_id)
    when 'owners_late' then (select coalesce(jsonb_agg(jsonb_build_object('name', coalesce(name, 'No name'), 'question', question, 'at', created_at, 'with', (select trim(p.full_name) from responsibilities r join profiles p on p.id = r.profile_id where r.key = a.with_key and a.with_replied_at is null)) order by created_at), '[]') from comm_asks a where from_kind = 'owner' and answered_at is null and created_at < now() - interval '24 hours')
    when 'news_missing' then (select coalesce(jsonb_agg(jsonb_build_object('name', trim(o.full_name), 'why', case when n.checked_at is null then 'The money is not checked' else 'Checked, but not sent' end) order by o.full_name), '[]') from vehicle_owners o left join owner_news n on n.owner_id = o.id and n.week_start = news_week() where n.sent_at is null and exists (select 1 from vehicles v where v.owner_id = o.id))
    when 'month' then (select jsonb_build_object('month', m, 'asks', (select count(*) from comm_asks a where (a.created_at at time zone 'Africa/Kigali')::date >= m and (a.created_at at time zone 'Africa/Kigali')::date < m + interval '1 month'),
        'in_time', (select count(*) from comm_asks a where a.answered_at <= a.due_at and (a.created_at at time zone 'Africa/Kigali')::date >= m and (a.created_at at time zone 'Africa/Kigali')::date < m + interval '1 month'), 'at_once', (select coalesce(sum(n), 0) from comm_counts where day >= m and day < m + interval '1 month'), 'change', (select change from comm_months where month = m),
        'topics', (select coalesce(jsonb_agg(jsonb_build_object('topic', topic, 'n', n)), '[]') from (select topic, count(*) n from comm_asks a where (a.created_at at time zone 'Africa/Kigali')::date >= m and (a.created_at at time zone 'Africa/Kigali')::date < m + interval '1 month' group by 1 order by 2 desc, 1 limit 5) t))) end;
end $$;

alter function public.cc_lines(uuid, date, date) rename to cc_lines_fines;
create function public.cc_lines(p_agent uuid, p_from date, p_to date)
returns table (key text, label text, area text, max_points int, have numeric, total numeric, target numeric) language plpgsql stable security definer set search_path to 'public' as $$
#variable_conflict use_column
declare v_counts boolean; a numeric; b numeric; t0 timestamptz := p_from::timestamp at time zone 'Africa/Kigali'; t1 timestamptz := least((p_to + 1)::timestamp at time zone 'Africa/Kigali', now());
begin
  if p_agent is null or p_agent is distinct from comm_holder() then return query select * from cc_lines_fines(p_agent, p_from, p_to); return; end if;
  v_counts := p_from >= (select score_from from comm_settings);
  return query select l.key, l.label, l.area, case when not v_counts then l.max_points when l.key in ('on_time', 'logged') then 20 else 0 end, l.have, l.total, l.target from cc_lines_fines(p_agent, p_from, p_to) l where l.area <> 'promises';
  -- A question that waits for a department, or that only the head answers, does not count here.
  select count(*), count(*) filter (where answered_at <= due_at) into b, a from comm_asks where urgent is distinct from 'danger' and urgent is distinct from 'press'
    and ((answered_at >= t0 and answered_at < t1) or (answered_at is null and due_at >= t0 and due_at < t1 and not (with_key is not null and with_replied_at is null)));
  return query select 'answered'::text, 'People answered in time'::text, 'duties'::text, case when v_counts then 20 else 0 end, a, nullif(b, 0), 0.95;
  -- News goes out on Monday, Tuesday at the latest. Without the money check it does not count.
  select count(*), count(*) filter (where (sent_at at time zone 'Africa/Kigali')::date <= greatest(week_start + 9, (checked_at at time zone 'Africa/Kigali')::date + 1)) into b, a from owner_news
   where checked_at is not null and week_start + 8 between p_from and p_to and (sent_at is not null or kigali_today() > greatest(week_start + 9, (checked_at at time zone 'Africa/Kigali')::date + 1));
  return query select 'owner_news'::text, 'Weekly news sent to each car owner'::text, 'duties'::text, case when v_counts then 20 else 0 end, a, nullif(b, 0), 0.95;
  return query select l.key, l.label, l.area, case when v_counts then 20 else l.max_points end, l.have, l.total, l.target from cc_lines_fines(p_agent, p_from, p_to) l where l.area = 'promises';
end $$;

-- ============================================================ first texts: each needs its yes before it can go
insert into public.comm_texts (title, audience, about, rw, en, fr, state) values
  ('Road closed', 'drivers', 'general', 'Muraho! Umuhanda {road} urafunze uyu munsi. Koresha indi nzira. Murakoze. Kivu Ride', 'Hello! The road {road} is closed today. Please use another way. Thank you. Kivu Ride', 'Bonjour ! La route {road} est fermee aujourd''hui. Prenez un autre chemin. Merci. Kivu Ride', 'waiting_head'),
  ('Big event, many riders', 'drivers', 'general', 'Muraho! Uyu munsi hari abantu benshi kuri {place}, guhera {time}. Mujye online hafi yaho. Kivu Ride', 'Hello! Today many people will be at {place}, from {time}. Go online near there. Kivu Ride', 'Bonjour ! Aujourd''hui il y aura du monde a {place}, des {time}. Connectez-vous pres de la. Kivu Ride', 'waiting_head'),
  ('Heavy rain', 'drivers', 'general', 'Muraho! Imvura nyinshi irateganyijwe uyu munsi. Mutware buhoro kandi mwitonde. Kivu Ride', 'Hello! Heavy rain is expected today. Drive slowly and take care. Kivu Ride', 'Bonjour ! Forte pluie prevue aujourd''hui. Roulez doucement et prudemment. Kivu Ride', 'waiting_head'),
  ('Update the app', 'app_drivers', 'general', 'Muraho! Hari verisiyo nshya ya porogaramu ya Kivu Ride. Yivugurure uyu munsi kugira ngo ukomeze kubona ingendo. Ubufasha: 6023', 'Hello! There is a new version of the Kivu Ride app. Update it today to keep getting trips. Help: 6023', 'Bonjour ! Une nouvelle version de l''application Kivu Ride est disponible. Mettez-la a jour aujourd''hui. Aide : 6023', 'waiting_head');

do $$
declare f record;
begin
  for f in select p.oid::regprocedure::text sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('comm_holder', 'comm_lead', 'comm_owner_staff', 'comm_due', 'comm_phone', 'sms_parts', 'add_comm_ask', 'ask_comm_dept', 'reply_comm_ask', 'answer_comm_ask', 'count_comm', 'mr_kivu_pass_question', 'save_good_answer', 'decide_good_answer', 'drop_good_answer', 'message_board', 'save_month_change',
      'save_comm_text', 'decide_comm_text', 'drop_comm_text', 'set_sms_limit', 'sms_spent', 'comm_people', 'send_comm_text', 'test_comm_sms', 'stop_comm_send', 'stop_messages_to', 'claim_comm_people', 'finish_comm_people', 'write_board', 'owner_week', 'owner_news_text', 'news_week', 'owner_news_board', 'check_owner_news', 'note_owner_news', 'send_owner_news', 'log_owner_call',
      'write_news', 'decide_news', 'read_news', 'unread_news', 'news_reads', 'comm_line', 'comm_facts', 'cc_lines') loop
    execute 'revoke all on function ' || f.sig || ' from public, anon, authenticated';
    if f.proname in ('mr_kivu_pass_question', 'claim_comm_people', 'finish_comm_people', 'comm_facts') then execute 'grant execute on function ' || f.sig || ' to service_role';
    elsif f.proname not in ('comm_holder', 'comm_owner_staff', 'comm_due', 'comm_phone', 'sms_parts', 'sms_spent', 'comm_people', 'owner_week', 'owner_news_text', 'news_week', 'cc_lines') then execute 'grant execute on function ' || f.sig || ' to authenticated, service_role'; end if;
  end loop;
end $$;

insert into notification_rules (key, label, description, schedule_label, audience, phase, sort_order, area, in_app, email, delivery) values
  ('comm_urgent', 'Messages: danger, press, or an owner who wants to leave', 'Someone wrote or called about something that cannot wait.', 'At once', array['md', 'resp:route_call_center'], 4, 670, 'Call Center', true, true, 'instant'),
  ('comm_owner_late', 'Messages: a car owner waits more than one day', 'Car owners who still have no answer after a day.', 'Every day at 09:00', array['md', 'resp:route_call_center', 'resp:communications'], 4, 671, 'Call Center', true, true, 'instant'),
  ('comm_owner_news', 'Car owners who did not get their weekly news', 'Who is missing, and why.', 'Every Monday at 17:30', array['md', 'resp:communications', 'resp:car_recovery'], 4, 672, 'Call Center', true, true, 'instant'),
  ('comm_month', 'Messages: what people asked most', 'The five most common questions of last month, and what we should change.', 'The 1st of the month at 08:30', array['md', 'resp:route_call_center'], 4, 673, 'Call Center', true, true, 'instant')
on conflict (key) do nothing;
commit;
