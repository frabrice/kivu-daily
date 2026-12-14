-- Fix (14 Dec 2026): employees couldn't add their ID copy ("new row
-- violates row-level security policy"), and the same rule would have
-- stopped them downloading their contract and uploading the signed copy.
-- The file rules looked up the person's staff record in payroll_employees,
-- which employees can't read; they now ask a helper that can.

create or replace function public.my_staff_folder(p_folder text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from payroll_employees pe
    where pe.linked_profile_id = auth.uid() and pe.status = 'active' and pe.id::text = p_folder);
$$;
revoke all on function public.my_staff_folder(text) from public, anon;
grant execute on function public.my_staff_folder(text) to authenticated;

drop policy if exists staff_contracts_files_own_read on storage.objects;
create policy staff_contracts_files_own_read on storage.objects for select to authenticated
  using (bucket_id = 'staff-contracts' and public.my_staff_folder((storage.foldername(name))[1]));

drop policy if exists staff_contracts_files_own_write on storage.objects;
create policy staff_contracts_files_own_write on storage.objects for insert to authenticated
  with check (bucket_id = 'staff-contracts' and (name ~ '/signed-' or name ~ '/id-') and public.my_staff_folder((storage.foldername(name))[1]));
