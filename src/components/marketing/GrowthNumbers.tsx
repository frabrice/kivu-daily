import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Building2, MapPin, Users } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { fetchAll } from '../../lib/fetchAll';
import { addDays, today } from '../../lib/performance';
import { phoneKey } from '../../lib/callTickets';
import { shortAddress } from '../../lib/trips';
import { Box, Label, rwf } from '../../ui/kit';

// Growth numbers for Marketing, Sales & BD (dashboard review, Dec 2026),
// counted from the trips already synced from the Kivu Ride app:
// - Riders: new riders this week (no trip in the 8 weeks before), riders who
//   came back, trips per rider, the top pickup areas and the busiest hours,
//   week by week, so a campaign shows whether it worked.
// - Companies: each company's trips and fares this month against last month
//   at the same day, so a company that is slowing down gets a call.

type T = { id: number; status: string; created_at: string; requested_at: string | null; rider_phone: string | null; pickup_address: string | null; total_fare: number | null };
const WEEKS = 8;
const kHour = (iso: string) => Number(new Date(iso).toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Africa/Kigali' })) % 24;
const area = (a: string | null) => (shortAddress(a) || '').split(',')[0].trim();

function useGrowthTrips() {
  return useQuery({
    queryKey: ['growth-trips', today()], staleTime: 15 * 60_000,
    queryFn: async () => {
      // Twice the weeks shown: a rider is "new" when they had no trip in the 8 weeks before.
      const from = new Date(Date.parse(`${addDays(today(), -(2 * WEEKS * 7))}T00:00:00+02:00`)).toISOString();
      const r = await fetchAll<T>(() => supabase.from('platform_trips').select('id, status, created_at, requested_at, rider_phone, pickup_address, total_fare').gte('created_at', from).order('id'));
      if (r.error) throw new Error(r.error.message);
      return r.data ?? [];
    },
  });
}

export function RiderGrowth() {
  const q = useGrowthTrips();
  const s = useMemo(() => {
    const t = today();
    const done = (q.data ?? []).filter((x) => x.status === 'completed' && phoneKey(x.rider_phone).length === 9);
    const weekStart = (i: number) => addDays(t, -(7 * i + 6)); // i = 0 this week (last 7 days)
    const dayOf = (x: T) => new Date(x.requested_at ?? x.created_at).toLocaleDateString('en-CA', { timeZone: 'Africa/Kigali' });
    const first = new Map<string, string>();
    for (const x of done) { const k = phoneKey(x.rider_phone), d = dayOf(x); if (!first.has(k) || d < first.get(k)!) first.set(k, d); }
    const weeks = Array.from({ length: WEEKS }, (_, i) => {
      const from = weekStart(i), to = addDays(from, 6);
      const ts = done.filter((x) => { const d = dayOf(x); return d >= from && d <= to; });
      const riders = new Set(ts.map((x) => phoneKey(x.rider_phone)));
      const fresh = [...riders].filter((k) => first.get(k)! >= from).length;
      return { from, to, trips: ts.length, riders: riders.size, fresh, back: riders.size - fresh };
    }).reverse();
    const last7 = done.filter((x) => dayOf(x) >= weekStart(0));
    const areas = new Map<string, number>();
    for (const x of last7) { const a = area(x.pickup_address); if (a) areas.set(a, (areas.get(a) ?? 0) + 1); }
    const hours = Array.from({ length: 24 }, (_, h) => last7.filter((x) => kHour(x.requested_at ?? x.created_at) === h).length);
    return { weeks, areas: [...areas.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6), hours };
  }, [q.data]);
  if (q.isLoading) return <div className="h-48 skeleton rounded-card" />;
  if (q.error) return <Box title="Riders" icon={Users}><p className="text-small text-danger">Could not read the trips.</p></Box>;
  const now = s.weeks[s.weeks.length - 1], prev = s.weeks[s.weeks.length - 2];
  const maxW = Math.max(1, ...s.weeks.map((w) => w.riders));
  const maxH = Math.max(1, ...s.hours);
  const peak = s.hours.map((n, h) => ({ n, h })).sort((a, b) => b.n - a.n).slice(0, 3).filter((x) => x.n > 0);
  const delta = (a: number, b: number | undefined) => (b ? <span className={a >= b ? 'text-success' : 'text-danger'}>{a >= b ? '▲' : '▼'} {Math.abs(Math.round(((a - b) / b) * 100))}%</span> : null);
  return (
    <Box title="Riders · last 7 days" icon={Users} right={<span className="text-caption text-fg-muted">From completed trips</span>}>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        <div><p className="text-caption text-fg-muted">New riders</p><p className="text-h2 font-semibold tabular-nums">{now.fresh}</p><p className="text-caption">{delta(now.fresh, prev?.fresh)}</p></div>
        <div><p className="text-caption text-fg-muted">Came back</p><p className="text-h2 font-semibold tabular-nums">{now.back}</p><p className="text-caption">{delta(now.back, prev?.back)}</p></div>
        <div><p className="text-caption text-fg-muted">Trips per rider</p><p className="text-h2 font-semibold tabular-nums">{now.riders ? (now.trips / now.riders).toFixed(1) : '—'}</p><p className="text-caption text-fg-muted">{now.trips} trips</p></div>
        <div><p className="text-caption text-fg-muted">Busiest hours</p><p className="text-body font-semibold tabular-nums mt-1">{peak.length ? peak.map((x) => `${String(x.h).padStart(2, '0')}h`).join(' · ') : '—'}</p></div>
      </div>
      <p className="text-caption font-medium text-fg-muted mb-1">Riders each week (dark: new)</p>
      <div className="flex items-end gap-1.5 h-24 mb-1" role="img" aria-label="Riders each week, new and returning">
        {s.weeks.map((w) => (
          <div key={w.from} className="flex-1 flex flex-col justify-end h-full" title={`${w.from}: ${w.riders} riders, ${w.fresh} new`}>
            <div className="w-full rounded-t-[2px] bg-accent/30" style={{ height: `${(w.back / maxW) * 100}%` }} />
            <div className="w-full bg-accent" style={{ height: `${(w.fresh / maxW) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="flex justify-between text-micro text-fg-subtle mb-4"><span>{WEEKS} weeks ago</span><span>this week</span></div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <p className="text-caption font-medium text-fg-muted mb-1 flex items-center gap-1"><MapPin size={12} /> Top pickup areas</p>
          <ul className="space-y-1">{s.areas.map(([a, n]) => <li key={a} className="flex justify-between text-small"><span className="truncate">{a}</span><span className="tabular-nums text-fg-muted">{n}</span></li>)}</ul>
          {!s.areas.length && <p className="text-small text-fg-muted">No trips this week.</p>}
        </div>
        <div>
          <p className="text-caption font-medium text-fg-muted mb-1">Trips by hour</p>
          <div className="flex items-end gap-[2px] h-16">{s.hours.map((n, h) => <div key={h} className="flex-1 bg-accent/60 rounded-t-[1px]" style={{ height: `${(n / maxH) * 100}%` }} title={`${h}:00 · ${n}`} />)}</div>
          <div className="flex justify-between text-micro text-fg-subtle"><span>00</span><span>12</span><span>23</span></div>
        </div>
      </div>
    </Box>
  );
}

type CT = { trip_id: number; client_id: string; client: { name: string } | { name: string }[] | null; trip: { status: string; total_fare: number | null; requested_at: string | null; created_at: string } | { status: string; total_fare: number | null; requested_at: string | null; created_at: string }[] | null };
const one = <X,>(x: X | X[] | null): X | null => (Array.isArray(x) ? x[0] ?? null : x);

export function CompanyTrend() {
  const t = today(), ym = t.slice(0, 7);
  const prevStart = addDays(`${ym}-01`, -1).slice(0, 7) + '-01';
  const sameDayPrev = (() => { const d = Number(t.slice(8, 10)); const last = Number(addDays(`${ym}-01`, -1).slice(8, 10)); return `${prevStart.slice(0, 8)}${String(Math.min(d, last)).padStart(2, '0')}`; })();
  const q = useQuery({
    queryKey: ['growth-companies', ym], staleTime: 15 * 60_000,
    queryFn: async () => {
      const r = await fetchAll<CT>(() => supabase.from('business_client_trips').select('trip_id, client_id, client:business_clients(name), trip:platform_trips(status, total_fare, requested_at, created_at)').order('trip_id'));
      return r.data ?? [];
    },
  });
  const rows = useMemo(() => {
    const by = new Map<string, { name: string; now: number; prev: number; fNow: number; fPrev: number }>();
    for (const x of q.data ?? []) {
      const tr = one(x.trip); if (!tr || tr.status !== 'completed') continue;
      const d = new Date(tr.requested_at ?? tr.created_at).toLocaleDateString('en-CA', { timeZone: 'Africa/Kigali' });
      const r = by.get(x.client_id) ?? { name: one(x.client)?.name ?? 'Company', now: 0, prev: 0, fNow: 0, fPrev: 0 };
      if (d >= `${ym}-01`) { r.now++; r.fNow += Number(tr.total_fare ?? 0); } else if (d >= prevStart && d <= sameDayPrev) { r.prev++; r.fPrev += Number(tr.total_fare ?? 0); }
      by.set(x.client_id, r);
    }
    return [...by.values()].filter((r) => r.now || r.prev).sort((a, b) => (a.now - a.prev) - (b.now - b.prev));
  }, [q.data, ym, prevStart, sameDayPrev]);
  return (
    <Box title="Companies · this month against last" icon={Building2} padded={false} right={<Link to="/trips/companies" className="text-caption link">Companies</Link>}>
      {q.isLoading ? <div className="h-24 skeleton rounded m-4" /> : rows.length ? (
        <ul className="divide-y divide-line-muted">
          {rows.map((r) => {
            const down = r.now < r.prev;
            return (
              <li key={r.name} className="flex flex-wrap items-center gap-2 px-4 py-2 text-small">
                <span className="flex-1 min-w-[140px] font-medium truncate">{r.name}</span>
                <span className="tabular-nums">{r.now} trips · {rwf(r.fNow)}</span>
                <span className="text-caption text-fg-muted tabular-nums">last month by this day: {r.prev} · {rwf(r.fPrev)}</span>
                {down ? <Label tone="danger">Slowing down: call them</Label> : r.now > r.prev ? <Label tone="success">Growing</Label> : null}
              </li>
            );
          })}
        </ul>
      ) : <p className="px-4 py-6 text-center text-small text-fg-muted">No company trips in the last two months.</p>}
      <p className="px-4 py-2 border-t border-line-muted text-caption text-fg-subtle">Compared with last month up to the same day ({sameDayPrev}).</p>
    </Box>
  );
}
