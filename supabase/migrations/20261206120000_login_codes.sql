-- Six-digit email code at every sign-in (MD, 6 Dec 2026).
-- A password alone no longer opens Kivu Daily: after it, the person gets a
-- 6-digit code by email, and only a sign-in (session) that entered its code
-- can read or change anything. The edge function login-code sends and checks
-- codes; this file holds what it needs. The rule on every table comes in a
-- second file, once the code screen is live, so nobody is locked out.

-- Codes sent: only a hash is kept, never the code itself.
create table if not exists public.login_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists login_codes_user_idx on public.login_codes (user_id, created_at desc);
alter table public.login_codes enable row level security;  -- no policies: only the edge function (service role) touches it

-- Sign-ins that entered their code.
create table if not exists public.login_sessions (
  session_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  verified_at timestamptz not null default now()
);
create index if not exists login_sessions_user_idx on public.login_sessions (user_id);
alter table public.login_sessions enable row level security;  -- no policies

-- Has this sign-in entered its code? Used by the app and by the rule on every table.
create or replace function public.login_ok()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from login_sessions s
    where s.user_id = auth.uid()
      and s.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
  );
$$;
revoke all on function public.login_ok() from public;
grant execute on function public.login_ok() to authenticated;

-- Old rows are cleaned up by themselves: codes after a day, sign-ins after 30 days.
create or replace function public.login_cleanup()
returns void language sql security definer set search_path to 'public' as $$
  delete from login_codes where created_at < now() - interval '1 day';
  delete from login_sessions where verified_at < now() - interval '30 days';
$$;
revoke all on function public.login_cleanup() from public, anon, authenticated;
grant execute on function public.login_cleanup() to service_role;

-- Forgot password: when links were asked for, to allow at most 3 an hour.
create table if not exists public.password_reset_requests (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists password_reset_requests_idx on public.password_reset_requests (profile_id, created_at desc);
alter table public.password_reset_requests enable row level security;  -- no policies
