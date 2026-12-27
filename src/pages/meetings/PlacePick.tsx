import { useState } from 'react';
import Modal from '../../components/Modal';
import { Choice, Field, Save } from '../../components/fleetMoney/parts';
import { useAct } from '../../lib/rooms';
import { Place } from '../../lib/roomRules';
import { hhmm, Occurrence } from '../../lib/meetings';

export interface PlaceValue { place: Place | ''; note: string; seats: string; screen: boolean }
/** Where the meeting is. A room is asked from the person in charge by itself. */
export function PlacePick({ v, onChange, people }: { v: PlaceValue; onChange: (v: PlaceValue) => void; people: number }) {
  return (
    <div className="space-y-4">
      <Choice label="Where?" items={[['room', 'A meeting room'], ['online', 'Online'], ['outside', 'Another place']]} value={v.place} onChange={(place) => onChange({ ...v, place, note: '' })} />
      {v.place === 'room' && <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="w-40"><Field label="How many people?">{(id) => <input id={id} inputMode="numeric" className="input" placeholder={String(people)} value={v.seats} onChange={(e) => onChange({ ...v, seats: e.target.value.replace(/\D/g, '').slice(0, 3) })} />}</Field></div>
        <label className="flex items-center gap-3 min-h-[44px]"><input type="checkbox" className="h-5 w-5" checked={v.screen} onChange={(e) => onChange({ ...v, screen: e.target.checked })} /> A screen is needed</label>
        <p className="basis-full text-[14px] text-fg-muted">The room is booked for you. Its number comes in front of the meeting.</p></div>}
      {v.place === 'outside' && <Field label="Which place?">{(id) => <input id={id} className="input" maxLength={120} value={v.note} onChange={(e) => onChange({ ...v, note: e.target.value })} />}</Field>}
      {v.place === 'online' && <Field label="The link, if you have it">{(id) => <input id={id} className="input" maxLength={300} value={v.note} onChange={(e) => onChange({ ...v, note: e.target.value })} />}</Field>}
    </div>
  );
}

/** Another place or another time for one meeting; Administration can change every time of a regular one. */
export function PlaceModal({ o, md, onClose, onDone }: { o: Occurrence; md: boolean; onClose: () => void; onDone: () => void }) {
  const { busy, error, act } = useAct(['rooms']);
  const [v, setV] = useState<PlaceValue>({ place: o.place ?? '', note: o.place_note ?? '', seats: o.seats ? String(o.seats) : '', screen: !!o.screen });
  const [time, setTime] = useState(hhmm(o.scheduled_start));
  const [all, setAll] = useState(false);
  const moved = time !== hhmm(o.scheduled_start);
  const save = async () => {
    if (!(await act('set_meeting_place', { p_occ: o.id, p_place: v.place, p_note: v.note || null, p_seats: v.seats ? Number(v.seats) : null, p_screen: v.screen, p_all: all })).ok) return;
    if (moved && !(await act('move_meeting', { p_occ: o.id, p_starts_at: `${o.day}T${time}:00+02:00`, p_minutes: o.duration_min })).ok) return;
    onDone(); onClose();
  };
  return (
    <Modal open onClose={onClose} title="Place and time" subtitle={o.title}>
      <form className="space-y-6 text-[16px]" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <PlacePick v={v} onChange={setV} people={o.expected.length} />
        <Field label="Starts at" hint={moved && o.room ? 'The room goes back, and a new one is asked for the new time.' : undefined}>{(id) => <input id={id} type="time" className="input w-40" value={time} onChange={(e) => setTime(e.target.value)} />}</Field>
        {md && o.series_id && <label className="flex items-center gap-3 min-h-[44px]"><input type="checkbox" className="h-5 w-5" checked={all} onChange={(e) => setAll(e.target.checked)} /> This place every time, not only this day</label>}
        <Save busy={busy} error={error} missing={!v.place ? 'Say where the meeting is.' : v.place === 'outside' && !v.note.trim() ? 'Write the place.' : !time ? 'Write the time.' : undefined}>Save</Save>
      </form>
    </Modal>
  );
}
