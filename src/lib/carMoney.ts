import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { shiftDay } from './fleet';
import { sundayOf } from './recovery';

export interface CarMoney { id: string; plate: string; company: boolean; brought: number; owner: number; cost: number; left: number }
interface Week { week_start: string; driver_id: string; vehicle_id: string | null }
interface Pay { driver_id: string; amount: number; paid_date: string }

/** What a car brought in, what its owner gets, what it cost Kivu Ride, and what is left. */
export function carMoney(cars: { id: string; plate_number: string; company_client_id: string | null }[], weeks: Week[], pays: Pay[],
  owners: { linked_vehicle_id: string | null; amount: number }[], costs: { vehicle_id: string | null; amount: number; bears: string }[]): CarMoney[] {
  const carOf = new Map(weeks.map((w) => [`${w.driver_id}${w.week_start}`, w.vehicle_id]));
  const sum = new Map<string, { b: number; o: number; c: number }>();
  const at = (id: string) => { let x = sum.get(id); if (!x) sum.set(id, x = { b: 0, o: 0, c: 0 }); return x; };
  for (const p of pays) { const v = carOf.get(`${p.driver_id}${sundayOf(p.paid_date)}`); if (v) at(v).b += Number(p.amount); }
  for (const o of owners) if (o.linked_vehicle_id) at(o.linked_vehicle_id).o += Number(o.amount);
  // What the owner or the driver bears comes back, so it is not a cost of ours.
  for (const e of costs) if (e.vehicle_id && e.bears === 'kivu') at(e.vehicle_id).c += Number(e.amount);
  return cars.map((c) => { const x = sum.get(c.id) ?? { b: 0, o: 0, c: 0 }; return { id: c.id, plate: c.plate_number, company: !!c.company_client_id, brought: x.b, owner: x.o, cost: x.c, left: x.b - x.o - x.c }; })
    .sort((a, b) => a.left - b.left || a.plate.localeCompare(b.plate));
}

export function useCarMoney(from: string, to: string) {
  return useQuery({
    queryKey: ['car-money', from, to],
    queryFn: async () => {
      const [cars, weeks, pays, board, costs] = await Promise.all([
        supabase.from('vehicles').select('id, plate_number, company_client_id'),
        supabase.from('recovery_driver_weeks').select('week_start, driver_id, vehicle_id').gte('week_start', shiftDay(from, -6)).lte('week_start', to),
        supabase.from('driver_deposits').select('driver_id, amount, paid_date').gte('paid_date', from).lte('paid_date', to),
        supabase.rpc('owner_pay_board', { p_from: from }),
        supabase.from('expenses').select('vehicle_id, amount, bears').eq('status', 'paid').gte('spent_on', from).lte('spent_on', to),
      ]);
      const bad = cars.error ?? weeks.error ?? pays.error ?? board.error ?? costs.error;
      if (bad) throw bad;
      const owners = ((board.data ?? []) as { vehicle_id: string; amount: number; due: string; item: { amount: number } | null }[]).filter((o) => o.due >= from && o.due <= to)
        .map((o) => ({ linked_vehicle_id: o.vehicle_id, amount: Number(o.item?.amount ?? o.amount) }));
      return carMoney((cars.data ?? []) as never, (weeks.data ?? []) as Week[], (pays.data ?? []) as Pay[], owners, (costs.data ?? []) as never);
    },
  });
}
