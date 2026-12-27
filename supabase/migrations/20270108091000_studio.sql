/*
# The Studio: social media, planned and scripted (MD, 27 Dec 2026)

1. One video, one purpose. Every post has a type, one purpose and one thing to
   remember before anybody films.
2. The road of a post: idea, script, filming, editing, approval, ready, posted.
   Administration says yes to the script and to the finished post.
3. The whole team sends ideas; only the person in charge posts.
4. Filming time and money for a boost are asked for and answered one by one.
5. Numbers after 2 and 7 days. The best post is chosen on Sunday, for the week
   from Sunday to Saturday.
6. Shows come back every week on their day, with cards to fill in. The first is
   the Friday 5: five drivers, a report by Mr. Kivu.
Undo: supabase/undo/studio.sql
*/
begin;

-- ============================================================ a post
alter table public.content_calendar alter column post_date drop not null;
alter table public.content_calendar
  add column if not exists step text not null default 'idea' check (step in ('idea', 'script', 'filming', 'editing', 'ready', 'posted', 'dropped')),
  add column if not exists step_at timestamptz not null default now(),
  add column if not exists medium text not null default 'video' check (medium in ('video', 'picture')),
  add column if not exists kind text check (kind in ('teaser', 'how', 'ride', 'driver', 'behind', 'question', 'kigali', 'line')),
  add column if not exists purpose text check (purpose in ('known', 'talk', 'trust', 'ride', 'drivers')),
  add column if not exists one_thing text, add column if not exists length_s int check (length_s between 3 and 600), add column if not exists sound text check (sound in ('voice_music', 'music', 'voice', 'none')), add column if not exists language text,
  add column if not exists scenes jsonb not null default '[]', add column if not exists captions jsonb not null default '{}', add column if not exists cover text, add column if not exists files jsonb not null default '[]',
  add column if not exists people_in boolean not null default false, add column if not exists wait_note text,
  add column if not exists ask text check (ask in ('script', 'post', 'boost')), add column if not exists ask_at timestamptz, add column if not exists answer text, add column if not exists answer_yes boolean, add column if not exists answer_at timestamptz,
  add column if not exists script_ok_at timestamptz, add column if not exists post_ok_at timestamptz, add column if not exists promised_on date, add column if not exists post_time time, add column if not exists late_at timestamptz,
  add column if not exists lesson text, add column if not exists boost_yes_at timestamptz, add column if not exists idea_by uuid references public.profiles(id) on delete set null, add column if not exists task_id uuid references public.tasks(id) on delete set null;
update public.content_calendar set step = case status when 'posted' then 'posted' when 'scheduled' then 'ready' when 'drafted' then 'editing' else 'idea' end, step_at = coalesce(updated_at, now()), idea_by = created_by, medium = case when format in ('Photo', 'Carousel') then 'picture' else 'video' end;
update public.content_calendar set post_date = null where step = 'idea' and post_date < (now() at time zone 'Africa/Kigali')::date;

-- A show: the same video idea every week, with other cards. Its next episodes wait in the week by themselves.
create table if not exists public.studio_shows (
  id uuid primary key default gen_random_uuid(), name text not null unique check (length(trim(name)) between 2 and 50), byline text, about text, weekday int not null check (weekday between 0 and 6), post_time time not null default '18:00', start_on date not null,
  cards_n int not null default 5 check (cards_n between 1 and 10), card_kind text not null default 'driver' check (card_kind in ('driver', 'free')), kind text not null default 'driver', purpose text not null default 'talk', one_thing text not null, sound text not null default 'voice_music', platforms text[] not null default array['Instagram', 'TikTok', 'WhatsApp status'],
  opens text not null, closes text not null, active boolean not null default true, created_by uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now()
);
alter table public.content_calendar add column if not exists show_id uuid references public.studio_shows(id) on delete set null, add column if not exists show_day date, add column if not exists cards jsonb not null default '[]', add column if not exists opens text, add column if not exists closes text;
create unique index if not exists content_calendar_show_day on public.content_calendar (show_id, show_day) where show_id is not null;

create table if not exists public.studio_settings (one boolean primary key default true check (one), score_from date not null default date '2027-01-17' check (extract(dow from score_from) = 0), per_week int not null default 4 check (per_week between 1 and 14));
insert into public.studio_settings (one) values (true) on conflict do nothing;
create table if not exists public.studio_notes (
  id uuid primary key default gen_random_uuid(), post_id uuid not null references public.content_calendar(id) on delete cascade, scene int, body text not null check (length(trim(body)) between 1 and 600), by_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(), done_at timestamptz
);
create index if not exists studio_notes_post on public.studio_notes (post_id, created_at);
-- The script as it was each time it was sent.
create table if not exists public.studio_versions (id uuid primary key default gen_random_uuid(), post_id uuid not null references public.content_calendar(id) on delete cascade, n int not null, scenes jsonb not null, by_id uuid references public.profiles(id) on delete set null, created_at timestamptz not null default now(), unique (post_id, n));
create table if not exists public.studio_films (
  id uuid primary key default gen_random_uuid(), day date not null, from_t time not null, to_t time not null check (to_t > from_t), place text not null, needs_car boolean not null default false, note text, posts uuid[] not null default '{}',
  state text not null default 'asked' check (state in ('asked', 'yes', 'no', 'off')), answer text, asked_by uuid references public.profiles(id) on delete set null, asked_at timestamptz not null default now(), decided_at timestamptz
);
create table if not exists public.studio_days (day date primary key, by_id uuid references public.profiles(id) on delete set null, at timestamptz not null default now());
create table if not exists public.studio_weeks (week_start date primary key check (extract(dow from week_start) = 0), planned int not null, at timestamptz not null default now());

