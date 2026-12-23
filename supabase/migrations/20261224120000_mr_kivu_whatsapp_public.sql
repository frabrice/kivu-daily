-- Mr. Kivu on WhatsApp for everyone (21 Dec 2026).
-- Staff keep their linked access (20261224090000). Every other number is
-- recognised by its phone: one of our drivers, a car owner, or a customer.
-- Customers can book a ride by chat; the booking is a normal Dispatch row
-- (for_kind 'whatsapp', booked by Mr. Kivu, so created_by is empty) and
-- the Call Center sees it on the Dispatch page like any other.

-- 1. Dispatch rows booked by Mr. Kivu on WhatsApp.
alter table public.dispatches add column if not exists wa_phone text;          -- the WhatsApp number that booked (digits)
alter table public.dispatches add column if not exists wa_told text;           -- last status the rider was told about
alter table public.dispatches add column if not exists rider_rating smallint check (rider_rating between 1 and 5);
alter table public.dispatches add column if not exists rider_feedback text;
alter table public.dispatches alter column created_by drop not null;
alter table public.dispatches drop constraint if exists dispatches_booked_by_someone;
alter table public.dispatches add constraint dispatches_booked_by_someone
  check (created_by is not null or wa_phone is not null);
create index if not exists dispatches_wa_idx on public.dispatches (wa_phone, created_at desc) where wa_phone is not null;

-- 2. One row per WhatsApp number that is not staff: name, saved Home, the
--    booking in progress, the last few messages, and the app nudge.
create table if not exists public.mr_kivu_wa_contacts (
  wa_phone text primary key,           -- digits only, e.g. 250788123456
  name text,                           -- their WhatsApp profile name
  home jsonb,                          -- {address, lat, lng}
  flow jsonb,                          -- the booking in progress
  flow_at timestamptz,
  history jsonb not null default '[]', -- last turns [{role, content}]
  nudged_at timestamptz,               -- when we asked them to get the app (once)
  blocked boolean not null default false,
  last_message_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.mr_kivu_wa_contacts enable row level security;
revoke all on public.mr_kivu_wa_contacts from anon, authenticated;
grant select on public.mr_kivu_wa_contacts to authenticated;
drop policy if exists mr_kivu_wa_contacts_read on public.mr_kivu_wa_contacts;
create policy mr_kivu_wa_contacts_read on public.mr_kivu_wa_contacts for select to authenticated
  using (is_managing_director());

-- 3. What he was asked and answered, for review and cost.
create table if not exists public.mr_kivu_wa_log (
  id bigint generated always as identity primary key,
  wa_phone text not null,
  kind text not null,                  -- customer | driver | owner
  question text,
  answer text,
  model text,
  tools jsonb,
  input_tokens int, output_tokens int, cache_read_tokens int,
  failed text,
  created_at timestamptz not null default now()
);
create index if not exists mr_kivu_wa_log_phone_idx on public.mr_kivu_wa_log (wa_phone, created_at desc);
alter table public.mr_kivu_wa_log enable row level security;
revoke all on public.mr_kivu_wa_log from anon, authenticated;
grant select on public.mr_kivu_wa_log to authenticated;
drop policy if exists mr_kivu_wa_log_read on public.mr_kivu_wa_log;
create policy mr_kivu_wa_log_read on public.mr_kivu_wa_log for select to authenticated
  using (is_managing_director());

-- 4. Every minute: check WhatsApp bookings and tell the rider about the
--    driver, the arrival and the end of the trip.
select cron.unschedule('mr-kivu-whatsapp-tick') where exists (select 1 from cron.job where jobname = 'mr-kivu-whatsapp-tick');
select cron.schedule(
  'mr-kivu-whatsapp-tick',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://nwpsfsxuiugtgpgjffnt.supabase.co/functions/v1/mr-kivu-whatsapp',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'notifications_cron_secret')
    ),
    body := '{"action":"tick"}'::jsonb,
    timeout_milliseconds := 55000
  )
  $$
);
