/*
# Meeting rooms and the meeting rhythm (MD, 27 Dec 2026)

1. Every meeting says where it is: a room, online, or another place.
2. A meeting that needs a room goes to the person in charge of internal
   transport. They book it in the Norrsken Kigali House app and write its
   number here. The number stands in front of the meeting everywhere.
3. A room cannot be used twice at the same time. A meeting that changes time or
   is cancelled gives its room back.
4. The regular meetings: the Call Center head and whoever runs the cars
   and their money Monday to Saturday, IT three days a week. The weekly
   one-to-ones and the 19:00 money meeting stop.
Undo: supabase/undo/meeting_rooms.sql
*/
begin;

-- ============================================================ where a meeting is
alter table public.meeting_series
  add column if not exists place text not null default 'room' check (place in ('room', 'online', 'outside')),
  add column if not exists place_note text, add column if not exists opens text;
alter table public.meeting_occurrences
  add column if not exists place text check (place in ('room', 'online', 'outside')), add column if not exists place_note text, add column if not exists opens text,
  add column if not exists seats int check (seats between 1 and 500), add column if not exists screen boolean not null default false,
  add column if not exists room text, add column if not exists room_by uuid references public.profiles(id) on delete set null, add column if not exists room_at timestamptz,
  add column if not exists room_asked_at timestamptz, add column if not exists room_late_at timestamptz, add column if not exists soon_at timestamptz;

create table if not exists public.meeting_rooms (
  id uuid primary key default gen_random_uuid(), name text not null check (length(trim(name)) between 1 and 40), seats int check (seats between 1 and 500), screen boolean not null default false,
  active boolean not null default true, created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now()
);
create unique index if not exists meeting_rooms_name on public.meeting_rooms (lower(trim(name)));
-- A room we no longer need: give it back in the Norrsken app.
create table if not exists public.room_returns (
  id uuid primary key default gen_random_uuid(), room text not null, title text not null, day date not null, start_time time not null, why text not null check (why in ('cancelled', 'time', 'place', 'room')),
  created_at timestamptz not null default now(), done_at timestamptz, done_by uuid references public.profiles(id) on delete set null
);
-- What the regular meetings were before this change, for the undo file.
create table if not exists public.meeting_series_before_rooms (id uuid primary key, active boolean not null, expected uuid[] not null);

