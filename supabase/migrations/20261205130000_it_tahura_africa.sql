-- IT & Product, 5 Dec 2026: Tahura Africa, the platform Kivu Explore runs on.
-- From the code review and the live (read-only) check of the Tahura project.
-- One product, 11 features, 11 tasks for the MD, one milestone:
--   "Tahura: ready for Kivu Explore", Mon 7 – Sun 20 Dec 2026,
-- so the API and docs are ready before Baptiste builds Kivu Explore (21–27 Dec).
-- Nothing is deleted. Safe to run twice.

CREATE OR REPLACE FUNCTION pg_temp.it_add(p_product text, p_feature text, p_stage text, p_title text, p_priority text, p_areas text[],
                                          p_what text, p_done text, p_checks text[]) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE v_id bigint;
BEGIN
  SELECT id INTO v_id FROM it_issues WHERE title = p_title;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  INSERT INTO it_issues (title, description, type, areas, priority, status, source, planned, acceptance_criteria,
                         product_key, feature_id, stage, assignee_id, created_by)
  VALUES (p_title, p_what || E'\n\nDone when: ' || p_done,
    'feature', p_areas, p_priority, 'backlog', 'md', true,
    (SELECT jsonb_agg(jsonb_build_object('text', c, 'done', false) ORDER BY n) FROM unnest(p_checks) WITH ORDINALITY u(c, n)),
    p_product, (SELECT id FROM it_features WHERE product_key = p_product AND key = p_feature), p_stage,
    (SELECT profile_id FROM it_members WHERE role = 'md' LIMIT 1),
    (SELECT profile_id FROM it_members WHERE role = 'md' LIMIT 1))
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

