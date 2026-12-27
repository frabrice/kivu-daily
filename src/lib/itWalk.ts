import type { ItDesk } from './itDesk';

// Mr. Kivu's walk on the hills: one hill for each day of work, and what he says
// in Pidgin. No screen parts here, so it can be tested.

export interface Hill { d: string; n: number; x: number; y: number }

/** Hills from the saves of each day: a big day is a high hill, an empty day is flat ground. */
export function hills(days: { d: string; n: number }[], w: number, base: number, high: number): Hill[] {
  const max = Math.max(1, ...days.map((x) => x.n)), pad = Math.min(56, w * 0.07);
  return days.map((x, i) => ({ ...x, x: days.length < 2 ? w / 2 : pad + (i * (w - 2 * pad)) / (days.length - 1), y: base - Math.sqrt(x.n / max) * high }));
}

/** The ground under any place on the way (smooth between two days). */
export function ground(h: Hill[], x: number, base: number): number {
  if (!h.length) return base;
  if (x <= h[0].x) return h[0].y;
  const last = h[h.length - 1];
  if (x >= last.x) return last.y;
  const i = h.findIndex((p) => p.x > x), a = h[i - 1], b = h[i], t = (x - a.x) / (b.x - a.x), s = t * t * (3 - 2 * t);
  return a.y + (b.y - a.y) * s;
}

export function ridge(h: Hill[], w: number, base: number, squash = 1, down = 0): string {
  const pts: string[] = [];
  for (let x = 0; x <= w; x += 4) pts.push(`${x},${(base - (base - ground(h, x, base)) * squash + down).toFixed(1)}`);
  return `M${pts.join('L')}`;
}

const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** What he says on top of one day. */
export function hillLine(h: { d: string; n: number }, today: string): string {
  const when = h.d === today ? 'Today' : day(h.d);
  if (h.n >= 60) return `${when}: ${h.n} saves! Omo, you no sleep?`;
  if (h.n >= 20) return `${when}: ${h.n} saves. You try well well!`;
  if (h.n >= 1) return `${when}: ${plural(h.n, 'save')}. Small small, e dey add up.`;
  return h.d === today ? 'Today never start. No rush, tea first.' : `${when}: nothing. Even me sef dey rest.`;
}

export function waitingCount(d: ItDesk, problems: number): number { return d.requests.length + d.refunds.length + d.cases.length + problems; }

/** The big line. */
export function headline(d: ItDesk, problems: number): string {
  if (d.app?.down) return 'Wahala! App no dey answer.';
  const n = waitingCount(d, problems);
  return n === 0 ? 'Nobody dey wait for you. Code in peace.' : n === 1 ? 'One person dey wait for you.' : `${n} people dey wait for you.`;
}

/** What he says while he walks, the most useful first. */
export function chatter(d: ItDesk, problems: number, hour: number): string[] {
  const l: string[] = [], n = waitingCount(d, problems), open = d.first.filter((f) => f.state === 'open');
  if (d.app?.down) l.push('Drop everything. App no dey answer!');
  l.push(hour < 5 ? 'You still dey here? Go sleep, abeg.' : hour < 12 ? 'Good morning o! Coffee first, code second.' : hour < 18 ? 'How body? You don chop?' : 'Evening don reach. Push am, then rest.');
  if (d.requests[0]) l.push(`${d.requests[0].who ?? 'Somebody'} ask you something. Abeg, answer am.`);
  else if (n) l.push(`${n === 1 ? 'Somebody' : `${n} people`} dey wait. Scroll down small.`);
  if (open[0]) l.push(`First thing first: ${open[0].title}.`);
  const back = d.said.find((x) => x.kind === 'stuck' && x.reply);
  if (back) l.push(`Administration don reply you: ${back.reply}`);
  if (!d.app?.down) l.push('App dey answer. No wahala.');
  if (d.trips.asked) l.push(`${plural(d.trips.asked, 'trip')} today, ${d.trips.done} don finish. Na your code carry them.`);
  if (d.total) l.push(`${d.total.toLocaleString('en-US')} saves since October. Who be like you?`);
  l.push('Press any hill. I go waka reach there.');
  return l;
}

/** "feat(kids): show the school" becomes "Show the school", with its part. */
export function saveText(m: string): { part: string | null; text: string } {
  const x = m.match(/^[a-z]+(?:\(([^)]+)\))?!?:\s*(.+)$/i);
  const t = x ? x[2] : m;
  return { part: x?.[1]?.toLowerCase() ?? null, text: t.charAt(0).toUpperCase() + t.slice(1) };
}
export const PART: Record<string, string> = { mobile: 'The app', web: 'Admin website', backend: 'Server', kids: 'Kivu Kids', places: 'Schools', trips: 'Trips', auth: 'Sign-in', driver: 'Drivers', drivers: 'Drivers', explore: 'Explore', prestige: 'Prestige', payments: 'Payments', wallet: 'Wallet', dispatch: 'Finding drivers', 'fair-offer': 'Fair offers', security: 'Security', db: 'Database', osrm: 'Maps', notifications: 'Notifications', other: 'Other work' };
export const partName = (a: string | null) => (a ? PART[a] ?? a.charAt(0).toUpperCase() + a.slice(1) : 'Other work');
