import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Banknote, CarFront, CalendarCheck, CalendarPlus, Check, ChevronLeft, ChevronRight, Gavel, Lock, Plus, Search, SlidersHorizontal, Unlock, UserMinus, UserPlus, Wallet, X } from 'lucide-react';
import { WeekDriverModal } from './RecoveryWeeksPage';
import { AddToWeekModal, DayMenu, useRefreshClosing, WeekPicker } from './weekTools';
import { supabase } from '../../lib/supabase';
import { canRecordDriverMoney, useAccess } from '../../os/access';
import { todayStr } from '../../lib/utils';
import { shiftDay } from '../../lib/fleet';
import { usePeek } from '../../os/peek';
import { Box, EmptyState, Label, PageHeader, rwf, StatCard, StatGrid } from '../../ui/kit';
import Modal from '../../components/Modal';
import DateInput from '../../components/DateInput';
import {
  ADJUST_FIELDS, Adjustment, DAY_KIND_LABEL, FIRST_RECOVERY_WEEK, DayCell, dayNum, dayShort, k, RecoveryWeek, sundayOf, useRecoveryWeek, useRecoveryWeeks,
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
  if (!week || !meta) return <NoWeek canOpen={canRecordDriverMoney(access)} />;
  const idx = weeks.findIndex((w) => w.week_start === week);
  return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader icon={Wallet} title={`Week of ${weekName(week)}`}
        labels={meta.status === 'open' ? <Label tone="success">Open</Label> : <Label tone="neutral" icon={Lock}>Closed</Label>}
        subtitle="Every driver of the week, day by day. Payments are spread over the days at each driver's rate."
        actions={<>
          <button className="btn-ghost px-2" aria-label="Week before" disabled={idx >= weeks.length - 1} onClick={() => setWeek(weeks[idx + 1].week_start)}><ChevronLeft size={16} /></button>
          <button className="btn-ghost px-2" aria-label="Week after" disabled={idx <= 0} onClick={() => setWeek(weeks[idx - 1].week_start)}><ChevronRight size={16} /></button>
          <WeekPicker week={week} weeks={weeks} onPick={setWeek} />
          {meta.status === 'closed' && access.isMd && idx === 0 && <button className="btn-secondary" onClick={async () => {
            const reason = window.prompt('Why reopen this week? (saved with it)');
            if (!reason) return;
            const { error } = await supabase.rpc('recovery_reopen_week', { p_week: week, p_reason: reason });
            if (error) window.alert(error.message);
            qc.invalidateQueries();
          }}><Unlock size={14} /> Reopen</button>}
          {canRecordDriverMoney(access) && <Link to="/recovery/weeks" className="btn-secondary"><CalendarPlus size={14} /> Open & close weeks</Link>}
        </>} />
      <WeekGrid key={week} week={week} meta={meta} />
    </div>
  );
}

function NoWeek({ canOpen }: { canOpen: boolean }) {
  const sunday = sundayOf(todayStr());
  return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader icon={Wallet} title="Recovery" subtitle="Driver money, week by week (Sunday to Saturday)." />
      <div className="card p-8 text-center max-w-xl mx-auto">
        <CalendarPlus size={30} className="mx-auto text-fg-subtle" />
        <p className="text-h3 font-semibold mt-3">No week is open</p>
        <p className="text-body text-fg-muted mt-1">{canOpen ? 'Open the week to confirm every driver, their car, their daily rate and what they carry in. Then payments can be recorded.' : 'Fleet, Finance or Recovery opens the week; it shows here once it is open.'}</p>
        {canOpen && <Link to={`/recovery/weeks?open=${sunday}`} className="btn-primary mt-4 inline-flex"><CalendarPlus size={14} /> Open the week of {weekName(sunday)}</Link>}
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
  const text = c.state === 'none' ? '·' : c.state === 'excused' ? DAY_KIND_LABEL[c.note!.kind] : c.state === 'paid' ? (c.note?.kind === 'counted' ? 'Paid' : k(c.paid)) : c.state === 'part' ? k(c.paid) : c.state === 'unpaid' ? (c.note ? DAY_KIND_LABEL[c.note.kind] : '0') : '';
  return (
    <span title={title} className={`flex h-9 min-w-[44px] flex-col items-center justify-center rounded-md text-[11px] font-semibold leading-tight tabular-nums ${CELL[c.state]}`}>
      {c.state === 'paid' && <Check size={11} />}
      <span className="truncate max-w-[52px]">{text}</span>
    </span>
  );
}

type Filter = 'all' | 'behind' | 'ok' | 'fines' | 'new';
type Sort = 'owed' | 'name' | 'car';

/** Stopped: left during the week, not driving at all, or their contract ended. */
const isStopped = (l: WeekLine) => !!l.dw.left_on || l.driver?.contract_status === 'ended';
/** Missing a car: still in the week but no car in Kivu Daily. Not charged; Recovery decides what happens. */
const isMissingCar = (l: WeekLine) => !isStopped(l) && !l.driver?.vehicle_id;
const daysBehind = (l: WeekLine) => { const r = Number(l.dw.daily_rate); return r > 0 && l.money.owesNow > 0 ? l.money.owesNow / r : 0; };
const behindText = (d: number) => (d >= 1 ? `${Math.floor(d)}${d % 1 >= 0.5 ? '½' : ''} day${Math.floor(d) === 1 && d % 1 < 0.5 ? '' : 's'}` : 'part of a day');

