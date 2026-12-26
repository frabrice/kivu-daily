-- Undo of 20270104100000_communications.sql. Put the old website back first.
-- It deletes the waiting list, good answers, messages and owner calls written since.
begin;
delete from notification_rules where key in ('comm_urgent', 'comm_owner_late', 'comm_owner_news', 'comm_month');
drop function public.cc_lines(uuid, date, date);
alter function public.cc_lines_fines(uuid, date, date) rename to cc_lines;
delete from public.announcements where state <> 'live';
drop policy announcements_select on public.announcements;
create policy announcements_select on public.announcements for select to authenticated using (true);
drop policy announcements_insert on public.announcements;
create policy announcements_insert on public.announcements for insert to authenticated with check (auth.uid() = author_id and is_managing_director());
do $$
declare f record;
begin
  for f in select p.oid::regprocedure::text sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('comm_holder', 'comm_lead', 'comm_owner_staff', 'comm_due', 'comm_phone', 'sms_parts', 'add_comm_ask', 'ask_comm_dept', 'reply_comm_ask', 'answer_comm_ask', 'count_comm', 'mr_kivu_pass_question', 'save_good_answer', 'decide_good_answer', 'drop_good_answer', 'message_board', 'save_month_change',
      'save_comm_text', 'decide_comm_text', 'drop_comm_text', 'set_sms_limit', 'sms_spent', 'comm_people', 'send_comm_text', 'test_comm_sms', 'stop_comm_send', 'stop_messages_to', 'claim_comm_people', 'finish_comm_people', 'write_board', 'owner_week', 'owner_news_text', 'news_week', 'owner_news_board', 'check_owner_news', 'note_owner_news', 'send_owner_news', 'log_owner_call',
      'write_news', 'decide_news', 'read_news', 'unread_news', 'news_reads', 'comm_line', 'comm_facts') loop
    execute 'drop function ' || f.sig || ' cascade';
  end loop;
end $$;
alter table public.announcements drop column state, drop column note, drop column live_at, drop column decided_by;
drop table public.announcement_reads, public.comm_months, public.owner_calls, public.owner_news, public.comm_stops, public.comm_send_people, public.comm_sends, public.comm_texts, public.comm_answers, public.comm_counts, public.comm_asks, public.comm_settings;
commit;
