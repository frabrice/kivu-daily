/*
# Presentations only for the team (27 Dec 2026)

The sales presentations are files on the site: anyone with the link can open
them. The team's own presentations are not. They are kept in a private bucket,
and each one says who can open it: everyone on the team, some departments, or
the person who holds a duty. Administration opens all of them.
The words and files are uploaded by scripts/presentations/upload-team.mjs,
never written in the code.
Undo: supabase/undo/team_presentations.sql
*/
begin;

create table if not exists public.team_presentations (
  id text primary key check (id ~ '^team-[a-z-]+$'),
  sort int not null default 0,
  everyone boolean not null default false,
  departments text[] not null default '{}',
  duties text[] not null default '{}',
  info jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.team_presentations enable row level security;

create or replace function public.can_open_team_presentation(p_id text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select login_ok() and exists (
    select 1 from team_presentations t
    where t.id = p_id
      and exists (select 1 from profiles where id = auth.uid())
      and (is_managing_director() or t.everyone or current_department_slug() = any (t.departments)
           or exists (select 1 from responsibilities r where r.profile_id = auth.uid() and r.key = any (t.duties)))
  );
$$;
revoke all on function public.can_open_team_presentation(text) from public, anon;
grant execute on function public.can_open_team_presentation(text) to authenticated;

drop policy if exists team_presentations_select on public.team_presentations;
create policy team_presentations_select on public.team_presentations for select to authenticated
  using (public.can_open_team_presentation(id));
revoke insert, update, delete, truncate on public.team_presentations from anon, authenticated;
revoke select on public.team_presentations from anon;
grant select on public.team_presentations to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('team-presentations', 'team-presentations', false, 20971520, array['text/html', 'image/jpeg', 'application/pdf', 'text/plain'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Read only, and only the ones this person can open. Nobody writes here from the app.
drop policy if exists team_presentations_files on storage.objects;
create policy team_presentations_files on storage.objects for select to authenticated
  using (bucket_id = 'team-presentations' and public.can_open_team_presentation(split_part(name, '/', 1)));

commit;