function Owes({ l }: { l: WeekLine }) {
  const o = l.money.owesNow;
  if (o > 0) return <div className="text-right"><p className="font-semibold text-danger tabular-nums whitespace-nowrap">{rwf(o)}</p><p className="text-caption text-fg-muted whitespace-nowrap">{behindText(daysBehind(l))} behind</p></div>;
  if (o < 0) return <div className="text-right"><p className="font-semibold text-success tabular-nums whitespace-nowrap">+{rwf(-o)}</p><p className="text-caption text-fg-muted">ahead</p></div>;
  return <div className="text-right"><Label tone="success" icon={Check}>Paid up</Label></div>;
}

/** The week as seven small squares, for phones where the day columns don't fit. */
function MiniDays({ l }: { l: WeekLine }) {
  return (
    <span className="mt-1 flex gap-0.5 md:hidden">
      {l.money.days.map((c) => <span key={c.day} className={`h-2 w-4 rounded-sm ${c.state === 'paid' ? 'bg-success' : c.state === 'part' ? 'bg-attention' : c.state === 'unpaid' ? 'bg-danger/70' : c.state === 'excused' ? 'bg-fg-subtle/40' : 'bg-line'}`} />)}
    </span>
  );
}

function WeekGrid({ week, meta }: { week: string; meta: RecoveryWeek }) {
  const { data, isLoading } = useRecoveryWeek(week);
  const access = useAccess();
  const peek = usePeek();
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('owed');
  const [q, setQ] = useState('');
  const [params, setParams] = useSearchParams();
  const [openLine, setOpenLineRaw] = useState<string | null>(params.get('driver'));
  const setOpenLine = (id: string | null) => {
    setOpenLineRaw(id);
    if (!id && params.get('driver')) { const n = new URLSearchParams(params); n.delete('driver'); setParams(n, { replace: true }); }
  };
  const [paying, setPaying] = useState<WeekLine | 'pick' | null>(null);
  const [editing, setEditing] = useState<WeekLine | null>(null);
  const [adding, setAdding] = useState(false);
  const [dayOf, setDayOf] = useState<{ line: WeekLine; cell: DayCell } | null>(null);
  const [adjusting, setAdjusting] = useState<WeekLine | null>(null);
  const today = todayStr();
  const lines = useMemo(() => (data ? weekLines(data, today) : []), [data, today]);
  const days = weekDays(week);
  const qc = useQueryClient();
  // IT sees the week but records nothing (recovery_staff(), 18 Dec 2026).
  const staff = canRecordDriverMoney(access);
  const editable = meta.status === 'open' && staff;
  // Payments, day reasons and drivers can be recorded in any week from the first, closed ones too (logged).
  const closed = meta.status === 'closed';
  const recordable = staff && week >= FIRST_RECOVERY_WEEK;
  const markDirty = useRefreshClosing(week, meta, data);
  const saved = () => { markDirty(); qc.invalidateQueries({ queryKey: ['recovery-week', week] }); };

  if (isLoading || !data) return <div className="space-y-2">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-12 rounded-lg" />)}</div>;

  const missing = lines.filter(isMissingCar);
  const active = lines.filter((l) => !isStopped(l) && !isMissingCar(l));
  const stopped = lines.filter(isStopped);
  const behind = active.filter((l) => l.money.owesNow > 0);
  const withFines = active.filter((l) => l.fines.length > 0);
  const fresh = active.filter((l) => !!l.dw.joined_on);
  const matches = (l: WeekLine) => !q || `${l.name} ${l.dw.plate ?? ''} ${l.driver?.phone ?? ''}`.toLowerCase().includes(q.toLowerCase().trim());
  const sorter = (a: WeekLine, b: WeekLine) => sort === 'name' ? a.name.localeCompare(b.name)
    : sort === 'car' ? (a.dw.plate ?? '~').localeCompare(b.dw.plate ?? '~') || a.name.localeCompare(b.name)
    : b.money.owesNow - a.money.owesNow || a.name.localeCompare(b.name);
  const shown = (filter === 'behind' ? behind : filter === 'ok' ? active.filter((l) => l.money.owesNow <= 0) : filter === 'fines' ? withFines : filter === 'new' ? fresh : active)
    .filter(matches).sort(sorter);
  const stoppedShown = stopped.filter(matches).sort((a, b) => b.money.owesNow - a.money.owesNow);

  const sum = (ls: WeekLine[], f: (l: WeekLine) => number) => ls.reduce((s, l) => s + f(l), 0);
  const collected = sum(lines, (l) => l.money.paid);
  const dueToDate = sum(lines, (l) => l.money.expectedToDate);
  const dueWeek = sum(lines, (l) => l.money.expected);
  const owedActive = sum(behind, (l) => l.money.owesNow);
  const owedStopped = sum([...stopped, ...missing], (l) => Math.max(l.money.owesNow, 0));
  const carriedLeft = sum(lines, (l) => l.money.carriedLeft);
  const fineLeft = data.fines.reduce((s, f) => s + f.left, 0);
  const overdueFines = data.fines.filter((f) => f.overdue).length;
  const margin = collected - data.ownerPayouts;
  const inWeek = today >= week && today <= weekEnd(week);
  const todayDue = active.filter((l) => l.money.days.find((c) => c.day === today)?.due);
  const todayPaid = todayDue.filter((l) => { const c = l.money.days.find((x) => x.day === today)!; return c.state === 'paid'; });
  const collectedToday = data.payments.filter((p) => p.paid_date === today).reduce((s, p) => s + Number(p.amount), 0);
  const pct = dueToDate > 0 ? Math.min(100, Math.round((collected / dueToDate) * 100)) : 100;
  const line = lines.find((l) => l.dw.driver_id === openLine) ?? null;
  const waiting = lines.filter((l) => l.pending);
  const paidOn = (d: string) => data.payments.filter((p) => p.paid_date === d).reduce((s, p) => s + Number(p.amount), 0);
  // Promises due today (or missed): the next payment date or the date they promised to clear what they
  // carried in has come, they still owe, and nothing came in today.
  const promises = inWeek ? [...active, ...stopped].map((l) => {
    const next = l.dw.next_payment_on && l.dw.next_payment_on <= today && l.money.owesNow > 0 ? l.dw.next_payment_on : null;
    const clear = l.dw.carried_promise && l.dw.carried_promise <= today && l.money.carriedLeft > 0 ? l.dw.carried_promise : null;
    const on = [next, clear].filter(Boolean).sort()[0] ?? null;
    const paidToday = l.pays.some((p) => p.paid_date === today);
    return on && !paidToday ? { l, on, what: clear && (!next || clear <= next) ? 'to clear what they carried in' : 'their next payment' } : null;
  }).filter((x): x is { l: WeekLine; on: string; what: string } => !!x).sort((a, b) => a.on.localeCompare(b.on) || b.l.money.owesNow - a.l.money.owesNow) : [];

  const tag = (on: boolean) => `px-3 h-8 rounded-[10px] text-sm font-medium ${on ? 'bg-navy-800 text-white dark:bg-white/15' : 'text-fg-muted hover:bg-hover'}`;

  return (
    <div className="space-y-4">
      {closed && recordable && (
        <div className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-inset px-4 py-3 text-body">
          <Lock size={16} className="text-fg-muted shrink-0" />
          <p className="flex-1">This week is closed. You can still click a day, record a payment or add a driver: each change is logged for Administration and the week's closing is worked out again. Later weeks' balances don't change by themselves.</p>
        </div>
      )}
      {meta.status === 'open' && today >= weekEnd(week) && staff && (
        <div className="rounded-card border border-attention/40 bg-attention/5 px-4 py-3 flex flex-wrap items-center gap-3">
          <CalendarCheck size={16} className="text-attention" />
          <p className="flex-1 text-body">It's the end of the week: record what's missing, then close it.</p>
          <Link to="/recovery/weeks" className="btn-primary">Close the week</Link>
        </div>
      )}
      {inWeek && (
        <Box title={`Promises due today${promises.length ? ` · ${promises.length}` : ''}`} icon={CalendarCheck} padded={false}>
          {promises.length ? (
            <ul className="divide-y divide-line-muted">
              {promises.map(({ l, on, what }) => (
                <li key={l.dw.id}><button onClick={() => setOpenLine(l.dw.driver_id)} className="w-full flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2.5 text-left hover:bg-hover">
                  <span className="font-medium text-fg">{l.name}</span>
                  <span className="text-caption text-fg-muted">{l.dw.plate ?? 'No car'} · promised {what}{on < today ? `, on ${dayShort(on)} ${dayNum(on)}` : ' today'}</span>
                  <span className="ml-auto flex items-center gap-2">
                    {on < today && <Label tone="danger">Missed</Label>}
                    <span className="text-body font-semibold tabular-nums text-danger">{rwf(Math.max(l.money.owesNow, l.money.carriedLeft))}</span>
                  </span>
                </button></li>
              ))}
            </ul>
          ) : <p className="px-4 py-3 text-body text-fg-muted">No promise is due today: every driver who promised a payment for today has paid, or nobody promised one.</p>}
        </Box>
      )}
      {waiting.length > 0 && (
        <div className="rounded-card border border-attention/40 bg-attention/5 px-4 py-3 space-y-2">
          <p className="text-body font-medium flex items-center gap-2"><SlidersHorizontal size={15} className="text-attention" />
            {waiting.length === 1 ? 'One adjustment waits' : `${waiting.length} adjustments wait`} {access.isMd ? 'for you to approve' : 'for Administration to approve'}. The table shows the numbers before them.</p>
          <div className="flex flex-wrap gap-1.5">
            {waiting.map((l) => <button key={l.dw.id} onClick={() => setOpenLine(l.dw.driver_id)} className="rounded-full border border-line bg-surface px-3 h-8 text-body hover:bg-hover">{l.name}</button>)}
          </div>
        </div>
      )}

      {/* The week at a glance: how much came in against what was due, and today. */}
      <section className="card p-4 space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-caption text-fg-muted">Collected this week</p>
            <p className="text-[28px] font-semibold leading-tight tabular-nums">{rwf(collected)}</p>
            <p className="text-caption text-fg-muted">of {rwf(dueToDate)} due up to yesterday · {rwf(dueWeek)} for the whole week</p>
          </div>
          {inWeek && (
            <div className="rounded-lg bg-inset px-3 py-2 text-right">
              <p className="text-caption text-fg-muted">Today, {dayShort(today)} {dayNum(today)}</p>
              <p className="text-body"><b className="tabular-nums">{rwf(collectedToday)}</b> came in today</p>
              <p className="text-caption text-fg-muted">{todayPaid.length} of {todayDue.length} drivers have today covered</p>
            </div>
          )}
        </div>
        <div>
          <div className="h-2.5 rounded-full bg-inset overflow-hidden"><div className={`h-full rounded-full ${pct >= 100 ? 'bg-success' : pct >= 80 ? 'bg-attention' : 'bg-danger'}`} style={{ width: `${pct}%` }} /></div>
          <p className="mt-1 text-caption text-fg-muted">{pct}% of what was due up to yesterday{dueToDate > collected ? ` · ${rwf(dueToDate - collected)} short` : ''}</p>
        </div>
        <div className="flex items-end gap-1 pt-1">
          {days.map((d) => {
            const got = paidOn(d); const max = Math.max(...days.map(paidOn), 1);
            return (
              <div key={d} className="flex-1 text-center" title={`${dayShort(d)} ${dayNum(d)}: ${rwf(got)}`}>
                <p className="text-[10px] tabular-nums text-fg-muted">{got ? k(got) : ''}</p>
                <div className="mx-auto mt-0.5 flex h-10 w-full max-w-[44px] items-end rounded-sm bg-inset"><div className={`w-full rounded-sm ${d === today ? 'bg-accent' : 'bg-accent/50'}`} style={{ height: `${(got / max) * 100}%` }} /></div>
                <p className={`mt-0.5 text-[11px] ${d === today ? 'font-semibold text-fg' : 'text-fg-subtle'}`}>{dayShort(d)}</p>
              </div>
            );
          })}
        </div>
      </section>

      <StatGrid cols={4}>
        <StatCard label="Owed now" value={rwf(owedActive)} tone={owedActive ? 'danger' : 'success'} sub={`${behind.length} of ${active.length} drivers behind${owedStopped ? ` · +${rwf(owedStopped)} from stopped` : ''}`} onClick={() => setFilter('behind')} />
        <StatCard label="Old balances left" value={rwf(carriedLeft)} sub="Carried in from weeks before, not paid yet" tone={carriedLeft ? 'attention' : 'success'} />
        <StatCard label="Fines not paid" value={rwf(fineLeft)} tone={overdueFines ? 'danger' : fineLeft ? 'attention' : 'success'} sub={overdueFines ? `${overdueFines} past their 2 days` : `${withFines.length} drivers`} onClick={() => setFilter('fines')} />
        <StatCard label="After owners' payouts" value={rwf(margin)} tone={margin >= 0 ? 'success' : 'danger'} sub={`Owners this week: ${rwf(data.ownerPayouts)}`} />
      </StatGrid>

      <Box padded={false}
        title={<div className="flex flex-wrap items-center gap-1">
          {([['all', 'Driving', active.length], ['behind', 'Behind', behind.length], ['ok', 'Paid up', active.length - behind.length], ['fines', 'Fines', withFines.length], ['new', 'New', fresh.length]] as const)
            .filter(([key, , n]) => key === 'all' || n > 0 || filter === key).map(([key, label, n]) => (
            <button key={key} onClick={() => setFilter(key)} className={tag(filter === key)}>
              {label} <span className={filter === key ? 'text-white/70' : 'text-fg-subtle'}>{n}</span>
            </button>
          ))}
        </div>}
        right={<div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
            <input className="input pl-8 h-8 w-40" placeholder="Driver, plate, phone" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="input h-8 w-auto text-sm" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
            <option value="owed">Most owed first</option><option value="name">By name</option><option value="car">By car</option>
          </select>
          {recordable && <button className="btn-secondary" onClick={() => setAdding(true)}><UserPlus size={14} /> Add a driver</button>}
          {recordable && <button className="btn-primary" onClick={() => setPaying('pick')}><Banknote size={14} /> Record a payment</button>}
        </div>}>
        {active.length === 0 ? <EmptyState title="No drivers driving this week" /> : shown.length === 0 ? <EmptyState icon={Search} title="Nobody matches" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-body">
              <thead>
                <tr className="text-micro uppercase tracking-wide text-fg-subtle border-b border-line">
                  <th className="px-4 py-2 text-left font-semibold sticky left-0 bg-surface z-10">Driver</th>
                  <th className="px-2 py-2 text-right font-semibold hidden lg:table-cell">Old balance</th>
                  {days.map((d) => <th key={d} className={`px-0.5 py-2 text-center font-semibold hidden md:table-cell ${d === today ? 'text-fg' : ''}`}><span className={d === today ? 'rounded-md bg-accent/15 px-1.5 py-0.5' : ''}>{dayShort(d)} {dayNum(d)}</span></th>)}
                  <th className="px-2 py-2 text-right font-semibold">Paid</th>
                  <th className="px-4 py-2 text-right font-semibold">Owes now</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((l) => (
                  <tr key={l.dw.id} onClick={() => setOpenLine(l.dw.driver_id)} className="group border-b border-line last:border-0 cursor-pointer hover:bg-hover/40">
                    <td className={`px-4 py-2 sticky left-0 z-10 bg-surface group-hover:bg-hover border-l-[3px] ${l.money.owesNow > 0 ? 'border-l-danger' : 'border-l-success'}`}>
                      <p className="font-medium truncate max-w-[210px]">{l.name}</p>
                      <p className="text-caption text-fg-muted">{l.dw.plate ?? 'No car'} · {k(Number(l.dw.daily_rate))}/day</p>
                      <p className="flex flex-wrap gap-1 mt-0.5 empty:hidden">
                        {l.dw.joined_on && <Label tone="info">New from {dayShort(l.dw.joined_on)}</Label>}
                        {l.fines.length > 0 && <Label tone="danger" icon={Gavel}>Fine {k(l.fines.reduce((s, f) => s + f.left, 0))}</Label>}
                        {l.pending && <Label tone="attention">Adjustment waiting</Label>}
                        {!!Number(l.dw.adjustment ?? 0) && <Label tone="neutral">Adjusted</Label>}
                      </p>
                      <MiniDays l={l} />
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums hidden lg:table-cell">
                      {Number(l.dw.carried) > 0 ? <span className={l.money.carriedLeft > 0 ? 'text-danger' : 'text-success'}>{l.money.carriedLeft > 0 ? k(l.money.carriedLeft) : <Check size={13} className="inline" />}<span className="text-fg-subtle"> / {k(Number(l.dw.carried))}</span></span>
                        : Number(l.dw.carried) < 0 ? <span className="text-success">+{k(-Number(l.dw.carried))}</span> : <span className="text-fg-subtle">—</span>}
                    </td>
                    {l.money.days.map((c) => (
                      <td key={c.day} className={`px-0.5 py-2 hidden md:table-cell ${c.day === today ? 'bg-accent/5' : ''}`}>
                        {recordable && c.state !== 'none'
                          ? <button className="block w-full rounded-md hover:ring-2 hover:ring-accent/40" title="Record this day" onClick={(e) => { e.stopPropagation(); setDayOf({ line: l, cell: c }); }}><Day c={c} /></button>
                          : <Day c={c} />}
                      </td>
                    ))}
                    <td className="px-2 py-2 text-right tabular-nums">{rwf(l.money.paid)}<p className="text-caption text-fg-muted">{l.money.daysPaid}/{l.money.daysDue} days</p></td>
                    <td className="px-4 py-2"><Owes l={l} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-line text-caption text-fg-muted">
                  <td className="px-4 py-2 font-semibold sticky left-0 bg-surface">Paid each day (everyone)</td>
                  <td className="hidden lg:table-cell" />
                  {days.map((d) => <td key={d} className={`px-0.5 py-2 text-center tabular-nums hidden md:table-cell ${d === today ? 'font-semibold text-fg' : ''}`}>{paidOn(d) ? k(paidOn(d)) : '—'}</td>)}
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

      {missing.length > 0 && (
        <Box padded={false} title={<span className="flex items-center gap-2"><CarFront size={15} className="text-attention" /> Missing a car <span className="text-fg-subtle font-normal">{missing.length}</span></span>}
          right={<span className="text-caption text-fg-muted">No days are charged while a driver has no car</span>}>
          <ul className="divide-y divide-line">
            {missing.filter(matches).map((l) => {
              const first = l.money.days.find((c) => c.note?.kind === 'no_car')?.day;
              return (
                <li key={l.dw.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <button className="min-w-0 flex-1 text-left" onClick={() => setOpenLine(l.dw.driver_id)}>
                    <p className="font-medium">{l.name}</p>
                    <p className="text-caption text-fg-muted">{first ? (first === week ? 'No car all week' : `No car from ${dayShort(first)} ${dayNum(first)}`) : 'Car taken off: not charged from tomorrow'}{l.driver?.phone ? ` · ${l.driver.phone}` : ''}</p>
                  </button>
                  <div className="text-right">{l.money.owesNow > 0 ? <><p className="font-semibold text-danger tabular-nums">{rwf(l.money.owesNow)}</p><p className="text-caption text-fg-muted">still owed</p></> : l.money.owesNow < 0 ? <><p className="font-semibold text-success tabular-nums">+{rwf(-l.money.owesNow)}</p><p className="text-caption text-fg-muted">ahead</p></> : <Label tone="success">Owes nothing</Label>}</div>
                  {editable && <div className="flex flex-wrap gap-1.5 w-full sm:w-auto">
                    {access.in('fleet', 'it', 'finance') || access.isMd ? <Link to="/fleet/cars" className="btn-secondary"><CarFront size={14} /> Put on a car</Link> : null}
                    <button className="btn-secondary" onClick={() => peek.open({ type: 'driver', id: l.dw.driver_id, label: l.name })}>Put on hold or end contract</button>
                    <button className="btn-ghost" onClick={() => setEditing(l)}><UserMinus size={14} /> Stopped driving</button>
                  </div>}
                </li>
              );
            })}
          </ul>
        </Box>
      )}

      {stopped.length > 0 && (
        <Box padded={false} title={<span className="flex items-center gap-2"><UserMinus size={15} className="text-fg-muted" /> Stopped this week <span className="text-fg-subtle font-normal">{stopped.length}</span></span>}
          right={owedStopped > 0 ? <span className="text-caption text-fg-muted">Still owe <b className="text-danger">{rwf(owedStopped)}</b></span> : undefined}>
          <div className="overflow-x-auto">
            <table className="w-full text-body">
              <thead>
                <tr className="text-micro uppercase tracking-wide text-fg-subtle border-b border-line">
                  <th className="px-4 py-2 text-left font-semibold">Driver</th>
                  <th className="px-2 py-2 text-left font-semibold">Stopped</th>
                  <th className="px-2 py-2 text-left font-semibold hidden md:table-cell">Why</th>
                  <th className="px-2 py-2 text-right font-semibold hidden sm:table-cell">Paid this week</th>
                  <th className="px-4 py-2 text-right font-semibold">Still owes</th>
                </tr>
              </thead>
              <tbody>
                {stoppedShown.map((l) => {
                  const before = !!l.dw.left_on && l.dw.left_on < l.dw.week_start;
                  return (
                    <tr key={l.dw.id} onClick={() => setOpenLine(l.dw.driver_id)} className="border-b border-line last:border-0 cursor-pointer hover:bg-hover/40">
                      <td className="px-4 py-2"><p className="font-medium">{l.name}</p><p className="text-caption text-fg-muted">{l.dw.plate ?? 'No car'}{l.driver?.contract_status === 'ended' ? ' · contract ended' : ''}</p></td>
                      <td className="px-2 py-2 whitespace-nowrap">{before ? <span className="text-fg-muted">Before this week</span> : l.dw.left_on ? `After ${dayShort(l.dw.left_on)} ${dayNum(l.dw.left_on)}` : <span className="text-fg-muted">—</span>}</td>
                      <td className="px-2 py-2 hidden md:table-cell text-fg-muted max-w-[280px] truncate">{l.dw.left_reason ?? '—'}</td>
                      <td className="px-2 py-2 text-right tabular-nums hidden sm:table-cell">{l.money.paid ? rwf(l.money.paid) : <span className="text-fg-subtle">—</span>}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{l.money.owesNow > 0 ? <span className="font-semibold text-danger">{rwf(l.money.owesNow)}</span> : <Label tone="success">Nothing</Label>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Box>
      )}

      {line && <DriverPanel line={line} week={week} editable={editable} recordable={recordable} isMd={access.isMd} people={data.people} onClose={() => setOpenLine(null)} onPay={() => setPaying(line)} onStop={() => { setOpenLine(null); setEditing(line); }} onAdjust={() => setAdjusting(line)} onDay={(cell) => setDayOf({ line, cell })} />}
      {dayOf && <DayMenu line={lines.find((x) => x.dw.driver_id === dayOf.line.dw.driver_id) ?? dayOf.line} cell={dayOf.cell} week={week} closed={closed} onClose={() => setDayOf(null)} onSaved={() => { setDayOf(null); saved(); }} />}
      {adding && <AddToWeekModal week={week} data={data} closed={closed} onClose={() => setAdding(false)} onSaved={saved} />}
      {adjusting && <AdjustModal line={adjusting} week={week} isMd={access.isMd} onClose={() => setAdjusting(null)} />}
      {editing && <WeekDriverModal week={week} row={editing.dw} name={editing.name}
        drivers={[...data.drivers.values()].filter((d) => !lines.some((l) => l.dw.driver_id === d.id))} cars={data.cars} onClose={() => setEditing(null)} />}
      {paying && <PaymentModal lines={lines} initial={paying === 'pick' ? null : paying} week={week} onClose={() => setPaying(null)} onSaved={markDirty} />}
    </div>
  );
}

// ------------------------------------------------------------ one driver

function DriverPanel({ line, week, editable, recordable, isMd, people, onClose, onPay, onStop, onAdjust, onDay }: { line: WeekLine; week: string; editable: boolean; recordable: boolean; isMd: boolean; people: Map<string, string>; onClose: () => void; onPay: () => void; onStop: () => void; onAdjust: () => void; onDay: (c: DayCell) => void }) {
  const m = line.money;
  return (
    <Modal open onClose={onClose} title={line.name} subtitle={`${line.dw.plate ?? 'No car'} · ${rwf(Number(line.dw.daily_rate))} a day · week of ${weekName(week)}`} maxWidth="max-w-2xl">
      <div className="space-y-4">
        <div className="grid grid-cols-7 gap-1">
          {m.days.map((c) => (
            <button key={c.day} disabled={!recordable || c.state === 'none'} onClick={() => onDay(c)} className="text-center space-y-1 disabled:cursor-default">
              <span className="block text-micro text-fg-subtle uppercase">{dayShort(c.day)} {dayNum(c.day)}</span>
              <Day c={c} />
            </button>
          ))}
        </div>
        {recordable && <p className="text-caption text-fg-muted">Tap a day to record it: paid, or the reason it wasn't (garage, battery, day off…).</p>}

        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-body">
          {[
            ['Carried in', Number(line.dw.carried) ? rwf(Number(line.dw.carried)) : '—'],
            ['This week', rwf(m.expected)],
            ['Paid', rwf(m.paid)],
            ...(m.adjustment ? [['Adjustment', `${m.adjustment > 0 ? '+' : '−'}${rwf(Math.abs(m.adjustment))}`]] : []),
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

        {line.adjustments.length > 0 && <Adjustments list={line.adjustments} isMd={isMd} people={people} week={week} />}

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
          {editable && <button className="btn-secondary" onClick={onAdjust} disabled={!!line.pending} title={line.pending ? 'An adjustment already waits for Administration' : undefined}><SlidersHorizontal size={14} /> Adjust</button>}
          {editable && <button className="btn-secondary" onClick={onStop}><UserMinus size={14} /> {line.dw.left_on ? `Stopped ${line.dw.left_on}` : 'Stopped driving'}</button>}
          {recordable && <button className="btn-primary" onClick={onPay}><Plus size={14} /> Record a payment</button>}
        </div>
      </div>
    </Modal>
  );
}

function PaymentModal({ lines, initial, week, onClose, onSaved }: { lines: WeekLine[]; initial: WeekLine | null; week: string; onClose: () => void; onSaved?: () => void }) {
  const qc = useQueryClient();
  const [driverId, setDriverId] = useState(initial?.dw.driver_id ?? '');
  const line = lines.find((l) => l.dw.driver_id === driverId) ?? null;
  const today = todayStr();
  const [date, setDate] = useState(today < week ? week : today > shiftDay(week, 6) ? shiftDay(week, 6) : today);
  const [amount, setAmount] = useState(line ? String(Number(line.dw.daily_rate)) : '');
  const [method, setMethod] = useState<'momo' | 'bank'>('momo');
  const [bank, setBank] = useState('');
  const [covers, setCovers] = useState<'days' | 'balance' | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const n = Number(amount);
  const daysCovered = line && Number(line.dw.daily_rate) ? n / Number(line.dw.daily_rate) : 0;
  const hasBalance = !!line && line.money.carriedLeft > 0;
  const pick = (id: string) => { setDriverId(id); setCovers(null); const l = lines.find((x) => x.dw.driver_id === id); if (l) setAmount(String(Number(l.dw.daily_rate))); };

  const save = async () => {
    if (!line || !n) return;
    setSaving(true); setError('');
    // Through Recovery's function: it also records into a closed week (logged).
    const { error } = await supabase.rpc('recovery_record_payment', { p_driver: line.dw.driver_id, p_day: date, p_amount: n, p_method: method, p_bank: method === 'bank' ? bank.trim() || null : null, p_covers: hasBalance ? covers ?? 'days' : 'days' });
    setSaving(false);
    if (error) { setError(error.message); return; }
    onSaved?.();
    qc.invalidateQueries({ queryKey: ['recovery-week', week] });
    onClose();
  };

  return (
    <Modal open onClose={onClose} title="Record a payment" subtitle={`Week of ${weekName(week)}`}>
      <div className="space-y-3">
        <div className="space-y-1">
          <span className="text-caption font-medium text-fg-muted">Driver</span>
          <DriverSearch lines={lines} value={line} onPick={pick} />
        </div>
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
          <div className={`rounded-lg border p-3 space-y-2 ${covers ? 'border-line' : 'border-attention/50 bg-attention/5'}`}>
            <p className="text-body font-medium">{line!.name.split(' ')[0]} carries {rwf(line!.money.carriedLeft)} from before. What does this payment pay?</p>
            <div className="grid grid-cols-2 gap-1.5">
              <button onClick={() => setCovers('balance')} className={`rounded-lg border px-3 py-2 text-left text-body ${covers === 'balance' ? 'border-accent bg-accent/10' : 'border-line hover:bg-hover'}`}>
                <span className="block font-semibold">The carried-in balance</span>
                <span className="block text-caption text-fg-muted">{rwf(line!.money.carriedLeft)} left to clear{line!.dw.carried_promise ? ` · promised by ${line!.dw.carried_promise}` : ''}</span>
              </button>
              <button onClick={() => setCovers('days')} className={`rounded-lg border px-3 py-2 text-left text-body ${covers === 'days' ? 'border-accent bg-accent/10' : 'border-line hover:bg-hover'}`}>
                <span className="block font-semibold">This week's days</span>
                <span className="block text-caption text-fg-muted">{rwf(Number(line!.dw.daily_rate))} a day</span>
              </button>
            </div>
            {!covers && <p className="text-caption text-attention">Choose one to record the payment.</p>}
            {covers === 'balance' && n > line!.money.carriedLeft && <p className="text-caption text-fg-muted">{rwf(n - line!.money.carriedLeft)} more than the balance: it goes to this week's days.</p>}
          </div>
        )}
        {line && n > 0 && (covers === 'days' || !hasBalance) && <p className="text-caption text-fg-muted">Covers {daysCovered >= 1 ? `${Math.floor(daysCovered)} day${Math.floor(daysCovered) === 1 ? '' : 's'}` : ''}{daysCovered % 1 ? `${daysCovered >= 1 ? ' and ' : ''}${rwf(n % Number(line.dw.daily_rate))} of a day` : ''} at {rwf(Number(line.dw.daily_rate))} a day.</p>}
        {error && <p className="text-caption text-danger flex items-center gap-1"><AlertTriangle size={13} /> {error}</p>}
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!line || !n || saving || (hasBalance && !covers) || (method === 'bank' && !bank.trim())} onClick={save}>{saving ? 'Saving…' : 'Record'}</button>
        </div>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------ finding a driver by typing

function DriverSearch({ lines, value, onPick }: { lines: WeekLine[]; value: WeekLine | null; onPick: (id: string) => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(!value);
  const [hi, setHi] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found = [...lines].sort((a, b) => a.name.localeCompare(b.name))
    .filter((l) => { const t = `${l.name} ${l.dw.plate ?? ''} ${(l.dw.plate ?? '').replace(/\s/g, '')} ${l.driver?.phone ?? ''}`.toLowerCase(); return words.every((w) => t.includes(w)); });
  useEffect(() => { setHi(0); }, [q]);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  if (value && !open) return (
    <div className="flex items-center gap-2 rounded-lg border border-line px-3 h-10">
      <span className="flex-1 truncate"><span className="font-medium">{value.name}</span> <span className="text-caption text-fg-muted">· {value.dw.plate ?? 'no car'}</span></span>
      <button className="link text-caption" onClick={() => { setQ(''); setOpen(true); }}>Change</button>
    </div>
  );
  const choose = (l: WeekLine) => { onPick(l.dw.driver_id); setOpen(false); setQ(''); };
  return (
    <div className="space-y-1">
      <div className="relative">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-fg-subtle" />
        <input ref={input} className="input pl-8" placeholder="Type a name, plate or phone" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, found.length - 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
            else if (e.key === 'Enter' && found[hi]) { e.preventDefault(); choose(found[hi]); }
            else if (e.key === 'Escape' && value) { e.stopPropagation(); setOpen(false); }
          }} />
        {value && <button className="absolute right-2 top-1/2 -translate-y-1/2 btn-ghost px-1.5 h-7" aria-label="Keep the driver" onClick={() => setOpen(false)}><X size={14} /></button>}
      </div>
      <ul className="max-h-56 overflow-y-auto rounded-lg border border-line divide-y divide-line" role="listbox">
        {found.length === 0 ? <li className="px-3 py-2 text-caption text-fg-muted">No driver of this week matches.</li> : found.map((l, i) => (
          <li key={l.dw.driver_id} role="option" aria-selected={i === hi}>
            <button onMouseEnter={() => setHi(i)} onClick={() => choose(l)} className={`w-full flex items-center gap-2 px-3 py-2 text-left text-body ${i === hi ? 'bg-hover' : ''}`}>
              <span className="flex-1 truncate font-medium">{l.name}</span>
              <span className="text-caption text-fg-muted">{l.dw.plate ?? 'no car'}</span>
              {l.money.owesNow > 0 && <span className="text-caption text-danger tabular-nums">owes {k(l.money.owesNow)}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ------------------------------------------------------------ adjusting a driver's week (the MD approves)

const fmtField = (key: string, v: number | undefined) => v === undefined ? '—' : key === 'adjustment' ? (v ? `${v > 0 ? '+' : '−'}${rwf(Math.abs(v))}` : '0') : rwf(v);

function AdjustModal({ line, week, isMd, onClose }: { line: WeekLine; week: string; isMd: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const now = { carried: Number(line.dw.carried), daily_rate: Number(line.dw.daily_rate), adjustment: Number(line.dw.adjustment ?? 0) };
  const [vals, setVals] = useState<Record<string, string>>({ carried: String(now.carried), daily_rate: String(now.daily_rate), adjustment: String(now.adjustment) });
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const changes = Object.fromEntries(ADJUST_FIELDS.filter((f) => vals[f.key] !== '' && vals[f.key] !== '-' && Number(vals[f.key]) !== now[f.key]).map((f) => [f.key, Number(vals[f.key])]));
  const changed = Object.keys(changes).length > 0;
  const after = { ...now, ...changes } as typeof now;
  const m = line.money;
  const owesAfter = after.carried + (m.expectedToDate / (now.daily_rate || 1)) * after.daily_rate - m.paid + after.adjustment;

  const send = async () => {
    setSaving(true); setError('');
    const { data, error } = await supabase.rpc('recovery_request_adjustment', { p_week: week, p_driver: line.dw.driver_id, p_changes: changes, p_reason: reason.trim() });
    setSaving(false);
    if (error) { setError(error.message); return; }
    qc.invalidateQueries({ queryKey: ['recovery-week', week] });
    window.alert(data === 'approved' ? 'Adjusted.' : 'Sent to Administration. The week changes when it is approved.');
    onClose();
  };

  return (
    <Modal open onClose={onClose} title={`Adjust ${line.name}'s week`} subtitle={isMd ? 'Your adjustment applies at once, and is recorded.' : 'Recorded and sent to Administration: nothing changes until it is approved.'}>
      <div className="space-y-3">
        <div className="rounded-lg border border-line divide-y divide-line">
          {ADJUST_FIELDS.map((f) => (
            <label key={f.key} className="flex items-center gap-3 px-3 py-2">
              <span className="flex-1">
                <span className="block text-body font-medium">{f.label}</span>
                <span className="block text-caption text-fg-muted">{f.key === 'carried' ? 'Owed from before (a minus is credit)' : f.key === 'daily_rate' ? 'What the driver pays a day this week' : '+ an extra charge, − a discount on this week'} · now {fmtField(f.key, now[f.key])}</span>
              </span>
              <input className={`input h-9 w-32 text-right tabular-nums ${changes[f.key] !== undefined ? 'border-accent' : ''}`} inputMode="numeric" value={vals[f.key]}
                onChange={(e) => setVals({ ...vals, [f.key]: e.target.value.replace(f.key === 'daily_rate' ? /[^\d]/g : /[^\d-]/g, '') })} />
            </label>
          ))}
        </div>
        <label className="block space-y-1">
          <span className="text-caption font-medium text-fg-muted">Why (required)</span>
          <textarea className="input min-h-[64px]" placeholder="e.g. Car was in the garage two days; the balance from the sheet was wrong…" value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        {changed && <p className="text-caption text-fg-muted">Owed now would go from <b>{rwf(m.owesNow)}</b> to <b>{rwf(Math.round(owesAfter))}</b>.</p>}
        {error && <p className="text-caption text-danger flex items-center gap-1"><AlertTriangle size={13} /> {error}</p>}
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!changed || !reason.trim() || saving} onClick={send}>{saving ? 'Saving…' : isMd ? 'Adjust' : 'Send to Administration'}</button>
        </div>
      </div>
    </Modal>
  );
}

function Adjustments({ list, isMd, people, week }: { list: Adjustment[]; isMd: boolean; people: Map<string, string>; week: string }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const decide = async (a: Adjustment, approve: boolean) => {
    const note = approve ? '' : window.prompt('Why not? (the person who asked sees it)') ?? null;
    if (note === null) return;
    setBusy(a.id);
    const { error } = await supabase.rpc('recovery_decide_adjustment', { p_id: a.id, p_approve: approve, p_note: note || null });
    setBusy(null);
    if (error) { window.alert(error.message); return; }
    qc.invalidateQueries({ queryKey: ['recovery-week', week] });
  };
  return (
    <div>
      <p className="text-micro font-semibold uppercase tracking-wide text-fg-subtle mb-1.5">Adjustments</p>
      <ul className="divide-y divide-line rounded-lg border border-line">
        {list.map((a) => (
          <li key={a.id} className={`px-3 py-2 space-y-1 ${a.status === 'pending' ? 'bg-attention/5' : ''}`}>
            <div className="flex flex-wrap items-center gap-2 text-body">
              {Object.entries(a.changes).map(([key, v]) => (
                <span key={key}>{ADJUST_FIELDS.find((f) => f.key === key)?.label}: <span className="text-fg-muted line-through">{fmtField(key, (a.before as Record<string, number>)[key])}</span> → <b>{fmtField(key, v)}</b></span>
              ))}
              <span className="flex-1" />
              {a.status === 'pending' ? <Label tone="attention">Waiting for Administration</Label> : a.status === 'approved' ? <Label tone="success">Approved</Label> : <Label tone="danger">Not approved</Label>}
            </div>
            <p className="text-caption text-fg-muted">{a.reason} · {people.get(a.requested_by ?? '') ?? 'Someone'}, {a.requested_at.slice(0, 10)}{a.decision_note ? ` · Administration: ${a.decision_note}` : ''}</p>
            {a.status === 'pending' && isMd && (
              <div className="flex justify-end gap-2 pt-1">
                <button className="btn-secondary" disabled={busy === a.id} onClick={() => decide(a, false)}>Don't approve</button>
                <button className="btn-primary" disabled={busy === a.id} onClick={() => decide(a, true)}><Check size={14} /> Approve</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