DO $$
DECLARE v_ms uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM it_products WHERE key = 'tahura') THEN RETURN; END IF;  -- already done

  INSERT INTO it_products (key, name, tagline, status, stages, ui_sections, page_only, sort) VALUES
    ('tahura', 'Tahura Africa', 'The tourism platform Kivu Explore runs on: listings, hosts, guides and bookings, with safe payments, an API and a developer portal for Kivu Ride.', 'building',
      ARRAY['build', 'tested', 'live'], '{}', false, 65)
  ON CONFLICT (key) DO NOTHING;

  INSERT INTO it_features (product_key, key, grp, title, description, size, screens, sort) VALUES
    ('tahura', 'intouch', 'Payments', 'InTouch mobile money', 'MoMo and Airtel through InTouch, with Kivu Ride''s InTouch account.', 'm', '{}', 10),
    ('tahura', 'pesapal', 'Payments', 'Pesapal cards', 'Card payments through Pesapal.', 'm', '{}', 20),
    ('tahura', 'oneway', 'Payments', 'One way to pay', 'Flutterwave retired from checkout.', 's', '{}', 30),
    ('tahura', 'rwf', 'Payments', 'RWF prices and one exchange rate', 'Prices in RWF for Rwanda; one rate setting instead of 1,300 in the code.', 's', '{}', 40),
    ('tahura', 'hold', 'Booking', 'Availability and the 10-minute hold', 'Only bookable dates; places held while the rider pays.', 'm', '{}', 50),
    ('tahura', 'rides', 'Booking', 'Rides go to Kivu Ride', 'The ride for a visit becomes a scheduled Kivu Ride booking.', 'm', '{}', 60),
    ('tahura', 'api', 'Developers', 'Tahura API v1', 'The partner API, Kivu Ride first.', 'l', '{}', 70),
    ('tahura', 'portal', 'Developers', 'Developer portal and documentation', 'OpenAPI spec, guides, test keys, changelog.', 'm', '{}', 80),
    ('tahura', 'content', 'Developers', 'Explore content', 'Stories, creators, Passport, This Saturday, travel time.', 'm', '{}', 90),
    ('tahura', 'speed', 'Platform', 'Speed, Supabase Pro and Frankfurt', 'Pro plan with backups, the project near Kigali, search in the database.', 'm', '{}', 100),
    ('tahura', 'security', 'Platform', 'Security', 'Who can write what, and which sites can call the functions.', 'm', '{}', 110)
  ON CONFLICT (product_key, key) DO NOTHING;

  INSERT INTO it_milestones (name, product_key, start_date, end_date, goal, status, created_by, owner_id)
  VALUES ('Tahura: ready for Kivu Explore', 'tahura', '2026-12-07', '2026-12-20',
    'Safe InTouch and Pesapal payments, availability with a 10-minute hold, rides handed to Kivu Ride, and the Tahura API v1 with its developer portal and docs, ready for Baptiste to build Kivu Explore from 21 Dec.',
    'planned', (SELECT profile_id FROM it_members WHERE role = 'md' LIMIT 1), (SELECT profile_id FROM it_members WHERE role = 'md' LIMIT 1))
  RETURNING id INTO v_ms;

  PERFORM pg_temp.it_add('tahura', 'intouch', 'build', 'Tahura: InTouch mobile money, done safely', 'p0', ARRAY['backend', 'security'],
    'Today InTouch has no settings on Tahura, its confirmation endpoint refuses InTouch (it needs a Supabase login) while accepting anyone with the public app key, and the amount comes from the browser.',
    'a MoMo and an Airtel payment confirm a booking in production, and a forged confirmation is refused.', ARRAY[
    'InTouch settings from Kivu Ride''s InTouch account are set on Tahura',
    'The amount is taken from the booking on the server, in RWF, never from the browser',
    'The confirmation endpoint accepts InTouch without a Supabase login',
    'Every confirmation is checked with InTouch (transaction status) and the amount must match before the booking is marked paid',
    'Calling it twice for the same payment changes nothing (safe to retry)']);

  PERFORM pg_temp.it_add('tahura', 'pesapal', 'build', 'Tahura: Pesapal card payments, done safely', 'p0', ARRAY['backend', 'security'],
    'The Pesapal functions were last deployed in April and are older than the code; the payment-notice endpoint needs a Supabase login, so Pesapal cannot reach it; the amount comes from the browser.',
    'a card payment confirms a booking in production and a wrong amount is refused.', ARRAY[
    'Redeploy the current Pesapal code',
    'The amount is taken from the booking on the server',
    'The notice endpoint accepts Pesapal without a Supabase login and answers in the format Pesapal expects',
    'The notice address is registered once and the login token is reused, not fetched for every order',
    'The status is checked with Pesapal and the amount must match before the booking is marked paid',
    'Confirm whether the Pesapal keys are for the test or live system; switch to live when tested']);

  PERFORM pg_temp.it_add('tahura', 'oneway', 'build', 'Tahura: retire Flutterwave from checkout', 'p1', ARRAY['backend'],
    'Flutterwave is the main gateway today (the "Use Flutterwave as Primary Gateway" rule). Once InTouch and Pesapal are live, checkout offers only them.',
    'checkout offers MoMo, Airtel and card only.', ARRAY[
    'InTouch and Pesapal are live first',
    'The gateway rule is switched off and the checkout shows mobile money and card only',
    'Flutterwave functions stay deployed until open Flutterwave payments are settled, then are removed']);

  PERFORM pg_temp.it_add('tahura', 'rwf', 'build', 'Tahura: RWF prices and one exchange rate', 'p1', ARRAY['backend', 'website'],
    'Prices are stored in USD and 1,300 RWF per USD is written in 4 places in the code. Kivu Explore shows RWF.',
    'prices show in RWF for Rwanda with a USD switch, from one rate setting.', ARRAY[
    'One exchange-rate setting that operations can change',
    'No exchange rate written in the code',
    'Locals see RWF; a USD switch for visitors',
    'The amount charged by InTouch and Pesapal comes from the same rate']);

  PERFORM pg_temp.it_add('tahura', 'hold', 'build', 'Tahura: availability and the 10-minute hold', 'p0', ARRAY['backend'],
    'Bookings are created without checking host or guide schedules or capacity, and nothing is held while the rider pays. Booking numbers are random 6-digit numbers that must be unique, so some bookings will fail as volume grows.',
    'only free dates can be booked and two riders can never take the same last place.', ARRAY[
    'Free dates come from host and guide schedules, overrides and capacity, on the server',
    'Booking holds the places for 10 minutes; unpaid holds are released by themselves',
    'Paying after the hold has ended asks the rider to book again',
    'Booking numbers come from a counter, never random']);

  PERFORM pg_temp.it_add('tahura', 'rides', 'build', 'Tahura: hand the ride to Kivu Ride', 'p0', ARRAY['backend'],
    'Today a visit''s ride is saved for Tahura''s own driver tables. In Kivu Explore the ride is a Kivu Ride booking. Agree the contract with Baptiste.',
    'a paid visit creates its scheduled Kivu Ride ride and Tahura sees its status.', ARRAY[
    'The ride price comes from Kivu Ride (Transport Zones) in the quote',
    'When a booking is paid, a scheduled ride is created in Kivu Ride with pickup, drop-off and time',
    'Ride status (driver assigned, on the way, done, cancelled) comes back to Tahura',
    'Who collects the money and how the ride share is settled is written down']);

  PERFORM pg_temp.it_add('tahura', 'api', 'build', 'Tahura API v1 for partners, Kivu Ride first', 'p0', ARRAY['backend', 'security'],
    'There is no API for other apps today: no keys, no versioned endpoints, no webhooks.',
    'Kivu Ride can browse, quote, hold, pay, follow and change a booking using only the API.', ARRAY[
    'API keys per partner, with test and live keys',
    'Listings by tab (Local, Journeys, Attractions), category and place, paged',
    'One listing with its host, photos, price and free dates',
    'Quote: the visit and the ride together',
    'Hold, pay (InTouch or Pesapal), booking status, move the date, cancel with refund',
    'Webhooks: booking paid, booking changed, booking cancelled, payment failed',
    'Request limits and a log of every call']);

  PERFORM pg_temp.it_add('tahura', 'portal', 'build', 'Tahura developer portal and documentation', 'p0', ARRAY['website', 'backend'],
    'Where Baptiste (and later other partners) learn and test the API.',
    'Baptiste builds Kivu Explore from the portal alone, with test keys and test data.', ARRAY[
    'OpenAPI spec for every endpoint',
    'Quick start, authentication, the booking flow, payments, webhooks and error codes',
    'Test keys and test listings that behave like the real thing',
    'A changelog']);

  PERFORM pg_temp.it_add('tahura', 'content', 'build', 'Tahura: the content Kivu Explore needs', 'p1', ARRAY['backend', 'website'],
    'The Kivu Explore design has things Tahura does not have yet.',
    'every block of the Kivu Explore home and listing pages has real data behind it.', ARRAY[
    'Stories from locals, linked to a place to book',
    'Become a creator: a local sends a new place for verification',
    'The Passport: a stamp after each visit',
    'One "This Saturday" pick, chosen by operations',
    'Travel time by EV from Kigali for "within reach today"',
    'Decide for each one whether it lives in Tahura or in Kivu Ride']);

  PERFORM pg_temp.it_add('tahura', 'speed', 'build', 'Tahura: Supabase Pro, move to Frankfurt, faster search', 'p1', ARRAY['infra', 'backend'],
    'The project is in US West (Oregon), far from Kigali, with no backups. Explore loads every listing at once and searches in the browser; about 70 reads fetch every column. The data is only 20 MB, so moving now is cheap.',
    'Tahura answers fast from Rwanda and has daily backups.', ARRAY[
    'Supabase Pro, with daily backups',
    'Project moved to Frankfurt, near the Kivu Ride servers',
    'Search runs in the database, with paging and indexes',
    'Reads fetch only the columns they need']);

  PERFORM pg_temp.it_add('tahura', 'security', 'build', 'Tahura: security clean-up', 'p0', ARRAY['security', 'backend'],
    'From the live check of the security rules and functions.',
    'nobody can set a price, post a review or record money they should not.', ARRAY[
    'Only a partner can create a custom quote (today anyone can, then book it at any price)',
    'Reviews only from a traveler with a completed booking',
    'Guide tips recorded only through a booking or by the institution',
    'Booking programs no longer public',
    'Functions answer only Tahura''s and Kivu Ride''s sites (today any site)',
    'Delete the old duplicate voice-search function']);

  UPDATE it_issues SET milestone_id = v_ms, milestone_added_at = now()
  WHERE product_key = 'tahura' AND status NOT IN ('done', 'wont_do');
END $$;
