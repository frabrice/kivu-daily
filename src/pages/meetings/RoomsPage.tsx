import { useState } from 'react';
import { Link } from 'react-router-dom';
import Modal from '../../components/Modal';
import { Field, Loading, NotLoaded, Save } from '../../components/fleetMoney/parts';
import { kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { Room, RoomMeeting, useAct, useRoomBoard } from '../../lib/rooms';
import { endOf, freeRooms, takenBy, whereText } from '../../lib/roomRules';
import { simpleButton, SimplePage, SimpleSection } from '../../ui/simple';

const s = (n: number) => (n === 1 ? '' : 's');
const ul = 'divide-y divide-line border-b border-line';
const WHY = { cancelled: 'The meeting is cancelled', time: 'The meeting has a new time', place: 'The meeting is somewhere else', room: 'The meeting has another room' } as const;

/** Meeting rooms (MD, 27 Dec 2026): what needs a room, what has one, and which room to give back. */
export default function RoomsPage() {
  const q = useRoomBoard();
  const { busy, error, act } = useAct(['rooms']);
  const [writing, setWriting] = useState<RoomMeeting | null>(null);
  const [room, setRoom] = useState<Partial<Room> | null>(null);
  const [said, setSaid] = useState('');
  const b = q.data;
  if (!b) return <SimplePage over="Meetings" title="Meeting rooms">{q.error ? <NotLoaded /> : <Loading />}</SimplePage>;
  const today = kigaliToday(), tomorrow = shiftDay(today, 1);
  const need = b.meetings.filter((m) => m.place === 'room' && !m.room && m.status === 'scheduled');
  // The first of each regular meeting is enough: its room can stay for the next four weeks.
  const seen = new Set<string>();
  const show = need.filter((m) => m.day <= tomorrow || !m.regular || (!seen.has(m.title) && !need.some((x) => x.title === m.title && x.day <= tomorrow) && !!seen.add(m.title)));
  const soon = need.filter((m) => m.day <= tomorrow).length;
  const days = [...new Set(b.meetings.filter((m) => m.day <= shiftDay(today, 6)).map((m) => m.day))];
  const dayName = (d: string) => (d === today ? 'Today' : d === tomorrow ? 'Tomorrow' : new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }));
  const line = (m: RoomMeeting) => `${m.start} to ${endOf(m.start, m.minutes)}, ${m.people} ${m.people === 1 ? 'person' : 'people'}${m.screen ? ', with a screen' : ''}. ${m.names}`;
  return (
    <SimplePage over={<>Meetings. <Link to="/meetings" className="link">All my meetings</Link></>} title={soon ? `${soon} meeting${s(soon)} need${soon === 1 ? 's' : ''} a room before tomorrow evening.` : need.length ? 'Today and tomorrow have their rooms.' : 'Every meeting has its room.'}>
      <p className="-mt-8 md:-mt-12 text-fg-muted max-w-[62ch]">Book the room in the <b className="text-fg">Norrsken Kigali House</b> app first. Then write its number here: everybody in the meeting sees it in front of the meeting.</p>
      {said && <p role="status" className="-mt-8 text-success font-medium">{said}</p>}
      {b.returns.length > 0 && (
        <SimpleSection title="Give back these rooms"><ul className={ul}>{b.returns.map((r) => (
          <li key={r.id} className="flex items-center gap-4 py-4"><div className="flex-1 min-w-0"><p className="font-medium">{whereText({ place: 'room', room: r.room })}, {dayName(r.day).replace('Tom', 'tom').replace('Tod', 'tod')} at {r.start}</p><p className="text-[14px] text-fg-muted">{WHY[r.why]}: {r.title}. Cancel it in the Norrsken app.</p></div>
            <button type="button" disabled={busy} className={simpleButton} onClick={() => void act('room_given_back', { p_id: r.id })}>Given back</button></li>))}</ul></SimpleSection>
      )}
      <SimpleSection title="Needs a room">
        {show.length ? <ul className={ul}>{show.map((m) => (
          <li key={m.id} className="flex items-center gap-4 py-4"><div className="flex-1 min-w-0"><p className="font-medium">{m.title}</p><p className="text-[15px]">{dayName(m.day)}, {line(m)}</p></div>
            <button type="button" className={m.day <= tomorrow ? 'btn-primary min-h-[44px] px-4 shrink-0' : simpleButton} onClick={() => { setSaid(''); setWriting(m); }} aria-label={`Write the room of ${m.title}, ${dayName(m.day)}`}>Write the room</button></li>))}</ul>
          : <p className="py-4 text-fg-muted">Nothing needs a room. New meetings come here by themselves.</p>}
      </SimpleSection>
      <SimpleSection title="The next seven days">
        {days.map((d) => (
          <div key={d} className="py-3"><h3 className="font-semibold">{dayName(d)}</h3>
            <ul>{b.meetings.filter((m) => m.day === d).map((m) => (
              <li key={m.id} className="grid grid-cols-[52px_minmax(0,1fr)_auto] gap-x-3 items-center min-h-[44px]"><span className="tabular-nums text-fg-muted">{m.start}</span>
                <span className="min-w-0"><b className={m.place === 'room' && !m.room ? 'text-attention' : ''}>{whereText(m) || 'Place not said'}</b> · {m.title}</span>
                {m.place === 'room' && m.room && m.status === 'scheduled' ? <button type="button" className="min-h-[44px] link" onClick={() => { setSaid(''); setWriting(m); }} aria-label={`Change the room of ${m.title}`}>Change</button> : <span />}</li>))}</ul></div>))}
        {!days.length && <p className="py-4 text-fg-muted">No meeting is planned.</p>}
      </SimpleSection>
      <SimpleSection title="Rooms we use" right={<button type="button" className={simpleButton} onClick={() => setRoom({ active: true, screen: false, seats: null })}>Add a room</button>}>
        {b.rooms.some((r) => r.active) ? <ul className={ul}>{b.rooms.filter((r) => r.active).map((r) => (
          <li key={r.name} className="flex items-center gap-4 py-3"><span className="flex-1"><b>{whereText({ place: 'room', room: r.name })}</b> <span className="text-fg-muted">{r.seats ? `${r.seats} seats` : 'seats not written'}{r.screen ? ', with a screen' : ''}</span></span><button type="button" className="min-h-[44px] link" onClick={() => setRoom(r)} aria-label={`Change ${r.name}`}>Change</button></li>))}</ul>
          : <p className="py-4 text-fg-muted">A room is added by itself the first time you write its number.</p>}
      </SimpleSection>
      {error && <p role="alert" className="text-danger">{error}</p>}
      {writing && <WriteRoom m={writing} all={b.meetings} rooms={b.rooms} onClose={() => setWriting(null)} onDone={(t) => { setSaid(t); setWriting(null); }} />}
      {room && <RoomForm r={room} onClose={() => setRoom(null)} />}
    </SimplePage>
  );
}

