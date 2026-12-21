import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, CalendarDays, Check, ChevronDown, FileSignature, Search, UserPlus, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { todayStr } from '../../lib/utils';
import { shiftDay } from '../../lib/fleet';
import Modal from '../../components/Modal';
import { rwf } from '../../ui/kit';
import {
  DAY_KIND_LABEL, DAY_KINDS, DayCell, DayKind, dayNum, dayShort, FIRST_RECOVERY_WEEK, rateOfDriver, RecoveryData, RecoveryWeek, sundayOf,
  WeekLine, weekLines, weekName, weekEnd, type DriverLite,
} from '../../lib/recovery';

// The week page's own tools: pick any week by month, click a day to record
// it, add any driver to a week, and keep a closed week's closing right after
// a change (Recovery records into past weeks; every change there is logged).

// ------------------------------------------------------------ picking a week

const monthKey = (d: string) => d.slice(0, 7);
const monthName = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
/** Every week (its Sunday) holding at least one day of the month. */
function weeksOfMonth(m: string): string[] {
  const first = `${m}-01`;
  const next = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 1)).toISOString().slice(0, 10);
  const out: string[] = [];
  for (let w = sundayOf(first); w < next; w = shiftDay(w, 7)) out.push(w);
  return out;
}

/** "Week of 6 – 12 Dec" with a drop-down: choose the month, then one of its weeks. */
export function WeekPicker({ week, weeks, onPick }: { week: string; weeks: RecoveryWeek[]; onPick: (w: string) => void }) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(monthKey(weekEnd(week) > todayStr() ? week : weekEnd(week)));
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  // From the first week's month to this month.
  const months = useMemo(() => {
    const out: string[] = [];
    for (let m = monthKey(FIRST_RECOVERY_WEEK); m <= monthKey(todayStr()); ) {
      out.push(m);
      const d = new Date(`${m}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); m = d.toISOString().slice(0, 7);
    }
    return out.reverse();
  }, []);
  const status = new Map(weeks.map((w) => [w.week_start, w.status]));
  return (
    <div className="relative" ref={ref}>
      <button className="btn-secondary" onClick={() => setOpen((x) => !x)} aria-expanded={open}><CalendarDays size={14} /> Choose a week <ChevronDown size={13} /></button>
      {open && (
        <div className="absolute right-0 z-30 mt-1 w-72 rounded-xl border border-line bg-surface p-3 shadow-lg space-y-2">
          <select className="input h-9" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month">
            {months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
          </select>
          <ul className="space-y-1">
            {weeksOfMonth(month).map((w) => {
              const st = status.get(w);
              const before = w < FIRST_RECOVERY_WEEK;
              const can = !!st;
              return (
                <li key={w}>
                  <button disabled={!can} onClick={() => { onPick(w); setOpen(false); }}
                    className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 h-9 text-body text-left ${w === week ? 'bg-accent-muted/50 font-semibold' : can ? 'hover:bg-hover' : 'text-fg-subtle cursor-default'}`}>
                    <span>{weekName(w)}</span>
                    <span className="text-caption text-fg-muted">{st === 'open' ? 'Open' : st === 'closed' ? 'Closed' : before ? 'Before Kivu Daily' : 'Not opened yet'}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="text-micro text-fg-subtle">A week runs Sunday to Saturday. Weeks start on 29 Nov 2026; a new week is opened from Open & close weeks.</p>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------ a closed week, worked out again

/** After a change in a closed week, save its closing again (same as when it was closed). */
export function useRefreshClosing(week: string, meta: RecoveryWeek, data: RecoveryData | undefined) {
  const dirty = useRef(false);
  const dataRef = useRef(data);
  dataRef.current = data;
  useEffect(() => {
    if (!dirty.current || !data || meta.status !== 'closed') return;
    dirty.current = false;
    const lines = weekLines(data);
    const collected = lines.reduce((s, l) => s + l.money.paid, 0);
    const owed = lines.reduce((s, l) => s + Math.max(l.money.closing, 0), 0);
    const rows = lines.map((l) => ({ driver_id: l.dw.driver_id, closing_balance: l.money.closing, closing: { expected: l.money.expected, paid: l.money.paid, days_paid: l.money.daysPaid, days_due: l.money.daysDue, carried: Number(l.dw.carried) } }));
    const summary = {
      collected, owed, drivers: lines.length, joined: lines.filter((l) => l.dw.joined_on).length, left: lines.filter((l) => l.dw.left_on && l.dw.left_on >= week).length,
      fines_unpaid: data.fines.filter((f) => f.left > 0).reduce((s, f) => s + f.left, 0), owner_payouts: data.ownerPayouts, margin: collected - data.ownerPayouts, refreshed: true,
      goal: Number(meta.goal ?? 0), goal_now: lines.reduce((s, l) => s + l.money.expected, 0), collected_old: lines.reduce((s, l) => s + l.money.paidBalance, 0),
    };
    // The company cars' bill for the week goes in too.
    supabase.rpc('recovery_company_week', { p_week: week }).then(({ data: co }) => {
      const full = { ...summary, company_goal: Number(meta.company_goal ?? 0), company_earned: ((co ?? []) as { earned: number }[]).reduce((s, c) => s + Number(c.earned), 0) };
      supabase.rpc('recovery_refresh_closing', { p_week: week, p_rows: rows, p_summary: full }).then(({ error }) => { if (error) window.alert(`The week's closing wasn't updated: ${error.message}`); });
    });
  }, [data, meta.status, meta.goal, meta.company_goal, week]);
  return () => { dirty.current = true; };
}

// ------------------------------------------------------------ clicking a day

/** One day of one driver: paid (the rate in one tap, or another amount), or why it wasn't. */
export function DayMenu({ line, cell, week, closed, onClose, onSaved }: { line: WeekLine; cell: DayCell; week: string; closed: boolean; onClose: () => void; onSaved: () => void }) {
  const rate = Number(line.dw.daily_rate);
  const [method, setMethod] = useState<'momo' | 'bank'>('momo');
  const [bank, setBank] = useState('');
  const [other, setOther] = useState('');
  const [why, setWhy] = useState<DayKind | null>(null);
  const [reason, setReason] = useState(cell.note?.reason ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const future = cell.day > todayStr();
  const paidThatDay = line.pays.filter((p) => p.paid_date === cell.day);

  const pay = async (amount: number) => {
    if (!(amount > 0)) return;
    if (method === 'bank' && !bank.trim()) { setErr('Which bank?'); return; }
    setBusy(true); setErr('');
    const { error } = await supabase.rpc('recovery_record_payment', { p_driver: line.dw.driver_id, p_day: cell.day, p_amount: amount, p_method: method, p_bank: method === 'bank' ? bank.trim() : null, p_covers: 'days' });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    onSaved();
  };
  const setDay = async (kind: DayKind | null, charged?: boolean) => {
    if (kind === 'other' && !reason.trim()) { setWhy('other'); setErr('Say what happened'); return; }
    setBusy(true); setErr('');
    const { error } = await supabase.rpc('recovery_set_day', { p_driver: line.dw.driver_id, p_day: cell.day, p_kind: kind, p_reason: kind ? reason.trim() : null, p_charged: kind ? charged ?? DAY_KINDS.find((x) => x.key === kind)!.charged : false });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    onSaved();
  };

  return (
    <Modal open onClose={onClose} maxWidth="max-w-md"
      title={`${line.name} · ${dayShort(cell.day)} ${dayNum(cell.day)}`}
      subtitle={`${line.dw.plate ?? 'No car'} · ${rwf(rate)} a day · week of ${weekName(week)}`}>
      <div className="space-y-4">
        {closed && <p className="rounded-lg border border-attention/40 bg-attention/5 px-3 py-2 text-caption">This week is closed. What you record is kept in the week's log, and its closing is worked out again.</p>}
        {(cell.note || paidThatDay.length > 0) && (
          <div className="rounded-lg bg-inset px-3 py-2 text-caption space-y-0.5">
            {paidThatDay.map((p) => <p key={p.id}>Paid {rwf(Number(p.amount))} by {p.payment_method === 'bank' ? p.bank_name ?? 'bank' : 'MoMo'}{p.status === 'pending' ? ' · waiting for Administration to confirm' : ''}</p>)}
            {cell.note && <p>{DAY_KIND_LABEL[cell.note.kind]}{cell.note.reason ? `: ${cell.note.reason}` : ''}{cell.note.charged ? ' (still owed)' : ' (not charged)'}</p>}
          </div>
        )}

        {!future && (
          <section className="space-y-2">
            <p className="text-caption font-semibold text-fg-muted">Paid</p>
            <div className="flex gap-1.5">
              {(['momo', 'bank'] as const).map((x) => <button key={x} onClick={() => setMethod(x)} className={`flex-1 rounded-lg border h-8 text-caption ${method === x ? 'border-accent bg-accent/10 font-semibold' : 'border-line hover:bg-hover'}`}>{x === 'momo' ? 'MoMo' : 'Bank'}</button>)}
            </div>
            {method === 'bank' && <input className="input h-9" placeholder="Which bank" value={bank} onChange={(e) => setBank(e.target.value)} />}
            {rate > 0 && <button className="btn-primary w-full h-11 justify-center text-[15px]" disabled={busy} onClick={() => pay(rate)}><Check size={16} /> Paid {rwf(rate)}</button>}
            <div className="flex gap-1.5">
              <input className="input h-9 flex-1 text-right tabular-nums" inputMode="numeric" placeholder="Another amount" value={other} onChange={(e) => setOther(e.target.value.replace(/\D/g, ''))} />
              <button className="btn-secondary" disabled={busy || !Number(other)} onClick={() => pay(Number(other))}><Banknote size={14} /> Record</button>
            </div>
            <p className="text-micro text-fg-subtle">A payment fills the week's unpaid days in order, from Sunday. Administration confirms it, like every payment.</p>
          </section>
        )}

        <section className="space-y-2">
          <p className="text-caption font-semibold text-fg-muted">{future ? 'Not working that day' : 'Not paid because'}</p>
          <div className="grid grid-cols-2 gap-1.5">
            {DAY_KINDS.map((x) => (
              <button key={x.key} disabled={busy} onClick={() => (x.key === 'other' ? setWhy('other') : setDay(x.key))}
                className={`rounded-lg border px-2.5 py-2 text-left text-caption ${cell.note?.kind === x.key || why === x.key ? 'border-accent bg-accent/10 font-semibold' : 'border-line hover:bg-hover'}`}>
                <span className="block">{x.label}</span>
                <span className="block text-micro text-fg-subtle font-normal">{x.charged ? 'still owed' : 'not charged'}</span>
              </button>
            ))}
          </div>
          {why === 'other' && (
            <div className="flex gap-1.5">
              <input className="input h-9 flex-1" autoFocus placeholder="What happened" value={reason} onChange={(e) => setReason(e.target.value)} />
              <button className="btn-secondary" disabled={busy || !reason.trim()} onClick={() => setDay('other')}>Save</button>
            </div>
          )}
          {cell.note && <button className="btn-ghost text-danger text-caption" disabled={busy} onClick={() => setDay(null)}>Remove the reason</button>}
        </section>
        {err && <p className="text-caption text-danger">{err}</p>}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------ adding anyone to a week

type Found = DriverLite & { license_number: string | null; license_expiry: string | null; shift: string | null; start_date: string | null };
interface Person { key: string; kind: 'driver' | 'application'; id: string; name: string; phone: string; note: string; driver?: Found }

// How a driver works and pays (table driver_models).
const MODELS = [
  { key: 'solo_car', label: 'Solo car', rate: 45000, whole: true },
  { key: 'one_shift', label: 'One shift', rate: 30000, whole: false },
  { key: 'both_shifts', label: 'Both shifts', rate: 60000, whole: true },
] as const;

/** Any driver ever in Kivu Daily, an application, or a new name: fill in what
 *  their file is missing, put them on a car, set the day they started, and
 *  add them to the week, in one go (Administration, 21 Dec 2026). */
export function AddToWeekModal({ week, data, closed, onClose, onSaved }: { week: string; data: RecoveryData; closed: boolean; onClose: () => void; onSaved: () => void }) {
  const qc = useQueryClient();
  const today = todayStr();
  const current = today >= week && today <= weekEnd(week);
  const people = useQuery({
    queryKey: ['recovery-everyone'],
    queryFn: async () => {
      const [ds, apps] = await Promise.all([
        supabase.from('drivers').select('id, full_name, phone, phone_alt, stage, contract_status, vehicle_id, model, rate_history, license_number, license_expiry, shift, start_date').order('full_name'),
        supabase.from('driver_applications').select('id, full_name, phone, status, submitted_at, driver_id').is('driver_id', null).order('submitted_at', { ascending: false }),
      ]);
      if (ds.error) throw ds.error;
      return { drivers: (ds.data ?? []) as Found[], apps: (apps.data ?? []) as { id: string; full_name: string; phone: string; status: string; submitted_at: string }[] };
    },
  });
  const inWeek = new Set(data.rows.map((r) => r.driver_id));
  const plateOf = (id: string | null) => data.cars.find((c) => c.id === id)?.plate_number ?? null;
  const all: Person[] = useMemo(() => [
    ...(people.data?.drivers ?? []).filter((d) => !inWeek.has(d.id)).map((d) => ({
      key: `d:${d.id}`, kind: 'driver' as const, id: d.id, name: d.full_name, phone: d.phone ?? '', driver: d,
      note: d.contract_status === 'ended' ? 'Contract ended' : d.vehicle_id ? `On ${plateOf(d.vehicle_id) ?? 'a car'}` : d.start_date ? 'No car' : 'Never started',
    })),
    ...(people.data?.apps ?? []).map((a) => ({ key: `a:${a.id}`, kind: 'application' as const, id: a.id, name: a.full_name, phone: a.phone ?? '', note: `Application · ${a.status}` })),
  ], [people.data, data.rows]);

  const [q, setQ] = useState('');
  const [pick, setPick] = useState<Person | 'new' | null>(null);
  const [newName, setNewName] = useState('');
  const [phone, setPhone] = useState('');
  const [licence, setLicence] = useState('');
  const [licenceExpiry, setLicenceExpiry] = useState('');
  const [carId, setCarId] = useState('');
  const [model, setModel] = useState<string>('solo_car');
  const [seat, setSeat] = useState<'day' | 'night' | ''>('');
  const [rate, setRate] = useState('45000');
  const [from, setFrom] = useState(week);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  // A driver made here (new name or application), kept so a retry doesn't make a second one.
  const [madeId, setMadeId] = useState<string | null>(null);
  const [added, setAdded] = useState<{ id: string; name: string; missing: string[] } | null>(null);
  const found = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return all.slice(0, 30);
    return all.filter((p) => p.name.toLowerCase().includes(s) || p.phone.replace(/\s/g, '').includes(s.replace(/\s/g, ''))).slice(0, 30);
  }, [q, all]);

  const d = pick && pick !== 'new' ? pick.driver : undefined;
  const ended = d?.contract_status === 'ended';
  // Never started: no start date yet (new names and applications too). Their model and start day are set here.
  const fresh = !d || !d.start_date;
  const hasCar = !!d?.vehicle_id && !ended;
  // Putting them on a car for good: they have none, and a car is chosen.
  const assigning = !hasCar && !ended && !!carId;
  const m = MODELS.find((x) => x.key === model) ?? MODELS[0];
  const oneShift = assigning && (fresh ? !m.whole : d?.model === 'one_shift');

  const choose = (p: Person) => {
    setPick(p); setErr(''); setMadeId(null); setSeat('');
    setPhone(''); setLicence(''); setLicenceExpiry('');
    const dr = p.driver;
    setCarId(dr && dr.contract_status !== 'ended' ? dr.vehicle_id ?? '' : '');
    const mk = dr?.model && MODELS.some((x) => x.key === dr.model) && dr.start_date ? dr.model : 'solo_car';
    setModel(mk);
    setRate(String(dr?.start_date ? rateOfDriver(dr) : MODELS.find((x) => x.key === mk)!.rate));
  };
  const pickModel = (k: string) => { setModel(k); setSeat(''); setRate(String(MODELS.find((x) => x.key === k)!.rate)); };

  // Seats on the chosen car: who already drives it.
  const onCar = (people.data?.drivers ?? []).filter((x) => x.vehicle_id === carId && x.contract_status !== 'ended' && x.id !== d?.id);
  const taken = (sh: 'day' | 'night') => onCar.find((x) => x.shift === sh || x.shift === 'full' || !x.shift) ?? null;
  const wholeBlocked = assigning && !oneShift && onCar.length > 0;
  const seatNow: 'day' | 'night' | '' = oneShift ? (seat || (!taken('day') ? 'day' : !taken('night') ? 'night' : '')) : '';

  const days = Array.from({ length: 7 }, (_, i) => shiftDay(week, i));
  // Starting or going on a car can't be in the future.
  const futureBlocked = (assigning || (fresh && !ended)) && from > today;
  // Only drivers with a car are in an open week (MD, 15 Dec 2026). Past, closed weeks can still be filled in.
  const needsCar = !closed && !!pick && (ended || !carId);
  // What their file is missing, asked here.
  const missingPhone = pick === 'new' || !(pick && pick.phone);
  const missingLicence = !d?.license_number;
  const missingExpiry = !d?.license_expiry;

  const save = async () => {
    if (!pick || needsCar || futureBlocked || wholeBlocked || (oneShift && !seatNow)) return;
    setBusy(true); setErr('');
    const fail = (m: string) => { setBusy(false); setErr(m); };
    let driverId = madeId ?? (pick !== 'new' && pick.kind === 'driver' ? pick.id : '');
    const name = pick === 'new' ? newName.trim() : pick.name;
    if (!driverId) {
      const r = await supabase.rpc('recovery_new_driver', pick === 'new' ? { p_name: newName.trim(), p_phone: phone.trim() || null, p_application: null } : { p_name: null, p_phone: null, p_application: pick.id });
      if (r.error) return fail(r.error.message);
      driverId = r.data as string;
      setMadeId(driverId);
    }
    if (!ended && (fresh || phone.trim() || licence.trim() || licenceExpiry)) {
      // Their missing details, and for someone who never started: how they work and the day they started.
      const r = await supabase.rpc('recovery_driver_details', {
        p_driver: driverId, p_phone: phone.trim() || null, p_phone_alt: null, p_licence: licence.trim() || null, p_licence_expiry: licenceExpiry || null,
        p_model: fresh ? model : null, p_start: fresh ? from : null,
      });
      if (r.error) return fail(r.error.message);
    }
    if (assigning) {
      const r = await supabase.rpc('put_driver_on_car', { p_driver: driverId, p_vehicle: carId, p_from: from, p_shift: seatNow || null });
      if (r.error) return fail(r.error.message);
    }
    const { error } = await supabase.rpc('recovery_add_to_week', { p_week: week, p_row: { driver_id: driverId, vehicle_id: carId || null, daily_rate: Number(rate), joined_on: from } });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    qc.invalidateQueries({ queryKey: ['recovery-everyone'] });
    qc.invalidateQueries({ queryKey: ['fleet-car-cards'] });
    onSaved();
    // This week: say what their file still needs (past weeks don't matter).
    if (current) {
      const { data: ag } = await supabase.from('driver_agreements').select('status').eq('driver_id', driverId).neq('status', 'replaced');
      const missing = [
        !(phone.trim() || (pick !== 'new' && pick.phone)) && 'phone',
        !(licence.trim() || d?.license_number) && 'licence number',
        !(ag ?? []).some((a: { status: string }) => a.status === 'signed') && ((ag ?? []).length ? 'the signed agreement' : 'an agreement (ID, address, emergency contact are filled in there)'),
      ].filter(Boolean) as string[];
      if (missing.length) { setAdded({ id: driverId, name, missing }); return; }
    }
    onClose();
  };

  if (added) {
    return (
      <Modal open onClose={onClose} title={`${added.name} is in the week`} subtitle="They drive this week, so their file should be complete." maxWidth="max-w-md">
        <div className="space-y-3">
          <p className="rounded-lg border border-attention/40 bg-attention/5 px-3 py-2 text-body"><b>Still missing:</b> {added.missing.join(', ')}.</p>
          <p className="text-caption text-fg-muted">Make their agreement: the form asks for everything missing, the PDF comes out signed and stamped, and you upload the copy they sign.</p>
          <div className="flex justify-end gap-2">
            <button className="btn-secondary" onClick={onClose}>Later</button>
            <Link className="btn-primary" to={`/fleet/driver-agreements?make=${added.id}`}><FileSignature size={14} /> Make the agreement</Link>
          </div>
        </div>
      </Modal>
    );
  }

  const label = 'text-caption text-fg-muted';
  return (
    <Modal open onClose={onClose} maxWidth="max-w-lg" title={`Add a driver to the week of ${weekName(week)}`}
      subtitle="Anyone who was ever in Kivu Daily: drivers, past drivers, applications. Not there? Write their name.">
      <div className="space-y-4">
        {closed && <p className="rounded-lg border border-attention/40 bg-attention/5 px-3 py-2 text-caption">This week is closed. Adding a driver is kept in the week's log, and its closing is worked out again.</p>}
        {!pick ? <>
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
            <input autoFocus className="input pl-8" placeholder="Search a name or phone" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="max-h-72 overflow-y-auto rounded-lg border border-line divide-y divide-line-muted">
            {people.isLoading && <p className="p-3 text-caption text-fg-subtle">Loading everyone…</p>}
            {found.map((p) => (
              <button key={p.key} onClick={() => choose(p)} className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-hover">
                <span className="flex-1 min-w-0"><span className="block truncate font-medium">{p.name}</span><span className="block text-caption text-fg-muted truncate">{p.note}{p.phone ? ` · ${p.phone}` : ''}</span></span>
              </button>
            ))}
            {q.trim().length >= 3 && (
              <button onClick={() => { setPick('new'); setNewName(q.trim()); setCarId(''); pickModel('solo_car'); setPhone(''); setLicence(''); setLicenceExpiry(''); setMadeId(null); }} className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-hover text-accent-fg">
                <UserPlus size={14} /> Not in Kivu Daily: add “{q.trim()}” as a new driver
              </button>
            )}
            {!people.isLoading && !found.length && q.trim().length < 3 && <p className="p-3 text-caption text-fg-subtle">Nobody matches.</p>}
          </div>
        </> : <>
          {/* Who */}
          <div className="flex items-center justify-between gap-2 rounded-lg bg-inset px-3 py-2">
            {pick === 'new'
              ? <label className="block flex-1"><span className={label}>Full name</span><input className="input h-9 mt-1" value={newName} onChange={(e) => setNewName(e.target.value)} /></label>
              : <div className="min-w-0"><p className="font-medium truncate">{pick.name}</p><p className="text-caption text-fg-muted">{pick.note}{pick.phone ? ` · ${pick.phone}` : ''}</p></div>}
            <button className="btn-ghost px-1.5 h-7 self-start" aria-label="Choose someone else" onClick={() => setPick(null)}><X size={14} /></button>
          </div>

          {ended ? (
            <div className="rounded-lg border border-attention/40 bg-attention/5 px-3 py-2 text-caption space-y-1.5">
              <p>{pick !== 'new' && pick.name}'s contract ended. To drive again they need a new contract (signed copy, start date, first payment): start it on their page, with the car. Then add them here.</p>
              {pick !== 'new' && <Link className="link font-medium" to={`/fleet/drivers/${pick.id}`}>Open {pick.name.split(' ')[0]}'s page</Link>}
            </div>
          ) : <>
            {/* What their file is missing */}
            {(missingPhone || missingLicence || missingExpiry) && (
              <fieldset className="space-y-2">
                <legend className="text-small font-semibold mb-1">Missing from their file <span className="font-normal text-fg-muted">· fill in what you know</span></legend>
                <div className="grid sm:grid-cols-3 gap-2">
                  {missingPhone && <label className="block"><span className={label}>Phone</span><input className="input h-9 mt-1" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="07…" /></label>}
                  {missingLicence && <label className="block"><span className={label}>Licence number</span><input className="input h-9 mt-1" value={licence} onChange={(e) => setLicence(e.target.value)} /></label>}
                  {missingExpiry && <label className="block"><span className={label}>Licence expires</span><input type="date" className="input h-9 mt-1" value={licenceExpiry} onChange={(e) => setLicenceExpiry(e.target.value)} /></label>}
                </div>
              </fieldset>
            )}

            {/* How they work: only for someone who never started */}
            {fresh && (
              <div>
                <p className="text-small font-semibold mb-1.5">How they work</p>
                <div className="grid grid-cols-3 gap-1.5">
                  {MODELS.map((x) => (
                    <button key={x.key} type="button" onClick={() => pickModel(x.key)} className={`rounded-lg border px-2 py-2 text-left ${model === x.key ? 'border-accent bg-accent/10' : 'border-line hover:bg-hover'}`}>
                      <span className="block text-body font-semibold">{x.label}</span><span className="block text-caption text-fg-muted tabular-nums">{rwf(x.rate)} a day</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* The car */}
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block"><span className={label}>{hasCar ? 'Car they drove' : 'Put them on a car'}</span>
                <select className="input h-9 mt-1" value={carId} onChange={(e) => { setCarId(e.target.value); setSeat(''); }}>
                  <option value="">{hasCar ? 'No car' : 'Choose a car…'}</option>
                  {data.cars.map((c) => <option key={c.id} value={c.id}>{c.plate_number}</option>)}
                </select></label>
              <label className="block"><span className={label}>What they pay a day</span>
                <input className="input h-9 mt-1 text-right tabular-nums" inputMode="numeric" value={rate} onChange={(e) => setRate(e.target.value.replace(/\D/g, ''))} /></label>
            </div>
            {hasCar && carId && carId !== d?.vehicle_id && <p className="text-caption text-fg-muted">For this week only: their car on the Cars page stays {plateOf(d!.vehicle_id)}.</p>}
            {assigning && !oneShift && !wholeBlocked && <p className="text-caption text-fg-muted">{plateOf(carId)} becomes their car from the first day below.</p>}
            {oneShift && (
              <div>
                <p className={`${label} mb-1`}>One shift on {plateOf(carId)}: which one?</p>
                <div className="flex gap-1.5">
                  {(['day', 'night'] as const).map((sh) => {
                    const t = taken(sh);
                    return (
                      <button key={sh} type="button" disabled={!!t} onClick={() => setSeat(sh)} title={t ? `Taken by ${t.full_name}` : undefined}
                        className={`rounded-lg border px-3 h-9 text-body ${seatNow === sh ? 'border-accent bg-accent/10 font-semibold' : 'border-line hover:bg-hover'} disabled:opacity-40 disabled:cursor-not-allowed`}>
                        {sh === 'day' ? 'Day shift' : 'Night shift'}{t ? ` · ${t.full_name.split(' ')[0]}` : ''}
                      </button>
                    );
                  })}
                </div>
                {!seatNow && <p className="text-caption text-danger mt-1">Both shifts on {plateOf(carId)} are taken: choose another car.</p>}
              </div>
            )}
            {wholeBlocked && <p className="rounded-lg border border-danger/40 bg-danger/5 px-3 py-2 text-caption">{onCar.map((x) => x.full_name).join(' and ')} already {onCar.length === 1 ? 'drives' : 'drive'} {plateOf(carId)}. Choose another car, or take them off it first in Fleet → Cars.</p>}
            {needsCar && !carId && <p className="text-caption text-fg-muted">Only drivers with a car are in this week: choose their car.</p>}

            {/* The first day */}
            <div>
              <span className={label}>{fresh ? 'The day they started driving' : 'First day in this week'}</span>
              <div className="mt-1 flex gap-1">
                {days.map((x) => <button key={x} onClick={() => setFrom(x)} className={`flex-1 rounded-lg border h-10 text-caption leading-tight ${from === x ? 'border-accent bg-accent/10 font-semibold' : 'border-line hover:bg-hover'}`}>{dayShort(x)}<br />{dayNum(x)}</button>)}
              </div>
              {futureBlocked && <p className="text-caption text-danger mt-1">That day hasn't come yet: pick today or a day before.</p>}
            </div>
            <p className="text-caption text-fg-muted">Then click each day in the week to record what they paid.</p>
          </>}
        </>}
        {err && <p className="text-caption text-danger">{err}</p>}
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!pick || busy || needsCar || futureBlocked || wholeBlocked || (oneShift && !seatNow) || !(Number(rate) >= 0) || rate === '' || (pick === 'new' && newName.trim().length < 3)} onClick={save}>
            <UserPlus size={14} /> {busy ? 'Adding…' : assigning ? 'Put on the car and add to the week' : 'Add to the week'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