do $$
declare t text;
begin
  foreach t in array array['meeting_rooms', 'room_returns', 'meeting_series_before_rooms'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('drop policy if exists login_code_required on public.%I', t);
    execute format('create policy login_code_required on public.%I as restrictive for all to authenticated using ((select login_ok())) with check ((select login_ok()))', t);
  end loop;
end $$;

-- ============================================================ who
create or replace function public.room_holder() returns uuid language sql stable security definer set search_path to 'public' as $$ select profile_id from responsibilities where key = 'internal_transport' $$;
create or replace function public.room_keeper() returns boolean language sql stable security definer set search_path to 'public' as $$ select login_ok() and (is_managing_director() or is_cc_head() or holds_duty('internal_transport')) $$;

-- The meeting that already has this room at that time.
create or replace function public.room_taken_by(p_room text, p_day date, p_start time, p_min int, p_except uuid) returns text language sql stable security definer set search_path to 'public' as $$
  select o.title || ', ' || to_char(o.scheduled_start, 'HH24:MI') || ' to ' || to_char(o.scheduled_start + make_interval(mins => o.duration_min), 'HH24:MI')
    from meeting_occurrences o
   where o.id is distinct from p_except and o.status in ('scheduled', 'running') and o.day between p_day - 1 and p_day + 1 and lower(trim(o.room)) = lower(trim(p_room))
     and o.day + o.scheduled_start < p_day + p_start + make_interval(mins => p_min) and o.day + o.scheduled_start + make_interval(mins => o.duration_min) > p_day + p_start
   order by o.day, o.scheduled_start limit 1
$$;

-- A change of time or place gives the room back; only the people in charge write a room.
create or replace function public.meeting_room_guard() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_why text; v_moved boolean;
begin
  if tg_op = 'DELETE' then
    if old.room is not null and old.status = 'scheduled' and old.day + old.scheduled_start > now() at time zone 'Africa/Kigali' then
      insert into room_returns (room, title, day, start_time, why) values (old.room, old.title, old.day, old.scheduled_start, 'cancelled');
    end if;
    return old;
  end if;
  if new.room is distinct from old.room and auth.uid() is not null and not room_keeper() then raise exception 'Only the person in charge of rooms writes the room'; end if;
  v_moved := new.day is distinct from old.day or new.scheduled_start is distinct from old.scheduled_start or new.duration_min > old.duration_min;
  if v_moved then new.soon_at := null; new.room_late_at := null; new.room_asked_at := null; end if;
  if old.room is not null and new.room is not distinct from old.room and old.status = 'scheduled' then
    v_why := case when new.status = 'cancelled' then 'cancelled' when new.place is distinct from 'room' then 'place' when v_moved then 'time' end;
    if v_why is not null then
      insert into room_returns (room, title, day, start_time, why) values (old.room, old.title, old.day, old.scheduled_start, v_why);
      new.room := null; new.room_by := null; new.room_at := null;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists meeting_room_guard on public.meeting_occurrences;
create trigger meeting_room_guard before update or delete on public.meeting_occurrences for each row execute function public.meeting_room_guard();

-- ============================================================ regular meetings
-- Same as before, plus the place, and never someone who left.
create or replace function public.ensure_meeting_occurrences(p_day date) returns integer language plpgsql security definer set search_path to 'public' as $$
declare s meeting_series%rowtype; v uuid; n int := 0; v_people uuid[];
begin
  for s in select * from meeting_series where active and extract(isodow from p_day)::int = any (days) loop
    v_people := array(select x from unnest(s.expected) x join profiles p on p.id = x and p.is_active);
    insert into meeting_occurrences (series_id, kind, title, day, scheduled_start, duration_min, host_id, note_taker_id, with_profile, expected, agenda, metrics_kind, created_by, place, place_note, opens)
    values (s.id, s.kind, s.name, p_day, s.start_time, s.duration_min, s.host_id, s.note_taker_id, s.with_profile, v_people, s.agenda, s.metrics, s.created_by, s.place, s.place_note, s.opens)
    on conflict (series_id, day) do nothing returning id into v;
    if v is not null then
      insert into meeting_attendance (occurrence_id, profile_id) select v, unnest(v_people) on conflict do nothing;
      n := n + 1; v := null;
    end if;
  end loop;
  return n;
end $$;

-- A regular meeting that changes, changes its next meetings too.
create or replace function public.meeting_series_changed() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_people uuid[] := array(select x from unnest(new.expected) x join profiles p on p.id = x and p.is_active); v_now timestamp := now() at time zone 'Africa/Kigali';
begin
  if (old.active, old.days, old.start_time, old.duration_min, old.expected, old.name, old.host_id, old.note_taker_id, old.place, old.place_note, old.opens)
     is not distinct from (new.active, new.days, new.start_time, new.duration_min, new.expected, new.name, new.host_id, new.note_taker_id, new.place, new.place_note, new.opens) then return null; end if;
  delete from meeting_occurrences o where o.series_id = new.id and o.status = 'scheduled' and o.day + coalesce(o.scheduled_start, time '23:59') > v_now
     and (not new.active or not extract(isodow from o.day)::int = any (new.days));
  update meeting_occurrences o set title = new.name, scheduled_start = new.start_time, duration_min = new.duration_min, expected = v_people, host_id = new.host_id, note_taker_id = new.note_taker_id, place = new.place, place_note = new.place_note, opens = new.opens
   where o.series_id = new.id and o.status = 'scheduled' and o.day + coalesce(o.scheduled_start, time '23:59') > v_now;
  delete from meeting_attendance a using meeting_occurrences o where a.occurrence_id = o.id and o.series_id = new.id and o.status = 'scheduled' and o.day >= v_now::date and a.status = 'expected' and not a.guest and not a.profile_id = any (v_people);
  insert into meeting_attendance (occurrence_id, profile_id) select o.id, x from meeting_occurrences o, unnest(v_people) x where o.series_id = new.id and o.status = 'scheduled' and o.day >= v_now::date on conflict do nothing;
  return null;
end $$;
drop trigger if exists meeting_series_changed on public.meeting_series;
create trigger meeting_series_changed after update on public.meeting_series for each row execute function public.meeting_series_changed();

-- A meeting held with its form is held in the calendar too.
create or replace function public.check_in_to_meeting() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_series uuid;
begin
  if new.kind not in ('daily', 'weekly', 'agent') then return null; end if;
  select id into v_series from meeting_series where key = any (case new.team when 'fleet' then array['fleet_money', 'fleet_money_week'] else array['cc_daily'] end) and active and extract(isodow from new.day)::int = any (days) limit 1;
  if v_series is null then return null; end if;
  perform ensure_meeting_occurrences(new.day);
  update meeting_occurrences set status = case when new.status = 'done' then 'done' when status = 'scheduled' then 'running' else status end,
      started_at = coalesce(started_at, new.started_at), ended_at = case when new.status = 'done' then coalesce(new.finished_at, now()) else ended_at end
   where series_id = v_series and day = new.day and status <> 'cancelled';
  if new.status = 'done' then
    update meeting_attendance a set status = 'present', marked_at = now() from meeting_occurrences o where a.occurrence_id = o.id and o.series_id = v_series and o.day = new.day and a.status = 'expected';
  end if;
  return null;
end $$;
drop trigger if exists check_in_to_meeting on public.check_ins;
create trigger check_in_to_meeting after insert or update of status on public.check_ins for each row execute function public.check_in_to_meeting();

-- ============================================================ writing a room
create or replace function public.set_meeting_room(p_occ uuid, p_room text, p_repeat boolean default false) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare o meeting_occurrences; v_room text := nullif(trim(regexp_replace(coalesce(p_room, ''), '\s+', ' ', 'g')), ''); v_clash text; x record; n int := 0; v_taken jsonb := '[]'; v_person uuid; v_old text;
begin
  if not room_keeper() then raise exception 'Only the person in charge of rooms writes the room'; end if;
  perform pg_advisory_xact_lock(hashtext('kivu_meeting_rooms'));
  select * into o from meeting_occurrences where id = p_occ for update;
  if o.id is null then raise exception 'This meeting is not in the calendar any more'; end if;
  if o.status not in ('scheduled', 'running') then raise exception 'This meeting is over or cancelled'; end if;
  if length(v_room) > 40 then raise exception 'Write only the name or number of the room'; end if;
  v_old := o.room;
  if v_room is not null then
    v_clash := room_taken_by(v_room, o.day, o.scheduled_start, o.duration_min, o.id);
    if v_clash is not null then raise exception '% is already taken: %', v_room, v_clash; end if;
    if not exists (select 1 from meeting_rooms where lower(trim(name)) = lower(v_room)) then insert into meeting_rooms (name, created_by) values (v_room, auth.uid()); end if;
    select name into v_room from meeting_rooms where lower(trim(name)) = lower(v_room);
    update meeting_rooms set active = true where name = v_room and not active;
  end if;
  -- Another room: the first one goes back.
  if v_old is not null and lower(v_old) is distinct from lower(v_room) and o.status = 'scheduled' then insert into room_returns (room, title, day, start_time, why) values (v_old, o.title, o.day, o.scheduled_start, 'room'); end if;
  update meeting_occurrences set place = 'room', room = v_room, room_by = case when v_room is not null then auth.uid() end, room_at = case when v_room is not null then now() end where id = p_occ;
  if v_room is not null and p_repeat and o.series_id is not null then
    for x in select d::date d from generate_series(o.day + 1, o.day + 28, interval '1 day') d loop perform ensure_meeting_occurrences(x.d); end loop;
    for x in select * from meeting_occurrences where series_id = o.series_id and day > o.day and day <= o.day + 28 and status = 'scheduled' and place = 'room' and room is null order by day loop
      if room_taken_by(v_room, x.day, x.scheduled_start, x.duration_min, x.id) is null then
        update meeting_occurrences set room = v_room, room_by = auth.uid(), room_at = now() where id = x.id; n := n + 1;
      else v_taken := v_taken || to_jsonb(x.day); end if;
    end loop;
  end if;
  -- A meeting of today: the people hear it now.
  if o.day = kigali_today() and v_room is not null and lower(v_old) is distinct from lower(v_room) and o.status = 'scheduled' then
    foreach v_person in array o.expected loop perform tell_person(v_person, v_room || ': ' || o.title, 'Today at ' || to_char(o.scheduled_start, 'HH24:MI') || '. Go to this room', 'meetings'); end loop;
  end if;
  return jsonb_build_object('room', v_room, 'more', n, 'taken', v_taken);
end $$;

create or replace function public.save_meeting_room(p_name text, p_seats int, p_screen boolean, p_active boolean default true) returns void language plpgsql security definer set search_path to 'public' as $$
declare v text := trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
begin
  if not room_keeper() then raise exception 'Only the person in charge of rooms changes this'; end if;
  if v = '' then raise exception 'Write the name or number of the room'; end if;
  if exists (select 1 from meeting_rooms where lower(trim(name)) = lower(v)) then update meeting_rooms set seats = p_seats, screen = coalesce(p_screen, false), active = coalesce(p_active, true) where lower(trim(name)) = lower(v);
  else insert into meeting_rooms (name, seats, screen, created_by) values (v, p_seats, coalesce(p_screen, false), auth.uid()); end if;
end $$;

create or replace function public.room_given_back(p_id uuid) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not room_keeper() then raise exception 'Only the person in charge of rooms changes this'; end if;
  update room_returns set done_at = now(), done_by = auth.uid() where id = p_id and done_at is null;
end $$;

-- Where the meeting is. The organiser says it; a regular meeting can keep it for every time.
create or replace function public.set_meeting_place(p_occ uuid, p_place text, p_note text default null, p_seats int default null, p_screen boolean default false, p_all boolean default false) returns void language plpgsql security definer set search_path to 'public' as $$
declare o meeting_occurrences; v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not (login_ok() and (can_run_meeting(p_occ) or room_keeper())) then raise exception 'Only the organiser says where the meeting is'; end if;
  if p_place is null or p_place not in ('room', 'online', 'outside') then raise exception 'Say where the meeting is'; end if;
  if p_place = 'outside' and v_note is null then raise exception 'Write the place'; end if;
  select * into o from meeting_occurrences where id = p_occ for update;
  if o.id is null or o.status <> 'scheduled' then raise exception 'This meeting is over or cancelled'; end if;
  if p_all and o.series_id is not null then
    if not is_managing_director() then raise exception 'Only Administration changes a regular meeting'; end if;
    update meeting_series set place = p_place, place_note = v_note, updated_at = now() where id = o.series_id;
  end if;
  update meeting_occurrences set place = p_place, place_note = v_note, seats = p_seats, screen = coalesce(p_screen, false), room_asked_at = null, room_late_at = null where id = p_occ;
end $$;

-- A new time for one meeting. The room goes back and everybody hears it.
create or replace function public.move_meeting(p_occ uuid, p_starts_at timestamptz, p_minutes int default null) returns void language plpgsql security definer set search_path to 'public' as $$
declare o meeting_occurrences; v_min int; v_day date := (p_starts_at at time zone 'Africa/Kigali')::date; v_time time := (p_starts_at at time zone 'Africa/Kigali')::time; v_busy text; x uuid;
begin
  if not (login_ok() and can_run_meeting(p_occ)) then raise exception 'Only the organiser changes the time'; end if;
  perform pg_advisory_xact_lock(hashtext('kivu_meeting_booking'));
  select * into o from meeting_occurrences where id = p_occ for update;
  if o.status <> 'scheduled' then raise exception 'This meeting is over or cancelled'; end if;
  if p_starts_at is null or p_starts_at < now() then raise exception 'That time has passed'; end if;
  if o.series_id is not null and v_day <> o.day then raise exception 'A regular meeting stays on its day. Cancel it for that day and plan another one'; end if;
  v_min := greatest(10, least(coalesce(p_minutes, o.duration_min), 240));
  select string_agg(distinct trim(p.full_name), ', ') into v_busy from meeting_occurrences m join profiles p on p.id = any (o.expected) and p.id = any (m.expected)
   where m.id <> o.id and m.status in ('scheduled', 'running') and m.day = v_day and m.day + m.scheduled_start < v_day + v_time + make_interval(mins => v_min) and m.day + m.scheduled_start + make_interval(mins => m.duration_min) > v_day + v_time
     and not exists (select 1 from meeting_attendance a where a.occurrence_id = m.id and a.profile_id = p.id and a.status = 'excused');
  if v_busy is not null then raise exception 'Not free at that time: %', v_busy; end if;
  update meeting_occurrences set day = v_day, scheduled_start = v_time, duration_min = v_min where id = p_occ;
  foreach x in array o.expected loop perform tell_person(x, 'New time: ' || o.title, to_char(v_day, 'FMDay FMDD FMMonth') || ' at ' || to_char(v_time, 'HH24:MI') || case when o.place = 'room' then '. The room comes soon' else '' end, 'meetings'); end loop;
end $$;

drop function if exists public.schedule_meeting(uuid[], timestamptz, integer, text, text);
create or replace function public.schedule_meeting(p_people uuid[], p_starts_at timestamptz, p_minutes integer, p_title text, p_agenda text default null, p_place text default null, p_place_note text default null, p_seats int default null, p_screen boolean default false)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare me uuid := auth.uid(); everyone uuid[]; v uuid; dur interval := make_interval(mins => greatest(10, least(p_minutes, 240))); x uuid; clash text;
begin
  if me is null then raise exception 'Sign in first'; end if;
  if nullif(trim(coalesce(p_title, '')), '') is null then raise exception 'Say what the meeting is about'; end if;
  everyone := array_remove(array(select distinct unnest(array_append(coalesce(p_people, '{}'), me))), null);
  if cardinality(everyone) < 2 then raise exception 'Invite at least one person'; end if;
  if p_starts_at < now() then raise exception 'That time has passed'; end if;
  if p_place is not null and p_place not in ('room', 'online', 'outside') then raise exception 'Say where the meeting is'; end if;
  if p_place = 'outside' and nullif(trim(coalesce(p_place_note, '')), '') is null then raise exception 'Write the place'; end if;
  -- One booking at a time across the company, so two people never take the same time.
  perform pg_advisory_xact_lock(hashtext('kivu_meeting_booking'));
  select string_agg(trim(pr.full_name), ', ') into clash from unnest(everyone) x2 join profiles pr on pr.id = x2
    where not person_available(x2, p_starts_at, p_starts_at + dur) or person_busy(x2, p_starts_at, p_starts_at + dur);
  if clash is not null then raise exception 'Not free at that time: % - choose another time', clash; end if;
  insert into meeting_occurrences (kind, title, day, scheduled_start, duration_min, host_id, note_taker_id, expected, agenda, created_by, place, place_note, seats, screen)
  values ('other', trim(p_title), (p_starts_at at time zone 'Africa/Kigali')::date, (p_starts_at at time zone 'Africa/Kigali')::time, greatest(10, least(p_minutes, 240)), me, me, everyone,
    case when nullif(trim(coalesce(p_agenda, '')), '') is null then '{}' else string_to_array(trim(p_agenda), E'\n') end, me, p_place, nullif(trim(coalesce(p_place_note, '')), ''), p_seats, coalesce(p_screen, false))
  returning id into v;
  insert into meeting_attendance (occurrence_id, profile_id) select v, unnest(everyone) on conflict do nothing;
  foreach x in array everyone loop
    if x <> me then insert into notification_events (rule_key, payload) values ('meeting_invite', jsonb_build_object('occurrence_id', v, 'recipient_id', x, 'actor_id', me)); end if;
  end loop;
  return v;
end $$;

-- ============================================================ reading
-- Everything the person in charge needs: time, place, who and how many. Never the notes or the agenda.
create or replace function public.room_board() returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare t date := kigali_today(); v_now timestamp := now() at time zone 'Africa/Kigali';
begin
  if not room_keeper() then raise exception 'You cannot see this'; end if;
  for i in 0..13 loop perform ensure_meeting_occurrences(t + i); end loop;
  return jsonb_build_object('keeper', person_short(room_holder()), 'mine', room_holder() is not distinct from auth.uid(),
    'rooms', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'seats', seats, 'screen', screen, 'active', active) order by name), '[]') from meeting_rooms),
    'returns', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'room', room, 'title', title, 'day', day, 'start', to_char(start_time, 'HH24:MI'), 'why', why) order by day, start_time), '[]') from room_returns where done_at is null and day + start_time > v_now),
    'meetings', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'title', o.title, 'day', o.day, 'start', to_char(o.scheduled_start, 'HH24:MI'), 'minutes', o.duration_min, 'status', o.status, 'place', o.place, 'place_note', o.place_note, 'room', o.room, 'screen', o.screen,
        'people', greatest(coalesce(o.seats, 0), cardinality(o.expected)), 'names', (select string_agg(person_short(x), ', ') from unnest(o.expected) x), 'host', person_short(o.host_id), 'regular', o.series_id is not null, 'by', person_short(o.room_by)) order by o.day, o.scheduled_start), '[]')
      from meeting_occurrences o where o.day between t and t + 13 and o.status in ('scheduled', 'running') and o.day + o.scheduled_start + make_interval(mins => o.duration_min) > v_now));
