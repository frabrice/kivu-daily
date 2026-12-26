-- Mr. Kivu on WhatsApp: the language each person writes in, so the booking
-- steps and the ride updates reach them in Kinyarwanda, French or English.
-- Only the WhatsApp function reads and writes this table. Safe to run again.
alter table public.mr_kivu_wa_contacts add column if not exists lang text;
alter table public.mr_kivu_wa_contacts drop constraint if exists mr_kivu_wa_contacts_lang_check;
alter table public.mr_kivu_wa_contacts add constraint mr_kivu_wa_contacts_lang_check check (lang in ('en', 'rw', 'fr'));
comment on column public.mr_kivu_wa_contacts.lang is 'Language they write in: en, rw or fr. Empty: not known yet (English is used).';
