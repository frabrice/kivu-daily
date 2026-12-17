-- Mr. Kivu makes PDF and Excel files (17 Dec 2026). The mr-kivu Edge
-- Function writes them with the service role into this private bucket, one
-- folder per person, and hands back a signed link that works for one hour.
-- Files are deleted after a day (by mr-kivu and by mr-kivu-daily's morning
-- run). No policies on purpose: nobody signed in can list or read the
-- bucket directly; only the signed link opens a file.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mr-kivu-files', 'mr-kivu-files', false, 10485760,
        array['application/pdf', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
