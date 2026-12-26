// Small rules of the messages, without the network, so they can be tested.

const GSM = /^[A-Za-z0-9 \n\r@£$¥èéùìòÇØøÅå_ÆæßÉ!"#%&'()*+,./:;<=>?¡ÄÖÑÜ§¿äöñüà-]*$/;
/** How many SMS one text costs. The same count as sms_parts in the database. */
export function smsParts(t: string): number {
  const n = [...t].length;
  return GSM.test(t) ? (n <= 160 ? 1 : Math.ceil(n / 153)) : n <= 70 ? 1 : Math.ceil(n / 67);
}
/** The words to fill in, in the order they come: "{road} is closed" gives road. */
export const blanks = (...texts: (string | null | undefined)[]): string[] => [...new Set(texts.flatMap((t) => [...(t ?? '').matchAll(/\{([^{}]+)\}/g)].map((m) => m[1])))];
export const fill = (t: string, v: Record<string, string>) => t.replace(/\{([^{}]+)\}/g, (all, k: string) => v[k]?.trim() || all);

export type Wait = 'late' | 'soon' | 'ok' | 'dept';
/** Where a question stands. Time a department needs is not our lateness. */
export function waitOf(a: { due_at: string; with_key: string | null; with_replied_at: string | null }, now: number): Wait {
  if (a.with_key && !a.with_replied_at) return 'dept';
  const left = Date.parse(a.due_at) - now;
  return left < 0 ? 'late' : left < 2 * 3600_000 ? 'soon' : 'ok';
}
export function ago(iso: string, now: number): string {
  const m = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000)), h = Math.floor(m / 60), d = Math.floor(h / 24);
  const p = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  return m < 1 ? 'just now' : m < 60 ? p(m, 'minute') : h < 24 ? p(h, 'hour') : p(d, 'day');
}
/** Order of the waiting list: danger first, then what is due first; the ones with a department last. */
export function sortAsks<T extends { urgent: string | null; due_at: string; with_key: string | null; with_replied_at: string | null }>(l: T[], now: number): T[] {
  const rank = (a: T) => (a.urgent === 'danger' || a.urgent === 'press' ? 0 : waitOf(a, now) === 'dept' ? 2 : 1);
  return [...l].sort((a, b) => rank(a) - rank(b) || a.due_at.localeCompare(b.due_at));
}
/** Is this moment allowed for a message? Between 06:00 and 20:00 in Kigali. */
export const sendHour = (hhmm: string) => hhmm >= '06:00' && hhmm < '20:00';
