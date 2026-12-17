import { ReactNode, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Car, Check, CheckCircle2, Copy, Gavel, Phone, Plus, Search, Trash2, UserCheck, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { canRecordDriverMoney, useAccess } from '../../os/access';
import DriverCallLog from '../../components/fleet/DriverCallLog';
import { useAuth } from '../../lib/auth';
import { todayStr } from '../../lib/utils';
import { Box, EmptyState, Label, PageHeader, rwf, StatCard, StatGrid } from '../../ui/kit';
import Modal from '../../components/Modal';
import DateInput from '../../components/DateInput';
import { CONTRACT_END_REASONS } from '../../lib/fleet';
import {
  Assignment, dayNum, dayShort, FineAnswer, k, Opening, PAY_RHYTHM, PayRhythm, useRecoveryWeek, WORK_MODE, WorkMode, useRecoveryWeeks, WeekLine, weekLines, weekName,
} from '../../lib/recovery';

// Recovery → My drivers. The MD gives a Recovery person cars; the drivers on
// them are theirs. Before carrying on, the person OPENS each driver with
// them: what they owe now, their last payment (when, how much, how many days
// it covers), when the next one is due, and every fine. What is confirmed
// becomes the driver's numbers from then on. A new person opens them again.

interface Person { id: string; full_name: string; role: string | null }
interface LastPay { driver_id: string; amount: number; paid_date: string }

function useDriversData(week: string | null) {
  return useQuery({
    queryKey: ['recovery-drivers', week],
    enabled: !!week,
    queryFn: async () => {
      const [a, o, p, d] = await Promise.all([
        supabase.from('recovery_assignments').select('id, vehicle_id, profile_id, assigned_at').is('ended_at', null),
        supabase.from('recovery_openings').select('*').order('opened_at', { ascending: false }),
        supabase.from('profiles').select('id, full_name, role').order('full_name'),
        supabase.from('driver_deposits').select('driver_id, amount, paid_date').order('paid_date', { ascending: false }).limit(2000),
      ]);
      const last = new Map<string, LastPay>();
      for (const x of (d.data ?? []) as LastPay[]) if (!last.has(x.driver_id)) last.set(x.driver_id, x);
      return {
        assignments: (a.data ?? []) as Assignment[],
        openings: (o.data ?? []) as Opening[],
        people: (p.data ?? []) as Person[],
        last,
      };
    },
  });
}

/** The driver's phone numbers ("—" and blanks are not numbers). */
const phonesOf = (l: WeekLine) => [l.driver?.phone, l.driver?.phone_alt].map((p) => (p ?? '').trim()).filter((p) => /\d{6,}/.test(p.replace(/\D/g, '')));

/** A phone number to tap (calls on a phone) with a copy button. */
function PhoneLink({ phone }: { phone: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
      <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="link tabular-nums inline-flex items-center gap-1"><Phone size={12} />{phone}</a>
      <button className="btn-ghost h-6 px-1" title="Copy the number" aria-label={`Copy ${phone}`}
        onClick={() => { navigator.clipboard?.writeText(phone).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); }); }}>
        {copied ? <Check size={12} className="text-success" /> : <Copy size={12} />}
      </button>
    </span>
  );
}

/** The last day of the week paid in full, with every day before it paid or excused. */
function paidThrough(line: WeekLine): string | null {
  let through: string | null = null;
  for (const c of line.money.days) {
    if (c.state === 'paid') through = c.day;
    else if (c.state === 'excused' || c.state === 'none') continue;
    else break;
  }
  return through;
}

