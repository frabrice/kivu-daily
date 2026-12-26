-- Paying a WhatsApp ride by MoMo, and refund requests (MD, 26 Dec 2026).
-- The Kivu Ride app does the charging. Here: what it told Mr. Kivu, every
-- request he made, the case he opens, and refunds: the Call Center asks,
-- Baptiste (IT) checks and approves. Nothing here moves money.
-- Undo: supabase/undo/whatsapp_momo_refunds.sql

-- 1. What the app said about a WhatsApp ride's payment.
alter table public.dispatches add column if not exists wa_pay_status text check (wa_pay_status in ('pending', 'paid', 'failed', 'expired', 'unknown'));
alter table public.dispatches add column if not exists wa_pay_amount numeric;
alter table public.dispatches add column if not exists wa_pay_ref text;
alter table public.dispatches add column if not exists wa_pay_at timestamptz;

-- 2. Every MoMo request, written before it is sent. Only the function writes.
create table if not exists public.mr_kivu_wa_pay_requests (
  id uuid primary key default gen_random_uuid(),
  dispatch_id uuid not null references public.dispatches(id) on delete restrict,
  wa_phone text not null,
  payer_phone text not null,
  amount numeric,
  reference text,
  result text,
  created_at timestamptz not null default now()
);
create index if not exists mr_kivu_wa_pay_requests_phone_idx on public.mr_kivu_wa_pay_requests (wa_phone, created_at desc);
create index if not exists mr_kivu_wa_pay_requests_dispatch_idx on public.mr_kivu_wa_pay_requests (dispatch_id);
create index if not exists mr_kivu_wa_pay_requests_ref_idx on public.mr_kivu_wa_pay_requests (reference);
alter table public.mr_kivu_wa_pay_requests enable row level security;
revoke all on public.mr_kivu_wa_pay_requests from anon, authenticated;

-- 3. A WhatsApp case, like one an agent logs. Only the function's own key can
--    call it. It goes to the agent on shift, else the one with the fewest open
--    cases. A second message within a day joins the open case.
create or replace function public.mr_kivu_open_case(p jsonb) returns json
language plpgsql security definer set search_path to 'public' as $$
declare
  v_phone text := nullif(trim(p->>'phone'), '');
  v_details text := nullif(trim(p->>'details'), '');
  v_priority text := coalesce(nullif(p->>'priority', ''), 'normal');
  v_ym text := to_char(now() at time zone 'Africa/Kigali', 'YYYY-MM');
  v_open record; v_assignee uuid; v_driver uuid; v_seq int; v_ref text; v_id uuid;
