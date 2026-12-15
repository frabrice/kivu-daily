import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock, Milestone as MilestoneIcon, Plus, Rocket } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import {
  ACTIVE, FORECAST, ItData, ItIssue, ItMilestone, addDays, ago, dayLabel, daysSince, isOpen, keyOf, kigaliToday, milestoneStats, pointsOf, productStats,
} from '../../lib/it';
import { HealthSettings, TripHealth, pctOf } from '../../lib/itHealth';
import { usePageTitle } from '../../os/workspace';
import { Label } from '../../ui/kit';
import { ChartCard, DailyBars, usePalette } from '../../components/charts/kit';
import IssuePanel from '../../components/it/IssuePanel';
import { Band, BandStat, BandStats, GreenBar, K, ProductMark, bandMain, bandSecond } from '../../components/it/brand';
import { CheckInModal, IssueFormModal, MilestoneFormModal } from '../../components/it/ItModals';
import { CheckInBanner, useItContext } from './ItPages';

// IT & Product overview, for engineers: is production healthy, what ships when,
// can the team carry what is planned, and what is in the way.

type State = 'ok' | 'warn' | 'bad' | 'off';
const DOT: Record<State, string> = { ok: K.green, warn: 'rgb(var(--c-attention))', bad: 'rgb(var(--c-danger))', off: '#AEB4BE' };
const Loading = () => <div className="space-y-3"><div className="h-40 skeleton rounded-[22px]" />{[0, 1, 2].map((i) => <div key={i} className="h-28 skeleton rounded-card" />)}</div>;

/** Working days (Monday to Saturday) from a to b, both included. */
function workdays(a: string, b: string) {
  let n = 0;
  for (let d = a; d <= b; d = addDays(d, 1)) if (new Date(`${d}T12:00:00Z`).getUTCDay() !== 0) n++;
  return n;
}
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r1 = (n: number) => Math.round(n * 10) / 10;

// Production: trips of the last 7 days against the Health goals, and the data sync.
function usePulse() {
  const [s, set] = useState<{ settings: HealthSettings | null; trips: TripHealth | null; sync: { last_ok_at: string | null; last_error: string | null } | null; loading: boolean }>(
    { settings: null, trips: null, sync: null, loading: true });
  useEffect(() => {
    let on = true;
    const to = kigaliToday(), from = addDays(to, -6);
    Promise.all([
      supabase.from('it_health_settings').select('*').eq('id', 1).maybeSingle(),
      supabase.rpc('it_trip_health', { p_from: from, p_to: to }),
      supabase.from('platform_sync_state').select('last_ok_at, last_error').eq('key', 'trips').maybeSingle(),
    ]).then(([a, b, c]) => {
      if (on) set({ settings: (a.data as HealthSettings | null) ?? null, trips: (b.data as TripHealth | null) ?? null, sync: (c.data as { last_ok_at: string | null; last_error: string | null } | null) ?? null, loading: false });
    });
    return () => { on = false; };
  }, []);
  return s;
}

function Tile({ label, value, sub, state, to }: { label: string; value: React.ReactNode; sub?: React.ReactNode; state: State; to?: string }) {
  const body = (
    <>
      <div className="flex items-center gap-1.5 text-caption text-fg-muted"><span className="w-2 h-2 rounded-full shrink-0" style={{ background: DOT[state] }} />{label}</div>
      <div className="text-h3 font-semibold tabular-nums mt-1 leading-tight">{value}</div>
      {sub && <div className="text-caption text-fg-muted mt-0.5">{sub}</div>}
    </>
  );
  const cls = 'card px-3.5 py-3 min-w-0 block';
  return to ? <Link to={to} className={`${cls} hover:border-line-strong`}>{body}</Link> : <div className={cls}>{body}</div>;
}

function Section({ title, sub, right, children }: { title: string; sub?: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mb-6">
      <div className="flex items-end gap-3 mb-2.5">
        <div className="flex-1 min-w-0"><h2 className="section-title">{title}</h2>{sub && <p className="text-caption text-fg-muted">{sub}</p>}</div>
        {right}
      </div>
      {children}
    </section>
  );
}

