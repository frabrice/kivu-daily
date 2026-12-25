import { useState } from 'react';
import Modal from '../Modal';
import DateInput from '../DateInput';
import { supabase } from '../../lib/supabase';
import { errorText } from '../../lib/checkIns';
import { shiftDay } from '../../lib/fleet';
import { kigaliToday } from '../../lib/kigali';
import { CHECK_LINES, CheckAnswer, HANDOVER_PAPERS, Repair } from '../../lib/carCare';
import { useCarsAndDrivers, useRefreshMoney, useSuppliers } from '../../lib/fleetMoney';
import { useAccess } from '../../os/access';
import { fleetMoney } from '../../lib/fleetMoney';
import { Choice, digits, Field, Photos, Save } from './parts';

export function useSend(onDone: () => void) {
  const refresh = useRefreshMoney();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async (fn: string, args: Record<string, unknown>) => {
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc(fn, args);
    setBusy(false);
    if (e) { setError(errorText(e, 'It was not saved. Try again.')); return false; }
    await refresh(); onDone(); return true;
  };
  return { busy, error, send };
}
const Km = ({ value, onChange, optional }: { value: string; onChange: (v: string) => void; optional?: boolean }) => (
  <Field label={`Kilometres on the car${optional ? ' (optional)' : ''}`}>{(id) => <input id={id} className="input w-48 tabular-nums" inputMode="numeric" value={value ? Number(value).toLocaleString('en-US') : ''} onChange={(e) => onChange(digits(e.target.value).slice(0, 7))} />}</Field>
);
const CarPick = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => {
  const { data } = useCarsAndDrivers();
  return <Field label="Which car?">{(id) => <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}><option value="">Choose</option>{data?.cars.map((c) => <option key={c.id} value={c.id}>{c.plate_number}</option>)}</select>}</Field>;
};

