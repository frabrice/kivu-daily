import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Banknote, CalendarCheck, CalendarPlus, Check, ChevronLeft, ChevronRight, Gavel, Lock, Plus, Search, Unlock, UserMinus, UserPlus, Wallet } from 'lucide-react';
import { WeekDriverModal } from './RecoveryWeeksPage';
import { supabase } from '../../lib/supabase';
import { useAccess } from '../../os/access';
import { useAuth } from '../../lib/auth';
import { todayStr } from '../../lib/utils';
import { shiftDay } from '../../lib/fleet';
import { Box, EmptyState, Label, PageHeader, rwf, StatCard, StatGrid } from '../../ui/kit';
import Modal from '../../components/Modal';
import DateInput from '../../components/DateInput';
import {
  DAY_KIND_LABEL, DAY_KINDS, DayCell, DayKind, dayNum, dayShort, k, RecoveryWeek, sundayOf, useRecoveryWeek, useRecoveryWeeks,
  WeekLine, weekLines, weekName, weekDays, weekEnd,
} from '../../lib/recovery';

// Recovery → This week: every driver of the week, day by day. A payment is
// spread over the days at the driver's rate, so a day shows paid (green),
// part paid (amber) or not paid (red); a day with a reason shows it.

export default function RecoveryWeekPage() {
  const [params, setParams] = useSearchParams();
  const access = useAccess();
  const qc = useQueryClient();
  const { data: weeks = [], isLoading: loadingWeeks } = useRecoveryWeeks();
  const open = weeks.find((w) => w.status === 'open') ?? null;
  const week = params.get('week') ?? open?.week_start ?? weeks[0]?.week_start ?? null;
  const meta = weeks.find((w) => w.week_start === week) ?? null;
  const setWeek = (w: string) => { const n = new URLSearchParams(params); n.set('week', w); setParams(n, { replace: true }); };

  if (loadingWeeks) return <div className="space-y-2">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-12 rounded-lg" />)}</div>;
  if (!week || !meta) return <NoWeek />;
  const idx = weeks.findIndex((w) => w.week_start === week);
  return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader icon={Wallet} title={`Week of ${weekName(week)}`}
        labels={meta.status === 'open' ? <Label tone="success">Open</Label> : <Label tone="neutral" icon={Lock}>Closed</Label>}
        subtitle="Every driver of the week, day by day. Payments are spread over the days at each driver's rate."
        actions={<>
          <button className="btn-ghost px-2" aria-label="Week before" disabled={idx >= weeks.length - 1} onClick={() => setWeek(weeks[idx + 1].week_start)}><ChevronLeft size={16} /></button>
          <button className="btn-ghost px-2" aria-label="Week after" disabled={idx <= 0} onClick={() => setWeek(weeks[idx - 1].week_start)}><ChevronRight size={16} /></button>
          {meta.status === 'closed' && access.isMd && idx === 0 && <button className="btn-secondary" onClick={async () => {
            const reason = window.prompt('Why reopen this week? (saved with it)');
            if (!reason) return;
            const { error } = await supabase.rpc('recovery_reopen_week', { p_week: week, p_reason: reason });
            if (error) window.alert(error.message);
            qc.invalidateQueries();
          }}><Unlock size={14} /> Reopen</button>}
          <Link to="/recovery/weeks" className="btn-secondary"><CalendarPlus size={14} /> Open & close weeks</Link>
        </>} />
      <WeekGrid week={week} meta={meta} />
    </div>
  );
}

function NoWeek() {
  const sunday = sundayOf(todayStr());
  return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader icon={Wallet} title="Recovery" subtitle="Driver money, week by week (Sunday to Saturday)." />
      <div className="card p-8 text-center max-w-xl mx-auto">
        <CalendarPlus size={30} className="mx-auto text-fg-subtle" />
        <p className="text-h3 font-semibold mt-3">No week is open</p>
        <p className="text-body text-fg-muted mt-1">Open the week to confirm every driver, their car, their daily rate and what they carry in. Then payments can be recorded.</p>
        <Link to={`/recovery/weeks?open=${sunday}`} className="btn-primary mt-4 inline-flex"><CalendarPlus size={14} /> Open the week of {weekName(sunday)}</Link>
      </div>
    </div>
  );
}

