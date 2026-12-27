import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Activity, CarFront, Clock, Cpu, ListChecks, MonitorSmartphone, Plus, Route } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { supabase } from '../../lib/supabase';
import { ACTIVE, ItData, ItIssue, addDays, ago, dayLabel, isOpen, keyOf, kigaliToday, pointsOf, useItData } from '../../lib/it';
import { TripHealth } from '../../lib/itHealth';
import { Box, Label } from '../../ui/kit';
import { useAccess } from '../../os/access';
import { useSuccessLine } from '../../lib/success';
import { ItOverview } from '../it/ItOverviewPage';
import BaptisteHome from './BaptisteHome';
import { CircuitPulse } from './visuals';
import { Action, Hero, HomeLayout, Theme, APP_THEME } from './shell';

const THEME: Theme = APP_THEME;
const kigaliHour = () => new Date(Date.now() + 2 * 3600_000).getUTCHours();
const workdays = (a: string, b: string) => { let n = 0; for (let d = a; d <= b; d = addDays(d, 1)) if (new Date(`${d}T12:00:00Z`).getUTCDay() !== 0) n++; return n; };

const ACTIONS: Action[] = [
  { label: 'Check in', hint: 'What you are on now', icon: Clock, to: '/product/team?checkin=1' },
  { label: 'My issues', hint: 'Your queue', icon: ListChecks, to: '/product/issues' },
  { label: 'New issue', hint: 'Bug, feature, idea', icon: Plus, to: '/product/issues?new=1' },
  { label: 'App UIs', hint: 'Every screen and flow', icon: MonitorSmartphone, to: '/product/app-uis' },
  { label: 'Health', hint: 'Trips, errors, code', icon: Activity, to: '/product/health' },
  { label: 'Roadmap', hint: 'What ships when', icon: Route, to: '/product/roadmap' },
];

// IT: we build the technology Kivu Ride runs on. The hero's trace is today's
// trips per hour; the story is the next launch and what it still needs.
export default function ItHome() {
  const a = useAccess();
  if (!a.loaded) return <div className="h-[580px] skeleton rounded-[24px]" />;
  return a.isMd || a.duties.has('route_it') ? <BaptisteHome /> : <ItTeamHome />;
}

