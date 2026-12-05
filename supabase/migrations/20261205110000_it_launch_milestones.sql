-- IT & Product, 5 Dec 2026: the launch plan, by product.
--
--   Mon 7 – Sun 13 Dec   Kivu Rider · Kivu Driver · Infra 1 (DigitalOcean ready)
--   Mon 14 – Sun 20 Dec  Kivu Prestige · Kivu Kids · Kivu Owner · Infra 2 (move, Render off)
--                        · Ready to go live (translated and tested)
--   Mon 21 – Sun 27 Dec  Kivu Explore
--   Mon 28 Dec – Sun 3 Jan  Mr. Kivu (plans the day; books rides by voice)
--   Mon 4 – Sun 17 Jan   Partner Promo & EV Reporting
--
-- Kivu Explore becomes a product with features and issues from its App UIs
-- screens; Mr. Kivu becomes a product and takes the voice agent work.
-- Design 1, Design 2 and the three voice agent milestones are cancelled:
-- their issues move to the product milestones. Nothing is deleted. Safe to run twice.

CREATE OR REPLACE FUNCTION pg_temp.it_add(p_product text, p_feature text, p_stage text, p_title text, p_priority text, p_areas text[],
                                          p_what text, p_screens text, p_done text, p_checks text[]) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE v_id bigint;
