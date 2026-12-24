import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../lib/auth';
import { useCompanyData } from '../../lib/company';
import { useUnreadComments } from '../../lib/hooks';
import { kFormat, kigaliHour } from '../../lib/kigali';
import { hhmm } from '../../lib/meetings';
import { usePerformanceData, collected, driverRows, fleetDays, kDay, periodOf, today, addDays } from '../../lib/performance';
import { sundayOf } from '../../lib/recovery';
import { shortName } from '../../lib/names';
import { supabase, Task } from '../../lib/supabase';
import { rwf, rwfShort } from '../../ui/kit';
import { GreenPanel, Need, NeedsYou, PanelRow, sentence, SimplePage, SimpleSection, SimpleTop } from '../../ui/simple';
import TaskReviewModal from '../../components/TaskReviewModal';
import { useTodayMeetings } from '../meetings/TodayMeetingsCard';

const s = (n: number) => (n === 1 ? '' : 's');

// The MD's home (simple design, 24 Dec 2026): what needs a decision, the
// week's money, and one line per department. Everyone's tasks are in People,
// unpaid drivers in Recovery, and the activity log in People.
export default function CommandCenter() {
  const { profile } = useAuth();
  const { data } = usePerformanceData();
  const { profiles, allTasks, reload } = useCompanyData();
  const unread = useUnreadComments(profile);
  const meetings = useTodayMeetings();
  const [review, setReview] = useState<Task | null>(null);
  const t = today();
  const week = sundayOf(t);

  const reviews = allTasks.filter((x) => x.completed && !x.review_status && x.assigned_by === profile?.id).sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''));

  const pulse = useMemo(() => {
    if (!data) return null;
    const now = fleetDays(data, addDays(t, -1), t).slice(-1)[0];
    const drivers = driverRows(data, periodOf(7)).filter((r) => !r.end && r.driver.vehicle_id);
    const notPaid = drivers.filter((r) => !r.standing.isCleared && !r.standing.pausedToday);
    const openCases = data.tickets.filter((x) => ['open', 'in_progress', 'waiting_on_caller'].includes(x.status));
    // Money a driver says they paid counts here at once; what is not confirmed yet is said beside it.
    const days: { day: string; amount: number }[] = [];
    for (let d = week; d <= t; d = addDays(d, 1)) days.push({ day: d, amount: collected(data, d, d) });
    return {
      working: now?.working ?? 0, cars: data.vehicles.length, days, week: collected(data, week, t),
      unconfirmed: data.deposits.filter((x) => x.status === 'pending' && x.paid_date >= week && x.paid_date <= t).reduce((a, x) => a + Number(x.amount), 0),
      drivers: drivers.length, notPaid: notPaid.length, owed: notPaid.reduce((a, r) => a + r.standing.owes, 0),
      onShift: data.shifts.filter((x) => x.status === 'open').length, openCases: openCases.length,
      unanswered: openCases.filter((x) => !x.first_response_at && x.assigned_at && Date.now() - new Date(x.assigned_at).getTime() > 2 * 3600000).length,
      outreach: data.outreach.filter((o) => kDay(o.created_at) === t).length,
    };
  }, [data, t, week]);

  const it = useQuery({
    queryKey: ['md-orbit-it'], refetchInterval: 5 * 60_000,
    queryFn: async () => ((await supabase.from('it_issues').select('status, priority').not('status', 'in', '(done,wont_do)')).data as { status: string; priority: string }[] | null) ?? [],
  });
  const urgent = (it.data ?? []).filter((x) => x.priority === 'p0').length;

  const w = data?.waiting;
  const newest = reviews[0];
  const newestBy = newest && profiles.find((p) => p.id === newest.user_id);
  const needs: Need[] = w ? [
    w.emergencies > 0 && { id: 'emergency', title: `${w.emergencies} emergenc${w.emergencies === 1 ? 'y' : 'ies'} to acknowledge`, note: 'Reported by the Call Center', button: 'Open', to: '/me/cases' },
    w.deposits > 0 && { id: 'deposits', title: `Confirm ${w.deposits} deposit${s(w.deposits)}`, note: 'Money drivers say they paid', button: 'Check', to: '/finance/confirmations' },
    w.finance > 0 && { id: 'finance', title: `Approve ${w.finance} finance entr${w.finance === 1 ? 'y' : 'ies'}`, note: `${rwf(w.financeAmount)} in all`, button: 'Check', to: '/finance/ledger' },
    w.pauses > 0 && { id: 'pauses', title: `${w.pauses} driver${s(w.pauses)} ask${w.pauses === 1 ? 's' : ''} for days off`, note: 'The car rests while they are away', button: 'Answer', to: '/fleet/days-off' },
    reviews.length > 0 && { id: 'reviews', title: `Check ${reviews.length} finished task${s(reviews.length)}`, note: `${newest.title}${newestBy ? `, by ${shortName(newestBy.full_name)}` : ''}`, button: 'Review', onClick: () => setReview(newest) },
    unread > 0 && { id: 'comments', title: `Read ${unread} new comment${s(unread)}`, note: 'On your tasks and the team’s', button: 'Read', to: '/me/comments' },
    meetings.toBook.length > 0 && { id: 'book', title: `Book ${meetings.toBook.map((x) => x.name).join(', ')}`, button: 'Book', to: '/meetings?tab=book' },
  ].filter(Boolean) as Need[] : [];

  const next = meetings.list?.find((m) => m.status === 'running') ?? meetings.list?.find((m) => m.status === 'scheduled');
  const over = <>{kFormat(Date.now(), 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}. {next
    ? <Link to={`/meetings?m=${next.id}`} className="link">{next.status === 'running' ? `${next.title} is running now` : `Next meeting: ${next.title}, ${hhmm(next.scheduled_start)}`}</Link>
    : meetings.error ? 'Your meetings could not be loaded.' : meetings.list ? <Link to="/meetings" className="link">No more meetings today</Link> : null}</>;

  const top = Math.max(1, ...(pulse?.days ?? []).map((d) => d.amount));
  const departments: { name: string; to: string; line: string; ok?: boolean }[] = pulse && w ? [
    { name: 'Fleet', to: '/?as=fleet', line: pulse.notPaid ? `${pulse.notPaid} driver${s(pulse.notPaid)} not paid up, ${rwf(pulse.owed)} owed` : 'Every driver is paid up', ok: !pulse.notPaid },
    { name: 'Money', to: '/?as=finance', line: w.finance ? `${w.finance} entr${w.finance === 1 ? 'y waits' : 'ies wait'} for approval` : 'Nothing waits for approval', ok: !w.finance },
    { name: 'Call Center', to: '/?as=call_center', line: `${pulse.onShift} on shift, ${pulse.openCases} open case${s(pulse.openCases)}${pulse.unanswered ? `, ${pulse.unanswered} with no reply after 2 hours` : ''}`, ok: !pulse.unanswered && pulse.onShift > 0 },
    { name: 'Growth', to: '/?as=marketing_sales_bd', line: `${pulse.outreach} outreach call${s(pulse.outreach)} today` },
    { name: 'IT & Product', to: '/?as=it', line: it.data ? `${it.data.length} open, ${urgent || 'none'} urgent` : 'Loading', ok: it.data ? !urgent : undefined },
  ] : [];

  return (
    <>
      <SimplePage over={over} title={sentence(kigaliHour(Date.now()), shortName(profile?.full_name ?? ''), w ? needs.length : null)}>
        <SimpleTop>
          <NeedsYou items={needs} loading={!w} />
          <GreenPanel label="Collected this week" value={pulse ? `${rwfShort(pulse.week)} RWF` : '…'}>
            {pulse && (
              <div role="img" aria-label={`Collected each day: ${pulse.days.map((d) => `${kFormat(`${d.day}T12:00:00Z`, 'en-GB', { weekday: 'long' })} ${rwf(d.amount)}`).join(', ')}`} className="flex items-end gap-2 my-6">
                {pulse.days.map((d) => (
                  <div key={d.day} title={rwf(d.amount)} className="flex-1 min-w-0 max-w-[56px] flex flex-col items-center gap-1 text-[13px] text-[#D5E4D3]">
                    <span>{d.amount ? rwfShort(d.amount) : '0'}</span>
                    <span className="w-full rounded-[6px]" style={{ height: Math.max(3, Math.round((d.amount / top) * 84)), background: d.day === t ? '#fff' : '#7FA77C' }} />
                    <span>{d.day === t ? 'Today' : kFormat(`${d.day}T12:00:00Z`, 'en-GB', { weekday: 'short' })}</span>
                  </div>
                ))}
              </div>
            )}
            {!!pulse?.unconfirmed && <PanelRow label="Not confirmed yet" value={`${rwfShort(pulse.unconfirmed)} RWF`} to="/finance/confirmations" />}
            <PanelRow label="Drivers paid up" value={pulse ? `${pulse.drivers - pulse.notPaid} of ${pulse.drivers}` : '…'} to="/recovery" />
            <PanelRow label="Cars working now" value={pulse ? `${pulse.working} of ${pulse.cars}` : '…'} to="/fleet" />
          </GreenPanel>
        </SimpleTop>

        <SimpleSection title="Your departments">
          {!pulse ? <div className="space-y-3 pt-2">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-12 skeleton rounded-[10px]" />)}</div> : (
            <ul className="divide-y divide-line border-b border-line">
              {departments.map((d) => (
                <li key={d.name}>
                  <Link to={d.to} className="grid grid-cols-1 md:grid-cols-[168px_minmax(0,1fr)_116px] gap-x-6 gap-y-0.5 py-[18px] md:items-center hover:bg-hover md:-mx-3 md:px-3 md:rounded-[10px]">
                    <span className="font-semibold">{d.name}</span>
                    <span className="text-fg-muted">{d.line}</span>
                    {d.ok !== undefined && <span className={`flex items-center gap-2 text-[14px] font-semibold ${d.ok ? 'text-accent-fg' : 'text-attention'}`}><span aria-hidden className={`w-2 h-2 ${d.ok ? 'rounded-full bg-accent' : 'rounded-[1px] bg-attention'}`} />{d.ok ? 'Going well' : 'Have a look'}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </SimpleSection>
      </SimplePage>
      {review && <TaskReviewModal open task={review} onClose={() => setReview(null)} onReviewed={() => { reload(); setReview(null); }} />}
    </>
  );
}
