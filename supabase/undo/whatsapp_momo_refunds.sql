-- Undo 20270103091000_whatsapp_momo_refunds.sql. First set WHATSAPP_MOMO=off.
-- Refund requests and MoMo request records are real history: export them first.
drop function if exists public.mark_refunded(uuid, text), public.decide_refund(uuid, boolean, text), public.request_refund(jsonb), public.refund_evidence(bigint);
drop table if exists public.refund_requests;
drop sequence if exists public.refund_request_seq;
drop function if exists public.can_see_refunds(), public.is_refund_approver();
delete from public.responsibilities where key = 'refund_approver';
drop function if exists public.mr_kivu_open_case(jsonb);
drop table if exists public.mr_kivu_wa_pay_requests;
alter table public.dispatches drop column if exists wa_pay_status, drop column if exists wa_pay_amount, drop column if exists wa_pay_ref, drop column if exists wa_pay_at;