do $$
declare t text;
begin
  foreach t in array array['studio_shows', 'studio_settings', 'studio_notes', 'studio_versions', 'studio_films', 'studio_days', 'studio_weeks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists login_code_required on public.%I', t);
    execute format('create policy login_code_required on public.%I as restrictive for all to authenticated using ((select login_ok())) with check ((select login_ok()))', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_read', t);
  end loop;
end $$;
-- Everyone reads the plan; writing goes through the functions below.
drop policy if exists content_calendar_insert on public.content_calendar;
drop policy if exists content_calendar_update on public.content_calendar;
drop policy if exists content_calendar_delete on public.content_calendar;
drop policy if exists content_post_stats_insert on public.content_post_stats;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('studio', 'studio', false, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime']) on conflict (id) do nothing;

-- ============================================================ who
create or replace function public.studio_holder() returns uuid language sql stable security definer set search_path to 'public' as $$ select profile_id from responsibilities where key = 'social_media' $$;
create or replace function public.studio_lead() returns boolean language sql stable security definer set search_path to 'public' as $$ select login_ok() and (is_managing_director() or holds_duty('social_media')) $$;
drop policy if exists studio_files_read on storage.objects;
drop policy if exists studio_files_add on storage.objects;
create policy studio_files_read on storage.objects for select to authenticated using (bucket_id = 'studio' and (select login_ok()));
-- The person in charge adds files; anyone may add a picture or a clip to an idea.
create policy studio_files_add on storage.objects for insert to authenticated with check (bucket_id = 'studio' and (select login_ok()) and ((select studio_lead()) or name like 'ideas/' || (select auth.uid())::text || '/%'));

-- The old word for the step, for the vote and the activity list.
create or replace function public.studio_status() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  new.status := case new.step when 'posted' then 'posted' when 'ready' then 'scheduled' when 'idea' then 'idea' when 'dropped' then 'idea' else 'drafted' end;
  if tg_op = 'INSERT' or new.step is distinct from old.step then new.step_at := now(); end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists studio_status on public.content_calendar;
create trigger studio_status before insert or update on public.content_calendar for each row execute function public.studio_status();

create or replace function public.log_content_activity() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_dept uuid := (select id from departments where slug = 'social_media'); v_label text := coalesce(new.title, new.pillar, 'A post') || coalesce(' · ' || to_char(new.post_date, 'Mon DD'), '');
begin
  if tg_op = 'INSERT' then insert into activity_log (actor_id, department_id, action, entity_type, entity_id, entity_label) values (coalesce(new.created_by, auth.uid()), v_dept, 'sent an idea for a post', 'content_post', new.id, v_label);
  elsif new.step = 'posted' and old.step <> 'posted' then insert into activity_log (actor_id, department_id, action, entity_type, entity_id, entity_label) values (auth.uid(), v_dept, 'posted content', 'content_post', new.id, v_label); end if;
  return new;
end $$;

-- One open task for the person in charge: the next step of this post.
create or replace function public.studio_task(p_id uuid) returns void language plpgsql security definer set search_path to 'public' as $$
declare c content_calendar; v_title text; v_due date; v_task uuid; t date := kigali_today();
begin
  select * into c from content_calendar where id = p_id;
  if c.task_id is not null then
    if c.step in ('idea', 'dropped') then delete from tasks where id = c.task_id and not completed;
    else update tasks set completed = true, completed_at = now() where id = c.task_id and not completed; end if;
  end if;
  v_title := case c.step when 'script' then 'Write the script: ' when 'filming' then 'Film: ' when 'editing' then 'Finish: ' when 'ready' then 'Post: ' end || coalesce(c.title, 'a post');
  if v_title is null or c.ask in ('script', 'post') or studio_holder() is null then update content_calendar set task_id = null where id = p_id; return; end if;
  v_due := greatest(t, coalesce(c.post_date - case c.step when 'script' then 4 when 'filming' then 3 when 'editing' then 1 else 0 end, t + 2));
  insert into tasks (user_id, title, description, date, priority, link_path, link_label) values (studio_holder(), v_title, coalesce('What people must remember: ' || c.one_thing, 'Open the Studio'), v_due, 'normal', '/growth/studio?p=' || p_id, 'Open') returning id into v_task;
  update content_calendar set task_id = v_task where id = p_id;
end $$;

-- ============================================================ ideas and scripts
create or replace function public.send_idea(p_text text, p_file text default null) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v text := trim(coalesce(p_text, '')); v_id uuid;
begin
  if not login_ok() or auth.uid() is null then raise exception 'Sign in first'; end if;
  if length(v) < 5 then raise exception 'Write your idea in one sentence'; end if;
  if p_file is not null and p_file not like 'ideas/' || auth.uid()::text || '/%' then raise exception 'This file is not yours'; end if;
  insert into content_calendar (title, caption, idea_by, created_by, cover, step) values (left(split_part(v, E'\n', 1), 90), left(v, 1000), auth.uid(), auth.uid(), p_file, 'idea') returning id into v_id;
  perform tell_person(studio_holder(), 'New idea from ' || person_short(auth.uid()), left(v, 140), 'studio_ideas');
  return v_id;
end $$;

-- What the app knows about our drivers: trips done and stars given by clients. Fewer than three stars is no rating yet.
create or replace function public.studio_driver_facts(p_id uuid) returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('trips', count(*) filter (where status = 'completed'), 'stars', case when count(rider_rating) filter (where rider_rating > 0) >= 3 then round(avg(rider_rating) filter (where rider_rating > 0), 1) end, 'stars_n', count(rider_rating) filter (where rider_rating > 0)) from platform_trips where kivu_driver_id = p_id
$$;
-- Trips and stars always come from the app, never from typing.
create or replace function public.studio_true_cards(p jsonb) returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg((x - 'trips' - 'stars' - 'stars_n') || case when x->>'driver_id' ~ '^[0-9a-f-]{36}$' then studio_driver_facts((x->>'driver_id')::uuid) else '{}' end order by o), '[]') from jsonb_array_elements(p) with ordinality e(x, o)
$$;
create or replace function public.studio_card_words(p jsonb) returns jsonb language sql immutable set search_path to 'public' as $$ select coalesce(jsonb_agg(jsonb_build_object('d', x->>'driver_id', 'n', x->>'name', 'c', x->>'car', 's', x->>'says', 'f', x->>'fun', 't', x->>'stamp') order by o), '[]') from jsonb_array_elements(p) with ordinality e(x, o) $$;
create or replace function public.studio_all_agreed(p jsonb) returns boolean language sql immutable set search_path to 'public' as $$ select coalesce(bool_and(coalesce((x->>'agreed')::boolean, false)), false) from jsonb_array_elements(p) x $$;
create or replace function public.studio_cards_written(p jsonb, p_n int) returns boolean language sql immutable set search_path to 'public' as $$ select count(*) >= p_n and coalesce(bool_and(coalesce(trim(x->>'name'), '') <> '' and coalesce(trim(x->>'says'), '') <> '' and coalesce(trim(x->>'fun'), '') <> ''), false) from jsonb_array_elements(p) x $$;

-- Our drivers to choose from, and when each was last in a show.
create or replace function public.studio_drivers() returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not studio_lead() then raise exception 'Only the person in charge of social media chooses drivers'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.full_name, 'car', nullif(trim(concat_ws(' ', v.make, v.model)), ''), 'shown', (select max(c.show_day) from content_calendar c where c.show_id is not null and c.step <> 'dropped' and c.cards @> jsonb_build_array(jsonb_build_object('driver_id', d.id)))) || studio_driver_facts(d.id) order by d.full_name), '[]')
    from drivers d left join vehicles v on v.id = d.vehicle_id where d.contract_status = 'active');
