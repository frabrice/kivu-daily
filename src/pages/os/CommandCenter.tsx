import { lazy, Suspense, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity, BadgeCheck, CalendarOff, CalendarPlus, Car, ClipboardCheck, Coins, Gauge, Headphones, ListTodo, Megaphone, MessageSquare,
  Moon, Package, PhoneCall, Radio, Receipt, ShieldAlert, Target, Truck, Users2, Wallet, BellOff,
} from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { useCompanyData, buildEmployeeStats } from '../../lib/company';
import { useActivityFeed } from '../../lib/activity';
import { useUnreadComments } from '../../lib/hooks';
import { formatDateFull, greeting } from '../../lib/utils';
import { Task } from '../../lib/supabase';
import { usePerformanceData, collected, driverRows, fleetDays, kDay, kivuRevenue, periodOf, today, addDays } from '../../lib/performance';
import { EntityLink } from '../../os/EntityLink';
import { Box, Label, StatCard, StatGrid, rwf, rwfShort } from '../../ui/kit';
import ActivityFeed from '../../components/ActivityFeed';
import TaskReviewModal from '../../components/TaskReviewModal';
import { TodayMeetingsCard } from '../meetings/TodayMeetingsCard';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import { CompanyOrbit, OrbitNode } from '../home/visuals';
import { Scorecard, Slipped } from '../../components/admin/Scorecard';

const AssignTaskHost = lazy(() => import('../../os/shell/NewThingModals').then((m) => ({ default: m.AssignTaskHost })));
const AnnouncementHost = lazy(() => import('../../os/shell/NewThingModals').then((m) => ({ default: m.AnnouncementHost })));
const MeetingHost = lazy(() => import('../../os/shell/NewThingModals').then((m) => ({ default: m.MeetingHost })));

const GOLD = '#9DCB99', SOFT = 'rgba(214,224,236,.80)';

