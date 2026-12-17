-- Signing in, the calmer way (17 Dec 2026).
-- * At the email code the person says whether this is their own device or a
--   shared computer. Own device: the sign-in lasts 30 days. Shared: 12 hours
--   at most (the app also signs out after 1 hour without use).
-- * Someone marked as no longer active is signed out everywhere at once.
-- * "Sign out of all my devices" ends every sign-in of the person.
-- * A few sensitive actions (confirming driver money, payroll payments,
--   removing staff, changing someone's access) need an email code entered in
--   the last 15 minutes; the app asks for one and then carries on.

alter table public.login_sessions
  add column if not exists device text not null default 'own',
  add column if not exists expires_at timestamptz,
  add column if not exists confirmed_at timestamptz;
do $$ begin
  alter table public.login_sessions add constraint login_sessions_device_check check (device in ('own', 'shared'));
exception when duplicate_object then null; end $$;

-- Sign-ins made before today keep working for 30 days from their code.
update public.login_sessions set expires_at = verified_at + interval '30 days' where expires_at is null;

create or replace function public.login_ok()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from login_sessions s
    where s.user_id = auth.uid()
      and s.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
      and (s.expires_at is null or s.expires_at > now())
  ) and not exists (
    select 1 from profiles p where p.id = auth.uid() and p.is_active = false
  );
$$;
revoke all on function public.login_ok() from public;
grant execute on function public.login_ok() to authenticated;

-- Raised as KD002: the app sees it, asks for a code, and tries again.
create or replace function public.require_fresh_code(p_minutes int default 15)
returns void language plpgsql stable security definer set search_path to 'public' as $$
begin
  if auth.uid() is null then return; end if;  -- the server itself (service role, scheduled jobs)
  if not exists (
    select 1 from login_sessions s
    where s.user_id = auth.uid()
      and s.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
      and coalesce(s.confirmed_at, s.verified_at) > now() - make_interval(mins => p_minutes)
  ) then
    raise exception 'For this, enter a new code from your email.' using errcode = 'KD002';
  end if;
end $$;
revoke all on function public.require_fresh_code(int) from public, anon;
grant execute on function public.require_fresh_code(int) to authenticated;

-- Ends every sign-in of the person asking (the app then also ends the
-- browser sessions with a global sign-out).
create or replace function public.sign_out_everywhere()
returns void language sql security definer set search_path to 'public' as $$
  delete from login_sessions where user_id = auth.uid();
$$;
revoke all on function public.sign_out_everywhere() from public, anon;
grant execute on function public.sign_out_everywhere() to authenticated;

-- No longer active: every sign-in ends now, not at the next idle sign-out.
create or replace function public.end_sign_ins_of_leavers()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.is_active = false and coalesce(old.is_active, true) then
    delete from public.login_sessions where user_id = new.id;
    delete from auth.sessions where user_id = new.id;
  end if;
  return new;
end $$;
revoke all on function public.end_sign_ins_of_leavers() from public, anon, authenticated;
drop trigger if exists profiles_end_sign_ins on public.profiles;
create trigger profiles_end_sign_ins after update of is_active on public.profiles
  for each row execute function public.end_sign_ins_of_leavers();

-- The sensitive actions: each starts by asking for a fresh code.
do $$
declare r record; def text;
begin
  for r in
    select p.oid, p.proname, l.lanname from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace join pg_language l on l.oid = p.prolang
    where n.nspname = 'public' and p.proname in (
      'md_confirm_driver_money', 'confirm_driver_deposit', 'mark_driver_payroll_paid',
      'confirm_payroll_employee_removal', 'confirm_driver_terminated', 'admin_update_employee')
  loop
    if r.lanname <> 'plpgsql' then raise exception '% is not plpgsql', r.proname; end if;
    def := pg_get_functiondef(r.oid);
    continue when def ~ 'require_fresh_code';
    -- The first BEGIN is the body's (each of these has exactly one).
    def := regexp_replace(def, '\mBEGIN\M', E'BEGIN\n  PERFORM public.require_fresh_code();', 'i');
    execute def;
  end loop;
end $$;
