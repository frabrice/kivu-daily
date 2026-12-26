// The sums and the geometry of the Trips page, apart from the page so they
// can be tested. Everything here comes from the real trips: nothing is made up.

export interface MotionTrip {
  id: number; status: string; created_at: string | null; requested_at: string | null; accepted_at: string | null; started_at: string | null;
  pickup_lat: number | null; pickup_lng: number | null; destination_lat: number | null; destination_lng: number | null;
  actual_duration_minutes: number | null; estimated_duration_minutes: number | null;
  actual_distance_km: number | null; estimated_distance_km: number | null; total_fare: number | null; payment_method: string | null; dispatch_method: string | null;
}
export type Outcome = 'done' | 'cancelled' | 'live';
export const outcomeOf = (status: string): Outcome => (status === 'completed' ? 'done' : status === 'cancelled' ? 'cancelled' : 'live');

export const DAY = 1440;
/** Minutes since midnight in Kigali (always two hours ahead of UTC). */
export const kigaliMinute = (iso: string) => Math.floor(((Date.parse(iso) / 60000 + 120) % DAY + DAY) % DAY);
export const clock = (minute: number) => `${String(Math.floor(minute / 60) % 24).padStart(2, '0')}:${String(Math.floor(minute) % 60).padStart(2, '0')}`;

export interface Lane { id: number; outcome: Outcome; from: [number, number]; to: [number, number]; start: number; end: number; side: 1 | -1 }
/** A trip as a line on the map: [lng, lat] of both ends, and when in the day it runs. Null when it has no places. */
export function laneOf(t: MotionTrip): Lane | null {
  if (t.pickup_lat == null || t.pickup_lng == null || t.destination_lat == null || t.destination_lng == null || !t.created_at) return null;
  const at = [t.pickup_lat, t.pickup_lng, t.destination_lat, t.destination_lng].map(Number);
  // Rwanda and just around it: a wrong position would drag a line across the world.
  if (!at.every(Number.isFinite) || [at[0], at[2]].some((x) => x < -3.2 || x > -0.8) || [at[1], at[3]].some((x) => x < 28.5 || x > 31.3)) return null;
  const start = kigaliMinute(t.started_at ?? t.created_at);
  // A ride is drawn for at least 45 minutes of the day, or the eye would miss it.
  const minutes = Math.min(240, Math.max(45, Number(t.actual_duration_minutes ?? t.estimated_duration_minutes ?? 0)));
  return { id: t.id, outcome: outcomeOf(t.status), from: [at[1], at[0]], to: [at[3], at[2]], start, end: start + minutes, side: t.id % 2 ? 1 : -1 };
}

export interface P { x: number; y: number }
/** The bend of a line between two points on the screen. */
export function bend(a: P, b: P, side: 1 | -1): P {
  const dx = b.x - a.x, dy = b.y - a.y;
  return { x: (a.x + b.x) / 2 - dy * 0.2 * side, y: (a.y + b.y) / 2 + dx * 0.2 * side };
}
export function along(a: P, c: P, b: P, t: number): P {
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
}
/** Starts and arrives gently. */
export const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** Trips that began in each hour of the day. */
export function byHour(trips: MotionTrip[]): number[] {
  const h = Array<number>(24).fill(0);
  for (const t of trips) if (t.created_at) h[Math.floor(kigaliMinute(t.started_at ?? t.created_at) / 60)]++;
  return h;
}

export const dayBefore = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const dayOf = (iso: string) => new Date(Date.parse(iso) + 7200_000).toISOString().slice(0, 10);

export interface DayCount { day: string; done: number; cancelled: number; live: number; all: number }
/** Every one of the last `count` days, the empty ones too, oldest first. */
export function byDay(trips: MotionTrip[], today: string, count: number): DayCount[] {
  const days = Array.from({ length: count }, (_, i) => ({ day: dayBefore(today, count - 1 - i), done: 0, cancelled: 0, live: 0, all: 0 }));
  const at = new Map(days.map((d) => [d.day, d]));
  for (const t of trips) { const d = t.created_at ? at.get(dayOf(t.created_at)) : undefined; if (d) { d[outcomeOf(t.status)]++; d.all++; } }
  return days;
}

export type Period = 'today' | '7d' | '30d' | 'all' | `day:${string}`;
export function inPeriod(iso: string | null, p: Period, today: string): boolean {
  if (p === 'all') return true;
  if (!iso) return false;
  const day = dayOf(iso);
  if (p.startsWith('day:')) return day === p.slice(4);
  return day >= (p === 'today' ? today : dayBefore(today, p === '7d' ? 6 : 29));
}

/** The numbers of a set of trips. Fares and kilometres count finished trips only. */
export function sumUp(trips: MotionTrip[]) {
  const done = trips.filter((t) => t.status === 'completed'), cancelled = trips.filter((t) => t.status === 'cancelled').length;
  const fares = done.reduce((s, t) => s + Number(t.total_fare ?? 0), 0);
  // Only rides asked for in the app wait for a driver: the others start with one.
  const waits = trips.filter((t) => t.dispatch_method === 'app' && t.requested_at && t.accepted_at).map((t) => (Date.parse(t.accepted_at!) - Date.parse(t.requested_at!)) / 1000).filter((x) => x >= 0 && x < 7200).sort((a, b) => a - b);
  return {
    all: trips.length, done: done.length, cancelled, live: trips.length - done.length - cancelled, fares,
    km: done.reduce((s, t) => s + Number(t.actual_distance_km ?? t.estimated_distance_km ?? 0), 0),
    average: done.length ? fares / done.length : null,
    finishedShare: done.length + cancelled ? Math.round((done.length / (done.length + cancelled)) * 100) : null,
    wait: waits.length ? waits[Math.floor(waits.length / 2)] : null,
    cashShare: done.length ? Math.round((done.filter((t) => t.payment_method === 'cash').length / done.length) * 100) : null,
  };
}