end $$;

-- One line for home pages.
create or replace function public.room_line() returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_now timestamp := now() at time zone 'Africa/Kigali'; t date := v_now::date;
begin
  if not room_keeper() then return null; end if;
  return (select jsonb_build_object('mine', room_holder() is not distinct from auth.uid(), 'keeper', person_short(room_holder()),
      'missing', count(*) filter (where o.place = 'room' and o.room is null and o.day <= t + 1), 'week', count(*) filter (where o.place = 'room' and o.room is null), 'unsaid', count(*) filter (where o.place is null and o.series_id is null),
      'late', count(*) filter (where o.place = 'room' and o.room is null and o.day + o.scheduled_start < v_now + interval '2 hours'), 'returns', (select count(*) from room_returns where done_at is null and day + start_time > v_now))
    from meeting_occurrences o where o.day between t and t + 7 and o.status = 'scheduled' and o.day + o.scheduled_start > v_now);
end $$;

-- Where the daily meeting of a team is today, for everyone who may join it.
create or replace function public.team_meeting_today(p_team text) returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('start', to_char(s.start_time, 'HH24:MI'), 'place', coalesce(o.place, s.place), 'room', o.room, 'note', coalesce(o.place_note, s.place_note), 'moved', case when o.scheduled_start is distinct from s.start_time then to_char(o.scheduled_start, 'HH24:MI') end)
    from meeting_series s left join meeting_occurrences o on o.series_id = s.id and o.day = kigali_today()
   where login_ok() and s.active and s.key = any (case p_team when 'fleet' then array['fleet_money', 'fleet_money_week'] else array['cc_daily'] end) and extract(isodow from kigali_today())::int = any (s.days) and o.status is distinct from 'cancelled' limit 1
