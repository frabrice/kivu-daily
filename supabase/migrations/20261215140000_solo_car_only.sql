-- Every driver has the car alone: Solo car, 45,000 a day, every day (MD,
-- 15 Dec 2026). There are no day or night shifts anymore. One shift and
-- Both shifts stay in driver_models for past contracts and their history.

-- 1. New drivers start on Solo car (it was One shift, so new drivers were
--    put on terms nobody uses, and "Put a driver on" asked for a shift).
alter table public.drivers alter column model set default 'solo_car';

-- 2. Drivers with a contract running who are still on One shift:
--    BIGIMBA Emile and NGOGA MUSONI Innocent (not started yet, no money
--    history) and Gasake Olivier (started 10 Dec at 30,000). All move to
--    Solo car from their start: Olivier's days since 10 Dec become 45,000,
--    every day, no rest day (MD's choice).
update public.drivers d
   set model = 'solo_car',
       rest_day = null,
       shift = case when d.vehicle_id is not null then 'full' else d.shift end,
       rate_history = case when d.start_date is null then coalesce(d.rate_history, '[]'::jsonb)
         else jsonb_build_array(jsonb_build_object('from', d.start_date, 'daily', 45000, 'model', 'solo_car', 'rest_day', null)) end,
       updated_at = now()
 where d.contract_status <> 'ended' and d.model = 'one_shift';
