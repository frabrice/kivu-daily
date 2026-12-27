import { useState } from 'react';
import Modal from '../Modal';
import DateInput from '../DateInput';
import { kigaliToday } from '../../lib/kigali';
import { BoardRide, hhmm, RIDE_KIND, Rider, RideRequest, TransportBoard, useRideAct, when } from '../../lib/transport';
import { inTheWay, phoneGood, phoneText } from '../../lib/transportRules';
import { Choice, Field, Money, Save } from '../fleetMoney/parts';

/** Who takes this person, and when. */
export function PlanMoto({ r, b, onClose }: { r: BoardRide; b: TransportBoard; onClose: () => void }) {
  const { busy, error, act } = useRideAct();
  const [who, setWho] = useState(r.car ? 'car' : r.rider_id ?? '');
  const [at, setAt] = useState(hhmm(r.at));
  const riders = b.riders.filter((x) => x.ok);
  const other = (b.rides ?? []).find((x) => x.id !== r.id && x.change === r.change && x.way === r.way && x.rider_id === who && !!who);
  const passed = Date.parse(r.at) < Date.now();
  return (
    <Modal open onClose={onClose} title={`${r.name}, ${r.way === 'in' ? 'to work' : 'home'}`} subtitle={`${r.way === 'in' ? 'The shift starts' : 'The shift ends'} at ${hhmm(r.change)}${r.point ? `. ${r.point}` : ''}`} maxWidth="max-w-lg">
      <form className="space-y-5 text-[16px]" onSubmit={async (e) => { e.preventDefault(); if ((await act('p', 'plan_moto', { p_id: r.id, p: { rider: who === 'car' ? '' : who, car: who === 'car', at } })).ok) onClose(); }}>
        <Choice label="Who takes them?" items={[...riders.map((x) => [x.id, `${x.name}${x.spare ? ' (spare)' : ''}`] as [string, string]), ...(b.car ? [['car', 'The team car'] as [string, string]] : [])]} value={who} onChange={setWho} />
        {other && <p className="text-fg-muted">This rider takes {other.name} at that time. The two change places.</p>}
        {!riders.length && <p className="text-fg-muted">No rider has checked papers yet.</p>}
        <Field label="Pickup time" hint="This changes one ride. For every ride, change the travel time under Riders.">{(id) => <input id={id} type="time" className="input max-w-[160px]" value={at} onChange={(e) => setAt(e.target.value)} />}</Field>
        <Save busy={!!busy} error={error} missing={!who ? 'Choose who takes them.' : !at ? 'Write the time.' : undefined}>Save</Save>
        {passed && !r.picked_at && r.way === 'in' && !r.not_ready_at && (!r.no_moto_at || b.md || b.head) && r.agent_id !== b.me && <button type="button" className="min-h-[44px] link block" disabled={!!busy} onClick={async () => { if (window.confirm(`The moto came and ${r.name} was not ready? They get a message, and a late start counts for them.`) && (await act('n', 'not_ready', { p_id: r.id })).ok) onClose(); }}>The moto came, but {r.name} was not ready</button>}
      </form>
    </Modal>
  );
}

