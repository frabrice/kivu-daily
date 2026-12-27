/*
# The Studio: our videos (MD, 27 Dec 2026)

Every finished video in one place, one line per language: its file for the phone
(tall) and for YouTube (wide), and where it is posted already. A video counts as
posted when at least one place is marked. The files stay in the private bucket
"studio", under videos/.
Undo: supabase/undo/studio_videos.sql
*/
begin;

create table if not exists public.studio_videos (
  id uuid primary key default gen_random_uuid(),
  film text not null check (film ~ '^[a-z0-9-]{2,60}$'),
  grp text not null check (grp in ('kivu', 'drivers', 'riders', 'kids', 'prestige', 'other')),
  sort int not null default 100,
  name text not null check (length(trim(name)) between 2 and 90),
  about text,
  language text not null check (language in ('en', 'rw', 'fr', 'any')),
  seconds int check (seconds between 1 and 7200),
  voice text not null default 'later' check (voice in ('later', 'in', 'none')),
  cover text, tall text, wide text, tall_bytes bigint, wide_bytes bigint,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (film, language)
);
create table if not exists public.studio_video_posts (
  video_id uuid not null references public.studio_videos(id) on delete cascade,
  platform text not null check (platform in ('YouTube', 'Instagram', 'TikTok', 'X')),
  posted_on date not null, url text,
  by_id uuid references public.profiles(id) on delete set null, at timestamptz not null default now(),
  primary key (video_id, platform)
);

do $$
declare t text;
begin
  foreach t in array array['studio_videos', 'studio_video_posts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists login_code_required on public.%I', t);
    execute format('create policy login_code_required on public.%I as restrictive for all to authenticated using ((select login_ok())) with check ((select login_ok()))', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_read', t);
  end loop;
end $$;

-- Posted on one place, or the link and the day of it corrected.
create or replace function public.video_is_out(p_id uuid, p_platform text, p_day date, p_url text default null) returns void language plpgsql security definer set search_path to 'public' as $$
declare v text := nullif(trim(coalesce(p_url, '')), '');
begin
  if not studio_lead() then raise exception 'Only the person in charge of social media marks a video as posted'; end if;
  if not exists (select 1 from studio_videos where id = p_id) then raise exception 'This video is not here any more'; end if;
  if p_platform is null or p_platform not in ('YouTube', 'Instagram', 'TikTok', 'X') then raise exception 'Choose where it is posted'; end if;
  if p_day is null or p_day > kigali_today() then raise exception 'Choose the day it was posted, today or before'; end if;
  if v is not null and v !~* '^https://[^[:space:]]+$' then raise exception 'The link must start with https://'; end if;
  insert into studio_video_posts (video_id, platform, posted_on, url, by_id) values (p_id, p_platform, p_day, v, auth.uid())
    on conflict (video_id, platform) do update set posted_on = excluded.posted_on, url = excluded.url, by_id = excluded.by_id, at = now();
end $$;
create or replace function public.video_not_out(p_id uuid, p_platform text) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not studio_lead() then raise exception 'Only the person in charge of social media changes this'; end if;
  delete from studio_video_posts where video_id = p_id and platform = p_platform;
end $$;

do $$
declare f text;
begin
  foreach f in array array['video_is_out(uuid, text, date, text)', 'video_not_out(uuid, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
commit;