// The MD's home: what's waiting on you, the company's pulse right now,
// each department's health, the team today, and what just happened.
export default function CommandCenter() {
  const { profile } = useAuth();
  const nav = useNavigate();
  const { data } = usePerformanceData();
  const { profiles, allTasks, reload } = useCompanyData();
  const { entries, loading: feedLoading } = useActivityFeed(14);
  const unread = useUnreadComments(profile);
  const [modal, setModal] = useState<null | 'task' | 'announcement' | 'meeting'>(null);
  const [review, setReview] = useState<Task | null>(null);
  const t = today();

  const team = useMemo(() => profiles.filter((p) => p.role === 'employee' && p.is_active).map((p) => buildEmployeeStats(p, allTasks)).sort((a, b) => b.todayPct - a.todayPct || b.todayTotal - a.todayTotal), [profiles, allTasks]);
  const silent = team.filter((e) => e.todayTotal === 0);
  const totalToday = team.reduce((s, e) => s + e.todayTotal, 0);
  const doneToday = team.reduce((s, e) => s + e.todayCompleted, 0);
  const reviews = allTasks.filter((x) => x.completed && !x.review_status && x.assigned_by === profile?.id).sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? '')).slice(0, 6);

  const pulse = useMemo(() => {
    if (!data) return null;
    const p7 = periodOf(7);
    const fleet = fleetDays(data, addDays(t, -13), t);
    const now = fleet[fleet.length - 1];
    const drivers = driverRows(data, p7).filter((r) => !r.end && r.driver.vehicle_id);
    const notPaid = drivers.filter((r) => !r.standing.isCleared && !r.standing.pausedToday);
    const onShift = data.shifts.filter((s) => s.status === 'open');
    const openCases = data.tickets.filter((x) => ['open', 'in_progress', 'waiting_on_caller'].includes(x.status));
    const outreachToday = data.outreach.filter((o) => kDay(o.created_at) === t);
    return {
      carsWorking: now?.working ?? 0, cars: data.vehicles.length, carsSpark: fleet.map((d) => d.working), rest: now?.rest ?? 0,
      paidUp: drivers.length - notPaid.length, drivers: drivers.length, notPaid, owed: drivers.reduce((s, r) => s + r.standing.owes, 0),
      collectedToday: collected(data, t, t), collected7: collected(data, p7.from, p7.to), collectedPrev7: collected(data, p7.prevFrom, p7.prevTo),
      dailyCollected: Array.from({ length: 14 }, (_, i) => collected(data, addDays(t, i - 13), addDays(t, i - 13))),
      revenue30: kivuRevenue(data.transactions, addDays(t, -29), t),
      contactsToday: data.tickets.filter((x) => kDay(x.created_at) === t).length,
      onShift: onShift.length, openCases: openCases.length,
      overdueCases: openCases.filter((x) => !x.first_response_at && x.assigned_at && Date.now() - new Date(x.assigned_at).getTime() > 2 * 3600000).length,
      outreachToday: outreachToday.length, outreachYes: outreachToday.filter((o) => o.interested).length,
      pendingFinance: data.waiting.finance,
    };
  }, [data, t]);

  const w = data?.waiting;
  const waiting = w ? [
    { n: w.pauses, label: `driver pause${w.pauses === 1 ? '' : 's'} to approve`, icon: CalendarOff, to: '/fleet/days-off' },
    { n: w.emergencies, label: `emergenc${w.emergencies === 1 ? 'y' : 'ies'} to acknowledge`, icon: ShieldAlert, to: '/me/cases' },
    { n: w.finance, label: `finance entr${w.finance === 1 ? 'y' : 'ies'} waiting (${rwf(w.financeAmount)})`, icon: Receipt, to: '/finance/ledger' },
    { n: w.deposits, label: `deposit${w.deposits === 1 ? '' : 's'} to confirm`, icon: Coins, to: '/finance/confirmations' },
    { n: reviews.length, label: `finished task${reviews.length === 1 ? '' : 's'} to review`, icon: ClipboardCheck, to: '' },
    { n: unread, label: `new comment${unread === 1 ? '' : 's'}`, icon: MessageSquare, to: '/me/comments' },
  ].filter((x) => x.n) : [];

  const it = useQuery({
    queryKey: ['md-orbit-it'], refetchInterval: 5 * 60_000,
    queryFn: async () => ((await supabase.from('it_issues').select('status, priority').not('status', 'in', '(done,wont_do)')).data as { status: string; priority: string }[] | null) ?? [],
  });
  const itOpen = it.data ?? [];
  const p0 = itOpen.filter((x) => x.priority === 'p0').length;
  const orbit: OrbitNode[] = [
    { key: 'it', label: 'IT & Product', accent: '#8FD18A', metric: it.data ? `${itOpen.length} open · ${p0} P0` : '…', warn: p0 > 0 },
    { key: 'call_center', label: 'Call Center', accent: '#F2B8E6', metric: pulse ? `${pulse.openCases} cases · ${pulse.onShift} on shift` : '…', warn: !!pulse?.overdueCases },
    { key: 'fleet', label: 'Fleet', accent: '#F5C451', metric: pulse ? `${pulse.carsWorking}/${pulse.cars} cars working` : '…', warn: !!pulse?.notPaid.length },
    { key: 'finance', label: 'Finance', accent: '#7FD6A8', metric: pulse ? `${pulse.pendingFinance} to approve` : '…', warn: !!pulse?.pendingFinance },
    { key: 'marketing_sales_bd', label: 'Growth', accent: '#A9B4FF', metric: pulse ? `${pulse.outreachToday} outreach today` : '…' },
  ];

  return (
    <div className="animate-fade-in space-y-4">
      <section className="relative overflow-hidden rounded-[26px] text-white" style={{ background: 'linear-gradient(150deg,#14233A 0%,#1B2D47 60%,#22395A 100%)', boxShadow: '0 14px 34px rgba(15,25,45,.32)' }}>
        <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_1fr] gap-2">
          <div className="p-5 sm:p-6 flex flex-col">
            <div className="flex items-center gap-2 text-caption font-semibold uppercase tracking-[.14em]" style={{ color: SOFT }}>
              <span className="w-7 h-7 rounded-[9px] flex items-center justify-center" style={{ background: 'rgba(255,255,255,.12)' }}><Gauge size={15} color={GOLD} /></span>
              Kivu Ride · Managing Director
            </div>
            <p className="text-caption mt-3" style={{ color: SOFT }}>{formatDateFull(new Date())} · {greeting()}, {profile?.full_name.trim().split(' ').slice(-1)[0]}</p>
            <h1 className="text-[26px] sm:text-[30px] leading-[1.15] font-semibold mt-1 max-w-xl">
              {pulse ? <><span style={{ color: GOLD }}>{pulse.carsWorking} of {pulse.cars} cars</span> on the road, {rwfShort(pulse.collectedToday)} collected today.{waiting.length ? ` ${waiting.reduce((a, x) => a + x.n, 0)} things wait on you.` : ' Nothing waits on you.'}</> : 'Taking the company’s pulse…'}
            </h1>
            <p className="text-body mt-2 max-w-xl" style={{ color: SOFT }}>Five teams, one company. Every line runs to the middle: click a team to see its home the way its people see it.</p>
            <div className="grid grid-cols-3 gap-2 mt-5">
              {[
                { label: 'Collected · 7 days', value: pulse ? rwfShort(pulse.collected7) : '—', sub: pulse?.collectedPrev7 ? `${pulse.collected7 >= pulse.collectedPrev7 ? '▲' : '▼'} ${Math.abs(Math.round(((pulse.collected7 - pulse.collectedPrev7) / pulse.collectedPrev7) * 100))}% on last week` : undefined, to: '/insights' },
                { label: 'Drivers paid up', value: pulse ? `${pulse.paidUp}/${pulse.drivers}` : '—', sub: pulse?.owed ? `${rwfShort(pulse.owed)} owed` : 'Nobody owes', to: '/recovery' },
                { label: 'Team today', value: totalToday ? `${Math.round((doneToday / totalToday) * 100)}%` : '—', sub: `${doneToday}/${totalToday} tasks done`, to: '/people/today' },
              ].map((x) => (
                <Link key={x.label} to={x.to} className="rounded-[14px] px-3 py-2.5 min-w-0 block hover:brightness-125" style={{ background: 'rgba(255,255,255,.08)' }}>
                  <div className="text-micro uppercase tracking-wide" style={{ color: SOFT }}>{x.label}</div>
                  <div className="text-h3 font-semibold tabular-nums leading-tight mt-0.5">{x.value}</div>
                  {x.sub && <div className="text-caption mt-0.5 truncate" style={{ color: SOFT }}>{x.sub}</div>}
                </Link>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 mt-4">
              <button onClick={() => setModal('task')} className="inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-small font-semibold" style={{ background: '#517A4F', color: '#fff' }}><ListTodo size={14} /> Assign a task</button>
              {([['announcement', Megaphone, 'Announce'], ['meeting', CalendarPlus, 'Meeting note']] as const).map(([k, I, l]) => (
                <button key={k} onClick={() => setModal(k)} className="inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-small hover:brightness-125" style={{ background: 'rgba(255,255,255,.1)' }}><I size={14} /> {l}</button>
              ))}
              <Link to="/insights" className="inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-small hover:brightness-125" style={{ background: 'rgba(255,255,255,.1)' }}><Activity size={14} /> Insights</Link>
            </div>
          </div>
          <div className="relative min-h-[240px] lg:min-h-[320px] px-3 pb-3 lg:p-4"><CompanyOrbit nodes={orbit} onOpen={(k) => nav(`/?as=${k}`)} /></div>
        </div>
      </section>

      <TodayMeetingsCard />

      <Box title="Waiting on you" icon={BadgeCheck} padded={waiting.length === 0}>
        {waiting.length === 0 ? <p className="text-body text-fg-muted flex items-center gap-2"><BellOff size={14} /> Nothing is waiting on you.</p> : (
          <div className="flex flex-wrap gap-2 p-3">
            {waiting.map((x) => {
              const inner = <><x.icon size={15} className="text-attention" /><span className="text-body"><b className="tabular-nums">{x.n}</b> {x.label}</span></>;
              return x.to
                ? <Link key={x.label} to={x.to} className="flex items-center gap-2 rounded-md border border-line px-3 py-2 hover:border-line-strong hover:bg-hover/50">{inner}</Link>
                : <a key={x.label} href="#reviews" className="flex items-center gap-2 rounded-md border border-line px-3 py-2 hover:border-line-strong hover:bg-hover/50">{inner}</a>;
            })}
          </div>
        )}
      </Box>

      <Scorecard pulse={pulse} tickets={data?.tickets ?? []} p0={p0} itOpen={itOpen.length} />
      <Slipped tickets={data?.tickets ?? []} tasks={allTasks} names={new Map(profiles.map((p) => [p.id, p.full_name]))} vehicles={data?.vehicles ?? []} />

      {pulse ? (
        <StatGrid cols={4}>
          <StatCard to="/fleet" icon={Gauge} label="Cars working now" value={`${pulse.carsWorking}/${pulse.cars}`} spark={pulse.carsSpark} sub={pulse.rest ? `${pulse.rest} on their rest day` : 'With a paid-up driver'} />
          <StatCard to="/recovery" icon={BadgeCheck} label="Drivers paid up" value={`${pulse.paidUp}/${pulse.drivers}`} tone={pulse.notPaid.length ? 'danger' : 'success'} sub={pulse.owed ? `${rwf(pulse.owed)} owed for days driven` : 'Nobody owes'} />
          <StatCard to="/insights" icon={Wallet} label="Collected (7 days)" value={rwfShort(pulse.collected7)} spark={pulse.dailyCollected}
            delta={pulse.collectedPrev7 ? { text: `${pulse.collected7 >= pulse.collectedPrev7 ? '▲' : '▼'} ${Math.abs(Math.round(((pulse.collected7 - pulse.collectedPrev7) / pulse.collectedPrev7) * 100))}%`, good: pulse.collected7 >= pulse.collectedPrev7 } : undefined} sub={`${rwf(pulse.collectedToday)} today`} />
          <StatCard to="/finance" icon={Coins} label="Kivu revenue (30 days)" value={rwfShort(pulse.revenue30)} sub="Margin, fees and other income" />
          <StatCard to="/call-center" icon={Radio} label="Agents on shift" value={pulse.onShift} sub={`${pulse.contactsToday} contacts logged today`} />
          <StatCard to="/call-center" icon={PhoneCall} label="Open cases" value={pulse.openCases} tone={pulse.overdueCases ? 'danger' : undefined} sub={pulse.overdueCases ? `${pulse.overdueCases} with no reply after 2 h` : 'All answered in time'} />
          <StatCard to="/call-center/outreach" icon={Target} label="Outreach today" value={pulse.outreachToday} sub={`${pulse.outreachYes} said yes to something`} />
          <StatCard to="/people" icon={ListTodo} label="Team tasks today" value={totalToday ? `${Math.round((doneToday / totalToday) * 100)}%` : '—'} sub={`${doneToday}/${totalToday} done · ${silent.length} with no tasks`} tone={silent.length ? 'attention' : undefined} />
        </StatGrid>
      ) : <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{Array.from({ length: 8 }, (_, i) => <div key={i} className="h-24 skeleton rounded-card" />)}</div>}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Box title="Team today" icon={Users2} padded={false} className="xl:col-span-2" right={<Link to="/people/today" className="text-caption link">Everyone's tasks</Link>}>
          <ul className="divide-y divide-line-muted">
            {team.map((e) => (
              <li key={e.id} className="grid grid-cols-[minmax(120px,190px)_1fr_auto] items-center gap-3 px-4 py-2">
                <span className="truncate"><EntityLink type="person" id={e.id} label={e.full_name.trim()} /><span className="block text-caption text-fg-muted truncate">{(e as unknown as { department?: { name?: string } }).department?.name ?? ''}</span></span>
                <span className="h-2 rounded-full bg-inset overflow-hidden"><span className="block h-full rounded-full" style={{ width: `${e.todayPct}%`, background: e.todayPct >= 80 ? 'rgb(var(--c-success))' : e.todayPct >= 40 ? 'rgb(var(--c-attention))' : 'rgb(var(--c-danger))' }} /></span>
                <span className="text-caption tabular-nums text-right w-28">{e.todayTotal ? `${e.todayCompleted}/${e.todayTotal} · ${Math.round(e.todayPct)}%` : <span className="text-attention flex items-center gap-1 justify-end"><Moon size={11} /> no tasks</span>}{e.streak > 1 ? <span className="block text-fg-subtle">{e.streak}-day streak</span> : null}</span>
              </li>
            ))}
            {team.length === 0 && <li className="px-4 py-8 text-center text-body text-fg-muted">No staff yet.</li>}
          </ul>
        </Box>
        <Box title="Departments" icon={Package} padded={false}>
          <ul className="divide-y divide-line-muted">
            {[
              { icon: Truck, label: 'Fleet', to: '/fleet', line: pulse ? `${pulse.carsWorking}/${pulse.cars} cars working · ${pulse.notPaid.length} not paid up` : '…', bad: !!pulse?.notPaid.length },
              { icon: Wallet, label: 'Finance', to: '/finance', line: pulse ? `${pulse.pendingFinance} entries waiting · ${rwfShort(pulse.collectedToday)} in today` : '…', bad: !!pulse?.pendingFinance },
              { icon: Headphones, label: 'Call Center', to: '/call-center', line: pulse ? `${pulse.openCases} open · ${pulse.onShift} on shift` : '…', bad: !!pulse?.overdueCases },
              { icon: Target, label: 'Growth', to: '/growth/campaigns', line: 'Campaigns, follow-ups and content', bad: false },
              { icon: Package, label: 'Product Hub', to: '/product/issues', line: 'Issues and products', bad: false },
              { icon: Car, label: 'Non-Insider', to: '/non-insider', line: pulse ? `${pulse.outreachToday} outreach calls today` : '…', bad: false },
            ].map((d) => (
              <li key={d.label}>
                <Link to={d.to} className="flex items-center gap-3 px-4 py-2.5 hover:bg-hover/50">
                  <d.icon size={16} className="text-fg-muted" />
                  <span className="flex-1 min-w-0"><span className="text-body font-medium">{d.label}</span><span className="block text-caption text-fg-muted truncate">{d.line}</span></span>
                  {d.bad && <span className="w-2 h-2 rounded-full bg-danger" />}
                </Link>
              </li>
            ))}
          </ul>
        </Box>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Box title="Live activity" icon={Radio} right={<Link to="/people/activity" className="text-caption link">Full log</Link>}>
          <ActivityFeed entries={entries} loading={feedLoading} />
        </Box>
        <div id="reviews">
          <Box title="Finished tasks to review" icon={ClipboardCheck} padded={false}>
            {reviews.length === 0 ? <p className="p-4 text-body text-fg-muted">Nothing to review.</p> : (
              <ul className="divide-y divide-line-muted">
                {reviews.map((x) => {
                  const who = profiles.find((p) => p.id === x.user_id);
                  return (
                    <li key={x.id} className="flex items-center gap-3 px-4 py-2.5">
                      <div className="flex-1 min-w-0"><p className="text-body truncate">{x.title}</p><p className="text-caption text-fg-muted">{who ? <EntityLink type="person" id={who.id} label={who.full_name.trim()} /> : null}{x.completed_at ? ` · done ${new Date(x.completed_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}</p></div>
                      <button onClick={() => setReview(x)} className="btn-secondary h-7">Review</button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Box>
          {pulse && pulse.notPaid.length > 0 && (
            <Box title="Drivers not paid up" icon={Wallet} padded={false} className="mt-4">
              <ul className="divide-y divide-line-muted">
                {pulse.notPaid.slice(0, 8).map((r) => (
                  <li key={r.driver.id} className="flex items-center gap-2 px-4 py-2 text-body">
                    <EntityLink type="driver" id={r.driver.id} label={r.driver.full_name} />
                    {r.driver.vehicle && <span className="text-caption text-fg-muted font-mono">{r.driver.vehicle.plate_number}</span>}
                    <span className="ml-auto"><Label tone="danger">owes {rwf(r.standing.owes)}</Label></span>
                  </li>
                ))}
              </ul>
            </Box>
          )}
        </div>
      </div>

      <Suspense fallback={null}>
        {modal === 'task' && <AssignTaskHost onClose={() => { setModal(null); reload(); }} />}
        {modal === 'announcement' && <AnnouncementHost onClose={() => setModal(null)} />}
        {modal === 'meeting' && <MeetingHost onClose={() => setModal(null)} />}
      </Suspense>
      {review && <TaskReviewModal open task={review} onClose={() => setReview(null)} onReviewed={() => { reload(); setReview(null); nav('/'); }} />}
    </div>
  );
}
