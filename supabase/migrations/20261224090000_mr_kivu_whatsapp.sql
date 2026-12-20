-- Mr. Kivu on WhatsApp, for staff (20 Dec 2026).
-- A staff member links their WhatsApp number from Kivu Daily: the app shows
-- a 6-digit code, they send "LINK 123456" to Mr. Kivu's WhatsApp number, and
-- that number is theirs. Messages from a linked number are answered by
-- Mr. Kivu as that person, with exactly their access (edge function
-- mr-kivu-whatsapp). Unknown numbers are told it is for the team only.

create table if not exists public.mr_kivu_whatsapp (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  wa_phone text unique,                -- digits only, e.g. 250788123456; null until linked
  code_hash text,                      -- sha256 of profile_id:code while a link is waiting
  code_expires_at timestamptz,
  linked_at timestamptz,
  last_message_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.mr_kivu_whatsapp enable row level security;
revoke all on public.mr_kivu_whatsapp from anon;
grant select, delete on public.mr_kivu_whatsapp to authenticated;

-- You see and remove only your own link (the edge function writes it).
drop policy if exists mr_kivu_whatsapp_read on public.mr_kivu_whatsapp;
create policy mr_kivu_whatsapp_read on public.mr_kivu_whatsapp for select to authenticated
  using (profile_id = auth.uid() or is_managing_director());
drop policy if exists mr_kivu_whatsapp_delete on public.mr_kivu_whatsapp;
create policy mr_kivu_whatsapp_delete on public.mr_kivu_whatsapp for delete to authenticated
  using (profile_id = auth.uid() or is_managing_director());

-- WhatsApp can deliver the same message twice: each is answered once.
create table if not exists public.mr_kivu_whatsapp_seen (
  message_id text primary key,
  seen_at timestamptz not null default now()
);
alter table public.mr_kivu_whatsapp_seen enable row level security;  -- no policies: the edge function only
