-- IT & Product, 5 Dec 2026: two MD decisions on Tahura Africa.
-- 1. Kivu Ride collects all the money for Explore and Tahura bookings, so receipts
--    and accounts are Kivu Ride's; Kivu Ride then pays Tahura. Hosts, guides and
--    drivers keep wallets on Tahura for their withdrawals.
-- 2. The security clean-up (KR-394) comes first.
-- Nothing is deleted. Safe to run twice.

DO $$
DECLARE v_ms uuid; v_md uuid; v_id bigint;
BEGIN
  SELECT profile_id INTO v_md FROM it_members WHERE role = 'md' LIMIT 1;
  SELECT id INTO v_ms FROM it_milestones WHERE name = 'Tahura: ready for Kivu Explore';

  -- Security first: ready to start Monday, due Tuesday 8 Dec.
  UPDATE it_issues SET status = 'ready', due_date = '2026-12-08'
  WHERE id = 394 AND status = 'backlog';

  -- Payments: Kivu Ride is the seller on every receipt.
  UPDATE it_issues SET acceptance_criteria = acceptance_criteria || jsonb_build_array(
      jsonb_build_object('text', 'Starts after the security clean-up (KR-394)', 'done', false),
      jsonb_build_object('text', 'The money lands in Kivu Ride''s account and the receipt names Kivu Ride', 'done', false))
  WHERE id IN (384, 385) AND NOT acceptance_criteria::text ILIKE '%receipt names Kivu Ride%';

  -- The ride hand-off: the decision replaces the open question.
  UPDATE it_issues SET
    description = replace(description, 'Agree the contract with Baptiste.',
      'Agree the contract with Baptiste. Decided 5 Dec: Kivu Ride collects all the money, so receipts and accounts are Kivu Ride''s, and Kivu Ride pays Tahura.'),
    acceptance_criteria = (
      SELECT jsonb_agg(CASE WHEN e->>'text' ILIKE 'Who collects the money%'
        THEN jsonb_build_object('text', 'When Kivu Ride takes the payment, the Tahura booking is marked paid with Kivu Ride''s payment reference', 'done', false)
        ELSE e END ORDER BY n)
      FROM jsonb_array_elements(acceptance_criteria) WITH ORDINALITY a(e, n))
  WHERE id = 389 AND acceptance_criteria::text ILIKE '%Who collects the money%';

  -- The API needs the paid-by-Kivu-Ride call.
  UPDATE it_issues SET acceptance_criteria = acceptance_criteria || jsonb_build_array(
      jsonb_build_object('text', 'A call for Kivu Ride to mark a booking paid, with its payment reference; safe to retry', 'done', false))
  WHERE id = 390 AND NOT acceptance_criteria::text ILIKE '%mark a booking paid%';

  -- New: settlement with Kivu Ride and the wallets.
  INSERT INTO it_features (product_key, key, grp, title, description, size, screens, sort) VALUES
    ('tahura', 'settle', 'Payments', 'Settlement and wallets',
     'Kivu Ride collects and pays Tahura; hosts, guides and drivers withdraw from their wallets on Tahura.', 'm', '{}', 45)
  ON CONFLICT (product_key, key) DO NOTHING;

  SELECT id INTO v_id FROM it_issues WHERE title = 'Tahura: Kivu Ride pays Tahura, wallets for hosts, guides and drivers';
  IF v_id IS NULL THEN
    INSERT INTO it_issues (title, description, type, areas, priority, status, source, planned, acceptance_criteria,
                           product_key, feature_id, stage, assignee_id, created_by, milestone_id)
    VALUES ('Tahura: Kivu Ride pays Tahura, wallets for hosts, guides and drivers',
      'Kivu Ride collects all the money, so receipts and accounts match the app. Kivu Ride then pays Tahura. Tahura already splits each paid booking (the payout ledger) and has wallets and withdrawals for hosts and guides; drivers have none yet.'
        || E'\n\nDone when: for any week, Kivu Ride and Tahura agree on what Kivu Ride owes, and a host, a guide and a driver can each see their earnings and withdraw.',
      'feature', ARRAY['backend', 'security'], 'p0', 'backlog', 'md', true,
      jsonb_build_array(
        jsonb_build_object('text', 'Every paid booking records Kivu Ride''s payment reference and its split: host, guide, driver, Tahura''s commission', 'done', false),
        jsonb_build_object('text', 'A statement of what Kivu Ride owes Tahura for a period, that both sides can check', 'done', false),
        jsonb_build_object('text', 'Recording Kivu Ride''s payment to Tahura settles those bookings', 'done', false),
        jsonb_build_object('text', 'Drivers get a wallet and withdrawals like hosts and guides', 'done', false),
        jsonb_build_object('text', 'A wallet can only be withdrawn from once Kivu Ride has paid for those bookings', 'done', false),
        jsonb_build_object('text', 'Cancelled or refunded bookings reverse their split', 'done', false)),
      'tahura', (SELECT id FROM it_features WHERE product_key = 'tahura' AND key = 'settle'), 'build', v_md, v_md, v_ms);
  END IF;
END $$;