begin
  if v_phone is null or v_details is null then raise exception 'phone and details are required'; end if;
  perform pg_advisory_xact_lock(hashtext('mr_kivu_case:' || v_phone));

  select id, reference, assignee_id, priority into v_open from call_tickets
  where channel = 'whatsapp' and caller_phone = v_phone and status in ('open', 'in_progress', 'waiting_on_caller') and created_at > now() - interval '24 hours'
  order by created_at desc limit 1;
  if v_open.id is not null and not (v_priority = 'emergency' and v_open.priority <> 'emergency') then
    insert into call_ticket_updates (ticket_id, kind, body) values (v_open.id, 'note', 'From Mr. Kivu on WhatsApp: ' || v_details);
    update call_tickets set last_activity_at = now(), updated_at = now() where id = v_open.id;
    return json_build_object('id', v_open.id, 'reference', v_open.reference, 'added', true);
  end if;

  select s.agent_id into v_assignee from call_center_shifts s join profiles pr on pr.id = s.agent_id
  where s.ended_at is null and pr.is_active order by s.started_at desc limit 1;
  if v_assignee is null then
    select pr.id into v_assignee from profiles pr join departments d on d.id = pr.department_id
    where d.slug = 'call_center' and pr.is_active
    order by (select count(*) from call_tickets t where t.assignee_id = pr.id and t.status in ('open', 'in_progress', 'waiting_on_caller')), pr.created_at limit 1;
  end if;
  if v_assignee is null then raise exception 'No active Call Center person to give this case to'; end if;

  if p->>'caller_type' = 'driver' then
    select id into v_driver from drivers where right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9) = right(v_phone, 9)
    order by (contract_status = 'active') desc limit 1;
  end if;

  insert into call_ticket_counters (year_month, next_seq) values (v_ym, 2)
  on conflict (year_month) do update set next_seq = call_ticket_counters.next_seq + 1
  returning next_seq - 1 into v_seq;
  v_ref := 'CC-' || v_ym || '-' || lpad(v_seq::text, 3, '0');

  insert into call_tickets (reference, caller_name, caller_phone, caller_type, channel, driver_id, category, priority, details, actions_taken, status, assignee_id, assigned_at, promised_update_at)
  values (v_ref, coalesce(nullif(trim(p->>'name'), ''), 'WhatsApp customer'), v_phone, coalesce(nullif(p->>'caller_type', ''), 'passenger'), 'whatsapp', v_driver,
    coalesce(nullif(p->>'category', ''), 'general'), v_priority, v_details, 'Taken by Mr. Kivu on WhatsApp. Contact them on this number.', 'open', v_assignee, now(), now() + interval '2 hours')
  returning id into v_id;
  insert into call_ticket_updates (ticket_id, kind, to_status, to_assignee, body) values (v_id, 'created', 'open', v_assignee, 'Opened by Mr. Kivu on WhatsApp');
  insert into notification_events (rule_key, payload) values ('ticket_assigned', jsonb_build_object('ticket_id', v_id, 'recipient_id', v_assignee, 'reason', 'new'));
  if v_priority = 'emergency' then
    insert into notification_events (rule_key, payload) values ('ticket_emergency', jsonb_build_object('ticket_id', v_id));
  end if;
  return json_build_object('id', v_id, 'reference', v_ref, 'added', false);
end $$;
revoke all on function public.mr_kivu_open_case(jsonb) from public, anon, authenticated;
grant execute on function public.mr_kivu_open_case(jsonb) to service_role;

-- 4. Who approves refunds: a named duty, which Administration can hand to
--    someone else in Kivu Daily. Today: Baptiste.
insert into public.responsibilities (key, label, description, profile_id)
select 'refund_approver', 'Refund approver', 'Checks each refund the Call Center asks for, approves or declines it, and records when the money is sent.', id
from public.profiles where id = '97fb52ec-0a3a-4082-a857-ea29032ae486' and is_active
on conflict (key) do nothing;

create or replace function public.is_refund_approver() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from responsibilities r join profiles p on p.id = r.profile_id where r.key = 'refund_approver' and r.profile_id = auth.uid() and p.is_active);
$$;
create or replace function public.can_see_refunds() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select login_ok() and (is_managing_director() or is_refund_approver() or current_department_slug() = 'call_center');
$$;
revoke all on function public.is_refund_approver(), public.can_see_refunds() from public, anon;
grant execute on function public.is_refund_approver(), public.can_see_refunds() to authenticated;

-- 5. The requests. requested -> approved -> refunded, or requested -> declined.
create table if not exists public.refund_requests (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  trip_id bigint not null,                       -- the trip number in the Kivu Ride app
  customer_name text not null,
  customer_phone text not null,
  refund_phone text not null,                    -- the MoMo number that gets the money back
  paid_with text not null check (paid_with in ('momo', 'cash', 'momo_and_cash', 'card')),
  payment_reference text,
  amount numeric not null check (amount > 0),
  reason text not null check (reason in ('paid_twice', 'wrong_fare', 'no_ride', 'other')),
  details text not null,
  status text not null default 'requested' check (status in ('requested', 'approved', 'declined', 'refunded')),
  requested_by uuid not null references public.profiles(id),
  requested_at timestamptz not null default now(),
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  decision_note text,
  refunded_by uuid references public.profiles(id),
  refunded_at timestamptz,
  refund_reference text
);
-- A trip has one live refund at a time, and one MoMo reference proves one refund.
create unique index if not exists refund_requests_one_per_trip on public.refund_requests (trip_id) where status <> 'declined';
create unique index if not exists refund_requests_one_proof on public.refund_requests (upper(refund_reference)) where refund_reference is not null;
create index if not exists refund_requests_status_idx on public.refund_requests (status, requested_at desc);
alter table public.refund_requests enable row level security;
revoke all on public.refund_requests from anon, authenticated;
grant select on public.refund_requests to authenticated;
drop policy if exists refund_requests_read on public.refund_requests;
create policy refund_requests_read on public.refund_requests for select to authenticated using ((select can_see_refunds()));

