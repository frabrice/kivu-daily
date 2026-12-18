import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Car, Clock, Wrench } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { fetchAll } from '../../lib/fetchAll';
import { addDays, today } from '../../lib/performance';
import { sundayOf } from '../../lib/recovery';
import { EntityLink } from '../../os/EntityLink';
import { Box, Label, rwf } from '../../ui/kit';

// Three Fleet boxes (dashboard review, Dec 2026), from data that already exists:
// - When riders find no driver, by hour (last 14 days): the hours to move
//   shifts and freelance cover to. Counted like IT Health (it_trip_health):
//   a trip cancelled before any driver accepted it.
// - Each car this week: completed trips and fares since Sunday against the
//   360,000 a week every car should bring, so the weakest car gets attention
//   mid-week. Fares are what riders paid for the car's trips.
// - Servicing: each car's mileage and km to its next service, from the latest
//   owner newsletter report (newsletter_vehicle_reports).

type Trip = { status: string; requested_at: string | null; created_at: string | null; accepted_at: string | null; total_fare: number | null; kivu_vehicle_id: string | null };
type Report = { vehicle_id: string; current_mileage: number | null; remaining_mileage_to_service: number | null; updated_at: string };
export const CAR_WEEK_GOAL = 360_000;
const hourOf = (iso: string) => Number(new Date(iso).toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Africa/Kigali' })) % 24;

export function useFleetTrips(days = 14) {
  return useQuery({
    queryKey: ['fleet-trips-window', days, today()], staleTime: 5 * 60_000,
    queryFn: async () => {
      const from = new Date(Date.parse(`${addDays(today(), -(days - 1))}T00:00:00+02:00`)).toISOString();
      const r = await fetchAll<Trip>(() => supabase.from('platform_trips').select('status, requested_at, created_at, accepted_at, total_fare, kivu_vehicle_id').gte('created_at', from).order('id'));
      if (r.error) throw new Error(r.error.message);
      return r.data ?? [];
    },
  });
}

export function NoDriverByHour() {
  const q = useFleetTrips(14);
  const hours = useMemo(() => {
    const h = Array.from({ length: 24 }, (_, i) => ({ hour: i, requested: 0, none: 0 }));
    for (const t of q.data ?? []) {
      const at = t.requested_at ?? t.created_at; if (!at) continue;
      const x = h[hourOf(at)]; x.requested++;
      if (t.status === 'cancelled' && !t.accepted_at) x.none++;
    }
    return h;
  }, [q.data]);
  const max = Math.max(1, ...hours.map((h) => h.requested));
  const worst = [...hours].filter((h) => h.none > 0).sort((a, b) => b.none - a.none).slice(0, 3);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    <Box title="When riders find no driver" icon={Clock} right={<span className="text-caption text-fg-muted">Last 14 days, by hour</span>}>
      {q.isLoading ? <div className="h-32 skeleton rounded" /> : q.error ? <p className="text-caption text-danger">Could not read the trips.</p> : (
        <>
          <div className="flex items-end gap-[3px] h-28" role="img" aria-label="Trips asked and trips with no driver, by hour">
            {hours.map((h) => (
              <div key={h.hour} className="flex-1 flex flex-col justify-end h-full" title={`${pad(h.hour)}:00 · ${h.requested} asked · ${h.none} found no driver`}>
                <div className="w-full rounded-t-[2px] bg-accent/25" style={{ height: `${((h.requested - h.none) / max) * 100}%` }} />
                <div className="w-full bg-danger" style={{ height: `${(h.none / max) * 100}%` }} />
              </div>
            ))}
          </div>
          <div className="flex justify-between text-micro text-fg-subtle mt-1"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
          <p className="text-caption text-fg-muted mt-2">
            {worst.length ? <>Worst hours: {worst.map((h) => <b key={h.hour} className="text-danger">{pad(h.hour)}:00 ({h.none}) </b>)}— move a shift or freelance cover there.</> : 'Every rider found a driver.'}
            {' '}<span className="inline-flex items-center gap-1"><span className="w-2 h-2 bg-danger inline-block rounded-sm" /> no driver</span>
          </p>
        </>
      )}
    </Box>
  );
}

