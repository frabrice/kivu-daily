-- IT & Product, 5 Dec 2026: every issue matches the App UIs screens and the
-- rules written in their notes; Kivu Owner gets its features and issues.
--
-- * Open Rider, Driver, Prestige and Kids issues are rewritten in place
--   (same KR number, assignee and milestone): what we build, the screens by
--   code, the rules from the App UIs notes as the checklist, and when it is done.
-- * New logic issues only for rules the backend does not have yet.
-- * "Logic" ticks come off where the design adds a rule not yet built; the
--   new logic issue ticks it again when it is done.
-- * Kivu Owner: 14 features, 7 issues; KR-125 is merged into the first.
-- Nothing is deleted. Safe to run twice.

-- Rewrite an open issue: title, description, checklist, product, feature, stage.
CREATE OR REPLACE FUNCTION pg_temp.it_set(p_id bigint, p_product text, p_feature text, p_stage text, p_title text,
                                          p_what text, p_screens text, p_done text, p_checks text[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  UPDATE it_issues SET
    title = p_title,
    description = p_what
      || CASE WHEN p_screens IS NULL THEN '' ELSE E'\n\nScreens: ' || p_screens || ' (open them in App UIs from the feature).' END
      || E'\n\nDone when: ' || p_done,
    acceptance_criteria = (SELECT jsonb_agg(jsonb_build_object('text', c, 'done', false) ORDER BY n) FROM unnest(p_checks) WITH ORDINALITY u(c, n)),
    product_key = p_product,
    feature_id = (SELECT id FROM it_features WHERE product_key = p_product AND key = p_feature),
    stage = p_stage,
    last_activity_at = now()
  WHERE id = p_id AND status NOT IN ('done', 'wont_do');
  IF FOUND THEN
    INSERT INTO it_issue_events (issue_id, kind, body)
    VALUES (p_id, 'comment', 'Rewritten on 5 Dec 2026 to match the App UIs screens and the rules in their notes.');
  END IF;
END $$;

-- A new issue, written the same way. Returns its id.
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

DO $$
DECLARE v_owner bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM it_features WHERE product_key = 'owner') THEN RETURN; END IF;  -- already done

  -- ============================================================ features
  -- Rider: "Choose driver" is its own feature (a new rule), out of "Finding".
  UPDATE it_features SET screens = ARRAY['RideFinding','RideOnWay'],
         description = 'Book now finds the nearest driver; the rider watches the driver come on the map.'
  WHERE product_key = 'rider' AND key = 'finding';
  INSERT INTO it_features (product_key, key, grp, title, description, size, screens, sort) VALUES
    ('rider', 'choose', 'Booking', 'Choose your driver', 'Pick from the drivers near you on the map.', 's', ARRAY['RideChoose'], 25)
  ON CONFLICT (product_key, key) DO NOTHING;
  UPDATE it_features SET screens = ARRAY['Menu','OwnerSwitch'],
         description = 'The Menu: account, trips, help, the green Prestige and Kids buttons, and Settings to switch views.'
  WHERE product_key = 'rider' AND key = 'menu';
  UPDATE it_features SET description = 'The 4-digit trip code, the free-waiting countdown, the live trip with SOS and every extra as it is added.'
  WHERE product_key = 'rider' AND key = 'ontrip';
  UPDATE it_features SET description = 'Total, then MoMo by default; change to Airtel, card, Kivu Prestige or cash. Cash is confirmed by the driver.'
  WHERE product_key = 'rider' AND key = 'pay';
  UPDATE it_features SET description = 'Rate the driver; the receipt lists fare, waiting and each extra.'
  WHERE product_key = 'rider' AND key = 'paid';
  UPDATE it_features SET description = 'Day and time; the driver is confirmed 30 min before.'
  WHERE product_key = 'rider' AND key = 'later';

  -- Driver: the rules from the notes.
  UPDATE it_features SET description = 'I''ve arrived, the rider''s 4-digit code, Start ride. Waiting: first 15 min free, then 1,000 RWF per 15 min started.'
  WHERE product_key = 'driver' AND key = 'arrived';
  UPDATE it_features SET description = 'Add a fee: a drink from the car''s price list, parking with a ticket photo, a toll.'
  WHERE product_key = 'driver' AND key = 'ontrip';
  UPDATE it_features SET description = 'Total = fare + waiting + extras. Kivu Ride keeps 10% of the whole trip; 90% goes to the driver''s wallet. Cash: the 10% comes from the wallet.'
  WHERE product_key = 'driver' AND key = 'end';
  UPDATE it_features SET description = 'Online, the request with 15 seconds to accept, and navigation to the pickup.'
  WHERE product_key = 'driver' AND key = 'request';
  UPDATE it_features SET description = 'Today''s payment on the home screen; MoMo, Airtel, BK or card with a PIN. Settles into Kivu Ride''s BK collection account.'
  WHERE product_key = 'driver' AND key = 'daypay';

  -- Prestige and Kids: the rules from the notes.
  UPDATE it_features SET description = 'Family, a partner, staff or guests by phone. Each has a monthly limit and ride rules (when, which cars, Explore trips, approval above an amount). Members never see the balance.'
  WHERE product_key = 'prestige' AND key = 'members';
  UPDATE it_features SET description = 'At checkout Prestige is one payment option, with nothing to approve, inside the member''s rules.'
  WHERE product_key = 'prestige' AND key = 'pay';
  UPDATE it_features SET description = 'Reports by member and purpose; business accounts get one monthly EBM invoice.'
  WHERE product_key = 'prestige' AND key = 'reports';
  UPDATE it_features SET description = 'The estimated fare is held; the real total (fare, waiting, extras up to the allowed limit) is charged to the wallet after the ride.'
  WHERE product_key = 'prestige' AND key = 'guest';
  UPDATE it_features SET description = 'Child(ren) + from + to + when (now, later, repeat). The fare estimate is held from the Kids balance; too little means top up first.'
  WHERE product_key = 'kids' AND key = 'request';
  UPDATE it_features SET description = 'Who, route, time, days and the term, set once. Booked the evening before with a message to the parent; skip free until 20:00.'
  WHERE product_key = 'kids' AND key = 'repeat';
  UPDATE it_features SET description = 'At pickup the driver matches each child to their photo; the parent is told at once.'
  WHERE product_key = 'kids' AND key = 'drvcode';
  UPDATE it_features SET screens = ARRAY['KidsLive','KidsDone'],
         description = 'Parents follow the ride; ending inside the drop-off area pays the driver from the Kids balance, no extra step.'
  WHERE product_key = 'kids' AND key = 'live';

  -- Kivu Owner: a real product now, with its features.
  UPDATE it_products SET page_only = false, status = 'planned',
    tagline = 'For car owners, inside the Kivu Ride app: their cars, drivers, money, fines and reports. Wallet powered by Bank of Kigali.'
  WHERE key = 'owner';
  INSERT INTO it_features (product_key, key, grp, title, description, size, screens, sort) VALUES
    ('owner', 'switch', 'Getting in', 'Switch to Owner view and confirm cars', 'Same app and login. Menu, Settings, Owner view; the first time, confirm the cars we found once.', 's', ARRAY['OwnerSwitch','OwnerFound','OwnerMore'], 10),
    ('owner', 'data', 'Getting in', 'Owner data from Kivu Daily', 'The owner sees only their own cars, with statuses, drivers, money and fines from Kivu Daily.', 'l', '{}', 20),
    ('owner', 'overview', 'Cars', 'Overview', 'What the cars did, what was paid, and what needs the owner.', 'm', ARRAY['OwnerHome'], 30),
    ('owner', 'cars', 'Cars', 'Cars: list, statuses and live map', 'Working, In garage, No driver, Off today, Contract ended; or every car on a live map.', 'm', ARRAY['OwnerCars','OwnerCarsMap'], 40),
    ('owner', 'car', 'Cars', 'One car: overview, money, drivers and fines', 'Four tabs for each car.', 'l', ARRAY['OwnerCar','OwnerCarMoney','OwnerCarDrivers','OwnerCarFines'], 50),
    ('owner', 'analytics', 'Insight', 'Analytics: all cars and one car', 'How cars and drivers perform.', 'm', ARRAY['OwnerAnalytics','OwnerAnalyticsCar'], 60),
    ('owner', 'alerts', 'Insight', 'Alerts', 'Only what needs the owner.', 's', ARRAY['OwnerAlerts'], 70),
    ('owner', 'report', 'Insight', 'Monthly report and export', 'A Kivu Ride branded PDF statement or an Excel file.', 'm', ARRAY['OwnerMonth','ExportSheet','ReportPDF'], 80),
    ('owner', 'sawa', 'Insight', 'Sawa: location, speed and fines', 'Live location and speed, and fines, come from Sawa.', 'm', '{}', 90),
    ('owner', 'wallet', 'Money', 'Wallet and payouts', 'Every credit, instalment and withdrawal; paid weekly (Monday) or monthly (the 1st), the owner''s choice.', 'm', ARRAY['OwnerWallet','PayoutSchedule'], 100),
    ('owner', 'withdraw', 'Money', 'Withdraw with a code', 'Amount, Send to (BK is the default: free and instant), confirm with a code.', 'm', ARRAY['Withdraw','WithdrawCode','WithdrawDone'], 110),
    ('owner', 'loan', 'Money', 'BK car loan', 'The loan, its instalments and what is left; the instalment is taken before the payout.', 's', ARRAY['OwnerLoan'], 120),
    ('owner', 'bkaccount', 'Money', 'Bank of Kigali: sub-accounts and opening an account', 'BK holds each owner''s money in a sub-account in their name; no BK account means opening one in the app in about 2 minutes.', 'l', ARRAY['OpenBK','OpenBKDone'], 130),
    ('owner', 'web', 'Web', 'Owners on the web', 'The same Owner view in a browser.', 'm', ARRAY['OwnerWeb'], 140)
  ON CONFLICT (product_key, key) DO NOTHING;

  -- ============================================================ ticks
  -- Designs exist for every new feature with screens.
  INSERT INTO it_feature_ticks (feature_id, stage, auto)
  SELECT id, 'design', true FROM it_features
  WHERE cardinality(screens) > 0 AND (product_key = 'owner' OR (product_key = 'rider' AND key = 'choose'))
  ON CONFLICT DO NOTHING;
  -- The design adds rules that are not built yet: logic comes off until the logic issue is done.
  DELETE FROM it_feature_ticks t USING it_features f
  WHERE t.feature_id = f.id AND t.stage = 'logic' AND t.issue_id IS NULL
    AND ((f.product_key = 'rider' AND f.key IN ('ontrip', 'later'))
      OR (f.product_key = 'driver' AND f.key IN ('arrived', 'ontrip', 'end')));

  -- ============================================================ Kivu Rider
  PERFORM pg_temp.it_set(255, 'rider', 'home', 'build', 'Rider: home, where to and choose a ride',
    'The new home and booking screens, so a ride is booked in 3 taps.', '01, 01b, R1, R2',
    'a rider books from opening the app in 3 taps or fewer, in the live app.', ARRAY[
    'Home (01): tapping ''Where to?'' opens typing (01b); tapping the pickup line changes the pickup (R1)',
    'Typing shows each place with its fare and what starts there in Kivu Explore (01b)',
    'Tapping a place opens ONE screen: Economy or Comfort with the price (R2)',
    'From R2 the rider can Book now, Choose driver or Book for later',
    'The bottom menu (Kivu Ride · Mr. Kivu · Kivu Explore) shows only on 01, 01b, 02 and 04',
    'Design rules: navy and logo green #517A4F, Inter only, one button shape (52 px, 12 px corners), one main button per screen, no brand-colour payment logos']);

  PERFORM pg_temp.it_set(256, 'rider', 'finding', 'build', 'Rider: finding a driver, choosing one and booking for later',
    'The three ways to book from R2: now, with a chosen driver, or for later.', 'R3, R4, R5, R6, R7',
    'all three ways to book work in the live app.', ARRAY[
    'Book now: we find the nearest driver (R3), then show the driver on the way with car, plate and live position (R4)',
    'Choose driver: the drivers near the rider on a map; the rider picks one (R5)',
    'Book for later: day and time (R6), then the ride scheduled (R7)',
    'For a later ride the rider is told when the driver is confirmed, 30 min before']);

  PERFORM pg_temp.it_add('rider', 'choose', 'logic', 'Choose your driver, and the 30-minute confirmation for later rides', 'p1', ARRAY['backend', 'app_rider'],
    'The backend for the two new ways to book. When done, also tick Logic on "Book for later".', 'R5, R6, R7',
    'riders can choose a driver and later rides are confirmed on time, in production.', ARRAY[
    'Drivers near the rider who are online and free are offered on the map with how far they are',
    'The chosen driver gets the request first; if they refuse or let it pass, the rider chooses again or books the nearest',
    'A ride booked for later is given to a driver who confirms 30 min before; the rider is told',
    'If nobody confirms 30 min before, the Call Center sees it at once (same alert as KR-190)']);

  PERFORM pg_temp.it_set(257, 'rider', 'ontrip', 'build', 'Rider: trip code, waiting and extras on the trip',
    'What the rider sees from the driver''s arrival to the end of the trip. Needs the trips backend issue (Driver).', '16a, 16b',
    'the rider sees the code, waiting time and every extra live, matching the driver app.', ARRAY[
    'When the driver arrives the rider sees their 4-digit trip code and the free-waiting countdown (16a)',
    'On the trip: the live map, SOS, and the total so far; tapping the total opens payment (16b)',
    'Each extra (drink, parking, toll) appears as the driver adds it',
    'The rider can question an extra; it reaches the Call Center with the trip']);

  PERFORM pg_temp.it_set(258, 'rider', 'pay', 'build', 'Rider: paying, receipt and rating',
    'Paying at the end of the trip, every method, then rating and the receipt.', '16c, 16d, 16e, 16f, 16g, 16h',
    'every payment method works end to end in the live app.', ARRAY[
    'Trip ended: the total (fare + waiting + extras) and Pay with the default method, MoMo (16c)',
    'Change opens MoMo, Airtel, card, Kivu Prestige or cash (16d)',
    'MoMo: approve on the phone with the PIN; the app moves on by itself when payment is confirmed, with no ''I paid'' button (16e)',
    'Cash: the driver confirms in the driver app and the rider''s screen moves on (16f)',
    'Kivu Kids rides skip this: they are paid from the Kids balance',
    'Paid: rate the driver (16g); the receipt lists fare, waiting and each extra (16h)']);

  PERFORM pg_temp.it_set(259, 'rider', 'menu', 'build', 'Rider: sign-up, login, the Menu and switching views',
    'Getting in, and the Menu that opens everything else.', '05, 10a',
    'a new rider signs up and every Menu entry opens the right place, in the live app.', ARRAY[
    'Phone sign-up and login with the fewest steps, in the App UIs design system',
    'Menu (05): account, trips, help, and the green Kivu Prestige and Kivu Kids buttons',
    'No Prestige or Kids account: the button starts sign-up. Has one: it opens Prestige home (11a) or Kids home (12a)',
    'Settings and views (10a) switches to Owner view or School view; each has Rider view top right to come back']);

  PERFORM pg_temp.it_set(190, 'rider', 'nobody', 'logic', 'When nobody accepts: tell the rider and alert the Call Center',
    'No rider is left waiting without an answer.', NULL,
    'in production, a ride nobody accepts reaches the Call Center at once and the rider has a way forward.', ARRAY[
    'After the last dispatch round the rider sees a clear message: try again, book for later, or call 6023',
    'The Call Center sees the trip at once in Kivu Daily and can dispatch it by hand',
    'The rider is told as soon as a driver is assigned by hand']);

  -- ============================================================ Kivu Driver
  PERFORM pg_temp.it_set(260, 'driver', 'request', 'build', 'Driver: online, the trip request and going to pickup',
    'The new driver app from going online to reaching the rider.', '14a, 14b, 14c, 14d',
    'a driver goes online, accepts and reaches a rider in the live app.', ARRAY[
    'Tabs: Requests · Trips · Wallet · Settings',
    'Offline (14a), Go online, waiting for requests (14b)',
    'A request shows pickup, drop-off and fare with 15 seconds to accept (14c)',
    'Accept opens navigation to the pickup (14d)']);

  PERFORM pg_temp.it_set(262, 'driver', 'ontrip', 'build', 'Driver: trip code, waiting, extras and ending the ride',
    'The new driver screens from arriving to ending the ride. Needs the trips backend issue.', '14e, 14f, 14g, 14h, 14i',
    'a driver completes a trip with waiting and an extra in the live app.', ARRAY[
    'I''ve arrived, enter the rider''s 4-digit code, Start ride (14e)',
    'Start waiting: first 15 min free, then 1,000 RWF per 15 min started, on a visible timer (14g)',
    'Add a fee: a drink from the car''s price list, parking with a ticket photo, a toll (14h)',
    'End ride shows fare + waiting + extras, Kivu Ride''s 10% and the driver''s 90% (14i)']);

  PERFORM pg_temp.it_add('driver', 'ontrip', 'logic', 'Trips backend: trip code, waiting fee, extras and 10% of the whole trip', 'p0', ARRAY['backend', 'app_driver', 'app_rider'],
    'The rules behind the new trip screens, in both apps. When done, also tick Logic on "Arrived and waiting" and "Ending the ride" (Driver) and "Pickup code and on the trip" and "Book for later" (Rider).', '14e to 14i, 16a to 16h',
    'every trip in production follows these rules and the receipt shows every line.', ARRAY[
    'Each trip gets a 4-digit code; the ride starts only with the right code',
    'Waiting: first 15 min free from ''Start waiting'', then 1,000 RWF per 15 min started',
    'Extras: drinks from each car''s price list, parking with a required ticket photo, tolls; each reaches the rider''s total at once',
    'A rider can question an extra; the Call Center sees it with the trip',
    'Total = fare + waiting + extras; Kivu Ride keeps 10% of the total and 90% goes to the driver''s wallet',
    'Cash trips: the driver confirms the cash; the 10% is taken from the driver''s wallet',
    'The receipt lists fare, waiting and each extra']);

  PERFORM pg_temp.it_set(263, 'driver', 'trips', 'build', 'Driver: trips, history, wallet and settings',
    'The other three tabs of the driver app.', '14j, 14k, 14l, 14m, 14n',
    'every tab works with real data in the live app.', ARRAY[
    'Trips: active and upcoming (14j); history (14k)',
    'One trip: timeline, fare and commission (14l)',
    'Wallet: earnings, cash, the car payment and withdraw (14m)',
    'Settings (14n)']);

  PERFORM pg_temp.it_set(264, 'driver', 'daypay', 'build', 'Driver: the daily car payment in one tap',
    'Today''s car payment on the driver''s home screen, paid any way.', 'D1, D2, D3',
    'drivers pay the day in the app and Kivu Daily and the owner see it at once.', ARRAY[
    'Today''s payment sits on the driver''s home screen (D1)',
    'Pay any way: MoMo remembered from last time, Airtel, a BK account or a card; approve with the PIN (D2, D3)',
    'The money settles into Kivu Ride''s collection account at BK',
    'Kivu Daily records the deposit at once and the owner sees it, so nobody calls the driver',
    'The daily car payment stays separate from the trip commission',
    'Kivu Explore trips (Tahura) show up as well-paid rides']);

  -- ============================================================ Kivu Prestige
  PERFORM pg_temp.it_set(266, 'prestige', 'create', 'build', 'Prestige sign-up: who it is for, terms and first top-up',
    'From the green Menu button to a ready account in three steps.', '17b, 17c, 17d, 17e, 17f',
    'a rider opens a Prestige account in the live app.', ARRAY[
    'The green Kivu Prestige button in the Menu starts sign-up; a rider who has an account lands on Prestige home (11a)',
    'Three steps, shown as Step 1 of 3 at the top; nothing is filled in, the account card fills in as they type',
    'Step 1: who it is for and the name (17c); Continue stays grey until both are done',
    'Step 2: our promises, tick to continue (17d)',
    'Step 3: first top-up (17e), then the finished account card (17f)',
    'People are added after, from Prestige home']);

  PERFORM pg_temp.it_set(267, 'prestige', 'home', 'build', 'Prestige home, wallet and top-up',
    'One balance for many riders.', '11a, 11d, 11e',
    'an account holder tops up and sees every movement in the live app.', ARRAY[
    'Home: account card, balance with Top up, 3 actions (11a)',
    'Wallet: top-ups, rides and auto top-up (11d)',
    'Top up with MoMo, Airtel, card or bank transfer, or set auto top-up (11e)']);

  PERFORM pg_temp.it_set(268, 'prestige', 'members', 'logic', 'Prestige members, ride rules and paying with Prestige',
    'Add people and decide how they may ride; they pay with Prestige at checkout. When done, also tick Build on "Members and spending limits".', '11b, 11c, 11f',
    'members ride and pay with Prestige inside their rules, in production.', ARRAY[
    'Add family, a partner, staff or guests by phone number (11c)',
    'Each member has a monthly limit and ride rules: when, which cars, Explore trips, approval above an amount (11b, 11c)',
    'Members never see the balance',
    'At checkout Prestige is one payment option with nothing to approve, inside the member''s rules (11f)',
    'A ride above the approval amount waits for the account holder''s yes']);

  PERFORM pg_temp.it_set(269, 'prestige', 'guest', 'logic', 'Prestige: book a ride for a guest',
    'The guest needs no app.', '15a, 15b, 15c, 15d, 15e',
    'a host books, follows and pays for a guest''s ride in production.', ARRAY[
    'Book for a guest: name, phone, pickup, drop-off and when (15a); confirm (15b)',
    'The guest gets an SMS with the driver, car, live link and trip code (15c)',
    'The estimated fare is held; at the end the real total (fare, waiting, extras up to the limit the host allows) is charged to the wallet (15e)',
    'The host follows the ride (15d) and gets the receipt',
    'Guests appear in reports and can be rebooked in one tap']);

  PERFORM pg_temp.it_set(270, 'prestige', 'reports', 'build', 'Prestige reports, invoices and settings',
    'What the account holder needs to keep track.', '11g, 11h',
    'reports and invoices match the wallet, in the live app.', ARRAY[
    'Reports by member and purpose, with export (11g)',
    'Business accounts get one monthly EBM invoice',
    'Settings: alerts, auto top-up and invoices (11h)']);

  -- ============================================================ Kivu Kids
  PERFORM pg_temp.it_set(271, 'kids', 'backend', 'logic', 'Kids backend: children, places, the Kids balance and ride rules',
    'Everything the Kids screens stand on.', NULL,
    'the Kids rules run in production.', ARRAY[
    'Children (name, photo, school, class), who can pick up, and saved places',
    'The school confirms each child',
    'Kids balance: top up; the fare estimate is held at request; too little balance means top up first',
    'Repeating rides are booked the evening before and the parent gets a message with the driver; skipping is free until 20:00',
    'The driver can end the ride only inside the drop-off area; the fare then goes from the Kids balance to the driver''s wallet, with no extra step']);

  PERFORM pg_temp.it_set(272, 'kids', 'welcome', 'build', 'Kids sign-up: children, home and who picks up, terms',
    'From the green Menu button to a ready account in three steps.', '17h, 17i, 17j, 17k, 17l',
    'a parent opens a Kids account in the live app.', ARRAY[
    'The green Kivu Kids button in the Menu starts sign-up; a parent who has an account lands on Kids home (12a)',
    'Step 1 of 3: your children (17i); Step 2: home and who can pick up (17j); Step 3: our promise, tick to finish (17k)',
    'Nothing is filled in; Continue stays grey until each step is done',
    'Ready: set the school runs or open Kids home (17l)']);

  PERFORM pg_temp.it_set(273, 'kids', 'home', 'build', 'Kids home, a ride now and the live ride',
    'The parent''s home in every state, requesting a ride and following it.', '17h0, 12a, 12a2, 12a3, 12b, 12c, 12d, 12e, 12g, 12h, 12i',
    'a parent requests and follows a ride to drop-off in the live app.', ARRAY[
    'Home in every state: day one (17h0), a live ride (12a), next ride booked (12a2), no child yet (12a3)',
    'Request: child(ren), from, to, when: now, later or repeat (12b)',
    'Saved places make it one tap (12h); a new address asks to be saved (12i); add a child (12g)',
    'Too little balance: top up before requesting (12e)',
    'Live ride: picked up, on the way (12c); dropped off and paid, Done opens home (12d)']);

  PERFORM pg_temp.it_set(274, 'kids', 'repeat', 'build', 'Kids schedule: repeating school runs and one-off rides',
    'The week, repeating rides and one-off bookings.', '18a, 18b, 18c, 18d, 18e, 18f, 18g, 18h',
    'a parent sets a term of school runs and changes one day, in the live app. When done, also tick Build on "Schedule one ride".', ARRAY[
    'Schedule shows the week; each ride is a repeat or a one-off (18a)',
    'Repeating rides: one card per plan (18b); new: who, route, time, days and the term (18c); review the rides this term and the cost (18d); saved (18e)',
    'One plan: skip a day, change, pause or end (18f); skipping is free until 20:00 the evening before',
    'One ride for later (18g, 18h)']);

  PERFORM pg_temp.it_set(275, 'kids', 'drvjob', 'build', 'Driver side of Kids rides',
    'How a Kids ride looks in the driver app. When done, also tick Build on "Driver: handover code and end".', '14o, 14p, 14q',
    'a driver does a Kids ride from offer to drop-off in the live app.', ARRAY[
    'The offer says it is a Kids ride, with the children and where to (14o)',
    'At pickup the driver matches each child to their photo; the parent is told at once (14p)',
    'Drop-off and end ride: inside the drop-off area only; the fare is paid from the Kids balance (14q)']);

  PERFORM pg_temp.it_set(277, 'kids', 'school', 'build', 'School view (Kivu Places): see only',
    'For school staff: see the rides of their students, no work added. When done, also tick Build on "students and history".', '13a, 13b, 13c, 13d, 13e',
    'a school sees its students'' rides in the live app.', ARRAY[
    'Opened from Settings, Switch Kivu app, Kivu Places; the header shows the place type (School)',
    'View only: nothing to approve, verify or hand over',
    'Today''s rides (13a); one ride: the children, the parent who booked and when, and the driver (13b)',
    'History (13c) and students (13d, 13e); every row opens',
    'Staff see only their own school''s students',
    'Rider view top right goes back to the Kivu Ride home']);

  -- ============================================================ Kivu Owner
  v_owner := pg_temp.it_add('owner', 'data', 'logic', 'Owner data: each owner sees their own cars from Kivu Daily', 'p1', ARRAY['backend', 'security'],
    'Link an owner''s Kivu Ride login to their record in Kivu Daily and serve their cars. Payments come from BK, location, speed and fines from Sawa, drivers and service from Kivu Ride.', '10b',
    'an owner signs in and sees exactly their cars with real data, in production.', ARRAY[
    'An owner''s Kivu Ride login is linked to their vehicle owner record in Kivu Daily',
    'The first time, we show the cars we found and the owner confirms them once (10b)',
    'An owner sees only their own cars; any other car is refused',
    'Each car''s status: Working, In garage, No driver, Off today or Contract ended',
    'Per car: current and past drivers, what it should have brought and what it did, and its fines',
    'Changes in Kivu Daily show within minutes']);

  PERFORM pg_temp.it_add('owner', 'switch', 'build', 'Owner view: switching, overview, cars and alerts', 'p1', ARRAY['app_rider', 'design'],
    'The Owner view inside the Kivu Ride app.', '10a, 10b, 10h, O1, 10c, 10k, 10f',
    'an owner switches to Owner view and finds every car and alert in the live app. When done, also tick Build on Overview, Cars and Alerts.', ARRAY[
    'Menu, Settings (10a), Owner view; the first time, confirm the cars (10b); Owner settings switches back to rider (10h)',
    'Owner menu: Overview · Cars · Analytics · Wallet · Alerts',
    'Overview (O1)',
    'Cars as a list with statuses (10c) or on a live map (10k)',
    'Alerts: only what needs the owner (10f)']);

  PERFORM pg_temp.it_add('owner', 'car', 'build', 'Owner: one car and analytics', 'p2', ARRAY['app_rider', 'design'],
    'Everything about one car, and how the cars perform.', 'O2, 10l, 10m, 10n, 10i, 10o',
    'every tab shows the car''s real data in the live app. When done, also tick Build on Analytics.', ARRAY[
    'Each car has four tabs: Overview and history (O2), Money (10l), Drivers, current and past (10m), Fines (10n)',
    'Analytics for all cars and drivers (10i) and for one car (10o)']);

  PERFORM pg_temp.it_add('owner', 'wallet', 'build', 'Owner wallet, payouts and withdraw', 'p1', ARRAY['app_rider', 'backend'],
    'The owner''s money, powered by Bank of Kigali. Kivu Ride collects from drivers every day and follows up late payments.', '10d, 10j, O3, O4, O5',
    'an owner is paid on schedule and withdraws in 3 taps in the live app. When done, also tick Build on "Withdraw with a code".', ARRAY[
    'Wallet: every credit, instalment and withdrawal (10d)',
    'Paid weekly (every Monday) or monthly (on the 1st), the owner''s choice (10j)',
    'Any BK loan instalment is taken first',
    'Withdraw in 3 taps: amount, Send to (BK is the default: free and instant), confirm with a code (O3, O4, O5)']);

  PERFORM pg_temp.it_add('owner', 'bkaccount', 'logic', 'Bank of Kigali: owner sub-accounts, opening an account and car loans', 'p2', ARRAY['backend', 'security'],
    'The BK side of the owner wallet. Blocked until the BK agreement is signed. When done, also tick Logic on "BK car loan" and "Wallet and payouts".', 'O6, O7, 10e',
    'owner money sits in BK sub-accounts and moves on schedule, in production.', ARRAY[
    'BK holds every owner''s money in a client account, with a sub-account in the owner''s name; Kivu Ride only shows it',
    'Payouts move from Kivu Ride''s BK collection account to each sub-account on the owner''s schedule',
    'No BK account: open one inside the app in about 2 minutes (O6, O7)',
    'BK car loan: balance, instalments and what is left (10e)',
    'Withdrawals go through BK, confirmed with a code']);

  PERFORM pg_temp.it_add('owner', 'sawa', 'logic', 'Sawa feed: location, speed and fines for owners', 'p2', ARRAY['backend', 'data_ai'],
    'Live car data from Sawa in the Owner view.', '10k, 10n, 10f',
    'owners see live positions, speeding and fines from Sawa, in production.', ARRAY[
    'Live location and speed for each of the owner''s cars (10k)',
    'Fines from Sawa, on the car and the driver at the time (10n)',
    'Speeding and long stops become alerts (10f)']);

  PERFORM pg_temp.it_add('owner', 'report', 'build', 'Owner: monthly report, export and the web view', 'p2', ARRAY['app_rider', 'website', 'design'],
    'Reports owners can keep, and the same view in a browser. When done, also tick Build on "Owners on the web".', '10g, 10p, 10q, W1',
    'an owner exports a branded statement and uses the web view, live.', ARRAY[
    'Monthly report (10g)',
    'Export (10p) as a Kivu Ride branded PDF statement (10q) or an Excel file',
    'The same Owner view in a browser, with the same login (W1)']);

  -- KR-125 (the old Fleet Manager page) goes into the owner data issue.
  UPDATE it_issues SET status = 'wont_do', labels = array_append(labels, 'merged'), parent_id = v_owner,
         product_key = 'owner', feature_id = (SELECT id FROM it_features WHERE product_key = 'owner' AND key = 'data'), stage = 'logic'
  WHERE id = 125 AND status NOT IN ('done', 'wont_do');
  IF FOUND THEN
    INSERT INTO it_issue_events (issue_id, kind, body)
    VALUES (125, 'comment', 'Merged into KR-' || v_owner || ' on 5 Dec 2026: Kivu Owner now has its own features and issues, built from the App UIs Owner screens.');
  END IF;

  -- The BK work waits on the agreement.
  UPDATE it_issues SET blocked = true, blocked_reason = 'Waiting for the Bank of Kigali agreement.'
  WHERE title = 'Bank of Kigali: owner sub-accounts, opening an account and car loans';

END $$;
-- IT & Product, 5 Dec 2026: every issue matches the App UIs screens and the
-- rules written in their notes; Kivu Owner gets its features and issues.
--
-- * Open Rider, Driver, Prestige and Kids issues are rewritten in place
--   (same KR number, assignee and milestone): what we build, the screens by
--   code, the rules from the App UIs notes as the checklist, and when it is done.
-- * New logic issues only for rules the backend does not have yet.
-- * "Logic" ticks come off where the design adds a rule not yet built; the
--   new logic issue ticks it again when it is done.
-- * Kivu Owner: 14 features, 7 issues; KR-125 is merged into the first.
-- Nothing is deleted. Safe to run twice.

-- Rewrite an open issue: title, description, checklist, product, feature, stage.
CREATE OR REPLACE FUNCTION pg_temp.it_set(p_id bigint, p_product text, p_feature text, p_stage text, p_title text,
                                          p_what text, p_screens text, p_done text, p_checks text[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  UPDATE it_issues SET
    title = p_title,
    description = p_what
      || CASE WHEN p_screens IS NULL THEN '' ELSE E'\n\nScreens: ' || p_screens || ' (open them in App UIs from the feature).' END
      || E'\n\nDone when: ' || p_done,
    acceptance_criteria = (SELECT jsonb_agg(jsonb_build_object('text', c, 'done', false) ORDER BY n) FROM unnest(p_checks) WITH ORDINALITY u(c, n)),
    product_key = p_product,
    feature_id = (SELECT id FROM it_features WHERE product_key = p_product AND key = p_feature),
    stage = p_stage,
    last_activity_at = now()
  WHERE id = p_id AND status NOT IN ('done', 'wont_do');
  IF FOUND THEN
    INSERT INTO it_issue_events (issue_id, kind, body)
    VALUES (p_id, 'comment', 'Rewritten on 5 Dec 2026 to match the App UIs screens and the rules in their notes.');
  END IF;
END $$;

-- A new issue, written the same way. Returns its id.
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

DO $$
DECLARE v_owner bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM it_features WHERE product_key = 'owner') THEN RETURN; END IF;  -- already done

  -- ============================================================ features
  -- Rider: "Choose driver" is its own feature (a new rule), out of "Finding".
  UPDATE it_features SET screens = ARRAY['RideFinding','RideOnWay'],
         description = 'Book now finds the nearest driver; the rider watches the driver come on the map.'
  WHERE product_key = 'rider' AND key = 'finding';
  INSERT INTO it_features (product_key, key, grp, title, description, size, screens, sort) VALUES
    ('rider', 'choose', 'Booking', 'Choose your driver', 'Pick from the drivers near you on the map.', 's', ARRAY['RideChoose'], 25)
  ON CONFLICT (product_key, key) DO NOTHING;
  UPDATE it_features SET screens = ARRAY['Menu','OwnerSwitch'],
         description = 'The Menu: account, trips, help, the green Prestige and Kids buttons, and Settings to switch views.'
  WHERE product_key = 'rider' AND key = 'menu';
  UPDATE it_features SET description = 'The 4-digit trip code, the free-waiting countdown, the live trip with SOS and every extra as it is added.'
  WHERE product_key = 'rider' AND key = 'ontrip';
  UPDATE it_features SET description = 'Total, then MoMo by default; change to Airtel, card, Kivu Prestige or cash. Cash is confirmed by the driver.'
  WHERE product_key = 'rider' AND key = 'pay';
  UPDATE it_features SET description = 'Rate the driver; the receipt lists fare, waiting and each extra.'
  WHERE product_key = 'rider' AND key = 'paid';
  UPDATE it_features SET description = 'Day and time; the driver is confirmed 30 min before.'
  WHERE product_key = 'rider' AND key = 'later';

  -- Driver: the rules from the notes.
  UPDATE it_features SET description = 'I''ve arrived, the rider''s 4-digit code, Start ride. Waiting: first 15 min free, then 1,000 RWF per 15 min started.'
  WHERE product_key = 'driver' AND key = 'arrived';
  UPDATE it_features SET description = 'Add a fee: a drink from the car''s price list, parking with a ticket photo, a toll.'
  WHERE product_key = 'driver' AND key = 'ontrip';
  UPDATE it_features SET description = 'Total = fare + waiting + extras. Kivu Ride keeps 10% of the whole trip; 90% goes to the driver''s wallet. Cash: the 10% comes from the wallet.'
  WHERE product_key = 'driver' AND key = 'end';
  UPDATE it_features SET description = 'Online, the request with 15 seconds to accept, and navigation to the pickup.'
  WHERE product_key = 'driver' AND key = 'request';
  UPDATE it_features SET description = 'Today''s payment on the home screen; MoMo, Airtel, BK or card with a PIN. Settles into Kivu Ride''s BK collection account.'
  WHERE product_key = 'driver' AND key = 'daypay';

  -- Prestige and Kids: the rules from the notes.
  UPDATE it_features SET description = 'Family, a partner, staff or guests by phone. Each has a monthly limit and ride rules (when, which cars, Explore trips, approval above an amount). Members never see the balance.'
  WHERE product_key = 'prestige' AND key = 'members';
  UPDATE it_features SET description = 'At checkout Prestige is one payment option, with nothing to approve, inside the member''s rules.'
  WHERE product_key = 'prestige' AND key = 'pay';
  UPDATE it_features SET description = 'Reports by member and purpose; business accounts get one monthly EBM invoice.'
  WHERE product_key = 'prestige' AND key = 'reports';
  UPDATE it_features SET description = 'The estimated fare is held; the real total (fare, waiting, extras up to the allowed limit) is charged to the wallet after the ride.'
  WHERE product_key = 'prestige' AND key = 'guest';
  UPDATE it_features SET description = 'Child(ren) + from + to + when (now, later, repeat). The fare estimate is held from the Kids balance; too little means top up first.'
  WHERE product_key = 'kids' AND key = 'request';
  UPDATE it_features SET description = 'Who, route, time, days and the term, set once. Booked the evening before with a message to the parent; skip free until 20:00.'
  WHERE product_key = 'kids' AND key = 'repeat';
  UPDATE it_features SET description = 'At pickup the driver matches each child to their photo; the parent is told at once.'
  WHERE product_key = 'kids' AND key = 'drvcode';
  UPDATE it_features SET screens = ARRAY['KidsLive','KidsDone'],
         description = 'Parents follow the ride; ending inside the drop-off area pays the driver from the Kids balance, no extra step.'
  WHERE product_key = 'kids' AND key = 'live';

  -- Kivu Owner: a real product now, with its features.
  UPDATE it_products SET page_only = false, status = 'planned',
    tagline = 'For car owners, inside the Kivu Ride app: their cars, drivers, money, fines and reports. Wallet powered by Bank of Kigali.'
  WHERE key = 'owner';
  INSERT INTO it_features (product_key, key, grp, title, description, size, screens, sort) VALUES
    ('owner', 'switch', 'Getting in', 'Switch to Owner view and confirm cars', 'Same app and login. Menu, Settings, Owner view; the first time, confirm the cars we found once.', 's', ARRAY['OwnerSwitch','OwnerFound','OwnerMore'], 10),
    ('owner', 'data', 'Getting in', 'Owner data from Kivu Daily', 'The owner sees only their own cars, with statuses, drivers, money and fines from Kivu Daily.', 'l', '{}', 20),
    ('owner', 'overview', 'Cars', 'Overview', 'What the cars did, what was paid, and what needs the owner.', 'm', ARRAY['OwnerHome'], 30),
    ('owner', 'cars', 'Cars', 'Cars: list, statuses and live map', 'Working, In garage, No driver, Off today, Contract ended; or every car on a live map.', 'm', ARRAY['OwnerCars','OwnerCarsMap'], 40),
    ('owner', 'car', 'Cars', 'One car: overview, money, drivers and fines', 'Four tabs for each car.', 'l', ARRAY['OwnerCar','OwnerCarMoney','OwnerCarDrivers','OwnerCarFines'], 50),
    ('owner', 'analytics', 'Insight', 'Analytics: all cars and one car', 'How cars and drivers perform.', 'm', ARRAY['OwnerAnalytics','OwnerAnalyticsCar'], 60),
    ('owner', 'alerts', 'Insight', 'Alerts', 'Only what needs the owner.', 's', ARRAY['OwnerAlerts'], 70),
    ('owner', 'report', 'Insight', 'Monthly report and export', 'A Kivu Ride branded PDF statement or an Excel file.', 'm', ARRAY['OwnerMonth','ExportSheet','ReportPDF'], 80),
    ('owner', 'sawa', 'Insight', 'Sawa: location, speed and fines', 'Live location and speed, and fines, come from Sawa.', 'm', '{}', 90),
    ('owner', 'wallet', 'Money', 'Wallet and payouts', 'Every credit, instalment and withdrawal; paid weekly (Monday) or monthly (the 1st), the owner''s choice.', 'm', ARRAY['OwnerWallet','PayoutSchedule'], 100),
    ('owner', 'withdraw', 'Money', 'Withdraw with a code', 'Amount, Send to (BK is the default: free and instant), confirm with a code.', 'm', ARRAY['Withdraw','WithdrawCode','WithdrawDone'], 110),
    ('owner', 'loan', 'Money', 'BK car loan', 'The loan, its instalments and what is left; the instalment is taken before the payout.', 's', ARRAY['OwnerLoan'], 120),
    ('owner', 'bkaccount', 'Money', 'Bank of Kigali: sub-accounts and opening an account', 'BK holds each owner''s money in a sub-account in their name; no BK account means opening one in the app in about 2 minutes.', 'l', ARRAY['OpenBK','OpenBKDone'], 130),
    ('owner', 'web', 'Web', 'Owners on the web', 'The same Owner view in a browser.', 'm', ARRAY['OwnerWeb'], 140)
  ON CONFLICT (product_key, key) DO NOTHING;

  -- ============================================================ ticks
  -- Designs exist for every new feature with screens.
  INSERT INTO it_feature_ticks (feature_id, stage, auto)
  SELECT id, 'design', true FROM it_features
  WHERE cardinality(screens) > 0 AND (product_key = 'owner' OR (product_key = 'rider' AND key = 'choose'))
  ON CONFLICT DO NOTHING;
  -- The design adds rules that are not built yet: logic comes off until the logic issue is done.
  DELETE FROM it_feature_ticks t USING it_features f
  WHERE t.feature_id = f.id AND t.stage = 'logic' AND t.issue_id IS NULL
    AND ((f.product_key = 'rider' AND f.key IN ('ontrip', 'later'))
      OR (f.product_key = 'driver' AND f.key IN ('arrived', 'ontrip', 'end')));

  -- ============================================================ Kivu Rider
  PERFORM pg_temp.it_set(255, 'rider', 'home', 'build', 'Rider: home, where to and choose a ride',
    'The new home and booking screens, so a ride is booked in 3 taps.', '01, 01b, R1, R2',
    'a rider books from opening the app in 3 taps or fewer, in the live app.', ARRAY[
    'Home (01): tapping ''Where to?'' opens typing (01b); tapping the pickup line changes the pickup (R1)',
    'Typing shows each place with its fare and what starts there in Kivu Explore (01b)',
    'Tapping a place opens ONE screen: Economy or Comfort with the price (R2)',
    'From R2 the rider can Book now, Choose driver or Book for later',
    'The bottom menu (Kivu Ride · Mr. Kivu · Kivu Explore) shows only on 01, 01b, 02 and 04',
    'Design rules: navy and logo green #517A4F, Inter only, one button shape (52 px, 12 px corners), one main button per screen, no brand-colour payment logos']);

  PERFORM pg_temp.it_set(256, 'rider', 'finding', 'build', 'Rider: finding a driver, choosing one and booking for later',
    'The three ways to book from R2: now, with a chosen driver, or for later.', 'R3, R4, R5, R6, R7',
    'all three ways to book work in the live app.', ARRAY[
    'Book now: we find the nearest driver (R3), then show the driver on the way with car, plate and live position (R4)',
    'Choose driver: the drivers near the rider on a map; the rider picks one (R5)',
    'Book for later: day and time (R6), then the ride scheduled (R7)',
    'For a later ride the rider is told when the driver is confirmed, 30 min before']);

  PERFORM pg_temp.it_add('rider', 'choose', 'logic', 'Choose your driver, and the 30-minute confirmation for later rides', 'p1', ARRAY['backend', 'app_rider'],
    'The backend for the two new ways to book. When done, also tick Logic on "Book for later".', 'R5, R6, R7',
    'riders can choose a driver and later rides are confirmed on time, in production.', ARRAY[
    'Drivers near the rider who are online and free are offered on the map with how far they are',
    'The chosen driver gets the request first; if they refuse or let it pass, the rider chooses again or books the nearest',
    'A ride booked for later is given to a driver who confirms 30 min before; the rider is told',
    'If nobody confirms 30 min before, the Call Center sees it at once (same alert as KR-190)']);

  PERFORM pg_temp.it_set(257, 'rider', 'ontrip', 'build', 'Rider: trip code, waiting and extras on the trip',
    'What the rider sees from the driver''s arrival to the end of the trip. Needs the trips backend issue (Driver).', '16a, 16b',
    'the rider sees the code, waiting time and every extra live, matching the driver app.', ARRAY[
    'When the driver arrives the rider sees their 4-digit trip code and the free-waiting countdown (16a)',
    'On the trip: the live map, SOS, and the total so far; tapping the total opens payment (16b)',
    'Each extra (drink, parking, toll) appears as the driver adds it',
    'The rider can question an extra; it reaches the Call Center with the trip']);

  PERFORM pg_temp.it_set(258, 'rider', 'pay', 'build', 'Rider: paying, receipt and rating',
    'Paying at the end of the trip, every method, then rating and the receipt.', '16c, 16d, 16e, 16f, 16g, 16h',
    'every payment method works end to end in the live app.', ARRAY[
    'Trip ended: the total (fare + waiting + extras) and Pay with the default method, MoMo (16c)',
    'Change opens MoMo, Airtel, card, Kivu Prestige or cash (16d)',
    'MoMo: approve on the phone with the PIN; the app moves on by itself when payment is confirmed, with no ''I paid'' button (16e)',
    'Cash: the driver confirms in the driver app and the rider''s screen moves on (16f)',
    'Kivu Kids rides skip this: they are paid from the Kids balance',
    'Paid: rate the driver (16g); the receipt lists fare, waiting and each extra (16h)']);

  PERFORM pg_temp.it_set(259, 'rider', 'menu', 'build', 'Rider: sign-up, login, the Menu and switching views',
    'Getting in, and the Menu that opens everything else.', '05, 10a',
    'a new rider signs up and every Menu entry opens the right place, in the live app.', ARRAY[
    'Phone sign-up and login with the fewest steps, in the App UIs design system',
    'Menu (05): account, trips, help, and the green Kivu Prestige and Kivu Kids buttons',
    'No Prestige or Kids account: the button starts sign-up. Has one: it opens Prestige home (11a) or Kids home (12a)',
    'Settings and views (10a) switches to Owner view or School view; each has Rider view top right to come back']);

  PERFORM pg_temp.it_set(190, 'rider', 'nobody', 'logic', 'When nobody accepts: tell the rider and alert the Call Center',
    'No rider is left waiting without an answer.', NULL,
    'in production, a ride nobody accepts reaches the Call Center at once and the rider has a way forward.', ARRAY[
    'After the last dispatch round the rider sees a clear message: try again, book for later, or call 6023',
    'The Call Center sees the trip at once in Kivu Daily and can dispatch it by hand',
    'The rider is told as soon as a driver is assigned by hand']);

  -- ============================================================ Kivu Driver
  PERFORM pg_temp.it_set(260, 'driver', 'request', 'build', 'Driver: online, the trip request and going to pickup',
    'The new driver app from going online to reaching the rider.', '14a, 14b, 14c, 14d',
    'a driver goes online, accepts and reaches a rider in the live app.', ARRAY[
    'Tabs: Requests · Trips · Wallet · Settings',
    'Offline (14a), Go online, waiting for requests (14b)',
    'A request shows pickup, drop-off and fare with 15 seconds to accept (14c)',
    'Accept opens navigation to the pickup (14d)']);

  PERFORM pg_temp.it_set(262, 'driver', 'ontrip', 'build', 'Driver: trip code, waiting, extras and ending the ride',
    'The new driver screens from arriving to ending the ride. Needs the trips backend issue.', '14e, 14f, 14g, 14h, 14i',
    'a driver completes a trip with waiting and an extra in the live app.', ARRAY[
    'I''ve arrived, enter the rider''s 4-digit code, Start ride (14e)',
    'Start waiting: first 15 min free, then 1,000 RWF per 15 min started, on a visible timer (14g)',
    'Add a fee: a drink from the car''s price list, parking with a ticket photo, a toll (14h)',
    'End ride shows fare + waiting + extras, Kivu Ride''s 10% and the driver''s 90% (14i)']);

  PERFORM pg_temp.it_add('driver', 'ontrip', 'logic', 'Trips backend: trip code, waiting fee, extras and 10% of the whole trip', 'p0', ARRAY['backend', 'app_driver', 'app_rider'],
    'The rules behind the new trip screens, in both apps. When done, also tick Logic on "Arrived and waiting" and "Ending the ride" (Driver) and "Pickup code and on the trip" and "Book for later" (Rider).', '14e to 14i, 16a to 16h',
    'every trip in production follows these rules and the receipt shows every line.', ARRAY[
    'Each trip gets a 4-digit code; the ride starts only with the right code',
    'Waiting: first 15 min free from ''Start waiting'', then 1,000 RWF per 15 min started',
    'Extras: drinks from each car''s price list, parking with a required ticket photo, tolls; each reaches the rider''s total at once',
    'A rider can question an extra; the Call Center sees it with the trip',
    'Total = fare + waiting + extras; Kivu Ride keeps 10% of the total and 90% goes to the driver''s wallet',
    'Cash trips: the driver confirms the cash; the 10% is taken from the driver''s wallet',
    'The receipt lists fare, waiting and each extra']);

  PERFORM pg_temp.it_set(263, 'driver', 'trips', 'build', 'Driver: trips, history, wallet and settings',
    'The other three tabs of the driver app.', '14j, 14k, 14l, 14m, 14n',
    'every tab works with real data in the live app.', ARRAY[
    'Trips: active and upcoming (14j); history (14k)',
    'One trip: timeline, fare and commission (14l)',
    'Wallet: earnings, cash, the car payment and withdraw (14m)',
    'Settings (14n)']);

  PERFORM pg_temp.it_set(264, 'driver', 'daypay', 'build', 'Driver: the daily car payment in one tap',
    'Today''s car payment on the driver''s home screen, paid any way.', 'D1, D2, D3',
    'drivers pay the day in the app and Kivu Daily and the owner see it at once.', ARRAY[
    'Today''s payment sits on the driver''s home screen (D1)',
    'Pay any way: MoMo remembered from last time, Airtel, a BK account or a card; approve with the PIN (D2, D3)',
    'The money settles into Kivu Ride''s collection account at BK',
    'Kivu Daily records the deposit at once and the owner sees it, so nobody calls the driver',
    'The daily car payment stays separate from the trip commission',
    'Kivu Explore trips (Tahura) show up as well-paid rides']);

  -- ============================================================ Kivu Prestige
  PERFORM pg_temp.it_set(266, 'prestige', 'create', 'build', 'Prestige sign-up: who it is for, terms and first top-up',
    'From the green Menu button to a ready account in three steps.', '17b, 17c, 17d, 17e, 17f',
    'a rider opens a Prestige account in the live app.', ARRAY[
    'The green Kivu Prestige button in the Menu starts sign-up; a rider who has an account lands on Prestige home (11a)',
    'Three steps, shown as Step 1 of 3 at the top; nothing is filled in, the account card fills in as they type',
    'Step 1: who it is for and the name (17c); Continue stays grey until both are done',
    'Step 2: our promises, tick to continue (17d)',
    'Step 3: first top-up (17e), then the finished account card (17f)',
    'People are added after, from Prestige home']);

  PERFORM pg_temp.it_set(267, 'prestige', 'home', 'build', 'Prestige home, wallet and top-up',
    'One balance for many riders.', '11a, 11d, 11e',
    'an account holder tops up and sees every movement in the live app.', ARRAY[
    'Home: account card, balance with Top up, 3 actions (11a)',
    'Wallet: top-ups, rides and auto top-up (11d)',
    'Top up with MoMo, Airtel, card or bank transfer, or set auto top-up (11e)']);

  PERFORM pg_temp.it_set(268, 'prestige', 'members', 'logic', 'Prestige members, ride rules and paying with Prestige',
    'Add people and decide how they may ride; they pay with Prestige at checkout. When done, also tick Build on "Members and spending limits".', '11b, 11c, 11f',
    'members ride and pay with Prestige inside their rules, in production.', ARRAY[
    'Add family, a partner, staff or guests by phone number (11c)',
    'Each member has a monthly limit and ride rules: when, which cars, Explore trips, approval above an amount (11b, 11c)',
    'Members never see the balance',
    'At checkout Prestige is one payment option with nothing to approve, inside the member''s rules (11f)',
    'A ride above the approval amount waits for the account holder''s yes']);

  PERFORM pg_temp.it_set(269, 'prestige', 'guest', 'logic', 'Prestige: book a ride for a guest',
    'The guest needs no app.', '15a, 15b, 15c, 15d, 15e',
    'a host books, follows and pays for a guest''s ride in production.', ARRAY[
    'Book for a guest: name, phone, pickup, drop-off and when (15a); confirm (15b)',
    'The guest gets an SMS with the driver, car, live link and trip code (15c)',
    'The estimated fare is held; at the end the real total (fare, waiting, extras up to the limit the host allows) is charged to the wallet (15e)',
    'The host follows the ride (15d) and gets the receipt',
    'Guests appear in reports and can be rebooked in one tap']);

  PERFORM pg_temp.it_set(270, 'prestige', 'reports', 'build', 'Prestige reports, invoices and settings',
    'What the account holder needs to keep track.', '11g, 11h',
    'reports and invoices match the wallet, in the live app.', ARRAY[
    'Reports by member and purpose, with export (11g)',
    'Business accounts get one monthly EBM invoice',
    'Settings: alerts, auto top-up and invoices (11h)']);

  -- ============================================================ Kivu Kids
  PERFORM pg_temp.it_set(271, 'kids', 'backend', 'logic', 'Kids backend: children, places, the Kids balance and ride rules',
    'Everything the Kids screens stand on.', NULL,
    'the Kids rules run in production.', ARRAY[
    'Children (name, photo, school, class), who can pick up, and saved places',
    'The school confirms each child',
    'Kids balance: top up; the fare estimate is held at request; too little balance means top up first',
    'Repeating rides are booked the evening before and the parent gets a message with the driver; skipping is free until 20:00',
    'The driver can end the ride only inside the drop-off area; the fare then goes from the Kids balance to the driver''s wallet, with no extra step']);

  PERFORM pg_temp.it_set(272, 'kids', 'welcome', 'build', 'Kids sign-up: children, home and who picks up, terms',
    'From the green Menu button to a ready account in three steps.', '17h, 17i, 17j, 17k, 17l',
    'a parent opens a Kids account in the live app.', ARRAY[
    'The green Kivu Kids button in the Menu starts sign-up; a parent who has an account lands on Kids home (12a)',
    'Step 1 of 3: your children (17i); Step 2: home and who can pick up (17j); Step 3: our promise, tick to finish (17k)',
    'Nothing is filled in; Continue stays grey until each step is done',
    'Ready: set the school runs or open Kids home (17l)']);

  PERFORM pg_temp.it_set(273, 'kids', 'home', 'build', 'Kids home, a ride now and the live ride',
    'The parent''s home in every state, requesting a ride and following it.', '17h0, 12a, 12a2, 12a3, 12b, 12c, 12d, 12e, 12g, 12h, 12i',
    'a parent requests and follows a ride to drop-off in the live app.', ARRAY[
    'Home in every state: day one (17h0), a live ride (12a), next ride booked (12a2), no child yet (12a3)',
    'Request: child(ren), from, to, when: now, later or repeat (12b)',
    'Saved places make it one tap (12h); a new address asks to be saved (12i); add a child (12g)',
    'Too little balance: top up before requesting (12e)',
    'Live ride: picked up, on the way (12c); dropped off and paid, Done opens home (12d)']);

  PERFORM pg_temp.it_set(274, 'kids', 'repeat', 'build', 'Kids schedule: repeating school runs and one-off rides',
    'The week, repeating rides and one-off bookings.', '18a, 18b, 18c, 18d, 18e, 18f, 18g, 18h',
    'a parent sets a term of school runs and changes one day, in the live app. When done, also tick Build on "Schedule one ride".', ARRAY[
    'Schedule shows the week; each ride is a repeat or a one-off (18a)',
    'Repeating rides: one card per plan (18b); new: who, route, time, days and the term (18c); review the rides this term and the cost (18d); saved (18e)',
    'One plan: skip a day, change, pause or end (18f); skipping is free until 20:00 the evening before',
    'One ride for later (18g, 18h)']);

  PERFORM pg_temp.it_set(275, 'kids', 'drvjob', 'build', 'Driver side of Kids rides',
    'How a Kids ride looks in the driver app. When done, also tick Build on "Driver: handover code and end".', '14o, 14p, 14q',
    'a driver does a Kids ride from offer to drop-off in the live app.', ARRAY[
    'The offer says it is a Kids ride, with the children and where to (14o)',
    'At pickup the driver matches each child to their photo; the parent is told at once (14p)',
    'Drop-off and end ride: inside the drop-off area only; the fare is paid from the Kids balance (14q)']);

  PERFORM pg_temp.it_set(277, 'kids', 'school', 'build', 'School view (Kivu Places): see only',
    'For school staff: see the rides of their students, no work added. When done, also tick Build on "students and history".', '13a, 13b, 13c, 13d, 13e',
    'a school sees its students'' rides in the live app.', ARRAY[
    'Opened from Settings, Switch Kivu app, Kivu Places; the header shows the place type (School)',
    'View only: nothing to approve, verify or hand over',
    'Today''s rides (13a); one ride: the children, the parent who booked and when, and the driver (13b)',
    'History (13c) and students (13d, 13e); every row opens',
    'Staff see only their own school''s students',
    'Rider view top right goes back to the Kivu Ride home']);

  -- ============================================================ Kivu Owner
  v_owner := pg_temp.it_add('owner', 'data', 'logic', 'Owner data: each owner sees their own cars from Kivu Daily', 'p1', ARRAY['backend', 'security'],
    'Link an owner''s Kivu Ride login to their record in Kivu Daily and serve their cars. Payments come from BK, location, speed and fines from Sawa, drivers and service from Kivu Ride.', '10b',
    'an owner signs in and sees exactly their cars with real data, in production.', ARRAY[
    'An owner''s Kivu Ride login is linked to their vehicle owner record in Kivu Daily',
    'The first time, we show the cars we found and the owner confirms them once (10b)',
    'An owner sees only their own cars; any other car is refused',
    'Each car''s status: Working, In garage, No driver, Off today or Contract ended',
    'Per car: current and past drivers, what it should have brought and what it did, and its fines',
    'Changes in Kivu Daily show within minutes']);

  PERFORM pg_temp.it_add('owner', 'switch', 'build', 'Owner view: switching, overview, cars and alerts', 'p1', ARRAY['app_rider', 'design'],
    'The Owner view inside the Kivu Ride app.', '10a, 10b, 10h, O1, 10c, 10k, 10f',
    'an owner switches to Owner view and finds every car and alert in the live app. When done, also tick Build on Overview, Cars and Alerts.', ARRAY[
    'Menu, Settings (10a), Owner view; the first time, confirm the cars (10b); Owner settings switches back to rider (10h)',
    'Owner menu: Overview · Cars · Analytics · Wallet · Alerts',
    'Overview (O1)',
    'Cars as a list with statuses (10c) or on a live map (10k)',
    'Alerts: only what needs the owner (10f)']);

  PERFORM pg_temp.it_add('owner', 'car', 'build', 'Owner: one car and analytics', 'p2', ARRAY['app_rider', 'design'],
    'Everything about one car, and how the cars perform.', 'O2, 10l, 10m, 10n, 10i, 10o',
    'every tab shows the car''s real data in the live app. When done, also tick Build on Analytics.', ARRAY[
    'Each car has four tabs: Overview and history (O2), Money (10l), Drivers, current and past (10m), Fines (10n)',
    'Analytics for all cars and drivers (10i) and for one car (10o)']);

  PERFORM pg_temp.it_add('owner', 'wallet', 'build', 'Owner wallet, payouts and withdraw', 'p1', ARRAY['app_rider', 'backend'],
    'The owner''s money, powered by Bank of Kigali. Kivu Ride collects from drivers every day and follows up late payments.', '10d, 10j, O3, O4, O5',
    'an owner is paid on schedule and withdraws in 3 taps in the live app. When done, also tick Build on "Withdraw with a code".', ARRAY[
    'Wallet: every credit, instalment and withdrawal (10d)',
    'Paid weekly (every Monday) or monthly (on the 1st), the owner''s choice (10j)',
    'Any BK loan instalment is taken first',
    'Withdraw in 3 taps: amount, Send to (BK is the default: free and instant), confirm with a code (O3, O4, O5)']);

  PERFORM pg_temp.it_add('owner', 'bkaccount', 'logic', 'Bank of Kigali: owner sub-accounts, opening an account and car loans', 'p2', ARRAY['backend', 'security'],
    'The BK side of the owner wallet. Blocked until the BK agreement is signed. When done, also tick Logic on "BK car loan" and "Wallet and payouts".', 'O6, O7, 10e',
    'owner money sits in BK sub-accounts and moves on schedule, in production.', ARRAY[
    'BK holds every owner''s money in a client account, with a sub-account in the owner''s name; Kivu Ride only shows it',
    'Payouts move from Kivu Ride''s BK collection account to each sub-account on the owner''s schedule',
    'No BK account: open one inside the app in about 2 minutes (O6, O7)',
    'BK car loan: balance, instalments and what is left (10e)',
    'Withdrawals go through BK, confirmed with a code']);

  PERFORM pg_temp.it_add('owner', 'sawa', 'logic', 'Sawa feed: location, speed and fines for owners', 'p2', ARRAY['backend', 'data_ai'],
    'Live car data from Sawa in the Owner view.', '10k, 10n, 10f',
    'owners see live positions, speeding and fines from Sawa, in production.', ARRAY[
    'Live location and speed for each of the owner''s cars (10k)',
    'Fines from Sawa, on the car and the driver at the time (10n)',
    'Speeding and long stops become alerts (10f)']);

  PERFORM pg_temp.it_add('owner', 'report', 'build', 'Owner: monthly report, export and the web view', 'p2', ARRAY['app_rider', 'website', 'design'],
    'Reports owners can keep, and the same view in a browser. When done, also tick Build on "Owners on the web".', '10g, 10p, 10q, W1',
    'an owner exports a branded statement and uses the web view, live.', ARRAY[
    'Monthly report (10g)',
    'Export (10p) as a Kivu Ride branded PDF statement (10q) or an Excel file',
    'The same Owner view in a browser, with the same login (W1)']);

  -- KR-125 (the old Fleet Manager page) goes into the owner data issue.
  UPDATE it_issues SET status = 'wont_do', labels = array_append(labels, 'merged'), parent_id = v_owner,
         product_key = 'owner', feature_id = (SELECT id FROM it_features WHERE product_key = 'owner' AND key = 'data'), stage = 'logic'
  WHERE id = 125 AND status NOT IN ('done', 'wont_do');
  IF FOUND THEN
    INSERT INTO it_issue_events (issue_id, kind, body)
    VALUES (125, 'comment', 'Merged into KR-' || v_owner || ' on 5 Dec 2026: Kivu Owner now has its own features and issues, built from the App UIs Owner screens.');
  END IF;

  -- The BK work waits on the agreement.
  UPDATE it_issues SET blocked = true, blocked_reason = 'Waiting for the Bank of Kigali agreement.'
  WHERE title = 'Bank of Kigali: owner sub-accounts, opening an account and car loans';

END $$;