/** Yes with the car or a moto, or no with a reason. */
export function DecideRide({ q, b, onClose }: { q: RideRequest; b: TransportBoard; onClose: () => void }) {
  const { busy, error, act } = useRideAct();
  const from = Date.parse(q.start), to = Date.parse(q.end);
  const taken = (b.requests ?? []).filter((x) => x.id !== q.id && x.means === 'car' && (x.state === 'given' || x.state === 'md') && !x.back_at);
  const clash = inTheWay(taken, from, to);
  const riders = b.riders.filter((x) => x.ok);
  const busyRider = (id: string) => (b.rides ?? []).some((m) => m.rider_id === id && !m.alone && Date.parse(m.at) < to && Date.parse(m.at) + 45 * 60_000 > from) || (b.requests ?? []).some((x) => x.id !== q.id && x.state === 'given' && x.rider?.phone === riders.find((r) => r.id === id)?.phone && inTheWay([x], from, to));
  const [how, setHow] = useState<'car' | 'moto' | 'no' | ''>(q.state === 'md' ? 'car' : '');
  const [rider, setRider] = useState('');
  const [note, setNote] = useState('');
  const missing = !how ? 'Choose an answer.' : how === 'car' && !b.car ? 'Choose the team car first, on the same page.' : how === 'car' && clash ? 'The car is taken at this time.' : how === 'moto' && !rider ? 'Choose the rider.' : how === 'no' && note.trim().length < 3 ? 'Say why, or propose another time.' : undefined;
  return (
    <Modal open onClose={onClose} title={`${q.by} to ${q.to}`} subtitle={when(q.start, q.end)} maxWidth="max-w-lg">
      <form className="space-y-5 text-[16px]" onSubmit={async (e) => { e.preventDefault(); if ((await act('d', 'decide_ride', { p_id: q.id, p: { how, rider: how === 'moto' ? rider : '', note } })).ok) onClose(); }}>
        <div><p><b>{RIDE_KIND[q.kind]}.</b> {q.why}</p><p className="text-fg-muted">From {q.from ?? 'the office'}{q.far ? '. It goes out of Kigali or stays out overnight' : ''}</p></div>
        <Choice label="Your answer" items={[['car', 'The team car'], ...(q.far || !riders.length ? [] : [['moto', 'A moto'] as ['moto', string]]), ['no', 'No']]} value={how} onChange={setHow} />
        {how === 'car' && clash && <p className="rounded-[10px] bg-accent-muted px-4 py-3">{clash.by} has the car from {hhmm(clash.start)} to {hhmm(clash.end)}, to {clash.to}.</p>}
        {how === 'car' && !clash && q.far && !b.md && <p className="text-fg-muted">Administration says yes after you, because it leaves Kigali or stays out overnight.</p>}
        {how === 'moto' && <Choice label="Which rider?" items={riders.filter((x) => !busyRider(x.id)).map((x) => [x.id, x.name])} value={rider} onChange={setRider} />}
        {how === 'moto' && riders.every((x) => busyRider(x.id)) && <p className="text-fg-muted">Every rider takes an agent at that time.</p>}
        <Field label={how === 'no' ? 'Why, or which time is possible?' : 'A note for them (you can leave it empty)'}>{(id) => <input id={id} className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
        <Save busy={!!busy} error={error} missing={missing}>{how === 'no' ? 'Say no' : 'Confirm the ride'}</Save>
      </form>
    </Modal>
  );
}

export function RiderForm({ r, onClose }: { r: Partial<Rider>; onClose: () => void }) {
  const { busy, error, act } = useRideAct();
  const [name, setName] = useState(r.name ?? '');
  const [phone, setPhone] = useState(phoneText(r.phone));
  const [plate, setPlate] = useState(r.plate ?? '');
  const [spare, setSpare] = useState<'yes' | 'no'>(r.spare ? 'yes' : 'no');
  return (
    <Modal open onClose={onClose} title={r.id ? `Change ${r.name}` : 'Add a rider'} subtitle="The papers are checked before the first ride" maxWidth="max-w-lg">
      <form className="space-y-5 text-[16px]" onSubmit={async (e) => { e.preventDefault(); if ((await act('r', 'save_rider', { p: { id: r.id ?? '', name, phone, plate, spare: spare === 'yes' } })).ok) onClose(); }}>
        <Field label="Name">{(id) => <input id={id} className="input" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label="Phone, with WhatsApp">{(id) => <input id={id} className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />}</Field>
        <Field label="Plate of the moto">{(id) => <input id={id} className="input uppercase" maxLength={20} value={plate} onChange={(e) => setPlate(e.target.value)} />}</Field>
        <Choice label="When does this rider drive?" items={[['no', 'Every day'], ['yes', 'Only as a spare']]} value={spare} onChange={setSpare} />
        <Save busy={!!busy} error={error} missing={name.trim().length < 2 ? 'Write the name.' : !phoneGood(phone) ? 'Write the phone number, like 0788 123 456.' : !plate.trim() ? 'Write the plate.' : undefined}>Save</Save>
        {r.id && <button type="button" className="min-h-[44px] link block" disabled={!!busy} onClick={async () => { if (window.confirm(`${r.name} drives no more for us? The coming rides go to the other riders.`) && (await act('s', 'stop_rider', { p_id: r.id })).ok) onClose(); }}>This rider stops</button>}
      </form>
    </Modal>
  );
}

/** The papers of a rider, checked by whoever checks papers. */
export function CheckRider({ r, onClose }: { r: Rider; onClose: () => void }) {
  const { busy, error, act } = useRideAct();
  const today = kigaliToday();
  const [l, setL] = useState(r.licence_ends ?? '');
  const [i, setI] = useState(r.insurance_ends ?? '');
  const [helmet, setHelmet] = useState(false);
  return (
    <Modal open onClose={onClose} title={`Papers of ${r.name}`} subtitle={`${r.plate ?? ''}. Look at the real papers`} maxWidth="max-w-lg">
      <form className="space-y-5 text-[16px]" onSubmit={async (e) => { e.preventDefault(); if ((await act('c', 'check_rider', { p: { id: r.id, licence_ends: l, insurance_ends: i, helmet } })).ok) onClose(); }}>
        <div><p className="font-medium mb-1.5">The driving licence ends on</p><DateInput value={l} onChange={setL} min={today} /></div>
        <div><p className="font-medium mb-1.5">The insurance of the moto ends on</p><DateInput value={i} onChange={setI} min={today} /></div>
        <label className="flex items-center gap-3 min-h-[44px] cursor-pointer"><input type="checkbox" className="h-5 w-5" checked={helmet} onChange={(e) => setHelmet(e.target.checked)} />There is a good helmet for the passenger</label>
        <Save busy={!!busy} error={error} missing={!l || !i ? 'Write both dates.' : !helmet ? 'Without a helmet for the passenger, this rider cannot drive.' : undefined}>The papers are good</Save>
      </form>
    </Modal>
  );
}

export function PriceForm({ r, onClose }: { r: Rider; onClose: () => void }) {
  const { busy, error, act } = useRideAct();
  const [v, setV] = useState(r.price ? String(Math.round(r.price)) : '');
  return (
    <Modal open onClose={onClose} title={`What ${r.name} gets for one week`} subtitle="Rides that were missed are taken off by themselves" maxWidth="max-w-md">
      <form className="space-y-5 text-[16px]" onSubmit={async (e) => { e.preventDefault(); if ((await act('v', 'set_rider_price', { p_id: r.id, p_price: Number(v) })).ok) onClose(); }}>
        <Field label="Price of one week">{(id) => <Money id={id} value={v} onChange={setV} />}</Field>
        <Save busy={!!busy} error={error} missing={!Number(v) ? 'Write the price.' : undefined}>Save</Save>
      </form>
    </Modal>
  );
}

export function CarForm({ b, onClose }: { b: TransportBoard; onClose: () => void }) {
  const { busy, error, act } = useRideAct();
  const [car, setCar] = useState(b.car?.id ?? '');
  const [drivers, setDrivers] = useState(b.car?.drivers ?? '');
  return (
    <Modal open onClose={onClose} title="The team car" subtitle="Cars with a driver are not in this list" maxWidth="max-w-lg">
      <form className="space-y-5 text-[16px]" onSubmit={async (e) => { e.preventDefault(); if ((await act('t', 'set_team_car', { p_car: car, p_drivers: drivers })).ok) onClose(); }}>
        <Field label="Which car?">{(id) => <select id={id} className="input" value={car} onChange={(e) => setCar(e.target.value)}><option value="">Choose</option>{(b.cars ?? []).map((c) => <option key={c.id} value={c.id}>{c.plate}</option>)}</select>}</Field>
        <Field label="Who may drive it?" hint="People with a driving licence only.">{(id) => <input id={id} className="input" maxLength={200} value={drivers} onChange={(e) => setDrivers(e.target.value)} />}</Field>
        <Save busy={!!busy} error={error} missing={!car ? 'Choose the car.' : drivers.trim().length < 2 ? 'Write who may drive.' : undefined}>Save</Save>
      </form>
    </Modal>
  );
}
