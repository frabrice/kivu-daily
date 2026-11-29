/*
# Why a driver is offline during their shift

The Call Center's standing duty "Keep our drivers online" (notifications-run,
smart task drivers_offline) can't be ticked by hand: it completes itself once
every one of our drivers on shift is online, or has a reason recorded here
for being offline (MD, 29 Nov 2026).

One reason per driver per shift (roster_key = driver_shift_roster.key, which
already holds the driver, the shift and the day). Recorded on Ours On Shift
by the Call Center, Fleet or the MD; it can be changed during the shift.
*/

CREATE TABLE IF NOT EXISTS driver_offline_reasons (
  roster_key text PRIMARY KEY,
  driver_id uuid REFERENCES drivers(id) ON DELETE CASCADE,
  freelancer_id uuid,
  day date NOT NULL,
  shift text NOT NULL CHECK (shift IN ('day', 'night')),
  reason text NOT NULL CHECK (reason IN ('garage', 'sick', 'day_off', 'phone', 'accident', 'payment', 'other')),
  note text,
  recorded_by uuid REFERENCES profiles(id) ON DELETE SET NULL DEFAULT auth.uid(),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  CHECK (reason <> 'other' OR length(trim(coalesce(note, ''))) > 0)
);
CREATE INDEX IF NOT EXISTS driver_offline_reasons_day ON driver_offline_reasons (day DESC);

ALTER TABLE driver_offline_reasons ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS driver_offline_reasons_select ON driver_offline_reasons;
CREATE POLICY driver_offline_reasons_select ON driver_offline_reasons FOR SELECT TO authenticated
  USING (is_managing_director() OR current_department_slug() IN ('call_center', 'fleet', 'finance', 'it'));
DROP POLICY IF EXISTS driver_offline_reasons_write ON driver_offline_reasons;
CREATE POLICY driver_offline_reasons_write ON driver_offline_reasons FOR ALL TO authenticated
  USING (is_managing_director() OR current_department_slug() IN ('call_center', 'fleet'))
  WITH CHECK (is_managing_director() OR current_department_slug() IN ('call_center', 'fleet'));
GRANT SELECT, INSERT, UPDATE, DELETE ON driver_offline_reasons TO authenticated;
GRANT ALL ON driver_offline_reasons TO service_role;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE driver_offline_reasons;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
