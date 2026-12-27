import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../lib/auth';
import { useAccess } from '../../os/access';
import { CATEGORY_LABEL, isResponseOverdue, isUnresolved, useCallTickets } from '../../lib/callTickets';
import { kFormat, kigaliDay, kigaliHour, kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { useReminders } from '../../lib/reminders';
import { RotaEntry, shiftEnds, shiftStarts, shortName, thisWeek, useRotaDays, useRotaWeek } from '../../lib/rota';
import { CallCenterShift, ShiftSlot, SLOTS } from '../../lib/shifts';
import { supabase } from '../../lib/supabase';
import { fetchTeamDay, isLate, progress } from '../../lib/teamDay';
import { AREA, inSentence, ScoreLine, turnToday, useAsks, useCheckIns, useScores } from '../../lib/checkIns';
import { useCallCenterPeople } from '../../lib/callCenterPeople';
import { under, useAppDays, useCcSettings, useFlags } from '../../lib/driverFlags';
import { Task, Profile } from '../../lib/supabase';
import AssignTaskModal from '../../components/AssignTaskModal';
import TaskReviewModal from '../../components/TaskReviewModal';
import { ScorePill } from '../callCenter/ResultsPage';
import { NewPeople } from '../../components/firstDays/FirstDays';
import { useNewPeople } from '../../lib/firstDays';
import { AskBox } from '../../components/callCenter/AskBox';
import { useCommLine } from '../../lib/messages';
import { useMyRides, useTransportLine } from '../../lib/transport';
import { useSuccessLine } from '../../lib/success';
import { useRoomLine, useTeamMeeting } from '../../lib/rooms';
import { whereText } from '../../lib/roomRules';
import { MeetNote } from '../meetings/MeetNote';
import { GreenPanel, Need, NeedsYou, PanelRow, sentence, simpleButton, SimplePage, SimpleSection, SimpleTop } from '../../ui/simple';

const hm = (x: string | number) => kFormat(x, 'en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
const slotName = (k: ShiftSlot) => SLOTS.find((x) => x.key === k)!.label.toLowerCase();
const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
const s = (n: number) => (n === 1 ? '' : 's');

// The Call Center head's home (MD, 24 Dec 2026): what needs them, who is on
// shift, each agent's work today with a Remind button, and the week so far.
export default function HeadHome() {
  const { profile } = useAuth();
  const access = useAccess();
  const today = kigaliToday();
  const now = Date.now();
  const week = thisWeek();
  const nextWeek = shiftDay(week, 7);
  const { tickets, loading: ticketsLoading } = useCallTickets();
  const day = useQuery({ queryKey: ['team-day', today], queryFn: () => fetchTeamDay(today), refetchInterval: 60_000 });
  const rota = useRotaDays(week, shiftDay(today, 1));
  const next = useRotaWeek(nextWeek);
  const shifts = useQuery({
    queryKey: ['head-shifts', week], refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('call_center_shifts').select('*').gte('started_at', `${week}T00:00:00+02:00`).order('started_at');
      if (error) throw error;
      return (data ?? []) as CallCenterShift[];
    },
  });
  const { recent, send } = useReminders();
  const [busy, setBusy] = useState('');
  const [asking, setAsking] = useState(false);
  const [giving, setGiving] = useState<string | null>(null);
  const [review, setReview] = useState<Task | null>(null);
  const people = useCallCenterPeople();
  const checkIns = useCheckIns(shiftDay(today, -35));
  const weekRota = useRotaDays(week, shiftDay(week, 6));
  const nextRota = useRotaDays(shiftDay(week, 7), shiftDay(week, 13));
  const scores = useScores(null, 2);
  const flags = useFlags();
  const comm = useCommLine().data;
  const rides = useTransportLine().data;
  const meet = useTeamMeeting('call_center').data, rooms = useRoomLine().data;
  const drivers = useSuccessLine().data;
  const pickup = useMyRides(!access.isMd).data;
  const appDays = useAppDays(shiftDay(today, -1), shiftDay(today, -1));
  const asks = useAsks();
  const newPeople = useNewPeople(true);
  const ruleFrom = useCcSettings().data?.app_money_from;
  // Finished work I gave, still to be checked.
  const toCheck = useQuery({
    queryKey: ['head-to-check', profile?.id], enabled: !!profile && people.agents.length > 0, refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('tasks').select('*').eq('assigned_by', profile!.id).eq('completed', true).is('review_status', null).in('user_id', people.agents.map((p) => p.id)).gte('date', shiftDay(today, -14)).order('completed_at');
      if (error) throw error;
      return (data ?? []) as Task[];
    },
  });
  const [error, setError] = useState('');

  const remind = async (ids: string[], kind: 'work' | 'shift', key: string) => {
    setBusy(key); setError('');
    try { await send(ids, kind); setAsking(false); } catch (e) { setError(e instanceof Error ? e.message : (e as { message?: string })?.message ?? 'The reminder was not sent.'); }
    setBusy('');
  };

  const agents = useMemo(() => (day.data?.people ?? []).filter((p) => p.dept === 'call_center'), [day.data]);
  const name = (id: string) => shortName(agents.find((p) => p.id === id)?.full_name ?? '');
  const nowHm = hm(now);

  // One shift worked can only answer the plan of its own day and slot (a night may start after midnight).
  const worked = (e: RotaEntry) => (shifts.data ?? []).find((x) => x.agent_id === e.agent_id && x.slot === e.slot
    && (kigaliDay(x.started_at) === e.day || (e.slot === 'night' && kigaliDay(x.started_at) === shiftDay(e.day, 1) && kigaliHour(x.started_at) < 7)));
  const plan = rota.data ?? [];
  const open = (shifts.data ?? []).filter((x) => x.status === 'open');
  const missing = shifts.data ? plan.filter((e) => shiftStarts(e) + 15 * 60_000 < now && shiftEnds(e) > now && e.agent_id !== profile?.id && !worked(e) && !open.some((x) => x.agent_id === e.agent_id)) : [];
  const waiting = tickets.filter((x) => isUnresolved(x) && isResponseOverdue(x, now));
  const oldest = waiting.reduce((a, b) => (a.created_at < b.created_at ? a : b), waiting[0]);
  const mine = (day.data?.tasks ?? []).filter((x) => x.user_id === profile?.id && !x.completed);

  const flagged = (flags.data ?? []).filter((f) => f.step === 'check');
  const daily = checkIns.data?.find((c) => c.kind === 'daily' && c.day === today);
  const dailyDone = daily?.status === 'done';
  const turn = checkIns.data && weekRota.data && !checkIns.data.some((c) => c.kind === 'agent' && c.day === today) ? turnToday(people.agents.map((p) => p.id), weekRota.data, checkIns.data) : null;
  const score = scores.data?.[0];
  const low = (appDays.data ?? []).filter(under);
  // A new colleague with no shift planned cannot do their first steps.
  const noShift = weekRota.data && nextRota.data ? (newPeople.data ?? []).filter((p) => ![...weekRota.data!, ...nextRota.data!].some((e) => e.agent_id === p.profile_id && e.day >= today)) : [];
  const loading = ticketsLoading || day.isLoading || rota.isLoading || shifts.isLoading || next.isLoading;
  const needs: Need[] = [
    ...missing.map((e): Need => {
      const at = recent(e.agent_id, 'shift');
      return { id: `shift-${e.agent_id}`, title: `${name(e.agent_id)} has not started the ${slotName(e.slot)} shift`, note: `It started at ${hm(shiftStarts(e))}`, button: 'Remind', busy: busy === e.agent_id, onClick: () => remind([e.agent_id], 'shift', e.agent_id), done: at ? `Reminded ${hm(at)}` : undefined };
    }),
    ...(comm?.urgent ? [{ id: 'urgent', title: `${comm.urgent} urgent message${s(comm.urgent)}: danger or press`, note: 'You or Administration answer it', button: 'Answer', to: '/call-center/messages' }] : []),
    ...(comm?.late ? [{ id: 'msgs', title: `${comm.late} message${s(comm.late)} waiting too long`, note: 'Still open. Ask what is missing', button: 'Open', to: '/call-center/messages' }] : []),
    ...(drivers?.late ? [{ id: 'dprob', title: `${drivers.late} problem${s(drivers.late)} of drivers without an answer`, note: 'The time to answer is over. Ask what is missing', button: 'Open', to: '/call-center/driver-success?t=problems' }] : []),
    ...(rides?.late ? [{ id: 'rides', title: `${rides.late} ride request${s(rides.late)} waiting more than one hour`, note: 'Answer it, or ask what is missing', button: 'Open', to: '/call-center/transport?t=requests' }] : []),
    ...(rides?.riders && rides.no_rider ? [{ id: 'norider', title: `${rides.no_rider} ride${s(rides.no_rider)} without a moto`, note: 'Between now and tomorrow night', button: 'Open', to: '/call-center/transport' }] : []),
    ...(pickup && (!pickup.me || (!pickup.me.alone && (!pickup.me.point || !pickup.me.phone))) ? [{ id: 'pickup', title: 'Write where the moto finds you', note: 'For your own shifts. It takes one minute', button: 'Write it', to: '/me/transport' }] : []),
    ...(comm?.texts_wait && !access.isMd ? [{ id: 'texts', title: `${comm.texts_wait} text${s(comm.texts_wait)} to approve`, note: 'Messages to drivers and clients', button: 'Read', to: '/call-center/write' }] : []),
    ...(comm?.news_wait ? [{ id: 'news', title: 'News for the team waits for your yes', note: 'Everyone sees it after that', button: 'Read', to: '/docs/announcements' }] : []),
    ...(waiting.length ? [{ id: 'cases', title: `${waiting.length} caller${s(waiting.length)} still wait${waiting.length === 1 ? 's' : ''} for a reply`, note: `Waiting longest: ${oldest.caller_name.trim() || oldest.caller_phone}, ${CATEGORY_LABEL[oldest.category].toLowerCase()}`, button: 'Open', to: '/call-center/cases' }] : []),
    ...(next.data && next.data.version === 0 ? [{ id: 'plan', title: `Plan the week of ${kFormat(`${nextWeek}T12:00:00Z`, 'en-GB', { day: 'numeric', month: 'long' })}`, note: 'Everyone gets an email when you save', button: 'Plan it', to: `/call-center/rota?week=${nextWeek}` }] : []),
    ...(toCheck.data ?? []).slice(0, 3).map((x): Need => ({ id: `check-${x.id}`, title: `${name(x.user_id)} finished: ${x.title}`, note: 'Check it, then approve it or send it back', button: 'Check', onClick: () => setReview(x) })),
    ...noShift.map((p): Need => ({ id: `new-${p.profile_id}`, title: `Plan the first shifts of ${name(p.profile_id)}`, note: 'New in the team. Put them with an experienced agent', button: 'Plan', to: '/call-center/rota' })),
    ...(flagged.length ? [{ id: 'flags', title: `${flagged.length} driver${s(flagged.length)} to decide on`, note: 'Send to Placide, or give more time', button: 'Decide', to: '/call-center/driver-follow-up' }] : []),
    ...(rooms?.late ? [{ id: 'rooms', title: `${rooms.late} meeting${s(rooms.late)} in two hours without a room`, note: rooms.keeper ? `Ask ${rooms.keeper}, or write the room yourself` : 'Write the room', button: 'Open', to: '/meetings/rooms' }] : []),
    ...(checkIns.data && !dailyDone && (meet || daily) ? [{ id: 'daily', title: access.isMd ? `Meet ${people.headName || 'the head'}, 10 minutes` : 'Your daily meeting with Administration', note: MeetNote(meet), button: daily ? 'Open' : 'Start', to: daily ? `/call-center/meetings?m=${daily.id}` : '/call-center/meetings' }] : []),
    ...(turn ? [{ id: 'agent', title: `Meet ${name(turn)} together, 15 to 30 minutes`, note: `At ${meet?.moved ?? meet?.start ?? '15:00'}${meet ? `. ${whereText({ place: meet.place, room: meet.room, place_note: meet.note })}` : ''}. ${name(turn)} fills in the form`, button: 'Start', to: '/call-center/meetings' }] : []),
    ...(!access.isMd && mine.length ? [{ id: 'mine', title: `Finish ${mine.length} task${s(mine.length)} of your own`, note: mine[0].title, button: 'Open', to: '/me/tasks' }] : []),
  ];

  const team = agents.filter((p) => p.id !== profile?.id).map((p) => {
    const tasks = (day.data?.tasks ?? []).filter((x) => x.user_id === p.id);
    const todo = tasks.filter((x) => !x.completed);
    const late = todo.filter((x) => isLate(x, today, today, nowHm));
    return { p, ...progress(tasks), first: late[0] ?? todo[0], late: late.length, left: todo.length, at: recent(p.id, 'work') };
  }).sort((a, b) => b.late - a.late || b.left - a.left || a.p.full_name.localeCompare(b.p.full_name));
  const toRemind = team.filter((r) => r.left > 0 && !r.at);

  // The panel: who is on now, then who comes next, up to tomorrow night.
  const upcoming = [today, shiftDay(today, 1)].map((d) => ({ d, slots: SLOTS.filter((x) => shiftStarts({ day: d, slot: x.key }) > now) })).filter((x) => x.slots.length);
  const until = open.length ? Math.max(...open.map((x) => shiftEnds({ day: x.slot === 'night' && kigaliHour(x.started_at) < 7 ? shiftDay(kigaliDay(x.started_at), -1) : kigaliDay(x.started_at), slot: x.slot }))) : 0;

  return (
    <SimplePage over={`${kFormat(now, 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}. Call Center head.`}
      title={access.isMd ? 'The Call Center today' : sentence(kigaliHour(now), shortName(profile?.full_name ?? ''), loading ? null : needs.filter((n) => !n.done).length)}>
      {(error || day.error || rota.error || shifts.error) && <p role="alert" className="text-danger">{error || 'Some of this page could not be loaded. Reload it in a moment.'}</p>}
      <div className="-mt-6 flex flex-wrap gap-3">
        <button type="button" className={simpleButton} onClick={() => setGiving('')}>Give a task</button>
        <Link to="/call-center/rota" className={simpleButton}>Plan shifts</Link>
        <Link to="/call-center/meetings" className={simpleButton}>Start a meeting</Link>
      </div>
      <SimpleTop>
        <NeedsYou items={needs} loading={loading} />
        <GreenPanel label={open.length ? `On shift now, until ${hm(until)}` : 'On shift now'} value={shifts.isLoading ? '…' : open.length ? list(open.map((x) => name(x.agent_id)).filter(Boolean)) : 'Nobody'}>
          {upcoming.map(({ d, slots }) => (
            <div key={d} className="mt-6">
              <h3 className="mb-1 text-[14px] font-medium text-[#D5E4D3]">{d === today ? 'Later today' : 'Tomorrow'}</h3>
              {slots.map((x) => <PanelRow key={x.key} label={x.hours} value={plan.filter((e) => e.day === d && e.slot === x.key).map((e) => name(e.agent_id)).filter(Boolean).join(', ') || 'Nobody planned'} />)}
            </div>
          ))}
        </GreenPanel>
      </SimpleTop>

      <SimpleSection title={access.isMd ? 'The team today' : 'Your team today'} right={toRemind.length > 1 && (asking
        ? <span className="flex flex-wrap items-center gap-2"><span className="text-fg-muted">Email {toRemind.length} people?</span>
            <button type="button" className={simpleButton} disabled={!!busy} onClick={() => remind(toRemind.map((r) => r.p.id), 'work', 'all')}>Send</button>
            <button type="button" className="min-h-[44px] px-3 text-fg-muted hover:text-fg" onClick={() => setAsking(false)}>Cancel</button></span>
        : <button type="button" className={simpleButton} onClick={() => setAsking(true)}>Remind all {toRemind.length}</button>)}>
        {day.isLoading ? <div className="space-y-3 pt-2">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-14 skeleton rounded-[10px]" />)}</div> : (
          <ul className="divide-y divide-line border-b border-line">
            {team.map((r) => (
              <li key={r.p.id} className="grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[190px_minmax(0,1fr)_130px_136px] items-center gap-x-6 gap-y-2 py-4">
                <div className="col-span-2 md:col-span-1 min-w-0"><p className="font-semibold"><Link to={r.p.id === people.head ? '/call-center/results' : `/call-center/results?p=${r.p.id}`} className="hover:underline underline-offset-4">{shortName(r.p.full_name)}</Link></p><p className="text-[14px] text-fg-muted">{r.p.responsibility_label ?? 'Call Center agent'}</p><div className="mt-1"><AgentScore id={r.p.id === people.head ? null : r.p.id} /></div></div>
                <p className="col-span-2 md:col-span-1 min-w-0 text-fg-muted">{r.first ? <>{r.first.title}{r.late > 0 && <span className="text-attention font-medium"> ({r.late} late)</span>}</> : r.total ? 'Everything for today is finished' : 'No tasks set for today'}</p>
                <div className="text-[14px] text-fg-muted">{r.total > 0 && <><span className="tabular-nums">{r.done} of {r.total}</span><span aria-hidden className="mt-1.5 block h-1.5 w-full min-w-[110px] rounded-full bg-line overflow-hidden"><span className="block h-full bg-accent" style={{ width: `${(r.done / r.total) * 100}%` }} /></span></>}</div>
                <div className="flex justify-end">
                  {r.left > 0 && (r.at ? <span className="text-[15px] text-fg-muted">Reminded {hm(r.at)}</span>
                    : <button type="button" className={simpleButton} disabled={!!busy} aria-label={`Remind ${shortName(r.p.full_name)}`} onClick={() => remind([r.p.id], 'work', r.p.id)}>{busy === r.p.id ? 'Sending' : 'Remind'}</button>)}
                  {r.left === 0 && r.total > 0 && <span className="text-[15px] font-semibold text-accent-fg">All done</span>}
                </div>
              </li>
            ))}
            {team.length === 0 && <li className="py-4 text-fg-muted">No agents to show.</li>}
          </ul>
        )}
        <p className="mt-3 text-[14px]"><Link to="/people/today" className="link">See every task of the team</Link></p>
      </SimpleSection>

<SimpleSection title={access.isMd ? 'The Call Center’s week' : 'My week'} right={<Link to="/call-center/results" className="link inline-flex items-center min-h-[44px]">See every number</Link>}>
        {scores.error ? <p className="py-3 text-fg-muted">The score could not be loaded.</p> : !score ? <div className="h-28 skeleton rounded-[10px]" /> : (
          <div className="mt-3 grid gap-8 sm:grid-cols-[180px_minmax(0,1fr)] items-start">
            <div><p className="text-[44px] leading-none font-semibold tabular-nums tracking-[-0.02em]">{score.score ?? 'None'}</p><p className="mt-2 text-fg-muted">{score.score === null ? 'yet, nothing to count' : score.learning ? 'of 100, learning weeks: it does not count yet' : 'of 100'}</p></div>
            <dl className="divide-y divide-line border-y border-line">
              {(['team', 'duties', 'promises'] as ScoreLine['area'][]).map((k) => {
                const l = score.lines.filter((x) => x.area === k && x.points !== null && x.max);
                const worst = l.filter((x) => !x.ok).sort((x, y) => x.points! / x.max - y.points! / y.max)[0];
                return <div key={k} className="flex flex-wrap justify-between gap-x-6 gap-y-0.5 py-3"><dt className="font-medium">{AREA[k]}<span className="block text-[14px] font-normal text-fg-muted">{worst ? `Lowest: ${inSentence(worst.label)}, ${worst.have} of ${worst.total}` : l.length ? 'Everything reached the goal' : 'Nothing to count yet'}</span></dt><dd className="tabular-nums">{l.length ? `${Math.round(l.reduce((x, y) => x + y.points!, 0))} of ${l.reduce((x, y) => x + y.max, 0)}` : ''}</dd></div>;
              })}
            </dl>
          </div>
        )}
      </SimpleSection>

      <SimpleSection title="Our drivers" right={<Link to={drivers?.may != null ? '/call-center/driver-success' : '/call-center/driver-follow-up'} className="link inline-flex items-center min-h-[44px]">Open</Link>}>
        {drivers?.may != null && <p className="py-3 border-t border-line"><b>{drivers.may} of {drivers.drivers} may drive.</b> Yesterday {drivers.online8} {drivers.online8 === 1 ? 'was' : 'were'} online 8 hours, and {drivers.lost} trip{s(drivers.lost ?? 0)} {drivers.lost === 1 ? 'was' : 'were'} cancelled after a yes. {drivers.total ? `${drivers.total - (drivers.left ?? 0)} of ${drivers.total} calls made today.` : ''}</p>}
        <p className="py-3 border-y border-line">{appDays.data ? (low.length ? <><b>{low.length} of {appDays.data.filter((x) => !x.excused).length}</b> made less than half of their deposit through the app yesterday. {ruleFrom && ruleFrom < today ? `${low.filter((x) => x.call_reason).length} asked why.` : 'The rule has not started, so nobody is asked yet.'}</> : 'Every driver made enough through the app yesterday.') : 'Counting yesterday’s trips.'} {(flags.data ?? []).some((f) => f.step === 'placide' || f.step === 'approve') && <>{(flags.data ?? []).filter((f) => f.step === 'placide' || f.step === 'approve').length} with Placide.</>}</p>
      </SimpleSection>

      <NewPeople name={people.name} />

      <AskBox asks={(asks.data ?? []).filter((x) => people.agents.some((p) => p.id === x.from_id) || x.from_id === people.head)} name={people.name} />

      {giving !== null && <AssignTaskModal open onClose={() => setGiving(null)} defaultUserId={giving} employees={people.agents as unknown as Profile[]} onAssigned={() => void day.refetch()} />}
      {review && <TaskReviewModal open task={review} onClose={() => setReview(null)} onReviewed={() => { void toCheck.refetch(); void day.refetch(); }} />}
    </SimplePage>
  );
}

// The head is scored on the whole team.
function AgentScore({ id }: { id: string | null }) { return <ScorePill s={useScores(id, 1).data?.[0]} />; }
