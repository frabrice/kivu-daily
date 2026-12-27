import { useState } from 'react';
import Modal from '../Modal';
import DateInput from '../DateInput';
import { shiftDay } from '../../lib/fleet';
import { kigaliToday } from '../../lib/kigali';
import { useAccess } from '../../os/access';
import { hhmm, MyRequests, RIDE_KIND, RideKind, useRideAct } from '../../lib/transport';
import { howLong, inTheWay } from '../../lib/transportRules';
import { Choice, Field, Save } from '../fleetMoney/parts';

const LONG = [30, 60, 120, 240, 480, 1440];
/** Four things: where, when, how long, and why. */
export default function AskRide({ b, onClose, onSent }: { b: Pick<MyRequests, 'holder' | 'car' | 'busy'>; onClose: () => void; onSent: (t: string) => void }) {
  const md = useAccess().isMd;
  const { busy, error, act } = useRideAct();
  const today = kigaliToday();
  const [kind, setKind] = useState<RideKind | ''>('');
  const [to, setTo] = useState('');
  const [from, setFrom] = useState('');
  const [day, setDay] = useState(today);
  const [at, setAt] = useState('');
  const [mins, setMins] = useState('60');
  const [why, setWhy] = useState('');
  const [far, setFar] = useState(false);
  const danger = kind === 'danger', holder = b.holder || 'the person in charge';
  const start = at ? Date.parse(`${day}T${at}:00+02:00`) : NaN;
  const clash = !danger && !Number.isNaN(start) ? inTheWay(b.busy, start, start + Number(mins) * 60_000) : null;
  const missing = !kind ? 'Choose what it is for.' : to.trim().length < 2 ? 'Write where you go.' : why.trim().length < 3 ? (danger ? 'Write what happened.' : 'Write why.') : !danger && !at ? 'Choose the time.' : !danger && start < Date.now() - 10 * 60_000 ? 'This time is already over.' : undefined;
  return (
    <Modal open onClose={onClose} title={md ? 'Keep the team car' : 'Ask for a ride'} subtitle={md ? 'It is kept for you, without a yes' : `${holder} answers in one hour, between 07:00 and 20:00`} maxWidth="max-w-lg">
      <form className="space-y-5 text-[16px]" onSubmit={async (e) => {
        e.preventDefault();
        const r = await act('a', 'ask_ride', { p: { kind, to, from, why, day, at, minutes: Number(mins), far } });
        if (r.ok) { onSent(danger ? 'Take the car now. Administration, the head of the Call Center and everyone on shift are told.' : (r.data as { state: string }).state === 'given' ? 'The team car is kept for you.' : `Sent. ${holder} answers here, and you get a message.`); onClose(); }
      }}>
        <Choice label="What is it for?" items={(Object.keys(RIDE_KIND) as RideKind[]).sort((x, y) => Number(x === 'danger') - Number(y === 'danger')).map((k) => [k, RIDE_KIND[k]])} value={kind} onChange={setKind} />
        {danger && <p className="rounded-[10px] bg-accent-muted px-4 py-3"><b>Do not wait for an answer.</b> Take the car, and call {holder} or the agent on shift. In danger, call 112 first.</p>}
        <Field label="Where do you go?">{(id) => <input id={id} className="input" maxLength={160} value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
        {!danger && <>
          <Field label="Where do we find you?" hint="Leave it empty when you are at the office.">{(id) => <input id={id} className="input" maxLength={160} value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
          <div className="grid sm:grid-cols-2 gap-4"><div><p className="font-medium mb-1.5">Day</p><DateInput value={day} onChange={setDay} min={today} max={shiftDay(today, 60)} /></div>
            <Field label="Time">{(id) => <input id={id} type="time" className="input" value={at} onChange={(e) => setAt(e.target.value)} />}</Field></div>
          <Choice label="How long do you need it?" items={LONG.map((m) => [String(m), howLong(m)])} value={mins} onChange={setMins} />
        </>}
        <Field label={danger ? 'What happened?' : 'Why?'}>{(id) => <textarea id={id} className="input w-full" rows={2} maxLength={400} value={why} onChange={(e) => setWhy(e.target.value)} />}</Field>
        {!danger && <label className="flex items-start gap-3 min-h-[44px] cursor-pointer"><input type="checkbox" className="mt-1 h-5 w-5" checked={far} onChange={(e) => setFar(e.target.checked)} /><span>It goes out of Kigali{!md && <span className="block text-[14px] text-fg-muted">Then Administration says yes too. The same when the car stays out overnight.</span>}</span></label>}
        {clash && <p className="rounded-[10px] border border-line px-4 py-3">The team car is taken from {hhmm(clash.start)} to {hhmm(clash.end)}. {md ? 'Your ride comes first, and the other person gets a new answer.' : 'You can still ask: maybe a moto can take you.'}</p>}
        <Save busy={!!busy} error={error} missing={missing}>{danger ? 'I take the car now' : md ? 'Keep the car' : 'Ask for the ride'}</Save>
      </form>
    </Modal>
  );
}
