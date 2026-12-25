-- Takes back 20261230091000: nobody new is taken through the tour, everyone
-- in it can use the whole app at once. What was done is kept. The profile
-- guard (20261230090000) stays: it closes a security hole.
begin;
drop trigger if exists new_staff_row_added on public.profiles;
drop trigger if exists new_staff_row_moved on public.profiles;
update public.new_staff set closed_at = now(), decision = 'stopped', decision_note = 'Tour switched off' where closed_at is null;
delete from public.notification_rules where key = 'first_days_late';
revoke execute on function public.check_first_days(uuid) from service_role;
commit;
