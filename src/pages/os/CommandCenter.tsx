import { useMemo, useState } from 'react';
import { useTheme } from '../../lib/theme';
import { Link } from 'react-router-dom';
import { ChevronDown, LocateFixed, X } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { usePeople, useToReview } from '../../lib/company';
import { useUnreadComments } from '../../lib/hooks';
import { kFormat, kigaliHour } from '../../lib/kigali';
import { hhmm } from '../../lib/meetings';
import { usePerformanceData, collected, driverRows, kDay, periodOf, today } from '../../lib/performance';
import { sundayOf } from '../../lib/recovery';
import { shortName } from '../../lib/names';
import { Task } from '../../lib/supabase';
import { rwf, rwfShort } from '../../ui/kit';
import { Need, sentence } from '../../ui/simple';
import { ago, CAR_STATE, CarState, LiveCar, useLiveCars } from '../../lib/liveMap';
import { localPhone } from '../../lib/dispatch';
import LiveMap, { KIGALI } from '../../components/map/LiveMap';
import TaskReviewModal from '../../components/TaskReviewModal';
import RecordIncomeModal from '../../components/fleetMoney/RecordIncomeModal';
import { turnToday, useAsks, useCheckIns, useFleetScores, useScores } from '../../lib/checkIns';
import { useDuties } from '../../lib/callTickets';
import { useApprovals, useBankBoard } from '../../lib/approvals';
import { useOwnerPays } from '../../lib/fleetMoney';
import { useFinesLine } from '../../lib/finesPapers';
import { useCommLine } from '../../lib/messages';
import { useTransportLine } from '../../lib/transport';
import { useItDesk } from '../../lib/itDesk';
import { useSuccessLine } from '../../lib/success';
import { ago as waited } from '../../lib/messageRules';
import { cardState, useCarCards } from '../../lib/carCards';
import { fleetMeetingsDue } from '../fleetMoney/FleetMeetingsPage';
import { useCallCenterPeople } from '../../lib/callCenterPeople';
import { useFlags } from '../../lib/driverFlags';
import { firstDaysLine, useNewPeople } from '../../lib/firstDays';
import { thisWeek, useRotaDays } from '../../lib/rota';
import { shiftDay } from '../../lib/fleet';
import { useWaitingYes } from '../../lib/waitingYes';
import { withRoom } from '../../lib/roomRules';
import { useRoomLine, useTeamMeeting } from '../../lib/rooms';
import { MeetNote } from '../meetings/MeetNote';
import { useTodayMeetings } from '../meetings/TodayMeetingsCard';

const s = (n: number) => (n === 1 ? '' : 's');