function ItTeamHome() {
  const { profile } = useAuth();
  const me = profile?.id ?? '';
  const data = useItData();
  const today = kigaliToday();
  const trips = useQuery({
    queryKey: ['home-it-trips', today], refetchInterval: 5 * 60_000,
    queryFn: async () => ((await supabase.rpc('it_trip_health', { p_from: today, p_to: today })).data as TripHealth | null) ?? null,
  });
  const hours = Array.from({ length: 24 }, (_, h) => trips.data?.hours?.find((x) => x.hour === h)?.requested ?? 0);
  const tot = trips.data?.totals;
  const open = data.issues.filter(isOpen);
  const ms = data.milestones.filter((m) => (m.status === 'planned' || m.status === 'active') && m.end_date >= today).sort((a, b) => a.end_date.localeCompare(b.end_date));
  const next = ms[0];
  const nextIssues = next ? data.issues.filter((i) => ms.filter((m) => m.end_date === next.end_date).some((m) => m.id === i.milestone_id) && i.status !== 'wont_do') : [];
  const ptsLeft = nextIssues.filter(isOpen).reduce((a, i) => a + pointsOf(i), 0);
  const days = next ? Math.round((Date.parse(next.end_date) - Date.parse(today)) / 86400000) : null;
  // Products first, the platform last: 'Kivu Rider, Kivu Driver and the platform ship'.
  const shipping = next ? [...new Set(ms.filter((m) => m.end_date === next.end_date).sort((x, y) => Number(x.product_key === 'platform') - Number(y.product_key === 'platform')).map((m) => (m.product_key === 'platform' ? 'the platform' : m.product_key ? data.productName(m.product_key) : m.name)))] : [];
  const mineOpen = open.filter((i) => i.assignee_id === me);
  const p0 = open.filter((i) => i.priority === 'p0');

  const story = data.loading ? 'Loading the plan…' : next
    ? <>{days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`}, {shipping.length > 1 ? `${shipping.slice(0, -1).join(', ')} and ${shipping[shipping.length - 1]}` : shipping[0]} ship. <span style={{ color: THEME.accent }}>{ptsLeft} points</span> to go.</>
    : 'Nothing is scheduled to ship. Plan the next milestone.';

  return (
    <HomeLayout theme={THEME} actions={ACTIONS} overviewTitle="Engineering right now"
      hero={<Hero theme={THEME} dept="IT & Product" icon={Cpu} mission="We build the technology Kivu Ride runs on: the rider and driver apps, the platform behind them, and the tools every team here uses."
        story={story}
        stats={[
          { label: 'Trips today', value: tot?.requested ?? '—', sub: tot?.requested ? `${Math.round((tot.completed / tot.requested) * 100)}% completed` : 'No requests yet', to: '/product/health' },
          { label: 'Next ship', value: next ? dayLabel(next.end_date) : '—', sub: next ? `${nextIssues.filter((i) => i.status === 'done').length}/${nextIssues.length} issues done` : undefined, to: next ? `/product/milestones?m=${next.id}` : '/product/roadmap' },
          { label: 'Open P0', value: p0.length, sub: `${p0.filter((i) => !ACTIVE.includes(i.status)).length} not started`, to: '/product/issues?priority=p0' },
        ]}
        visual={<CircuitPulse hours={hours} nowHour={kigaliHour()} accent={THEME.accent} />} />}
      mine={<><DriversWait />{!data.loading && data.members.some((m) => m.profile_id === me) && <MyWork data={data} me={me} mine={mineOpen} today={today} />}</>}
      overview={<ItOverview />} />
  );
}

/** Drivers who cannot work because of the phone or the app, for the person who answers them. */
function DriversWait() {
  const holds = useAccess().duties.has('route_it');
  const d = useSuccessLine(holds).data;
  if (!holds || !d?.mine) return null;
  return (
    <Box title="Drivers who wait for you" icon={CarFront} padded={false}>
      <p className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 min-h-[44px] bg-accent-muted text-body"><span><b>{d.mine} driver{d.mine === 1 ? '' : 's'} cannot work: phone or app.</b> {d.mine_late ? `${d.mine_late} late.` : 'Answer in one day.'}</span><Link to="/driver-problems" className="btn-primary">Answer</Link></p>
    </Box>
  );
}

/** The engineer's own panel: what they are on, what is next, and whether it fits. */
function MyWork({ data, me, mine, today }: { data: ItData; me: string; mine: ItIssue[]; today: string }) {
  const now = mine.filter((i) => ACTIVE.includes(i.status)).sort((a, b) => b.last_activity_at.localeCompare(a.last_activity_at));
  // Ready first, then by priority and due date: KR-394 (security, ready) before the payment work.
  const queue = mine.filter((i) => !ACTIVE.includes(i.status)).sort((a, b) => Number(b.status === 'ready') - Number(a.status === 'ready') || a.priority.localeCompare(b.priority) || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || a.id - b.id);
  const ends = new Map(data.milestones.filter((m) => m.status === 'planned' || m.status === 'active').map((m) => [m.id, m.end_date]));
  const planned = mine.filter((i) => i.milestone_id && ends.has(i.milestone_id));
  let need = 0, crunch: { by: string; pts: number } | null = null;
  for (const d of [...new Set(planned.map((i) => ends.get(i.milestone_id!)!))].sort()) {
    const due = planned.filter((i) => ends.get(i.milestone_id!)! <= d).reduce((a, i) => a + pointsOf(i), 0);
    const rate = due / Math.max(1, workdays(today, d));
    if (rate > need) { need = rate; crunch = { by: d, pts: due }; }
  }
  const tone = need <= 2 ? 'success' : need <= 3 ? 'attention' : 'danger';
  const Row = ({ i }: { i: ItIssue }) => (
    <li><Link to={`/product/issues?issue=${i.id}`} className="flex items-center gap-2 px-4 py-2 hover:bg-hover">
      <span className="font-mono text-caption text-fg-muted shrink-0">{keyOf(i.id)}</span>
      <span className="flex-1 min-w-0 text-small truncate">{i.title}</span>
      <Label tone={i.priority === 'p0' ? 'danger' : i.priority === 'p1' ? 'attention' : 'neutral'}>{i.priority.toUpperCase()}</Label>
    </Link></li>
  );
  return (
    <section className="card overflow-hidden">
      <div className="grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-line-muted">
        <div className="py-3">
          <p className="px-4 text-micro font-semibold uppercase tracking-wide text-fg-subtle mb-1">You are on</p>
          {now.length ? <ul>{now.slice(0, 3).map((i) => <Row key={i.id} i={i} />)}</ul> : <p className="px-4 text-small text-danger">Nothing in progress. Pick the top of your queue and check in.</p>}
          {now[0] && <p className="px-4 text-caption text-fg-muted">updated {ago(now[0].last_activity_at)}</p>}
        </div>
        <div className="py-3">
          <p className="px-4 text-micro font-semibold uppercase tracking-wide text-fg-subtle mb-1 flex items-center gap-2">Next in your queue <Link to={`/product/issues?assignee=${me}`} className="ml-auto text-caption link normal-case tracking-normal font-normal">All {mine.length}</Link></p>
          {queue.length ? <ul>{queue.slice(0, 4).map((i) => <Row key={i.id} i={i} />)}</ul> : <p className="px-4 text-small text-fg-muted">Your queue is empty.</p>}
        </div>
        <div className="p-4">
          <p className="text-micro font-semibold uppercase tracking-wide text-fg-subtle mb-1">Your load</p>
          {crunch ? (
            <>
              <p className="text-h3 font-semibold tabular-nums">{Math.round(need * 10) / 10} <span className="text-body font-normal text-fg-muted">points a day</span></p>
              <p className="text-small text-fg-muted mt-0.5">{crunch.pts} points due by {dayLabel(crunch.by)}, over {workdays(today, crunch.by)} working days.</p>
              <div className="mt-2"><Label tone={tone}>{need <= 2 ? 'Fits' : need <= 3 ? 'Tight' : 'Overloaded: talk to the Head of IT'}</Label></div>
              <p className="text-caption text-fg-muted mt-2">An S (2 points) is about a day.</p>
            </>
          ) : <p className="text-small text-fg-muted">Nothing of yours is in a milestone.</p>}
        </div>
      </div>
    </section>
  );
}
