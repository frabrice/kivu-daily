-- Takes back 20270103090000 (the Users page). The download numbers that were
-- typed in and Mr. Kivu's daily record are kept: drop the two tables by hand
-- only if they are really not needed (last two lines).
begin;
drop trigger if exists mr_kivu_wa_contacts_day on public.mr_kivu_wa_contacts;
drop trigger if exists mr_kivu_whatsapp_day on public.mr_kivu_whatsapp;
drop function if exists public.users_list();
drop function if exists public.users_stats();
drop function if exists public.user_events();
drop function if exists public.user_known();
drop function if exists public.note_mr_kivu_wa_day();
drop function if exists public.user_key(text);
commit;
-- drop table public.mr_kivu_wa_days;
-- drop table public.app_download_counts;
