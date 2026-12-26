import { useId, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import Modal from '../Modal';
import DateInput from '../DateInput';
import { supabase } from '../../lib/supabase';
import { errorText } from '../../lib/checkIns';
import { dayText } from '../../lib/fleetMoney';
import { answerMissing, emptyFine, NewFine, whoHad } from '../../lib/fineRules';
import { BoardFine, FineBoard, FineCar, useRefreshFines } from '../../lib/finesPapers';
import { Choice, digits, Field, Money, Save } from '../fleetMoney/parts';
import { rwf } from '../../ui/kit';
import { simpleButton } from '../../ui/simple';

/** The people to choose from: who had the car that day first, then the others, then nobody. */
export function WhoPick({ board, car, day, value, onChange, unknown = true }: { board: FineBoard; car: FineCar; day: string; value: string; onChange: (v: string) => void; unknown?: boolean }) {
  const had = whoHad(car.drivers, day);
  const name = (id: string) => { const p = board.people.find((x) => x.id === id); return p ? `${p.name}${p.left ? ' (left)' : ''}` : 'Unknown'; };
  return (
    <Field label="Who had the car?" hint={!day ? 'Type the date first.' : had.length === 1 ? `Our records say ${name(had[0])}.` : had.length > 1 ? `Two people had it that day: ${had.map(name).join(' and ')}. Ask before you choose.` : 'Our records do not say who had it that day.'}>
      {(id) => (
        <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)} disabled={!day}>
          <option value="">Choose</option>
          {had.length > 0 && <optgroup label="Had the car that day">{had.map((x) => <option key={x} value={x}>{name(x)}</option>)}</optgroup>}
          {unknown && <option value="unknown">Not known yet, Placide will find out</option>}
          <option value="company">Kivu Ride pays, not a driver</option>
          <optgroup label="Another driver">{board.people.filter((p) => !had.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{name(p.id)}</option>)}</optgroup>
        </select>
      )}
    </Field>
  );
}

function CopyText({ label, text }: { label: string; text: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { window.prompt(`Copy the ${label.toLowerCase()}`, text); } };
  return (
    <button type="button" onClick={() => void copy()} aria-label={`Copy the ${label.toLowerCase()} ${text}`} className="min-h-[44px] px-3 rounded-[10px] border border-line inline-flex items-center gap-2 text-[15px] hover:bg-hover">
      <span className="text-fg-muted">{label}</span><b className="tabular-nums">{text}</b>{done ? <Check size={15} className="text-success" /> : <Copy size={15} className="text-fg-muted" />}
    </button>
  );
}

export const fineLine = (f: { date: string; time: string | null; reason: string | null }) => `${dayText(f.date)}${f.time ? `, ${f.time}` : ''}${f.reason ? `. ${f.reason}` : ''}`;
export const whoPays = (board: FineBoard, f: BoardFine) => {
  const n = (id: string | null) => board.people.find((p) => p.id === id)?.name ?? '';
  return f.unknown ? 'Driver not known yet' : f.driver ? n(f.driver) || 'A driver' : f.drove ? `Kivu Ride, ${n(f.drove)} has left` : 'Kivu Ride';
};

