import { useMemo, useState } from 'react';
import { AlertTriangle, Building2, RefreshCw, Search, SlidersHorizontal } from 'lucide-react';
import { AssignToCompanyModal } from '../../components/business/BusinessModals';
import DayRibbon, { longDay } from '../../components/trips/DayRibbon';
import TripPanel from '../../components/trips/TripPanel';
import TripRow from '../../components/trips/TripRow';
import TripsStage from '../../components/trips/TripsStage';
import { useBusinessData } from '../../lib/business';
import { kigaliToday } from '../../lib/kigali';
import { DISPATCH_LABEL, kigaliDayOf, kigaliTime, PAYMENT_LABEL, PlatformTrip, statusOf, useTrips } from '../../lib/trips';
import { byDay, inPeriod, outcomeOf, Outcome, Period, sumUp } from '../../lib/tripsMotion';
import { useAccess } from '../../os/access';
import { usePageTitle } from '../../os/workspace';
import { rwf, rwfShort } from '../../ui/kit';
import { Pager, usePaged } from '../../ui/Pager';

// Every KivuRide trip, copied from the platform every 2 minutes (MD, 26 Dec
// 2026: the city in motion). The night map plays the chosen days, the ribbon
// chooses them, the list under it is the same trips one by one.

const PERIODS: { v: Period; label: string }[] = [{ v: 'today', label: 'Today' }, { v: '7d', label: '7 days' }, { v: '30d', label: '30 days' }, { v: 'all', label: 'All time' }];
const ago = (iso: string | null) => {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const DOT: Record<Outcome, string> = { done: 'bg-[#5EEAC4]', cancelled: 'bg-[#FF9662]', live: 'bg-white' };

export default function TripsPage() {
  usePageTitle('Trips');
  const { trips, sync, loading, error, syncNow } = useTrips(null);
  const today = kigaliToday();
  const [period, setPeriod] = useState<Period>('30d');
  const [view, setView] = useState<Outcome | 'all'>('all');
  const [q, setQ] = useState('');
  const [more, setMore] = useState(false);
  const [vehicleType, setVehicleType] = useState('');
  const [payment, setPayment] = useState('');
  const [dispatch, setDispatch] = useState('');
  const [companyF, setCompanyF] = useState('');
  const [ours, setOurs] = useState(false);
  const [open, setOpen] = useState<PlatformTrip | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');
  // Trips done for a company (business clients): tag them from here.
  const access = useAccess();
  const canTag = access.in('finance', 'call_center') || access.duties.has('company_trips') || access.grants.has('business');
  const biz = useBusinessData();
  const companyOf = useMemo(() => new Map(biz.clientTrips.map((x) => [x.trip_id, biz.clients.find((c) => c.id === x.client_id)])), [biz.clientTrips, biz.clients]);
  const tagOf = useMemo(() => new Map(biz.clientTrips.map((x) => [x.trip_id, x])), [biz.clientTrips]);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [assigning, setAssigning] = useState<number[] | null>(null);

  // What the person looks for, over all days: the ribbon shows it too.
  const found = useMemo(() => {
    const n = q.trim().toLowerCase(), digits = n.replace(/\D/g, '');
    return trips.filter((t) => {
      if (ours && !t.kivu_driver_id && !t.kivu_vehicle_id) return false;
      if (vehicleType && t.vehicle_type !== vehicleType) return false;
      if (payment && t.payment_method !== payment) return false;
      if (dispatch && t.dispatch_method !== dispatch) return false;
      if (companyF === 'any' && !companyOf.has(t.id)) return false;
      if (companyF && companyF !== 'any' && companyOf.get(t.id)?.id !== companyF) return false;
      if (!n || String(t.id) === n.replace('#', '')) return true;
      const text = [t.rider_name, t.driver_name, t.vehicle_plate, t.pickup_address, t.destination_address].join(' ').toLowerCase();
      if (text.includes(n) || text.replace(/\s/g, '').includes(n.replace(/\s/g, ''))) return true;
      return digits.length >= 4 && [t.rider_phone, t.driver_phone].some((p) => (p ?? '').replace(/\D/g, '').includes(digits));
    });
  }, [trips, q, vehicleType, payment, dispatch, ours, companyF, companyOf]);
  const inTime = useMemo(() => found.filter((t) => inPeriod(t.created_at, period, today)), [found, period, today]);
  const shown = useMemo(() => {
    if (view === 'all') return inTime;
    const list = inTime.filter((t) => outcomeOf(t.status) === view);
    return view === 'live' ? [...list].sort((a, b) => statusOf(a.status).order - statusOf(b.status).order) : list;
  }, [inTime, view]);
  const sum = useMemo(() => sumUp(inTime), [inTime]);
  const days = useMemo(() => byDay(found, today, 60), [found, today]);
  // A trip the platform never closed is not "happening now" days later.
  const liveNow = useMemo(() => trips.filter((t) => outcomeOf(t.status) === 'live' && Date.now() - Date.parse(t.scheduled_pickup_time ?? t.created_at ?? '') < 86400_000), [trips]);
  const { rows, pager } = usePaged(shown, { key: 'trips', reset: `${view}|${q}|${vehicleType}|${payment}|${dispatch}|${ours}|${companyF}|${period}` });
  const groups = useMemo(() => {
    const m = new Map<string, PlatformTrip[]>();
    for (const t of rows) { const d = kigaliDayOf(t.created_at); m.set(d, [...(m.get(d) ?? []), t]); }
    return [...m];
  }, [rows]);
  const wholeDay = useMemo(() => {
    const m = new Map<string, { n: number; fares: number }>();
    for (const t of shown) { const d = kigaliDayOf(t.created_at), x = m.get(d) ?? { n: 0, fares: 0 }; x.n++; if (t.status === 'completed') x.fares += Number(t.total_fare ?? 0); m.set(d, x); }
    return m;
  }, [shown]);

  const runSync = async () => {
    setSyncing(true); setSyncMsg('');
    const err = await syncNow();
    setSyncing(false); setSyncMsg(err ? `It did not update: ${err}` : 'Up to date.');
  };
  if (loading) return <div className="space-y-6" aria-label="Loading"><div className="h-[72vh] rounded-[24px] bg-[#0A101A] animate-pulse" /><div className="h-28 skeleton rounded-card" /></div>;

  const day = period.startsWith('day:') ? period.slice(4) : null;
  const when = day ? longDay(day) : period === 'today' ? 'Today' : period === '7d' ? 'In the last 7 days' : period === '30d' ? 'In the last 30 days' : `Since ${trips.length ? kigaliTime(trips[trips.length - 1].created_at).split(',')[0] : 'the start'}`;
  const types = [...new Set(trips.map((t) => t.vehicle_type).filter(Boolean))] as string[];
  const methods = [...new Set(trips.map((t) => t.dispatch_method).filter(Boolean))] as string[];
  const narrowed = [vehicleType, payment, dispatch, companyF].filter(Boolean).length + (ours ? 1 : 0);
  const clear = () => { setVehicleType(''); setPayment(''); setDispatch(''); setCompanyF(''); setOurs(false); setQ(''); setView('all'); };
  const facts: { value: string; label: string }[] = [
    { value: rwf(sum.fares), label: 'in fares, finished trips' },
    { value: sum.finishedShare === null ? '—' : `${sum.finishedShare}%`, label: 'of trips were finished' },
    { value: sum.average === null ? '—' : rwf(sum.average), label: 'for an average trip' },
    { value: `${Math.round(sum.km).toLocaleString('en-US')} km`, label: 'driven with riders' },
    { value: sum.wait === null ? '—' : sum.wait < 120 ? `${Math.round(sum.wait)} s` : `${Math.round(sum.wait / 60)} min`, label: 'typical wait for a driver, in the app' },
  ];
  const chip = (v: Outcome | 'all', label: string, n: number) => (
    <button key={v} type="button" onClick={() => setView(v)} aria-pressed={view === v}
      className={`pointer-events-auto inline-flex h-10 items-center gap-2 rounded-full px-4 text-[14px] font-medium transition-colors ${view === v ? 'bg-white text-[#0A101A]' : 'bg-white/10 text-white hover:bg-white/20'}`}>
      {v !== 'all' && <span className={`h-2 w-2 rounded-full ${DOT[v]} ${view === v && v === 'live' ? '!bg-[#0A101A]' : ''}`} />}{label}<span className="tabular-nums opacity-70">{n.toLocaleString('en-US')}</span>
    </button>
  );

  return (
    <div className="animate-fade-in space-y-12 pb-12">
      <TripsStage trips={shown}>
        <div className="flex max-w-[460px] flex-col gap-5">
          <div role="radiogroup" aria-label="Period" className="pointer-events-auto flex w-fit gap-1 rounded-full bg-white/10 p-1">
            {PERIODS.map((p) => <button key={p.v} type="button" role="radio" aria-checked={period === p.v} onClick={() => setPeriod(p.v)} className={`h-9 whitespace-nowrap rounded-full px-2.5 text-[13px] font-medium sm:px-3.5 sm:text-[14px] ${period === p.v ? 'bg-white text-[#0A101A]' : 'text-white hover:bg-white/10'}`}>{p.label}</button>)}
          </div>
          <div>
            <h1 className="sr-only">Trips</h1>
            <p className="text-[16px] text-[#A9B8CB]">{when}</p>
            <p className="mt-1 text-[clamp(56px,9vw,104px)] font-semibold leading-[0.95] tracking-[-0.05em] tabular-nums">{shown.length.toLocaleString('en-US')}</p>
            <p className="mt-2 text-[20px] leading-snug md:text-[24px]">{view === 'done' ? 'finished trips' : view === 'cancelled' ? 'cancelled trips' : view === 'live' ? 'trips not finished yet' : 'trips'}{view !== 'cancelled' && view !== 'live' && sum.fares > 0 && <span className="text-[#A9B8CB]">, worth {rwfShort(sum.fares)} RWF</span>}</p>
          </div>
          <div className="flex flex-wrap gap-2 md:w-[520px]">{chip('all', 'All', sum.all)}{chip('done', 'Finished', sum.done)}{chip('cancelled', 'Cancelled', sum.cancelled)}{chip('live', 'Open', sum.live)}</div>
          {liveNow.length > 0 && (
            <ul className="pointer-events-auto hidden max-w-[380px] space-y-1 lg:block" aria-label="Happening now">
              {liveNow.slice(0, 3).map((t) => (
                <li key={t.id}><button type="button" onClick={() => setOpen(t)} className="flex w-full items-center gap-3 rounded-[12px] px-2 py-2 text-left hover:bg-white/10">
                  <span className="relative flex h-2.5 w-2.5 shrink-0"><span className="absolute inset-0 animate-ping rounded-full bg-white/60" /><span className="relative h-2.5 w-2.5 rounded-full bg-white" /></span>
                  <span className="min-w-0"><span className="block truncate text-[14px] font-medium">{statusOf(t.status).label}</span><span className="block truncate text-[13px] text-[#A9B8CB]">{t.driver_name ?? t.rider_name ?? 'A rider'}, since {kigaliTime(t.created_at, kigaliDayOf(t.created_at) !== today)}</span></span>
                </button></li>
              ))}
            </ul>
          )}
        </div>
      </TripsStage>

      <div className="-mt-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[13px] text-fg-muted">
        <p>A line joins where a trip began and where it was going. It is not the road the car took.</p>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {sync?.last_error ? <span className="flex items-center gap-1 text-danger"><AlertTriangle size={13} /> The last update failed: {sync.last_error.slice(0, 120)}</span> : <span>Updated {ago(sync?.last_ok_at ?? null)}</span>}
          {syncMsg && <span role="status" className={syncMsg.startsWith('It did not') ? 'text-danger' : 'text-success'}>{syncMsg}</span>}
          <button type="button" onClick={() => void runSync()} disabled={syncing} className="btn-secondary"><RefreshCw size={14} className={syncing ? 'animate-spin' : ''} /> {syncing ? 'Updating' : 'Update now'}</button>
        </p>
      </div>
      {error && <p role="alert" className="rounded-md bg-danger-muted px-3 py-2 text-danger">{error}</p>}

      <dl className="grid grid-cols-2 gap-x-8 gap-y-8 md:grid-cols-3 xl:grid-cols-5">
        {facts.map((f) => <div key={f.label} className="flex flex-col-reverse justify-end"><dt className="mt-1 text-[14px] text-fg-muted">{f.label}</dt><dd className="text-[26px] font-semibold leading-tight tracking-[-0.03em] tabular-nums md:text-[30px]">{f.value}</dd></div>)}
      </dl>

      <DayRibbon days={days} chosen={day} onChoose={(d) => setPeriod(d ? `day:${d}` : '30d')} />

      <section>
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <h2 className="mr-auto text-[20px] font-semibold leading-snug">Trip by trip</h2>
          <label className="relative block w-full sm:w-80">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-fg-subtle" />
            <input value={q} onChange={(e) => setQ(e.target.value)} className="input h-10 !pl-9" placeholder="Rider, driver, phone, plate or place" aria-label="Search trips" />
          </label>
          <button type="button" onClick={() => setMore((x) => !x)} aria-expanded={more} className="btn-secondary !h-10"><SlidersHorizontal size={15} /> Filters{narrowed > 0 && <span className="counter">{narrowed}</span>}</button>
        </div>
        {more && (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-[14px] bg-inset p-3">
            <select value={vehicleType} onChange={(e) => setVehicleType(e.target.value)} className="input !w-auto" aria-label="Car type"><option value="">All car types</option>{types.map((x) => <option key={x} value={x}>{x[0].toUpperCase() + x.slice(1)}</option>)}</select>
            <select value={payment} onChange={(e) => setPayment(e.target.value)} className="input !w-auto" aria-label="Payment"><option value="">All payments</option>{Object.entries(PAYMENT_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <select value={dispatch} onChange={(e) => setDispatch(e.target.value)} className="input !w-auto" aria-label="How it was booked"><option value="">Booked any way</option>{methods.map((x) => <option key={x} value={x}>{DISPATCH_LABEL[x] ?? x}</option>)}</select>
            {biz.clients.length > 0 && <select value={companyF} onChange={(e) => setCompanyF(e.target.value)} className="input !w-auto" aria-label="Company"><option value="">Any rider</option><option value="any">Company trips</option>{biz.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
            <label className="flex cursor-pointer items-center gap-2 px-2 text-body"><input type="checkbox" checked={ours} onChange={(e) => setOurs(e.target.checked)} /> Our cars and drivers only</label>
            {(narrowed > 0 || q) && <button type="button" onClick={clear} className="btn-ghost">Clear all</button>}
          </div>
        )}
        {canTag && picked.size > 0 && (
          <div className="sticky top-14 z-20 mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-accent/40 bg-surface-3 px-3 py-2 shadow-overlay">
            <span className="text-body font-medium">{picked.size} trip{picked.size === 1 ? '' : 's'} selected</span>
            <button type="button" onClick={() => setAssigning([...picked])} className="btn-primary"><Building2 size={14} /> Add to company</button>
            <button type="button" onClick={() => setPicked(new Set())} className="btn-ghost">Clear</button>
          </div>
        )}
        {groups.map(([d, list]) => (
          <div key={d} className="mt-6 first:mt-2">
            <h3 className="flex items-baseline justify-between gap-4 border-b border-line px-3 pb-2 md:px-4"><span className="font-semibold">{d === today ? 'Today' : longDay(d)}</span><span className="text-[13px] tabular-nums text-fg-muted">{wholeDay.get(d)?.n} trip{wholeDay.get(d)?.n === 1 ? '' : 's'}{wholeDay.get(d)?.fares ? `, ${rwf(wholeDay.get(d)!.fares)}` : ''}</span></h3>
            <ul>{list.map((t) => {
              const c = companyOf.get(t.id), tag = tagOf.get(t.id);
              return <TripRow key={t.id} trip={t} onOpen={() => setOpen(t)} company={c ? { name: c.name, waiting: tag?.status === 'pending', by: biz.nameOf(tag?.added_by) } : null}
                pick={canTag ? { on: picked.has(t.id), can: !c && t.status !== 'cancelled', toggle: () => setPicked((s) => { const x = new Set(s); if (x.has(t.id)) x.delete(t.id); else x.add(t.id); return x; }) } : null} />;
            })}</ul>
          </div>
        ))}
        {shown.length ? <Pager pager={pager} noun="trips" className="mt-3" /> : (
          <div className="py-16 text-center"><p className="text-[18px] font-semibold">{trips.length ? 'No trip here' : 'No trips yet'}</p><p className="mt-1 text-fg-muted">{trips.length ? 'Try other days, or clear the search and filters.' : 'They arrive from the app every 2 minutes.'}</p>{trips.length > 0 && <button type="button" onClick={() => { clear(); setPeriod('30d'); }} className="btn-secondary mt-4">Show the last 30 days</button>}</div>
        )}
      </section>

      {open && <TripPanel trip={trips.find((t) => t.id === open.id) ?? open} company={companyOf.get(open.id) ?? null} tag={tagOf.get(open.id) ?? null} nameOf={biz.nameOf} canTag={canTag && open.status !== 'cancelled'} onAssign={() => setAssigning([open.id])} onClose={() => setOpen(null)} />}
      {assigning && <AssignToCompanyModal tripIds={assigning} clients={biz.clients} canBill={access.in('finance')} onClose={() => setAssigning(null)} onSaved={() => { setPicked(new Set()); biz.reload(); }} />}
    </div>
  );
}
