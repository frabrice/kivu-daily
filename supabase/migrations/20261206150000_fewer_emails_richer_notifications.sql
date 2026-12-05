-- Fewer emails, better notifications (MD, 6 Dec 2026).
-- Email is kept for what is worth an inbox: emergencies, approvals the MD
-- must give, meeting invitations and cancellations, the MD's morning
-- briefing and the weekly and monthly reports, and month-end money tasks.
-- Everything else arrives only as a notification in Kivu Daily, with its
-- full content, a link and the action to take.
-- (Sign-in codes, password links, invitations, company invoices and owner
-- newsletters are not rules and keep being emailed.)

-- 1. Each rule says whether it also emails.
alter table public.notification_rules add column if not exists email boolean not null default true;
update public.notification_rules set email = key in (
  'ticket_emergency',
  'md_daily_digest', 'md_weekly_report', 'money_monthly', 'company_monthly_review',
  'company_budget_submitted', 'it_initiative_proposed', 'payroll_removal_requested',
  'payroll_reminder', 'bank_reconciliation',
  'meeting_invite', 'meeting_cancelled'
);
-- Every rule that stops emailing still notifies in Kivu Daily.
update public.notification_rules set in_app = true where not email and enabled;

-- 2. A notification carries what the email used to: a title, the details
-- (numbers, table, notes), the action to take and where it opens.
alter table public.notifications
  add column if not exists title text,
  add column if not exists details jsonb,
  add column if not exists action_label text,
  add column if not exists tone text,
  add column if not exists dedupe_key text;
create unique index if not exists notifications_dedupe_idx on public.notifications (dedupe_key);  -- empty keys never clash
create index if not exists notifications_user_created_idx on public.notifications (user_id, created_at desc);

-- Emails not yet sent for rules that no longer email are dropped.
alter table public.notification_outbox drop constraint if exists notification_outbox_status_check;
alter table public.notification_outbox add constraint notification_outbox_status_check
  check (status = any (array['pending', 'sending', 'sent', 'failed', 'skipped']));
update public.notification_outbox o set status = 'skipped', error = 'Rule no longer emails (in-app only)'
  where o.status = 'pending' and exists (select 1 from public.notification_rules r where r.key = o.rule_key and not r.email);
