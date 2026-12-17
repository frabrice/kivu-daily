-- Mr. Kivu's welcome tour (17 Dec 2026).
-- Mr. Kivu introduces himself at the next login and walks each person
-- through their own role. A new version of the tour (a major new skill)
-- is shown again in a short "what's new" form. One row per person per
-- version they finished or skipped; the app shows the tour when the
-- person has no row for the newest version (src/components/welcomeTour).

CREATE TABLE IF NOT EXISTS mr_kivu_tour_seen (
  profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK (version > 0),
  outcome text NOT NULL CHECK (outcome IN ('finished', 'skipped')),
  -- How far they got (1-based step), and how many steps there were.
  step_reached integer,
  steps integer,
  seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, version)
);

ALTER TABLE mr_kivu_tour_seen ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mr_kivu_tour_seen FROM anon;
GRANT SELECT, INSERT, UPDATE ON mr_kivu_tour_seen TO authenticated;

-- You read and write only your own rows; Administration reads everyone's
-- (who has seen it, who skipped).
DROP POLICY IF EXISTS mr_kivu_tour_seen_read ON mr_kivu_tour_seen;
CREATE POLICY mr_kivu_tour_seen_read ON mr_kivu_tour_seen FOR SELECT TO authenticated
  USING (profile_id = auth.uid() OR is_managing_director());

DROP POLICY IF EXISTS mr_kivu_tour_seen_insert ON mr_kivu_tour_seen;
CREATE POLICY mr_kivu_tour_seen_insert ON mr_kivu_tour_seen FOR INSERT TO authenticated
  WITH CHECK (profile_id = auth.uid());

DROP POLICY IF EXISTS mr_kivu_tour_seen_update ON mr_kivu_tour_seen;
CREATE POLICY mr_kivu_tour_seen_update ON mr_kivu_tour_seen FOR UPDATE TO authenticated
  USING (profile_id = auth.uid()) WITH CHECK (profile_id = auth.uid());