function WriteRoom({ m, all, rooms, onClose, onDone }: { m: RoomMeeting; all: RoomMeeting[]; rooms: Room[]; onClose: () => void; onDone: (t: string) => void }) {
  const { busy, error, act } = useAct(['rooms']);
  const [v, setV] = useState(m.room ?? '');
  const [repeat, setRepeat] = useState(m.regular);
  const free = freeRooms(rooms, m, all).slice(0, 6);
  const clash = v.trim() ? takenBy(v, m, all) : null;
  const save = async () => {
    const r = await act<{ room: string; more: number; taken: string[] }>('set_meeting_room', { p_occ: m.id, p_room: v, p_repeat: repeat });
    if (r.ok && r.data) onDone(`${whereText({ place: 'room', room: r.data.room })} is written${r.data.more ? `, and for ${r.data.more} more meeting${s(r.data.more)}` : ''}.${r.data.taken.length ? ` ${r.data.taken.length} day${s(r.data.taken.length)} still need a room: it was taken.` : ''}`);
  };
  return (
    <Modal open onClose={onClose} title={m.title} subtitle={`${new Date(`${m.day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}, ${m.start} to ${endOf(m.start, m.minutes)}`}>
      <form className="space-y-6 text-[16px]" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <p>{m.people} {m.people === 1 ? 'person' : 'people'}{m.screen ? ', a screen is needed' : ''}. Is the room booked in the Norrsken app? Then write it here.</p>
        <Field label="Which room?" hint="Its number or its name, as in the app.">{(id) => <input id={id} autoFocus className="input text-[18px]" value={v} maxLength={40} onChange={(e) => setV(e.target.value)} placeholder="204" />}</Field>
        {free.length > 0 && <div><p className="text-[14px] text-fg-muted mb-1.5">Free with us at that time</p><div className="flex flex-wrap gap-2">{free.map((r) => <button key={r.name} type="button" className="min-h-[44px] px-4 rounded-[10px] border border-line hover:bg-hover text-[15px]" onClick={() => setV(r.name)}>{r.name}{r.seats ? `, ${r.seats} seats` : ''}</button>)}</div></div>}
        {m.regular && <label className="flex items-start gap-3 min-h-[44px]"><input type="checkbox" className="mt-1 h-5 w-5" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} /><span>The same room for the next four weeks<span className="block text-[14px] text-fg-muted">Book it for those days in the Norrsken app too.</span></span></label>}
        {clash && <p role="alert" className="text-danger">Already taken: {clash.title}, {clash.start} to {endOf(clash.start, clash.minutes)}.</p>}
        <Save busy={busy} error={error} disabled={!!clash} missing={v.trim() ? undefined : 'Write the room first.'}>Save the room</Save>
      </form>
    </Modal>
  );
}

function RoomForm({ r, onClose }: { r: Partial<Room>; onClose: () => void }) {
  const { busy, error, act } = useAct(['rooms']);
  const isNew = !r.name;
  const [name, setName] = useState(r.name ?? '');
  const [seats, setSeats] = useState(r.seats ? String(r.seats) : '');
  const [screen, setScreen] = useState(!!r.screen);
  const save = async (active: boolean) => { if ((await act('save_meeting_room', { p_name: name, p_seats: seats ? Number(seats) : null, p_screen: screen, p_active: active })).ok) onClose(); };
  return (
    <Modal open onClose={onClose} title={isNew ? 'Add a room' : whereText({ place: 'room', room: r.name })}>
      <form className="space-y-6 text-[16px]" onSubmit={(e) => { e.preventDefault(); void save(true); }}>
        {isNew && <Field label="Its number or name">{(id) => <input id={id} autoFocus className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />}</Field>}
        <Field label="How many seats?">{(id) => <input id={id} inputMode="numeric" className="input" value={seats} onChange={(e) => setSeats(e.target.value.replace(/\D/g, '').slice(0, 3))} />}</Field>
        <label className="flex items-center gap-3 min-h-[44px]"><input type="checkbox" className="h-5 w-5" checked={screen} onChange={(e) => setScreen(e.target.checked)} /> It has a screen</label>
        <Save busy={busy} error={error} missing={name.trim() ? undefined : 'Write its number or name first.'}>Save</Save>
        {!isNew && <button type="button" disabled={busy} className="min-h-[44px] text-fg-muted hover:text-fg" onClick={() => void save(false)}>We do not use it any more</button>}
      </form>
    </Modal>
  );
}
