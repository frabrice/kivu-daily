import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, CalendarCheck, CalendarPlus, Car, Gavel, Lock, Plus, Target, TrendingDown, TrendingUp, Unlock, UserMinus, UserPlus } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useAccess } from '../../os/access';
import { todayStr } from '../../lib/utils';
import { shiftDay } from '../../lib/fleet';
import { Box, EmptyState, Label, PageHeader, rwf, StatCard, StatGrid } from '../../ui/kit';
import Modal from '../../components/Modal';
import DateInput from '../../components/DateInput';
import {
  CarLite, DriverLite, DriverWeek, FIRST_WEEK, k, matchDriver, rateOfDriver, RecoveryWeek, SHEET_BALANCES, sundayOf, useCompanyWeek, useRecoveryWeek, useRecoveryWeeks,
  weekEnd, weekLines, weekName, WeekLine, WeekSummary, CompanyWeek,
} from '../../lib/recovery';

// Recovery → Open & close weeks. Opening confirms every driver of the week
// (car, daily rate, balance carried in); closing on Saturday shows what each
// owes, who started and who stopped during the week, and the fines still
// unpaid, then carries the balances into the next week.

export default function RecoveryWeeksPage() {
  const [params] = useSearchParams();
  const { data: weeks = [], isLoading } = useRecoveryWeeks();
  const open = weeks.find((w) => w.status === 'open') ?? null;
  const latest = weeks[0] ?? null;
  const nextToOpen = latest ? shiftDay(latest.week_start, 7) : sundayOf(todayStr());
  const opening = params.get('open') && !open ? (latest ? nextToOpen : params.get('open')!) : null;

  if (isLoading) return <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-12 rounded-lg" />)}</div>;
  return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader icon={CalendarCheck} title="Open & close weeks"
        subtitle="A week runs Sunday to Saturday. Open it to confirm every driver, their car, daily rate and balance; close it on Saturday to carry what each owes into the next week." />

      {opening ? <OpenWeek week={opening} prevWeek={latest?.week_start ?? null} /> : open ? <CloseWeek meta={open} /> : (
        <div className="card p-6 flex flex-wrap items-center gap-4">
          <CalendarPlus size={24} className="text-fg-subtle" />
          <div className="flex-1 min-w-[200px]">
            <p className="font-semibold">No week is open</p>
            <p className="text-body text-fg-muted">Next: the week of {weekName(nextToOpen)}.</p>
          </div>
          <Link to={`/recovery/weeks?open=${nextToOpen}`} className="btn-primary"><CalendarPlus size={14} /> Open it</Link>
        </div>
      )}

      {weeks.length > 0 && <WeeksCompared weeks={weeks} />}
    </div>
  );
}

// ------------------------------------------------------------ opening

interface Draft {
  key: string;
  include: boolean;
  driver_id: string;
  name: string;
  sheetName?: string;
  /** Not driving, but still owes (or is owed): kept in the week so the balance is followed up. */
  stopped?: boolean;
  vehicle_id: string;
  plate: string;
  daily_rate: string;
  carried: string;
  carried_promise: string;
  carried_note: string;
  joined_on: string;
}

function useBasics() {
  return useQuery({
    queryKey: ['recovery-basics'],
    queryFn: async () => {
      const [d, v] = await Promise.all([
        supabase.from('drivers').select('id, full_name, phone, stage, contract_status, vehicle_id, model, rate_history').order('full_name'),
        supabase.from('vehicles').select('id, plate_number').order('plate_number'),
      ]);
      return { drivers: (d.data ?? []) as DriverLite[], cars: (v.data ?? []) as CarLite[] };
    },
  });
}

const plateKey = (p: string) => p.replace(/\s+/g, '').toUpperCase();

