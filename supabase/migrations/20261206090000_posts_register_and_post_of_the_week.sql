-- Posts register and post of the week (MD, 6 Dec 2026).
-- Every Call Center agent posts a video and a story on their day. Each post is
-- registered here (who, when, title, caption, link), the whole team votes for
-- the best one every Sunday, and the winner is boosted. Numbers per post come
-- from the platforms (Meta / TikTok) into content_post_stats, or are typed in
-- until that link is live.

-- 1. The register: the existing content calendar, with who made it and where it is.
alter table public.content_calendar
  add column if not exists title text,
  add column if not exists made_by uuid references public.profiles(id) on delete set null,
  add column if not exists posted_at timestamptz,
  add column if not exists post_url text,
  add column if not exists has_story boolean not null default false,
  add column if not exists consent_ok boolean not null default false,
  add column if not exists external_ids jsonb not null default '{}'::jsonb,
  add column if not exists boosted_at timestamptz;

create index if not exists content_calendar_made_by_idx on public.content_calendar (made_by, post_date);

-- Everyone signed in sees the register (they vote on it); the poster, Social
-- Media, Call Center, Growth and the MD can add and edit posts.
drop policy if exists content_calendar_select on public.content_calendar;
drop policy if exists content_calendar_write on public.content_calendar;
create policy content_calendar_select on public.content_calendar for select to authenticated using (true);
create policy content_calendar_insert on public.content_calendar for insert to authenticated
  with check (is_managing_director() or current_department_slug() in ('social_media', 'call_center', 'marketing_sales_bd'));
create policy content_calendar_update on public.content_calendar for update to authenticated
  using (is_managing_director() or current_department_slug() = 'social_media' or made_by = auth.uid() or created_by = auth.uid())
  with check (is_managing_director() or current_department_slug() = 'social_media' or made_by = auth.uid() or created_by = auth.uid());
create policy content_calendar_delete on public.content_calendar for delete to authenticated
  using (is_managing_director() or current_department_slug() = 'social_media' or created_by = auth.uid());

-- 2. Sunday vote: one vote per person per week (Monday to Sunday, Kigali),
-- only on Sunday, only for a post published that week. A person can change
-- their vote until Sunday ends.
create table if not exists public.content_votes (
  id uuid primary key default gen_random_uuid(),
  week_start date not null,
  post_id uuid not null references public.content_calendar(id) on delete cascade,
  voter_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (week_start, voter_id)
);
create index if not exists content_votes_post_idx on public.content_votes (post_id);

create or replace function public.content_vote_open(p_post uuid, p_week date)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select extract(isodow from (now() at time zone 'Africa/Kigali'))::int = 7
     and p_week = (now() at time zone 'Africa/Kigali')::date - 6
     and exists (select 1 from content_calendar c where c.id = p_post and c.status = 'posted'
                 and c.post_date between p_week and p_week + 6);
$$;

alter table public.content_votes enable row level security;
drop policy if exists content_votes_select on public.content_votes;
drop policy if exists content_votes_insert on public.content_votes;
drop policy if exists content_votes_update on public.content_votes;
drop policy if exists content_votes_delete on public.content_votes;
create policy content_votes_select on public.content_votes for select to authenticated using (true);
create policy content_votes_insert on public.content_votes for insert to authenticated
  with check (voter_id = auth.uid() and content_vote_open(post_id, week_start));
create policy content_votes_update on public.content_votes for update to authenticated
  using (voter_id = auth.uid()) with check (voter_id = auth.uid() and content_vote_open(post_id, week_start));
create policy content_votes_delete on public.content_votes for delete to authenticated
  using (voter_id = auth.uid() and extract(isodow from (now() at time zone 'Africa/Kigali'))::int = 7);

-- 3. How each post is doing: one row per post, platform and reading. The
-- platform sync writes source 'api'; until it is connected, Social Media or
-- the poster types the numbers in (source 'manual').
create table if not exists public.content_post_stats (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.content_calendar(id) on delete cascade,
  platform text not null,
  captured_at timestamptz not null default now(),
  views integer, reach integer, likes integer, comments integer, shares integer, saves integer,
  source text not null default 'manual' check (source in ('manual', 'api')),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null
);
create index if not exists content_post_stats_post_idx on public.content_post_stats (post_id, captured_at desc);

alter table public.content_post_stats enable row level security;
drop policy if exists content_post_stats_select on public.content_post_stats;
drop policy if exists content_post_stats_insert on public.content_post_stats;
create policy content_post_stats_select on public.content_post_stats for select to authenticated using (true);
create policy content_post_stats_insert on public.content_post_stats for insert to authenticated
  with check (source = 'manual' and exists (select 1 from content_calendar c where c.id = post_id
    and (is_managing_director() or current_department_slug() = 'social_media' or c.made_by = auth.uid() or c.created_by = auth.uid())));

-- Live updates for the register and the vote.
do $$ begin
  begin alter publication supabase_realtime add table public.content_votes; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.content_calendar; exception when duplicate_object then null; end;
end $$;
