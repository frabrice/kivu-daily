-- Our cars as photo cards (Administration, 21 Dec 2026).
-- Every car gets one front-view photo, and a card list everybody on the
-- team can open: the car, its plate, its state, its drivers (online now or
-- not), its owner's name and how many fines it has. No money here: the
-- owner payout, management fee and fine amounts stay with the people who
-- see them today.

-- 1. One front-view photo per car (a path in the vehicle-photos bucket).
alter table vehicles add column if not exists photo_path text;
alter table vehicles add column if not exists photo_updated_at timestamptz;

-- 2. The photos: a private bucket. Anyone signed in (with their login
-- code) can look at them; Fleet, IT and Administration put them there,
-- the same people who can change a car.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vehicle-photos', 'vehicle-photos', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists vehicle_photos_select on storage.objects;
create policy vehicle_photos_select on storage.objects for select to authenticated
  using (bucket_id = 'vehicle-photos' and (select public.login_ok()));

drop policy if exists vehicle_photos_insert on storage.objects;
create policy vehicle_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'vehicle-photos' and (select public.login_ok())
              and (public.is_managing_director() or public.current_department_slug() in ('fleet', 'it')));

drop policy if exists vehicle_photos_update on storage.objects;
create policy vehicle_photos_update on storage.objects for update to authenticated
  using (bucket_id = 'vehicle-photos' and (select public.login_ok())
         and (public.is_managing_director() or public.current_department_slug() in ('fleet', 'it')));

drop policy if exists vehicle_photos_delete on storage.objects;
create policy vehicle_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'vehicle-photos' and (select public.login_ok())
         and (public.is_managing_director() or public.current_department_slug() in ('fleet', 'it')));

-- 3. The cards. Security definer so every department sees the same plain
-- facts, without opening the vehicles, drivers, owners or fines tables.
create or replace function public.fleet_car_cards()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  if not login_ok() then
    raise exception 'Sign in with your login code to see the cars.';
  end if;

  return coalesce((
    select jsonb_agg(x order by x->>'plate')
    from (
      select jsonb_build_object(
        'id', v.id,
        'plate', v.plate_number,
        'make', v.make,
        'model', v.model,
        'year', v.year,
        'color', v.color,
        'photo_path', v.photo_path,
        'photo_updated_at', v.photo_updated_at,
        'idle_reason', v.idle_reason,
        'idle_note', v.idle_note,
        'idle_since', v.idle_since,
        'company', c.name,
        'company_since', v.company_since,
        'owner', o.full_name,
        'on_road_since', v.operation_start_date,
        'fines', (select count(*) from driver_fines f where f.vehicle_id = v.id),
        'drivers', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', d.id,
            'name', d.full_name,
            'shift', case
              when d.model = 'both_shifts' then 'Both shifts'
              when d.model = 'solo_car' then 'Solo car'
              when d.shift = 'day' then 'Day shift'
              when d.shift = 'night' then 'Night shift'
              else null end,
            'online', exists (select 1 from platform_driver_status s where s.kivu_driver_id = d.id and s.is_online)
          ) order by d.shift nulls last, d.full_name)
          from drivers d
          where d.vehicle_id = v.id and d.contract_status <> 'ended'
        ), '[]'::jsonb)
      ) x
      from vehicles v
      left join vehicle_owners o on o.id = v.owner_id
      left join business_clients c on c.id = v.company_client_id
    ) t
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.fleet_car_cards() from public, anon;
grant execute on function public.fleet_car_cards() to authenticated;
