import { ReactNode, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CarFront, Coins, FileWarning, Gauge, Headphones, ListTodo, Package, Target, Truck, Wallet } from 'lucide-react';
import { supabase, CallTicket, Task } from '../../lib/supabase';
import { addDays, today } from '../../lib/performance';
import { exemptMap, loadCommissions, summarise } from '../../lib/commissions';
import { usePapers, PAPER_LABEL } from '../../lib/papers';
import { useFleetTrips } from '../fleet/FleetWeekBoxes';
import { EntityLink } from '../../os/EntityLink';
import { Box, Label } from '../../ui/kit';

// Administration's morning look (dashboard review, Dec 2026).
// Scorecard: one line per department with its 3 key numbers against a goal,
//   green / amber / red, so the look takes 10 seconds. The goals below are
//   first guesses written in one place (GOALS) for Administration to change.
// Things that slipped: cars with no trip for 2 days, cases open more than 48
//   hours, commission and payment promises broken, papers expired, tasks
//   more than 3 days late. Each used to live on a different page.

export const GOALS = {
  carsWorkingPct: 90,       // of our cars working today
  paidUpPct: 90,            // of our drivers paid up
  solvedOnCallPct: 60,      // of today's calls solved on the call
  commissionPct: 90,        // of the 10% expected, collected (7 days)
  financeWaiting: 0,        // ledger entries waiting
  completionPct: 70,        // of today's trips completed
};

type Tone = 'success' | 'attention' | 'danger';
interface Num { label: string; value: string; goal: string; tone: Tone }
const pctTone = (v: number, goal: number): Tone => (v >= goal ? 'success' : v >= goal * 0.75 ? 'attention' : 'danger');
const zeroTone = (n: number, goal = 0): Tone => (n <= goal ? 'success' : n <= goal + 2 ? 'attention' : 'danger');
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const worst = (ns: Num[]): Tone => (ns.some((n) => n.tone === 'danger') ? 'danger' : ns.some((n) => n.tone === 'attention') ? 'attention' : 'success');
const DOT: Record<Tone, string> = { success: 'bg-success', attention: 'bg-attention', danger: 'bg-danger' };
const TEXT: Record<Tone, string> = { success: 'text-success', attention: 'text-attention', danger: 'text-danger' };
const kDay = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Africa/Kigali' });
const isOpen = (x: CallTicket) => ['open', 'in_progress', 'waiting_on_caller'].includes(x.status);

export interface PulseLite { carsWorking: number; cars: number; paidUp: number; drivers: number; openCases: number; overdueCases: number; pendingFinance: number; collected7: number; collectedPrev7: number }

