// The rules for unpaid days, owners' days and weekly checks, with nothing
// else in this file so they can be tested alone (tests/fleetRules.test.ts).

const add = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const dow = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** The owner's own weekday, on or after the day the payment is due; never before today. */
export function dayOfOwner(due: string, payDay: string | null, today: string): string {
  let d = due;
  const want = payDay ? WEEKDAYS.indexOf(payDay.toLowerCase()) : -1;
  if (want >= 0) while (dow(d) !== want) d = add(d, 1);
  return d < today ? today : d;
}

/** How many cars to check today so every car is seen by Saturday. */
export function shareOfToday(left: number, doneToday: number, today: string): number {
  return Math.max(0, Math.ceil((left + doneToday) / (7 - dow(today))) - doneToday);
}

export type Step = 'ok' | 'part' | 'plan' | 'call' | 'meet' | 'stop' | 'stopped' | 'change';
export interface Unpaid {
  owes: number; rate: number; missedYesterday: boolean;
  agreedDay: string | null;                       // the next payment day agreed with them
  promise: 'pending' | 'kept' | 'broken' | null;  // their last promise
  takenOn: string | null; paidSince: boolean;     // the car was taken back, and whether they paid after
}
/**
 * One missed day: a call. Two days or a broken promise: meet, with a written plan.
 * Three days, or the plan broken: the car stops. Two days stopped and nothing paid: another driver.
 */
export function step(u: Unpaid, today: string): Step {
  if (u.takenOn) return !u.paidSince && add(u.takenOn, 2) <= today ? 'change' : 'stopped';
  if (u.owes <= 0) return 'ok';
  if (u.promise === 'pending' || (u.agreedDay && u.agreedDay >= today)) return 'plan';
  const days = u.rate > 0 ? u.owes / u.rate : 3;
  if (days >= 3 || (days >= 2 && u.promise === 'broken')) return 'stop';
  if (days >= 2 || u.promise === 'broken') return 'meet';
  return u.missedYesterday ? 'call' : 'part';
}
export const STEP: Record<Step, string> = {
  ok: 'Paid up', part: 'Owes part of a day', plan: 'Has a date to pay', call: 'Missed yesterday: call', meet: 'Meet, and write a plan', stop: 'Three days: stop the car', stopped: 'Car stopped', change: 'Give the car to another driver',
};
