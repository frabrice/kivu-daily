-- Takes back 20261229091000. The list of reminders already sent is kept.
begin;
revoke execute on function public.remind_colleagues(uuid[], text) from authenticated;
commit;
