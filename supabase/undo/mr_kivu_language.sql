-- Undo 20270104090000_mr_kivu_language.sql. First put back the older WhatsApp function: the new one reads this column.
alter table public.mr_kivu_wa_contacts drop column if exists lang;
