import { Link } from 'react-router-dom';
import { CarFront, Clapperboard, ClipboardList, DoorOpen, Flag as FlagIcon, MessageCircle, PhoneCall, Receipt, Users2 } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { useAccess } from '../../os/access';
import { kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { useCallCenterPeople } from '../../lib/callCenterPeople';
import { KIND, promiseState, turnToday, useAsks, useCheckIns, usePromises, useScores } from '../../lib/checkIns';
import { FlagStep, under, useAppDays, useCcSettings, useFlags } from '../../lib/driverFlags';
import { useFinesLine } from '../../lib/finesPapers';
import { useCommLine } from '../../lib/messages';
import { useMyRides, useTransportLine } from '../../lib/transport';
import { useRoomLine, useTeamMeeting } from '../../lib/rooms';
import { whereText } from '../../lib/roomRules';
import { studioTodo, useStudio } from '../../lib/studio';
import { useLostTrips, useSuccessLine } from '../../lib/success';
import { ago } from '../../lib/messageRules';
import { thisWeek, useRotaDays } from '../../lib/rota';
import { Box, rwf } from '../../ui/kit';
import { ScorePill } from '../../pages/callCenter/ResultsPage';
import { AskBox } from './AskBox';

const row = 'flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 min-h-[44px]';

/** An agent's own part: the meeting that is open, promises, results, and drivers to ask. */
export default function AgentToday() {
  const { profile } = useAuth();
  const today = kigaliToday();
  const yesterday = shiftDay(today, -1);
  const people = useCallCenterPeople();
  const meetings = useCheckIns(shiftDay(today, -14), 15_000);
  const promises = usePromises(shiftDay(today, -7));
  const score = useScores(profile?.id ?? null, 1, !!profile).data?.[0];
  const rota = useRotaDays(thisWeek(), shiftDay(thisWeek(), 6));
  // Nobody asks drivers about app money before the rule starts.
  const from = useCcSettings().data?.app_money_from;
  const started = !!from && from <= yesterday;
  const low = (useAppDays(yesterday, yesterday, started).data ?? []).filter((x) => under(x) && !x.call_reason);
  const asks = useAsks();
  const open = (meetings.data ?? []).filter((c) => c.status === 'open' && c.recorder_id === profile?.id && c.day === today);
  const mine = (promises.data ?? []).filter((p) => p.owner_id === profile?.id && ['open', 'broken'].includes(promiseState(p)));
  // Agents only see their own meetings, so they can tell only whether they were met this week.
  const myTurn = !!profile && !!meetings.data && !!rota.data && !open.length && turnToday([profile.id], rota.data, meetings.data) === profile.id;
  const meet = useTeamMeeting('call_center').data;
  return (
    <>
      <LostForMe />
      <StudioForMe />
      <RoomsForMe />
      <TransportForMe />
      <DriversForMe />
      <MessagesForMe />
      <FinesForMe />
      <Box title="You and your team" icon={ClipboardList} padded={false} right={<Link to="/call-center/results" className="text-caption link inline-flex items-center gap-2">My results <ScorePill s={score} /></Link>}>
        <ul className="divide-y divide-line-muted text-body">
          {open.map((c) => <li key={c.id} className={`${row} bg-accent-muted`}><span><b>{KIND[c.kind].title} is open.</b> You fill in the form.</span><Link to={`/call-center/meetings?m=${c.id}`} className="btn-primary">Open the form</Link></li>)}
          {myTurn && <li className={row}><span>You have not had your meeting with Administration and {people.headName || 'your head'} this week. It may be today at {meet?.moved ?? meet?.start ?? '15:00'}{meet ? `, ${whereText({ place: meet.place, room: meet.room, place_note: meet.note })}` : ''}.</span><Link to="/call-center/meetings" className="link">Your meetings</Link></li>}
          {low.length > 0 && <li className={row}><span><b>{low.length} driver{low.length === 1 ? '' : 's'} to ask:</b> little money through the app yesterday.</span><Link to="/call-center/driver-follow-up" className="link">Call them</Link></li>}
          {mine.map((p) => <li key={p.id} className={row}><span>You promised: {p.text}</span><Link to="/call-center/meetings" className="link">{promiseState(p) === 'broken' ? 'Late' : 'Open'}</Link></li>)}
          {!open.length && !myTurn && !low.length && !mine.length && <li className={`${row} text-fg-muted`}>No meeting, promise or driver call is waiting.</li>}
        </ul>
      </Box>
      <FlagsForMe />
      <div className="card p-4"><AskBox asks={asks.data ?? []} name={people.name} /></div>
    </>
  );
}

/** A driver said yes, then the trip was cancelled: whoever is on shift calls the client at once. */
function LostForMe() {
  const xs = useLostTrips().data ?? [];
  if (!xs.length) return null;
  return (
    <Box title="Cancelled trips" icon={PhoneCall} padded={false}>
      <ul className="text-body"><li className={`${row} bg-accent-muted`}><span><b>{xs.length} trip{xs.length === 1 ? '' : 's'} cancelled after a driver said yes.</b> Call the client now: do they still need a car?</span><Link to="/call-center/lost-trips" className="btn-primary">Call</Link></li></ul>
    </Box>
  );
}

/** The next things of the Studio, for the person in charge of social media. */
function StudioForMe() {
  const holds = useAccess().duties.has('social_media');
  const d = useStudio(holds).data;
  if (!holds || !d) return null;
  const t = studioTodo(d, kigaliToday()), items: [string, string, string, string, boolean][] = [
    ...t.out.map((p): [string, string, string, string, boolean] => [`Post “${p.title}”.`, p.post_time ? `At ${p.post_time.slice(0, 5)}. It has a yes.` : 'It has a yes.', 'Open', `/growth/studio?p=${p.id}`, true]),
    ...t.changes.map((p): [string, string, string, string, boolean] => [`Change “${p.title}”.`, p.answer ?? '', 'Open', `/growth/studio?p=${p.id}`, true]),
    ...(t.numbers.length ? [[`Write the numbers of ${t.numbers.length} post${t.numbers.length === 1 ? '' : 's'}.`, '', 'Write', '/growth/studio', false] as [string, string, string, string, boolean]] : []),
    ...(t.film.length ? [[`${t.film.length} video${t.film.length === 1 ? '' : 's'} to film.`, 'The script has a yes.', 'Open', '/growth/studio?t=scripts', false] as [string, string, string, string, boolean]] : []),
    ...(!t.comments ? [['Comments and messages of today.', 'Press “All answered” when it is done.', 'Open', '/growth/studio', false] as [string, string, string, string, boolean]] : []),
  ];
  return (
    <Box title="Social media" icon={Clapperboard} padded={false} right={<Link to="/growth/studio" className="text-caption link">The Studio</Link>}>
      <ul className="divide-y divide-line-muted text-body">{items.length ? items.slice(0, 5).map(([b, note, button, to, now]) => <li key={b} className={`${row} ${now ? 'bg-accent-muted' : ''}`}><span><b>{b}</b> {note}</span><Link to={to} className={now ? 'btn-primary' : 'link'}>{button}</Link></li>) : <li className={`${row} text-fg-muted`}>Everything of today is done.</li>}</ul>
    </Box>
  );
}

/** Meetings without a room, for the person in charge of rooms. */
function RoomsForMe() {
  const r = useRoomLine(useAccess().duties.has('internal_transport')).data;
  if (!r?.mine) return null;
  return (
    <Box title="Meeting rooms" icon={DoorOpen} padded={false}>
      <ul className="divide-y divide-line-muted text-body">
        <li className={`${row} ${r.missing ? 'bg-accent-muted' : ''}`}><span><b>{r.missing ? `${r.missing} meeting${r.missing === 1 ? ' needs' : 's need'} a room before tomorrow evening.` : 'Today and tomorrow have their rooms.'}</b>{r.week > r.missing ? ` ${r.week - r.missing} more in the next seven days.` : ''}</span><Link to="/meetings/rooms" className={r.missing ? 'btn-primary' : 'link'}>{r.missing ? 'Write the rooms' : 'Open'}</Link></li>
        {r.returns > 0 && <li className={row}><span><b>{r.returns} room{r.returns === 1 ? '' : 's'} to give back.</b> The meeting changed.</span><Link to="/meetings/rooms" className="link">See which</Link></li>}
      </ul>
    </Box>
  );
}

/** The calls of today, for the person in charge of driver success. */
function DriversForMe() {
  const holds = useAccess().duties.has('driver_success');
  const d = useSuccessLine(holds).data;
  if (!holds || !d) return null;
  const left = d.left ?? 0, total = d.total ?? 0;
  return (
    <Box title="Driver success" icon={Users2} padded={false}>
      <ul className="divide-y divide-line-muted text-body">
        <li className={`${row} ${left ? 'bg-accent-muted' : ''}`}><span><b>{left ? `${left} call${left === 1 ? '' : 's'} to make today.` : total ? 'Every call of today is made.' : 'No call is planned today.'}</b> {d.may} of {d.drivers} drivers may drive, {d.online8} online 8 hours yesterday.</span><Link to="/call-center/driver-success" className={left ? 'btn-primary' : 'link'}>{left ? 'Start' : 'Open'}</Link></li>
        {(d.to_send ?? 0) > 0 && <li className={row}><span><b>{d.to_send} Monday message{d.to_send === 1 ? '' : 's'} to send.</b> Read each one first.</span><Link to="/call-center/driver-success?t=messages" className="link">Read and send</Link></li>}
        {(d.late ?? 0) > 0 && <li className={row}><span><b>{d.late} problem{d.late === 1 ? '' : 's'} without an answer.</b> Ask again.</span><Link to="/call-center/driver-success?t=problems" className="link">Open</Link></li>}
      </ul>
    </Box>
  );
}

/** Who waits for an answer, for the person in charge of messages; what I am asked, for anyone else. */
function MessagesForMe() {
  const holds = useAccess().duties.has('communications');
  const m = useCommLine().data;
  if (!m || (!holds && !m.mine)) return null;
  const n = m.waiting ?? 0, owners = m.owners ?? 0, heard = m.heard ?? 0, ready = (m.checked ?? 0) - heard;
  return (
    <Box title="Messages" icon={MessageCircle} padded={false}>
      <ul className="divide-y divide-line-muted text-body">
        {m.mine > 0 && <li className={`${row} bg-accent-muted`}><span><b>{m.mine} question{m.mine === 1 ? '' : 's'} for you to answer.</b></span><Link to="/call-center/messages" className="btn-primary">Answer</Link></li>}
        {holds && <li className={`${row} ${n ? 'bg-accent-muted' : ''}`}><span><b>{n ? `${n} ${n === 1 ? 'person waits' : 'people wait'} for an answer.` : 'Nobody is waiting.'}</b>{n > 0 && m.oldest ? ` The oldest since ${ago(m.oldest, Date.now())}.` : ''}{m.late ? ` ${m.late} late.` : ''}</span><Link to="/call-center/messages" className={n ? 'btn-primary' : 'link'}>{n ? 'Answer' : 'Open'}</Link></li>}
        {holds && <li className={row}><span><b>{heard} of {owners} owners</b> got the weekly news.{ready > 0 ? ` ${ready} ready to send.` : heard < owners ? ' The others wait for the money check.' : ''}</span><Link to="/call-center/write?t=owners" className={ready > 0 ? 'btn-primary' : 'link'}>{ready > 0 ? 'Send' : 'Open'}</Link></li>}
        {holds && (m.returned ?? 0) > 0 && <li className={row}><span><b>{m.returned} text{m.returned === 1 ? '' : 's'} sent back to you.</b> Change and send again.</span><Link to="/call-center/write" className="link">Open</Link></li>}
      </ul>
    </Box>
  );
}

/** My pickup place when it is missing; the rides to plan, for the person in charge of transport. */
function TransportForMe() {
  const a = useAccess(), holds = a.duties.has('internal_transport');
  const me = useMyRides().data;
  const t = useTransportLine(holds || a.duties.has('fines_tracker')).data;
  const place = !!me && (!me.me || (!me.me.alone && (!me.me.point || !me.me.phone)));
  const items: [string, string, string, string][] = [];
  if (place) items.push(['Write where the moto finds you.', 'It takes one minute, and only the rider and the people in charge see it.', 'Write it', '/me/transport']);
  if (t?.riders_check) items.push([`Check the papers of ${t.riders_check} moto rider${t.riders_check === 1 ? '' : 's'}.`, 'No ride before your yes.', 'Check', '/call-center/transport?t=places']);
  if (holds && t) {
    if (t.waiting) items.push([`${t.waiting} ride request${t.waiting === 1 ? '' : 's'} to answer.`, t.late ? `${t.late} late.` : 'In one hour.', 'Answer', '/call-center/transport?t=requests']);
    if (!t.riders) items.push(['Add the moto riders.', 'Two riders and one spare. Then the rides fill in by themselves.', 'Add', '/call-center/transport?t=places']);
    else if (t.no_rider) items.push([`${t.no_rider} ride${t.no_rider === 1 ? ' has' : 's have'} no rider yet.`, 'Before tomorrow night.', 'Plan', '/call-center/transport']);
    if (t.to_send) items.push([`Send tomorrow’s list to ${t.to_send} rider${t.to_send === 1 ? '' : 's'}.`, 'Then wait for the yes.', 'Send', '/call-center/transport?t=lists']);
    if (t.week_to_send) items.push(['Send last week’s rides for payment.', '', 'Send', '/call-center/transport?t=pay']);
    if (!t.car_set) items.push(['Choose the team car.', 'And who may drive it.', 'Choose', '/call-center/transport']);
  }
  if (!items.length && !holds) return null;
  return (
    <Box title="Transport" icon={CarFront} padded={false}>
      <ul className="divide-y divide-line-muted text-body">
        {items.map(([b, note, button, to], i) => <li key={b} className={`${row} ${i === 0 ? 'bg-accent-muted' : ''}`}><span><b>{b}</b> {note}</span><Link to={to} className={i === 0 ? 'btn-primary' : 'link'}>{button}</Link></li>)}
        {holds && t && <li className={row}><span>{t.of ? <><b>{t.ok} of {t.of}</b> brought to work on time this week.</> : 'No moto ride counted yet this week.'}</span><Link to="/call-center/transport" className="link">Open</Link></li>}
      </ul>
    </Box>
  );
}

/** The fines and papers of whoever follows them: the check of today first. */
function FinesForMe() {
  const mine = useAccess().duties.has('fines_tracker');
  const f = useFinesLine(mine).data;
  if (!mine || !f) return null;
  const left = f.cars - f.answered, gap = f.needed - f.on_file;
  return (
    <Box title="Fines and papers" icon={Receipt} padded={false}>
      <ul className="divide-y divide-line-muted text-body">
        <li className={`${row} ${f.sent ? '' : 'bg-accent-muted'}`}><span><b>{f.sent ? 'Fines checked, report sent.' : left === 0 ? 'Every car is checked.' : f.answered ? `${left} car${left === 1 ? '' : 's'} left to check for fines.` : `Check the fines of ${f.cars} cars.`}</b> {f.open ? `${f.open} open, ${rwf(f.open_total)}.` : 'No open fine.'}</span><Link to="/call-center/fines" className={f.sent ? 'link' : 'btn-primary'}>{f.sent ? 'Open' : left === 0 ? 'Send the report' : f.answered ? 'Go on' : 'Start'}</Link></li>
        {f.returned > 0 && <li className={row}><span><b>{f.returned} driver paper{f.returned === 1 ? '' : 's'} sent back to you.</b> Correct and add again.</span><Link to="/call-center/papers?t=drivers" className="link">Open</Link></li>}
        {f.to_confirm > 0 && <li className={row}><span><b>{f.to_confirm} driver paper{f.to_confirm === 1 ? '' : 's'} to confirm.</b></span><Link to="/call-center/papers?t=drivers" className="link">Confirm</Link></li>}
        <li className={row}><span>{gap > 0 ? `${gap} papers still missing, ${f.on_file} of ${f.needed} are here.` : 'Every paper is here.'}{f.ending > 0 ? ` ${f.ending} end${f.ending === 1 ? 's' : ''} in 30 days or ended.` : ''}</span><Link to="/call-center/papers" className="link">Open</Link></li>
      </ul>
    </Box>
  );
}

/** Flagged drivers waiting for this person: driver success, or Placide. */
export function FlagsForMe() {
  const a = useAccess();
  const step: FlagStep | null = a.duties.has('car_recovery') ? 'placide' : a.duties.has('driver_success') ? 'help' : null;
  const list = (useFlags(!!step).data ?? []).filter((f) => f.step === step);
  if (!step || !list.length) return null;
  return (
    <Box title={step === 'placide' ? 'Drivers waiting for your decision' : 'Drivers to help'} icon={FlagIcon} padded={false} right={<Link to="/call-center/driver-follow-up" className="text-caption link">Open</Link>}>
      <ul className="divide-y divide-line-muted text-body">{list.slice(0, 6).map((f) => <li key={f.id} className={row}><span className="font-medium">{f.driver?.full_name.trim()} <span className="font-normal text-fg-muted">{f.vehicle?.plate_number}</span></span><span className="text-fg-muted">{[...f.log].sort((x, y) => y.at.localeCompare(x.at))[0]?.note ?? ''}</span></li>)}</ul>
    </Box>
  );
}
