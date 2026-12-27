-- Undo of 20270110090000_studio_videos.sql. Put the old website back first.
-- It forgets where each video was posted. The files in the bucket "studio", under videos/, stay; remove them by hand.
begin;
drop function if exists public.video_is_out(uuid, text, date, text);
drop function if exists public.video_not_out(uuid, text);
drop table if exists public.studio_video_posts;
drop table if exists public.studio_videos;
commit;
