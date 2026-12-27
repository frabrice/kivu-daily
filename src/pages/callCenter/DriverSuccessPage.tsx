import { ReactNode, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Choice, Loading, NotLoaded } from '../../components/fleetMoney/parts';
import { AnswerForm, ApplicantForm, CallLink, ProblemRow, TalkForm } from '../../components/success/SuccessForms';
import WeekMessages from '../../components/success/WeekMessages';
import { useScores } from '../../lib/checkIns';
import { useDuties } from '../../lib/callTickets';
import { kigaliDay, kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { Applicant, BoardDriver, Item, LOSS_REASON, LossReason, Problem, TALK_REASON, TalkStep, useSuccessBoard } from '../../lib/success';
import { hours, Step, STEP_TAG, stepText } from '../../lib/successRules';
import { dayIn, dayWord } from '../../lib/transport';
import { GreenPanel, PanelRow, simpleButton, SimplePage, SimpleSection, SimpleTop } from '../../ui/simple';

type Tab = 'today' | 'drivers' | 'problems' | 'people' | 'messages' | 'lost';
const s = (n: number) => (n === 1 ? '' : 's');
const ul = 'divide-y divide-line border-b border-line';
const IDLE: Record<string, string> = { garage: 'In the garage', maintenance: 'Maintenance', battery: 'Battery problem', accident: 'Accident', fines: 'Stopped for fines', rest_day: 'Rest day', looking: 'Waiting for a driver', stopped: 'Stopped' };
const muted = 'text-[15px] text-fg-muted';
interface Talk { driver: BoardDriver; step: TalkStep; line: string; mark?: number }

/** Driver success (MD, 27 Dec 2026): who to call today and why, their problems, new people, and the Monday messages. */
export default function DriverSuccessPage() {
  const q = useSuccessBoard();
  const holder = useDuties().driver_success?.profile_id ?? null;
  const [params, setParams] = useSearchParams();
  const [talk, setTalk] = useState<Talk | null>(null);
  const [person, setPerson] = useState<Applicant | null>(null);
  const [answer, setAnswer] = useState<Problem | null>(null);
  const [openDriver, setOpenDriver] = useState('');
  const [said, setSaid] = useState('');
  const b = q.data;
  const score = useScores(holder, 1, !!holder && !!b?.lead).data?.[0];
  if (!b) return <SimplePage over="Driver success" title="Our drivers">{q.error ? <NotLoaded /> : <Loading />}</SimplePage>;

  const tabs = ([['today', 'Today', b.lead], ['drivers', 'All drivers', true], ['problems', 'Problems', true], ['people', 'New people', true], ['messages', 'Monday messages', b.lead], ['lost', 'Lost trips', true]] as [Tab, string, boolean][]).filter((x) => x[2]).map(([k, l]) => [k, l] as [Tab, string]);
  const asked = params.get('t') as Tab | null;
  const tab: Tab = tabs.some(([k]) => k === asked) ? asked! : b.lead ? 'today' : 'people';
  const go = (k: Tab) => { setSaid(''); setParams({ t: k }, { replace: true }); };
  const closed = (x?: string) => { setTalk(null); setPerson(null); setAnswer(null); if (x) setSaid(x); };
  const open = (f: () => void) => () => { setSaid(''); f(); };

  const may = b.drivers.filter((d) => !d.kept_off), off = b.drivers.filter((d) => d.kept_off);
  const yday = shiftDay(b.today, -1);
  const online8 = may.filter((d) => (d.days.find((x) => x.day === yday)?.online ?? 0) >= 480).length;
  const left = b.items.filter((i) => !i.done_at), done = b.items.length - left.length;
  const openProblems = b.problems.filter((p) => p.state === 'open' || p.state === 'date');
  const toCall = b.applicants.filter((a) => !a.verdict), ready = b.applicants.filter((a) => a.verdict === 'good');
  const byId = (id: string) => b.drivers.find((d) => d.id === id);
  const beforeRule = !!b.rule_from && b.today < b.rule_from;
  const toTell = b.drivers.filter((d) => !d.rule_told);
  const canCall = b.lead;

  const title = tab === 'today'
    ? left.length ? `${left.length} call${s(left.length)} to make today.` : b.items.length ? 'Every call of today is made.' : 'No call is planned today.'
    : tab === 'problems' ? (openProblems.length ? `${openProblems.length} problem${s(openProblems.length)} still open.` : 'No problem is open.')
    : tab === 'people' ? (toCall.length ? `${toCall.length} ${toCall.length === 1 ? 'person waits' : 'people wait'} for a first call.` : ready.length ? `${ready.length} good driver${s(ready.length)} ready for a car.` : 'Nobody waits for a first call.')
    : tab === 'lost' ? `${b.lost.n} trip${s(b.lost.n)} lost after a yes this week.`
    : tab === 'messages' ? 'One message to each driver, every Monday.' : `${may.length} of ${b.drivers.length} drivers may drive.`;

  const Row = ({ head, note, extra, right }: { head: ReactNode; note?: ReactNode; extra?: ReactNode; right?: ReactNode }) => (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-1 py-4 items-center"><div className="min-w-0"><p>{head}</p>{note && <p className={muted}>{note}</p>}{extra}</div><div className="flex flex-col items-end gap-1 text-right">{right}</div></li>
  );
  const did = (i: Item) => <span className="text-[15px] text-success font-semibold">{i.tries >= 2 && !byId(i.ref)?.talk?.agreed ? 'Called twice' : 'Done'}</span>;
  const callBtn = (name: string, on: () => void, tries = 0) => canCall ? <><button type="button" className="btn-primary min-h-[44px] px-4" onClick={open(on)} aria-label={`Write the call with ${name}`}>Call</button>{tries === 1 && <span className="text-[14px] text-fg-muted">No answer once</span>}</> : null;

  const DriverItem = ({ i }: { i: Item }) => {
    const d = byId(i.ref); if (!d) return null;
    const mark = i.kind === 'new' ? Number(i.step) : undefined;
    const line = mark ? `Day ${mark} with us.` : stepText(i.step as Step, i.facts);
    return <Row head={<><b>{d.name}</b> <span className="text-fg-muted">{d.plate}</span></>} note={line} extra={<><p className="text-[15px]">{mark ? 'New driver' : STEP_TAG[i.step as Step]}{d.pays_on ? `. Placide agreed payment for ${dayIn(d.pays_on)}` : ''}</p><CallLink phone={d.phone} name={d.name} /></>}
      right={i.done_at ? did(i) : callBtn(d.name, () => setTalk({ driver: d, step: mark ? 'new' : (i.step as TalkStep), line, mark }), i.tries)} />;
  };
  const PersonItem = ({ i }: { i: Item }) => {
    const a = b.applicants.find((x) => x.id === i.ref);
    if (!a) return i.done_at ? null : <Row head="This application was answered already." />;
    return <Row head={<b>{a.name}</b>} note={`Wants to drive with us, since ${dayIn(kigaliDay(a.at))}`} extra={<CallLink phone={a.phone} name={a.name} />} right={i.done_at ? did(i) : callBtn(a.name, () => setPerson(a), i.tries)} />;
  };
  const DeviceRow = ({ id, finished }: { id: string; finished?: boolean }) => {
    const x = b.devices.find((v) => v.id === id); if (!x) return null;
    return <Row head={<><b>{x.name}</b>{x.plate && <span className="text-fg-muted"> {x.plate}</span>}</>} note={`Wants ${[x.device && 'the device', x.branding && 'branding'].filter(Boolean).join(' and ')}. Placide takes the payment.`} extra={<CallLink phone={x.phone} name={x.name} />}
      right={finished ? <span className="text-[15px] text-success font-semibold">Done</span> : <Link to="/trips/branding" className={simpleButton}>{canCall && x.status === 'agreed' ? 'Call and write it' : 'Open'}</Link>} />;
  };
  const group = (t: string, kinds: Item['kind'][], render: (i: Item) => ReactNode) => { const xs = b.items.filter((i) => kinds.includes(i.kind)); return xs.length > 0 && <SimpleSection title={t}><ul className={ul}>{[...xs].sort((x, y) => Number(!!x.done_at) - Number(!!y.done_at)).map(render)}</ul></SimpleSection>; };

  return (
    <SimplePage over={`Driver success${b.holder ? `. ${b.holder} is in charge` : ''}.`} title={title}>
      {said && <p role="status" className="-mb-6 rounded-[10px] bg-accent-muted px-4 py-3">{said}</p>}
      <SimpleTop>
        <div className="min-w-0 space-y-8">
          <Choice label="Show" items={tabs} value={tab} onChange={go} />

          {tab === 'today' && <>
            {!b.works && left.length > 0 && <p className="rounded-[10px] bg-accent-muted px-4 py-3">{b.holder ?? 'The person in charge'} does not work today. These calls wait, and count only on working days.</p>}
            {group('Drivers to call, the most urgent first', ['driver'], (i) => <DriverItem key={i.ref} i={i} />)}
            {group('New drivers', ['new'], (i) => <DriverItem key={i.ref + i.step} i={i} />)}
            {group('People who want to drive with us', ['applicant'], (i) => <PersonItem key={i.ref} i={i} />)}
            {group('Device and branding', ['device'], (i) => <DeviceRow key={i.ref} id={i.ref} finished={!!i.done_at} />)}
            {beforeRule && toTell.length > 0 && <SimpleSection title={`Explain the new rule before ${dayWord(b.rule_from!)}`} right={<span className={muted}>{b.drivers.length - toTell.length} of {b.drivers.length} done</span>}>
              <p className="text-fg-muted">Half of the daily deposit, 22,500 RWF, comes from trips in the app. Every driver must hear it from you first.</p>
              <ul className={ul}>{toTell.map((d) => <Row key={d.id} head={<b>{d.name}</b>} extra={<CallLink phone={d.phone} name={d.name} />} right={canCall && <button type="button" className={simpleButton} onClick={open(() => setTalk({ driver: d, step: 'rule', line: 'The rule about trips in the app.' }))} aria-label={`Explain the rule to ${d.name}`}>Explain</button>} />)}</ul>
            </SimpleSection>}
            {!b.items.length && <p className="text-fg-muted">Kivu Daily makes the list each morning from the numbers of yesterday.</p>}
          </>}

          {tab === 'drivers' && <>
            <ul className={ul}>{[...may, ...off].map((d) => {
              const y = d.days.find((x) => x.day === yday), shown = openDriver === d.id;
              return (
                <li key={d.id} className="py-4">
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 items-center">
                    <div className="min-w-0"><p><b>{d.name}</b> <span className="text-fg-muted">{d.plate}</span></p><p className={muted}>{d.kept_off ? 'Kept off for payment. Placide follows it.' : d.step ? STEP_TAG[d.step] : 'Doing well'}{y && !d.kept_off ? `. Yesterday ${hours(y.online)} online, ${y.trips} trip${s(y.trips)}` : ''}</p>{!d.in_app && <p className="text-[15px] text-danger">Not found in the driver app</p>}<CallLink phone={d.phone} name={d.name} /></div>
                    <div className="flex flex-col items-end text-right"><span className={`text-[15px] ${d.on_now ? 'text-success font-semibold' : 'text-fg-muted'}`}>{d.on_now ? 'Online now' : 'Offline'}</span><button type="button" className="min-h-[44px] link" aria-expanded={shown} onClick={() => setOpenDriver(shown ? '' : d.id)} aria-label={`${shown ? 'Close' : 'Open'} the days of ${d.name}`}>{shown ? 'Close' : 'Days'}</button></div>
                  </div>
                  {shown && <div className="mt-3 space-y-3">
                    {d.talk && <p className={muted}>Last call {dayIn(kigaliDay(d.talk.at))}{d.talk.by ? ` by ${d.talk.by}` : ''}: {d.talk.result === 'no_answer' ? 'no answer' : [d.talk.reason && TALK_REASON[d.talk.reason], d.talk.agreed].filter(Boolean).join('. ') || 'explained'}{d.talk.kept === true ? '. Kept.' : d.talk.kept === false ? '. Not kept.' : d.talk.check_on ? `. Look again ${dayIn(d.talk.check_on)}.` : ''}</p>}
                    <div className="overflow-x-auto"><table className="w-full text-[15px] tabular-nums"><thead><tr className="text-left text-fg-muted"><th className="py-2 pr-4 font-medium">Day</th><th className="pr-4 font-medium">Online</th><th className="pr-4 font-medium">Offered</th><th className="pr-4 font-medium">Finished</th><th className="pr-4 font-medium">Lost</th><th className="font-medium text-right">From the app</th></tr></thead>
                      <tbody>{[...d.days].sort((x, z) => z.day.localeCompare(x.day)).map((x) => <tr key={x.day} className="border-t border-line-muted"><td className="py-2 pr-4 whitespace-nowrap">{dayWord(x.day).split(' ').slice(0, 2).join(' ')}</td><td className="pr-4 whitespace-nowrap">{hours(x.online)}{x.may === false ? ' (kept off)' : ''}</td><td className="pr-4">{x.offered}</td><td className="pr-4">{x.trips}</td><td className="pr-4">{x.lost}</td><td className="text-right">{Math.round(x.fares).toLocaleString('en-US')}</td></tr>)}</tbody></table></div>
                    {canCall && !d.kept_off && <button type="button" className={simpleButton} onClick={open(() => setTalk({ driver: d, step: (d.step === 'pay' ? null : d.step) ?? 'earn', line: d.step && d.facts ? stepText(d.step, d.facts) : 'A call outside today’s list.' }))}>Write a call</button>}
                  </div>}
                </li>
              );
            })}</ul>
          </>}

          {tab === 'problems' && (b.problems.length ? <ul className={ul}>{b.problems.map((x) => <ProblemRow key={x.id} x={x} onAnswer={(p) => { setSaid(''); setAnswer(p); }} />)}</ul> : <p className="text-fg-muted">When a driver needs Placide or Baptiste, it comes here with a time to answer.</p>)}

          {tab === 'people' && <>
            <SimpleSection title="Good drivers, ready for a car"><p className="text-fg-muted">Placide decides who gets a car.</p>
              {ready.length > 0 && <ul className={ul}>{ready.map((a) => <Row key={a.id} head={<b>{a.name}</b>} note={a.why} extra={<><p className={muted}>{[a.years != null && `${a.years} years of driving`, a.can_start && `can start ${dayIn(a.can_start)}`, a.wish].filter(Boolean).join(', ')}</p><CallLink phone={a.phone} name={a.name} /></>} right={<Link to={`/fleet/applications?app=${a.id}`} className={simpleButton}>Open</Link>} />)}</ul>}
              {!ready.length && <p className="py-4">Nobody yet.</p>}
            </SimpleSection>
            {b.idle.length > 0 && <SimpleSection title={`${b.idle.length} car${s(b.idle.length)} without a driver`}><ul className={ul}>{b.idle.map((c) => <Row key={c.plate} head={<b>{c.plate}</b>} note={c.since ? `Since ${dayWord(c.since)}` : 'No date written'} right={<span className={c.state || c.why ? muted : 'text-[15px] text-danger font-semibold'}>{c.state || c.why ? IDLE[c.state ?? c.why ?? ''] ?? (c.state ?? c.why ?? '').replace(/_/g, ' ') : 'No reason written'}</span>} />)}</ul></SimpleSection>}
            {toCall.length > 0 && <SimpleSection title="First call to make"><ul className={ul}>{toCall.map((a) => <Row key={a.id} head={<b>{a.name}</b>} note={`Applied ${dayIn(kigaliDay(a.at))}${a.years != null ? `, ${a.years} years of driving` : ''}`} extra={<CallLink phone={a.phone} name={a.name} />} right={callBtn(a.name, () => setPerson(a), a.tries)} />)}</ul></SimpleSection>}
            {b.applicants.some((a) => a.verdict === 'no') && <SimpleSection title="Not good for us"><ul className={ul}>{b.applicants.filter((a) => a.verdict === 'no').map((a) => <Row key={a.id} head={a.name} note={a.why} right={<Link to={`/fleet/applications?app=${a.id}`} className="link min-h-[44px] inline-flex items-center">Open</Link>} />)}</ul></SimpleSection>}
            {b.devices.length > 0 && <SimpleSection title="Device and branding"><ul className={ul}>{b.devices.map((x) => <DeviceRow key={x.id} id={x.id} />)}</ul></SimpleSection>}
          </>}

          {tab === 'messages' && <WeekMessages />}

          {tab === 'lost' && <>
            <p className="text-fg-muted">A driver said yes, then the trip was cancelled. The agent on shift calls the client and writes the reason. {b.lost.open > 0 ? `${b.lost.open} still without a reason.` : 'Every one has a reason.'} {b.asked} trips were asked this week.</p>
            {Object.keys(b.lost.reasons).length > 0 && <SimpleSection title="Why"><ul className={ul}>{(Object.entries(b.lost.reasons) as [LossReason, number][]).sort((x, y) => y[1] - x[1]).map(([r, n]) => <Row key={r} head={LOSS_REASON[r]} right={<b className="tabular-nums">{n}</b>} />)}</ul></SimpleSection>}
            {b.lost.drivers.length > 0 && <SimpleSection title="With which drivers"><ul className={ul}>{b.lost.drivers.map((d) => <Row key={d.name} head={d.name} right={<b className="tabular-nums">{d.n}</b>} />)}</ul></SimpleSection>}
          </>}
        </div>

        <GreenPanel label="Yesterday" value={`${online8} of ${may.length} online 8 hours`}>
          <div className="mt-5">
            <PanelRow label="Our drivers" value={b.drivers.length} />
            <PanelRow label="May drive" value={may.length} />
            <PanelRow label="Online now" value={b.drivers.filter((d) => d.on_now).length} />
            {b.lead && <PanelRow label="Calls today" value={`${done} of ${b.items.length}`} />}
            <PanelRow label="Trips lost this week" value={b.lost.n} />
            {b.score.map((x) => <PanelRow key={x.key} label={{ drivers_called: 'Called same day', drivers_online: 'Online 8 hours', promises: 'Promises kept' }[x.key] ?? x.label} value={x.total ? `${x.have} of ${x.total}` : 'Nothing yet'} />)}
            {score && <PanelRow label="Result this week" value={score.score == null ? 'Nothing yet' : `${score.score} of 100`} to="/call-center/results" />}
          </div>
          {kigaliToday() < b.score_from && <p className="mt-3 text-[15px] text-[#D5E4D3]">These numbers count from {dayWord(b.score_from)}.</p>}
        </GreenPanel>
      </SimpleTop>
      {talk && <TalkForm {...talk} onClose={closed} />}
      {person && <ApplicantForm x={person} onClose={closed} />}
      {answer && <AnswerForm x={answer} onClose={closed} />}
    </SimplePage>
  );
}
