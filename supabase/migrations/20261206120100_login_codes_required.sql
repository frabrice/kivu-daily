-- Apply only after the code screen is live (20261206120000_login_codes.sql,
-- the login-code edge function and the app that asks for the code).
--
-- Every table that has row rules gets one more, which must also pass: the
-- sign-in reading or writing it has entered its 6-digit code. Rules for the
-- public survey (anon) and for server jobs (service role) are not touched.
-- Undo: drop policy login_code_required on each table (see the bottom).

do $$
declare t record;
begin
  for t in select schemaname, tablename from pg_tables where schemaname = 'public' and rowsecurity
           and tablename not in ('login_codes', 'login_sessions') loop
    execute format('drop policy if exists login_code_required on %I.%I', t.schemaname, t.tablename);
    execute format('create policy login_code_required on %I.%I as restrictive for all to authenticated using ((select public.login_ok())) with check ((select public.login_ok()))', t.schemaname, t.tablename);
  end loop;
end $$;

-- Files (receipts, contracts, photos) too.
do $$ begin
  drop policy if exists login_code_required on storage.objects;
  create policy login_code_required on storage.objects as restrictive for all to authenticated using ((select public.login_ok())) with check ((select public.login_ok()));
exception when insufficient_privilege then raise notice 'storage.objects: not allowed here, skipped';
end $$;

-- Undo:
-- do $$ declare t record; begin for t in select schemaname, tablename from pg_policies where policyname = 'login_code_required' loop
--   execute format('drop policy login_code_required on %I.%I', t.schemaname, t.tablename); end loop; end $$;
