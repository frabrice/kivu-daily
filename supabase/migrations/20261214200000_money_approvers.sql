-- Who approves money (MD, 14 Dec 2026): the MD and Rodrigue (Finance).
-- Anyone in Finance can prepare and check a ledger entry, but only an
-- approver can move it to Approved (or straight to Posted). Rodrigue
-- holds the new "Money approver" duty; the MD can give it to someone else
-- by changing that duty. Entries Kivu Daily makes by itself
-- (system_generated) are not touched.

insert into public.responsibilities (key, label, description, profile_id)
values ('money_approver', 'Money approver', 'Approves ledger entries in Finance, with the MD.', 'c60f0120-8e75-432a-95f2-282339a9798f')
on conflict (key) do nothing;

create or replace function public.money_approver()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select is_managing_director()
    or exists (select 1 from responsibilities where key = 'money_approver' and profile_id = auth.uid());
$$;
grant execute on function public.money_approver() to authenticated;

create or replace function public.finance_approval_guard()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  -- Kivu Daily's own entries, and jobs with no signed-in person.
  if new.system_generated or auth.uid() is null then return new; end if;
  if new.status in ('approved', 'posted')
     and (tg_op = 'INSERT' or old.status not in ('approved', 'posted'))
     and not money_approver() then
    raise exception 'Only the MD or Rodrigue can approve money. Mark it Checked and they will approve it.';
  end if;
  return new;
end $$;

drop trigger if exists finance_approval_guard on public.finance_transactions;
create trigger finance_approval_guard before insert or update of status on public.finance_transactions
  for each row execute function public.finance_approval_guard();
