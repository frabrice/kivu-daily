-- IT & Product, 5 Dec 2026: credit the work that was done before the tracker,
-- as the MD set it out:
--   * Tahura Africa: all of it, by the MD.
--   * Design, the logic and going live (deploying, Google Play and the App Store)
--     on every product: the MD.
--   * Building and testing the Kivu Ride products: Baptiste; except what was built
--     in Kivu Daily (the data sync, company trip log and invoices) and the backend
--     and store set-up (Platform hosting), which are the MD's.
-- Only ticks with no issue behind them change (the starting point); ticks from
-- issues keep their issue. Safe to run twice.

DO $$
DECLARE v_md uuid; v_bp uuid;
BEGIN
  SELECT profile_id INTO v_md FROM it_members WHERE role = 'md' LIMIT 1;
  SELECT m.profile_id INTO v_bp FROM it_members m JOIN profiles p ON p.id = m.profile_id WHERE p.full_name ILIKE 'Imanariyo Baptiste%' LIMIT 1;
  IF v_md IS NULL OR v_bp IS NULL THEN RAISE EXCEPTION 'MD or Baptiste not found'; END IF;

  UPDATE it_feature_ticks t SET done_by = v_md
  FROM it_features f
  WHERE f.id = t.feature_id AND t.issue_id IS NULL
    AND (f.product_key = 'tahura'
         OR t.stage IN ('design', 'logic', 'live')
         OR (f.product_key, f.key) IN (('platform', 'hosting'), ('platform', 'live-sync'), ('prestige', 'live-billing')));

  UPDATE it_feature_ticks t SET done_by = v_bp
  FROM it_features f
  WHERE f.id = t.feature_id AND t.issue_id IS NULL
    AND f.product_key <> 'tahura'
    AND t.stage IN ('build', 'tested')
    AND (f.product_key, f.key) NOT IN (('platform', 'hosting'), ('platform', 'live-sync'), ('prestige', 'live-billing'));
END $$;