// The MD's home (24 Dec 2026): a live map of Kigali with every driver of the
// app, and on it one card with what needs a decision, the week's money and one
// line per department. The Shell gives this page the whole window (`map`).
export default function CommandCenter() {
  const { theme } = useTheme();
  const { profile } = useAuth();
  const { data } = usePerformanceData();
  const { profiles } = usePeople();
  const { reviews, reload } = useToReview(profile?.id);
  const unread = useUnreadComments(profile);
  const meetings = useTodayMeetings();
  const [review, setReview] = useState<Task | null>(null);
  const [income, setIncome] = useState(false);
  const t = today();
  const week = sundayOf(t);


  const pulse = useMemo(() => {
    if (!data) return null;
    const drivers = driverRows(data, periodOf(7)).filter((r) => !r.end && r.driver.vehicle_id);
    const notPaid = drivers.filter((r) => !r.standing.isCleared && !r.standing.pausedToday);
    const openCases = data.tickets.filter((x) => ['open', 'in_progress', 'waiting_on_caller'].includes(x.status));
    // Money a driver says they paid counts here at once; what is not confirmed yet is said beside it.
    return {
      week: collected(data, week, t),
      unconfirmed: data.deposits.filter((x) => x.status === 'pending' && x.paid_date >= week && x.paid_date <= t).reduce((a, x) => a + Number(x.amount), 0),
      drivers: drivers.length, notPaid: notPaid.length, owed: notPaid.reduce((a, r) => a + r.standing.owes, 0),
      onShift: data.shifts.filter((x) => x.status === 'open').length, openCases: openCases.length,
      unanswered: openCases.filter((x) => !x.first_response_at && x.assigned_at && Date.now() - new Date(x.assigned_at).getTime() > 2 * 3600000).length,
      outreach: data.outreach.filter((o) => kDay(o.created_at) === t).length,
    };
  }, [data, t, week]);


  // The Call Center: today's meetings, what the head asks for, cars to take, the score.
  const cc = useCallCenterPeople();
  const checkIns = useCheckIns(shiftDay(today(), -35), 60_000);
  const ccWeek = useRotaDays(thisWeek(), shiftDay(thisWeek(), 6));
  const ccScore = useScores(null, 1).data?.[0];
  const allAsks = (useAsks().data ?? []).filter((x) => !x.answered_at);
  const flags = useFlags().data ?? [];
  // The cars and their money: the score, what waits for a yes, today's meeting, Saturday's bank check.
  const fleetLead = useDuties().car_recovery?.profile_id ?? '';
  const fleetName = fleetLead ? cc.name(fleetLead) : 'Fleet';
  const fleetScore = useFleetScores(1).data?.[0];
  const yes = useApprovals(true);
  const fleetMeet = useCheckIns(shiftDay(today(), -35), 60_000, 'fleet').data;
  const cards = useCarCards().data;
  const bank = useBankBoard().data;
  const fines = useFinesLine().data;
  const comm = useCommLine().data;
  const rides = useTransportLine().data;
  const drv = useSuccessLine().data;
  const desk = useItDesk().data;
  const commYes = (comm?.texts_wait ?? 0) + (comm?.answers_wait ?? 0);
  const owners = useOwnerPays().data;
  const fleetDue = fleetMeet ? fleetMeetingsDue(fleetMeet, true, today()) : [];
  const saturday = new Date(`${today()}T12:00:00Z`).getUTCDay() === 6;
  const bankLate = !!bank?.length && saturday && bank.some((b) => !b.last || b.last.at < `${shiftDay(today(), -1)}T22:00:00`);
  const lateOwners = (owners ?? []).filter((o) => o.item?.status === 'approved' && (o.item.pay_on ?? '') < today()).length;
  const notEarning = (cards ?? []).filter((c) => ['stopped', 'no_driver'].includes(cardState(c))).length;
  // New people: at the end of their two weeks, or a step three days late.
  const newPeople = (useNewPeople(true).data ?? []).filter((p) => (p.until && p.until <= today()) || p.steps.some((x) => !x.done_at && x.late_level >= 3));
  const asks = allAsks.filter((x) => x.from_id !== fleetLead), fleetAsks = allAsks.filter((x) => x.from_id === fleetLead);
  const toApprove = flags.filter((f) => f.step === 'approve');
  const todays = (checkIns.data ?? []).filter((c) => c.day === today());
  const turn = checkIns.data && ccWeek.data && !todays.some((c) => c.kind === 'agent' && c.status === 'done')
    ? todays.find((c) => c.kind === 'agent')?.agent_id ?? turnToday(cc.agents.map((p) => p.id), ccWeek.data, checkIns.data) : null;
  const meetHead = !!checkIns.data && !!cc.headName && !todays.some((c) => c.kind === 'daily' && c.status === 'done') && new Date(`${today()}T12:00:00Z`).getUTCDay() !== 0;
  const ccMeet = useTeamMeeting('call_center').data, fleetMeetRoom = useTeamMeeting('fleet').data, roomLine = useRoomLine().data;
  const wait = useWaitingYes();
  const studioAsks = wait.posts.length + wait.films.length, studioWeek = (wait.studio?.posts ?? []).filter((p) => !['idea', 'dropped'].includes(p.step) && (p.post_date ?? '') >= thisWeek() && (p.post_date ?? '') <= shiftDay(thisWeek(), 6));
  const toMeet = [meetHead ? cc.headName : '', turn ? cc.name(turn) : ''].filter(Boolean);

  const w = data?.waiting;
  const newest = reviews[0];
  const newestBy = newest && profiles.find((p) => p.id === newest.user_id);
  const needs: Need[] = w ? [
    w.emergencies > 0 && { id: 'emergency', title: `${w.emergencies} emergenc${w.emergencies === 1 ? 'y' : 'ies'} to acknowledge`, note: 'Reported by the Call Center', button: 'Open', to: '/me/cases' },
    toApprove.length > 0 && { id: 'cars', title: `Say yes or no: take ${toApprove.length === 1 ? 'a car' : `${toApprove.length} cars`} back`, note: `Placide asks about ${toApprove.map((f) => f.driver?.full_name.trim()).join(', ')}`, button: 'Decide', to: '/call-center/driver-follow-up' },
    yes.count > 0 && { id: 'yes', title: `Say yes or no to ${yes.count === 1 ? 'one thing' : `${yes.count} things`} about money`, note: [yes.sent.length && `${yes.sent.length} owner${s(yes.sent.length)} to pay`, yes.costs.length && `${yes.costs.length} expense${s(yes.costs.length)}`, yes.people.length && `${yes.people.length} supplier${s(yes.people.length)}`, yes.changed.length && 'a changed account', yes.claimed.length && `${yes.claimed.length} old payment${s(yes.claimed.length)}`].filter(Boolean).join(', '), button: 'Decide', to: '/fleet/approvals' },
    studioAsks > 0 && { id: 'studio', title: `Say yes or no to ${studioAsks} thing${s(studioAsks)} from social media`, note: [...wait.films.map(() => 'Filming time'), ...wait.posts.map((p) => p.title)].slice(0, 3).join(', '), button: 'Decide', to: '/approvals' },
    fleetAsks.length > 0 && { id: 'fleet-asks', title: `Answer ${fleetName}`, note: fleetAsks[fleetAsks.length - 1].text, button: 'Answer', to: '/?as=fleet' },
    fleetDue.length > 0 && { id: 'fleet-meet', title: fleetDue.includes('weekly') ? `Weekly review with ${fleetName}, 45 minutes` : fleetDue.includes('daily') ? `Meet ${fleetName}, 15 minutes` : `Private one-on-one with ${fleetName}`, note: fleetDue.includes('weekly') || fleetDue.includes('daily') ? MeetNote(fleetMeetRoom) : 'The numbers are ready', button: 'Start', to: '/fleet/meetings' },
    (rides?.md ?? 0) > 0 && { id: 'rides', title: `Say yes or no: the team car leaves Kigali`, note: rides!.md === 1 ? 'One ride waits for you' : `${rides!.md} rides wait for you`, button: 'Decide', to: '/call-center/transport?t=requests' },
    bankLate && { id: 'bank', title: 'Check the bank, 5 minutes', note: 'Write what each account shows today', button: 'Check', to: '/finance/bank-check' },
    asks.length > 0 && { id: 'asks', title: `Answer ${asks.length} request${s(asks.length)} from the Call Center`, note: asks[asks.length - 1].text, button: 'Answer', to: '/?as=call_center' },
    ...newPeople.slice(0, 2).map((p) => ({ id: `new-${p.profile_id}`, title: p.until && p.until <= today() ? `Decide: is ${cc.name(p.profile_id)} ready?` : `${cc.name(p.profile_id)} is new and needs help`, note: firstDaysLine(p), button: 'Open', to: `/call-center/results?p=${p.profile_id}` })),
    ...(desk?.said ?? []).filter((x) => x.kind === 'stuck' && !x.answered_at).map((x) => ({ id: `it-${x.id}`, title: `${desk!.name ?? 'IT'} needs you`, note: x.body, button: 'Answer', to: '/?as=it' })),
    ...(desk?.first ?? []).filter((x) => x.state === 'ready').map((x) => ({ id: `ready-${x.id}`, title: `Is it live? ${x.title}`, note: `${desk!.name ?? 'IT'} says it works`, button: 'Look', to: '/?as=it' })),
    toMeet.length > 0 && { id: 'meet', title: `Meet ${toMeet.join(' and ')} today`, note: MeetNote(ccMeet, 'Call Center. The forms are ready'), button: 'Start', to: '/call-center/meetings' },
    w.deposits > 0 && { id: 'deposits', title: `Confirm ${w.deposits} deposit${s(w.deposits)}`, note: 'Money drivers say they paid', button: 'Check', to: '/finance/confirmations' },
    w.finance > 0 && { id: 'finance', title: `Approve ${w.finance} finance entr${w.finance === 1 ? 'y' : 'ies'}`, note: `${rwf(w.financeAmount)} in all`, button: 'Check', to: '/finance/ledger' },
    w.pauses > 0 && { id: 'pauses', title: `${w.pauses} driver${s(w.pauses)} ask${w.pauses === 1 ? 's' : ''} for days off`, note: 'The car rests while they are away', button: 'Answer', to: '/fleet/days-off' },
    reviews.length > 0 && { id: 'reviews', title: `Check ${reviews.length} finished task${s(reviews.length)}`, note: `${newest.title}${newestBy ? `, by ${shortName(newestBy.full_name)}` : ''}`, button: 'Review', onClick: () => setReview(newest) },
    unread > 0 && { id: 'comments', title: `Read ${unread} new comment${s(unread)}`, note: 'On your tasks and the team’s', button: 'Read', to: '/me/comments' },
    meetings.toBook.length > 0 && { id: 'book', title: `Book ${meetings.toBook.map((x) => x.name).join(', ')}`, button: 'Book', to: '/meetings?tab=book' },
    (desk?.live_left ?? 0) > 0 && { id: 'live', title: `Say what is live: ${desk!.live_left} old job${s(desk!.live_left)} of IT`, note: 'One press for each', button: 'Open', to: '/product/live' },
  ].filter(Boolean) as Need[] : [];

  const next = meetings.list?.find((m) => m.status === 'running') ?? meetings.list?.find((m) => m.status === 'scheduled');
  const over = <>{kFormat(Date.now(), 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}. {next
    ? <Link to={next.opens ?? `/meetings?m=${next.id}`} className="link">{next.status === 'running' ? `${withRoom(next)} is running now` : `Next meeting: ${withRoom(next)}, ${hhmm(next.scheduled_start)}`}</Link>
    : meetings.error ? 'Your meetings could not be loaded.' : meetings.list ? <Link to="/meetings" className="link">No more meetings today</Link> : null}</>;

  const departments: { name: string; to: string; line: string; ok?: boolean }[] = pulse && w ? [
    { name: 'Fleet', to: '/?as=fleet', line: [fleetScore?.score != null && `${fleetName} ${fleetScore.score}${fleetScore.learning ? ' (learning)' : ''}`, lateOwners > 0 && `${lateOwners} owner${s(lateOwners)} unpaid`, notEarning > 0 && `${notEarning} car${s(notEarning)} not earning`, pulse.notPaid ? `${pulse.notPaid} driver${s(pulse.notPaid)} owe ${rwf(pulse.owed)}` : 'every driver is paid up'].filter(Boolean).join(', '), ok: !pulse.notPaid && !lateOwners && !notEarning },
    { name: 'Money', to: '/?as=finance', line: w.finance ? `${w.finance} entr${w.finance === 1 ? 'y waits' : 'ies wait'} for approval` : 'Nothing waits for approval', ok: !w.finance },
    { name: 'Call Center', to: '/?as=call_center', line: `${ccScore?.score != null ? `${ccScore.score} of 100${ccScore.learning ? ' (learning)' : ''}, ` : ''}${pulse.onShift} on shift, ${pulse.openCases} open case${s(pulse.openCases)}${pulse.unanswered ? `, ${pulse.unanswered} with no reply after 2 hours` : ''}`, ok: !pulse.unanswered && pulse.onShift > 0 },
    ...(fines ? [{ name: 'Fines and papers', to: '/call-center/fines', line: `${fines.answered === fines.cars ? 'Every car checked today' : `${fines.answered} of ${fines.cars} cars checked today`}, ${fines.open} open fine${s(fines.open)}${fines.open ? ` (${rwf(fines.open_total)})` : ''}, ${fines.on_file} of ${fines.needed} papers here`, ok: fines.answered === fines.cars && !fines.open }] : []),
    ...(comm?.waiting != null ? [{ name: 'Messages', to: comm.texts_wait ? '/call-center/write' : comm.answers_wait ? '/call-center/messages?t=answers' : '/call-center/messages', line: `${commYes ? `${commYes} text${s(commYes)} for you to approve, ` : ''}${comm.waiting ? `${comm.waiting} ${comm.waiting === 1 ? 'person' : 'people'} waiting${comm.oldest ? `, oldest ${waited(comm.oldest, Date.now())}` : ''}` : 'nobody waiting'}, ${comm.heard} of ${comm.owners} owners heard from us`, ok: !comm.late && !comm.urgent && !commYes }] : []),
    ...(rides?.riders != null ? [{ name: 'Transport', to: '/call-center/transport', line: !rides.riders ? 'No moto rider yet' : `${rides.of ? `${rides.ok} of ${rides.of} brought to work on time` : 'no ride counted yet this week'}, the car was used ${rides.car_used} time${s(rides.car_used ?? 0)}${rides.late ? `, ${rides.late} request${s(rides.late)} late` : ''}`, ok: rides.riders > 0 && !rides.late && !rides.no_rider && !rides.late_moto }] : []),
    ...(drv?.may != null ? [{ name: 'Drivers', to: '/call-center/driver-success', line: `${drv.may} of ${drv.drivers} may drive, ${drv.online8} online 8 hours yesterday. ${drv.lost} trip${s(drv.lost ?? 0)} lost after a yes`, ok: undefined }] : []),
    ...(roomLine ? [{ name: 'Meeting rooms', to: '/meetings/rooms', line: roomLine.missing ? `${roomLine.missing} meeting${s(roomLine.missing)} without a room before tomorrow evening` : 'Today and tomorrow have their rooms', ok: !roomLine.late }] : []),
    ...(wait.studio ? [{ name: 'Social media', to: '/growth/studio', line: studioWeek.length ? `${studioWeek.length} of 4 posts planned this week, ${studioWeek.filter((p) => p.step === 'posted').length} out` : 'Nothing is planned this week', ok: studioWeek.length >= 4 }] : []),
    { name: 'Growth', to: '/?as=marketing_sales_bd', line: `${pulse.outreach} outreach call${s(pulse.outreach)} today` },
    { name: 'IT & Product', to: '/?as=it', line: desk ? `${desk.app?.down ? 'The app does not answer. ' : ''}${desk.week} save${s(desk.week)} of code in 7 days, ${desk.requests.length || 'no'} request${s(desk.requests.length)} waiting` : 'Loading', ok: desk ? !desk.app?.down && !desk.requests.length : undefined },
  ] : [];

  const live = useLiveCars();
  const [shown, setShown] = useState<Set<CarState>>(() => new Set(['trip', 'online', 'offline']));
  const [chosen, setChosen] = useState<number | null>(null);
  const [home, setHome] = useState(0);
  const [find, setFind] = useState<number | null>(null);
  // The card starts open on a computer and small on a phone, where the map comes first.
  const [open, setOpen] = useState(() => window.matchMedia('(min-width: 768px)').matches);
  const [q, setQ] = useState('');
  const cars = useMemo(() => live.data?.cars ?? [], [live.data]);
  const car = cars.find((c) => c.id === chosen) ?? null;
  const count = (st: CarState) => cars.filter((c) => c.state === st).length;
  const noPlace = cars.filter((c) => c.lat === null).length;
  const away = cars.filter((c) => c.lat !== null && !KIGALI.contains([c.lat, c.lng!])).length;
  const text = q.trim().toLowerCase();
  const found = text ? cars.filter((c) => `${c.name} ${c.plate ?? ''} ${(c.plate ?? '').replace(/\s/g, '')} ${c.phone ?? ''}`.toLowerCase().includes(text)).slice(0, 5) : [];
  const goTo = (c: LiveCar) => { setQ(''); setShown((x) => new Set(x).add(c.state)); setChosen(c.id); setFind(null); window.setTimeout(() => setFind(c.id), 60); };
  const toggle = (st: CarState) => setShown((x) => { const n = new Set(x); if (n.has(st)) n.delete(st); else n.add(st); return n; });
  const title = sentence(kigaliHour(Date.now()), shortName(profile?.full_name ?? ''), w ? needs.length : null);

  return (
    <div className="relative flex-1 min-h-0 overflow-hidden text-[15px]">
      <LiveMap cars={cars} dark={theme === 'dark'} shown={shown} chosen={chosen} onChoose={setChosen} home={home} find={find} />

      {/* What needs you, floating on the map */}
      <section aria-label="Your day" className="absolute z-[45] md:z-10 left-3 right-3 bottom-3 md:right-auto md:bottom-auto md:top-[72px] md:w-[372px] max-h-[72dvh] md:max-h-[calc(100dvh-88px)] flex flex-col rounded-[20px] bg-surface shadow-overlay overflow-hidden animate-fade-in">
        <h1 className="sr-only">{title}</h1>
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="shrink-0 w-full text-left flex items-start gap-3 px-5 pt-4 pb-3 hover:bg-hover">
          <span className="flex-1 min-w-0">
            <span className="block text-[20px] leading-[1.25] font-semibold tracking-[-0.01em]">{title}</span>
          </span>
          <ChevronDown size={20} className={`mt-0.5 shrink-0 text-fg-muted transition-transform ${open ? 'rotate-180 md:rotate-0' : 'md:-rotate-90'}`} />
        </button>
        {open && (
          <div className="overflow-y-auto px-5 pb-5">
            <p className="text-[14px] text-fg-muted">{over}</p>
            {!w ? <div className="space-y-2 pt-3">{[0, 1, 2].map((i) => <div key={i} className="h-12 skeleton rounded-[10px]" />)}</div> : (
              <ul className="mt-2 divide-y divide-line">
                {needs.map((n) => {
                  const inner = <><span className="flex-1 min-w-0"><span className="block font-medium">{n.title}</span>{n.note && <span className="block truncate text-[13px] text-fg-muted">{n.note}</span>}</span><span className="shrink-0 text-[14px] font-semibold text-accent-fg">{n.button}</span></>;
                  const cls = 'w-full flex items-center gap-3 py-3 text-left hover:bg-hover rounded-[10px]';
                  return <li key={n.id}>{n.to ? <Link to={n.to} className={cls}>{inner}</Link> : <button type="button" onClick={n.onClick} className={cls}>{inner}</button>}</li>;
                })}
              </ul>
            )}
            <Link to="/recovery" className="mt-3 block rounded-[14px] bg-[#2B4A2F] text-white px-4 py-3">
              <span className="flex items-baseline justify-between gap-3"><span className="text-[14px] text-[#D5E4D3]">Collected this week</span><span className="text-[20px] font-semibold">{pulse ? `${rwfShort(pulse.week)} RWF` : '…'}</span></span>
              {pulse && <span className="mt-1 block text-[13px] text-[#D5E4D3]">{pulse.unconfirmed ? `${rwfShort(pulse.unconfirmed)} not confirmed yet. ` : ''}{pulse.drivers - pulse.notPaid} of {pulse.drivers} drivers paid up.</span>}
            </Link>
            <div className="mt-3 flex flex-wrap gap-x-5 text-[14px] font-semibold text-accent-fg"><button type="button" className="min-h-[36px] hover:underline underline-offset-4" onClick={() => setIncome(true)}>Record income</button><Link to="/approvals" className="inline-flex items-center min-h-[36px] hover:underline underline-offset-4">Approvals</Link><Link to="/finance/bank-check" className="inline-flex items-center min-h-[36px] hover:underline underline-offset-4">Bank check</Link></div>
            <h2 className="mt-4 text-[14px] font-semibold text-fg-muted">Departments</h2>
            <ul>
              {departments.map((d) => (
                <li key={d.name}><Link to={d.to} className="flex items-start gap-2.5 py-2 -mx-2 px-2 rounded-[10px] hover:bg-hover">
                  <span aria-hidden className={`mt-[7px] w-2 h-2 shrink-0 ${d.ok === false ? 'rounded-[1px] bg-attention' : d.ok ? 'rounded-full bg-accent' : 'rounded-full bg-line-strong'}`} />
                  <span className="min-w-0"><span className="block font-medium leading-snug">{d.name}{d.ok === false && <span className="sr-only">, have a look</span>}</span><span className="block text-[13px] text-fg-muted">{d.line}</span></span>
                </Link></li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Colours: what they mean, how many, and a tap hides or shows them */}
      <div className="absolute z-10 top-[68px] md:top-auto md:bottom-4 left-3 right-3 md:left-[400px] md:right-24 flex flex-col md:items-center gap-2 pointer-events-none">
        {car && <CarCard car={car} onClose={() => setChosen(null)} onGo={() => goTo(car)} />}
        <div className="pointer-events-auto max-w-full self-start md:self-auto rounded-[16px] bg-surface shadow-overlay p-1.5 flex flex-wrap items-center gap-0.5 md:gap-1">
          {(['trip', 'online', 'offline'] as CarState[]).map((st) => (
            <button key={st} type="button" onClick={() => toggle(st)} aria-pressed={shown.has(st)} className={`h-9 px-1.5 md:px-2.5 rounded-[11px] inline-flex items-center gap-1.5 md:gap-2 text-[13px] md:text-[14px] whitespace-nowrap hover:bg-hover ${shown.has(st) ? '' : 'opacity-45 line-through'}`}>
              <span aria-hidden className="w-2.5 h-[18px] rounded-[4px]" style={{ background: CAR_STATE[st].color }} /><b className="tabular-nums">{live.data ? count(st) : '…'}</b> {CAR_STATE[st].label}
            </button>
          ))}
          <button type="button" onClick={() => setHome((n) => n + 1)} aria-label="Back to Kigali" className="h-9 px-1.5 md:px-2.5 rounded-[11px] inline-flex items-center gap-1.5 text-[14px] font-medium text-accent-fg hover:bg-hover"><LocateFixed size={15} /><span className="hidden md:inline">Kigali</span></button>
          <label className="relative hidden md:block">
            <span className="sr-only">Find a driver or plate</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) goTo(found[0]); if (e.key === 'Escape') setQ(''); }} placeholder="Find a driver or plate" className="h-9 w-44 px-3 rounded-[11px] bg-inset text-[14px] outline-none focus:ring-2 focus:ring-accent" />
            {text && (
              <span className="absolute bottom-11 left-0 w-64 rounded-[14px] bg-surface shadow-overlay p-1.5 flex flex-col">
                {found.map((c) => <button key={c.id} type="button" onClick={() => goTo(c)} className="text-left px-2.5 py-1.5 rounded-[10px] hover:bg-hover"><span className="block font-medium truncate">{c.name}</span><span className="block text-[13px] text-fg-muted">{c.plate ?? 'No plate'}, {CAR_STATE[c.state].label.toLowerCase()}{c.lat === null ? ', no place yet' : ''}</span></button>)}
                {!found.length && <span className="px-2.5 py-2 text-[14px] text-fg-muted">Nobody by that name or plate.</span>}
              </span>
            )}
          </label>
        </div>
        {(live.isError || noPlace > 0 || away > 0) && (
          <p role="status" className="pointer-events-auto self-start md:self-auto rounded-full bg-surface/95 shadow-overlay px-3 py-1 text-[13px] text-fg-muted">
            {live.isError ? `The cars could not be loaded: ${(live.error as Error).message}` : [away && `${away} outside Kigali`, noPlace && `${noPlace} with no place sent yet`].filter(Boolean).join(', ')}
          </p>
        )}
      </div>

      {income && <RecordIncomeModal onClose={() => setIncome(false)} />}
      {review && <TaskReviewModal open task={review} onClose={() => setReview(null)} onReviewed={() => { reload(); setReview(null); }} />}
    </div>
  );
}

function CarCard({ car, onClose, onGo }: { car: LiveCar; onClose: () => void; onGo: () => void }) {
  return (
    <div role="dialog" aria-label={car.name} className="pointer-events-auto w-full max-w-[340px] rounded-[16px] bg-surface shadow-overlay p-4 animate-fade-in">
      <div className="flex items-start gap-3">
        <span aria-hidden className="mt-0.5 w-3 h-6 rounded-[5px]" style={{ background: CAR_STATE[car.state].color }} />
        <div className="flex-1 min-w-0">
          <p className="font-semibold truncate">{car.name}</p>
          <p className="text-[14px] text-fg-muted">{car.plate ?? 'No plate'}. {CAR_STATE[car.state].label}, {car.lat === null ? 'no place sent yet' : `here ${ago(car.at)}`}.</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="btn-ghost p-1.5"><X size={16} /></button>
      </div>
      <div className="mt-3 flex flex-wrap gap-4 text-[14px] font-semibold text-accent-fg">
        {car.phone && <a href={`tel:${car.phone.replace(/[^\d+]/g, '')}`} className="hover:underline underline-offset-4">Call {localPhone(car.phone)}</a>}
        {car.lat !== null && <button type="button" onClick={onGo} className="hover:underline underline-offset-4">Go closer</button>}
        {car.driver && <Link to={`/fleet/drivers/${car.driver}`} className="hover:underline underline-offset-4">Driver page</Link>}
      </div>
    </div>
  );
}