// ================================================================ PAGE
export function ItOverview() {
  usePageTitle('IT & Product');
  const ctx = useItContext();
  const { data, me, isLead, member } = ctx;
  const pulse = usePulse();
  const [newIssue, setNewIssue] = useState(false);
  const [newMilestone, setNewMilestone] = useState(false);
  const [checkin, setCheckin] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const today = kigaliToday();

  const plan = useMemo(() => data.milestones
    .filter((m) => m.status === 'planned' || m.status === 'active')
    .sort((a, b) => a.start_date.localeCompare(b.start_date) || a.end_date.localeCompare(b.end_date))
    .map((m) => ({ m, s: milestoneStats(m, data.issues, data.areas) })), [data.milestones, data.issues, data.areas]);

  if (data.loading) return <Loading />;

  const openIssues = data.issues.filter(isOpen);
  const p0 = openIssues.filter((i) => i.priority === 'p0');
  const next = plan.filter(({ m }) => m.end_date >= today).sort((a, b) => a.m.end_date.localeCompare(b.m.end_date))[0];
  const pushEnd = addDays(today, 15);
  const push = plan.filter(({ m }) => m.end_date <= pushEnd);
  const pushPts = push.reduce((a, x) => a + x.s.points, 0), pushDone = push.reduce((a, x) => a + x.s.pointsDone, 0);
  const pushPct = pushPts ? Math.round((pushDone / pushPts) * 100) : 0;
  const tot = pulse.trips?.totals;
  const done7 = tot ? pctOf(tot.completed, tot.requested) : null;
  const goal = pulse.settings ? Number(pulse.settings.min_completion_pct) : null;
  const issue = open ? data.issues.find((i) => i.id === open) : null;
  const late = plan.filter(({ m }) => m.end_date < today);

  return (
    <div className="animate-fade-in">
      <Band icon={Rocket} title="IT & Product"
        subtitle="Engineering at Kivu Ride: how production is running, what ships when, whether the team can carry the plan, and what is in the way."
        actions={<>
          {member?.checks_in && <button onClick={() => setCheckin(true)} className={bandSecond}><Clock size={15} /> Check in</button>}
          {isLead && <button onClick={() => setNewMilestone(true)} className={bandSecond}><MilestoneIcon size={15} /> New milestone</button>}
          <button onClick={() => setNewIssue(true)} className={bandMain}><Plus size={15} /> New issue</button>
        </>}>
        <BandStats>
          <BandStat label="Next to ship" value={next ? dayLabel(next.m.end_date) : '—'} to={next ? `/product/milestones?m=${next.m.id}` : undefined}
            sub={next ? `${next.m.name} · ${FORECAST[next.s.forecast].label.toLowerCase()}` : 'No milestone planned'} />
          <BandStat label={`Due by ${dayLabel(pushEnd)}`} value={`${pushPct}%`} to="/product/roadmap"
            sub={<><GreenBar pct={pushPct} dark h={5} /><span className="block mt-1">{pushDone}/{pushPts} points · {push.length} milestones</span></>} />
          <BandStat label="Trips completed · 7 days" value={done7 === null ? '—' : `${done7}%`} to="/product/health"
            sub={tot ? `goal ≥ ${goal}% · ${Math.round(tot.requested / 7)} requests a day` : pulse.loading ? 'Loading…' : 'No trip data'} />
          <BandStat label="Open P0" value={p0.length} to="/product/issues?priority=p0"
            sub={`${p0.filter((i) => !ACTIVE.includes(i.status)).length} not started · ${p0.filter((i) => i.blocked).length} blocked`} />
        </BandStats>
      </Band>

      <CheckInBanner ctx={ctx} onOpen={() => setCheckin(true)} />
      {late.length > 0 && (
        <Link to="/product/roadmap" className="mb-4 rounded-[14px] border border-attention/50 bg-attention-muted px-4 py-3 flex flex-wrap items-center gap-2 hover:brightness-[.98]">
          <span className="flex-1 text-body"><b>{late.length} milestone{late.length === 1 ? ' is' : 's are'} past the end date:</b> {late.map(({ m }) => m.name).join(', ')}. Give new dates or close them.</span>
          <span className="text-caption link">Roadmap</span>
        </Link>
      )}

      <Production pulse={pulse} />
      <ShipPlan plan={plan} data={data} today={today} />
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4 mb-6">
        <div className="xl:col-span-3"><Load data={data} plan={plan} today={today} onOpen={setOpen} /></div>
        <div className="xl:col-span-2"><InTheWay data={data} plan={plan} today={today} onOpen={setOpen} /></div>
      </div>
      <Flow data={data} today={today} />
      <Products data={data} plan={plan} />

      {newIssue && <IssueFormModal data={data} issue={null} isLead={isLead} me={me} onClose={() => setNewIssue(false)} onSaved={(id) => { data.reload(); setOpen(id); }} />}
      {newMilestone && <MilestoneFormModal data={data} milestone={null} onClose={() => setNewMilestone(false)} onSaved={() => data.reload()} />}
      {checkin && <CheckInModal data={data} me={me} onClose={() => setCheckin(false)} onDone={data.reload} />}
      {issue && <IssuePanel data={data} issue={issue} me={me} isLead={isLead} onClose={() => setOpen(null)} />}
    </div>
  );
}

