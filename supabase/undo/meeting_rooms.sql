-- Undo of 20270108090000_meeting_rooms.sql. Undo studio.sql first, and put the old website and functions back.
-- It deletes the rooms written since. The meetings themselves stay.
begin;
delete from notification_rules where key in ('rooms_tomorrow', 'room_missing');
drop trigger if exists check_in_to_meeting on public.check_ins;
drop trigger if exists meeting_series_changed on public.meeting_series;
drop trigger if exists meeting_room_guard on public.meeting_occurrences;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure::text sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('room_holder', 'room_keeper', 'room_taken_by', 'meeting_room_guard', 'meeting_series_changed', 'check_in_to_meeting', 'set_meeting_room', 'save_meeting_room',
      'room_given_back', 'set_meeting_place', 'move_meeting', 'schedule_meeting', 'room_board', 'room_line', 'team_meeting_today', 'rooms_tick', 'rooms_facts') loop
    execute 'drop function ' || f.sig || ' cascade';
  end loop;
end $$;
CREATE OR REPLACE FUNCTION public.ensure_meeting_occurrences(p_day date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE s meeting_series%ROWTYPE; v uuid; n int := 0;
BEGIN
  FOR s IN SELECT * FROM meeting_series WHERE active AND extract(isodow FROM p_day)::int = ANY (days) LOOP
    INSERT INTO meeting_occurrences (series_id, kind, title, day, scheduled_start, duration_min, host_id, note_taker_id, with_profile, expected, agenda, metrics_kind, created_by)
    VALUES (s.id, s.kind, s.name, p_day, s.start_time, s.duration_min, s.host_id, s.note_taker_id, s.with_profile, s.expected, s.agenda, s.metrics, s.created_by)
    ON CONFLICT (series_id, day) DO NOTHING RETURNING id INTO v;
    IF v IS NOT NULL THEN
      INSERT INTO meeting_attendance (occurrence_id, profile_id) SELECT v, unnest(s.expected) ON CONFLICT DO NOTHING;
      n := n + 1; v := NULL;
    END IF;
  END LOOP;
  RETURN n;
END $function$;
CREATE OR REPLACE FUNCTION public.schedule_meeting(p_people uuid[], p_starts_at timestamp with time zone, p_minutes integer, p_title text, p_agenda text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE me uuid := auth.uid(); everyone uuid[]; v uuid; dur interval := make_interval(mins => GREATEST(10, LEAST(p_minutes, 240))); x uuid; clash text;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;
  IF NULLIF(trim(COALESCE(p_title, '')), '') IS NULL THEN RAISE EXCEPTION 'Say what the meeting is about'; END IF;
  everyone := array_remove(array(SELECT DISTINCT unnest(array_append(COALESCE(p_people, '{}'), me))), NULL);
  IF cardinality(everyone) < 2 THEN RAISE EXCEPTION 'Invite at least one person'; END IF;
  IF p_starts_at < now() THEN RAISE EXCEPTION 'That time has passed'; END IF;
  -- One booking at a time across the company, so two people never take the same time.
  PERFORM pg_advisory_xact_lock(hashtext('kivu_meeting_booking'));
  -- Checked again now: nobody may be double-booked.
  SELECT string_agg(trim(pr.full_name), ', ') INTO clash FROM unnest(everyone) x2 JOIN profiles pr ON pr.id = x2
    WHERE NOT person_available(x2, p_starts_at, p_starts_at + dur) OR person_busy(x2, p_starts_at, p_starts_at + dur);
  IF clash IS NOT NULL THEN RAISE EXCEPTION 'Not free at that time: % - choose another time', clash; END IF;
  INSERT INTO meeting_occurrences (kind, title, day, scheduled_start, duration_min, host_id, note_taker_id, expected, agenda, created_by)
  VALUES ('other', trim(p_title), (p_starts_at AT TIME ZONE 'Africa/Kigali')::date, (p_starts_at AT TIME ZONE 'Africa/Kigali')::time, GREATEST(10, LEAST(p_minutes, 240)), me, me, everyone,
    CASE WHEN NULLIF(trim(COALESCE(p_agenda, '')), '') IS NULL THEN '{}' ELSE string_to_array(trim(p_agenda), E'\n') END, me)
  RETURNING id INTO v;
  INSERT INTO meeting_attendance (occurrence_id, profile_id) SELECT v, unnest(everyone) ON CONFLICT DO NOTHING;
  FOREACH x IN ARRAY everyone LOOP
    IF x <> me THEN INSERT INTO notification_events (rule_key, payload) VALUES ('meeting_invite', jsonb_build_object('occurrence_id', v, 'recipient_id', x, 'actor_id', me)); END IF;
  END LOOP;
  RETURN v;
END $function$;
revoke all on function public.schedule_meeting(uuid[], timestamptz, integer, text, text) from public, anon;
grant execute on function public.schedule_meeting(uuid[], timestamptz, integer, text, text) to authenticated;
delete from meeting_occurrences where status = 'scheduled' and series_id in (select id from meeting_series where key in ('cc_daily', 'fleet_money', 'fleet_money_week'));
delete from meeting_series where key in ('cc_daily', 'fleet_money', 'fleet_money_week');
update meeting_series s set active = b.active, expected = b.expected from meeting_series_before_rooms b where b.id = s.id;
update booking_types set active = true where kind = 'weekly';
alter table public.meeting_series drop column place, drop column place_note, drop column opens;
alter table public.meeting_occurrences drop column place, drop column place_note, drop column opens, drop column seats, drop column screen, drop column room, drop column room_by, drop column room_at, drop column room_asked_at, drop column room_late_at, drop column soon_at;
drop table public.meeting_rooms, public.room_returns, public.meeting_series_before_rooms;
commit;
