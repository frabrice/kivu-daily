-- Sign-in codes by SMS, staying signed in while you use it, and Mail
-- (company mailboxes on Purelymail) inside Kivu Daily (23 Dec 2026).

-- 1. The phone that gets this person's codes. Written only by the login-code
--    function, after a code sent to that phone was typed back.
create table if not exists public.login_phones (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  phone text not null check (phone ~ '^[0-9]{9,15}$'),   -- 250788123456
  verified_at timestamptz not null default now()
);
alter table public.login_phones enable row level security;
revoke all on public.login_phones from anon, authenticated;
grant select, delete on public.login_phones to authenticated;
drop policy if exists login_phones_read on public.login_phones;
create policy login_phones_read on public.login_phones for select to authenticated
  using ((select login_ok()) and (profile_id = auth.uid() or is_managing_director()));
-- Administration can clear a lost phone; the person's codes go to email again.
drop policy if exists login_phones_clear on public.login_phones;
create policy login_phones_clear on public.login_phones for delete to authenticated
  using ((select login_ok()) and is_managing_director());

-- A code only does the one thing it was sent for.
alter table public.login_codes
  add column if not exists purpose text not null default 'login',
  add column if not exists phone text;
do $$ begin
  alter table public.login_codes add constraint login_codes_purpose_check check (purpose in ('login', 'confirm', 'phone'));
exception when duplicate_object then null; end $$;

-- 2. On an own device the 30 days start again each time Kivu Daily is opened,
--    so people who use it stay signed in. Shared computers are not extended,
--    and a sign-in that has already ended is not revived.
create or replace function public.login_touch()
returns void language sql security definer set search_path to 'public' as $$
  update login_sessions set expires_at = now() + interval '30 days'
  where user_id = auth.uid()
    and session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
    and device = 'own'
    and expires_at > now()
    and expires_at < now() + interval '29 days';
$$;
revoke all on function public.login_touch() from public, anon;
grant execute on function public.login_touch() to authenticated;

-- 3. Mailboxes. The app password is encrypted by the mail function with a key
--    the database does not have. Nobody reads this table from the app, not
--    even Administration: only the function (service role) does.
--    One person can have several (their own and administration@), and several
--    people can share one, each with their own app password and signature.
create table if not exists public.mail_accounts (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  address text not null,
  secret text not null,
  signature jsonb not null default '{}'::jsonb,
  connected_at timestamptz not null default now(),
  unique (profile_id, address)
);
alter table public.mail_accounts enable row level security;  -- no policies on purpose
revoke all on public.mail_accounts from anon, authenticated;

-- Someone who leaves: Kivu Daily forgets their mail password and phone.
create or replace function public.forget_mail_of_leavers()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.is_active = false and coalesce(old.is_active, true) then
    delete from public.mail_accounts where profile_id = new.id;
    delete from public.login_phones where profile_id = new.id;
  end if;
  return new;
end $$;
revoke all on function public.forget_mail_of_leavers() from public, anon, authenticated;
drop trigger if exists profiles_forget_mail on public.profiles;
create trigger profiles_forget_mail after update of is_active on public.profiles
  for each row execute function public.forget_mail_of_leavers();