BEGIN
  SELECT id INTO v_id FROM it_issues WHERE title = p_title;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  INSERT INTO it_issues (title, description, type, areas, priority, status, source, planned, acceptance_criteria,
                         product_key, feature_id, stage, created_by)
  VALUES (p_title,
    p_what
      || CASE WHEN p_screens IS NULL THEN '' ELSE E'\n\nScreens: ' || p_screens || ' (open them in App UIs from the feature).' END
      || E'\n\nDone when: ' || p_done,
    'feature', p_areas, p_priority, 'backlog', 'md', true,
    (SELECT jsonb_agg(jsonb_build_object('text', c, 'done', false) ORDER BY n) FROM unnest(p_checks) WITH ORDINALITY u(c, n)),
    p_product, (SELECT id FROM it_features WHERE product_key = p_product AND key = p_feature), p_stage,
    (SELECT profile_id FROM it_members WHERE role = 'md' LIMIT 1))
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- A milestone by name: created once, or re-dated and linked to its product.
CREATE OR REPLACE FUNCTION pg_temp.it_ms(p_name text, p_product text, p_start date, p_end date, p_goal text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v_id uuid;
BEGIN
  SELECT id INTO v_id FROM it_milestones WHERE name = p_name;
  IF v_id IS NULL THEN
    INSERT INTO it_milestones (name, product_key, start_date, end_date, goal, status, created_by)
    VALUES (p_name, p_product, p_start, p_end, p_goal, 'planned', (SELECT profile_id FROM it_members WHERE role = 'md' LIMIT 1))
    RETURNING id INTO v_id;
  ELSE
    UPDATE it_milestones SET product_key = p_product, start_date = p_start, end_date = p_end, goal = COALESCE(p_goal, goal),
      status = CASE WHEN status = 'completed' THEN status WHEN p_start <= CURRENT_DATE THEN 'active' ELSE 'planned' END, updated_at = now()
    WHERE id = v_id;
  END IF;
  RETURN v_id;
END $$;

-- Put open issues in a milestone.
CREATE OR REPLACE FUNCTION pg_temp.it_put(p_ms uuid, p_ids bigint[]) RETURNS void LANGUAGE sql AS $$
  UPDATE it_issues SET milestone_id = p_ms, milestone_added_at = now(), planned = true
  WHERE id = ANY(p_ids) AND status NOT IN ('done', 'wont_do') AND milestone_id IS DISTINCT FROM p_ms;
$$;

DO $$
DECLARE
  m_rider uuid; m_driver uuid; m_infra1 uuid; m_prestige uuid; m_kids uuid; m_owner uuid; m_infra2 uuid; m_ready uuid;
  m_explore uuid; m_mrkivu uuid; m_partner uuid;
  e1 bigint; e2 bigint; e3 bigint; e4 bigint; e5 bigint; e6 bigint; k1 bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM it_products WHERE key = 'mrkivu') THEN RETURN; END IF;  -- already done

  -- ============================================================ products
  UPDATE it_products SET page_only = false, status = 'planned',
    tagline = 'Local experiences, journeys and places to visit, booked together with the electric ride. Built after the other products, 21 to 27 Dec.'
  WHERE key = 'explore';
  INSERT INTO it_products (key, name, tagline, status, stages, ui_sections, page_only, sort) VALUES
    ('mrkivu', 'Mr. Kivu', 'The Kivu Ride assistant: plans a day in the app and books rides by voice in Kinyarwanda, English, French and Kiswahili.', 'planned',
      ARRAY['design', 'build', 'logic', 'tested', 'live'], '{}', false, 55)
  ON CONFLICT (key) DO NOTHING;
  UPDATE it_products SET status = 'building' WHERE key IN ('kids', 'owner');

  -- Mr. Kivu takes the voice agent features (and their issues) from Platform.
  UPDATE it_features SET product_key = 'mrkivu', grp = 'Voice' WHERE product_key = 'platform' AND key IN ('voice-rw', 'voice-en-fr', 'voice-sw');
  UPDATE it_issues SET product_key = 'mrkivu' WHERE id IN (250, 251, 252);
  INSERT INTO it_features (product_key, key, grp, title, description, size, screens, sort) VALUES
    ('mrkivu', 'planner', 'In the app', 'Mr. Kivu plans the day', 'Ask Mr. Kivu in the app; he plans the day and books the rides and visits.', 'm', ARRAY['MrKivu'], 10)
  ON CONFLICT (product_key, key) DO NOTHING;

  -- Kivu Explore features, from its App UIs screens.
  INSERT INTO it_features (product_key, key, grp, title, description, size, screens, sort) VALUES
    ('explore', 'home', 'Discover', 'Explore home and tabs', 'Local, Journeys and Attractions tabs, search with mic, category chips and sections with See all.', 'm', ARRAY['ExploreHome','ExploreFull','JourneysTab','AttractionsTab'], 10),
    ('explore', 'stories', 'Discover', 'Stories from locals', 'A local''s story first, with Book this place.', 's', ARRAY['Story'], 20),
    ('explore', 'listings', 'Discover', 'Experience, journey, attraction and homestay pages', 'The person and the story first, the price second, the ride always visible.', 'm', ARRAY['ExperienceDetail','JourneyDetail','AttractionDetail','HomestayDetail'], 30),
    ('explore', 'hosts', 'Discover', 'Host and guide profiles', NULL, 's', ARRAY['CreatorProfile'], 40),
    ('explore', 'tahura', 'Discover', 'Listings, prices and calendars from Tahura', 'Names, photos and prices from the live Tahura platform; only dates the host''s calendar allows.', 'l', '{}', 50),
    ('explore', 'book', 'Booking', 'Book in 3 taps: the visit and the ride, one payment', 'Reserve, pick a date in one sheet, pay with MoMo; places held for 10 minutes.', 'l', ARRAY['BookSheet','PickupEdit','Checkout','Approve','Booked'], 60),
    ('explore', 'payissues', 'Booking', 'Payment failed and split with friends', NULL, 's', ARRAY['PayFailed','SplitPay'], 70),
    ('explore', 'trips', 'After booking', 'My trips, the evening before and trip day', 'Countdown, the 19:00 message by push and SMS, then the live car and host.', 'm', ARRAY['Trips','TripEve','TripLive'], 80),
    ('explore', 'after', 'After booking', 'Rate, impact and the Passport', NULL, 's', ARRAY['RateImpact','Passport'], 90),
    ('explore', 'manage', 'After booking', 'Change, cancel or get help', 'Move the date in one tap, cancel with a refund to MoMo, or call the Call Center 6023.', 's', ARRAY['TripManage'], 100),
    ('explore', 'inbox', 'After booking', 'Messages and chat', 'Chat linked to the booking.', 'm', ARRAY['Inbox','Chat'], 110),
    ('explore', 'planday', 'Creators', 'Plan a day: one driver, one price', NULL, 'm', ARRAY['PlanDay'], 120),
    ('explore', 'creator', 'Creators', 'Become a creator', 'Five steps: about you, your story, your offer, availability and payout, check and send.', 'm', ARRAY['CreateStart','CreateAbout','CreateStory','CreateDetails','CreatePayout','CreateDraft','CreateSent'], 130)
  ON CONFLICT (product_key, key) DO NOTHING;

  INSERT INTO it_feature_ticks (feature_id, stage, auto)
  SELECT id, 'design', true FROM it_features WHERE cardinality(screens) > 0 AND product_key IN ('explore', 'mrkivu')
  ON CONFLICT DO NOTHING;

  -- ============================================================ Explore and Mr. Kivu issues
  e1 := pg_temp.it_add('explore', 'home', 'build', 'Explore: home, stories and listing pages', 'p1', ARRAY['app_rider', 'design'],
    'Discovering Kivu Explore in the Kivu Ride app.', '02, 02b, 02c, 02d, 03, 06, 07, 08, 09, 09b',
    'a rider finds and opens any listing in the live app.', ARRAY[
    'Local, Journeys and Attractions tabs (02, 02c, 02d), search with mic, category chips, sections with See all',
    'Added, one each: stories from locals, one ''This Saturday'' pick, within reach today (1, 2, 3 h by EV), meet the creators, homestays as ''opening soon'' until verified',
    'The bottom menu shows only on the landing screens (01, 02, 04); a story or listing has a back button and one action bar instead',
    'Story (03) with Book this place; experience, journey, attraction and homestay pages (06, 07, 08, 09b); host profile (09)',
    'The person and the story first, the price second, the ride always visible',
    'Prices in RWF for locals, with a USD switch in the menu; Kivu colours only, Inter only']);
  e2 := pg_temp.it_add('explore', 'tahura', 'logic', 'Explore data from Tahura: listings, prices and host calendars', 'p0', ARRAY['backend'],
    'The listings come from the live Tahura platform.', NULL,
    'every listing, price and free date in the app comes from Tahura, in production.', ARRAY[
    'Listing names, photos and base prices from Tahura, in RWF at 1,300 per USD',
    'Only dates the host''s calendar allows are offered, so no host has to accept',
    'Places are held for 10 minutes while the rider pays',
    'The ride price for each listing comes from Transport Zones (e.g. Kigali to Musanze return 93,600 RWF)']);
  e3 := pg_temp.it_add('explore', 'book', 'build', 'Explore: book the visit and the ride in 3 taps', 'p0', ARRAY['app_rider', 'backend'],
    'One sheet, one payment, no waiting.', '10, 10b, 11a, 11b, 12, 11c, 10c',
    'a rider books a visit with its ride and pays in 3 taps, in the live app. When done, also tick Build on "Payment failed and split with friends".', ARRAY[
    'Tap 1: Reserve on the listing (or Book this place on a story)',
    'Tap 2: pick a date in ONE sheet (10); guests, pickup, ride, pickup time and MoMo number are already filled in; pickup can be changed (10b)',
    'Tap 3: pay (11a); approve the MoMo prompt on the phone (11b); the app moves on by itself when InTouch confirms, no ''I paid'' button',
    'Booked: the trip pass with 3 next steps (12)',
    'If payment fails, a clear way to try again (11c); split with friends (10c)']);
  e4 := pg_temp.it_add('explore', 'trips', 'build', 'Explore: my trips, the evening before, trip day, rating and Passport', 'p1', ARRAY['app_rider', 'backend'],
    'After booking the rider is never left wondering. When done, also tick Build on "Rate, impact and the Passport".', '12b, 12c, 13, 14, 15',
    'a rider is guided from booking to the Passport stamp, in the live app.', ARRAY[
    'My trips with a countdown (12b)',
    'The evening before at 19:00: one message with driver, plate, pickup time and what to bring, by push AND SMS (12c)',
    'Trip day: the live car and the host''s live status (13)',
    'After: rate, tip and the impact card (14), and a Passport stamp (15)']);
  e5 := pg_temp.it_add('explore', 'manage', 'build', 'Explore: change, cancel, help and messages', 'p1', ARRAY['app_rider', 'dashboard'],
    'When plans change. When done, also tick Build on "Messages and chat".', '16, 17, 17b',
    'a rider moves, cancels or gets help on a booking, and the Call Center sees it, live.', ARRAY[
    'Move the date in one tap; cancel with a refund to MoMo (16)',
    'Get help from the Call Center 6023; the Call Center sees the same trip in Kivu Daily, so nobody repeats their story',
    'Messages (17) and a chat linked to the booking (17b)']);
  e6 := pg_temp.it_add('explore', 'creator', 'build', 'Explore: plan a day and become a creator', 'p2', ARRAY['app_rider', 'backend'],
    'Riders plan a whole day with one driver; locals send new places to verify. When done, also tick Build on "Plan a day".', '16 (Plan a day), 18, 18a, 18b, 18c, 18d, 18e, 18f',
    'a rider books a day and a local sends a creation for verification, in the live app.', ARRAY[
    'Plan a day: one driver all day, one price',
    'Become a creator in 5 steps: about you, your story, your offer, availability and payout, check and send (18 to 18e)',
    'Sent: what happens next (18f); we verify before it is listed']);
  k1 := pg_temp.it_add('mrkivu', 'planner', 'build', 'Mr. Kivu plans the day in the app', 'p1', ARRAY['app_rider', 'data_ai', 'backend'],
    'The Mr. Kivu tab: ask, get a plan, book it.', '04',
    'a rider asks Mr. Kivu for a day and books the rides and visits it plans, in the live app.', ARRAY[
    'Mr. Kivu is one of the three landing tabs (Kivu Ride · Mr. Kivu · Kivu Explore) and shows the bottom menu (04)',
    'Ask by text or voice; the plan uses Explore listings, ride times and prices',
    'One tap books the plan through the normal Explore and ride booking',
    'Answers in Kinyarwanda, English or French, the rider''s language']);

  -- ============================================================ milestones
  m_rider := pg_temp.it_ms('Kivu Rider: new design live', 'rider', '2026-12-07', '2026-12-13',
    'Riders book in 3 taps, choose a driver or book for later, see the trip code, waiting and extras, and pay any way, in the new design.');
  m_driver := pg_temp.it_ms('Kivu Driver: new design and trip rules', 'driver', '2026-12-07', '2026-12-13',
    'Drivers run a whole trip in the new design with the trip code, waiting fee, extras and the 10% commission, and pay the car daily in one tap.');
  m_infra1 := pg_temp.it_ms('Infra 1: DigitalOcean ready, backups on', 'platform', '2026-12-07', '2026-12-13', NULL);
  m_prestige := pg_temp.it_ms('Kivu Prestige: sign-up to guest rides', 'prestige', '2026-12-14', '2026-12-20',
    'Kivu Prestige replaces Kivu accounts: sign-up, wallet, members with ride rules, guest rides, reports and invoices.');
  m_kids := pg_temp.it_ms('Kivu Kids: school runs end to end', 'kids', '2026-12-14', '2026-12-20',
    'Parents sign up, request and schedule school runs; drivers match each child; schools see their students; vetted drivers only.');
  m_owner := pg_temp.it_ms('Kivu Owner: the Owner view, live', 'owner', '2026-12-14', '2026-12-20',
    'Owners see their cars, drivers, money, fines and reports in the Kivu Ride app and on the web; the BK wallet as far as the agreement allows.');
  m_infra2 := pg_temp.it_ms('Infra 2: cut-over and hardening', 'platform', '2026-12-14', '2026-12-20', NULL);
  m_ready := pg_temp.it_ms('Ready to go live: translated and tested', 'platform', '2026-12-14', '2026-12-20',
    'Every screen in Kinyarwanda, English and French, and tested with 5 riders and 5 drivers.');
  m_explore := pg_temp.it_ms('Kivu Explore: the visit and the ride, booked together', 'explore', '2026-12-21', '2026-12-27',
    'Riders discover local experiences, book the visit and the ride in 3 taps, and are guided to the Passport stamp.');
  m_mrkivu := pg_temp.it_ms('Mr. Kivu: plans the day and books by voice', 'mrkivu', '2026-12-28', '2027-01-03',
    'Mr. Kivu plans a day in the app and books rides by voice in Kinyarwanda, English, French and Kiswahili.');
  m_partner := pg_temp.it_ms('Partner Promo & EV Reporting', 'platform', '2027-01-04', '2027-01-17', NULL);

  PERFORM pg_temp.it_put(m_rider, ARRAY[255, 256, 257, 258, 259, 350, 190, 253]::bigint[]);
  PERFORM pg_temp.it_put(m_driver, ARRAY[260, 262, 263, 264, 351, 192, 261]::bigint[]);
  PERFORM pg_temp.it_put(m_infra1, ARRAY[247, 248]::bigint[]);
  PERFORM pg_temp.it_put(m_prestige, ARRAY[265, 266, 267, 268, 269, 270]::bigint[]);
  PERFORM pg_temp.it_put(m_kids, ARRAY[271, 272, 273, 274, 275, 276, 277]::bigint[]);
  PERFORM pg_temp.it_put(m_owner, ARRAY[352, 353, 354, 355, 356, 357, 358]::bigint[]);
  PERFORM pg_temp.it_put(m_infra2, ARRAY[249]::bigint[]);
  PERFORM pg_temp.it_put(m_ready, ARRAY[185, 254]::bigint[]);
  PERFORM pg_temp.it_put(m_explore, ARRAY[e1, e2, e3, e4, e5, e6]);
  PERFORM pg_temp.it_put(m_mrkivu, ARRAY[k1, 250, 251, 252]::bigint[]);
  PERFORM pg_temp.it_put(m_partner, ARRAY[243, 244, 245, 246, 107]::bigint[]);

  -- Replaced by the product milestones above.
  UPDATE it_milestones SET status = 'cancelled', updated_at = now(),
    goal = COALESCE(goal || E'\n\n', '') || 'Cancelled on 5 Dec 2026: its issues moved to the product milestones (launch plan 7 Dec to 3 Jan).'
  WHERE name IN ('Design 1: fewer steps to book', 'Design 2: driver flow, translations, testing',
                 'Voice agent 1: books rides in Kinyarwanda', 'Voice agent 2: English and French', 'Voice agent 3: Kiswahili, then polish')
    AND status IN ('planned', 'active');
END $$;