/** One car: what the website shows today, against what is on the list. */
export function CheckCar({ board, car, left, onClose, onSaved }: { board: FineBoard; car: FineCar; left: number; onClose: () => void; onSaved: () => void }) {
  const open = board.fines.filter((f) => f.car === car.id && !f.cleared);
  const refresh = useRefreshFines();
  const [mode, setMode] = useState<'none' | 'same' | 'cant' | ''>('');
  const [gone, setGone] = useState(false);
  const [fresh, setFresh] = useState<NewFine[]>([]);
  const [cleared, setCleared] = useState<string[]>([]);
  const [shown, setShown] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const goneId = useId();

  const changed = gone || fresh.length > 0;
  const real = changed ? 'changed' as const : mode;
  const missing = answerMissing({ open, mode: real, reason, shown, cleared: gone ? cleared : [], fresh }, board.today);
  const only = (m: typeof mode) => { setMode(m); setGone(false); setCleared([]); setFresh([]); setShown(''); };
  const edit = (i: number, p: Partial<NewFine>) => setFresh((l) => l.map((f, k) => {
    if (k !== i) return f;
    const n = { ...f, ...p };
    // The date says who had the car. Two people that day: nobody is chosen for you.
    if (p.date !== undefined && p.date !== f.date) { const had = whoHad(car.drivers, p.date); n.driver = had.length === 1 ? had[0] : ''; }
    return n;
  }));
  const save = async () => {
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('save_fine_check', {
      p_vehicle: car.id, p_result: real, p_reason: real === 'cant' ? reason.trim() : null, p_shown: real === 'changed' ? Number(shown) : null,
      p_cleared: real === 'changed' && gone ? cleared : [], p_new: real === 'changed' ? fresh.map((f) => ({ date: f.date, time: f.time, amount: Number(f.amount), reason: f.reason.trim(), driver: f.driver })) : [],
    });
    if (e) { setBusy(false); setError(errorText(e, 'It was not saved. Try again.')); return; }
    await refresh();
    setBusy(false); onSaved();
  };
  const pick = (on: boolean) => `min-h-[52px] px-4 rounded-[10px] border text-[16px] text-left ${on ? 'border-accent bg-accent-muted font-semibold' : 'border-line hover:bg-hover'}`;

  return (
    <Modal open onClose={onClose} title={car.plate} subtitle={`${car.name || 'Car'}${car.company ? `, with ${car.company}` : ''}. ${left === 1 ? 'The last car' : `${left} cars left`} today`} maxWidth="max-w-lg">
      <form ref={form} className="space-y-6 text-[16px]" onSubmit={(e) => { e.preventDefault(); if (!missing) void save(); }}>
        <div className="flex flex-wrap gap-2">
          <CopyText label="Plate" text={car.plate.replace(/\s/g, '')} />
          {car.tax ? <CopyText label="Tax number" text={car.tax} /> : <p className="self-center text-[14px] text-fg-muted">No tax number yet. It is on the yellow card: add it under Car and driver papers.</p>}
        </div>
        {open.length > 0 && (
          <div>
            <p className="font-medium">{open.length} fine{open.length === 1 ? '' : 's'} on this car, {rwf(open.reduce((n, f) => n + f.amount, 0))}</p>
            <ul className="mt-1 divide-y divide-line border-y border-line">{open.map((f) => (
              <li key={f.id}>
                <label className={`flex items-center gap-3 py-3 ${gone ? 'cursor-pointer' : ''}`}>
                  {gone && <input type="checkbox" className="h-5 w-5 shrink-0" checked={cleared.includes(f.id)} onChange={(e) => setCleared((l) => (e.target.checked ? [...l, f.id] : l.filter((x) => x !== f.id)))} />}
                  <span className={`flex-1 min-w-0 ${cleared.includes(f.id) ? 'line-through text-fg-muted' : ''}`}><b className="tabular-nums">{rwf(f.amount)}</b><span className="block text-[14px] text-fg-muted">{fineLine(f)}. {whoPays(board, f)}</span></span>
                </label>
              </li>))}</ul>
            {gone && <p id={goneId} className="mt-1 text-[14px] text-fg-muted">Tick each fine the website does not show any more.</p>}
          </div>
        )}
        <fieldset>
          <legend className="font-medium mb-1.5">What does the website show?</legend>
          <div className="grid sm:grid-cols-2 gap-2">
            {open.length === 0
              ? <button type="button" aria-pressed={real === 'none'} className={pick(real === 'none')} onClick={() => only('none')}>No fine</button>
              : <button type="button" aria-pressed={real === 'same'} className={pick(real === 'same')} onClick={() => only('same')}>The same {open.length === 1 ? 'fine' : `${open.length} fines`}</button>}
            <button type="button" aria-pressed={fresh.length > 0} className={pick(fresh.length > 0)} onClick={() => { setMode(''); setFresh((l) => (l.length ? [] : [emptyFine()])); }}>There is a new one</button>
            {open.length > 0 && <button type="button" aria-pressed={gone} aria-describedby={gone ? goneId : undefined} className={pick(gone)} onClick={() => { setMode(''); setCleared(!gone && open.length === 1 ? [open[0].id] : []); setGone(!gone); }}>Cleared, it is gone</button>}
            <button type="button" aria-pressed={real === 'cant'} className={pick(real === 'cant')} onClick={() => only('cant')}>I can’t check this car</button>
          </div>
        </fieldset>

        {real === 'cant' && <Field label="Why?" hint="The car stays on your list tomorrow.">{(id) => <input id={id} className="input" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Example: no tax number yet" />}</Field>}
        {fresh.map((f, i) => (
          <fieldset key={i} className="rounded-[14px] border border-line p-4 space-y-4">
            <legend className="px-1 font-semibold">{fresh.length > 1 ? `New fine ${i + 1}` : 'The new fine'}</legend>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Date of the fine">{() => <DateInput value={f.date} max={board.today} onChange={(v) => edit(i, { date: v })} />}</Field>
              <Field label="Time (if it is written)">{(id) => <input id={id} type="time" className="input" value={f.time} onChange={(e) => edit(i, { time: e.target.value })} />}</Field>
            </div>
            <Field label="Amount">{(id) => <Money id={id} value={f.amount} onChange={(v) => edit(i, { amount: v })} />}</Field>
            <Field label="What for?">{(id) => <input id={id} className="input" value={f.reason} maxLength={200} onChange={(e) => edit(i, { reason: e.target.value })} placeholder="Example: speed, Remera" />}</Field>
            <WhoPick board={board} car={car} day={f.date} value={f.driver} onChange={(v) => edit(i, { driver: v })} />
            {fresh.length > 1 && <button type="button" className="link min-h-[44px]" onClick={() => setFresh((l) => l.filter((_, k) => k !== i))}>Remove this one</button>}
          </fieldset>
        ))}
        {fresh.length > 0 && <button type="button" className={simpleButton} onClick={() => setFresh((l) => [...l, emptyFine()])}>Add another new fine</button>}
        {changed && <Field label="How many fines does the website show for this car now?" hint={`Your list has ${open.length - (gone ? cleared.length : 0) + fresh.length}, ${rwf(open.filter((f) => !gone || !cleared.includes(f.id)).reduce((n, f) => n + f.amount, 0) + fresh.reduce((n, f) => n + Number(f.amount || 0), 0))}.`}>
          {(id) => <input id={id} inputMode="numeric" className="input w-28 text-[18px] tabular-nums" value={shown} onChange={(e) => setShown(digits(e.target.value).slice(0, 2))} />}</Field>}
        <Save busy={busy} error={error} missing={missing}>{left > 1 ? 'Save, next car' : 'Save'}</Save>
      </form>
    </Modal>
  );
}

/** Who had the car: for a fine nobody was named on, or to correct the name. */
export function DriverOfFine({ board, fine, onClose }: { board: FineBoard; fine: BoardFine; onClose: () => void }) {
  const refresh = useRefreshFines();
  const car = board.cars.find((c) => c.id === fine.car)!;
  const had = whoHad(car.drivers, fine.date);
  const [who, setWho] = useState(fine.unknown ? (had.length === 1 ? had[0] : '') : fine.driver ?? 'company');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('set_fine_driver', { p_fine: fine.id, p_driver: who === 'company' ? null : who, p_company: who === 'company' });
    if (e) { setBusy(false); setError(errorText(e, 'It was not saved. Try again.')); return; }
    await refresh(); onClose();
  };
  return (
    <Modal open onClose={onClose} title={`${car.plate}, ${rwf(fine.amount)}`} subtitle={fineLine(fine)} maxWidth="max-w-md">
      <form className="space-y-6 text-[16px]" onSubmit={(e) => { e.preventDefault(); if (who) void save(); }}>
        <WhoPick board={board} car={car} day={fine.date} value={who} onChange={setWho} unknown={false} />
        <p className="text-[14px] text-fg-muted">The driver has until tomorrow to pay it. The name written before stays in the history.</p>
        <Save busy={busy} error={error} missing={who ? '' : 'Choose who had the car.'}>Save</Save>
      </form>
    </Modal>
  );
}

/** A fine is gone from the website: who paid it? If Kivu Ride did, the driver still owes it. */
export function WhoPaid({ board, fine, onClose }: { board: FineBoard; fine: BoardFine; onClose: () => void }) {
  const refresh = useRefreshFines();
  const [by, setBy] = useState<'driver' | 'company' | ''>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const name = whoPays(board, fine);
  const save = async () => {
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('settle_cleared_fine', { p_fine: fine.id, p_by: by });
    if (e) { setBusy(false); setError(errorText(e, 'It was not saved. Try again.')); return; }
    await refresh(); onClose();
  };
  return (
    <Modal open onClose={onClose} title={`${board.cars.find((c) => c.id === fine.car)?.plate ?? 'Car'}, ${rwf(fine.amount)}`} subtitle={`${fineLine(fine)}. Gone from the website on ${dayText(fine.cleared!)}`} maxWidth="max-w-md">
      <form className="space-y-6 text-[16px]" onSubmit={(e) => { e.preventDefault(); if (by) void save(); }}>
        <Choice label="Who paid it?" items={[['driver', name], ['company', 'Kivu Ride']]} value={by} onChange={setBy} />
        {by && <p className="text-fg-muted">{by === 'driver' ? 'The fine is closed.' : `${name} still owes ${rwf(fine.left)} to Kivu Ride.`}</p>}
        <Save busy={busy} error={error} missing={by ? '' : 'Choose who paid it.'}>Save</Save>
      </form>
    </Modal>
  );
}