export function Scorecard({ pulse, tickets, p0, itOpen }: { pulse: PulseLite | null; tickets: CallTicket[]; p0: number; itOpen: number }) {
  const t = today();
  const extra = useQuery({
    queryKey: ['md-scorecard', t], staleTime: 10 * 60_000,
    queryFn: async () => {
      const since = new Date(Date.parse(`${t}T00:00:00+02:00`)).toISOString();
      const [c, trips, fu, camp] = await Promise.all([
        loadCommissions(addDays(t, -6), t),
        supabase.from('platform_trips').select('status').gte('created_at', since),
        supabase.from('contacts').select('next_follow_up').lt('next_follow_up', t),
        supabase.from('campaigns').select('status'),
      ]);
      const s = summarise(c.trips, c.followups, [], exemptMap(c.trips)).total;
      const ts = (trips.data ?? []) as { status: string }[];
      return {
        commission: pct(s.byApp + s.paid, s.expected), commissionOwed: s.owed,
        tripsToday: ts.length, completed: ts.filter((x) => x.status === 'completed').length,
        followupsLate: (fu.data ?? []).length, campaignsLive: ((camp.data ?? []) as { status: string }[]).filter((x) => x.status === 'active').length,
      };
    },
  });
  if (!pulse) return <div className="h-40 skeleton rounded-card" />;
  const e = extra.data;
  const todays = tickets.filter((x) => kDay(x.created_at) === t);
  const solved = pct(todays.filter((x) => x.resolved_on_call).length, todays.length);
  const old48 = tickets.filter((x) => isOpen(x) && Date.now() - Date.parse(x.created_at) > 48 * 3600_000).length;
  const carsPct = pct(pulse.carsWorking, pulse.cars), paidPct = pct(pulse.paidUp, pulse.drivers);
  const rows: { key: string; label: string; icon: typeof Truck; to: string; nums: Num[] }[] = [
    { key: 'fleet', label: 'Fleet', icon: Truck, to: '/fleet', nums: [
      { label: 'Cars working', value: pulse.cars ? `${pulse.carsWorking}/${pulse.cars}` : '—', goal: `${GOALS.carsWorkingPct}%`, tone: pulse.cars ? pctTone(carsPct, GOALS.carsWorkingPct) : 'success' },
      { label: 'Drivers paid up', value: pulse.drivers ? `${paidPct}%` : '—', goal: `${GOALS.paidUpPct}%`, tone: pulse.drivers ? pctTone(paidPct, GOALS.paidUpPct) : 'success' },
      { label: 'Collected, 7 days', value: pulse.collectedPrev7 ? `${pulse.collected7 >= pulse.collectedPrev7 ? '▲' : '▼'} ${Math.abs(pct(pulse.collected7 - pulse.collectedPrev7, pulse.collectedPrev7))}%` : '—', goal: 'up on last week', tone: pulse.collected7 >= pulse.collectedPrev7 ? 'success' : pulse.collected7 >= pulse.collectedPrev7 * 0.9 ? 'attention' : 'danger' },
    ] },
    { key: 'calls', label: 'Call Center', icon: Headphones, to: '/call-center', nums: [
      { label: 'Solved on the call today', value: todays.length ? `${solved}%` : '—', goal: `${GOALS.solvedOnCallPct}%`, tone: todays.length ? pctTone(solved, GOALS.solvedOnCallPct) : 'success' },
      { label: 'No reply after 2 h', value: String(pulse.overdueCases), goal: '0', tone: zeroTone(pulse.overdueCases) },
      { label: 'Open over 48 h', value: String(old48), goal: '0', tone: zeroTone(old48) },
    ] },
    { key: 'money', label: 'Finance', icon: Wallet, to: '/finance', nums: [
      { label: 'Commission collected, 7 days', value: e ? `${e.commission}%` : '…', goal: `${GOALS.commissionPct}%`, tone: e ? pctTone(e.commission, GOALS.commissionPct) : 'success' },
      { label: 'Entries waiting', value: String(pulse.pendingFinance), goal: String(GOALS.financeWaiting), tone: zeroTone(pulse.pendingFinance, GOALS.financeWaiting) },
      { label: 'Commission to collect', value: e ? `${Math.round(e.commissionOwed).toLocaleString('en-US')} RWF` : '…', goal: '0', tone: e ? (e.commissionOwed < 1 ? 'success' : e.commissionOwed < 20000 ? 'attention' : 'danger') : 'success' },
    ] },
    { key: 'it', label: 'IT & Product', icon: Package, to: '/product', nums: [
      { label: 'Urgent (P0) open', value: String(p0), goal: '0', tone: zeroTone(p0) },
      { label: 'Trips completed today', value: e?.tripsToday ? `${pct(e.completed, e.tripsToday)}%` : '—', goal: `${GOALS.completionPct}%`, tone: e?.tripsToday ? pctTone(pct(e.completed, e.tripsToday), GOALS.completionPct) : 'success' },
      { label: 'Issues open', value: String(itOpen), goal: '—', tone: 'success' },
    ] },
    { key: 'growth', label: 'Growth', icon: Target, to: '/growth/campaigns', nums: [
      { label: 'Campaigns live', value: e ? String(e.campaignsLive) : '…', goal: '1 or more', tone: e ? (e.campaignsLive ? 'success' : 'attention') : 'success' },
      { label: 'Call-backs overdue', value: e ? String(e.followupsLate) : '…', goal: '0', tone: e ? zeroTone(e.followupsLate) : 'success' },
      { label: 'Trips today', value: e ? String(e.tripsToday) : '…', goal: '—', tone: 'success' },
    ] },
  ];
  return (
    <Box title="Departments against their goals" icon={Gauge} padded={false}>
      <ul className="divide-y divide-line-muted">
        {rows.map((r) => {
          const tone = worst(r.nums);
          return (
            <li key={r.key}>
              <Link to={r.to} className="grid grid-cols-1 md:grid-cols-[170px_1fr_1fr_1fr] gap-x-4 gap-y-1 items-center px-4 py-2.5 hover:bg-hover/50">
                <span className="flex items-center gap-2 font-medium text-body"><span className={`w-2.5 h-2.5 rounded-full ${DOT[tone]}`} /><r.icon size={15} className="text-fg-muted" />{r.label}</span>
                {r.nums.map((n) => (
                  <span key={n.label} className="min-w-0">
                    <span className="block text-caption text-fg-muted truncate">{n.label}</span>
                    <span className={`text-body font-semibold tabular-nums ${TEXT[n.tone]}`}>{n.value}</span> <span className="text-caption text-fg-subtle">goal {n.goal}</span>
                  </span>
                ))}
              </Link>
            </li>
          );
        })}
      </ul>
    </Box>
  );
}

type Slip = { key: string; icon: typeof Truck; text: ReactNode; sub: string; to?: string; tone: 'danger' | 'attention' };

