-- Receipts: proof of payment given to whoever pays Kivu Ride (mostly a
-- driver's first deposit). Recovery (Fleet, Finance, IT, anyone given
-- Recovery) and the MD make them. Each has a number (KR-RCT-YYYY-NNNN) and a
-- secret code; the QR code on the PDF opens /receipt/<number>?c=<code>,
-- a public page that says whether the receipt is real. A receipt is never
-- deleted: it can be voided, with the reason.
--
-- A receipt is a document only: it doesn't record the money. The payment is
-- still recorded in Recovery as usual.

create sequence if not exists receipt_seq;

create table if not exists receipts (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  code text not null default substr(md5(gen_random_uuid()::text), 1, 10),
  driver_id uuid references drivers(id) on delete set null,
  payer_name text not null,
  payer_phone text,
  paid_on date not null,
  amount numeric not null check (amount > 0),
  method text not null check (method in ('momo', 'bank')),
  bank_name text,
  reference text,
  reason text not null check (reason in ('first_deposit', 'collateral', 'payment', 'fine', 'other')),
  note text,
  plate text,
  status text not null default 'issued' check (status in ('issued', 'voided')),
  void_reason text,
  voided_by uuid references profiles(id) on delete set null,
  voided_at timestamptz,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists receipts_paid_on on receipts (paid_on desc);
create index if not exists receipts_driver on receipts (driver_id);
alter table receipts enable row level security;
drop policy if exists receipts_read on receipts;
create policy receipts_read on receipts for select to authenticated using (recovery_staff());

-- Make a receipt: p = {driver_id?, payer_name, payer_phone?, paid_on, amount, method, bank_name?, reference?, reason, note?, plate?}
create or replace function public.issue_receipt(p jsonb)
returns receipts language plpgsql security definer set search_path to 'public' as $$
declare
  r receipts;
  v_paid date := (p->>'paid_on')::date;
begin
  if not recovery_staff() then raise exception 'Only Recovery, Finance or the MD can make receipts'; end if;
  if length(trim(coalesce(p->>'payer_name', ''))) < 3 then raise exception 'Write the name of who paid'; end if;
  if v_paid is null then raise exception 'Choose the date paid'; end if;
  if v_paid > (now() at time zone 'Africa/Kigali')::date then raise exception 'The date paid can''t be in the future'; end if;
  if coalesce((p->>'amount')::numeric, 0) <= 0 then raise exception 'Enter the amount'; end if;
  if p->>'reason' = 'other' and nullif(trim(p->>'note'), '') is null then raise exception 'Say what the payment is for'; end if;
  insert into receipts (number, driver_id, payer_name, payer_phone, paid_on, amount, method, bank_name, reference, reason, note, plate, created_by)
  values (
    'KR-RCT-' || to_char(v_paid, 'YYYY') || '-' || lpad(nextval('receipt_seq')::text, 4, '0'),
    nullif(p->>'driver_id', '')::uuid, trim(p->>'payer_name'), nullif(trim(p->>'payer_phone'), ''), v_paid, (p->>'amount')::numeric,
    p->>'method', case when p->>'method' = 'bank' then coalesce(nullif(trim(p->>'bank_name'), ''), 'Bank') end,
    nullif(trim(p->>'reference'), ''), p->>'reason', nullif(trim(p->>'note'), ''), nullif(trim(p->>'plate'), ''), auth.uid())
  returning * into r;
  return r;
end $$;
revoke all on function public.issue_receipt(jsonb) from public, anon;
grant execute on function public.issue_receipt(jsonb) to authenticated;

create or replace function public.void_receipt(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not recovery_staff() then raise exception 'Only Recovery, Finance or the MD can void receipts'; end if;
  if nullif(trim(p_reason), '') is null then raise exception 'Say why the receipt is voided'; end if;
  update receipts set status = 'voided', void_reason = trim(p_reason), voided_by = auth.uid(), voided_at = now()
  where id = p_id and status = 'issued';
  if not found then raise exception 'Receipt not found, or already voided'; end if;
end $$;
revoke all on function public.void_receipt(uuid, text) from public, anon;
grant execute on function public.void_receipt(uuid, text) to authenticated;

-- The public check behind the QR code: number and code must both match.
-- Gives only what is printed on the receipt, never the phone.
create or replace function public.check_receipt(p_number text, p_code text)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('number', number, 'payer_name', payer_name, 'paid_on', paid_on, 'amount', amount,
    'method', method, 'reason', reason, 'status', status, 'issued_on', (created_at at time zone 'Africa/Kigali')::date)
  from receipts where number = upper(trim(p_number)) and code = trim(p_code);
$$;
revoke all on function public.check_receipt(text, text) from public;
grant execute on function public.check_receipt(text, text) to anon, authenticated;
