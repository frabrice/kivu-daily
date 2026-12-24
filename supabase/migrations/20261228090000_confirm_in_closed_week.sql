-- Confirming money of a closed week (MD, 24 Dec 2026).
--
-- A closed week refused every change to its payments, so Administration could
-- not confirm what was recorded in it: 29 payments of 13-19 Dec were stuck, and
-- the week can't be reopened once the next one is open. Confirming changes no
-- amount, day or driver, so no balance moves. It now passes; anything else in a
-- closed week is still refused. Who may confirm is unchanged (driver_money_guard).
create or replace function public.closed_week_guard()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare
  v_area text; v_old date; v_new date;
begin
  if coalesce(current_setting('kivu.fresh_start', true), '') = 'on' then return coalesce(new, old); end if;
  if tg_table_name = 'finance_transactions' then
    if coalesce(new.type, old.type) <> 'vehicle_owner_payment' then return coalesce(new, old); end if;
    -- The weekly payouts the system adds for a car are not "recorded by hand".
    if tg_op = 'INSERT' and new.system_generated then return new; end if;
    v_area := 'owners';
    v_old := case when tg_op <> 'INSERT' then old.transaction_date end;
    v_new := case when tg_op <> 'DELETE' then new.transaction_date end;
  else
    v_area := 'drivers';
    -- Recovery recording into a past week, through recovery_record_payment: logged there.
    if coalesce(current_setting('kivu.past_week', true), '') = 'on' then return coalesce(new, old); end if;
    -- Only confirmed, nothing else changed: no balance moves.
    if tg_op = 'UPDATE' and old.status = 'pending' and new.status = 'confirmed'
       and to_jsonb(new) - array['status', 'confirmed_by', 'confirmed_at'] = to_jsonb(old) - array['status', 'confirmed_by', 'confirmed_at'] then
      return new;
    end if;
    v_old := case when tg_op <> 'INSERT' then old.paid_date end;
    v_new := case when tg_op <> 'DELETE' then new.paid_date end;
  end if;
  if week_is_closed(v_area, v_old) or week_is_closed(v_area, v_new) then
    raise exception 'The week of % is closed. Ask Administration to reopen it first.',
      to_char(coalesce(v_new, v_old) - (extract(isodow from coalesce(v_new, v_old))::int % 7), 'FMDD Mon YYYY');
  end if;
  return coalesce(new, old);
end $function$;
