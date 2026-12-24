-- Takes back the access given by 20261229090000: only Recovery records fines
-- again, as before 29 Dec 2026. The shift plan and fine alerts are kept.
begin;
drop policy if exists driver_fines_insert on public.driver_fines;
create policy driver_fines_insert on public.driver_fines for insert to authenticated with check (recovery_staff());
drop policy if exists driver_fines_update on public.driver_fines;
create policy driver_fines_update on public.driver_fines for update to authenticated using ((select recovery_staff())) with check ((select recovery_staff()));
drop policy if exists driver_fine_payments_insert on public.driver_fine_payments;
create policy driver_fine_payments_insert on public.driver_fine_payments for insert to authenticated with check (recovery_staff());
revoke execute on function public.flag_unpaid_fines() from service_role;
commit;