export function CarsThisWeek({ vehicles }: { vehicles: { id: string; plate_number: string }[] }) {
  const q = useFleetTrips(14);
  const t = today(), sunday = sundayOf(t);
  const daysIn = Math.round((Date.parse(t) - Date.parse(sunday)) / 86400000) + 1;
  const goalSoFar = Math.round((CAR_WEEK_GOAL * daysIn) / 7);
  const rows = useMemo(() => {
    const since = Date.parse(`${sunday}T00:00:00+02:00`);
    const by = new Map<string, { trips: number; fares: number }>();
    for (const x of q.data ?? []) {
      if (!x.kivu_vehicle_id || x.status !== 'completed') continue;
      const at = x.requested_at ?? x.created_at; if (!at || Date.parse(at) < since) continue;
      const r = by.get(x.kivu_vehicle_id) ?? { trips: 0, fares: 0 };
      r.trips++; r.fares += Number(x.total_fare ?? 0); by.set(x.kivu_vehicle_id, r);
    }
    return vehicles.map((v) => ({ v, ...(by.get(v.id) ?? { trips: 0, fares: 0 }) })).sort((a, b) => a.fares - b.fares);
  }, [q.data, vehicles, sunday]);
  return (
    <Box title="Each car this week" icon={Car} padded={false} right={<span className="text-caption text-fg-muted">Fares since Sunday · goal {rwf(CAR_WEEK_GOAL)} a week</span>}>
      {q.isLoading ? <div className="h-32 skeleton rounded m-4" /> : (
        <ul className="divide-y divide-line-muted max-h-[340px] overflow-y-auto">
          {rows.map(({ v, trips, fares }) => {
            const pct = Math.round((fares / Math.max(1, goalSoFar)) * 100);
            return (
              <li key={v.id} className="grid grid-cols-[90px_1fr_auto] items-center gap-3 px-4 py-2 text-body">
                <EntityLink type="car" id={v.id} label={v.plate_number} className="font-mono" />
                <span className="h-2 rounded-full bg-inset overflow-hidden"><span className={`block h-full rounded-full ${pct >= 100 ? 'bg-success' : pct >= 60 ? 'bg-attention' : 'bg-danger'}`} style={{ width: `${Math.min(100, pct)}%` }} /></span>
                <span className="text-caption tabular-nums text-right whitespace-nowrap"><b>{rwf(fares)}</b> · {trips} trip{trips === 1 ? '' : 's'} · <span className={pct >= 100 ? 'text-success' : pct >= 60 ? 'text-attention' : 'text-danger'}>{pct}%</span></span>
              </li>
            );
          })}
          {!rows.length && <li className="px-4 py-6 text-center text-fg-muted">No car yet.</li>}
        </ul>
      )}
      <p className="px-4 py-2 border-t border-line-muted text-caption text-fg-muted">Weakest first. By today the goal is {rwf(goalSoFar)} a car ({daysIn} of 7 days).</p>
    </Box>
  );
}

export function ServiceDue({ vehicles }: { vehicles: { id: string; plate_number: string }[] }) {
  const q = useQuery({
    queryKey: ['fleet-service-due'], staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('newsletter_vehicle_reports').select('vehicle_id, current_mileage, remaining_mileage_to_service, updated_at').order('updated_at', { ascending: false }).limit(2000);
      if (error) throw new Error(error.message);
      const latest = new Map<string, Report>();
      for (const r of (data ?? []) as Report[]) if (!latest.has(r.vehicle_id) && (r.current_mileage != null || r.remaining_mileage_to_service != null)) latest.set(r.vehicle_id, r);
      return latest;
    },
  });
  const rows = vehicles.map((v) => ({ v, r: q.data?.get(v.id) ?? null }))
    .sort((a, b) => (a.r?.remaining_mileage_to_service ?? Infinity) - (b.r?.remaining_mileage_to_service ?? Infinity));
  const due = rows.filter((x) => x.r?.remaining_mileage_to_service != null && Number(x.r.remaining_mileage_to_service) <= 1000).length;
  const km = (n: number | null | undefined) => (n == null ? '—' : `${Math.round(Number(n)).toLocaleString('en-US')} km`);
  return (
    <Box title={`Servicing${due ? ` · ${due} due` : ''}`} icon={Wrench} padded={false} right={<span className="text-caption text-fg-muted">From the latest owner newsletter</span>}>
      {q.isLoading ? <div className="h-32 skeleton rounded m-4" /> : q.error || !q.data?.size ? (
        <p className="px-4 py-6 text-center text-body text-fg-muted">No mileage to show. Finance types each car's mileage and km to the next service in the owner newsletter; it shows here once Fleet may read it (dashboards migration 20261223090000).</p>
      ) : (
        <ul className="divide-y divide-line-muted max-h-[340px] overflow-y-auto">
          {rows.map(({ v, r }) => {
            const left = r?.remaining_mileage_to_service == null ? null : Number(r.remaining_mileage_to_service);
            return (
              <li key={v.id} className="flex flex-wrap items-center gap-2 px-4 py-2 text-body">
                <EntityLink type="car" id={v.id} label={v.plate_number} className="font-mono" />
                <span className="text-caption text-fg-muted">{km(r?.current_mileage)} on the clock{r ? ` · ${r.updated_at.slice(0, 10)}` : ''}</span>
                <span className="ml-auto">{left == null ? <Label>Not recorded</Label> : <Label tone={left <= 0 ? 'danger' : left <= 1000 ? 'attention' : 'success'}>{left <= 0 ? `Service overdue ${km(-left)}` : `Service in ${km(left)}`}</Label>}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Box>
  );
}
