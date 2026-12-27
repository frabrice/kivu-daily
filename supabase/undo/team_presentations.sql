-- Undo 20270108092000_team_presentations.sql. The files stay in the private
-- bucket, closed to everyone; empty it from the dashboard if you want them gone.
begin;
drop policy if exists team_presentations_files on storage.objects;
drop table if exists public.team_presentations;
drop function if exists public.can_open_team_presentation(text);
commit;
