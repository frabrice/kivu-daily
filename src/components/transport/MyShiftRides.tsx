import { useState } from 'react';
import Modal from '../Modal';
import { useAuth } from '../../lib/auth';
import { shiftDay } from '../../lib/fleet';
import { kigaliToday } from '../../lib/kigali';
import { shiftStarts, shortName, useMyRota } from '../../lib/rota';
import { SLOTS } from '../../lib/shifts';
import { useCallCenterPeople } from '../../lib/callCenterPeople';
import { dayWord, hhmm, MyRide, MyRides, useMyRides, useRideAct } from '../../lib/transport';
import { phoneGood, phoneText } from '../../lib/transportRules';
import { Choice, Field, Save } from '../fleetMoney/parts';

const text = (r: MyRide | undefined, ready: boolean) => !r ? null : r.alone ? 'You go alone' : r.no_moto_at && !r.picked_at ? 'No moto came' : `${hhmm(r.at)}, ${r.car ? 'the team car' : r.rider ? r.rider.name : ready ? 'no rider yet' : 'the motos have not started yet'}`;

/** Each planned shift with the moto beside it: when it comes, and who drives. */
export default function MyShiftRides({ days = 14 }: { days?: number }) {
  const { profile } = useAuth();
  const today = kigaliToday();
  const people = useCallCenterPeople();
  const rota = useMyRota(profile?.id, shiftDay(today, -1), days + 1);
  const q = useMyRides();
  const { busy, error, act } = useRideAct();
  const [form, setForm] = useState(false);
  const [open, setOpen] = useState('');
  if (rota.isLoading || q.isLoading) return <div className="space-y-3 pt-2">{[0, 1, 2].map((i) => <div key={i} className="h-14 skeleton rounded-[10px]" />)}</div>;
  if (rota.error || q.error || !q.data) return <p role="alert" className="py-4 text-danger">Your shifts could not be loaded. Check the connection and reload.</p>;
  const m = q.data, now = Date.now();
  const list = (rota.data ?? []).filter((e) => shiftStarts(e) + 9 * 3600_000 > now);
  const missing = !m.me || (!m.me.alone && (!m.me.point || !m.me.phone));
  return (
    <div>
      <div className={`flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-[12px] px-4 py-3 ${missing ? 'bg-accent-muted' : 'border border-line'}`}>
        <p className="min-w-0">{missing ? <b>Where does the moto find you?</b> : m.me!.alone ? 'You always come and go alone.' : <>The moto finds you at <b>{m.me!.point}</b>, <span className="whitespace-nowrap">{phoneText(m.me!.phone)}</span></>}</p>
        <button type="button" className={missing ? 'btn-primary min-h-[44px] px-5' : 'min-h-[44px] link'} onClick={() => setForm(true)}>{missing ? 'Write the place' : 'Change'}</button>
      </div>
      {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
      {list.length === 0 ? <p className="py-4 text-fg-muted">No shift is planned for you yet.</p> : (
        <ul className="mt-2 divide-y divide-line border-b border-line">
          {list.map((e) => {
            const s = SLOTS.find((x) => x.key === e.slot)!, key = `${e.day}${e.slot}`;
            const ins = m.rides.find((r) => r.day === e.day && r.slot === e.slot && r.way === 'in'), out = m.rides.find((r) => r.day === e.day && r.slot === e.slot && r.way === 'out');
            const partner = e.withIds.map((id) => shortName(people.name(id))).filter(Boolean).join(' and ');
            const can = [ins, out].filter((r): r is MyRide => !!r && !r.picked_at && Date.parse(r.at) > now);
            return (
              <li key={key} className="py-4 grid gap-x-6 gap-y-2 md:grid-cols-[220px_minmax(0,1fr)_auto] items-start">
                <div><p className="font-semibold">{dayWord(e.day)}</p><p className="text-[15px] text-fg-muted">{s.label}, {s.hours}<br />{partner ? `with ${partner}` : 'on your own'}</p></div>
                <dl className="grid grid-cols-[84px_minmax(0,1fr)] gap-x-3 gap-y-1">
                  {ins && <><dt className="text-fg-muted">To work</dt><dd>{text(ins, m.ready)}{ins.rider && !ins.alone && <> <a className="link whitespace-nowrap" href={`tel:+${ins.rider.phone}`}>{phoneText(ins.rider.phone)}</a></>}</dd></>}
                  {out && <><dt className="text-fg-muted">Home</dt><dd>{text(out, m.ready)}{out.rider && !out.alone && out.rider.phone !== ins?.rider?.phone && <> <a className="link whitespace-nowrap" href={`tel:+${out.rider.phone}`}>{phoneText(out.rider.phone)}</a></>}</dd></>}
                  {!ins && !out && <dd className="col-span-2 text-fg-muted">The moto shows here soon.</dd>}
                </dl>
                {can.length > 0 && (open === key
                  ? <div className="flex flex-wrap gap-2 md:justify-end">{can.map((r) => <button key={r.id} type="button" disabled={!!busy} className="btn-secondary min-h-[44px] px-3" onClick={async () => { if ((await act(r.id, 'press_ride', { p_id: r.id, p_what: r.alone ? 'not_alone' : 'alone' })).ok) setOpen(''); }}>{r.way === 'in' ? (r.alone ? 'Moto to work' : 'I come alone') : r.alone ? 'Moto home' : 'I go home alone'}</button>)}</div>
                  : <button type="button" className="min-h-[44px] link justify-self-start md:justify-self-end" onClick={() => setOpen(key)} aria-label={`Change the moto of ${dayWord(e.day)}`}>Change</button>)}
              </li>
            );
          })}
        </ul>
      )}
      {form && <PickupForm me={m.me} onClose={() => setForm(false)} />}
    </div>
  );
}

function PickupForm({ me, onClose }: { me: MyRides['me']; onClose: () => void }) {
  const { busy, error, act } = useRideAct();
  const [alone, setAlone] = useState<'moto' | 'alone'>(me?.alone ? 'alone' : 'moto');
  const [point, setPoint] = useState(me?.point ?? '');
  const [phone, setPhone] = useState(phoneText(me?.phone));
  const moto = alone === 'moto';
  return (
    <Modal open onClose={onClose} title="Your moto to work and home" maxWidth="max-w-lg">
      <form className="space-y-5 text-[16px]" onSubmit={async (e) => { e.preventDefault(); if ((await act('p', 'save_my_pickup', { p: { point, phone, alone: !moto } })).ok) onClose(); }}>
        <Choice label="How do you come to work?" items={[['moto', 'With the moto'], ['alone', 'Always alone']]} value={alone} onChange={setAlone} />
        {moto ? <>
          <Field label="Where does the moto find you?" hint="A place near your home that is easy to find. Do not write your address. Only the rider, the person in charge of transport, your head and Administration see it.">{(id) => <input id={id} className="input" maxLength={160} placeholder="Church gate, Kimironko" value={point} onChange={(e) => setPoint(e.target.value)} />}</Field>
          <Field label="Your phone number" hint="The rider calls you on it.">{(id) => <input id={id} className="input" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />}</Field>
        </> : <p className="text-fg-muted">Then being on time is fully your own job. You can still take the moto on one day: press Change next to that shift.</p>}
        <Save busy={!!busy} error={error} missing={moto && point.trim().length < 3 ? 'Write the place.' : moto && !phoneGood(phone) ? 'Write your phone number, like 0788 123 456.' : undefined}>Save</Save>
      </form>
    </Modal>
  );
}
