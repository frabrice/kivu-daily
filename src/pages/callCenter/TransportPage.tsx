import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CarForm, CheckRider, DecideRide, PlanMoto, PriceForm, RiderForm } from '../../components/transport/BoardForms';
import { Km, STATE_TEXT } from '../../components/transport/RequestRow';
import AskRide from '../../components/transport/AskRide';
import ExpenseModal from '../../components/fleetMoney/ExpenseModal';
import { Choice, Loading, NotLoaded } from '../../components/fleetMoney/parts';
import { useScores } from '../../lib/checkIns';
import { useDuties } from '../../lib/callTickets';
import { kigaliDay, kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { BoardRide, dayWord, hhmm, MotoWeek, Rider, RideRequest, TransportBoard, useRideAct, useTransportBoard, waTo, weekText, when } from '../../lib/transport';
import { betterTravel, phoneText, RideState, rideState } from '../../lib/transportRules';
import { rwf } from '../../ui/kit';
import { GreenPanel, PanelRow, simpleButton, SimplePage, SimpleSection, SimpleTop } from '../../ui/simple';

type Tab = 'now' | 'lists' | 'requests' | 'places' | 'pay';
const s = (n: number) => (n === 1 ? '' : 's');
const ul = 'divide-y divide-line border-b border-line';
const TEXT: Record<RideState, [string, string]> = {
  alone: ['Goes alone', 'text-fg-muted'], none: ['No rider', 'text-danger font-semibold'], planned: ['Planned', 'text-fg-muted'], soon: ['Coming up', ''], late: ['Not picked up yet', 'text-danger font-semibold'],
  no_moto: ['No moto came', 'text-danger font-semibold'], on_way: ['On the way', 'text-accent-fg font-semibold'], at_work: ['At work', 'text-success font-semibold'], home: ['Home', 'text-success font-semibold'], over: ['Nothing pressed', 'text-fg-muted'],
};
const dmy = (d: string) => d.split('-').reverse().join('/');

/** Internal transport (MD, 27 Dec 2026): the motos of each shift, the rides people ask for, and the team car. */
export default function TransportPage() {
  const q = useTransportBoard();
  const { busy, error, act } = useRideAct();
  const holder = useDuties().internal_transport?.profile_id ?? null;
  const [params, setParams] = useSearchParams();
  const [plan, setPlan] = useState<BoardRide | null>(null);
  const [decide, setDecide] = useState<RideRequest | null>(null);
  const [rider, setRider] = useState<Partial<Rider> | null>(null);
  const [check, setCheck] = useState<Rider | null>(null);
  const [price, setPrice] = useState<Rider | null>(null);
  const [car, setCar] = useState(false);
  const [asking, setAsking] = useState(false);
  const [paying, setPaying] = useState<MotoWeek | null>(null);
  const [said, setSaid] = useState('');
  const b = q.data;
  const score = useScores(holder, 1, !!holder && !!b?.lead).data?.[0];
  if (!b) return <SimplePage over="Internal transport" title="Rides of the team">{q.error ? <NotLoaded /> : <Loading />}</SimplePage>;

  const now = Date.now(), today = kigaliToday(), tomorrow = shiftDay(today, 1);
  const rides = b.rides ?? [], requests = b.requests ?? [], lists = b.lists ?? [], ready = b.riders.filter((r) => r.ok);
  const tabs = ([['now', 'Now', b.lead], ['lists', 'Lists', b.lead], ['requests', 'Requests', b.lead], ['places', 'Riders', true], ['pay', 'Payment', b.lead || b.pay]] as [Tab, string, boolean][]).filter((x) => x[2]).map(([k, l]) => [k, l] as [Tab, string]);
  const asked = params.get('t') as Tab | null;
  const tab: Tab = tabs.some(([k]) => k === asked) ? asked! : b.lead ? 'now' : b.pay && !b.papers ? 'pay' : 'places';
  const go = (k: Tab) => setParams(k === 'now' ? {} : { t: k }, { replace: true });
  const name = (id: string | null) => b.riders.find((r) => r.id === id)?.name ?? null;
  const st = (r: BoardRide) => rideState(r, now);

  // The next two changes of shift, plus everything that is not finished.
  const changes = [...new Set(rides.filter((r) => Date.parse(r.change) > now - 90 * 60_000 || (r.way === 'out' && !r.alone && r.picked_at && !r.home_at)).map((r) => r.change))].sort().slice(0, 3);
  const next = changes.find((c) => Date.parse(c) > now) ?? changes[0];
  const bad = rides.filter((r) => changes.includes(r.change) && ['none', 'late', 'no_moto'].includes(st(r)));
  const open = requests.filter((x) => (x.state === 'waiting' || (x.state === 'md' && b.md)) && Date.parse(x.end) > now);
  const tomorrows = lists.filter((l) => l.day === tomorrow && l.text), noYes = tomorrows.filter((l) => !l.yes_at || l.changed);
  const title = !b.lead ? (tab === 'pay' ? 'Pay the moto riders.' : 'The papers of the moto riders.') : !ready.length ? 'First, add the two moto riders.' : bad.length ? `${bad.length} ride${s(bad.length)} need${bad.length === 1 ? 's' : ''} you now.` : open.length ? `${open.length} ride request${s(open.length)} to answer.` : next ? `Everyone has a ride for ${hhmm(next)}.` : 'No shift is planned.';

  const places = (b.people ?? []).filter((p) => p.alone || (p.point && p.phone)).length;

  const RideLine = ({ r }: { r: BoardRide }) => {
    const [text, tone] = TEXT[st(r)];
    const can = (ready.length > 0 || !!b.car) && !r.alone && !r.picked_at && !r.arrived_at && !r.home_at && Date.parse(r.change) > now - 3600_000;
    return (
      <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-1 py-4 items-center">
        <div className="min-w-0"><p><b>{r.name}</b>, {r.way === 'in' ? 'to work' : 'home'}</p>
          <p className="text-[15px] text-fg-muted">{r.alone ? '' : `${hhmm(r.at)}, ${r.car ? 'the team car' : name(r.rider_id) ?? 'nobody yet'}. `}{!r.alone && (r.point ?? 'No pickup place yet')}{r.phone && !r.alone && <> <a className="link whitespace-nowrap" href={`tel:+${r.phone}`}>{phoneText(r.phone)}</a></>}</p></div>
        <div className="flex flex-col items-end gap-1 text-right"><span className={`text-[15px] ${tone}`}>{r.not_ready_at ? 'Was not ready' : text}</span>
          {can && <button type="button" className={['none', 'late', 'no_moto'].includes(st(r)) ? 'btn-primary min-h-[44px] px-4' : 'min-h-[44px] link'} onClick={() => setPlan(r)} aria-label={`Change the ride of ${r.name}`}>{r.rider_id || r.car ? 'Change' : 'Give a rider'}</button>}</div>
      </li>
    );
  };
  const Request = ({ x }: { x: RideRequest }) => {
    const [text, tone] = STATE_TEXT(x);
    const wait = (x.state === 'waiting' || (x.state === 'md' && b.md)) && Date.parse(x.end) > now;
    const change = x.state === 'given' && !x.left_at && Date.parse(x.start) > now;
    return (
      <li className="py-4">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 items-center">
          <div className="min-w-0"><p><b>{x.by}</b> to {x.to}</p><p className="text-[15px] text-fg-muted">{when(x.start, x.end)}. {x.why}</p>{x.means && <p className="text-[15px]">{x.means === 'car' ? 'The team car' : `Moto: ${x.rider?.name}`}{x.km_in !== null && x.km_out !== null ? `, ${x.km_in - x.km_out} km` : ''}</p>}</div>
          <div className="flex flex-col items-end gap-1 text-right">{!wait || x.state === 'md' ? <span className={`text-[15px] ${tone}`}>{text}</span> : Date.parse(x.due) < now ? <span className="text-[15px] text-danger font-semibold">Late</span> : <span className="text-[15px] text-fg-muted">Before {hhmm(x.due)}</span>}
            {wait ? <button type="button" className="btn-primary min-h-[44px] px-4" onClick={() => setDecide(x)}>Answer</button> : change && (x.by_id !== b.me || b.lead) && <button type="button" className="min-h-[44px] link" onClick={() => setDecide(x)}>Change</button>}</div>
        </div>
        <Km q={x} />
      </li>
    );
  };

  const waiting = open.length > 0 && <SimpleSection title="Ride requests"><ul className={ul}>{open.map((x) => <Request key={x.id} x={x} />)}</ul></SimpleSection>;
  const carRides = requests.filter((x) => x.means === 'car' && (x.state === 'given' || x.state === 'md') && !x.back_at && Date.parse(x.end) > now - 12 * 3600_000).sort((x, y) => x.start.localeCompare(y.start));

  return (
    <SimplePage over="Internal transport: motos, rides and the team car." title={title}>
      {error && <p role="alert" className="-mb-6 text-danger">{error}</p>}
      {said && <p role="status" className="-mb-6 rounded-[10px] bg-accent-muted px-4 py-3">{said}</p>}
      <SimpleTop>
        <div className="min-w-0 space-y-8">
          {tabs.length > 1 && <Choice label="Show" items={tabs} value={tab} onChange={go} />}

          {tab === 'now' && <>
            {!ready.length && <SimpleSection title="Before the first moto"><ul className={ul}>{([
              [`${b.riders.length} rider${s(b.riders.length)} added`, 'Two riders and one spare', b.riders.length > 1, 'Add a rider', () => setRider({})],
              ['The papers are checked', 'Licence, insurance and a helmet for the passenger', false, '', null],
              [`${places} of ${(b.people ?? []).length} agents wrote where the moto finds them`, 'They do it on their own Transport page', places === (b.people ?? []).length, '', null],
              [b.car ? `The team car is ${b.car.plate}` : 'The team car is chosen', 'For rides during the day and when a moto does not come', !!b.car, 'Choose it', () => setCar(true)],
            ] as [string, string, boolean, string, (() => void) | null][]).map(([t, note, done, button, on]) => <li key={note} className="py-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2"><div><p className="font-semibold">{t}</p><p className="text-[15px] text-fg-muted">{note}</p></div>{done ? <span className="text-[15px] text-success font-semibold">Done</span> : on ? <button type="button" className={simpleButton} onClick={on}>{button}</button> : <span className="text-[15px] text-fg-muted">Not yet</span>}</li>)}</ul></SimpleSection>}
            {b.plan_until && b.plan_until < shiftDay(today, 3) && <p className="rounded-[10px] bg-accent-muted px-4 py-3">The shift plan stops {dayWord(b.plan_until).toLowerCase()}. The motos come from it, so the head of the Call Center plans the next week first.</p>}
            {noYes.length > 0 && <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-line px-4 py-3"><p><b>Tomorrow:</b> {noYes.length} of {tomorrows.length} rider{s(tomorrows.length)} still {noYes.length === 1 ? 'has' : 'have'} to say yes.</p><button type="button" className={simpleButton} onClick={() => go('lists')}>Open the lists</button></div>}
            {!bad.length && waiting}
            {changes.map((c) => <SimpleSection key={c} title={`${kigaliDay(c) === today ? '' : `${dayWord(kigaliDay(c))}, `}${hhmm(c)}`}><ul className={ul}>{rides.filter((r) => r.change === c).map((r) => <RideLine key={r.id} r={r} />)}</ul></SimpleSection>)}
            {bad.length > 0 && waiting}
            {!changes.length && <p className="text-fg-muted">There is no shift to plan rides for.</p>}
          </>}

          {tab === 'lists' && <>
            {[today, tomorrow].map((d) => { const l = lists.filter((x) => x.day === d); return (
              <SimpleSection key={d} title={d === today ? 'Today' : 'Tomorrow'}>
                {!l.length ? <p className="py-3 text-fg-muted">No rides.</p> : <ul className={ul}>{l.map((x) => { const r = b.riders.find((y) => y.id === x.rider_id); return (
                  <li key={x.rider_id} className="py-5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2"><p className="font-semibold">{r?.name}</p>
                      <p className={`text-[15px] ${x.no ? 'text-danger font-semibold' : x.changed ? 'text-attention font-semibold' : x.yes_at ? 'text-success font-semibold' : 'text-fg-muted'}`}>{x.no ? 'Cannot come' : x.changed ? 'The list changed, send it again' : x.yes_at ? 'Said yes' : x.sent_at ? `Sent ${hhmm(x.sent_at)}, waits for a yes` : 'Not sent yet'}</p></div>
                    {x.text && <p className="mt-2 whitespace-pre-wrap rounded-[10px] border border-line p-4 text-[15px]">{x.text}</p>}
                    {x.text && r && <div className="mt-3 flex flex-wrap gap-2">
                      {(!x.sent_at || x.changed) ? <a className="btn-primary min-h-[44px] px-5 inline-flex items-center" href={waTo(r.phone, x.text)} target="_blank" rel="noreferrer" onClick={() => void act(x.rider_id + d, 'send_moto_list', { p_day: d, p_rider: x.rider_id })}>Send in WhatsApp</a>
                        : !x.yes_at && <button type="button" className="btn-primary min-h-[44px] px-5" disabled={!!busy} onClick={() => void act('y', 'rider_says', { p_day: d, p_rider: x.rider_id, p_yes: true })}>{r.name} said yes</button>}
                      <button type="button" className={simpleButton} disabled={!!busy} onClick={() => { if (window.confirm(`${r.name} cannot come ${d === today ? 'today' : 'tomorrow'}? The rides go to the other riders.`)) void act('n', 'rider_says', { p_day: d, p_rider: x.rider_id, p_yes: false }); }}>Cannot come</button>
                      <a className="min-h-[44px] px-2 inline-flex items-center link" href={`tel:+${r.phone}`}>{phoneText(r.phone)}</a></div>}
                  </li>); })}</ul>}
              </SimpleSection>); })}
          </>}

          {tab === 'requests' && <SimpleSection title="Ride requests" right={<button type="button" className={simpleButton} onClick={() => setAsking(true)}>{b.md ? 'Keep the team car' : 'Ask for a ride'}</button>}>
            {requests.length ? <ul className={ul}>{[...open, ...requests.filter((x) => !open.includes(x)).reverse()].map((x) => <Request key={x.id} x={x} />)}</ul> : <p className="py-4 text-fg-muted">Nobody asked for a ride yet. Everyone finds the form under My work, Transport.</p>}
          </SimpleSection>}

          {tab === 'places' && <>
            <SimpleSection title="Moto riders" right={b.lead && <button type="button" className={simpleButton} onClick={() => setRider({})}>Add a rider</button>}>
              {b.riders.length ? <ul className={ul}>{b.riders.map((r) => { const end = [r.licence_ends, r.insurance_ends].filter(Boolean).sort()[0]; const soon = !!end && end < shiftDay(today, 14); return (
                <li key={r.id} className="py-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                  <div className="min-w-0"><p><b>{r.name}</b>{r.spare ? ', spare' : ''} <span className="text-fg-muted">{r.plate}</span></p>
                    <p className={`text-[15px] ${!r.checked_at || soon ? 'text-attention font-semibold' : 'text-fg-muted'}`}>{!r.checked_at ? 'The papers are not checked yet' : !r.ok ? `A paper ended on ${dmy(end!)}. No rides until a new one` : `Papers good until ${dmy(end!)}`}</p>
                    {(b.lead || b.pay) && <p className="text-[15px] text-fg-muted">{r.price ? `${rwf(r.price)} a week` : 'No price yet'}</p>}
                    <a className="link text-[15px]" href={`tel:+${r.phone}`}>{phoneText(r.phone)}</a></div>
                  <div className="flex flex-wrap gap-2">{b.papers && (!r.checked_at || soon) && <button type="button" className="btn-primary min-h-[44px] px-4" onClick={() => setCheck(r)}>Check the papers</button>}
                    {b.pay && !b.lead && <button type="button" className={simpleButton} onClick={() => setPrice(r)}>{r.price ? 'Change the price' : 'Set the price'}</button>}{b.md && <button type="button" className={simpleButton} onClick={() => setPrice(r)}>Price</button>}
                    {b.lead && <button type="button" className={simpleButton} onClick={() => setRider(r)}>Change</button>}</div>
                </li>); })}</ul> : <p className="py-4 text-fg-muted">{b.lead ? 'Add the two riders and one spare. The papers are checked first, then the rides fill in by themselves.' : 'No rider yet.'}</p>}
            </SimpleSection>
            {b.lead && <SimpleSection title="Pickup places">
              <ul className={ul}>{(b.people ?? []).map((p) => { const better = p.alone ? null : betterTravel(p.travel, p.real); return (
                <li key={p.id} className="py-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                  <div className="min-w-0"><p className="font-semibold">{p.name}</p><p className="text-[15px] text-fg-muted">{p.alone ? 'Comes alone' : p.point ? <>{p.point}, {phoneText(p.phone)}</> : 'No place yet. They write it themselves, on their Transport page'}</p>
                    {better && <p className="text-[15px]">The road really takes {p.real} minutes.</p>}</div>
                  {!p.alone && <div className="flex flex-wrap items-center gap-2">{better && <button type="button" className="btn-primary min-h-[44px] px-4" disabled={!!busy} onClick={() => void act('t', 'set_travel', { p_agent: p.id, p_minutes: better })}>Use {better} minutes</button>}
                    <label className="inline-flex items-center gap-2 text-[15px]"><span className="text-fg-muted">Travel time</span><select className="input !w-auto !min-h-[44px]" disabled={!!busy} value={p.travel} aria-label={`Travel time of ${p.name}`} onChange={(e) => void act('t', 'set_travel', { p_agent: p.id, p_minutes: Number(e.target.value) })}>{[...new Set([10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 75, 90, p.travel])].sort((x, y) => x - y).map((m) => <option key={m} value={m}>{m} min</option>)}</select></label></div>}
                </li>); })}</ul>
              <p className="mt-3 text-[14px] text-fg-muted">The moto comes this long before the shift, plus 10 minutes to take over.</p>
            </SimpleSection>}
          </>}

          {tab === 'pay' && <SimpleSection title="Each week" right={b.lead && !!b.to_send && <button type="button" className="btn-primary min-h-[44px] px-4" disabled={!!busy} onClick={async () => { if ((await act('w', 'send_moto_week', { p_week: b.last_week })).ok) setSaid('Sent. The person who pays gets a message.'); }}>Send the week {weekText(b.last_week)}</button>}>
            {b.weeks.length ? <ul className={ul}>{b.weeks.map((w) => (
              <li key={w.id} className="py-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                <div><p><b>{w.rider}</b>, {weekText(w.week)}</p><p className="text-[15px] text-fg-muted">{w.planned} ride{s(w.planned)}, {w.missed} missed</p></div>
                <div className="flex items-center gap-4"><b className="tabular-nums">{w.amount ? rwf(w.amount) : 'No price yet'}</b>{w.paid ? <span className="text-[15px] text-fg-muted">{w.paid === 'paid' ? 'Paid' : w.paid === 'approved' ? 'Yes given, still to pay' : 'Waits for Administration'}</span> : b.pay && (w.amount ? <button type="button" className="btn-primary min-h-[44px] px-4" onClick={() => setPaying(w)}>Record the payment</button> : <button type="button" className={simpleButton} onClick={() => setPrice(b.riders.find((r) => r.phone === w.phone) ?? null)}>Set the price</button>)}</div>
              </li>))}</ul> : <p className="py-4 text-fg-muted">{b.lead ? 'After each week, send the rides from here. It is ready every Sunday.' : 'No week was sent yet.'}</p>}
          </SimpleSection>}
        </div>

        {b.lead && <div className="space-y-8">
          <GreenPanel label="This week" value={score?.score != null ? `${score.score} of 100${score.learning ? ' (learning)' : ''}` : 'Just started'}>
            <div className="mt-6"><PanelRow label="Brought to work on time" value={b.week?.of ? `${b.week.ok} of ${b.week.of}` : 'None yet'} /><PanelRow label="Late because of the moto" value={b.week?.late_moto ?? 0} /><PanelRow label="Late for another reason" value={b.late_self ?? 0} /></div>
          </GreenPanel>
          <SimpleSection title="The team car" right={<button type="button" className="min-h-[44px] link" onClick={() => setCar(true)}>{b.car ? 'Change' : 'Choose it'}</button>}>
            {b.car ? <><p><b>{b.car.plate}</b></p><p className="text-[15px] text-fg-muted">Who may drive: {b.car.drivers}</p>
              <ul className={`mt-3 ${ul}`}>{carRides.slice(0, 6).map((x) => <li key={x.id} className="py-3"><p>{when(x.start, x.end)}</p><p className="text-[15px] text-fg-muted">{x.by}, {x.to}{Date.parse(x.end) < now && x.left_at ? '. Not back yet' : ''}</p></li>)}</ul>
              {!carRides.length && <p className="py-3 text-fg-muted">Free. Nobody has booked it.</p>}</>
              : <p className="py-2 text-fg-muted">No car is chosen yet, so nobody can be given one.</p>}
          </SimpleSection>
          <p className="text-[15px]"><Link className="link" to="/call-center/rota">Shift plan</Link></p>
        </div>}
      </SimpleTop>
      {plan && <PlanMoto r={plan} b={b} onClose={() => setPlan(null)} />}
      {decide && <DecideRide q={decide} b={b} onClose={() => setDecide(null)} />}
      {rider && <RiderForm r={rider} onClose={() => setRider(null)} />}
      {check && <CheckRider r={check} onClose={() => setCheck(null)} />}
      {price && <PriceForm r={price} onClose={() => setPrice(null)} />}
      {car && <CarForm b={b} onClose={() => setCar(false)} />}
      {asking && <AskRide b={busyOf(b)} onClose={() => setAsking(false)} onSent={setSaid} />}
      {paying && <ExpenseModal service="transport" start={{ paidTo: paying.rider, amount: paying.amount!, what: `Moto rides, week ${weekText(paying.week)}`, office: true }} onSaved={(id) => act('x', 'moto_week_paid', { p_id: paying.id, p_expense: id }).then(() => undefined)} onClose={() => setPaying(null)} />}
    </SimplePage>
  );
}
const busyOf = (b: TransportBoard) => ({ holder: b.holder, car: b.car ?? null, busy: (b.requests ?? []).filter((x) => x.means === 'car' && ['given', 'md'].includes(x.state) && !x.back_at) });
