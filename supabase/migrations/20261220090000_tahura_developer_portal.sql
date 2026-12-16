-- Tahura developer portal (IT & Product → Tahura developer portal), 16 Dec 2026.
-- The page needs an IT login AND the portal code (DEVELOPER_PORTAL_CODE, a
-- function secret, checked only by the tahura-developer edge function).
-- These two tables are written only by that function (service role):
-- wrong-code counts per person (5 wrong → locked 15 minutes), and a record
-- of every key and webhook change made from the portal.

CREATE TABLE IF NOT EXISTS developer_portal_attempts (
  profile_id uuid PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  failures integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  last_failure_at timestamptz,
  last_unlock_at timestamptz
);

CREATE TABLE IF NOT EXISTS developer_portal_log (
  id bigserial PRIMARY KEY,
  profile_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  ok boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS developer_portal_log_created_idx ON developer_portal_log (created_at DESC);

ALTER TABLE developer_portal_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE developer_portal_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON developer_portal_attempts FROM anon, authenticated;
REVOKE ALL ON developer_portal_log FROM anon, authenticated;