export function Slipped({ tickets, tasks, names, vehicles }: { tickets: CallTicket[]; tasks: Task[]; names: Map<string, string>; vehicles: { id: string; plate_number: string }[] }) {
  const t = today();
  const trips = useFleetTrips(14);
  const paperQ = usePapers(0);
  const papers = useMemo(() => paperQ.data ?? [], [paperQ.data]);
  const promises = useQuery({
    queryKey: ['md-slipped-promises', t], staleTime: 10 * 60_000,
    queryFn: async () => {
      const [cf, pc] = await Promise.all([
        supabase.from('commission_followups').select('driver_name, outcome, promised_date, created_at').gte('day', addDays(t, -21)).order('created_at', { ascending: false }),
        supabase.from('driver_payment_calls').select('id, driver_id, broken_flagged_at, driver:drivers(full_name)').not('broken_flagged_at', 'is', null).gte('broken_flagged_at', new Date(Date.now() - 7 * 86400_000).toISOString()),
      ]);
      const latest = new Map<string, { driver_name: string; outcome: string; promised_date: string | null }>();
      for (const x of (cf.data ?? []) as { driver_name: string; outcome: string; promised_date: string | null }[]) { const k = x.driver_name.trim().toLowerCase(); if (!latest.has(k)) latest.set(k, x); }
      return {
        commission: [...latest.values()].filter((x) => x.outcome === 'promised' && x.promised_date && x.promised_date < t),
        payment: (pc.data ?? []) as unknown as { id: string; driver_id: string; driver: { full_name: string } | null }[],
      };
    },
  });
  const items = useMemo(() => {
    const out: Slip[] = [];
    // Cars with no completed trip for 2 days (only once the trips are in).
    if (trips.data) {
      const since = Date.parse(`${addDays(t, -1)}T00:00:00+02:00`);
      const busy = new Set(trips.data.filter((x) => x.status === 'completed' && x.kivu_vehicle_id && Date.parse(x.requested_at ?? x.created_at ?? '') >= since).map((x) => x.kivu_vehicle_id));
      for (const v of vehicles.filter((v) => !busy.has(v.id))) out.push({ key: `car${v.id}`, icon: CarFront, text: <><EntityLink type="car" id={v.id} label={v.plate_number} className="font-mono" /> no trip for 2 days</>, sub: 'Fleet', tone: 'attention' });
    }
    for (const c of tickets.filter((x) => isOpen(x) && Date.now() - Date.parse(x.created_at) > 48 * 3600_000)) {
      out.push({ key: `case${c.id}`, icon: Headphones, text: <><EntityLink type="case" id={c.id} label={`${c.reference} · ${c.caller_name}`} /> open {Math.floor((Date.now() - Date.parse(c.created_at)) / 86400_000)} days</>, sub: 'Call Center', tone: 'danger' });
    }
    for (const p of promises.data?.commission ?? []) out.push({ key: `cf${p.driver_name}`, icon: Coins, text: <>{p.driver_name} broke a commission promise ({p.promised_date})</>, sub: 'Commission follow-up', to: '/call-center/commissions', tone: 'danger' });
    for (const p of promises.data?.payment ?? []) out.push({ key: `pc${p.id}`, icon: Wallet, text: <><EntityLink type="driver" id={p.driver_id} label={p.driver?.full_name ?? 'A driver'} /> broke a payment promise</>, sub: 'Recovery', tone: 'danger' });
    for (const p of papers.filter((x) => x.expired)) out.push({ key: `pp${p.key}`, icon: FileWarning, text: <><EntityLink type={p.who} id={p.id} label={p.name} /> {PAPER_LABEL[p.kind].toLowerCase()} expired {p.expires}</>, sub: 'Papers', tone: 'danger' });
    for (const k of tasks.filter((x) => !x.completed && x.date < addDays(t, -3))) out.push({ key: `task${k.id}`, icon: ListTodo, text: <>{k.title} <span className="text-fg-muted">· {names.get(k.user_id)?.split(' ')[0] ?? 'Someone'}</span></>, sub: `Task due ${k.date}`, to: '/people/today', tone: 'attention' });
    return out;
  }, [trips.data, tickets, promises.data, papers, tasks, names, vehicles, t]);
  return (
    <Box title={`Things that slipped${items.length ? ` · ${items.length}` : ''}`} icon={AlertTriangle} padded={false}>
      {items.length ? (
        <ul className="divide-y divide-line-muted max-h-[420px] overflow-y-auto">
          {items.map((x) => (
            <li key={x.key} className="flex items-center gap-2 px-4 py-2 text-body">
              <x.icon size={14} className={x.tone === 'danger' ? 'text-danger' : 'text-attention'} />
              <span className="flex-1 min-w-0 truncate">{x.text}</span>
              {x.to ? <Link to={x.to} className="text-caption link shrink-0">{x.sub}</Link> : <Label>{x.sub}</Label>}
            </li>
          ))}
        </ul>
      ) : <p className="px-4 py-6 text-center text-body text-fg-muted">Nothing slipped: no idle car, old case, broken promise, expired paper or late task.</p>}
    </Box>
  );
}