const CELL: Record<DayCell['state'], string> = {
  paid: 'bg-success/15 text-success',
  part: 'bg-attention/15 text-attention',
  unpaid: 'bg-danger/12 text-danger',
  future: 'bg-inset text-fg-subtle',
  excused: 'bg-inset text-fg-muted',
  none: 'text-fg-subtle/50',
};

function Day({ c }: { c: DayCell }) {
  const title = c.note ? `${DAY_KIND_LABEL[c.note.kind]}${c.note.reason ? `: ${c.note.reason}` : ''}${c.note.charged ? ' (still owed)' : ''}` : undefined;
  const text = c.state === 'none' ? '·' : c.state === 'excused' ? DAY_KIND_LABEL[c.note!.kind] : c.state === 'paid' ? k(c.paid) : c.state === 'part' ? k(c.paid) : c.state === 'unpaid' ? (c.note ? DAY_KIND_LABEL[c.note.kind] : '0') : '';
  return (
    <span title={title} className={`flex h-9 min-w-[44px] flex-col items-center justify-center rounded-md text-[11px] font-semibold leading-tight tabular-nums ${CELL[c.state]}`}>
      {c.state === 'paid' && <Check size={11} />}
      <span className="truncate max-w-[52px]">{text}</span>
    </span>
  );
}

