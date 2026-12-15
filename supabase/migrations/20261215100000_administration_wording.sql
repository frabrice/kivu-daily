-- "Administration", not "the MD" (MD, 15 Dec 2026): what staff read never
-- says the MD approves, confirms or decides; it says Administration. This
-- rewrites the messages inside every database function that still says
-- "the MD" (e.g. "Only the MD confirms driver payments" becomes "Only
-- Administration confirms driver payments"). Only the wording changes: each
-- function is re-created from its own definition with the phrases replaced.
-- The public website's job title ("Managing Director") and the role's name
-- ("the Managing Director role") stay.

do $$
declare
  f record;
  def text;
  neu text;
  n int := 0;
begin
  for f in
    select p.oid, p.proname
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
    where ns.nspname = 'public' and p.prokind = 'f'
      and p.proname <> 'public_site_stats'
      and p.prosrc ~ '(\m[Tt]he MD\M|Finance / MD|[Tt]he Managing Director)'
  loop
    def := pg_get_functiondef(f.oid);
    neu := def;
    neu := regexp_replace(neu, '\m[Tt]he MD or Rodrigue\M', 'Administration', 'g');
    neu := regexp_replace(neu, 'Finance / MD\M', 'Finance or Administration', 'g');
    neu := regexp_replace(neu, '\m[Tt]he MD''s\M', 'Administration''s', 'g');
    neu := regexp_replace(neu, '\m[Tt]he MD\M', 'Administration', 'g');
    neu := regexp_replace(neu, '\m[Tt]he Managing Director\M(?! role)', 'Administration', 'g');
    if neu <> def then
      execute neu;
      n := n + 1;
    end if;
  end loop;
  raise notice 'Administration wording: % functions updated', n;
end $$;
