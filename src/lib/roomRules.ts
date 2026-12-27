// Where a meeting is, said the same way everywhere (MD, 27 Dec 2026).
export type Place = 'room' | 'online' | 'outside';
export interface Where { place?: Place | null; room?: string | null; place_note?: string | null }

/** "Room 204", "Online", "Room soon". Nothing for meetings made before rooms existed. */
export function whereText(o: Where): string {
  if (o.place === 'online') return 'Online';
  if (o.place === 'outside') return o.place_note?.trim() || 'Another place';
  if (o.place === 'room') { const r = o.room?.trim(); return r ? (/^\d/.test(r) ? `Room ${r}` : r.charAt(0).toUpperCase() + r.slice(1)) : 'Room soon'; }
  return '';
}
/** The room stands in front of the meeting: "Room 204 · Daily meeting". */
export const withRoom = (o: Where & { title: string }) => { const w = whereText(o); return w ? `${w} · ${o.title}` : o.title; };

export interface Slot { day: string; start: string; minutes: number; room?: string | null; id: string; title: string }
const mins = (x: { day: string; start: string }) => Date.parse(`${x.day}T${x.start.slice(0, 5)}:00Z`) / 60_000;
/** Two meetings at the same time; one that starts when the other ends is fine. */
export const overlap = (a: Slot, b: Slot) => mins(a) < mins(b) + b.minutes && mins(b) < mins(a) + a.minutes;
const same = (a?: string | null, b?: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
/** The meeting that already has this room at that time. */
export const takenBy = (room: string, m: Slot, all: Slot[]) => all.find((x) => x.id !== m.id && same(x.room, room) && overlap(x, m)) ?? null;
export const endOf = (start: string, minutes: number) => { const t = Number(start.slice(0, 2)) * 60 + Number(start.slice(3, 5)) + minutes; return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
/** Rooms big enough and free, the smallest first; a room whose size nobody wrote comes after. */
export function freeRooms<R extends { name: string; seats: number | null; screen: boolean; active: boolean }>(rooms: R[], m: Slot & { people: number; screen: boolean }, all: Slot[]): R[] {
  return rooms.filter((r) => r.active && (r.seats === null || r.seats >= m.people) && (!m.screen || r.screen || r.seats === null) && !takenBy(r.name, m, all))
    .sort((a, b) => (a.seats ?? 999) - (b.seats ?? 999) || a.name.localeCompare(b.name));
}
