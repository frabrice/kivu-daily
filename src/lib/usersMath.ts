// The sums and words of the Users page, apart from the page so they can be tested.

export type Channel = 'calls' | 'app' | 'street' | 'whatsapp';
export type Kind = 'customer' | 'staff' | 'driver' | 'owner' | 'test' | 'bad';
export type Store = 'ios' | 'android';
export interface ChannelStats { people: number; finished: number; d7: number; d30: number }
export interface UsersStats {
  since: string | null;
  all: ChannelStats & { several: number };
  channels: Partial<Record<Channel, ChannelStats>>;
  left_out: Partial<Record<Kind, number>>;
  whatsapp: ChannelStats & { booked: number; kinds: Partial<Record<Kind, number>> };
  new: { day: string; ch: Channel | 'all' | 'whatsapp_everyone'; n: number }[];
}
export interface UserRow {
  k: string; phone: string; name: string | null; kind: Kind; channels: Channel[]; first_at: string; last_at: string;
  wa_first: string | null; wa_last: string | null; questions: number; rides: number; wa_booked: number; wa_rides: number;
}
export interface DownloadCount { store: Store; day: string; total: number; note: string | null }

export const CHANNELS: Channel[] = ['calls', 'app', 'street', 'whatsapp'];
export const CHANNEL_LABEL: Record<Channel, string> = { calls: 'Call Center', app: 'Kivu Ride app', street: 'Picked up on the street', whatsapp: 'Mr. Kivu on WhatsApp' };
export const CHANNEL_NOTE: Record<Channel, string> = {
  calls: 'A ride our team booked for them, or a case', app: 'Tried to book a ride in the app. This is not downloads', street: 'A driver started the ride and typed their number', whatsapp: 'Wrote to him on 0799 526 171',
};
export const KIND_LABEL: Record<Kind, string> = { customer: 'Customer', staff: 'Staff', driver: 'Driver', owner: 'Car owner', test: 'Test number', bad: 'Wrong number' };
export const STORE_LABEL: Record<Store, string> = { ios: 'iPhone (App Store)', android: 'Android (Google Play)' };

const addDays = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** The Monday of a day's week. */
export const mondayOf = (day: string) => addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));

/** New people for each of the last `count` days or weeks, empty ones included. */
export function newPeople(rows: UsersStats['new'], ch: UsersStats['new'][number]['ch'], by: 'day' | 'week', today: string, count: number): { day: string; n: number }[] {
  const step = by === 'week' ? 7 : 1;
  const last = by === 'week' ? mondayOf(today) : today;
  const sums = new Map<string, number>();
  for (const r of rows) if (r.ch === ch) { const d = by === 'week' ? mondayOf(r.day) : r.day; sums.set(d, (sums.get(d) ?? 0) + r.n); }
  return Array.from({ length: count }, (_, i) => { const day = addDays(last, -(count - 1 - i) * step); return { day, n: sums.get(day) ?? 0 }; });
}

/** The latest count of a store, and how much it grew since the one before. */
export function latestDownloads(rows: DownloadCount[], store: Store): { total: number; day: string; grew: number | null; since: string | null } | null {
  const mine = rows.filter((r) => r.store === store).sort((a, b) => a.day.localeCompare(b.day));
  const now = mine[mine.length - 1], before = mine[mine.length - 2];
  return now ? { total: now.total, day: now.day, grew: before ? now.total - before.total : null, since: before?.day ?? null } : null;
}

/** Why a typed download count cannot be saved, or null. */
export function downloadProblem(total: string, day: string, store: Store, rows: DownloadCount[], today: string): string | null {
  if (!/^\d{1,8}$/.test(total.trim())) return 'Write the number of downloads, digits only.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return 'Choose the day the store showed this number.';
  if (day > today) return 'The day cannot be in the future.';
  const n = Number(total), others = rows.filter((r) => r.store === store && r.day !== day);
  const low = others.filter((r) => r.day < day && r.total > n).pop();
  if (low) return `On ${low.day} it was already ${low.total.toLocaleString('en-US')}. All downloads since the start can only grow: check the number.`;
  const high = others.find((r) => r.day > day && r.total < n);
  return high ? `On ${high.day} it was only ${high.total.toLocaleString('en-US')}. All downloads since the start can only grow: check the number.` : null;
}

/** 0788 123 456 for a Rwandan number, +44 7700... for a foreign one, as typed for a wrong one. */
export function showPhone(r: Pick<UserRow, 'k' | 'phone'>): string {
  if (r.k.startsWith('bad:')) return r.phone;
  return /^7\d{8}$/.test(r.k) ? `0${r.k.slice(0, 3)} ${r.k.slice(3, 6)} ${r.k.slice(6)}` : `+${r.k}`;
}

/** Search by name, or by a phone typed in any of the usual ways. */
export function finds(r: UserRow, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  if ((r.name ?? '').toLowerCase().includes(s)) return true;
  if (!/^[\d\s+()-]+$/.test(s)) return false;
  const d = s.replace(/\D/g, '');
  return d.length >= 3 && (r.k.includes(d) || r.k.includes(d.replace(/^(00)?250|^0/, '')) || r.phone.replace(/\D/g, '').includes(d));
}