end $$;

create or replace function public.save_studio_show(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid := p_id; v_n text := trim(coalesce(p->>'name', '')); s studio_shows;
begin
  if not studio_lead() then raise exception 'Only the person in charge of social media changes this'; end if;
  if length(v_n) < 2 then raise exception 'Give the show a name'; end if;
  if coalesce(trim(p->>'one_thing'), '') = '' or coalesce(trim(p->>'opens'), '') = '' or coalesce(trim(p->>'closes'), '') = '' then raise exception 'Write how it starts, how it ends, and what people must remember'; end if;
  if exists (select 1 from studio_shows x where lower(x.name) = lower(v_n) and x.id is distinct from v_id) then raise exception 'There is a show with this name already'; end if;
  if v_id is null then
    insert into studio_shows (name, byline, about, weekday, post_time, start_on, cards_n, card_kind, kind, one_thing, opens, closes, created_by) values (v_n, nullif(trim(p->>'byline'), ''), nullif(trim(p->>'about'), ''), (p->>'weekday')::int, (p->>'post_time')::time, greatest((p->>'start_on')::date, kigali_today()), (p->>'cards_n')::int, p->>'card_kind', case p->>'card_kind' when 'driver' then 'driver' else 'question' end, trim(p->>'one_thing'), trim(p->>'opens'), trim(p->>'closes'), auth.uid()) returning id into v_id;
  else
    select * into s from studio_shows where id = v_id for update;
    if s.id is null then raise exception 'This show is not here any more'; end if;
    update studio_shows set name = v_n, byline = nullif(trim(p->>'byline'), ''), about = nullif(trim(p->>'about'), ''), weekday = (p->>'weekday')::int, post_time = (p->>'post_time')::time, start_on = (p->>'start_on')::date, cards_n = (p->>'cards_n')::int, one_thing = trim(p->>'one_thing'), opens = trim(p->>'opens'), closes = trim(p->>'closes'), active = coalesce((p->>'active')::boolean, active) where id = v_id;
    -- Episodes nobody started leave, and come back as the show is now.
    delete from tasks where id in (select task_id from content_calendar where show_id = v_id and step = 'script' and cards = '[]' and scenes = '[]') and not completed;
    delete from content_calendar where show_id = v_id and step = 'script' and ask is null and cards = '[]' and scenes = '[]';
  end if;
  perform studio_fill_shows();
  return v_id;
end $$;
-- The episodes of the next three weeks, once each. One that was put away does not come back.
create or replace function public.studio_fill_shows() returns int language plpgsql security definer set search_path to 'public' as $$
declare s record; v uuid; n int := 0; t date := kigali_today();
begin
  for s in select h.*, d::date as day from studio_shows h cross join generate_series(greatest(h.start_on, t), t + 21, interval '1 day') d where h.active and extract(dow from d) = h.weekday loop
    insert into content_calendar (title, show_id, show_day, post_date, post_time, step, medium, kind, purpose, one_thing, sound, platforms, opens, closes, people_in, format, made_by, created_by)
      values (s.name || ', ' || to_char(s.day, 'FMDD FMMonth'), s.id, s.day, s.day, s.post_time, 'script', 'video', s.kind, s.purpose, s.one_thing, s.sound, s.platforms, s.opens, s.closes, s.card_kind = 'driver', 'Reel', studio_holder(), studio_holder())
      on conflict (show_id, show_day) where show_id is not null do nothing returning id into v;
    if v is not null then n := n + 1; perform studio_task(v); v := null; end if;
  end loop;
  return n;
end $$;

create or replace function public.save_studio_post(p_id uuid, p jsonb) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare c content_calendar; v_id uuid := p_id; v_scenes jsonb := case when jsonb_typeof(p->'scenes') = 'array' then p->'scenes' end; v_script boolean; v_cards jsonb := case when jsonb_typeof(p->'cards') = 'array' then p->'cards' end;
begin
  if not studio_lead() then raise exception 'Only the person in charge of social media changes this'; end if;
  if v_id is null then
    if length(trim(coalesce(p->>'title', ''))) < 2 then raise exception 'Give it a name'; end if;
    insert into content_calendar (title, created_by, made_by, step) values (trim(p->>'title'), auth.uid(), studio_holder(), 'idea') returning id into v_id;
  end if;
  select * into c from content_calendar where id = v_id for update;
  if c.id is null then raise exception 'This post is not here any more'; end if;
  if c.ask in ('script', 'post') then raise exception 'It waits for an answer. Take it back first'; end if;
  if c.step in ('posted', 'dropped') then raise exception 'This post is finished'; end if;
  if jsonb_array_length(coalesce(v_scenes, '[]')) > 40 then raise exception 'At most 40 scenes'; end if;
  v_script := c.script_ok_at is not null or c.step = 'ready';
  if v_cards is not null then
    if c.show_id is null then raise exception 'Only a show has cards'; end if;
    if jsonb_array_length(v_cards) > 10 or length(v_cards::text) > 20000 then raise exception 'These cards are too long'; end if;
    v_cards := studio_true_cards(v_cards);
    -- The words were approved. The photos and the driver's own yes come later.
    if v_script and (studio_card_words(v_cards) is distinct from studio_card_words(c.cards) or c.step = 'ready' and v_cards is distinct from c.cards) then raise exception 'This is approved. Press "Change it again" first'; end if;
  end if;
  if v_script and ((p ? 'opens' and p->>'opens' is distinct from c.opens) or (p ? 'closes' and p->>'closes' is distinct from c.closes)) then raise exception 'This is approved. Press "Change it again" first'; end if;
  -- After a yes, what was approved stays as it was. Open it again to change it.
  if v_script and ((p ? 'kind' and p->>'kind' is distinct from c.kind) or (p ? 'purpose' and p->>'purpose' is distinct from c.purpose) or (p ? 'medium' and p->>'medium' is distinct from c.medium)
      or (v_scenes is not null and (select coalesce(jsonb_agg(x - 'done'), '[]') from jsonb_array_elements(v_scenes) x) is distinct from (select coalesce(jsonb_agg(x - 'done'), '[]') from jsonb_array_elements(c.scenes) x))) then
    raise exception 'This is approved. Press "Change it again" first'; end if;
  if c.step = 'ready' and ((p ? 'captions' and p->'captions' is distinct from c.captions) or (p ? 'cover' and p->>'cover' is distinct from c.cover) or (p ? 'files' and p->'files' is distinct from c.files)) then raise exception 'This is approved. Press "Change it again" first'; end if;
  update content_calendar set
    title = case when p ? 'title' then coalesce(nullif(trim(p->>'title'), ''), title) else title end, medium = coalesce(p->>'medium', medium), kind = case when p ? 'kind' then nullif(p->>'kind', '') else kind end, purpose = case when p ? 'purpose' then nullif(p->>'purpose', '') else purpose end,
    one_thing = case when p ? 'one_thing' then nullif(trim(p->>'one_thing'), '') else one_thing end, audience = case when p ? 'audience' then nullif(trim(p->>'audience'), '') else audience end, length_s = case when p ? 'length_s' then (p->>'length_s')::int else length_s end,
    sound = case when p ? 'sound' then nullif(p->>'sound', '') else sound end, language = case when p ? 'language' then nullif(p->>'language', '') else language end, platforms = case when jsonb_typeof(p->'platforms') = 'array' then array(select jsonb_array_elements_text(p->'platforms')) else platforms end,
    cards = coalesce(v_cards, cards), opens = case when p ? 'opens' then nullif(trim(p->>'opens'), '') else opens end, closes = case when p ? 'closes' then nullif(trim(p->>'closes'), '') else closes end,
    scenes = coalesce(v_scenes, scenes), captions = case when p ? 'captions' then coalesce(p->'captions', '{}') else captions end, caption = case when p ? 'captions' then coalesce(nullif(p->'captions'->>'en', ''), nullif(p->'captions'->>'rw', ''), caption) else caption end,
    cover = case when p ? 'cover' then nullif(p->>'cover', '') else cover end, files = case when jsonb_typeof(p->'files') = 'array' then p->'files' else files end, people_in = show_id is not null and jsonb_array_length(coalesce(v_cards, cards)) > 0 or coalesce((p->>'people_in')::boolean, people_in), consent_ok = case when show_id is not null then studio_all_agreed(coalesce(v_cards, cards)) else coalesce((p->>'consent_ok')::boolean, consent_ok) end,
    wait_note = case when p ? 'wait_note' then nullif(trim(p->>'wait_note'), '') else wait_note end, post_date = case when p ? 'post_date' then nullif(p->>'post_date', '')::date else post_date end, post_time = case when p ? 'post_time' then nullif(p->>'post_time', '')::time else post_time end,
    format = case coalesce(p->>'medium', medium) when 'picture' then 'Photo' else 'Reel' end
   where id = v_id;
  if (select post_date is distinct from c.post_date or title is distinct from c.title from content_calendar where id = v_id) and c.task_id is not null then
    update tasks k set date = greatest(kigali_today(), n.post_date - case n.step when 'script' then 4 when 'filming' then 3 when 'editing' then 1 else 0 end), title = regexp_replace(k.title, '^([^:]+: ).*$', '\1') || n.title from content_calendar n where n.id = v_id and k.id = n.task_id and not k.completed and n.post_date is not null;
  end if;
  return v_id;
end $$;

-- Forward one step, back to change it, or away.
create or replace function public.move_studio_post(p_id uuid, p_to text) returns void language plpgsql security definer set search_path to 'public' as $$
declare c content_calendar;
begin
  if not studio_lead() then raise exception 'Only the person in charge of social media changes this'; end if;
  select * into c from content_calendar where id = p_id for update;
  if c.id is null then raise exception 'This post is not here any more'; end if;
  if c.step = 'posted' then raise exception 'It is posted already'; end if;
  if p_to = 'back' then
    if c.ask is null then raise exception 'It does not wait for an answer'; end if;
    update content_calendar set ask = null, ask_at = null where id = p_id;
  elsif c.ask is not null then raise exception 'It waits for an answer. Take it back first';
  elsif p_to = 'start' and c.step = 'idea' then update content_calendar set step = case medium when 'picture' then 'editing' else 'script' end, made_by = coalesce(made_by, studio_holder()) where id = p_id;
      if c.idea_by is not null then perform tell_person(c.idea_by, 'Your idea is chosen', 'We make it now: ' || c.title, 'studio'); end if;
  elsif p_to = 'filmed' and c.step = 'filming' then update content_calendar set step = 'editing' where id = p_id;
  elsif p_to = 'again' and c.step in ('filming', 'editing', 'ready') then
    -- A finished post opens for changes; a script opens as a script.
    if c.step = 'ready' then update content_calendar set step = 'editing', post_ok_at = null, promised_on = null where id = p_id;
    elsif c.medium = 'video' then update content_calendar set step = 'script', script_ok_at = null where id = p_id;
    else return; end if;
  elsif p_to = 'drop' then update content_calendar set step = 'dropped' where id = p_id;
  else raise exception 'This step is not possible now'; end if;
  perform studio_task(p_id);
end $$;

-- Ask Administration: the script before filming, the post before it goes out, the money for a boost.
create or replace function public.ask_studio(p_id uuid, p_what text, p_amount numeric default null) returns void language plpgsql security definer set search_path to 'public' as $$
declare c content_calendar; v_md uuid := (select id from profiles where role = 'managing_director' and is_active order by created_at limit 1); v_note text;
begin
  if not studio_lead() then raise exception 'Only the person in charge of social media asks this'; end if;
  select * into c from content_calendar where id = p_id for update;
  if c.id is null then raise exception 'This post is not here any more'; end if;
  if c.ask is not null then raise exception 'It waits for an answer already'; end if;
  if p_what in ('script', 'post') and (c.kind is null or c.purpose is null or c.one_thing is null) then raise exception 'Choose the type, the purpose and the one thing to remember first'; end if;
  if p_what = 'script' then
    if c.step <> 'script' then raise exception 'This is not a script now'; end if;
    if jsonb_array_length(c.scenes) = 0 then raise exception 'Write at least one scene'; end if;
    if c.show_id is not null and not studio_cards_written(c.cards, (select cards_n from studio_shows where id = c.show_id)) then raise exception 'Fill in every card first'; end if;
    insert into studio_versions (post_id, n, scenes, by_id) values (p_id, coalesce((select max(n) from studio_versions where post_id = p_id), 0) + 1, c.scenes, auth.uid());
    v_note := 'A script to read, before filming';
  elsif p_what = 'post' then
    if c.step <> 'editing' then raise exception 'Finish it first'; end if;
    if c.cover is null and jsonb_array_length(c.files) = 0 then raise exception 'Add the picture or the video first'; end if;
    if coalesce(trim(c.captions->>'rw'), '') = '' or coalesce(trim(c.captions->>'en'), '') = '' then raise exception 'Write the caption in Kinyarwanda and in English first'; end if;
    if c.post_date is null then raise exception 'Choose the day it goes out'; end if;
    if c.people_in and not c.consent_ok then raise exception 'Everyone in it must agree first'; end if;
    if c.show_id is not null and exists (select 1 from jsonb_array_elements(c.cards) x where coalesce(x->>'photo', '') = '') then raise exception 'Add the photo of every card first'; end if;
    v_note := 'Ready to post on ' || to_char(c.post_date, 'FMDay FMDD FMMonth');
  elsif p_what = 'boost' then
    if c.step <> 'posted' then raise exception 'Only a posted one can be boosted'; end if;
    if c.boosted or c.boost_yes_at is not null then raise exception 'This one has its answer already'; end if;
    if coalesce(p_amount, 0) <= 0 then raise exception 'Write how much money'; end if;
    update content_calendar set budget = p_amount where id = p_id; v_note := 'Boost it with ' || to_char(p_amount, 'FM999,999,999') || ' RWF?';
  else raise exception 'Say what you ask'; end if;
  update content_calendar set ask = p_what, ask_at = now(), answer = null, answer_yes = null, answer_at = null where id = p_id;
  perform studio_task(p_id);
  perform tell_person(v_md, coalesce(c.title, 'A post') || ' waits for your yes', v_note, 'yes');
end $$;

create or replace function public.decide_studio(p_id uuid, p_yes boolean, p_note text default null) returns void language plpgsql security definer set search_path to 'public' as $$
declare c content_calendar; v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not (login_ok() and is_managing_director()) then raise exception 'Only Administration says yes or no'; end if;
  select * into c from content_calendar where id = p_id for update;
  if c.ask is null then raise exception 'It does not wait for an answer any more'; end if;
  if p_yes is null then raise exception 'Say yes or no'; end if;
  if not p_yes and v_note is null then raise exception 'Say what to change'; end if;
  update content_calendar set ask = null, answer = v_note, answer_yes = p_yes, answer_at = now(),
    script_ok_at = case when c.ask = 'script' and p_yes then now() else script_ok_at end, post_ok_at = case when c.ask = 'post' and p_yes then now() else post_ok_at end, promised_on = case when c.ask = 'post' and p_yes then greatest(c.post_date, kigali_today()) else promised_on end,
    boost_yes_at = case when c.ask = 'boost' and p_yes then now() else boost_yes_at end, late_at = null,
    step = case when c.ask = 'script' and p_yes then 'filming' when c.ask = 'post' and p_yes then 'ready' else step end where id = p_id;
  if c.ask <> 'boost' then perform studio_task(p_id); end if;
  perform tell_person(studio_holder(), case when p_yes then 'Yes: ' else 'Change it: ' end || coalesce(c.title, 'your post'), coalesce(v_note, case c.ask when 'script' then 'You can film it' when 'post' then 'You can post it on its day' else 'You can boost it' end), 'studio_p:' || p_id);
end $$;

create or replace function public.post_is_out(p_id uuid, p_url text) returns void language plpgsql security definer set search_path to 'public' as $$
declare c content_calendar; v text := trim(coalesce(p_url, ''));
begin
  if not studio_lead() then raise exception 'Only the person in charge of social media posts'; end if;
  select * into c from content_calendar where id = p_id for update;
  if c.step is distinct from 'ready' then raise exception 'It has no yes yet, so it cannot go out'; end if;
  if v !~* '^https://[^[:space:]]+$' then raise exception 'Paste the link of the post. It starts with https://'; end if;
  update content_calendar set step = 'posted', posted_at = now(), post_url = v where id = p_id;
  perform studio_task(p_id);
  if c.idea_by is not null then perform tell_person(c.idea_by, 'Your idea is posted', coalesce(c.title, 'A post'), 'studio'); end if;
end $$;

create or replace function public.boost_is_on(p_id uuid) returns void language plpgsql security definer set search_path to 'public' as $$
declare c content_calendar; v_to uuid := (select profile_id from responsibilities where key = 'car_recovery');
begin
  if not studio_lead() then raise exception 'Only the person in charge of social media does this'; end if;
  select * into c from content_calendar where id = p_id for update;
  if c.boost_yes_at is null or c.boosted then raise exception 'It needs a yes first, and only once'; end if;
  update content_calendar set boosted = true, boosted_at = now() where id = p_id;
  if v_to is not null then insert into tasks (user_id, title, description, date, priority, link_path, link_label) values (v_to, 'Record the boost: ' || to_char(c.budget, 'FM999,999,999') || ' RWF', 'Approved by Administration for the post "' || coalesce(c.title, '') || '"', kigali_today(), 'normal', '/fleet/expenses', 'Record it'); end if;
end $$;

create or replace function public.save_post_numbers(p_id uuid, p_platform text, p_views int, p_likes int, p_comments int, p_shares int, p_saves int, p_lesson text default null) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not studio_lead() then raise exception 'Only the person in charge of social media writes the numbers'; end if;
  if (select step from content_calendar where id = p_id) is distinct from 'posted' then raise exception 'It is not posted yet'; end if;
  if p_views is null or least(p_views, coalesce(p_likes, 0), coalesce(p_comments, 0), coalesce(p_shares, 0), coalesce(p_saves, 0)) < 0 then raise exception 'Write the views, at least'; end if;
  insert into content_post_stats (post_id, platform, views, likes, comments, shares, saves, source, created_by) values (p_id, p_platform, p_views, p_likes, p_comments, p_shares, p_saves, 'manual', auth.uid());
  if nullif(trim(coalesce(p_lesson, '')), '') is not null then update content_calendar set lesson = left(trim(p_lesson), 300) where id = p_id; end if;
end $$;

create or replace function public.add_studio_note(p_id uuid, p_scene int, p_body text) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not (studio_lead() or (login_ok() and is_cc_head())) then raise exception 'Only the people who check it write notes'; end if;
  if nullif(trim(coalesce(p_body, '')), '') is null then raise exception 'Write the note'; end if;
  insert into studio_notes (post_id, scene, body, by_id) values (p_id, p_scene, left(trim(p_body), 600), auth.uid());
  perform tell_person(studio_holder(), 'A note on ' || coalesce((select title from content_calendar where id = p_id), 'a script'), left(trim(p_body), 140), 'studio_p:' || p_id);
end $$;
create or replace function public.studio_note_done(p_note uuid) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not studio_lead() then raise exception 'Only the person in charge of social media does this'; end if;
  update studio_notes set done_at = now() where id = p_note and done_at is null;
end $$;

-- ============================================================ filming time, comments, an alarm
create or replace function public.ask_filming(p_day date, p_from time, p_to time, p_place text, p_car boolean, p_posts uuid[], p_note text default null) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v uuid; v_md uuid := (select id from profiles where role = 'managing_director' and is_active order by created_at limit 1);
begin
  if not studio_lead() then raise exception 'Only the person in charge of social media asks this'; end if;
  if p_day is null or p_day < kigali_today() then raise exception 'Choose a day from today'; end if;
  if p_from is null or p_to is null or p_to <= p_from then raise exception 'The end must be after the start'; end if;
  if nullif(trim(coalesce(p_place, '')), '') is null then raise exception 'Write the place'; end if;
  insert into studio_films (day, from_t, to_t, place, needs_car, posts, note, asked_by) values (p_day, p_from, p_to, trim(p_place), coalesce(p_car, false), coalesce(p_posts, '{}'), nullif(trim(coalesce(p_note, '')), ''), auth.uid()) returning id into v;
  perform tell_person(v_md, 'Filming time waits for your yes', to_char(p_day, 'FMDay FMDD FMMonth') || ', ' || to_char(p_from, 'HH24:MI') || ' to ' || to_char(p_to, 'HH24:MI') || ', ' || trim(p_place), 'yes');
  return v;
end $$;
create or replace function public.decide_filming(p_id uuid, p_yes boolean, p_note text default null) returns void language plpgsql security definer set search_path to 'public' as $$
declare f studio_films; v_when text; v_head uuid := (select profile_id from responsibilities where key = 'route_call_center');
begin
  if not (login_ok() and is_managing_director()) then raise exception 'Only Administration says yes or no'; end if;
  select * into f from studio_films where id = p_id for update;
  if f.state is distinct from 'asked' then raise exception 'It has its answer already'; end if;
  if p_yes is null then raise exception 'Say yes or no'; end if;
  update studio_films set state = case when p_yes then 'yes' else 'no' end, answer = nullif(trim(coalesce(p_note, '')), ''), decided_at = now() where id = p_id;
  v_when := to_char(f.day, 'FMDay FMDD FMMonth') || ', ' || to_char(f.from_t, 'HH24:MI') || ' to ' || to_char(f.to_t, 'HH24:MI');
  perform tell_person(f.asked_by, case when p_yes then 'Yes to filming: ' else 'No to filming: ' end || v_when, coalesce(nullif(trim(coalesce(p_note, '')), ''), f.place), 'studio');
  if p_yes then
    perform tell_person(v_head, 'Keep ' || person_short(studio_holder()) || ' free of shifts', v_when || ', to film. Look at the shift plan', 'rota');
    if f.needs_car then perform tell_person(room_holder(), 'A car for filming', v_when || ', ' || f.place, 'transport'); end if;
  end if;
end $$;
create or replace function public.cancel_filming(p_id uuid) returns void language plpgsql security definer set search_path to 'public' as $$
declare f studio_films;
begin
  if not studio_lead() then raise exception 'Only the person in charge of social media does this'; end if;
  select * into f from studio_films where id = p_id for update;
  if f.state not in ('asked', 'yes') then raise exception 'It is over already'; end if;
  update studio_films set state = 'off' where id = p_id;
  if f.state = 'yes' then
    perform tell_person((select profile_id from responsibilities where key = 'route_call_center'), 'No filming on ' || to_char(f.day, 'FMDay FMDD FMMonth'), 'The time is free again', 'rota');
    if f.needs_car then perform tell_person(room_holder(), 'No car for filming on ' || to_char(f.day, 'FMDay FMDD FMMonth'), 'It is cancelled', 'transport'); end if;
  end if;
end $$;
create or replace function public.comments_answered() returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not studio_lead() then raise exception 'Only the person in charge of social media does this'; end if;
  insert into studio_days (day, by_id) values (kigali_today(), auth.uid()) on conflict (day) do update set at = now();
end $$;
create or replace function public.studio_alarm(p_text text) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not studio_lead() then raise exception 'Only the person in charge of social media does this'; end if;
  if length(trim(coalesce(p_text, ''))) < 5 then raise exception 'Write what happened'; end if;
  insert into notification_events (rule_key, payload) values ('studio_alarm', jsonb_build_object('text', left(trim(p_text), 500), 'who', person_short(auth.uid())));
end $$;

-- The vote: on Sunday, for the week from Sunday to Saturday that just ended.
create or replace function public.content_vote_open(p_post uuid, p_week date) returns boolean language sql stable security definer set search_path to 'public' as $$
  select extract(dow from kigali_today()) = 0 and p_week = kigali_today() - 7
     and exists (select 1 from content_calendar c where c.id = p_post and c.step = 'posted' and (c.posted_at at time zone 'Africa/Kigali')::date between p_week and p_week + 6);
$$;

-- ============================================================ what happened after a post, and the week
-- New chats with Mr. Kivu, trips asked and applications in the 24 hours after it, next to a normal day of the two weeks before.
create or replace function public.studio_after() returns table (post_id uuid, chats int, chats_usual numeric, trips int, trips_usual numeric, applied int, applied_usual numeric) language sql stable security definer set search_path to 'public' as $$
  select c.id, w.n::int, round(w.u / 14.0, 1), t.n::int, round(t.u / 14.0, 1), a.n::int, round(a.u / 14.0, 1) from content_calendar c
    cross join lateral (select count(*) filter (where created_at >= c.posted_at) n, count(*) filter (where created_at < c.posted_at) u from mr_kivu_wa_contacts where created_at >= c.posted_at - interval '14 days' and created_at < c.posted_at + interval '1 day') w
    cross join lateral (select count(*) filter (where created_at >= c.posted_at) n, count(*) filter (where created_at < c.posted_at) u from platform_trips where dispatch_method is distinct from 'driver_initiated' and created_at >= c.posted_at - interval '14 days' and created_at < c.posted_at + interval '1 day') t
    cross join lateral (select count(*) filter (where submitted_at >= c.posted_at) n, count(*) filter (where submitted_at < c.posted_at) u from driver_applications where submitted_at >= c.posted_at - interval '14 days' and submitted_at < c.posted_at + interval '1 day') a
   where login_ok() and c.step = 'posted' and c.posted_at between now() - interval '90 days' and now() - interval '1 day'
$$;

create or replace function public.studio_lines(p_from date, p_to date) returns table (key text, label text, have numeric, total numeric) language plpgsql stable security definer set search_path to 'public' as $$
#variable_conflict use_column
declare t date := kigali_today(); v_per int := (select per_week from studio_settings);
begin
  return query select 'full'::text, 'The week was planned before it started'::text, sum(least(w.planned, v_per))::numeric, nullif(count(*) * v_per, 0)::numeric from studio_weeks w where w.week_start between p_from and p_to;
  return query select 'day'::text, 'Posted on the promised day'::text, count(*) filter (where (c.posted_at at time zone 'Africa/Kigali')::date <= c.promised_on)::numeric, nullif(count(*), 0)::numeric from content_calendar c where c.promised_on between p_from and p_to and c.step in ('ready', 'posted') and (c.promised_on < t or c.step = 'posted');
  return query select 'purpose'::text, 'Every post had a type, a purpose and a yes'::text, count(*) filter (where c.kind is not null and c.purpose is not null and c.post_ok_at is not null)::numeric, nullif(count(*), 0)::numeric from content_calendar c where c.step = 'posted' and (c.posted_at at time zone 'Africa/Kigali')::date between p_from and p_to;
  return query select 'numbers'::text, 'Numbers written after 2 and 7 days'::text, count(*) filter (where exists (select 1 from content_post_stats s where s.post_id = q.id and (s.captured_at::timestamptz at time zone 'Africa/Kigali')::date between q.due and q.due + 1))::numeric, nullif(count(*), 0)::numeric
    from (select c.id, (c.posted_at at time zone 'Africa/Kigali')::date + d due from content_calendar c cross join unnest(array[2, 7]) d where c.step = 'posted') q where q.due between p_from and least(p_to, t - 2);
  return query select 'comments'::text, 'Comments answered on working days'::text, count(d.day)::numeric, nullif(count(*), 0)::numeric from generate_series(p_from, least(p_to, t - 1), interval '1 day') g left join studio_days d on d.day = g::date
    where exists (select 1 from call_center_rota r where r.day = g::date and r.agent_id = studio_holder());
end $$;
create or replace function public.studio_score(p_weeks int default 4) returns jsonb language sql stable security definer set search_path to 'public' as $$
  select case when login_ok() then (select jsonb_agg(jsonb_build_object('week', w, 'learning', w < (select score_from from studio_settings), 'lines', (select jsonb_agg(jsonb_build_object('key', key, 'label', label, 'have', coalesce(have, 0), 'total', total, 'points', case when total is not null then round(20 * coalesce(have, 0) / total) end)) from studio_lines(w, w + 6))) order by w desc)
    from (select kigali_today() - extract(dow from kigali_today())::int - 7 * i w from generate_series(0, least(greatest(p_weeks, 1), 12) - 1) i) x) end
$$;

-- In the weekly result of the person in charge: two of the five parts of 20 points.
do $$ begin
  if to_regprocedure('public.cc_lines_driver(uuid,date,date)') is null then alter function public.cc_lines(uuid, date, date) rename to cc_lines_driver; end if;
end $$;
create or replace function public.cc_lines(p_agent uuid, p_from date, p_to date) returns table (key text, label text, area text, max_points integer, have numeric, total numeric, target numeric) language plpgsql stable security definer set search_path to 'public' as $$
#variable_conflict use_column
declare v_mine boolean := p_agent is not null and p_agent = studio_holder() and p_agent is distinct from success_holder(); v_counts boolean; a numeric; b numeric;
begin
  v_counts := v_mine and p_from >= (select score_from from studio_settings);
  return query select l.key, l.label, l.area, case when not v_counts then l.max_points when l.key in ('on_time', 'logged') or l.area = 'promises' then 20 else 0 end, l.have, l.total, l.target from cc_lines_driver(p_agent, p_from, p_to) l;
  if not v_mine then return; end if;
  select sum(l.have / l.total), count(*) into a, b from studio_lines(p_from, p_to) l where l.key in ('full', 'day', 'purpose') and l.total is not null;
  return query select 'studio_posts'::text, 'Posts planned, approved and out on their day'::text, 'duties'::text, case when v_counts then 20 else 0 end, round(a * 100 / nullif(b, 0)), case when b > 0 then 100::numeric end, 0.9;
  select sum(l.have / l.total), count(*) into a, b from studio_lines(p_from, p_to) l where l.key in ('numbers', 'comments') and l.total is not null;
  return query select 'studio_care'::text, 'Numbers written and comments answered'::text, 'duties'::text, case when v_counts then 20 else 0 end, round(a * 100 / nullif(b, 0)), case when b > 0 then 100::numeric end, 0.9;
end $$;

-- ============================================================ every five minutes, and the texts
create or replace function public.studio_tick() returns int language plpgsql security definer set search_path to 'public' as $$
declare v_now timestamp := now() at time zone 'Africa/Kigali'; t date := v_now::date; w date; c record; n int := 0; v_planned int;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Only the system runs this'; end if;
  n := n + studio_fill_shows();
  -- Saturday at 18:00: is next week full?
  if extract(dow from t) = 6 and extract(hour from v_now) >= 18 then
    w := t + 1;
    select count(*) into v_planned from content_calendar where post_date between w and w + 6 and step not in ('idea', 'dropped') and (show_id is null or cards <> '[]');
    insert into studio_weeks (week_start, planned) values (w, v_planned) on conflict do nothing;
    if found then n := n + 1; if v_planned < (select per_week from studio_settings) then insert into notification_events (rule_key, payload) values ('studio_week_empty', jsonb_build_object('week', w, 'planned', v_planned, 'of', (select per_week from studio_settings))); end if; end if;
  end if;
  -- Approved, its hour passed two hours ago, and not posted.
  for c in select * from content_calendar where step = 'ready' and late_at is null and post_date is not null and post_date + coalesce(post_time, time '18:00') + interval '2 hours' < v_now loop
    update content_calendar set late_at = now() where id = c.id; n := n + 1;
    insert into notification_events (rule_key, payload) values ('studio_late', jsonb_build_object('title', c.title, 'day', c.post_date, 'post_id', c.id));
  end loop;
  return n;
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure::text sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('studio_holder', 'studio_lead', 'studio_status', 'studio_task', 'studio_driver_facts', 'studio_true_cards', 'studio_card_words', 'studio_all_agreed', 'studio_cards_written', 'studio_drivers', 'save_studio_show', 'studio_fill_shows', 'send_idea', 'save_studio_post', 'move_studio_post', 'ask_studio', 'decide_studio', 'post_is_out', 'boost_is_on', 'save_post_numbers',
      'add_studio_note', 'studio_note_done', 'ask_filming', 'decide_filming', 'cancel_filming', 'comments_answered', 'studio_alarm', 'studio_after', 'studio_lines', 'studio_score', 'cc_lines', 'cc_lines_driver', 'studio_tick') loop
    execute 'revoke all on function ' || f.sig || ' from public, anon, authenticated';
    if f.proname = 'studio_tick' then execute 'grant execute on function ' || f.sig || ' to service_role';
    elsif f.proname not in ('studio_holder', 'studio_status', 'studio_task', 'studio_driver_facts', 'studio_true_cards', 'studio_card_words', 'studio_all_agreed', 'studio_cards_written', 'studio_fill_shows', 'studio_lines', 'cc_lines', 'cc_lines_driver') then execute 'grant execute on function ' || f.sig || ' to authenticated'; end if;
  end loop;
end $$;

insert into notification_rules (key, label, description, schedule_label, audience, phase, sort_order, area, in_app, email, delivery) values
  ('studio_alarm', 'Social media: something serious', 'An angry comment that spreads, an accident or a journalist.', 'At once', array['md', 'resp:route_call_center'], 4, 710, 'Growth', true, true, 'instant'),
  ('studio_late', 'Social media: an approved post did not go out', 'Two hours after its time.', 'Two hours after', array['resp:social_media', 'resp:route_call_center'], 4, 711, 'Growth', true, true, 'instant'),
  ('studio_week_empty', 'Social media: next week is not full', 'Fewer posts planned than we want.', 'Every Saturday at 18:00', array['md', 'resp:social_media', 'resp:route_call_center'], 4, 712, 'Growth', true, true, 'instant')
on conflict (key) do nothing;

insert into studio_shows (name, byline, about, weekday, start_on, one_thing, opens, closes) values ('The Friday 5', 'A report by Mr. Kivu', 'Five of our drivers, every Friday: the photo, the car, what Mr. Kivu says, and a fun fact.', 5, '2027-01-15', 'Our drivers are great people', 'Five drivers. One Friday. Welcome to the Friday 5, a report by Mr. Kivu.', 'Who is your number 1? Tell us in the comments. See you next Friday.') on conflict (name) do nothing;
select studio_fill_shows();
commit;