create sequence if not exists public.refund_request_seq;
revoke all on sequence public.refund_request_seq from public, anon, authenticated;

-- What the approver checks: the trip as synced, and the MoMo requests we sent for it.
create or replace function public.refund_evidence(p_trip bigint) returns json
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not can_see_refunds() then raise exception 'You cannot see refunds'; end if;
  return json_build_object(
    'trip', (select json_build_object('status', t.status, 'fare', t.total_fare, 'payment_method', t.payment_method, 'payment_status', t.payment_status, 'rider', t.rider_name, 'rider_phone', t.rider_phone, 'driver', t.driver_name, 'plate', t.vehicle_plate, 'from', t.pickup_address, 'to', t.destination_address, 'at', coalesce(t.requested_at, t.created_at)) from platform_trips t where t.id = p_trip),
    'whatsapp', (select json_build_object('status', d.wa_pay_status, 'amount', d.wa_pay_amount, 'reference', d.wa_pay_ref, 'at', d.wa_pay_at) from dispatches d where d.platform_trip_id = p_trip and not d.sandbox and d.wa_pay_status is not null limit 1),
    'requests', (select coalesce(json_agg(json_build_object('payer', r.payer_phone, 'amount', r.amount, 'reference', r.reference, 'result', r.result, 'at', r.created_at) order by r.created_at), '[]'::json) from mr_kivu_wa_pay_requests r join dispatches d on d.id = r.dispatch_id where d.platform_trip_id = p_trip and not d.sandbox));
end $$;

create or replace function public.request_refund(p jsonb) returns json
language plpgsql security definer set search_path to 'public' as $$
declare
  v_me uuid := auth.uid(); v_trip platform_trips%rowtype; v_id uuid; v_ref text;
  v_phone text := regexp_replace(coalesce(p->>'refund_phone', ''), '\D', '', 'g');
  v_amount numeric := nullif(p->>'amount', '')::numeric;
begin
  if not login_ok() or current_department_slug() <> 'call_center' or not exists (select 1 from profiles where id = v_me and is_active) then
    raise exception 'Only the Call Center can ask for a refund';
  end if;
  select * into v_trip from platform_trips where id = nullif(p->>'trip_id', '')::bigint;
  if v_trip.id is null then raise exception 'No trip with that number. Check it on the Trips page (new trips take about 2 minutes to appear).'; end if;
  if v_amount is null or v_amount <= 0 or v_amount <> trunc(v_amount) then raise exception 'Write the amount in RWF, without decimals'; end if;
  if v_amount > coalesce(v_trip.total_fare, 0) then raise exception 'A refund cannot be more than the trip''s fare (% RWF)', trunc(coalesce(v_trip.total_fare, 0)); end if;
  if v_phone !~ '^(250|0)?7[2389]\d{7}$' then raise exception 'Write the MoMo number that gets the money back, like 0788 123 456'; end if;
  if length(trim(coalesce(p->>'details', ''))) < 10 then raise exception 'Say what happened, in a sentence'; end if;
  if exists (select 1 from refund_requests where trip_id = v_trip.id and status <> 'declined') then raise exception 'This trip already has a refund request'; end if;
  v_ref := 'RF-' || to_char(now() at time zone 'Africa/Kigali', 'YYYY') || '-' || lpad(nextval('refund_request_seq')::text, 4, '0');
  insert into refund_requests (reference, trip_id, customer_name, customer_phone, refund_phone, paid_with, payment_reference, amount, reason, details, requested_by)
  values (v_ref, v_trip.id, coalesce(nullif(trim(p->>'customer_name'), ''), v_trip.rider_name, 'Customer'), coalesce(nullif(trim(p->>'customer_phone'), ''), v_trip.rider_phone, '0' || right(v_phone, 9)),
    '0' || right(v_phone, 9), p->>'paid_with', nullif(trim(p->>'payment_reference'), ''), v_amount, p->>'reason', trim(p->>'details'), v_me)
  returning id into v_id;
  insert into notifications (user_id, type, title, message, link, tone, dedupe_key)
  select r.profile_id, 'refund', 'A refund waits for you', v_ref || ': ' || trim(to_char(v_amount, 'FM999,999,999')) || ' RWF for trip #' || v_trip.id || '. Check it, then approve or decline.', '/call-center/refunds', 'warning', 'refund-new-' || v_id
  from responsibilities r join profiles x on x.id = r.profile_id where r.key = 'refund_approver' and x.is_active;
  return json_build_object('id', v_id, 'reference', v_ref);
