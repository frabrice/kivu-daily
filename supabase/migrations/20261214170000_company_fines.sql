-- A fine can be on the company, not a driver (MD, 14 Dec 2026). Some fines
-- are Kivu Ride's to pay (the car's papers, a fault that isn't the
-- driver's…): they are recorded with charged_to = 'company' and no driver,
-- so they never count in what a driver owes. The car stays on the record.
-- (All earlier fines were cleared the same day so Recovery starts afresh.)

alter table public.driver_fines alter column driver_id drop not null;
alter table public.driver_fines add column if not exists charged_to text not null default 'driver';
alter table public.driver_fines drop constraint if exists driver_fines_charged_to_check;
alter table public.driver_fines add constraint driver_fines_charged_to_check check (
  (charged_to = 'driver' and driver_id is not null) or (charged_to = 'company' and driver_id is null));

create or replace function public.log_fine_activity() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare fleet_dept_id uuid; driver_name text;
begin
  select id into fleet_dept_id from departments where slug = 'fleet';
  select full_name into driver_name from drivers where id = new.driver_id;
  insert into activity_log (actor_id, department_id, action, entity_type, entity_id, entity_label)
  values (coalesce(new.created_by, auth.uid()), fleet_dept_id,
    case when new.charged_to = 'company' then 'logged a fine for the company' else 'logged a fine for ' || coalesce(driver_name, 'a driver') end,
    'driver_fine', new.id, coalesce(driver_name, 'Kivu Ride'));
  return new;
end $$;

-- Fines on the company are not driver money: they skip the MD confirmation and the lock.
CREATE OR REPLACE FUNCTION public.driver_money_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_md boolean := is_managing_director();
  r jsonb := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  v_driver uuid;
BEGIN
  IF auth.uid() IS NULL THEN RETURN COALESCE(NEW, OLD); END IF;
  IF coalesce(current_setting('kivu.fresh_start', true), '') = 'on' AND v_md THEN RETURN COALESCE(NEW, OLD); END IF;
  IF coalesce(current_setting('kivu.recovery_opening', true), '') = 'on' AND TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'driver_fine_payments' THEN
    SELECT driver_id INTO v_driver FROM driver_fines WHERE id = (r->>'fine_id')::uuid;
  ELSE
    v_driver := (r->>'driver_id')::uuid;
  END IF;
  -- A fine on the company (and its payments) is not driver money: no MD confirmation, no lock.
  IF (TG_TABLE_NAME = 'driver_fines' AND r->>'charged_to' = 'company' AND (TG_OP = 'INSERT' OR to_jsonb(OLD)->>'charged_to' = 'company'))
     OR (TG_TABLE_NAME = 'driver_fine_payments' AND EXISTS (SELECT 1 FROM driver_fines f WHERE f.id = (r->>'fine_id')::uuid AND f.charged_to = 'company')) THEN
    IF TG_OP = 'INSERT' THEN NEW.status := 'confirmed'; NEW.confirmed_by := auth.uid(); NEW.confirmed_at := now(); END IF;
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF driver_money_closed(v_driver) THEN
    RAISE EXCEPTION 'This driver was confirmed terminated: their money records are closed';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF v_md THEN
      NEW.status := 'confirmed'; NEW.confirmed_by := auth.uid(); NEW.confirmed_at := now();
    ELSE
      NEW.status := 'pending'; NEW.confirmed_by := NULL; NEW.confirmed_at := NULL;
    END IF;
    RETURN NEW;
  END IF;
  IF v_md THEN RETURN COALESCE(NEW, OLD); END IF;
  IF OLD.status = 'confirmed' THEN
    RAISE EXCEPTION 'The MD has confirmed this entry: only the MD can change or remove it';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.confirmed_by IS DISTINCT FROM OLD.confirmed_by) THEN
    RAISE EXCEPTION 'Only the MD confirms driver money';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $function$;
