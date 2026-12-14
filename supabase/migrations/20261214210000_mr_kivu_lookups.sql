-- Mr. Kivu's live lookups: which lookups each answer used (name and what
-- was searched), so the MD can see who looked up which driver.
alter table public.assistant_questions add column if not exists lookups jsonb;