type Plan = { m: ItMilestone; s: ReturnType<typeof milestoneStats> }[];

// ---------------------------------------------------------------- production
function Production({ pulse }: { pulse: ReturnType<typeof usePulse> }) {
  const s = pulse.settings, t = pulse.trips?.totals;
  if (pulse.loading) return <div className="h-24 skeleton rounded-card mb-6" />;
  const done = t ? pctOf(t.completed, t.requested) : null, lost = t ? pctOf(t.no_driver, t.requested) : null;
  const n = (x: unknown) => Number(x);
  const syncAge = pulse.sync?.last_ok_at ? (Date.now() - Date.parse(pulse.sync.last_ok_at)) / 60000 : null;
  const sentryOn = !!s?.sentry_org && (s?.sentry_projects?.length ?? 0) > 0, githubOn = (s?.github_repos?.length ?? 0) > 0;
  return (
    <Section title="Production" sub="The live ride platform, last 7 days, against the goals set in Health." right={<Link to="/product/health" className="text-caption link">Health</Link>}>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
        <Tile label="Trips completed" to="/product/health" value={done === null ? '—' : `${done}%`}
          state={done === null || !s ? 'off' : done >= n(s.min_completion_pct) ? 'ok' : 'bad'} sub={s ? `goal ≥ ${n(s.min_completion_pct)}% · ${t?.completed ?? 0} trips` : undefined} />
        <Tile label="No driver found" to="/product/health" value={lost === null ? '—' : `${lost}%`}
          state={lost === null || !s ? 'off' : lost <= n(s.max_no_driver_pct) ? 'ok' : 'bad'} sub={s ? `goal ≤ ${n(s.max_no_driver_pct)}% · ${t?.no_driver ?? 0} riders lost` : undefined} />
        <Tile label="Time to accept" to="/product/health" value={t?.accept_median_s == null ? '—' : `${t.accept_median_s} s`}
          state={t?.accept_median_s == null || !s ? 'off' : t.accept_median_s <= n(s.max_accept_seconds) ? 'ok' : 'warn'} sub={s ? `median · goal ≤ ${n(s.max_accept_seconds)} s` : undefined} />
        <Tile label="Pickup time" to="/product/health" value={t?.pickup_avg_min == null ? '—' : `${t.pickup_avg_min} min`}
          state={t?.pickup_avg_min == null || !s ? 'off' : t.pickup_avg_min <= n(s.max_pickup_minutes) ? 'ok' : 'warn'} sub={s ? `accept → start · goal ≤ ${n(s.max_pickup_minutes)} min` : undefined} />
        <Tile label="Trip data sync" value={syncAge === null ? 'Never' : ago(pulse.sync!.last_ok_at)}
          state={syncAge === null ? 'bad' : pulse.sync?.last_error ? 'warn' : syncAge <= 15 ? 'ok' : syncAge <= 60 ? 'warn' : 'bad'}
          sub={pulse.sync?.last_error ? `Last error: ${pulse.sync.last_error.slice(0, 60)}` : 'Platform → Kivu Daily'} />
        <Tile label="Monitoring" to="/product/health?tab=settings" value={`${Number(sentryOn) + Number(githubOn)}/2`}
          state={sentryOn && githubOn ? 'ok' : 'warn'} sub={`Crash reports ${sentryOn ? 'on' : 'off'} · GitHub ${githubOn ? 'on' : 'off'}`} />
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------- what ships when
function ShipPlan({ plan, data, today }: { plan: Plan; data: ItData; today: string }) {
  if (!plan.length) return null;
  const monday = (d: string) => { const w = new Date(`${d}T12:00:00Z`).getUTCDay(); return addDays(d, -((w + 6) % 7)); };
  const from = monday([today, ...plan.map((x) => x.m.start_date)].sort()[0]);
  const to = [...plan.map((x) => x.m.end_date)].sort().slice(-1)[0];
  const span = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  const x = (d: string) => Math.max(0, Math.min(100, ((Date.parse(d) - Date.parse(from)) / 86400000 / span) * 100));
  const weeks: string[] = []; for (let d = from; d <= to; d = addDays(d, 7)) weeks.push(d);
  const color = (f: string) => (f === 'late' ? 'rgb(var(--c-danger))' : f === 'at_risk' ? 'rgb(var(--c-attention))' : f === 'not_started' ? K.navy : K.green);
  const nowX = x(today);
  return (
    <Section title="What ships when" sub="Every open milestone on one timeline. The bar is the milestone's dates; the solid part is the share of its points done." right={<Link to="/product/roadmap" className="text-caption link">Roadmap</Link>}>
      <div className="card p-4 overflow-x-auto">
        <div className="min-w-[720px]">
          <div className="grid grid-cols-[240px_1fr_150px] gap-3 mb-1.5">
            <span />
            <div className="relative h-4">{weeks.map((w) => <span key={w} className="absolute text-micro text-fg-muted -translate-x-0" style={{ left: `${x(w)}%` }}>{dayLabel(w)}</span>)}</div>
            <span />
          </div>
          <ul className="space-y-1.5">
            {plan.map(({ m, s }) => {
              const left = x(m.start_date), width = Math.max(1.5, x(addDays(m.end_date, 1)) - left);
              return (
                <li key={m.id}>
                  <Link to={`/product/milestones?m=${m.id}`} className="grid grid-cols-[240px_1fr_150px] gap-3 items-center rounded-[10px] hover:bg-hover px-1 py-1">
                    <span className="min-w-0">
                      <span className="block text-small font-medium truncate">{m.name}</span>
                      <span className="block text-micro text-fg-muted truncate">{m.product_key ? data.productName(m.product_key) : 'Cross-product'} · {s.total} issues · {s.points} pts</span>
                    </span>
                    <span className="relative h-6 block">
                      {weeks.map((w) => <span key={w} className="absolute top-0 bottom-0 w-px bg-line-muted" style={{ left: `${x(w)}%` }} />)}
                      <span className="absolute top-1 bottom-1 rounded-[6px] overflow-hidden" style={{ left: `${left}%`, width: `${width}%`, background: `color-mix(in srgb, ${color(s.forecast)} 22%, transparent)` }}>
                        <span className="block h-full" style={{ width: `${s.pct}%`, background: color(s.forecast) }} />
                      </span>
                      {nowX > 0 && nowX < 100 && <span className="absolute -top-0.5 -bottom-0.5 w-0.5 rounded bg-[rgb(var(--c-danger))]" style={{ left: `${nowX}%` }} />}
                    </span>
                    <span className="text-caption text-right tabular-nums"><Label tone={FORECAST[s.forecast].tone}>{FORECAST[s.forecast].label}</Label> <b className="text-fg">{s.pct}%</b></span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <p className="text-micro text-fg-muted mt-2 flex items-center gap-1.5"><span className="w-0.5 h-3 bg-[rgb(var(--c-danger))] rounded" /> Today, {dayLabel(today)}</p>
        </div>
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------- load per engineer
function Load({ data, plan, today, onOpen }: { data: ItData; plan: Plan; today: string; onOpen: (id: number) => void }) {
  const ends = new Map(plan.map(({ m }) => [m.id, m.end_date]));
  const rows = data.members.map((mb) => {
    const mine = data.issues.filter((i) => i.assignee_id === mb.profile_id && isOpen(i));
    const inPlan = mine.filter((i) => i.milestone_id && ends.has(i.milestone_id));
    const pts = inPlan.reduce((a, i) => a + pointsOf(i), 0);
    // The crunch: for each deadline, everything due by then over the working days left; the worst one counts.
    const deadlines = [...new Set(inPlan.map((i) => ends.get(i.milestone_id!)!))].sort();
    let need = 0, crunch: { by: string; pts: number } | null = null;
    for (const d of deadlines) {
      const due = inPlan.filter((i) => ends.get(i.milestone_id!)! <= d).reduce((a, i) => a + pointsOf(i), 0);
      const rate = due / Math.max(1, workdays(today, d));
      if (rate > need) { need = rate; crunch = { by: d, pts: due }; }
    }
    const done14 = data.issues.filter((i) => i.assignee_id === mb.profile_id && i.status === 'done' && i.completed_at && daysSince(i.completed_at) < 14).reduce((a, i) => a + pointsOf(i), 0);
    const pace = done14 / 12;
    const now = mine.filter((i) => ACTIVE.includes(i.status)).sort((a, b) => b.last_activity_at.localeCompare(a.last_activity_at))[0];
    const state: State = !pts ? 'off' : need <= 2 ? 'ok' : need <= 3 ? 'warn' : 'bad';
    return { mb, open: mine.length, inPlan: inPlan.length, pts, crunch, need, pace, now, state };
  }).sort((a, b) => b.need - a.need);
  const verdict = { ok: 'Fits', warn: 'Tight', bad: 'Overloaded', off: 'Nothing planned' } as const;
  return (
    <Section title="Can the team carry it?" sub="Points planned in open milestones against the working days (Mon–Sat) left. Needs / day is the tightest deadline: everything due by then, over the days until then. An S (2 points) is about a day, so above 2 a day is tight and above 3 does not fit.">
      <div className="card overflow-x-auto">
        <table className="w-full text-small">
          <thead className="text-caption text-fg-muted text-left border-b border-line-muted">
            <tr><th className="px-3 py-2 font-medium">Engineer</th><th className="px-3 py-2 font-medium">Now on</th><th className="px-3 py-2 font-medium text-right">Planned</th><th className="px-3 py-2 font-medium text-right">Tightest deadline</th><th className="px-3 py-2 font-medium text-right">Needs / day</th><th className="px-3 py-2 font-medium text-right">Did / day</th><th className="px-3 py-2 font-medium">Load</th></tr>
          </thead>
          <tbody className="divide-y divide-line-muted">
            {rows.map((r) => (
              <tr key={r.mb.profile_id}>
                <td className="px-3 py-2.5"><span className="font-medium">{r.mb.name}</span><span className="block text-caption text-fg-muted">{r.mb.title ?? (r.mb.role === 'md' ? 'Administration' : r.mb.role === 'head' ? 'Head of IT' : 'Engineer')}</span></td>
                <td className="px-3 py-2.5 max-w-[220px]">
                  {r.now ? <button onClick={() => onOpen(r.now!.id)} className="text-left truncate block max-w-full hover:underline"><span className="font-mono text-caption text-fg-muted">{keyOf(r.now.id)}</span> {r.now.title}</button>
                    : <span className={r.mb.checks_in ? 'text-danger' : 'text-fg-muted'}>{r.mb.checks_in ? 'Nothing in progress' : '—'}</span>}
                  {r.now && <span className="block text-caption text-fg-muted">updated {ago(r.now.last_activity_at)}</span>}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums"><b>{r.pts}</b> pts<span className="block text-caption text-fg-muted">{r.inPlan} issues</span></td>
                <td className="px-3 py-2.5 text-right tabular-nums">{r.crunch ? <><b>{r.crunch.pts}</b> pts<span className="block text-caption text-fg-muted">by {dayLabel(r.crunch.by)}</span></> : '—'}</td>
                <td className="px-3 py-2.5 text-right tabular-nums font-semibold">{r.pts ? r1(r.need) : '—'}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-fg-muted">{r.pace ? r1(r.pace) : '—'}</td>
                <td className="px-3 py-2.5 whitespace-nowrap"><span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full" style={{ background: DOT[r.state] }} />{verdict[r.state]}{r.state === 'bad' && <span className="text-caption text-fg-muted">×{r1(r.need / 2)}</span>}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------- in the way
function InTheWay({ data, plan, today, onOpen }: { data: ItData; plan: Plan; today: string; onOpen: (id: number) => void }) {
  const ends = new Map(plan.map(({ m }) => [m.id, m.end_date]));
  const soon = (i: ItIssue) => !!i.milestone_id && (ends.get(i.milestone_id) ?? '9999') <= addDays(today, 7);
  const items: { i: ItIssue; why: string; bad: boolean }[] = [];
  const seen = new Set<number>();
  const add = (i: ItIssue, why: string, bad: boolean) => { if (!seen.has(i.id)) { seen.add(i.id); items.push({ i, why, bad }); } };
  const open = data.issues.filter(isOpen);
  open.filter((i) => i.blocked).forEach((i) => add(i, `Blocked${i.blocked_reason ? `: ${i.blocked_reason}` : ''}`, true));
  open.filter((i) => i.due_date && i.due_date < today).forEach((i) => add(i, `Overdue since ${dayLabel(i.due_date)}`, true));
  open.filter((i) => i.priority === 'p0' && soon(i) && !ACTIVE.includes(i.status)).forEach((i) => add(i, `P0, not started, milestone ends ${dayLabel(ends.get(i.milestone_id!)!)}`, true));
  open.filter((i) => ACTIVE.includes(i.status) && daysSince(i.last_activity_at) >= 3).forEach((i) => add(i, `In progress, no update for ${daysSince(i.last_activity_at)} days`, false));
  open.filter((i) => !i.assignee_id && i.milestone_id && ends.has(i.milestone_id)).forEach((i) => add(i, 'In a milestone, nobody on it', false));
  open.filter((i) => i.size === 'xl').forEach((i) => add(i, 'XL: split it before starting', false));
  const inbox = data.inbox.filter((x) => x.status === 'new').length;
  return (
    <Section title="In the way" sub="Blocked, overdue, urgent and not started, stalled, or nobody on it." right={inbox > 0 ? <Link to="/product/inbox" className="text-caption link">{inbox} requests to triage</Link> : undefined}>
      <div className="card overflow-hidden">
        {items.length ? (
          <ul className="divide-y divide-line-muted max-h-[360px] overflow-y-auto">
            {items.slice(0, 14).map(({ i, why, bad }) => (
              <li key={i.id}>
                <button onClick={() => onOpen(i.id)} className="w-full text-left px-4 py-2 hover:bg-hover">
                  <span className="block text-small truncate"><span className="font-mono text-caption text-fg-muted">{keyOf(i.id)}</span> {i.title}</span>
                  <span className={`block text-caption truncate ${bad ? 'text-danger' : 'text-attention'}`}>{why}{i.assignee_id ? ` · ${data.nameOf(i.assignee_id)}` : ''}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="px-4 py-8 text-center text-small text-fg-muted">Nothing in the way.</p>}
        {items.length > 14 && <Link to="/product/issues" className="block px-4 py-2 text-caption link border-t border-line-muted">+{items.length - 14} more in Issues</Link>}
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------- flow
function Flow({ data, today }: { data: ItData; today: string }) {
  const c = usePalette();
  const done = data.issues.filter((i) => i.status === 'done' && i.completed_at);
  const weekly = Array.from({ length: 8 }, (_, k) => {
    const from = addDays(today, -7 * (8 - k) + 1), to = addDays(today, -7 * (7 - k));
    const inWeek = done.filter((i) => i.completed_at!.slice(0, 10) >= from && i.completed_at!.slice(0, 10) <= to);
    return { day: from, features: inWeek.filter((i) => i.type !== 'bug').reduce((a, i) => a + pointsOf(i), 0), bugs: inWeek.filter((i) => i.type === 'bug').reduce((a, i) => a + pointsOf(i), 0) };
  });
  const cycle = median(done.filter((i) => i.started_at && daysSince(i.completed_at) < 30).map((i) => (Date.parse(i.completed_at!) - Date.parse(i.started_at!)) / 86400000));
  const wip = data.issues.filter((i) => ACTIVE.includes(i.status));
  const people = new Set(wip.map((i) => i.assignee_id).filter(Boolean)).size;
  const pts7 = done.filter((i) => daysSince(i.completed_at) < 7).reduce((a, i) => a + pointsOf(i), 0);
  const ptsPrev = done.filter((i) => daysSince(i.completed_at) >= 7 && daysSince(i.completed_at) < 14).reduce((a, i) => a + pointsOf(i), 0);
  const bugsOpen = data.issues.filter((i) => isOpen(i) && i.type === 'bug');
  const unplanned = done.filter((i) => daysSince(i.completed_at) < 14);
  const unplannedPct = unplanned.length ? Math.round((unplanned.filter((i) => !i.planned).length / unplanned.length) * 100) : null;
  return (
    <Section title="Flow" sub="How work moves: speed, work in progress, quality and focus.">
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="grid grid-cols-2 gap-2.5 content-start">
          <Tile label="Shipped · 7 days" value={`${pts7} pts`} state={pts7 ? 'ok' : 'off'} sub={ptsPrev ? `${pts7 >= ptsPrev ? '+' : ''}${pts7 - ptsPrev} vs the week before` : 'Nothing the week before'} />
          <Tile label="Cycle time" value={cycle === null ? '—' : `${r1(cycle)} d`} state={cycle === null ? 'off' : cycle <= 3 ? 'ok' : cycle <= 6 ? 'warn' : 'bad'} sub="median, started → done, 30 days" />
          <Tile label="Work in progress" value={wip.length} to="/product/issues" state={!wip.length ? 'off' : wip.length <= Math.max(1, people) * 2 ? 'ok' : 'warn'} sub={`${people} people · aim ≤ 2 each`} />
          <Tile label="Open bugs" value={bugsOpen.length} to="/product/issues" state={bugsOpen.some((i) => i.priority === 'p0') ? 'bad' : bugsOpen.length ? 'warn' : 'ok'} sub={`${bugsOpen.filter((i) => i.priority <= 'p1').length} P0–P1 · unplanned work ${unplannedPct ?? 0}%`} />
        </div>
        <div className="xl:col-span-2">
          <ChartCard title="Points shipped per week" subtitle="Last 8 weeks · features and improvements vs bug fixes">
            <DailyBars data={weekly} series={[{ key: 'features', label: 'Features', color: K.green }, { key: 'bugs', label: 'Bug fixes', color: c.orange }]} c={c} height={190} />
          </ChartCard>
        </div>
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------- products
function Products({ data, plan }: { data: ItData; plan: Plan }) {
  const rows = data.products.filter((p) => !p.page_only).map((p) => {
    const s = productStats(p, data.features, data.ticks, data.issues);
    const open = data.issues.filter((i) => i.product_key === p.key && isOpen(i));
    const nextM = plan.filter(({ m }) => m.product_key === p.key).sort((a, b) => a.m.end_date.localeCompare(b.m.end_date))[0];
    return { p, s, open, nextM };
  });
  return (
    <Section title="Products" sub="How far each product is (every stage of every feature), its open work and the next milestone." right={<Link to="/product/products" className="text-caption link">All products</Link>}>
      <div className="card overflow-x-auto">
        <table className="w-full text-small">
          <thead className="text-caption text-fg-muted text-left border-b border-line-muted">
            <tr><th className="px-3 py-2 font-medium">Product</th><th className="px-3 py-2 font-medium w-[22%]">Complete</th><th className="px-3 py-2 font-medium text-right">Features</th><th className="px-3 py-2 font-medium text-right">Open issues</th><th className="px-3 py-2 font-medium">Next milestone</th></tr>
          </thead>
          <tbody className="divide-y divide-line-muted">
            {rows.map(({ p, s, open, nextM }) => (
              <tr key={p.key} className="hover:bg-hover">
                <td className="px-3 py-2"><Link to={`/product/products/${p.key}`} className="flex items-center gap-2.5 font-medium hover:underline"><ProductMark k={p.key} size={28} />{p.name}</Link></td>
                <td className="px-3 py-2"><div className="flex items-center gap-2"><div className="flex-1"><GreenBar pct={s.pct} h={6} /></div><span className="tabular-nums w-9 text-right font-semibold">{s.pct}%</span></div></td>
                <td className="px-3 py-2 text-right tabular-nums">{s.featuresDone}/{s.features}</td>
                <td className="px-3 py-2 text-right tabular-nums">{open.length}{open.some((i) => i.priority === 'p0') && <span className="text-danger text-caption"> · {open.filter((i) => i.priority === 'p0').length} P0</span>}</td>
                <td className="px-3 py-2">{nextM ? <Link to={`/product/milestones?m=${nextM.m.id}`} className="hover:underline"><span className="block truncate max-w-[260px]">{nextM.m.name}</span><span className="text-caption text-fg-muted">ends {dayLabel(nextM.m.end_date)} · {FORECAST[nextM.s.forecast].label.toLowerCase()}</span></Link> : <span className="text-fg-muted">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