function OpenWeek({ week, prevWeek }: { week: string; prevWeek: string | null }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const { data: basics } = useBasics();
  const { data: prev } = useRecoveryWeek(prevWeek);
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [unmatched, setUnmatched] = useState<typeof SHEET_BALANCES>([]);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // The starting list: last week's drivers and balances, or the sheet for the first week.
  useEffect(() => {
    if (!basics || drafts || (prevWeek && !prev)) return;
    const carOf = (plate: string) => basics.cars.find((c) => plateKey(c.plate_number) === plateKey(plate));
    if (prev && prevWeek) {
      // Drivers who stopped are kept while they still owe (or are owed), so the balance isn't lost.
      setDrafts(prev.rows.filter((r) => !r.left_on || Number(r.closing_balance ?? 0) !== 0).map((r) => ({
        key: r.driver_id, include: true, stopped: !!r.left_on || !prev.drivers.get(r.driver_id)?.vehicle_id, driver_id: r.driver_id, name: prev.drivers.get(r.driver_id)?.full_name ?? 'Driver',
        vehicle_id: r.vehicle_id ?? '', plate: r.plate ?? '', daily_rate: String(Number(r.daily_rate)),
        carried: String(Number(r.closing_balance ?? 0)), carried_promise: '', carried_note: '', joined_on: '',
      })));
      return;
    }
    if (week === FIRST_WEEK) {
      const out: Draft[] = [];
      const miss: typeof SHEET_BALANCES = [];
      for (const s of SHEET_BALANCES) {
        const d = matchDriver(s.name, basics.drivers);
        if (!d || out.some((x) => x.driver_id === d.id)) { miss.push(s); continue; }
        const car = carOf(s.plate);
        out.push({ key: d.id, include: true, driver_id: d.id, name: d.full_name, sheetName: s.name, vehicle_id: car?.id ?? '', plate: car?.plate_number ?? s.plate,
          daily_rate: String(s.rate), carried: String(s.owes), carried_promise: '', carried_note: '', joined_on: '' });
      }
      setDrafts(out); setUnmatched(miss);
      return;
    }
    setDrafts(basics.drivers.filter((d) => d.vehicle_id && ['active', 'ready', 'flagged'].includes(d.stage) && d.contract_status !== 'ended').map((d) => {
      const car = basics.cars.find((c) => c.id === d.vehicle_id);
      return { key: d.id, include: true, driver_id: d.id, name: d.full_name, vehicle_id: d.vehicle_id ?? '', plate: car?.plate_number ?? '',
        daily_rate: String(rateOfDriver(d)), carried: '0', carried_promise: '', carried_note: '', joined_on: '' };
    }));
  }, [basics, prev, prevWeek, week, drafts]);

  const set = (key: string, patch: Partial<Draft>) => setDrafts((list) => list!.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  const chosen = (drafts ?? []).filter((d) => d.include);
  const carried = chosen.reduce((s, d) => s + Math.max(Number(d.carried) || 0, 0), 0);
  // The week's goal: each driving car's daily amount for every day it works this week.
  const daysIn = (d: Draft) => (d.joined_on && d.joined_on > week ? Math.max(7 - Math.round((Date.parse(d.joined_on) - Date.parse(week)) / 864e5), 0) : 7);
  const driving = chosen.filter((d) => !d.stopped);
  const perWeek = driving.reduce((s, d) => s + (Number(d.daily_rate) || 0) * daysIn(d), 0);
  const problems = chosen.filter((d) => !(Number(d.daily_rate) > 0));
  // The company cars (CEVR): expected at their average of the four weeks before; fixed when the week opens.
  const companyGoal = useQuery({
    queryKey: ['recovery-company-goal', week],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('recovery_company_goal_of', { p_week: week });
      if (error) throw error;
      const g = ((data ?? []) as { goal: number; cars: number }[])[0];
      return { goal: Number(g?.goal ?? 0), cars: Number(g?.cars ?? 0) };
    },
  }).data;

  const confirm = async () => {
    setSaving(true); setError('');
    const rows = chosen.map((d) => ({
      driver_id: d.driver_id, vehicle_id: d.vehicle_id || null, plate: d.plate || basics?.cars.find((c) => c.id === d.vehicle_id)?.plate_number || null,
      daily_rate: Number(d.daily_rate), carried: Number(d.carried) || 0, carried_promise: d.carried_promise || null, carried_note: d.carried_note || null, joined_on: d.joined_on || null,
      // Not driving: no day of this week is charged (the day before it is their last).
      left_on: d.stopped ? shiftDay(week, -1) : null, left_reason: d.stopped ? 'Not driving: balance followed up' : null,
    }));
    // The old sheet already counted Sunday 6 Dec.
    const days = week === FIRST_WEEK ? rows.map((r) => ({ driver_id: r.driver_id, day: FIRST_WEEK, kind: 'counted', reason: 'Counted in the sheet of 30 Nov – 6 Dec', charged: false })) : [];
    const { error } = await supabase.rpc('recovery_open_week', { p_week: week, p_rows: rows, p_days: days });
    setSaving(false);
    if (error) { setError(error.message); return; }
    qc.invalidateQueries();
    nav(`/recovery?week=${week}`);
  };

  if (!drafts || !basics) return <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-12 rounded-lg" />)}</div>;
  const left = basics.drivers.filter((d) => !drafts.some((x) => x.driver_id === d.id));

  return (
    <div className="space-y-4">
      <div className="card p-4 border-accent/40">
        <p className="text-h3 font-semibold">Open the week of {weekName(week)}</p>
        <p className="text-body text-fg-muted mt-0.5">
          {prevWeek ? `Balances come from the week of ${weekName(prevWeek)} as it closed.` : week === FIRST_WEEK ? 'Balances come from the sheet (week of 30 Nov – 6 Dec, actual closing balance). Sunday 6 Dec was counted in that sheet, so it is not charged again here.' : 'No week before this one: balances start at 0.'}
          {' '}Check each driver's car, daily rate and balance, untick anyone who isn't driving this week, and add anyone new.
        </p>
      </div>

      <StatGrid cols={4}>
        <StatCard label="Drivers this week" value={chosen.length} />
        <StatCard label="Carried in" value={rwf(carried)} tone={carried ? 'attention' : undefined} sub="Owed from before" />
        <StatCard label="Drivers' daily payments" value={rwf(perWeek)} sub={`${driving.length} cars × their daily amount, every day they work`} />
        <StatCard label="This week's goal" value={rwf(perWeek + (companyGoal?.goal ?? 0))}
          sub={companyGoal?.goal ? `With ${rwf(companyGoal.goal)} from the ${companyGoal.cars} company cars (their 4-week average)` : 'The drivers\' daily payments'} />
      </StatGrid>

      <Box padded={false} title="Drivers" right={<button className="btn-secondary" onClick={() => setAdding(true)}><UserPlus size={14} /> Add a driver</button>}>
        <div className="overflow-x-auto">
          <table className="w-full text-body">
            <thead>
              <tr className="text-left text-micro uppercase tracking-wide text-fg-subtle border-b border-line">
                <th className="w-10 px-4 py-2" />
                <th className="px-2 py-2 font-semibold">Driver</th>
                <th className="px-2 py-2 font-semibold">Car</th>
                <th className="px-2 py-2 font-semibold text-right">Daily rate</th>
                <th className="px-2 py-2 font-semibold text-right">Carried in</th>
                <th className="px-4 py-2 font-semibold">Promised by</th>
              </tr>
            </thead>
            <tbody>
              {drafts.map((d) => (
                <tr key={d.key} className={`border-b border-line last:border-0 ${d.include ? '' : 'opacity-50'}`}>
                  <td className="px-4 py-2"><input type="checkbox" checked={d.include} onChange={(e) => set(d.key, { include: e.target.checked })} aria-label={`${d.name} drives this week`} /></td>
                  <td className="px-2 py-2">
                    <p className="font-medium">{d.name}</p>
                    {d.sheetName && plateKey(d.sheetName) !== plateKey(d.name) && <p className="text-caption text-fg-subtle">Sheet: {d.sheetName}</p>}
                    {d.joined_on && <p className="text-caption text-success">Starts {d.joined_on}</p>}
                    {d.stopped && <p className="text-caption text-fg-muted">Not driving · balance followed up <button className="link" onClick={() => set(d.key, { stopped: false })}>Driving again</button></p>}
                  </td>
                  <td className="px-2 py-2">
                    <select className="input h-8 w-32" value={d.vehicle_id} onChange={(e) => set(d.key, { vehicle_id: e.target.value, plate: basics.cars.find((c) => c.id === e.target.value)?.plate_number ?? '' })}>
                      <option value="">{d.plate && !d.vehicle_id ? d.plate : 'No car'}</option>
                      {basics.cars.map((c) => <option key={c.id} value={c.id}>{c.plate_number}</option>)}
                    </select>
                  </td>
                  <td className="px-2 py-2 text-right"><input className="input h-8 w-24 text-right tabular-nums" inputMode="numeric" value={d.daily_rate} onChange={(e) => set(d.key, { daily_rate: e.target.value.replace(/[^\d]/g, '') })} /></td>
                  <td className="px-2 py-2 text-right"><input className={`input h-8 w-28 text-right tabular-nums ${Number(d.carried) > 0 ? 'text-danger' : Number(d.carried) < 0 ? 'text-success' : ''}`} inputMode="numeric" value={d.carried} onChange={(e) => set(d.key, { carried: e.target.value.replace(/[^\d-]/g, '') })} title="Owed from before; a minus is credit" /></td>
                  <td className="px-4 py-2">{Number(d.carried) > 0 ? <DateInput value={d.carried_promise} onChange={(v) => set(d.key, { carried_promise: v })} /> : <span className="text-fg-subtle">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Box>

      {unmatched.length > 0 && (
        <Box title="In the sheet, not in Kivu Daily yet" icon={UserPlus}>
          <p className="text-caption text-fg-muted mb-2">Register each one (or add them with “Add a driver” if they already exist under another name).</p>
          <ul className="divide-y divide-line">
            {unmatched.map((s) => (
              <li key={s.name} className="flex flex-wrap items-center gap-3 py-2">
                <span className="flex-1 min-w-[160px] font-medium">{s.name} <span className="text-caption text-fg-subtle">{s.plate || 'no plate'} · {k(s.rate)}/day · owes {rwf(s.owes)}</span></span>
                <RegisterButton sheet={s} cars={basics.cars} week={week} onDone={(row) => { setDrafts((l) => [...l!, row]); setUnmatched((u) => u.filter((x) => x !== s)); }} />
              </li>
            ))}
          </ul>
        </Box>
      )}

      {error && <p className="text-body text-danger">{error}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {problems.length > 0 && <span className="text-caption text-danger">{problems.length} without a daily rate</span>}
        <button className="btn-primary" disabled={saving || chosen.length === 0 || problems.length > 0} onClick={confirm}><CalendarPlus size={14} /> {saving ? 'Opening…' : `Confirm and open the week (${chosen.length} drivers)`}</button>
      </div>

      {adding && <AddDriverModal week={week} drivers={left} cars={basics.cars} onClose={() => setAdding(false)}
        onAdd={(row) => { setDrafts((l) => [...l!, row]); setAdding(false); }} />}
    </div>
  );
}

function RegisterButton({ sheet, cars, week, onDone }: { sheet: (typeof SHEET_BALANCES)[number]; cars: CarLite[]; week: string; onDone: (d: Draft) => void }) {
  const { profile } = useAuth();
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => {
    setBusy(true); setErr('');
    const { data, error } = await supabase.from('drivers').insert({ full_name: sheet.name, phone: phone.trim() || '—', stage: 'active', model: 'solo_car', start_date: week, created_by: profile?.id }).select('id').single();
    setBusy(false);
    if (error) { setErr(error.message); return; }
    const car = cars.find((c) => plateKey(c.plate_number) === plateKey(sheet.plate));
    onDone({ key: data.id, include: true, driver_id: data.id, name: sheet.name, vehicle_id: car?.id ?? '', plate: car?.plate_number ?? sheet.plate, daily_rate: String(sheet.rate), carried: String(sheet.owes), carried_promise: '', carried_note: '', joined_on: '' });
  };
  return (
    <span className="flex items-center gap-2">
      <input className="input h-8 w-36" placeholder="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
      <button className="btn-secondary" disabled={busy} onClick={go}><UserPlus size={14} /> Register</button>
      {err && <span className="text-caption text-danger">{err}</span>}
    </span>
  );
}

function AddDriverModal({ week, drivers, cars, onClose, onAdd }: { week: string; drivers: DriverLite[]; cars: CarLite[]; onClose: () => void; onAdd: (d: Draft) => void }) {
  const { profile } = useAuth();
  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [driverId, setDriverId] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [car, setCar] = useState('');
  const [rate, setRate] = useState('45000');
  const [joined, setJoined] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const sorted = useMemo(() => [...drivers].sort((a, b) => Number(b.stage !== 'inactive') - Number(a.stage !== 'inactive') || a.full_name.localeCompare(b.full_name)), [drivers]);

  const go = async () => {
    setBusy(true); setErr('');
    let id = driverId, full = drivers.find((d) => d.id === driverId)?.full_name ?? '';
    if (mode === 'new') {
      const { data, error } = await supabase.from('drivers').insert({ full_name: name.trim(), phone: phone.trim() || '—', stage: 'active', model: 'solo_car', start_date: joined || week, created_by: profile?.id }).select('id').single();
      if (error) { setErr(error.message); setBusy(false); return; }
      id = data.id; full = name.trim();
    }
    setBusy(false);
    onAdd({ key: id, include: true, driver_id: id, name: full, vehicle_id: car, plate: cars.find((c) => c.id === car)?.plate_number ?? '', daily_rate: rate, carried: '0', carried_promise: '', carried_note: '', joined_on: joined && joined > week ? joined : '' });
  };

  return (
    <Modal open onClose={onClose} title="Add a driver to the week">
      <div className="space-y-3">
        <div className="flex gap-1.5">
          <button onClick={() => setMode('existing')} className={`flex-1 rounded-lg border h-9 text-body ${mode === 'existing' ? 'border-accent bg-accent/10 font-semibold' : 'border-line'}`}>In Kivu Daily</button>
          <button onClick={() => setMode('new')} className={`flex-1 rounded-lg border h-9 text-body ${mode === 'new' ? 'border-accent bg-accent/10 font-semibold' : 'border-line'}`}>New driver</button>
        </div>
        {mode === 'existing' ? (
          <select className="input" value={driverId} onChange={(e) => { setDriverId(e.target.value); const d = drivers.find((x) => x.id === e.target.value); if (d) { setRate(String(rateOfDriver(d))); setCar(d.vehicle_id ?? ''); } }}>
            <option value="">Choose a driver…</option>
            {sorted.map((d) => <option key={d.id} value={d.id}>{d.full_name}{d.stage === 'inactive' ? ' (inactive)' : ''}</option>)}
          </select>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <input className="input" placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} />
            <input className="input" placeholder="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <select className="input" value={car} onChange={(e) => setCar(e.target.value)}>
            <option value="">Car…</option>
            {cars.map((c) => <option key={c.id} value={c.id}>{c.plate_number}</option>)}
          </select>
          <input className="input tabular-nums" inputMode="numeric" placeholder="Daily rate" value={rate} onChange={(e) => setRate(e.target.value.replace(/[^\d]/g, ''))} />
        </div>
        <label className="block space-y-1">
          <span className="text-caption text-fg-muted">Starts during the week? (leave empty if from Sunday)</span>
          <DateInput value={joined} onChange={setJoined} min={week} max={weekEnd(week)} />
        </label>
        {err && <p className="text-caption text-danger">{err}</p>}
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy || !(Number(rate) > 0) || (mode === 'existing' ? !driverId : !name.trim())} onClick={go}><Plus size={14} /> Add</button>
        </div>
      </div>
    </Modal>
  );
}

/** During an open week: add a driver who starts, or stop one. */
export function WeekDriverModal({ week, row, name, drivers, cars, onClose }: { week: string; row?: DriverWeek; name?: string; drivers: DriverLite[]; cars: CarLite[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [err, setErr] = useState('');
  const [leftOn, setLeftOn] = useState(row?.left_on ?? todayStr());
  const [reason, setReason] = useState(row?.left_reason ?? '');
  const save = async (r: Record<string, unknown>) => {
    const { error } = await supabase.rpc('recovery_save_driver_week', { p_week: week, p_row: r });
    if (error) { setErr(error.message); return; }
    qc.invalidateQueries({ queryKey: ['recovery-week', week] });
    onClose();
  };
  if (!row) {
    return <AddDriverModal week={week} drivers={drivers} cars={cars} onClose={onClose} onAdd={(d) => save({ driver_id: d.driver_id, vehicle_id: d.vehicle_id || null, plate: d.plate || null, daily_rate: Number(d.daily_rate), carried: 0, joined_on: d.joined_on || todayStr() })} />;
  }
  const base = { driver_id: row.driver_id, vehicle_id: row.vehicle_id, plate: row.plate, daily_rate: row.daily_rate, carried: row.carried, carried_promise: row.carried_promise, carried_note: row.carried_note, joined_on: row.joined_on };
  return (
    <Modal open onClose={onClose} title={`${name ?? 'Driver'} stopped driving`} subtitle="From the day after, their days are not charged.">
      <div className="space-y-3">
        <label className="block space-y-1"><span className="text-caption text-fg-muted">Last day they drove</span><DateInput value={leftOn} onChange={setLeftOn} min={week} max={weekEnd(week)} /></label>
        <input className="input" placeholder="Why (contract ended, car taken back…)" value={reason} onChange={(e) => setReason(e.target.value)} />
        <p className="text-caption text-fg-muted">To end their contract too, use End contract on the driver's page.</p>
        {err && <p className="text-caption text-danger">{err}</p>}
        <div className="flex justify-between gap-2">
          {row.left_on ? <button className="btn-ghost" onClick={() => save({ ...base, left_on: null, left_reason: null })}>They didn't stop</button> : <span />}
          <div className="flex gap-2">
            <button className="btn-secondary" onClick={onClose}>Cancel</button>
            <button className="btn-danger" disabled={!leftOn} onClick={() => save({ ...base, left_on: leftOn, left_reason: reason })}><UserMinus size={14} /> Stopped</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------ closing

function CloseWeek({ meta }: { meta: RecoveryWeek }) {
  const week = meta.week_start;
  const qc = useQueryClient();
  const access = useAccess();
  const { data, isLoading } = useRecoveryWeek(week);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lines = useMemo(() => (data ? weekLines(data) : []), [data]);
  const { data: companies } = useCompanyWeek(week);
  if (isLoading || !data) return <div className="skeleton h-40 rounded-card" />;

  const early = todayStr() < weekEnd(week);
  const collected = lines.reduce((s, l) => s + l.money.paid, 0);
  const owed = lines.reduce((s, l) => s + Math.max(l.money.closing, 0), 0);
  const joined = lines.filter((l) => l.dw.joined_on);
  // Stopped during this week (not those who weren't driving at all).
  const left = lines.filter((l) => l.dw.left_on && l.dw.left_on >= week);
  const fines = data.fines.filter((f) => f.left > 0);
  const margin = collected - data.ownerPayouts;
  const canReopenPrev = access.isMd;
  const companyEarned = (companies ?? []).reduce((a, c) => a + c.earned, 0);

  const close = async () => {
    setBusy(true); setError('');
    const rows = lines.map((l) => ({ driver_id: l.dw.driver_id, closing_balance: l.money.closing, closing: { expected: l.money.expected, paid: l.money.paid, days_paid: l.money.daysPaid, days_due: l.money.daysDue, carried: Number(l.dw.carried) } }));
    const summary = { collected, owed, drivers: lines.length, joined: joined.length, left: left.length, fines_unpaid: fines.reduce((s, f) => s + f.left, 0), owner_payouts: data.ownerPayouts, margin,
      goal: Number(meta.goal ?? 0), goal_now: lines.reduce((s, l) => s + l.money.expected, 0), collected_old: lines.reduce((s, l) => s + l.money.paidBalance, 0),
      company_goal: Number(meta.company_goal ?? 0), company_earned: companyEarned };
    const { error } = await supabase.rpc('recovery_close_week', { p_week: week, p_rows: rows, p_summary: summary, p_note: note.trim() || null });
    setBusy(false);
    if (error) { setError(error.message); return; }
    qc.invalidateQueries();
  };

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <p className="text-h3 font-semibold">Close the week of {weekName(week)}</p>
        <p className="text-body text-fg-muted mt-0.5">What each driver owes at the end of Saturday is carried into the next week.{early && ` The week can be closed from Saturday ${weekEnd(week)}.`}</p>
      </div>
      <GoalPanel meta={meta} lines={lines} companies={companies ?? []} />
      <StatGrid cols={4}>
        <StatCard label="Collected" value={rwf(collected)} />
        <StatCard label="Owed at the end" value={rwf(owed)} tone={owed ? 'danger' : 'success'} sub={`${lines.filter((l) => l.money.closing > 0).length} drivers`} />
        <StatCard label="Owners' payouts this week" value={rwf(data.ownerPayouts)} />
        <StatCard label="Collected − owners" value={rwf(margin)} tone={margin >= 0 ? 'success' : 'danger'} sub={margin >= 0 ? 'Profit on the cars this week' : 'Loss on the cars this week'} />
      </StatGrid>

      <div className="grid gap-4 md:grid-cols-2">
        <Box title={`New this week · ${joined.length}`} icon={UserPlus}>
          {joined.length === 0 ? <p className="text-caption text-fg-muted">Nobody started during the week.</p> : joined.map((l) => <p key={l.dw.id} className="text-body">{l.name} <span className="text-caption text-fg-subtle">from {l.dw.joined_on} · {l.dw.plate ?? ''}</span></p>)}
        </Box>
        <Box title={`Stopped this week · ${left.length}`} icon={UserMinus}>
          {left.length === 0 ? <p className="text-caption text-fg-muted">Nobody stopped during the week.</p> : left.map((l) => <p key={l.dw.id} className="text-body">{l.name} <span className="text-caption text-fg-subtle">last day {l.dw.left_on}{l.dw.left_reason ? ` · ${l.dw.left_reason}` : ''} · owes {rwf(Math.max(l.money.closing, 0))}</span></p>)}
        </Box>
      </div>

      <Box title={`Fines still not paid · ${fines.length}`} icon={Gavel}>
        {fines.length === 0 ? <p className="text-caption text-success">No fine is left unpaid.</p> : (
          <ul className="space-y-1">
            {fines.map((f) => <li key={f.id} className="flex items-center gap-2 text-body"><span className="flex-1">{data.drivers.get(f.driver_id)?.full_name ?? 'Driver'} · {f.reason ?? 'Fine'} <span className="text-caption text-fg-subtle">{f.fine_date}</span></span><span className="tabular-nums font-semibold text-danger">{rwf(f.left)}</span></li>)}
            <li className="text-caption text-danger pt-1">A fine must not cross into a new week: collect these before closing, or say below how they will be paid.</li>
          </ul>
        )}
      </Box>

      <Box title="Every driver at the end of the week" padded={false}>
        {lines.length === 0 ? <EmptyState title="No drivers" /> : (
          <table className="w-full text-body">
            <thead><tr className="text-micro uppercase tracking-wide text-fg-subtle border-b border-line">
              <th className="px-4 py-2 text-left font-semibold">Driver</th><th className="px-2 py-2 text-right font-semibold hidden sm:table-cell">Days paid</th>
              <th className="px-2 py-2 text-right font-semibold">Paid</th><th className="px-4 py-2 text-right font-semibold">Carried to next week</th>
            </tr></thead>
            <tbody>
              {[...lines].sort((a, b) => b.money.closing - a.money.closing).map((l) => (
                <tr key={l.dw.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-2"><p className="font-medium">{l.name}</p><p className="text-caption text-fg-muted">{l.dw.plate ?? 'No car'} · {k(Number(l.dw.daily_rate))}/day</p></td>
                  <td className="px-2 py-2 text-right tabular-nums hidden sm:table-cell">{l.money.daysPaid}/{l.money.daysDue}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{rwf(l.money.paid)}</td>
                  <td className="px-4 py-2 text-right">{l.money.closing > 0 ? <Label tone="danger">Owes {rwf(l.money.closing)}</Label> : l.money.closing < 0 ? <Label tone="success">Credit {rwf(-l.money.closing)}</Label> : <Label tone="success">Nothing</Label>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Box>

      <div className="card p-4 space-y-2">
        <textarea className="input min-h-[60px]" placeholder={fines.length ? 'How will the unpaid fines be collected? (needed to close)' : 'A note on the week (optional)'} value={note} onChange={(e) => setNote(e.target.value)} />
        {error && <p className="text-caption text-danger">{error}</p>}
        <div className="flex justify-end">
          <button className="btn-primary" disabled={busy || early || (fines.length > 0 && !note.trim())} onClick={close}><Lock size={14} /> {early ? 'Closes from Saturday' : busy ? 'Closing…' : 'Close the week'}</button>
        </div>
        {canReopenPrev && <p className="text-caption text-fg-subtle flex items-center gap-1"><Unlock size={12} /> A closed week can be reopened by Administration from its page.</p>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------ the week's goal

const pctOf = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

/** The goal set when the week opened, against what has come in: the drivers' daily payments and the company cars (CEVR). */
function GoalPanel({ meta, lines, companies }: { meta: RecoveryWeek; lines: WeekLine[]; companies: CompanyWeek[] }) {
  const week = meta.week_start;
  const today = todayStr();
  const goalNow = lines.reduce((s, l) => s + l.money.expected, 0);
  const driversGoal = Number(meta.goal ?? 0) || goalNow;
  const dueToDate = lines.reduce((s, l) => s + l.money.expectedToDate, 0);
  const collected = lines.reduce((s, l) => s + l.money.paid, 0);
  const old = lines.reduce((s, l) => s + l.money.paidBalance, 0);
  const companyGoal = Number(meta.company_goal ?? 0);
  const earned = companies.reduce((s, c) => s + c.earned, 0);
  const target = driversGoal + companyGoal;
  const got = collected + earned;
  const p = pctOf(got, target);
  const daysGone = Math.min(Math.max(Math.round((Date.parse(today) - Date.parse(week)) / 864e5), 0), 7);
  const ended = today > weekEnd(week);
  const cars = meta.goal_cars ?? lines.filter((l) => !l.dw.left_on || l.dw.left_on >= week).length;
  const part = (icon: React.ReactNode, title: string, sub: React.ReactNode, aim: number, have: number, haveSub: React.ReactNode) => {
    const q = pctOf(have, aim);
    return (
      <div className="rounded-lg bg-inset px-3 py-2.5 space-y-1.5">
        <div className="flex items-start gap-2">
          {icon}
          <div className="flex-1 min-w-0"><p className="font-semibold text-body">{title}</p><p className="text-caption text-fg-muted">{sub}</p></div>
          <span className={`text-caption font-semibold tabular-nums ${q >= 100 ? 'text-success' : 'text-fg-muted'}`}>{aim > 0 ? `${q}%` : ''}</span>
        </div>
        <div className="h-1.5 rounded-full bg-surface overflow-hidden"><div className={`h-full rounded-full ${q >= 100 ? 'bg-success' : 'bg-accent'}`} style={{ width: `${Math.min(q, 100)}%` }} /></div>
        <div className="flex justify-between gap-3 text-caption tabular-nums"><span className="text-fg-muted">Expected {rwf(aim)}</span><span className="font-semibold">Got {rwf(have)}</span></div>
        <p className="text-micro text-fg-subtle tabular-nums">{haveSub}</p>
      </div>
    );
  };
  return (
    <div className="card p-4 space-y-3">
      <div className="flex flex-wrap items-start gap-3">
        <Target size={20} className="text-accent mt-0.5" />
        <div className="flex-1 min-w-[200px]">
          <p className="text-caption uppercase tracking-wide text-fg-subtle font-semibold">This week's goal</p>
          <p className="text-h2 font-semibold tabular-nums">{rwf(target)}</p>
          <p className="text-caption text-fg-muted">Set when the week opened: {cars} cars paying daily{companyGoal ? ` and ${meta.company_cars ?? companies.reduce((s, c) => s + c.cars, 0)} working for ${companies.map((c) => c.client).join(', ') || 'a company'}` : ''}.</p>
        </div>
        <div className="text-right">
          <p className="text-caption uppercase tracking-wide text-fg-subtle font-semibold">What we got</p>
          <p className="text-h2 font-semibold tabular-nums">{rwf(got)}</p>
          <p className={`text-caption font-semibold ${p >= 100 ? 'text-success' : p >= 80 ? 'text-fg' : 'text-danger'}`}>{p}% of the goal</p>
        </div>
      </div>
      <div className="relative h-3 rounded-full bg-inset overflow-hidden" title={`${p}% of the goal`}>
        <div className={`absolute inset-y-0 left-0 rounded-full ${p >= 100 ? 'bg-success' : 'bg-accent'}`} style={{ width: `${Math.min(p, 100)}%` }} />
        {!ended && daysGone > 0 && daysGone < 7 && <div className="absolute inset-y-0 w-0.5 bg-fg/60" style={{ left: `${(daysGone / 7) * 100}%` }} title="Where the week is today" />}
      </div>
      <p className="text-caption text-fg-muted tabular-nums">{got >= target ? `${rwf(got - target)} over the goal` : `${rwf(target - got)} still to reach it`}</p>
      <div className={`grid gap-3 ${companyGoal || companies.length ? 'md:grid-cols-2' : ''}`}>
        {part(<Car size={16} className="text-fg-muted mt-0.5" />, "Drivers' daily payments", <>{cars} cars × their daily amount{goalNow !== driversGoal ? ` · now ${rwf(goalNow)} with days off, new drivers and stops` : ''}</>,
          driversGoal, collected, <>{rwf(collected - old)} for this week's days{old ? ` · ${rwf(old)} on old balances` : ''}{!ended ? ` · due by yesterday ${rwf(dueToDate)}` : ''}</>)}
        {(companyGoal > 0 || companies.length > 0) && part(<Building2 size={16} className="text-fg-muted mt-0.5" />, `Cars working for ${companies.map((c) => c.client).join(', ') || 'companies'}`, 'Expected: their average of the four weeks before',
          companyGoal, earned, companies.map((c) => `${c.client}: ${c.trips} trips, ${rwf(c.fares)} in fares${c.discount_pct ? ` − ${c.discount_pct}%` : ''} = ${rwf(c.earned)} to bill`).join(' · ') || 'No trips put on a company yet')}
      </div>
    </div>
  );
}

/** Every week: the goal it opened with, what came in, and the change from the week before. */
function WeeksCompared({ weeks }: { weeks: RecoveryWeek[] }) {
  const open = weeks.find((w) => w.status === 'open') ?? null;
  const { data } = useRecoveryWeek(open?.week_start ?? null);
  const { data: liveCompanies } = useCompanyWeek(open?.week_start ?? null);
  const live = useMemo(() => (data ? weekLines(data) : null), [data]);
  const rows = weeks.map((w) => {
    const s = (w.summary ?? {}) as WeekSummary;
    const isLive = w.status === 'open' && live;
    const collected = isLive ? live.reduce((a, l) => a + l.money.paid, 0) : Number(s.collected ?? 0);
    const driversGoal = Number(w.goal ?? s.goal ?? 0) || (isLive ? live.reduce((a, l) => a + l.money.expected, 0) : Number(s.goal_now ?? 0));
    const companyGoal = Number(w.company_goal ?? s.company_goal ?? 0);
    // A week closed before company cars counted: what it billed is filled in by the closing refresh; until then, none.
    const company = isLive ? (liveCompanies ?? []).reduce((a, c) => a + c.earned, 0) : Number(s.company_earned ?? 0);
    return { w, s, goal: driversGoal + companyGoal, collected: collected + company, company, companyGoal, cars: (w.goal_cars ?? s.drivers ?? 0) + (w.company_cars ?? 0), owed: isLive ? null : s.owed ?? 0 };
  });
  return (
    <Box title="Week by week" icon={Target} padded={false}>
      <div className="overflow-x-auto">
        <table className="w-full text-body">
          <thead className="text-caption text-fg-subtle">
            <tr className="border-b border-line">
              <th className="px-4 py-2 text-left font-semibold">Week</th>
              <th className="px-2 py-2 text-right font-semibold">Cars</th>
              <th className="px-2 py-2 text-right font-semibold">Goal</th>
              <th className="px-2 py-2 text-right font-semibold">What we got</th>
              <th className="px-2 py-2 text-right font-semibold hidden lg:table-cell">of it, company cars</th>
              <th className="px-2 py-2 text-left font-semibold w-40">Of the goal</th>
              <th className="px-2 py-2 text-right font-semibold">vs week before</th>
              <th className="px-4 py-2 text-right font-semibold hidden md:table-cell">Owed at the end</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r, i) => {
              const prev = rows[i + 1];
              const p = pctOf(r.collected, r.goal);
              const diff = prev ? r.collected - prev.collected : null;
              return (
                <tr key={r.w.week_start}>
                  <td className="px-4 py-2.5">
                    <Link to={`/recovery?week=${r.w.week_start}`} className="font-medium hover:underline">{weekName(r.w.week_start)}</Link>
                    <span className="ml-2">{r.w.status === 'open' ? <Label tone="success">Open</Label> : <Label icon={Lock}>Closed</Label>}</span>
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{r.cars || '—'}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{r.goal ? rwf(r.goal) : '—'}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums font-semibold">{rwf(r.collected)}{r.w.status === 'open' && <p className="text-micro text-fg-subtle font-normal">so far</p>}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums hidden lg:table-cell text-fg-muted">{r.company || r.companyGoal ? <>{rwf(r.company)}<p className="text-micro text-fg-subtle">of {rwf(r.companyGoal)} expected</p></> : '—'}</td>
                  <td className="px-2 py-2.5">
                    {r.goal > 0 ? (
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2 rounded-full bg-inset overflow-hidden"><div className={`h-full rounded-full ${p >= 100 ? 'bg-success' : 'bg-accent'}`} style={{ width: `${Math.min(p, 100)}%` }} /></div>
                        <span className={`text-caption tabular-nums w-10 text-right ${p >= 100 ? 'text-success' : p < 80 && r.w.status === 'closed' ? 'text-danger' : 'text-fg-muted'}`}>{p}%</span>
                      </div>
                    ) : <span className="text-fg-subtle">—</span>}
                  </td>
                  <td className="px-2 py-2.5 text-right tabular-nums whitespace-nowrap">
                    {diff === null || r.w.status === 'open' ? <span className="text-fg-subtle">—</span> : (
                      <span className={`inline-flex items-center gap-1 ${diff >= 0 ? 'text-success' : 'text-danger'}`}>{diff >= 0 ? <TrendingUp size={13} /> : <TrendingDown size={13} />}{diff >= 0 ? '+' : '−'}{rwf(Math.abs(diff))}</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums hidden md:table-cell">{r.owed === null ? <span className="text-fg-subtle">—</span> : rwf(r.owed)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="px-4 py-2 text-micro text-fg-subtle border-t border-line">The goal is set when a week opens: every car's daily amount for each day it works that week, plus what the cars working for a company (CEVR) are expected to bill, the average of the four weeks before. What we got counts every driver payment of the week (old balances too) and the company's trips of the week, at the fare less its discount. Weeks opened before 14 Dec 2026 got their goal from their cars as they stood that day.</p>
    </Box>
  );
}