export default function RecoveryDriversPage() {
  const access = useAccess();
  const { profile } = useAuth();
  const me = profile?.id ?? '';
  const [params, setParams] = useSearchParams();
  const { data: weeks = [], isLoading: lw } = useRecoveryWeeks();
  const week = weeks.find((w) => w.status === 'open')?.week_start ?? null;
  const { data: wd, isLoading: lwd } = useRecoveryWeek(week);
  const { data: dd, isLoading: ldd } = useDriversData(week);
  const lines = useMemo(() => (wd ? weekLines(wd, todayStr()) : []), [wd]);
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [state, setState] = useState<'all' | 'todo' | 'done' | 'ended'>('all');
  const [q, setQ] = useState('');
  const [opening, setOpening] = useState<string | null>(params.get('driver'));
  const [assigning, setAssigning] = useState(false);
  // IT sees the drivers but doesn't open them (recovery_staff(), 18 Dec 2026).
  const canOpen = canRecordDriverMoney(access);

  const ownerOfCar = useMemo(() => new Map((dd?.assignments ?? []).map((a) => [a.vehicle_id, a.profile_id])), [dd]);
  const nameOf = useMemo(() => new Map((dd?.people ?? []).map((p) => [p.id, p.full_name])), [dd]);
  const hasMine = (dd?.assignments ?? []).some((a) => a.profile_id === me);
  useEffect(() => { if (dd && !hasMine) setScope('all'); }, [dd, hasMine]);

  if (lw || lwd || ldd) return <div className="space-y-2">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-12 rounded-lg" />)}</div>;
  if (!week || !wd || !dd) return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader icon={UserCheck} title="My drivers" />
      <div className="card"><EmptyState icon={UserCheck} title="No week is open" body="Drivers are opened in the open week. Open it first in Open & close weeks." /></div>
    </div>
  );

  const followerOf = (l: WeekLine) => (l.dw.vehicle_id ? ownerOfCar.get(l.dw.vehicle_id) ?? null : null);
  // Opened by the person who follows the driver (or by me, for drivers without one).
  const openingOf = (l: WeekLine) => {
    const who = followerOf(l) ?? me;
    return dd.openings.find((o) => o.driver_id === l.dw.driver_id && o.profile_id === who) ?? null;
  };
  const myOpening = (l: WeekLine) => dd.openings.find((o) => o.driver_id === l.dw.driver_id && o.profile_id === me) ?? null;
  // A driver whose contract ended (here or by Fleet) is out of the list; the balance is still in the week.
  const ended = (l: WeekLine) => l.driver?.contract_status === 'ended' || dd.openings.some((o) => o.driver_id === l.dw.driver_id && !!o.terminated_on);
  const mineAll = lines.filter((l) => followerOf(l) === me);
  const allBase = scope === 'mine' ? mineAll : lines;
  const endedLines = allBase.filter(ended);
  const mine = mineAll.filter((l) => !ended(l));
  const active = allBase.filter((l) => !ended(l));
  const base = state === 'ended' ? endedLines : active;
  const shown = base
    .filter((l) => state === 'all' || state === 'ended' || (state === 'done' ? !!openingOf(l) : !openingOf(l)))
    .filter((l) => !q || `${l.name} ${l.dw.plate ?? ''} ${phonesOf(l).join(' ')} ${phonesOf(l).map((p) => p.replace(/\D/g, '')).join(' ')}`.toLowerCase().includes(q.toLowerCase().trim()))
    .sort((a, b) => Number(!!openingOf(a)) - Number(!!openingOf(b)) || a.name.localeCompare(b.name));
  const done = active.filter((l) => openingOf(l)).length;
  const line = lines.find((l) => l.dw.driver_id === opening) ?? null;
  const close = () => { setOpening(null); if (params.get('driver')) { const n = new URLSearchParams(params); n.delete('driver'); setParams(n, { replace: true }); } };

  return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader icon={UserCheck} title="My drivers"
        subtitle={`Week of ${weekName(week)}. Open each driver with them: confirm what they owe, their last payment, when the next one is due, and their fines. What you confirm is what Kivu Daily carries on from.${canOpen ? '' : ' You can see them here; Fleet, Finance and Recovery open them.'}`}
        actions={access.isMd ? <button className="btn-primary" onClick={() => setAssigning(true)}><Car size={14} /> Give cars to Recovery</button> : undefined} />

      <StatGrid cols={3}>
        <StatCard label={scope === 'mine' ? 'Your drivers' : 'Drivers this week'} value={active.length} sub={scope === 'mine' ? `On the ${new Set(mine.map((l) => l.dw.vehicle_id)).size} cars you follow` : undefined} />
        <StatCard label="Opened" value={`${done} of ${active.length}`} tone={done === active.length && active.length ? 'success' : 'attention'} sub={done === active.length && active.length ? 'All confirmed' : `${active.length - done} still to open`} />
        <StatCard label="They owe now" value={rwf(base.reduce((s, l) => s + Math.max(l.money.owesNow, 0), 0))} tone="danger" />
      </StatGrid>

      {scope === 'mine' && !hasMine && (
        <div className="card p-4 text-body text-fg-muted">No cars are given to you yet. Administration gives cars to Recovery; their drivers then show here.</div>
      )}

      <Box padded={false}
        title={<div className="flex flex-wrap items-center gap-1">
          {([['mine', 'Mine', mine.length], ['all', 'All', lines.filter((l) => !ended(l)).length]] as const).map(([key, label, n]) => (
            <button key={key} onClick={() => setScope(key)} className={`px-3 h-8 rounded-[10px] text-sm font-medium ${scope === key ? 'bg-navy-800 text-white dark:bg-white/15' : 'text-fg-muted hover:bg-hover'}`}>{label} <span className={scope === key ? 'text-white/70' : 'text-fg-subtle'}>{n}</span></button>
          ))}
          <span className="w-px h-5 bg-line mx-1" />
          {([['all', 'Any'], ['todo', 'To open'], ['done', 'Opened'], ['ended', `Contract ended ${endedLines.length}`]] as const).map(([key, label]) => (
            <button key={key} onClick={() => setState(key)} className={`px-3 h-8 rounded-[10px] text-sm font-medium ${state === key ? 'bg-hover text-fg' : 'text-fg-muted hover:bg-hover'}`}>{label}</button>
          ))}
        </div>}
        right={<div className="relative"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" /><input className="input pl-8 h-8 w-44" placeholder="Driver, plate or phone" value={q} onChange={(e) => setQ(e.target.value)} /></div>}>
        {shown.length === 0 ? <EmptyState icon={UserCheck} title="Nobody here" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-body">
              <thead>
                <tr className="text-micro uppercase tracking-wide text-fg-subtle border-b border-line">
                  <th className="px-4 py-2 text-left font-semibold">Driver</th>
                  <th className="px-2 py-2 text-left font-semibold">Phone</th>
                  {scope === 'all' && <th className="px-2 py-2 text-left font-semibold hidden md:table-cell">Followed by</th>}
                  <th className="px-2 py-2 text-left font-semibold hidden sm:table-cell">Last payment</th>
                  <th className="px-2 py-2 text-left font-semibold hidden sm:table-cell">Next payment</th>
                  <th className="px-2 py-2 text-right font-semibold">Owes now</th>
                  <th className="px-4 py-2 text-right font-semibold">Opened</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((l) => {
                  const op = openingOf(l);
                  const lp = dd.last.get(l.dw.driver_id);
                  const follower = followerOf(l);
                  return (
                    <tr key={l.dw.id} onClick={canOpen ? () => setOpening(l.dw.driver_id) : undefined} className={`border-b border-line last:border-0 ${canOpen ? 'cursor-pointer hover:bg-hover/40' : ''}`}>
                      <td className="px-4 py-2">
                        <p className="font-medium">{l.name}</p>
                        <p className="text-caption text-fg-muted">{l.dw.plate ?? 'No car'} · {k(Number(l.dw.daily_rate))}/day{l.fines.length > 0 && <span className="text-danger"> · {l.fines.length} fine{l.fines.length === 1 ? '' : 's'}</span>}</p>
                      </td>
                      <td className="px-2 py-2">{phonesOf(l).length ? <div className="space-y-0.5">{phonesOf(l).map((p) => <div key={p}><PhoneLink phone={p} /></div>)}</div> : <span className="text-caption text-fg-subtle">No number</span>}</td>
                      {scope === 'all' && <td className="px-2 py-2 hidden md:table-cell text-fg-muted">{follower ? nameOf.get(follower) ?? '—' : <span className="text-fg-subtle">{l.dw.vehicle_id ? 'Nobody yet' : 'No car'}</span>}</td>}
                      <td className="px-2 py-2 hidden sm:table-cell text-fg-muted">{lp ? <>{rwf(Number(lp.amount))} <span className="text-fg-subtle">· {lp.paid_date}</span></> : '—'}</td>
                      <td className="px-2 py-2 hidden sm:table-cell">{(() => { const p = openingOf(l)?.promise_on; return p && l.money.owesNow > 0 ? <p className={`text-caption ${p < todayStr() ? 'text-danger font-medium' : 'text-fg-muted'}`}>{p < todayStr() ? 'Promise missed' : 'Promised'}: clear by {dayNum(p)}</p> : null; })()}{l.dw.next_payment_on ? <span className={l.dw.next_payment_on < todayStr() && l.money.owesNow > 0 ? 'text-danger' : ''}>{dayShort(l.dw.next_payment_on)} {dayNum(l.dw.next_payment_on)}</span> : <span className="text-fg-subtle">—</span>}</td>
                      <td className="px-2 py-2 text-right tabular-nums whitespace-nowrap">{l.money.owesNow > 0 ? <span className="text-danger">{rwf(l.money.owesNow)}</span> : l.money.owesNow < 0 ? <span className="text-success">Ahead {k(-l.money.owesNow)}</span> : 'Paid up'}</td>
                      <td className="px-4 py-2 text-right">{ended(l) ? <Label tone="danger">Contract ended</Label> : op ? <Label tone="success" icon={CheckCircle2}>{op.opened_at.slice(5, 10).split('-').reverse().join('/')}</Label> : <Label tone="attention">To open</Label>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Box>

      {line && canOpen && <OpenDriverModal line={line} week={week} last={dd.last.get(line.dw.driver_id) ?? null} mine={myOpening(line)}
        others={dd.openings.filter((o) => o.driver_id === line.dw.driver_id && o.profile_id !== me)} nameOf={nameOf} onClose={close} />}
      {assigning && <AssignModal lines={lines} assignments={dd.assignments} people={dd.people} cars={wd.cars} onClose={() => setAssigning(false)} />}
    </div>
  );
}

// ------------------------------------------------------------ opening one driver

const FINE_ANSWERS: { key: FineAnswer; label: string }[] = [
  { key: 'ok', label: 'Correct, still owed' },
  { key: 'paid', label: 'Already paid' },
  { key: 'amount', label: 'Different amount' },
  { key: 'not_his', label: 'Not theirs' },
];

function Step({ n, title, ok, children }: { n: number; title: string; ok: boolean; children: ReactNode }) {
  return (
  <section className="rounded-lg border border-line p-3 space-y-2">
    <p className="text-body font-semibold flex items-center gap-2">
      <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${ok ? 'bg-success text-white' : 'bg-inset text-fg-muted'}`}>{ok ? <Check size={12} /> : n}</span>
      {title}
    </p>
    {children}
  </section>
  );
}

function OpenDriverModal({ line, week, last, mine, others, nameOf, onClose }: {
  line: WeekLine; week: string; last: LastPay | null; mine: Opening | null; others: Opening[]; nameOf: Map<string, string>; onClose: () => void;
}) {
  const qc = useQueryClient();
  const m = line.money;
  const rate = Number(line.dw.daily_rate);
  const through = paidThrough(line);
  const [owes, setOwes] = useState(String(Math.round(m.owesNow)));
  const [lastOk, setLastOk] = useState<boolean | null>(null);
  const [lastNote, setLastNote] = useState('');
  const [next, setNext] = useState(line.dw.next_payment_on ?? '');
  const [fines, setFines] = useState<Record<string, { answer: FineAnswer | null; amount: string }>>(
    Object.fromEntries(line.fines.map((f) => [f.id, { answer: null, amount: String(f.left) }])));
  const [added, setAdded] = useState<{ amount: string; fine_date: string; reason: string }[]>([]);
  const prev = mine ?? others[0] ?? null;
  const [leaving, setLeaving] = useState(false);
  const [endDate, setEndDate] = useState(todayStr());
  const [endKey, setEndKey] = useState('');
  const [endOther, setEndOther] = useState('');
  const [endDetails, setEndDetails] = useState('');
  const endReason = endKey === 'other' ? endOther.trim() : CONTRACT_END_REASONS.find((r) => r.key === endKey)?.label ?? '';
  const endReady = !!endDate && endDate <= todayStr() && !!endReason;
  const terminate = async () => {
    setSaving(true); setError('');
    const { error } = await supabase.rpc('recovery_terminate_driver', { p_week: week, p_driver: line.dw.driver_id,
      p: { event_date: endDate, reason_key: endKey, reason: endReason, details: endDetails.trim() || null, owes: Math.round(m.owesNow) } });
    setSaving(false);
    if (error) { setError(error.message); return; }
    qc.invalidateQueries({ queryKey: ['recovery-week', week] });
    qc.invalidateQueries({ queryKey: ['recovery-drivers', week] });
    onClose();
  };
  const [paid, setPaid] = useState('');
  const [paidMethod, setPaidMethod] = useState<'momo' | 'bank'>('momo');
  const [paidBank, setPaidBank] = useState('');
  const [promise, setPromise] = useState(prev?.promise_on ?? '');
  const [pays, setPays] = useState<PayRhythm | null>(prev?.plan?.pays ?? null);
  const [payAmount, setPayAmount] = useState(prev?.plan?.amount ? String(prev.plan.amount) : '');
  const [works, setWorks] = useState<WorkMode | null>(prev?.plan?.works ?? null);
  const [planNote, setPlanNote] = useState(prev?.plan?.note ?? '');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const owesN = Number(owes);
  const owesValid = owes !== '' && owes !== '-' && !Number.isNaN(owesN);
  const finesDone = line.fines.every((f) => fines[f.id]?.answer && (fines[f.id].answer !== 'amount' || Number(fines[f.id].amount) > 0));
  const addedOk = added.every((f) => Number(f.amount) > 0 && f.fine_date);
  const paidN = Number(paid) || 0;
  const left = owesValid ? owesN - paidN : 0;
  const paidOk = paidN >= 0 && (paidMethod === 'momo' || !paidN || !!paidBank.trim());
  const planOk = !!next && (left <= 0 || (!!promise && !!pays && !!works && (pays === 'other' ? !!planNote.trim() : Number(payAmount) > 0)));
  const ready = owesValid && paidOk && planOk && (last ? lastOk !== null : true) && (lastOk !== false || lastNote.trim()) && !!next && finesDone && addedOk;
  const days = last && rate ? Number(last.amount) / rate : null;
  // What still keeps "Confirm" off, said in words next to the button.
  const missing = [
    !owesValid && 'what the driver owes',
    last && lastOk === null && 'whether the last payment is right',
    lastOk === false && !lastNote.trim() && 'what the driver says about the last payment',
    !paidOk && 'which bank the payment went to',
    !next && 'the next payment date',
    left > 0 && !promise && 'the date they promise to have cleared it',
    left > 0 && !pays && 'how they will pay',
    left > 0 && pays && pays !== 'other' && !(Number(payAmount) > 0) && `how much they pay ${pays === 'daily' ? 'each day' : 'each week'}`,
    left > 0 && pays === 'other' && !planNote.trim() && 'the plan in their words',
    left > 0 && !works && 'how they will be working',
    !finesDone && 'an answer for every fine',
    !addedOk && 'the amount and date of each fine you added',
  ].filter(Boolean) as string[];

  const save = async () => {
    setSaving(true); setError('');
    const data = {
      owes_before: Math.round(m.owesNow), owes_confirmed: owesN, carried_after: Number(line.dw.carried) + (owesN - Math.round(m.owesNow)),
      last_payment: last ? { date: last.paid_date, amount: Number(last.amount), days, ok: lastOk, note: lastNote.trim() || null } : null,
      next_payment_on: next,
      paid_now: paidN > 0 ? { amount: paidN, method: paidMethod, bank: paidMethod === 'bank' ? paidBank.trim() : null } : null,
      promise_on: left > 0 ? promise : null,
      plan: pays && works ? { pays, amount: Number(payAmount) || null, works, note: planNote.trim() || null } : null,
      fines: line.fines.map((f) => ({ id: f.id, amount: f.left, fine_date: f.fine_date, reason: f.reason, answer: fines[f.id].answer, new_amount: fines[f.id].answer === 'amount' ? Number(fines[f.id].amount) : null })),
      new_fines: added.map((f) => ({ amount: Number(f.amount), fine_date: f.fine_date, reason: f.reason.trim() || null })),
      note: note.trim() || null,
    };
    const { error } = await supabase.rpc('recovery_open_driver', { p_week: week, p_driver: line.dw.driver_id, p_data: data });
    setSaving(false);
    if (error) { setError(error.message); return; }
    qc.invalidateQueries({ queryKey: ['recovery-week', week] });
    qc.invalidateQueries({ queryKey: ['recovery-drivers', week] });
    onClose();
  };

  const choice = (on: boolean) => `rounded-lg border px-3 h-9 text-body ${on ? 'border-accent bg-accent/10 font-semibold' : 'border-line hover:bg-hover'}`;

  return (
    <Modal open onClose={onClose} title={`Open ${line.name}`} subtitle={<>{line.dw.plate ?? 'No car'} · {rwf(rate)} a day{phonesOf(line).map((p) => <span key={p}> · <PhoneLink phone={p} /></span>)}</>} maxWidth="max-w-2xl">
      <div className="space-y-3">
        {(mine || others.length > 0) && (
          <div className="rounded-lg bg-inset px-3 py-2 text-caption text-fg-muted space-y-0.5">
            {[...(mine ? [mine] : []), ...others].map((o) => (
              <p key={o.id}><CheckCircle2 size={12} className="inline text-success mr-1" />Opened by {o === mine ? 'you' : nameOf.get(o.profile_id) ?? 'someone'} on {o.opened_at.slice(0, 10)}: owed {rwf(o.owes_before)} → confirmed {rwf(o.owes_confirmed)}{o.next_payment_on ? `, next payment ${o.next_payment_on}` : ''}{o.note ? ` · ${o.note}` : ''}</p>
            ))}
            {mine && <p>Opening again replaces your earlier confirmation.</p>}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-body font-medium mr-1">Still working with Kivu Ride?</span>
          <button className={choice(!leaving)} onClick={() => setLeaving(false)}>Yes, still working</button>
          <button className={choice(leaving)} onClick={() => setLeaving(true)}>No longer working</button>
        </div>

        {leaving ? (
          <section className="rounded-lg border border-danger/40 p-3 space-y-2.5">
            <p className="text-body">Nothing else is confirmed: their contract ends, they come off the car and leave My drivers. {m.owesNow > 0 ? <>They still owe <b className="text-danger">{rwf(m.owesNow)}</b>; it stays in the week as a balance to follow.</> : 'They owe nothing.'}</p>
            <label className="block space-y-1"><span className="text-caption text-fg-muted">Stopped working on</span>
              <DateInput value={endDate} onChange={setEndDate} max={todayStr()} /></label>
            <label className="block space-y-1"><span className="text-caption text-fg-muted">Why</span>
              <select className="input h-9" value={endKey} onChange={(e) => setEndKey(e.target.value)}>
                <option value="">Choose the reason</option>
                {[...new Set(CONTRACT_END_REASONS.map((r) => r.group))].map((g) => (
                  <optgroup key={g} label={g}>{CONTRACT_END_REASONS.filter((r) => r.group === g).map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</optgroup>
                ))}
              </select></label>
            {endKey === 'other' && <input className="input" placeholder="The reason" value={endOther} onChange={(e) => setEndOther(e.target.value)} />}
            <input className="input" placeholder="Anything to add (optional)" value={endDetails} onChange={(e) => setEndDetails(e.target.value)} />
            {error && <p className="text-caption text-danger flex items-center gap-1"><AlertTriangle size={13} /> {error}</p>}
            <div className="flex justify-end gap-2">
              <button className="btn-secondary" onClick={onClose}>Cancel</button>
              <button className="btn-primary bg-danger hover:bg-danger/90 border-danger" disabled={!endReady || saving} onClick={terminate}><X size={14} /> {saving ? 'Saving…' : 'End their contract'}</button>
            </div>
          </section>
        ) : <>
        <section className="rounded-lg border border-line px-3 py-2">
          <DriverCallLog driverId={line.dw.driver_id} limit={5} title="Last calls to this driver (Recovery and the Call Center)" />
        </section>
        <Step n={1} title="What the driver owes us now" ok={owesValid}>
          <p className="text-caption text-fg-muted">Kivu Daily: carried in {rwf(Number(line.dw.carried))} + this week up to yesterday {rwf(m.expectedToDate)} − paid {rwf(m.paid)}{m.adjustment ? ` ${m.adjustment > 0 ? '+' : '−'} adjustment ${rwf(Math.abs(m.adjustment))}` : ''} = <b className="text-fg">{rwf(m.owesNow)}</b></p>
          <div className="flex items-center gap-2">
            <input className={`input h-9 w-40 text-right tabular-nums ${owesN !== Math.round(m.owesNow) ? 'border-accent' : ''}`} inputMode="numeric" value={owes} onChange={(e) => setOwes(e.target.value.replace(/[^\d-]/g, ''))} />
            <span className="text-caption text-fg-muted">{owesValid && owesN !== Math.round(m.owesNow) ? `Changes the balance by ${owesN > m.owesNow ? '+' : '−'}${rwf(Math.abs(owesN - Math.round(m.owesNow)))}` : 'Same as Kivu Daily. A minus means they are ahead.'}</span>
          </div>
          {owesValid && owesN > 0 && (
            <div className="rounded-md bg-inset px-3 py-2 space-y-1.5">
              <p className="text-caption font-medium text-fg-muted">Paid right now, during the call (optional)</p>
              <div className="flex flex-wrap items-center gap-2">
                <input className="input h-9 w-36 text-right tabular-nums" inputMode="numeric" placeholder="0" value={paid} onChange={(e) => setPaid(e.target.value.replace(/[^\d]/g, ''))} />
                {(['momo', 'bank'] as const).map((x) => <button key={x} className={choice(paidMethod === x)} onClick={() => setPaidMethod(x)}>{x === 'momo' ? 'MoMo' : 'Bank'}</button>)}
                {paidMethod === 'bank' && <input className="input h-9 w-36" placeholder="Which bank" value={paidBank} onChange={(e) => setPaidBank(e.target.value)} />}
              </div>
              {paidN > 0 && <p className="text-caption text-fg-muted">Recorded today as a payment on the balance. Left to pay after it: <b className={left > 0 ? 'text-danger' : 'text-success'}>{rwf(Math.max(left, 0))}</b>{left < 0 ? ` (ahead by ${rwf(-left)})` : ''}</p>}
            </div>
          )}
        </Step>

        <Step n={2} title="The last payment" ok={!last || (lastOk === true || (lastOk === false && !!lastNote.trim()))}>
          {last ? <>
            <p className="text-body">{rwf(Number(last.amount))} on {dayShort(last.paid_date)} {last.paid_date}{days ? ` · covers ${days >= 1 ? `${Math.floor(days)} day${Math.floor(days) === 1 ? '' : 's'}` : ''}${days % 1 ? `${days >= 1 ? ' and ' : ''}part of a day` : ''} at ${k(rate)}` : ''}</p>
            <p className="text-caption text-fg-muted">{through ? `This week is paid through ${dayShort(through)} ${dayNum(through)}.` : 'No day of this week is paid in full yet.'}</p>
            <div className="flex gap-1.5">
              <button className={choice(lastOk === true)} onClick={() => setLastOk(true)}>That's right</button>
              <button className={choice(lastOk === false)} onClick={() => setLastOk(false)}>Not right</button>
            </div>
            {lastOk === false && <>
              <input className="input" placeholder="What the driver says (date, amount, how they paid)" value={lastNote} onChange={(e) => setLastNote(e.target.value)} />
              <p className="text-caption text-fg-muted">A payment missing from Kivu Daily: record it on <Link className="link" to={`/recovery?week=${week}&driver=${line.dw.driver_id}`}>This week</Link> first, then open the driver. Administration is told to check.</p>
            </>}
          </> : <p className="text-caption text-fg-muted">No payment recorded for this driver yet.</p>}
        </Step>

        <Step n={3} title={left > 0 ? 'The plan to clear it' : 'When the next payment is due'} ok={planOk}>
          <label className="block space-y-1"><span className="text-caption text-fg-muted">Next payment</span>
            <DateInput value={next} onChange={setNext} min={todayStr()} /></label>
          {left > 0 && <p className="text-caption text-fg-muted">They still owe {rwf(left)}, so agree with them how and by when it is cleared.</p>}
          {left > 0 && <>
            <label className="block space-y-1"><span className="text-caption text-fg-muted">Promises to have cleared {rwf(left)} by <span className="text-danger">*</span></span>
              <DateInput value={promise} onChange={setPromise} min={todayStr()} /></label>
            <div className="space-y-1"><span className="text-caption text-fg-muted">How they will pay <span className="text-danger">*</span></span>
              <div className="flex flex-wrap items-center gap-1.5">
                {(Object.keys(PAY_RHYTHM) as PayRhythm[]).map((x) => <button key={x} className={choice(pays === x)} onClick={() => setPays(x)}>{PAY_RHYTHM[x]}</button>)}
                {pays && pays !== 'other' && <input className="input h-9 w-36 text-right tabular-nums" inputMode="numeric" placeholder={pays === 'daily' ? 'RWF a day' : 'RWF a week'} value={payAmount} onChange={(e) => setPayAmount(e.target.value.replace(/[^\d]/g, ''))} />}
              </div>
            </div>
            <div className="space-y-1"><span className="text-caption text-fg-muted">How they will be working <span className="text-danger">*</span></span>
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(WORK_MODE) as WorkMode[]).map((x) => <button key={x} className={choice(works === x)} onClick={() => setWorks(x)}>{WORK_MODE[x]}</button>)}
              </div>
            </div>
            <input className="input" placeholder={pays === 'other' ? 'The plan in their words (required)' : 'Anything about the plan (optional)'} value={planNote} onChange={(e) => setPlanNote(e.target.value)} />
            {promise && pays && pays !== 'other' && Number(payAmount) > 0 && (() => {
              const per = Number(payAmount); const n = Math.ceil(left / per);
              const by = new Date(todayStr()); by.setDate(by.getDate() + (pays === 'daily' ? n : n * 7));
              const byStr = by.toISOString().slice(0, 10);
              return <p className={`text-caption ${byStr > promise ? 'text-warning' : 'text-fg-muted'}`}>At {rwf(per)} {pays === 'daily' ? 'a day' : 'a week'} it takes {n} {pays === 'daily' ? 'day' : 'week'}{n === 1 ? '' : 's'}, about {byStr}{byStr > promise ? `: later than the promise (${promise})` : ''}. This is on top of their usual daily payments.</p>;
            })()}
          </>}
        </Step>

        <Step n={4} title={line.fines.length ? `Fines (${line.fines.length})` : 'Fines'} ok={finesDone && addedOk}>
          {line.fines.length === 0 && added.length === 0 && <p className="text-caption text-fg-muted">No fine registered. Add one if the driver has a fine Kivu Daily doesn't know.</p>}
          {line.fines.map((f) => {
            const a = fines[f.id];
            return (
              <div key={f.id} className="rounded-md bg-inset px-3 py-2 space-y-1.5">
                <p className="text-body flex items-center gap-2"><Gavel size={13} className="text-danger" /><b className="tabular-nums">{rwf(f.left)}</b><span className="text-fg-muted">· {f.fine_date} · {f.reason ?? 'Fine'}</span></p>
                <div className="flex flex-wrap gap-1.5">
                  {FINE_ANSWERS.map((x) => <button key={x.key} className={choice(a.answer === x.key)} onClick={() => setFines({ ...fines, [f.id]: { ...a, answer: x.key } })}>{x.label}</button>)}
                </div>
                {a.answer === 'amount' && <input className="input h-9 w-40 text-right tabular-nums" inputMode="numeric" value={a.amount} onChange={(e) => setFines({ ...fines, [f.id]: { ...a, amount: e.target.value.replace(/[^\d]/g, '') } })} />}
                {a.answer === 'paid' && <p className="text-caption text-fg-muted">Recorded as paid today; Administration confirms it.</p>}
                {a.answer === 'not_his' && <p className="text-caption text-fg-muted">Administration is told to check it.</p>}
              </div>
            );
          })}
          {added.map((f, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <input className="input h-9 w-32 text-right tabular-nums" inputMode="numeric" placeholder="Amount" value={f.amount} onChange={(e) => setAdded(added.map((x, j) => j === i ? { ...x, amount: e.target.value.replace(/[^\d]/g, '') } : x))} />
              <div className="w-40"><DateInput value={f.fine_date} onChange={(v) => setAdded(added.map((x, j) => j === i ? { ...x, fine_date: v } : x))} max={todayStr()} /></div>
              <input className="input h-9 flex-1 min-w-[140px]" placeholder="What for" value={f.reason} onChange={(e) => setAdded(added.map((x, j) => j === i ? { ...x, reason: e.target.value } : x))} />
              <button className="btn-ghost px-2" aria-label="Remove" onClick={() => setAdded(added.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
            </div>
          ))}
          <button className="btn-ghost" onClick={() => setAdded([...added, { amount: '', fine_date: todayStr(), reason: '' }])}><Plus size={14} /> A fine Kivu Daily doesn't have</button>
        </Step>

        <textarea className="input min-h-[56px]" placeholder="Anything else from the call (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        {error && <p className="text-caption text-danger flex items-center gap-1"><AlertTriangle size={13} /> {error}</p>}
        {missing.length > 0 && <p className="rounded-lg border border-attention/40 bg-attention/5 px-3 py-2 text-caption"><b>To confirm, still fill in:</b> {missing.join(', ')}.</p>}
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!ready || saving} onClick={save}><UserCheck size={14} /> {saving ? 'Saving…' : mine ? 'Open again' : 'Confirm and open'}</button>
        </div>
        </>}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------ the MD gives cars

function AssignModal({ lines, assignments, people, cars, onClose }: {
  lines: WeekLine[]; assignments: Assignment[]; people: Person[]; cars: { id: string; plate_number: string }[]; onClose: () => void;
}) {
  const qc = useQueryClient();
  const staff = people.filter((p) => p.role !== 'managing_director');
  const [who, setWho] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const ownerOf = new Map(assignments.map((a) => [a.vehicle_id, a.profile_id]));
  const nameOf = new Map(people.map((p) => [p.id, p.full_name]));
  const driversOn = (v: string) => lines.filter((l) => l.dw.vehicle_id === v && !l.dw.left_on).map((l) => l.name);
  const choose = (id: string) => { setWho(id); setPicked(new Set(assignments.filter((a) => a.profile_id === id).map((a) => a.vehicle_id))); };
  const sorted = [...cars].sort((a, b) => Number(driversOn(b.id).length > 0) - Number(driversOn(a.id).length > 0) || a.plate_number.localeCompare(b.plate_number));
  const toggle = (id: string) => { const n = new Set(picked); if (n.has(id)) n.delete(id); else n.add(id); setPicked(n); };
  const save = async () => {
    setSaving(true); setError('');
    const { error } = await supabase.rpc('recovery_assign_cars', { p_profile: who, p_vehicles: [...picked] });
    setSaving(false);
    if (error) { setError(error.message); return; }
    qc.invalidateQueries({ queryKey: ['recovery-drivers'] });
    onClose();
  };
  return (
    <Modal open onClose={onClose} title="Give cars to Recovery" subtitle="The drivers on these cars become theirs to open and follow. It also gives them Recovery." maxWidth="max-w-xl">
      <div className="space-y-3">
        <label className="block space-y-1">
          <span className="text-caption font-medium text-fg-muted">Person</span>
          <select className="input" value={who} onChange={(e) => choose(e.target.value)}>
            <option value="">Choose…</option>
            {staff.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </select>
        </label>
        {who && <>
          <div className="flex items-center justify-between">
            <p className="text-caption text-fg-muted">{picked.size} of {cars.length} cars</p>
            <div className="flex gap-1">
              <button className="btn-ghost" onClick={() => setPicked(new Set(cars.map((c) => c.id)))}><Check size={14} /> Select all</button>
              <button className="btn-ghost" onClick={() => setPicked(new Set())}><X size={14} /> None</button>
            </div>
          </div>
          <ul className="max-h-80 overflow-y-auto rounded-lg border border-line divide-y divide-line">
            {sorted.map((c) => {
              const owner = ownerOf.get(c.id);
              const ds = driversOn(c.id);
              return (
                <li key={c.id}>
                  <label className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-hover/40">
                    <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} />
                    <span className="w-24 font-medium">{c.plate_number}</span>
                    <span className="flex-1 truncate text-caption text-fg-muted">{ds.length ? ds.join(', ') : 'No driver this week'}</span>
                    {owner && owner !== who && <span className="text-caption text-attention">{nameOf.get(owner) ?? 'Someone'} has it</span>}
                  </label>
                </li>
              );
            })}
          </ul>
          <p className="text-caption text-fg-muted">A car someone else has moves to this person. Drivers without a car can be opened by anyone in Recovery.</p>
        </>}
        {error && <p className="text-caption text-danger flex items-center gap-1"><AlertTriangle size={13} /> {error}</p>}
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!who || saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </Modal>
  );
}