end $$;

create or replace function public.decide_refund(p_id uuid, p_approve boolean, p_note text) returns void
language plpgsql security definer set search_path to 'public' as $$
declare r refund_requests%rowtype;
begin
  if not login_ok() or not is_refund_approver() then raise exception 'Only the person who approves refunds can decide'; end if;
  if p_approve is null then raise exception 'Choose approve or decline'; end if;
  select * into r from refund_requests where id = p_id for update;
  if r.id is null then raise exception 'Refund request not found'; end if;
  if r.requested_by = auth.uid() then raise exception 'You cannot decide your own request'; end if;
  if r.status <> 'requested' then raise exception 'This request was already decided'; end if;
  if length(trim(coalesce(p_note, ''))) < 5 then raise exception 'Write what you checked, or why you decline'; end if;
  update refund_requests set status = case when p_approve then 'approved' else 'declined' end, decided_by = auth.uid(), decided_at = now(), decision_note = trim(p_note) where id = p_id;
  insert into notifications (user_id, type, title, message, link, tone, dedupe_key)
  values (r.requested_by, 'refund', case when p_approve then 'Refund approved' else 'Refund declined' end,
    r.reference || ': ' || trim(p_note) || case when p_approve then ' The money is not sent yet: you will get another message.' else ' Please tell the customer.' end, '/call-center/refunds', case when p_approve then 'success' else 'warning' end, 'refund-decided-' || r.id);
end $$;

create or replace function public.mark_refunded(p_id uuid, p_reference text) returns void
language plpgsql security definer set search_path to 'public' as $$
declare r refund_requests%rowtype;
begin
  if not login_ok() or not is_refund_approver() then raise exception 'Only the person who approves refunds can record this'; end if;
  select * into r from refund_requests where id = p_id for update;
  if r.id is null then raise exception 'Refund request not found'; end if;
  if r.status <> 'approved' then raise exception 'Approve the refund first, and record it once'; end if;
  if length(trim(coalesce(p_reference, ''))) < 4 then raise exception 'Write the MoMo transaction number'; end if;
  if exists (select 1 from refund_requests where upper(refund_reference) = upper(trim(p_reference))) then raise exception 'That transaction number is already on another refund'; end if;
  update refund_requests set status = 'refunded', refunded_by = auth.uid(), refunded_at = now(), refund_reference = trim(p_reference) where id = p_id;
  insert into notifications (user_id, type, title, message, link, tone, dedupe_key)
  values (r.requested_by, 'refund', 'Refund sent', r.reference || ': the money was sent to ' || r.refund_phone || '. Please tell the customer.', '/call-center/refunds', 'success', 'refund-sent-' || r.id);
end $$;

revoke all on function public.refund_evidence(bigint), public.request_refund(jsonb), public.decide_refund(uuid, boolean, text), public.mark_refunded(uuid, text) from public, anon;
grant execute on function public.refund_evidence(bigint), public.request_refund(jsonb), public.decide_refund(uuid, boolean, text), public.mark_refunded(uuid, text) to authenticated;