/** The car changes hands: four photos, kilometres, battery, damage, papers, and what the driver says. */
export function HandoverModal({ vehicle = '', driver = '', kind: k0 = 'given', onClose }: { vehicle?: string; driver?: string; kind?: 'given' | 'taken'; onClose: () => void }) {
  const today = kigaliToday();
  const { data } = useCarsAndDrivers();
  const { busy, error, send } = useSend(onClose);
  const [car, setCar] = useState(vehicle);
  const [who, setWho] = useState(driver);
  const [kind, setKind] = useState<'given' | 'taken'>(k0);
  const [day, setDay] = useState(today);
  const [km, setKm] = useState('');
  const [battery, setBattery] = useState('');
  const [damage, setDamage] = useState('');
  const [papers, setPapers] = useState<string[]>([]);
  const [photos, setPhotos] = useState<string[]>([]);
  const [agrees, setAgrees] = useState<'yes' | 'no' | ''>('');
  const [note, setNote] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const onCar = data?.drivers.filter((d) => d.vehicle_id === car && d.contract_status !== 'ended') ?? [];
  const missing = !car ? 'Choose the car.' : !who ? 'Choose the driver.' : photoBusy ? 'Wait for the photos.' : photos.length < 4 ? `Take ${4 - photos.length} more photo${photos.length === 3 ? '' : 's'}.` : !km ? 'Write the kilometres.' : !agrees ? 'Ask the driver if they agree.' : agrees === 'no' && note.trim().length < 3 ? 'Write what the driver does not agree with.' : '';
  return (
    <Modal open onClose={onClose} title="Car handover" subtitle="Fill it in next to the car, with the driver" maxWidth="max-w-lg">
      <form className="space-y-6 text-[16px]" onSubmit={(e) => { e.preventDefault(); if (!missing) void send('save_handover', { p: { vehicle_id: car, driver_id: who, kind, day, km: Number(km), battery: battery ? Math.min(100, Number(battery)) : null, damage, papers, photos, driver_agrees: agrees === 'yes', driver_note: agrees === 'no' ? note : null } }); }}>
        <Choice label="What happens?" items={[['given', 'The driver gets the car'], ['taken', 'We take it back']]} value={kind} onChange={setKind} />
        <CarPick value={car} onChange={(v) => { setCar(v); const d = data?.drivers.filter((x) => x.vehicle_id === v && x.contract_status !== 'ended') ?? []; setWho(d.length === 1 ? d[0].id : ''); }} />
        <Field label="Which driver?">{(id) => <select id={id} className="input" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Choose</option>
          {onCar.length > 0 && <optgroup label="On this car">{onCar.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</optgroup>}
          <optgroup label="Other drivers">{data?.drivers.filter((d) => !onCar.includes(d)).map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</optgroup></select>}</Field>
        <Photos label="Four photos" hint="Front, back and both sides. Add one of each damage." folder="handovers" max={12} value={photos} onChange={setPhotos} onBusy={setPhotoBusy} />
        <div className="grid gap-4 sm:grid-cols-2"><Km value={km} onChange={setKm} /><Field label="Battery or fuel, in % (optional)">{(id) => <input id={id} className="input w-28 tabular-nums" inputMode="numeric" value={battery} onChange={(e) => setBattery(digits(e.target.value).slice(0, 3))} />}</Field></div>
        <Field label="Damage you can see (optional)">{(id) => <textarea id={id} rows={2} className="input" maxLength={1000} value={damage} onChange={(e) => setDamage(e.target.value)} placeholder="For example: a scratch on the left back door" />}</Field>
        <fieldset><legend className="font-medium mb-1.5">Papers inside the car</legend><div className="flex flex-wrap gap-x-5 gap-y-1">{HANDOVER_PAPERS.map(([k, t]) => <label key={k} className="inline-flex items-center gap-2 min-h-[44px]"><input type="checkbox" className="w-4 h-4" checked={papers.includes(k)} onChange={() => setPapers((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]))} />{t}</label>)}</div></fieldset>
        <Choice label="Does the driver agree with all of this?" items={[['yes', 'Yes, they agree'], ['no', 'No']]} value={agrees} onChange={setAgrees} />
        {agrees === 'no' && <Field label="What do they say?">{(id) => <input id={id} className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>}
        <div><p className="font-medium mb-1.5">Day</p><DateInput value={day} min={shiftDay(today, -7)} max={today} onChange={setDay} /></div>
        <Save busy={busy} error={error} missing={missing}>Save the handover</Save>
      </form>
    </Modal>
  );
}

/** The weekly look at one car. A problem can open a repair at once. */
export function CheckModal({ vehicle, plate, onClose, onRepair }: { vehicle: string; plate: string; onClose: () => void; onRepair: (what: string) => void }) {
  const [items, setItems] = useState<Record<string, CheckAnswer>>({});
  const [km, setKm] = useState('');
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const bad = CHECK_LINES.filter(([k]) => items[k] === 'problem');
  const [repair, setRepair] = useState(true);
  const { busy, error, send } = useSend(() => (bad.length && repair ? onRepair(`${bad.map(([, t]) => t).join(', ')}: ${note.trim()}`.slice(0, 400)) : onClose()));
  const rest = CHECK_LINES.filter(([k]) => !items[k]);
  const missing = rest.length ? `${rest.length} line${rest.length === 1 ? '' : 's'} left.` : bad.length && note.trim().length < 3 ? 'Write what the problem is.' : '';
  return (
    <Modal open onClose={onClose} title={`Check ${plate}`} subtitle="Three minutes, next to the car" maxWidth="max-w-lg">
      <form className="space-y-6 text-[16px]" onSubmit={(e) => { e.preventDefault(); if (!missing) void send('save_car_check', { p: { vehicle_id: vehicle, items, km: km ? Number(km) : null, note, photos } }); }}>
        <ul className="divide-y divide-line border-y border-line">{CHECK_LINES.map(([k, t]) => (
          <li key={k} className="flex flex-wrap items-center justify-between gap-2 py-2.5"><span className="font-medium">{t}</span>
            <span role="group" aria-label={t} className="flex gap-1.5">{([['ok', 'Good'], ['problem', 'Problem'], ['none', 'Not there']] as [CheckAnswer, string][]).map(([v, w]) => <button key={v} type="button" aria-pressed={items[k] === v} onClick={() => setItems((o) => ({ ...o, [k]: v }))}
              className={`min-h-[44px] px-3 rounded-[10px] border text-[15px] ${items[k] === v ? (v === 'problem' ? 'border-danger bg-danger-muted font-semibold' : 'border-accent bg-accent-muted font-semibold') : 'border-line hover:bg-hover'}`}>{w}</button>)}</span></li>))}</ul>
        {rest.length === CHECK_LINES.length && <button type="button" className="link min-h-[44px]" onClick={() => setItems(Object.fromEntries(CHECK_LINES.map(([k]) => [k, 'ok'])))}>I looked at all of them and everything is good</button>}
        <Field label={bad.length ? 'What is the problem?' : 'Note (optional)'}>{(id) => <textarea id={id} rows={2} className="input" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
        <Photos label="Photos (optional)" folder="checks" max={6} value={photos} onChange={setPhotos} />
        <Km value={km} onChange={setKm} optional />
        {bad.length > 0 && <label className="flex items-center gap-2 min-h-[44px]"><input type="checkbox" className="w-4 h-4" checked={repair} onChange={() => setRepair((x) => !x)} /> Send it to be repaired next</label>}
        <Save busy={busy} error={error} missing={missing}>Save the check</Save>
      </form>
    </Modal>
  );
}

export function RepairModal({ vehicle = '', what: w0 = '', onClose }: { vehicle?: string; what?: string; onClose: () => void }) {
  const a = useAccess();
  const today = kigaliToday();
  const { data: suppliers = [] } = useSuppliers(fleetMoney(a));
  const { busy, error, send } = useSend(onClose);
  const [car, setCar] = useState(vehicle);
  const [what, setWhat] = useState(w0);
  const [sup, setSup] = useState('');
  const [inOn, setIn] = useState(today);
  const [due, setDue] = useState('');
  const [stopped, setStopped] = useState<'yes' | 'no' | ''>(''); // a stopped car is not charged: always a real answer
  const missing = !car ? 'Choose the car.' : what.trim().length < 3 ? 'Write what is wrong.' : !stopped ? 'Say if the car can work meanwhile.' : !due ? 'Choose the day it comes back.' : due < inOn ? 'It cannot come back before it went in.' : '';
  return (
    <Modal open onClose={onClose} title="Send a car to be repaired" subtitle="The driver is not charged while the car cannot work" maxWidth="max-w-lg">
      <form className="space-y-6 text-[16px]" onSubmit={(e) => { e.preventDefault(); if (!missing) void send('open_repair', { p_vehicle: car, p_what: what, p_supplier: sup || null, p_in: inOn, p_due: due, p_stopped: stopped === 'yes' }); }}>
        <CarPick value={car} onChange={setCar} />
        <Field label="What is wrong?">{(id) => <textarea id={id} rows={2} className="input" maxLength={500} value={what} onChange={(e) => setWhat(e.target.value)} />}</Field>
        {fleetMoney(a) && <Field label="Where? (optional)">{(id) => <select id={id} className="input" value={sup} onChange={(e) => setSup(e.target.value)}><option value="">Not decided yet</option>{suppliers.filter((s) => s.status !== 'stopped' && s.services.some((k) => ['garage', 'parts', 'tyres', 'battery', 'painting', 'body'].includes(k))).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}</Field>}
        <Choice label="Can the car work meanwhile?" items={[['yes', 'No, it is stopped'], ['no', 'Yes, it still works']]} value={stopped} onChange={setStopped} />
        <div className="grid gap-4 sm:grid-cols-2"><div><p className="font-medium mb-1.5">In since</p><DateInput value={inOn} min={shiftDay(today, -60)} max={today} onChange={setIn} /></div><div><p className="font-medium mb-1.5">Comes back on</p><DateInput value={due} min={today} onChange={setDue} /></div></div>
        <Save busy={busy} error={error} missing={missing}>Save the repair</Save>
      </form>
    </Modal>
  );
}

/** The car is back, or it takes longer. */
export function RepairEnd({ r, plate, mode, onClose }: { r: Repair; plate: string; mode: 'back' | 'longer'; onClose: () => void }) {
  const today = kigaliToday();
  const { busy, error, send } = useSend(onClose);
  const [day, setDay] = useState(mode === 'back' ? today : '');
  const [text, setText] = useState('');
  const missing = !day ? 'Choose the day.' : mode === 'longer' && text.trim().length < 3 ? 'Write why.' : '';
  return (
    <Modal open onClose={onClose} title={mode === 'back' ? `${plate} is back` : `${plate} takes longer`} subtitle={r.what}>
      <form className="space-y-6 text-[16px]" onSubmit={(e) => { e.preventDefault(); if (!missing) void (mode === 'back' ? send('close_repair', { p_id: r.id, p_out: day, p_result: text }) : send('move_repair', { p_id: r.id, p_due: day, p_reason: text })); }}>
        <div><p className="font-medium mb-1.5">{mode === 'back' ? 'It came back on' : 'New day'}</p><DateInput value={day} min={mode === 'back' ? r.in_on : today} max={mode === 'back' ? today : undefined} onChange={setDay} /></div>
        <Field label={mode === 'back' ? 'What was done? (optional)' : 'Why?'}>{(id) => <input id={id} className="input" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
        <Save busy={busy} error={error} missing={missing}>{mode === 'back' ? 'It works again' : 'Save the new day'}</Save>
      </form>
    </Modal>
  );
}
