-- Finance sees every franc owed to Kivu Ride, fines included (MD, 6 Dec 2026).
-- Finance could already read drivers, cars, deposits and contracts; fines were
-- the one money table it could not. Reading only: Fleet keeps recording them.
drop policy if exists driver_fines_select on public.driver_fines;
create policy driver_fines_select on public.driver_fines for select to authenticated
  using ((current_department_slug() = any (array['fleet', 'it', 'finance'])) or is_managing_director());
