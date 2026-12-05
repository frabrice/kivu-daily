-- IT & Product, 5 Dec 2026: who builds what in the launch plan.
-- Baptiste: every open issue on Kivu Rider, Driver, Prestige, Kids, Owner and Explore.
-- Fabrice (head of IT): Mr. Kivu, the assistant and voice agent.
-- Platform issues keep their people. The assignment trigger logs each change.
UPDATE it_issues SET assignee_id = (SELECT m.profile_id FROM it_members m JOIN profiles p ON p.id = m.profile_id WHERE p.full_name ILIKE 'Imanariyo Baptiste%' LIMIT 1)
WHERE product_key IN ('rider', 'driver', 'prestige', 'kids', 'owner', 'explore') AND status NOT IN ('done', 'wont_do')
  AND EXISTS (SELECT 1 FROM it_members m JOIN profiles p ON p.id = m.profile_id WHERE p.full_name ILIKE 'Imanariyo Baptiste%');

UPDATE it_issues SET assignee_id = (SELECT profile_id FROM it_members WHERE role = 'head' LIMIT 1)
WHERE product_key = 'mrkivu' AND status NOT IN ('done', 'wont_do')
  AND EXISTS (SELECT 1 FROM it_members WHERE role = 'head');
