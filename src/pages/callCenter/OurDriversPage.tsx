import { ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { Car, CarFront, Phone, RefreshCw, Route, Search, Users, Wallet, Wifi, WifiOff } from 'lucide-react';
import { sundayOf, useRecoveryWeek, weekLines } from '../../lib/recovery';
import { todayStr } from '../../lib/utils';
import { rwf } from '../../ui/kit';
import { EntityLink } from '../../os/EntityLink';
import { supabase } from '../../lib/supabase';
import { APP_STATUS, DriverState, LogEntry, kigaliDay, onlineMinutes } from '../../lib/onShift';
import { Trip, loadActivity } from '../../lib/driverPerformance';
import { formatDateLabelSafe } from '../../lib/fleet';
import { kFormat } from '../../lib/kigali';
import { DriverAvatar } from '../../components/fleet/driverUi';
import { usePageTitle } from '../../os/workspace';
import { EmptyState, Label, PageHeader } from '../../ui/kit';

// Our drivers: every driver under management who has a car (MD, 15 Dec 2026),
// for the Call Center. The car, when they started, whether they are online in
// the Kivu Ride app and for how long today, and today's trips. The list comes
// from call_center_our_drivers(). Since 18 Dec 2026 the Call Center also SEES
// driver payments (driver_money_viewer()), read-only, so a driver calling to
// check "did you get my payment?" gets an answer: what they owe now, what they
// paid this week, their next payment date and unpaid fines, from this week's
// Recovery sheet. Recording a payment stays with Recovery.
// There are no shifts: every driver has the car alone.

type OurDriver = {
  id: string; name: string; phone: string | null; phone_alt: string | null; gender: string | null; started: string | null;
  plate: string; make: string | null; model: string | null; color: string | null; year: number | null;
  on_hold: boolean; not_cleared: boolean; app_ids: number[];
};
type NonInsider = { id: string; full_name: string; phone: string | null; car: { plate_number: string | null; make: string | null; model: string | null; color: string | null } | null };
type Filter = 'all' | 'online' | 'offline' | 'hold' | 'not_cleared';

const clock = (ms: number) => kFormat(ms, 'en-GB', { hour: '2-digit', minute: '2-digit' });
const dur = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)}h${min % 60 ? ` ${String(min % 60).padStart(2, '0')}` : ''}`);
const since = (iso: string | null, now: number) => (iso ? Math.max(0, Math.round((now - Date.parse(iso)) / 60000)) : null);
const carName = (d: { make: string | null; model: string | null; color: string | null; year?: number | null }) =>
  [d.make, d.model, d.year].filter(Boolean).join(' ') + (d.color ? ` · ${d.color.toLowerCase()}` : '');
function howLong(started: string | null, today: string) {
  if (!started) return '';
  const days = Math.round((Date.parse(today) - Date.parse(started)) / 86400000);
  if (days < 0) return 'starts soon';
  if (days < 1) return 'started today';
  if (days < 31) return `${days} day${days === 1 ? '' : 's'}`;
  const m = Math.floor(days / 30.4);
  return `${m} month${m === 1 ? '' : 's'}`;
}
const digits = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '');

export default function OurDriversPage() {
  usePageTitle('Our drivers');
  const [drivers, setDrivers] = useState<OurDriver[]>([]);
  const [states, setStates] = useState<DriverState[]>([]);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [others, setOthers] = useState<NonInsider[]>([]);
  // This week's money per driver (read-only).
  const recWeek = useRecoveryWeek(sundayOf(todayStr()));
  const money = useMemo(() => {
    const m = new Map<string, Money>();
    if (!recWeek.data) return m;
    for (const l of weekLines(recWeek.data)) m.set(l.dw.driver_id, { owes: l.money.owesNow, paid: l.money.paid, next: l.dw.next_payment_on ?? null, fines: l.fines.reduce((s, f) => s + f.left, 0) });
    // Drivers not in this week's sheet: only their unpaid fines.
    const inWeek = new Set(m.keys());
    for (const f of recWeek.data.fines) if (f.left > 0 && !inWeek.has(f.driver_id)) {
      const cur = m.get(f.driver_id) ?? { owes: null, paid: null, next: null, fines: 0 };
      m.set(f.driver_id, { ...cur, fines: cur.fines + f.left });
    }
    return m;
  }, [recWeek.data]);

  const load = useCallback(async () => {
    const [d, s] = await Promise.all([
      supabase.rpc('call_center_our_drivers'),
      supabase.from('platform_driver_status').select('platform_driver_id, kivu_driver_id, freelancer_id, is_online, driver_status, logged_in, last_seen_at, last_location_at, status_since, app_version, vehicle_plate').not('kivu_driver_id', 'is', null),
    ]);
    if (d.error) { setError(d.error.message); setLoading(false); return; }
    setError('');
    const list = (d.data as OurDriver[]) ?? [];
    setDrivers(list);
    setStates((s.data as DriverState[]) ?? []);
    const midnight = Date.parse(`${kigaliDay(Date.now())}T00:00:00+02:00`);
    const pids = [...new Set(list.flatMap((x) => x.app_ids))];
    const [lg, act] = await Promise.all([
      pids.length ? supabase.from('driver_online_log').select('platform_driver_id, is_online, at').in('platform_driver_id', pids).gte('at', new Date(midnight - 86400000).toISOString()).order('at').limit(5000) : Promise.resolve({ data: [] }),
      loadActivity(pids, midnight, Date.now() + 60_000).catch(() => ({ trips: [] as Trip[] })),
    ]);
    setLog((lg.data as LogEntry[]) ?? []);
    setTrips(act.trips.filter((t) => Date.parse(t.completed_at ?? t.created_at) >= midnight));
    setNow(Date.now());
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    const ch = supabase.channel(`our-drivers-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'platform_driver_status' }, () => load())
      .subscribe();
    const t = window.setInterval(() => setNow(Date.now()), 30000);
    return () => { supabase.removeChannel(ch); window.clearInterval(t); };
  }, [load]);

  // Non-Insider drivers that match the search, so one box finds anyone.
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setOthers([]); return; }
    let live = true;
    const t = window.setTimeout(async () => {
      const clean = term.replace(/[%,()*\\"']/g, ' ').trim();
      const ds = digits(clean);
      const cols = 'id, full_name, phone, car:platform_cars(plate_number, make, model, color)';
      const found = new Map<string, NonInsider>();
      const add = (rows: unknown) => ((rows as NonInsider[] | null) ?? []).forEach((r) => found.set(r.id, r));
      add((await supabase.from('platform_drivers').select(cols).ilike('full_name', `%${clean}%`).limit(8)).data);
      if (ds.length >= 4) add((await supabase.from('platform_drivers').select(cols).ilike('phone', `%${ds.slice(-9)}%`).limit(8)).data);
      const pc = await supabase.from('platform_cars').select('id').ilike('plate_number', `%${clean.replace(/\s/g, '%')}%`).limit(5);
      if (pc.data?.length) add((await supabase.from('platform_drivers').select(cols).in('car_id', pc.data.map((c) => c.id)).limit(8)).data);
      if (live) setOthers([...found.values()].slice(0, 8));
    }, 300);
    return () => { live = false; window.clearTimeout(t); };
  }, [q]);

  const today = kigaliDay(now);
  const midnight = Date.parse(`${today}T00:00:00+02:00`);
  const rows = useMemo(() => drivers.map((d) => {
    const mine = states.filter((s) => d.app_ids.includes(s.platform_driver_id));
    // A driver with two app accounts: the one that is online, else the latest seen.
    const s = mine.find((x) => x.is_online) ?? mine.sort((a, b) => Date.parse(b.last_seen_at ?? b.status_since) - Date.parse(a.last_seen_at ?? a.status_since))[0] ?? null;
    const onlineToday = Math.max(0, ...d.app_ids.map((pid) => onlineMinutes(pid, log, states.find((x) => x.platform_driver_id === pid)?.is_online ?? false, midnight, now)));
    const tripsToday = trips.filter((t) => d.app_ids.includes(t.platform_driver_id)).length;
    return { d, s, online: !!s?.is_online, onlineToday, tripsToday, sinceMin: s ? since(s.status_since, now) : null };
  }).sort((a, b) => Number(b.online) - Number(a.online) || a.d.name.localeCompare(b.d.name)), [drivers, states, log, trips, now, midnight]);

  const term = q.trim().toLowerCase();
  const tdigits = digits(term);
  const shown = rows.filter((x) => {
    if (filter === 'online' && !x.online) return false;
    if (filter === 'offline' && x.online) return false;
    if (filter === 'hold' && !x.d.on_hold) return false;
    if (filter === 'not_cleared' && !x.d.not_cleared) return false;
    if (!term) return true;
    const plate = x.d.plate.toLowerCase().replace(/\s/g, '');
    return x.d.name.toLowerCase().includes(term) || plate.includes(term.replace(/\s/g, ''))
      || (tdigits.length >= 4 && [x.d.phone, x.d.phone_alt].some((p) => digits(p).includes(tdigits.slice(-9))));
  });
  // A Non-Insider who is also one of ours (same phone) is shown once, as ours.
  const ourPhones = new Set(drivers.flatMap((d) => [d.phone, d.phone_alt]).map((p) => digits(p).slice(-9)).filter(Boolean));
  const otherRows = others.filter((o) => !ourPhones.has(digits(o.phone).slice(-9)));

  const onlineN = rows.filter((x) => x.online).length;
  const tripsN = rows.reduce((a, x) => a + x.tripsToday, 0);
  const holdN = rows.filter((x) => x.d.on_hold).length;
  const ncN = rows.filter((x) => x.d.not_cleared).length;
  const refresh = async () => { setBusy(true); await load(); setBusy(false); };

  if (loading) return <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-24 skeleton rounded-card" />)}</div>;
  const chips: { key: Filter; label: string; n: number }[] = [
    { key: 'all', label: 'All', n: rows.length },
    { key: 'online', label: 'Online', n: onlineN },
    { key: 'offline', label: 'Offline', n: rows.length - onlineN },
    ...(holdN ? [{ key: 'hold' as Filter, label: 'On hold', n: holdN }] : []),
    ...(ncN ? [{ key: 'not_cleared' as Filter, label: 'Not cleared to drive', n: ncN }] : []),
  ];
  return (
    <div className="animate-fade-in">
      <PageHeader icon={Users} title="Our drivers"
        subtitle="Insider drivers, on the cars we manage. Give trips to them first. Each one: the car, when they started, whether they are online in the Kivu Ride app now, and their payments this week (to see only: Recovery records them)."
        actions={<button onClick={refresh} disabled={busy} className="btn-secondary"><RefreshCw size={14} className={busy ? 'animate-spin' : ''} /> {busy ? 'Checking…' : 'Refresh'}</button>} />
      {error && <p className="mb-3 text-caption text-danger bg-danger-muted rounded-md px-3 py-2">{error}</p>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Tile label="Drivers with a car" value={rows.length} sub="Insider: our cars" icon={Car} />
        <Tile label="Online now" value={onlineN} sub={`${rows.length - onlineN} offline`} icon={Wifi} />
        <Tile label="Offline now" value={rows.length - onlineN} sub="Not in the app right now" icon={WifiOff} />
        <Tile label="Trips today" value={tripsN} sub="Completed, all our drivers" icon={Route} />
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <label className="relative flex-1 min-w-[220px]">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
          <input value={q} onChange={(e) => setQ(e.target.value)} className="input pl-8" placeholder="Search any driver: name, phone or plate" />
        </label>
        <div className="flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <button key={c.key} type="button" onClick={() => setFilter(c.key)}
              className={`label ${filter === c.key ? 'border-accent/50 bg-accent/10 text-accent-fg' : 'border-line text-fg-muted bg-surface-2 hover:bg-hover'}`}>
              {c.label} <span className="tabular-nums">{c.n}</span>
            </button>
          ))}
        </div>
      </div>

      {shown.length === 0 && !otherRows.length ? (
        <EmptyState icon={Users} title={term ? `No driver matches "${q.trim()}"` : 'No driver here'} body={term ? 'Try part of the name, the last digits of the phone, or the plate.' : undefined} />
      ) : (
        <div className="card divide-y divide-line-muted">
          {shown.map((x) => <Row key={x.d.id} x={x} today={today} money={money.get(x.d.id) ?? null} moneyReady={!!recWeek.data} />)}
        </div>
      )}

      {otherRows.length > 0 && (
        <div className="mt-5">
          <p className="text-caption font-medium text-fg-muted mb-2">Non-Insider drivers matching "{q.trim()}": on the Kivu Ride app with their own car, not one of our cars</p>
          <div className="card divide-y divide-line-muted">
            {otherRows.map((o) => (
              <div key={o.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                <DriverAvatar name={o.full_name} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-fg truncate">{o.full_name} <Label tone="info">Non-Insider</Label></p>
                  <p className="text-caption text-fg-muted truncate">{o.car?.plate_number ? <><b className="text-fg">{o.car.plate_number}</b> · {carName(o.car)}</> : 'No car recorded'}</p>
                </div>
                {o.phone && <a href={`tel:${o.phone}`} className="btn-ghost text-small"><Phone size={13} /> {o.phone}</a>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Tile({ label, value, sub, icon: Icon }: { label: string; value: ReactNode; sub: ReactNode; icon: typeof Wifi }) {
  return (
    <div className="card p-3.5 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <span className="text-caption font-medium text-fg-muted truncate">{label}</span>
        <Icon size={14} className="text-fg-subtle shrink-0" />
      </div>
      <p className="mt-2 text-h2 font-semibold leading-none tabular-nums text-fg">{value}</p>
      <p className="text-caption text-fg-muted mt-1.5 truncate">{sub}</p>
    </div>
  );
}

type Money = { owes: number | null; paid: number | null; next: string | null; fines: number };

// Read-only: what the driver owes now, paid this week, the next payment date and unpaid fines.
function MoneyCell({ m, ready }: { m: Money | null; ready: boolean }) {
  if (!ready) return <p className="text-caption text-fg-subtle">Payments loading…</p>;
  if (!m || m.owes == null) return <p className="text-caption text-fg-muted flex items-center gap-1.5"><Wallet size={13} className="text-fg-subtle" />Not in this week's payments{m?.fines ? ` · fines ${rwf(m.fines)}` : ''}</p>;
  return (
    <div className="text-small">
      <p className="flex items-center gap-1.5"><Wallet size={13} className="text-fg-subtle shrink-0" />
        {m.owes > 0 ? <span className="text-danger font-medium">Owes {rwf(m.owes)}</span> : m.owes < 0 ? <span className="text-success font-medium">Ahead {rwf(-m.owes)}</span> : <span className="text-success font-medium">Paid up</span>}
      </p>
      <p className="text-caption text-fg-muted mt-0.5">Paid this week {rwf(m.paid ?? 0)}{m.next ? ` · next ${formatDateLabelSafe(m.next)}` : ''}{m.fines ? <> · <span className="text-attention">fines {rwf(m.fines)}</span></> : ''}</p>
    </div>
  );
}

function Row({ x, today, money, moneyReady }: { x: { d: OurDriver; s: DriverState | null; online: boolean; onlineToday: number; tripsToday: number; sinceMin: number | null }; today: string; money: Money | null; moneyReady: boolean }) {
  const { d, s } = x;
  const state = !s ? { dot: 'bg-line-strong', text: 'Not found in the app' }
    : x.online ? { dot: 'bg-success', text: `${APP_STATUS[s.driver_status ?? 'online'] ?? 'Online'}${x.sinceMin != null ? ` · since ${clock(Date.parse(s.status_since))} (${dur(x.sinceMin)})` : ''}` }
    : { dot: 'bg-danger', text: `Offline${x.sinceMin != null ? ` · ${dur(x.sinceMin)}` : ''}` };
  return (
    <div className="grid gap-x-4 gap-y-1.5 px-3 py-3 lg:grid-cols-[minmax(200px,1.2fr)_minmax(190px,1.1fr)_minmax(190px,1fr)_minmax(180px,1fr)_auto] items-center">
      <div className="flex items-center gap-3 min-w-0">
        <DriverAvatar name={d.name} colourful />
        <div className="min-w-0">
          <p className="font-medium text-fg truncate"><EntityLink type="driver" id={d.id} label={d.name} /></p>
          <div className="flex flex-wrap gap-1 mt-0.5">
            <Label tone="accent">Insider</Label>
            {d.on_hold && <Label tone="attention">On hold</Label>}
            {d.not_cleared && <Label tone="danger" title="See what they owe beside. Recovery clears them.">Not cleared to drive</Label>}
          </div>
        </div>
      </div>
      <div className="min-w-0 text-small">
        <p className="flex items-center gap-1.5 truncate"><CarFront size={13} className="text-fg-subtle shrink-0" /><b>{d.plate}</b> <span className="text-fg-muted truncate">{carName(d)}</span></p>
        <p className="text-caption text-fg-muted mt-0.5">{d.started ? `Started ${formatDateLabelSafe(d.started)} · ${howLong(d.started, today)}` : 'Start date not recorded'}</p>
      </div>
      <div className="min-w-0 text-small">
        <p className="flex items-center gap-1.5"><span className={`w-2 h-2 rounded-full shrink-0 ${state.dot}`} aria-hidden />{state.text}</p>
        <p className="text-caption text-fg-muted mt-0.5">{s ? `Online today ${dur(x.onlineToday)} · ${x.tripsToday} trip${x.tripsToday === 1 ? '' : 's'} today` : 'Ask Fleet to link their app account'}</p>
      </div>
      <div className="min-w-0"><MoneyCell m={money} ready={moneyReady} /></div>
      <div className="flex flex-wrap gap-1.5 lg:justify-end">
        {d.phone && <a href={`tel:${d.phone}`} className="btn-ghost text-small whitespace-nowrap"><Phone size={13} /> {d.phone}</a>}
        {d.phone_alt && <a href={`tel:${d.phone_alt}`} className="btn-ghost text-small whitespace-nowrap"><Phone size={13} /> {d.phone_alt}</a>}
      </div>
    </div>
  );
}
