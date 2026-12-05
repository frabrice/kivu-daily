-- IT & Product, 5 Dec 2026: list what is already built, as complete features,
-- so every product page shows the whole product, not only the work ahead.
-- Complete = every stage of the product ticked (seed ticks: auto, no issue,
-- so they do not count as this week's progress).
-- Sources: the Tahura Africa code (pages and functions) and its live data;
-- for Kivu Ride, the done issues and the live data in Kivu Daily.
-- Kids, Owner, Explore and Mr. Kivu have nothing built yet, so nothing is added there.
-- Nothing is deleted. Safe to run twice.

CREATE OR REPLACE FUNCTION pg_temp.built(p_product text, p_key text, p_grp text, p_title text, p_desc text, p_sort int)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_id bigint; v_md uuid;
BEGIN
  SELECT profile_id INTO v_md FROM it_members WHERE role = 'md' LIMIT 1;
  INSERT INTO it_features (product_key, key, grp, title, description, size, screens, sort, created_by)
  VALUES (p_product, p_key, p_grp, p_title, p_desc, 'm', '{}', p_sort, v_md)
  ON CONFLICT (product_key, key) DO NOTHING;
  SELECT id INTO v_id FROM it_features WHERE product_key = p_product AND key = p_key;
  INSERT INTO it_feature_ticks (feature_id, stage, done_by, done_at, auto, issue_id)
  SELECT v_id, s, v_md, now(), true, NULL FROM it_products p, unnest(p.stages) s WHERE p.key = p_product
  ON CONFLICT (feature_id, stage) DO NOTHING;
END $$;

-- ---------- Tahura Africa (build / tested / live) ----------
-- Travelers
SELECT pg_temp.built('tahura', 'explore',    'Travelers', 'Explore, search and the map', 'Browse attractions, experiences, homestays and itineraries; search results; the map.', 200);
SELECT pg_temp.built('tahura', 'details',    'Travelers', 'Attraction, experience, homestay and itinerary pages', 'Detail pages with photos, prices and booking, and host profiles.', 201);
SELECT pg_temp.built('tahura', 'voice',      'Travelers', 'Voice search', 'Search by speaking (the voice-search function).', 202);
SELECT pg_temp.built('tahura', 'quote',      'Travelers', 'Custom quotes', 'Ask for a quote for a custom trip and book it.', 203);
SELECT pg_temp.built('tahura', 'checkout',   'Travelers', 'Booking and checkout (Flutterwave today)', 'Create a booking and pay; payment confirmation page. Being moved to InTouch and Pesapal.', 204);
SELECT pg_temp.built('tahura', 'tickets',    'Travelers', 'My bookings and tickets', 'The traveler''s bookings and their tickets.', 205);
SELECT pg_temp.built('tahura', 'saved',      'Travelers', 'Saved places', 'Save places to come back to.', 206);
SELECT pg_temp.built('tahura', 'tmessages',  'Travelers', 'Messages with hosts and guides', 'Conversations, with email notices for new messages.', 207);
SELECT pg_temp.built('tahura', 'account',    'Travelers', 'Sign-up, login and account', 'Sign-up, email check, login, password reset, profile and deleting the account.', 208);
SELECT pg_temp.built('tahura', 'help',       'Travelers', 'Help and support', 'Help articles and support requests.', 209);
SELECT pg_temp.built('tahura', 'becomelocal','Travelers', 'Become a local', 'Apply to host or guide.', 210);
SELECT pg_temp.built('tahura', 'legal',      'Travelers', 'Privacy policy and terms', 'The legal pages.', 211);
-- Hosts
SELECT pg_temp.built('tahura', 'h-home',     'Hosts', 'Host home and profile', 'The host''s dashboard and public profile.', 220);
SELECT pg_temp.built('tahura', 'h-listings', 'Hosts', 'Host listings and calendar', 'Manage listings, availability and blocked dates.', 221);
SELECT pg_temp.built('tahura', 'h-bookings', 'Hosts', 'Host bookings', 'The bookings for the host''s listings.', 222);
SELECT pg_temp.built('tahura', 'h-wallet',   'Hosts', 'Host wallet and withdrawals', 'Earnings from the payout ledger and withdrawal requests.', 223);
SELECT pg_temp.built('tahura', 'h-talk',     'Hosts', 'Host messages and reviews', 'Talk to travelers and see reviews.', 224);
-- Guides
SELECT pg_temp.built('tahura', 'g-home',     'Guides', 'Guide home and profile', 'The guide''s dashboard and public profile.', 230);
SELECT pg_temp.built('tahura', 'g-programs', 'Guides', 'Guide programs and calendar', 'The guide''s programs and availability.', 231);
SELECT pg_temp.built('tahura', 'g-bookings', 'Guides', 'Guide bookings', 'The bookings for the guide.', 232);
SELECT pg_temp.built('tahura', 'g-wallet',   'Guides', 'Guide wallet and withdrawals', 'Earnings, tips and withdrawal requests.', 233);
SELECT pg_temp.built('tahura', 'g-talk',     'Guides', 'Guide messages and reviews', 'Talk to travelers and see reviews.', 234);
-- Partners
SELECT pg_temp.built('tahura', 'p-portal',   'Partners', 'Partner portal access', 'Invite partner users and activate their portal account.', 240);
SELECT pg_temp.built('tahura', 'p-home',     'Partners', 'Partner home and analytics', 'Overview, charts and trends.', 241);
SELECT pg_temp.built('tahura', 'p-listings', 'Partners', 'Partner listings and hosts', 'The partner''s listings and the hosts under it.', 242);
SELECT pg_temp.built('tahura', 'p-bookings', 'Partners', 'Partner bookings', 'The bookings on the partner''s listings.', 243);
SELECT pg_temp.built('tahura', 'p-content',  'Partners', 'Content studio and submissions', 'Write content and send it for review.', 244);
SELECT pg_temp.built('tahura', 'p-earnings', 'Partners', 'Partner earnings and payout settings', 'Earnings, payout details, schedule and cancellation policy.', 245);
SELECT pg_temp.built('tahura', 'p-talk',     'Partners', 'Partner messages, reviews and notifications', 'Messages, reviews and notices.', 246);
-- Operations (admin)
SELECT pg_temp.built('tahura', 'o-control',  'Operations', 'Control room', 'Today''s bookings, rides and issues at a glance.', 250);
SELECT pg_temp.built('tahura', 'o-bookings', 'Operations', 'All bookings', 'Search and manage every booking.', 251);
SELECT pg_temp.built('tahura', 'o-money',    'Operations', 'Finances and withdrawals', 'The payout ledger, finances and approving withdrawals.', 252);
SELECT pg_temp.built('tahura', 'o-review',   'Operations', 'Applications, submissions and moderation', 'Approve new locals and content; moderate reviews.', 253);
SELECT pg_temp.built('tahura', 'o-catalog',  'Operations', 'Attractions, guides, hosts and listings', 'Manage the catalogue and who is on it.', 254);
SELECT pg_temp.built('tahura', 'o-capacity', 'Operations', 'Capacity and transport zones', 'Capacity limits and the transport zone prices.', 255);
SELECT pg_temp.built('tahura', 'o-cases',    'Operations', 'Travelers and support cases', 'Traveler records and support cases.', 256);
SELECT pg_temp.built('tahura', 'o-manage',   'Operations', 'Partners, institutions and admins', 'Manage partner organisations, institutions and admin users.', 257);
SELECT pg_temp.built('tahura', 'o-rules',    'Operations', 'Rules, audit and analytics', 'System rules, the audit log and analytics.', 258);
SELECT pg_temp.built('tahura', 'o-emails',   'Operations', 'Emails and notices', 'Emails through Resend; notices when hosts and guides are created.', 259);

-- ---------- Kivu Rider (current app, live) ----------
SELECT pg_temp.built('rider', 'live-signup',  'Live today', 'Current app: phone sign-up and login', 'Live in the current app.', 900);
SELECT pg_temp.built('rider', 'live-book',    'Live today', 'Current app: book a ride with a fare estimate', 'Pickup, destination and the fare before booking.', 901);
SELECT pg_temp.built('rider', 'live-track',   'Live today', 'Current app: the driver coming, live on the map', 'Live in the current app.', 902);
SELECT pg_temp.built('rider', 'live-fare',    'Live today', 'Current app: fare engine', 'Base, distance, time and waiting fee.', 903);
SELECT pg_temp.built('rider', 'live-momo',    'Live today', 'Current app: Mobile Money payments', 'Through the payment gateway.', 904);
SELECT pg_temp.built('rider', 'live-card',    'Live today', 'Current app: card payments', 'Through the payment gateway.', 905);
SELECT pg_temp.built('rider', 'live-rate',    'Live today', 'Current app: rate the trip and give feedback', 'Live in the current app.', 906);
SELECT pg_temp.built('rider', 'live-history', 'Live today', 'Current app: trip history', 'Live in the current app.', 907);

-- ---------- Kivu Driver (current app, live) ----------
SELECT pg_temp.built('driver', 'live-online',   'Live today', 'Current app: go online and get trip requests', 'Live in the current app.', 900);
SELECT pg_temp.built('driver', 'live-offer',    'Live today', 'Current app: trip offer with a 15-second countdown', 'Live in the current app.', 901);
SELECT pg_temp.built('driver', 'live-dispatch', 'Live today', 'Current app: nearest-driver dispatch', 'Nearest driver, then the second, then the next four at once; only one driver wins.', 902);
SELECT pg_temp.built('driver', 'live-trip',     'Live today', 'Current app: accept, go to pickup, start and finish', 'Live in the current app.', 903);
SELECT pg_temp.built('driver', 'live-cash',     'Live today', 'Current app: cash recorded at the end of the trip', 'Live in the current app.', 904);
SELECT pg_temp.built('driver', 'live-earnings', 'Live today', 'Current app: earnings', 'Live in the current app.', 905);
SELECT pg_temp.built('driver', 'live-withdraw', 'Live today', 'Current app: automatic withdrawals', 'Live in the current app.', 906);
SELECT pg_temp.built('driver', 'live-limit',    'Live today', 'Current app: maximum outstanding commission', 'Live in the current app.', 907);
SELECT pg_temp.built('driver', 'live-handover', 'Live today', 'Current app: shift handover', 'Live in the current app.', 908);

-- ---------- Kivu Prestige (company accounts, live) ----------
SELECT pg_temp.built('prestige', 'live-company', 'Live today', 'Company accounts: rides charged to the company', 'Live today as Kivu company accounts.', 900);
SELECT pg_temp.built('prestige', 'live-deposit', 'Live today', 'Company deposit through the payment gateway', 'Live today.', 901);
SELECT pg_temp.built('prestige', 'live-billing', 'Live today', 'Company trip log and invoices in Kivu Daily', 'Company trips recorded and invoiced in Kivu Daily.', 902);

-- ---------- Platform ----------
SELECT pg_temp.built('platform', 'live-sync', 'Live today', 'Trips, drivers and cars synced into Kivu Daily', 'The ride platform''s data copied into Kivu Daily every few minutes.', 900);