$$;

-- ============================================================ every five minutes
create or replace function public.rooms_tick() returns int language plpgsql security definer set search_path to 'public' as $$
declare v_now timestamp := now() at time zone 'Africa/Kigali'; o record; x uuid; n int := 0;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Only the system runs this'; end if;
  for i in 0..7 loop perform ensure_meeting_occurrences(v_now::date + i); end loop;
  -- Planned for today or tomorrow: the person in charge hears it at once.
  for o in select * from meeting_occurrences where status = 'scheduled' and place = 'room' and room is null and room_asked_at is null and series_id is null and day + scheduled_start > v_now and day <= v_now::date + 1 loop
    update meeting_occurrences set room_asked_at = now() where id = o.id; n := n + 1;
    perform tell_person(room_holder(), 'A room is needed: ' || o.title, case when o.day = v_now::date then 'Today' else 'Tomorrow' end || ' at ' || to_char(o.scheduled_start, 'HH24:MI') || ', ' || greatest(coalesce(o.seats, 0), cardinality(o.expected)) || ' people', 'rooms');
  end loop;
  -- Two hours before, still no room.
  for o in select * from meeting_occurrences where status = 'scheduled' and place = 'room' and room is null and room_late_at is null and day + scheduled_start between v_now and v_now + interval '2 hours' and extract(hour from v_now) >= 7 loop
    update meeting_occurrences set room_late_at = now() where id = o.id; n := n + 1;
    insert into notification_events (rule_key, payload) values ('room_missing', jsonb_build_object('occurrence_id', o.id));
  end loop;
  -- Half an hour before: everyone hears where to go.
  for o in select * from meeting_occurrences where status = 'scheduled' and soon_at is null and scheduled_start is not null and day + scheduled_start between v_now and v_now + interval '30 minutes' loop
    update meeting_occurrences set soon_at = now() where id = o.id; n := n + 1;
    foreach x in array o.expected loop
      if not exists (select 1 from meeting_attendance a where a.occurrence_id = o.id and a.profile_id = x and a.status = 'excused') then
        perform tell_person(x, case when o.place = 'room' and o.room is not null then o.room || ': ' else '' end || o.title, 'At ' || to_char(o.scheduled_start, 'HH24:MI') || '. ' ||
          case o.place when 'room' then coalesce('Go to ' || o.room, 'The room is not written yet') when 'online' then 'Online' when 'outside' then coalesce(o.place_note, 'Another place') else 'Ask the organiser where' end, 'meetings');
      end if;
    end loop;
  end loop;
  return n;
