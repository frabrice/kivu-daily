// The rules of the daily fines check and of the papers, without the app around
// them, so they can be tested alone (tests/fineRules.test.ts).

export interface Had { id: string; from: string; to: string | null }
/** Who had the car on a day. Two people the same day: both, and the person checking chooses. */
export const whoHad = (list: Had[], day: string): string[] => !day ? [] : [...new Set(list.filter((x) => x.from <= day && (!x.to || x.to >= day)).map((x) => x.id))];

export interface NewFine { date: string; time: string; amount: string; reason: string; driver: string }
export const emptyFine = (): NewFine => ({ date: '', time: '', amount: '', reason: '', driver: '' });

/** What is still missing on one new fine, in plain words. */
export function fineMissing(f: NewFine, today: string): string {
  if (!f.date) return 'Type the date of the fine.';
  if (f.date > today) return 'The date is in the future.';
  if (!Number(f.amount)) return 'Type the amount.';
  if (!f.driver) return 'Choose who had the car.';
  return '';
}
const same = (a: { date: string; time?: string | null; amount: number | string }, b: { date: string; time?: string | null; amount: number | string }) => a.date === b.date && (a.time || '') === (b.time || '') && Number(a.amount) === Number(b.amount);

/** Why today's answer cannot be saved yet. Empty when it can. */
export function answerMissing(x: { open: { id: string; date: string; time: string | null; amount: number }[]; mode: 'none' | 'same' | 'changed' | 'cant' | ''; reason: string; shown: string; cleared: string[]; fresh: NewFine[] }, today: string): string {
  if (!x.mode) return 'Choose what the website shows.';
  if (x.mode === 'cant') return x.reason.trim().length < 3 ? 'Say why you cannot check it.' : '';
  if (x.mode !== 'changed') return '';
  for (const [i, f] of x.fresh.entries()) {
    const m = fineMissing(f, today);
    if (m) return x.fresh.length > 1 ? `Fine ${i + 1}: ${m}` : m;
    if (x.fresh.slice(0, i).some((o) => same(o, f)) || x.open.some((o) => !x.cleared.includes(o.id) && same(o, f))) return 'This fine is on the list twice: same day, time and amount.';
  }
  if (!x.fresh.length && !x.cleared.length) return 'Add the new fine, or tick the ones that are gone.';
  const list = x.open.length - x.cleared.length + x.fresh.length;
  if (x.shown === '') return 'Type how many fines the website shows now.';
  return Number(x.shown) === list ? '' : `The website shows ${x.shown} and your list has ${list}. Look again.`;
}

/** A car of 2026 or later goes for its first contrôle technique two years after it was made. Same rule as control_needed(). */
export const controlNeeded = (year: number | null, brandNew: boolean, today: string) => year === null ? !brandNew : year < 2026 || Number(today.slice(0, 4)) >= year + 2;

export type PaperState = 'not_needed' | 'missing' | 'ended' | 'soon' | 'ok';
export function paperState(c: { needed: boolean; ends: string | null; has: boolean }, today: string): PaperState {
  if (!c.needed) return 'not_needed';
  if (!c.has) return 'missing';
  if (!c.ends) return 'ok';
  const days = Math.round((Date.parse(c.ends) - Date.parse(today)) / 86400_000);
  return days < 0 ? 'ended' : days <= 30 ? 'soon' : 'ok';
}
