// Internal transport, the part that needs no server: which ride matters now,
// what can be pressed, and how times and phone numbers read.

export interface RideTimes { way: 'in' | 'out'; change: string; at: string; alone: boolean; picked_at: string | null; arrived_at: string | null; home_at: string | null; no_moto_at: string | null }
export type Press = 'picked' | 'arrived' | 'home' | 'no_moto';
const MIN = 60_000;
const t = (x: string) => Date.parse(x);

/** The one ride to show on top of every page: an hour before the pickup, until it is over. */
export function rideNow<R extends RideTimes>(rides: R[], now: number): R | null {
  return rides.find((r) => !r.alone && (r.way === 'in' ? !r.arrived_at && now >= t(r.at) - 60 * MIN && now < t(r.change) + 60 * MIN : !r.home_at && now >= t(r.at) - 30 * MIN && now < t(r.at) + 6 * 60 * MIN)) ?? null;
}
/** What the agent can press now, the most likely one first. */
export function presses(r: RideTimes, now: number): Press[] {
  if (r.alone) return [];
  const out: Press[] = [];
  if (r.way === 'in') {
    if (r.arrived_at) return [];
    if (!r.picked_at && now >= t(r.at) - 45 * MIN) out.push('picked');
    if (r.picked_at || r.no_moto_at) out.push('arrived');
  } else {
    if (r.home_at) return [];
    if (!r.picked_at && now >= t(r.at) - 30 * MIN && now < t(r.at) + 20 * MIN) out.push('picked');
    if (r.picked_at || now >= t(r.at) + 10 * MIN) out.push('home');
  }
  if (!r.picked_at && !r.no_moto_at && now >= t(r.at) + 10 * MIN && now <= t(r.change) + 60 * MIN) out.push('no_moto');
  return out;
}

export type RideState = 'alone' | 'none' | 'planned' | 'soon' | 'late' | 'no_moto' | 'on_way' | 'at_work' | 'home' | 'over';
/** How one ride stands, for the person in charge. */
export function rideState(r: RideTimes & { rider_id: string | null; car: boolean }, now: number): RideState {
  if (r.alone) return 'alone';
  if (r.arrived_at) return 'at_work';
  if (r.home_at) return 'home';
  if (r.picked_at) return 'on_way';
  if (r.no_moto_at) return 'no_moto';
  if (!r.rider_id && !r.car) return 'none';
  if (now > t(r.change) + 60 * MIN) return 'over';
  if (now > t(r.at) + 10 * MIN) return 'late';
  return now > t(r.at) - 45 * MIN ? 'soon' : 'planned';
}

/** A pickup that fits the time the person really needs; null when it already does. */
export const betterTravel = (planned: number, real: number | null) => (real !== null && Math.abs(real - planned) >= 5 ? Math.min(120, Math.max(5, Math.ceil(real / 5) * 5)) : null);

/** 250788123456 reads 0788 123 456. */
export function phoneText(p: string | null | undefined): string {
  const d = (p ?? '').replace(/\D/g, '').replace(/^250/, '0');
  return d.length === 10 ? `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7)}` : p ?? '';
}
export const phoneGood = (p: string) => /^(?:\+?250|0)?7[2389]\d{7}$/.test(p.replace(/[\s-]/g, ''));

/** Is the car free for this time? Gives the first ride in the way. */
export const inTheWay = <B extends { start: string; end: string }>(busy: B[], from: number, to: number): B | null => busy.find((b) => t(b.start) < to && t(b.end) > from) ?? null;
export const howLong = (m: number) => (m < 60 ? `${m} minutes` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : m >= 1440 && m % 1440 === 0 ? `${m / 1440} day${m === 1440 ? '' : 's'}` : `${m / 60} hour${m === 60 ? '' : 's'}`);