end $$;

create or replace function public.rooms_facts(p_what text, p_id uuid default null) returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare t date := kigali_today();
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Only the system reads this'; end if;
  return case p_what
    when 'one' then (select jsonb_build_object('title', title, 'day', day, 'start', to_char(scheduled_start, 'HH24:MI'), 'minutes', duration_min, 'people', greatest(coalesce(seats, 0), cardinality(expected)), 'place', place, 'place_note', place_note, 'room', room, 'status', status, 'keeper', person_short(room_holder())) from meeting_occurrences where id = p_id)
    when 'tomorrow' then (select coalesce(jsonb_agg(jsonb_build_object('title', title, 'start', to_char(scheduled_start, 'HH24:MI'), 'minutes', duration_min, 'people', greatest(coalesce(seats, 0), cardinality(expected)), 'screen', screen) order by scheduled_start), '[]') from meeting_occurrences where day = t + 1 and status = 'scheduled' and place = 'room' and room is null) end;
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure::text sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('room_holder', 'room_keeper', 'room_taken_by', 'meeting_room_guard', 'meeting_series_changed', 'check_in_to_meeting', 'set_meeting_room', 'save_meeting_room',
      'room_given_back', 'set_meeting_place', 'move_meeting', 'schedule_meeting', 'room_board', 'room_line', 'team_meeting_today', 'rooms_tick', 'rooms_facts') loop
    execute 'revoke all on function ' || f.sig || ' from public, anon, authenticated';
    if f.proname in ('rooms_tick', 'rooms_facts') then execute 'grant execute on function ' || f.sig || ' to service_role';
    elsif f.proname in ('set_meeting_room', 'save_meeting_room', 'room_given_back', 'set_meeting_place', 'move_meeting', 'schedule_meeting', 'room_board', 'room_line', 'team_meeting_today') then execute 'grant execute on function ' || f.sig || ' to authenticated'; end if;
  end loop;
