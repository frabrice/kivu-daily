-- People may edit their own name, picture and links, but not what decides
-- their access: until now a direct request could change one's own role or
-- department. Checks direct requests only; the app's own functions still work.
create or replace function public.guard_own_profile() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  if current_user not in ('authenticated', 'anon') or is_managing_director() then return new; end if;
  if tg_op = 'INSERT' then
    if new.role is distinct from 'employee' then raise exception 'Only Administration sets a role'; end if;
  elsif (new.id, new.role, new.department_id, new.is_active, new.email, new.terminated_at, new.responsibility_label, new.created_at)
     is distinct from (old.id, old.role, old.department_id, old.is_active, old.email, old.terminated_at, old.responsibility_label, old.created_at) then
    raise exception 'Only Administration can change a role, department or email';
  end if;
  return new;
end $$;
drop trigger if exists aa_guard_own_profile on public.profiles;
create trigger aa_guard_own_profile before insert or update on public.profiles for each row execute function public.guard_own_profile();