function WeekGrid({ week, meta }: { week: string; meta: RecoveryWeek }) {
  const { data, isLoading } = useRecoveryWeek(week);
  const access = useAccess();
  const [filter, setFilter] = useState<'all' | 'behind' | 'ok' | 'fines'>('all');
  const [q, setQ] = useState('');
  const [openLine, setOpenLine] = useState<string | null>(null);
  const [paying, setPaying] = useState<WeekLine | 'pick' | null>(null);
  const [editing, setEditing] = useState<WeekLine | 'add' | null>(null);
  const today = todayStr();
  const lines = useMemo(() => (data ? weekLines(data, today) : []), [data, today]);
  const days = weekDays(week);
  const editable = meta.status === 'open' && (access.isMd || access.in('fleet', 'finance', 'it'));

  if (isLoading || !data) return <div className="space-y-2">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-12 rounded-lg" />)}</div>;
  const behind = lines.filter((l) => l.money.owesNow > 0);
  const withFines = lines.filter((l) => l.fines.length > 0);
  const shown = (filter === 'behind' ? behind : filter === 'ok' ? lines.filter((l) => l.money.owesNow <= 0) : filter === 'fines' ? withFines : lines)
    .filter((l) => !q || `${l.name} ${l.dw.plate ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  const collected = lines.reduce((s, l) => s + l.money.paid, 0);
  const expectedToDate = lines.reduce((s, l) => s + l.money.expectedToDate, 0);
  const expected = lines.reduce((s, l) => s + l.money.expected, 0);
  const carried = lines.reduce((s, l) => s + Math.max(Number(l.dw.carried), 0), 0);
  const owed = behind.reduce((s, l) => s + l.money.owesNow, 0);
  const fineLeft = data.fines.reduce((s, f) => s + f.left, 0);
  const margin = collected - data.ownerPayouts;
  const line = lines.find((l) => l.dw.driver_id === openLine) ?? null;

  return (
    <div className="space-y-4">
      {meta.status === 'open' && today >= weekEnd(week) && (
        <div className="rounded-card border border-attention/40 bg-attention/5 px-4 py-3 flex flex-wrap items-center gap-3">
          <CalendarCheck size={16} className="text-attention" />
          <p className="flex-1 text-body">It's the end of the week: record what's missing, then close it.</p>
          <Link to="/recovery/weeks" className="btn-primary">Close the week</Link>
        </div>
      )}
      <StatGrid cols={5}>
        <StatCard label="Collected this week" value={rwf(collected)} sub={`of ${rwf(expectedToDate)} due so far · ${rwf(expected)} for the week`} tone={collected >= expectedToDate ? 'success' : undefined} />
        <StatCard label="Owed now" value={rwf(owed)} tone={owed ? 'danger' : 'success'} sub={`${behind.length} of ${lines.length} drivers behind`} />
        <StatCard label="Carried in" value={rwf(carried)} sub="From weeks before" tone={carried ? 'attention' : undefined} />
        <StatCard label="Fines not paid" value={rwf(fineLeft)} tone={data.fines.some((f) => f.overdue) ? 'danger' : fineLeft ? 'attention' : 'success'} sub={`${data.fines.filter((f) => f.overdue).length} past their 2 days`} />
        <StatCard label="Collected − owners' payouts" value={rwf(margin)} tone={margin >= 0 ? 'success' : 'danger'} sub={`Owners this week: ${rwf(data.ownerPayouts)}`} />
      </StatGrid>

      <Box padded={false}
        title={<div className="flex flex-wrap items-center gap-1">
          {([['all', 'All', lines.length], ['behind', 'Behind', behind.length], ['ok', 'Paid up', lines.length - behind.length], ['fines', 'Fines', withFines.length]] as const).map(([key, label, n]) => (
            <button key={key} onClick={() => setFilter(key)} className={`px-3 h-8 rounded-[10px] text-sm font-medium ${filter === key ? 'bg-navy-800 text-white dark:bg-white/15' : 'text-fg-muted hover:bg-hover'}`}>
              {label} <span className={filter === key ? 'text-white/70' : 'text-fg-subtle'}>{n}</span>
            </button>
          ))}
        </div>}
        right={<div className="flex items-center gap-2">
          <div className="relative hidden sm:block">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
            <input className="input pl-8 h-8 w-44" placeholder="Driver or plate" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {editable && <button className="btn-secondary" onClick={() => setEditing('add')}><UserPlus size={14} /> Add a driver</button>}
          {editable && <button className="btn-primary" onClick={() => setPaying('pick')}><Banknote size={14} /> Record a payment</button>}
        </div>}>
        {lines.length === 0 ? <EmptyState title="No drivers in this week" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-body">
              <thead>
                <tr className="text-micro uppercase tracking-wide text-fg-subtle border-b border-line">
                  <th className="px-4 py-2 text-left font-semibold">Driver</th>
                  <th className="px-2 py-2 text-right font-semibold hidden lg:table-cell">Carried in</th>
                  {days.map((d) => <th key={d} className={`px-0.5 py-2 text-center font-semibold hidden md:table-cell ${d === today ? 'text-fg' : ''}`}>{dayShort(d)} {dayNum(d)}</th>)}
                  <th className="px-2 py-2 text-right font-semibold">Paid</th>
                  <th className="px-4 py-2 text-right font-semibold">Now</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((l) => (
                  <tr key={l.dw.id} onClick={() => setOpenLine(l.dw.driver_id)} className="border-b border-line last:border-0 cursor-pointer hover:bg-hover/40">
                    <td className="px-4 py-2">
                      <p className="font-medium truncate max-w-[200px]">{l.name}</p>
                      <p className="text-caption text-fg-muted">{l.dw.plate ?? 'No car'} · {k(Number(l.dw.daily_rate))}/day
                        {l.dw.joined_on && <span className="text-success"> · new</span>}
                        {l.dw.left_on && (l.dw.left_on < l.dw.week_start ? <span className="text-fg-subtle"> · not driving</span> : <span className="text-danger"> · stopped</span>)}
                        {l.fines.length > 0 && <span className="text-danger"> · fine</span>}
                        <span className="md:hidden"> · {l.money.daysPaid}/{l.money.daysDue} days</span>
                      </p>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums hidden lg:table-cell">
                      {Number(l.dw.carried) > 0 ? <span className={l.money.carriedLeft > 0 ? 'text-danger' : 'text-success'}>{k(l.money.carriedLeft)}<span className="text-fg-subtle"> / {k(Number(l.dw.carried))}</span></span>
                        : Number(l.dw.carried) < 0 ? <span className="text-success">+{k(-Number(l.dw.carried))}</span> : <span className="text-fg-subtle">—</span>}
                    </td>
                    {l.money.days.map((c) => <td key={c.day} className="px-0.5 py-2 hidden md:table-cell"><Day c={c} /></td>)}
                    <td className="px-2 py-2 text-right tabular-nums">{rwf(l.money.paid)}</td>
                    <td className="px-4 py-2 text-right">
                      {l.money.owesNow > 0 ? <Label tone="danger">Owes {k(l.money.owesNow)}</Label> : l.money.owesNow < 0 ? <Label tone="success">Ahead {k(-l.money.owesNow)}</Label> : <Label tone="success">Paid up</Label>}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-line text-caption text-fg-muted">
                  <td className="px-4 py-2 font-semibold">Paid each day</td>
                  <td className="hidden lg:table-cell" />
                  {days.map((d) => <td key={d} className="px-0.5 py-2 text-center tabular-nums hidden md:table-cell">{k(data.payments.filter((p) => p.paid_date === d).reduce((s, p) => s + Number(p.amount), 0))}</td>)}
                  <td className="px-2 py-2 text-right tabular-nums font-semibold text-fg">{rwf(collected)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Box>
      <p className="text-caption text-fg-muted flex flex-wrap gap-3">
        <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-success/40 mr-1" />Paid</span>
        <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-attention/40 mr-1" />Part paid</span>
        <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-danger/30 mr-1" />Not paid</span>
        <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-inset border border-line mr-1" />Not charged (reason shown) or still to come</span>
      </p>

      {line && <DriverPanel line={line} week={week} editable={editable} onClose={() => setOpenLine(null)} onPay={() => setPaying(line)} onStop={() => { setOpenLine(null); setEditing(line); }} />}
      {editing && <WeekDriverModal week={week} row={editing === 'add' ? undefined : editing.dw} name={editing === 'add' ? undefined : editing.name}
        drivers={[...data.drivers.values()].filter((d) => !lines.some((l) => l.dw.driver_id === d.id))} cars={data.cars} onClose={() => setEditing(null)} />}
      {paying && <PaymentModal lines={lines} initial={paying === 'pick' ? null : paying} week={week} onClose={() => setPaying(null)} />}
    </div>
  );
}

// ------------------------------------------------------------ one driver

function DriverPanel({ line, week, editable, onClose, onPay, onStop }: { line: WeekLine; week: string; editable: boolean; onClose: () => void; onPay: () => void; onStop: () => void }) {
  const qc = useQueryClient();
  const [dayEdit, setDayEdit] = useState<DayCell | null>(null);
  const m = line.money;
  return (
    <Modal open onClose={onClose} title={line.name} subtitle={`${line.dw.plate ?? 'No car'} · ${rwf(Number(line.dw.daily_rate))} a day · week of ${weekName(week)}`} maxWidth="max-w-2xl">
      <div className="space-y-4">
        <div className="grid grid-cols-7 gap-1">
          {m.days.map((c) => (
            <button key={c.day} disabled={!editable || c.state === 'none'} onClick={() => setDayEdit(c)} className="text-center space-y-1 disabled:cursor-default">
              <span className="block text-micro text-fg-subtle uppercase">{dayShort(c.day)} {dayNum(c.day)}</span>
              <Day c={c} />
            </button>
          ))}
        </div>
        {editable && <p className="text-caption text-fg-muted">Tap a day to give the reason it wasn't paid (garage, day off…).</p>}

        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-body">
          {[
            ['Carried in', Number(line.dw.carried) ? rwf(Number(line.dw.carried)) : '—'],
            ['This week', rwf(m.expected)],
            ['Paid', rwf(m.paid)],
            [m.owesNow > 0 ? 'Owes now' : 'Ahead', rwf(Math.abs(m.owesNow))],
          ].map(([a, b]) => <div key={a} className="rounded-lg bg-inset px-3 py-2"><dt className="text-micro uppercase text-fg-subtle">{a}</dt><dd className="font-semibold tabular-nums">{b}</dd></div>)}
        </dl>
        {Number(line.dw.carried) > 0 && (
          <p className="text-caption text-fg-muted">Balance carried in: {rwf(m.carriedLeft)} still to clear{line.dw.carried_promise ? `, promised by ${line.dw.carried_promise}` : ''}{line.dw.carried_note ? ` · ${line.dw.carried_note}` : ''}.</p>
        )}

        <div>
          <p className="text-micro font-semibold uppercase tracking-wide text-fg-subtle mb-1.5">Payments this week</p>
          {line.pays.length === 0 ? <p className="text-caption text-fg-muted">None yet.</p> : (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {line.pays.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-3 py-2 text-body">
                  <span className="w-20 text-fg-muted">{dayShort(p.paid_date)} {dayNum(p.paid_date)}</span>
                  <span className="font-semibold tabular-nums">{rwf(Number(p.amount))}</span>
                  <span className="text-caption text-fg-subtle">{p.payment_method === 'bank' ? p.bank_name ?? 'Bank' : 'MoMo'}</span>
                  <span className="flex-1" />
                  {p.covers === 'balance' && <Label tone="info">Clears balance</Label>}
                  {p.status !== 'confirmed' && <Label tone="attention">Not confirmed</Label>}
                </li>
              ))}
            </ul>
          )}
        </div>

        {line.fines.length > 0 && (
          <div>
            <p className="text-micro font-semibold uppercase tracking-wide text-fg-subtle mb-1.5">Fines not paid</p>
            <ul className="divide-y divide-line rounded-lg border border-danger/30">
              {line.fines.map((f) => (
                <li key={f.id} className="flex items-center gap-3 px-3 py-2 text-body">
                  <Gavel size={14} className="text-danger" />
                  <span className="flex-1">{f.reason ?? 'Fine'} <span className="text-caption text-fg-subtle">· {f.fine_date}</span></span>
                  <span className="tabular-nums font-semibold">{rwf(f.left)}</span>
                  {f.overdue ? <Label tone="danger">Due {f.due}</Label> : <Label tone="attention">Due {f.due}</Label>}
                </li>
              ))}
            </ul>
            <p className="text-caption text-fg-muted mt-1">A fine is paid within 2 days, and never crosses into a new week. <Link className="link" to="/recovery/fines">Fines</Link></p>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <Link to={`/fleet/drivers/${line.dw.driver_id}`} className="btn-ghost">Open driver</Link>
          {editable && <button className="btn-secondary" onClick={onStop}><UserMinus size={14} /> {line.dw.left_on ? `Stopped ${line.dw.left_on}` : 'Stopped driving'}</button>}
          {editable && <button className="btn-primary" onClick={onPay}><Plus size={14} /> Record a payment</button>}
        </div>
      </div>
      {dayEdit && <DayModal driverId={line.dw.driver_id} cell={dayEdit} onClose={() => setDayEdit(null)} onSaved={() => { setDayEdit(null); qc.invalidateQueries({ queryKey: ['recovery-week', week] }); }} />}
    </Modal>
  );
}

function DayModal({ driverId, cell, onClose, onSaved }: { driverId: string; cell: DayCell; onClose: () => void; onSaved: () => void }) {
  const [kind, setKind] = useState<DayKind>(cell.note?.kind && cell.note.kind !== 'counted' ? cell.note.kind : 'garage');
  const [reason, setReason] = useState(cell.note?.reason ?? '');
  const [charged, setCharged] = useState(cell.note?.charged ?? DAY_KINDS.find((x) => x.key === kind)!.charged);
  const [error, setError] = useState('');
  const save = async (remove = false) => {
    const { error } = await supabase.rpc('recovery_set_day', { p_driver: driverId, p_day: cell.day, p_kind: remove ? null : kind, p_reason: reason, p_charged: charged });
    if (error) setError(error.message); else onSaved();
  };
  return (
    <Modal open onClose={onClose} title={`${dayShort(cell.day)} ${dayNum(cell.day)}: why not paid?`}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-1.5">
          {DAY_KINDS.map((x) => (
            <button key={x.key} onClick={() => { setKind(x.key); setCharged(x.charged); }}
              className={`rounded-lg border px-3 py-2 text-left text-body ${kind === x.key ? 'border-accent bg-accent/10 font-semibold' : 'border-line hover:bg-hover'}`}>{x.label}</button>
          ))}
        </div>
        <input className="input" placeholder="Details (garage name, what happened…)" value={reason} onChange={(e) => setReason(e.target.value)} />
        <label className="flex items-center gap-2 text-body">
          <input type="checkbox" checked={!charged} onChange={(e) => setCharged(!e.target.checked)} />
          The driver doesn't pay this day
        </label>
        {error && <p className="text-caption text-danger">{error}</p>}
        <div className="flex justify-between gap-2">
          {cell.note ? <button className="btn-ghost text-danger" onClick={() => save(true)}>Remove the reason</button> : <span />}
          <div className="flex gap-2">
            <button className="btn-secondary" onClick={onClose}>Cancel</button>
            <button className="btn-primary" onClick={() => save()}>Save</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function PaymentModal({ lines, initial, week, onClose }: { lines: WeekLine[]; initial: WeekLine | null; week: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { profile } = useAuth();
  const [driverId, setDriverId] = useState(initial?.dw.driver_id ?? '');
  const line = lines.find((l) => l.dw.driver_id === driverId) ?? null;
  const today = todayStr();
  const [date, setDate] = useState(today < week ? week : today > shiftDay(week, 6) ? shiftDay(week, 6) : today);
  const [amount, setAmount] = useState(line ? String(Number(line.dw.daily_rate)) : '');
  const [method, setMethod] = useState<'momo' | 'bank'>('momo');
  const [bank, setBank] = useState('');
  const [covers, setCovers] = useState<'days' | 'balance'>('days');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const n = Number(amount);
  const daysCovered = line && Number(line.dw.daily_rate) ? n / Number(line.dw.daily_rate) : 0;
  const hasBalance = !!line && line.money.carriedLeft > 0;

  const save = async () => {
    if (!line || !n) return;
    setSaving(true); setError('');
    const { error } = await supabase.from('driver_deposits').insert({ driver_id: line.dw.driver_id, amount: n, paid_date: date, payment_method: method, bank_name: method === 'bank' ? bank.trim() || null : null, covers: hasBalance ? covers : 'days', created_by: profile?.id });
    setSaving(false);
    if (error) { setError(error.message); return; }
    qc.invalidateQueries({ queryKey: ['recovery-week', week] });
    onClose();
  };

  return (
    <Modal open onClose={onClose} title="Record a payment" subtitle={`Week of ${weekName(week)}`}>
      <div className="space-y-3">
        <label className="block space-y-1">
          <span className="text-caption font-medium text-fg-muted">Driver</span>
          <select className="input" value={driverId} onChange={(e) => { setDriverId(e.target.value); const l = lines.find((x) => x.dw.driver_id === e.target.value); if (l) setAmount(String(Number(l.dw.daily_rate))); }}>
            <option value="">Choose…</option>
            {[...lines].sort((a, b) => a.name.localeCompare(b.name)).map((l) => <option key={l.dw.driver_id} value={l.dw.driver_id}>{l.name} · {l.dw.plate ?? 'no car'}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-caption font-medium text-fg-muted">Amount (RWF)</span>
            <input className="input tabular-nums" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))} />
          </label>
          <label className="block space-y-1">
            <span className="text-caption font-medium text-fg-muted">Paid on</span>
            <DateInput value={date} onChange={setDate} min={week} max={shiftDay(week, 6)} />
          </label>
        </div>
        <div className="flex gap-1.5">
          {(['momo', 'bank'] as const).map((x) => <button key={x} onClick={() => setMethod(x)} className={`flex-1 rounded-lg border px-3 h-9 text-body ${method === x ? 'border-accent bg-accent/10 font-semibold' : 'border-line hover:bg-hover'}`}>{x === 'momo' ? 'MoMo' : 'Bank'}</button>)}
        </div>
        {method === 'bank' && <input className="input" placeholder="Which bank" value={bank} onChange={(e) => setBank(e.target.value)} />}
        {hasBalance && (
          <div className="rounded-lg border border-line p-3 space-y-2">
            <p className="text-body font-medium">{line!.name.split(' ')[0]} carries {rwf(line!.money.carriedLeft)} from before. This payment covers:</p>
            <div className="flex gap-1.5">
              <button onClick={() => setCovers('days')} className={`flex-1 rounded-lg border px-3 py-2 text-body ${covers === 'days' ? 'border-accent bg-accent/10 font-semibold' : 'border-line hover:bg-hover'}`}>This week's days</button>
              <button onClick={() => setCovers('balance')} className={`flex-1 rounded-lg border px-3 py-2 text-body ${covers === 'balance' ? 'border-accent bg-accent/10 font-semibold' : 'border-line hover:bg-hover'}`}>The balance from before</button>
            </div>
          </div>
        )}
        {line && n > 0 && covers === 'days' && <p className="text-caption text-fg-muted">Covers {daysCovered >= 1 ? `${Math.floor(daysCovered)} day${Math.floor(daysCovered) === 1 ? '' : 's'}` : ''}{daysCovered % 1 ? `${daysCovered >= 1 ? ' and ' : ''}${rwf(n % Number(line.dw.daily_rate))} of a day` : ''} at {rwf(Number(line.dw.daily_rate))} a day.</p>}
        {error && <p className="text-caption text-danger flex items-center gap-1"><AlertTriangle size={13} /> {error}</p>}
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!line || !n || saving || (method === 'bank' && !bank.trim())} onClick={save}>{saving ? 'Saving…' : 'Record'}</button>
        </div>
      </div>
    </Modal>
  );
}