end $$;

-- ============================================================ the rhythm (MD, 27 Dec 2026)
insert into meeting_series_before_rooms (id, active, expected) select id, active, expected from meeting_series on conflict do nothing;
update meeting_series set active = false, updated_at = now() where active and (kind = 'one_on_one' or key = 'fleet_daily');
update booking_types set active = false where kind = 'weekly' and active;
update meeting_series s set expected = array(select x from unnest(s.expected) x join profiles p on p.id = x and p.is_active), updated_at = now() where s.active;
insert into meeting_series (key, name, kind, purpose, days, start_time, duration_min, expected, host_id, note_taker_id, agenda, email_recap, place, opens)
select v.key, v.name, 'other', v.purpose, v.days, v.at, v.mins, array[md.id, r.profile_id], md.id, r.profile_id, v.agenda, false, 'room', v.opens
  from (values
    ('cc_daily', 'Call Center: daily meeting', 'The head every day; one agent joins in turn, so everyone is met once a week.', '{1,2,3,4,5,6}'::int[], time '15:00', 30, 'route_call_center', array['The numbers are already filled in', 'What went wrong, and who needs help', 'The agent whose turn it is'], '/call-center/meetings'),
    ('fleet_money', 'Cars and money: daily meeting', 'Who paid, which cars do not work, which owners must be paid.', '{1,2,3,4,5}'::int[], time '09:00', 15, 'car_recovery', array['Who did not pay yesterday', 'Cars that do not work today', 'Payments to owners this week'], '/fleet/meetings'),
    ('fleet_money_week', 'Cars and money: weekly review', 'The whole week, car by car.', '{6}'::int[], time '09:00', 45, 'car_recovery', array['The money of the week', 'Every car that did not work', 'What changes next week'], '/fleet/meetings')
  ) v(key, name, purpose, days, at, mins, duty, agenda, opens)
  join responsibilities r on r.key = v.duty and r.profile_id is not null
  cross join lateral (select id from profiles where role = 'managing_director' and is_active order by created_at limit 1) md
 where not exists (select 1 from meeting_series s where s.key = v.key);

insert into notification_rules (key, label, description, schedule_label, audience, phase, sort_order, area, in_app, email, delivery) values
  ('rooms_tomorrow', 'Rooms: meetings of tomorrow without a room', 'For the person in charge of rooms.', 'Every day at 16:00', array['resp:internal_transport'], 4, 700, 'Meetings', true, true, 'instant'),
  ('room_missing', 'Rooms: a meeting soon, still without a room', 'Two hours before the meeting.', 'Two hours before', array['resp:internal_transport', 'resp:route_call_center'], 4, 701, 'Meetings', true, true, 'instant')
on conflict (key) do nothing;
commit;
