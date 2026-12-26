import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { shiftDay } from './fleet';
import { todayStr } from './utils';
import { kigaliDay } from './kigali';

// Recovery: the driver money week by week (migration 20261207120000).
// A week runs Sunday to Saturday; each driver of the week has a car, a daily
// rate and a balance carried in. Payments are spread over the days at the
// driver's rate, so every day shows paid, part paid or not paid.

export interface RecoveryWeek {
  week_start: string;
  status: 'open' | 'closed';
  opened_at: string;
  closed_at: string | null;
  note: string | null;
  summary: Record<string, unknown> | null;
  reopened_at: string | null;
  reopen_reason: string | null;
  /** Set when the week opens: what the week's cars pay for it (rate × days each works). */
  goal?: number | null;
  goal_cars?: number | null;
  /** Cars working for a company (CEVR): what the week expects from them (average of the four weeks before). */
  company_goal?: number | null;
  company_cars?: number | null;
}

/** A company with cars (CEVR): its trips of the week and what it is billed (fares less its discount). */
export interface CompanyWeek { client_id: string; client: string; discount_pct: number; cars: number; trips: number; fares: number; earned: number }

export function useCompanyWeek(week: string | null) {
  return useQuery({
    queryKey: ['recovery-company-week', week],
    enabled: !!week,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('recovery_company_week', { p_week: week });
      if (error) throw error;
      return ((data ?? []) as CompanyWeek[]).map((c) => ({ ...c, fares: Number(c.fares), earned: Number(c.earned) }));
    },
  });
}

/** What a closed week saved (and the open week works out live). */
export interface WeekSummary {
  collected?: number; owed?: number; drivers?: number; joined?: number; left?: number; owner_payouts?: number; margin?: number;
  /** The goal set at opening, the goal after days off, joins and stops, and the payments that cleared old balances. */
  goal?: number; goal_now?: number; collected_old?: number;
  /** Company cars (CEVR): expected, and billed for the week's trips. */
  company_goal?: number; company_earned?: number;
}

export interface DriverWeek {
  id: string;
  week_start: string;
  driver_id: string;
  vehicle_id: string | null;
  plate: string | null;
  daily_rate: number;
  carried: number;
  carried_promise: string | null;
  carried_note: string | null;
  joined_on: string | null;
  left_on: string | null;
  left_reason: string | null;
  closing_balance: number | null;
  /** Approved by the MD: + an extra charge, - a discount, on this week. */
  adjustment?: number;
  /** When the driver's next payment is due (confirmed with them). */
  next_payment_on?: string | null;
}

export type PayRhythm = 'daily' | 'weekly' | 'other';
export type WorkMode = 'full_time' | 'part_time' | 'not_driving';
export const PAY_RHYTHM: Record<PayRhythm, string> = { daily: 'Every day', weekly: 'Every week', other: 'Other' };
export const WORK_MODE: Record<WorkMode, string> = { full_time: 'Driving full time', part_time: 'Driving part time', not_driving: 'Not driving, pays from elsewhere' };

export interface Opening {
  id: string; driver_id: string; profile_id: string; week_start: string; vehicle_id: string | null; opened_at: string;
  owes_before: number; owes_confirmed: number; carried_before: number; carried_after: number;
  last_payment: { date: string | null; amount: number | null; days: number | null; ok: boolean; note: string | null } | null;
  next_payment_on: string | null;
  fines: { id: string; amount: number; fine_date: string; reason: string | null; answer: FineAnswer; new_amount?: number | null }[];
  new_fines: { amount: number; fine_date: string; reason: string | null }[];
  paid_now?: { amount: number; method: 'momo' | 'bank'; bank: string | null } | null;
  promise_on?: string | null;
  terminated_on?: string | null;
  terminated_reason?: string | null;
  plan?: { pays: PayRhythm; amount: number | null; works: WorkMode; note: string | null } | null;
  note: string | null;
}
export type FineAnswer = 'ok' | 'paid' | 'amount' | 'not_his';
export interface Assignment { id: string; vehicle_id: string; profile_id: string; assigned_at: string }

export interface Adjustment {
  id: string; week_start: string; driver_id: string;
  changes: { carried?: number; daily_rate?: number; adjustment?: number };
  before: { carried: number; daily_rate: number; adjustment: number };
  reason: string; status: 'pending' | 'approved' | 'rejected';
  requested_by: string | null; requested_at: string; decided_by: string | null; decided_at: string | null; decision_note: string | null;
}
export const ADJUST_FIELDS: { key: 'carried' | 'daily_rate' | 'adjustment'; label: string }[] = [
  { key: 'carried', label: 'Carried in' }, { key: 'daily_rate', label: 'Daily rate' }, { key: 'adjustment', label: 'Adjustment' },
];

export interface DayNote { driver_id: string; day: string; kind: DayKind; reason: string | null; charged: boolean }
export type DayKind = 'garage' | 'battery' | 'off' | 'sick' | 'accident' | 'police' | 'counted' | 'other' | 'no_car';
export const DAY_KINDS: { key: DayKind; label: string; charged: boolean }[] = [
  { key: 'garage', label: 'Car in the garage', charged: false },
  { key: 'battery', label: 'Battery or charging problem', charged: false },
  { key: 'off', label: 'Day off agreed', charged: false },
  { key: 'accident', label: 'Accident', charged: false },
  { key: 'police', label: 'Car held by police', charged: true },
  { key: 'sick', label: 'Driver sick', charged: true },
  { key: 'other', label: 'Other reason', charged: true },
];
export const DAY_KIND_LABEL: Record<DayKind, string> = { garage: 'Garage', battery: 'Battery', off: 'Day off', sick: 'Sick', accident: 'Accident', police: 'Police', counted: 'Paid in last sheet', other: 'Other', no_car: 'No car' };

export interface Payment { id: string; driver_id: string; amount: number; paid_date: string; payment_method: string | null; bank_name: string | null; status: string; covers: 'days' | 'balance'; created_at: string }
export interface Fine { id: string; driver_id: string; amount: number; fine_date: string; created_at: string; told_at?: string | null; cleared_on?: string | null; reason: string | null; kind: string | null; paid: number; left: number; due: string; overdue: boolean }
export interface DriverLite { id: string; full_name: string; phone: string | null; phone_alt?: string | null; stage: string; contract_status: string; vehicle_id: string | null; model: string | null; rate_history: { daily?: number }[] | null }
export interface CarLite { id: string; plate_number: string }

/** The first week in Kivu Daily: nothing is recorded before it. */
export const FIRST_RECOVERY_WEEK = '2026-11-29';
/** Last day to pay a fine: the day after the driver got it (MD, 24 Dec 2026).
 *  One found late counts from the day it was recorded. Same rule as fine_due_on(). */
export const fineDue = (f: { fine_date: string; created_at: string; told_at?: string | null }) => {
  const recorded = kigaliDay(f.told_at ?? f.created_at); // told_at: named on it later
  return shiftDay(recorded > f.fine_date ? recorded : f.fine_date, 1);
};

export const weekEnd = (w: string) => shiftDay(w, 6);
export const weekDays = (w: string) => Array.from({ length: 7 }, (_, i) => shiftDay(w, i));
/** The Sunday that starts the week holding `day`. */
export function sundayOf(day: string): string {
  return shiftDay(day, -new Date(`${day}T12:00:00Z`).getUTCDay());
}
export function weekName(w: string): string {
  const f = (d: string, m = true) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: m ? 'short' : undefined, timeZone: 'UTC' });
  return `${f(w, w.slice(5, 7) !== weekEnd(w).slice(5, 7))} – ${f(weekEnd(w))}`;
}
export const dayShort = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });
export const dayNum = (d: string) => Number(d.slice(8, 10));
export const k = (n: number) => (Math.abs(n) >= 1000 ? `${Math.round(n / 100) / 10}k`.replace('.0k', 'k') : String(Math.round(n)));
export const rateOfDriver = (d: Pick<DriverLite, 'rate_history' | 'model'>) => Number(d.rate_history?.[d.rate_history.length - 1]?.daily ?? (d.model === 'both_shifts' ? 60000 : d.model === 'one_shift' ? 30000 : 45000));

// ------------------------------------------------------------ the money of one driver's week

export type DayState = 'paid' | 'part' | 'unpaid' | 'future' | 'excused' | 'none';
export interface DayCell { day: string; state: DayState; due: number; paid: number; note: DayNote | null }
export interface WeekMoney {
  days: DayCell[];
  expected: number;        // the whole week
  expectedToDate: number;  // days before today (today can still be paid all day)
  paid: number;            // every payment of the week
  paidDays: number;        // spread over this week's days
  paidBalance: number;     // marked as clearing the balance carried in
  carriedLeft: number;     // carried in, still owed
  owesNow: number;         // carried + days up to yesterday - paid (+ owes, - ahead)
  closing: number;         // carried + whole week - paid (+ adjustment)
  adjustment: number;      // approved by Administration: + charge, - discount
  daysPaid: number;        // days fully paid
  daysDue: number;         // days charged
}

export function weekMoney(dw: DriverWeek, payments: Payment[], notes: DayNote[], today = todayStr()): WeekMoney {
  const days = weekDays(dw.week_start);
  const rate = Number(dw.daily_rate);
  const paid = payments.reduce((s, p) => s + Number(p.amount), 0);
  const paidBalance = payments.filter((p) => p.covers === 'balance').reduce((s, p) => s + Number(p.amount), 0);
  const carried = Number(dw.carried);
  const adjustment = Number(dw.adjustment ?? 0);
  // Balance payments clear what was carried in; anything over pays days. A credit carried in pays days too.
  let pool = paid - paidBalance + Math.max(paidBalance - Math.max(carried, 0), 0) + Math.max(-carried, 0);
  const carriedLeft = Math.max(Math.max(carried, 0) - paidBalance, 0);
  const paidDays = pool;
  const cells: DayCell[] = [];
  let expected = 0, expectedToDate = 0, daysPaid = 0, daysDue = 0;
  for (const day of days) {
    const note = notes.find((n) => n.day === day) ?? null;
    const active = (!dw.joined_on || day >= dw.joined_on) && (!dw.left_on || day <= dw.left_on);
    if (!active) { cells.push({ day, state: 'none', due: 0, paid: 0, note }); continue; }
    // Counted in the last sheet: already paid for there, shown as paid here.
    if (note?.kind === 'counted') { cells.push({ day, state: 'paid', due: 0, paid: 0, note }); daysPaid++; continue; }
    if (note && !note.charged) { cells.push({ day, state: 'excused', due: 0, paid: 0, note }); continue; }
    expected += rate; daysDue++;
    // What a driver owes counts the days before today: today can be paid until it ends.
    if (day < today) expectedToDate += rate;
    const got = Math.min(pool, rate);
    pool -= got;
    if (got >= rate && rate > 0) daysPaid++;
    cells.push({ day, due: rate, paid: got, note, state: got >= rate ? 'paid' : got > 0 ? 'part' : day >= today ? 'future' : 'unpaid' });
  }
  return {
    days: cells, expected, expectedToDate, paid, paidDays, paidBalance, carriedLeft,
    owesNow: carried + expectedToDate - paid + adjustment, closing: carried + expected - paid + adjustment, daysPaid, daysDue, adjustment,
  };
}

// ------------------------------------------------------------ loading

export function useRecoveryWeeks() {
  return useQuery({
    queryKey: ['recovery-weeks'],
    queryFn: async () => {
      const { data, error } = await supabase.from('recovery_weeks').select('*').order('week_start', { ascending: false });
      if (error) throw error;
      return (data ?? []) as RecoveryWeek[];
    },
  });
}

export interface RecoveryData {
  rows: DriverWeek[];
  drivers: Map<string, DriverLite>;
  cars: CarLite[];
  payments: Payment[];
  notes: DayNote[];
  fines: Fine[];
  ownerPayouts: number;
  adjustments: Adjustment[];
  people: Map<string, string>;
}

export function useRecoveryWeek(week: string | null) {
  return useQuery({
    queryKey: ['recovery-week', week],
    enabled: !!week,
    queryFn: async (): Promise<RecoveryData> => {
      const we = weekEnd(week!);
      // Days without a car are not charged: mark them first (open weeks, Recovery only; ignored otherwise).
      await supabase.rpc('recovery_sync_no_car_days', { p_week: week! }).then(() => undefined, () => undefined);
      const [rows, drivers, cars, pays, notes, fines, finePays, owners, adjs, people] = await Promise.all([
        supabase.from('recovery_driver_weeks').select('*').eq('week_start', week!),
        supabase.from('drivers').select('id, full_name, phone, phone_alt, stage, contract_status, vehicle_id, model, rate_history'),
        supabase.from('vehicles').select('id, plate_number').order('plate_number'),
        supabase.from('driver_deposits').select('id, driver_id, amount, paid_date, payment_method, bank_name, status, covers, created_at').gte('paid_date', week!).lte('paid_date', we),
        supabase.from('recovery_day_notes').select('driver_id, day, kind, reason, charged').gte('day', week!).lte('day', we),
        supabase.from('driver_fines').select('id, driver_id, amount, fine_date, created_at, told_at, cleared_on, reason, kind').not('driver_id', 'is', null),
        supabase.from('driver_fine_payments').select('fine_id, amount'),
        supabase.from('finance_transactions').select('amount, status').eq('type', 'vehicle_owner_payment').eq('system_generated', true).gte('transaction_date', week!).lte('transaction_date', we),
        supabase.from('recovery_adjustments').select('*').eq('week_start', week!).order('requested_at', { ascending: false }),
        supabase.from('profiles').select('id, full_name'),
      ]);
      if (rows.error) throw rows.error;
      const paidOf = new Map<string, number>();
      for (const p of (finePays.data ?? []) as { fine_id: string; amount: number }[]) paidOf.set(p.fine_id, (paidOf.get(p.fine_id) ?? 0) + Number(p.amount));
      const today = todayStr();
      const allFines: Fine[] = ((fines.data ?? []) as Omit<Fine, 'paid' | 'left' | 'due' | 'overdue'>[]).map((f) => {
        const paid = paidOf.get(f.id) ?? 0;
        const left = Math.max(Number(f.amount) - paid, 0);
        const due = fineDue(f);
        return { ...f, amount: Number(f.amount), paid, left, due, overdue: left > 0 && today > due && !f.cleared_on };
      });
      return {
        rows: (rows.data ?? []) as DriverWeek[],
        drivers: new Map(((drivers.data ?? []) as DriverLite[]).map((d) => [d.id, d])),
        cars: (cars.data ?? []) as CarLite[],
        payments: ((pays.data ?? []) as Payment[]).map((p) => ({ ...p, covers: p.covers ?? 'days' })),
        notes: (notes.data ?? []) as DayNote[],
        fines: allFines.filter((f) => f.left > 0 || (f.fine_date >= week! && f.fine_date <= we)),
        adjustments: (adjs.data ?? []) as Adjustment[],
        people: new Map(((people.data ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name])),
        ownerPayouts: ((owners.data ?? []) as { amount: number; status: string }[]).filter((t) => t.status !== 'rejected').reduce((s, t) => s + Number(t.amount), 0),
      };
    },
  });
}

/**
 * What each driver owes right now, from this week's sheet: the balance
 * carried in plus every day before today, less what they paid. Today is
 * left out: it can still be paid until it ends.
 */
export function useOwedNow(enabled = true) {
  const week = sundayOf(todayStr());
  const q = useRecoveryWeek(enabled ? week : null);
  // The week's days too (paid, part, unpaid, excused, still to come) and what was paid, for the Cars page.
  const owed = new Map<string, { owes: number; through: string; rate: number; days: DayCell[]; paid: number; daysPaid: number; daysDue: number }>();
  if (q.data) for (const l of weekLines(q.data)) owed.set(l.dw.driver_id, {
    owes: l.money.owesNow, through: shiftDay(todayStr(), -1), rate: Number(l.dw.daily_rate),
    days: l.money.days, paid: l.money.paid, daysPaid: l.money.daysPaid, daysDue: l.money.days.filter((c) => c.day < todayStr() && c.due > 0).length,
  });
  return { owed, loading: enabled && q.isLoading, hasWeek: !!q.data?.rows.length };
}

/** Every driver's week, worked out. */
export function weekLines(data: RecoveryData, today = todayStr()) {
  return data.rows.map((dw) => {
    const driver = data.drivers.get(dw.driver_id);
    const pays = data.payments.filter((p) => p.driver_id === dw.driver_id).sort((a, b) => a.paid_date.localeCompare(b.paid_date) || a.created_at.localeCompare(b.created_at));
    const notes = data.notes.filter((n) => n.driver_id === dw.driver_id);
    const fines = data.fines.filter((f) => f.driver_id === dw.driver_id && f.left > 0);
    const adjustments = data.adjustments.filter((a) => a.driver_id === dw.driver_id);
    return { dw, driver, name: driver?.full_name ?? 'Driver', pays, notes, fines, adjustments, pending: adjustments.find((a) => a.status === 'pending') ?? null, money: weekMoney(dw, pays, notes, today) };
  }).sort((a, b) => b.money.owesNow - a.money.owesNow || a.name.localeCompare(b.name));
}
export type WeekLine = ReturnType<typeof weekLines>[number];

// ------------------------------------------------------------ the first week (from the sheet)

// "WEEKLY UPDATES VERSEMENT KIVU RIDE" - week 30 Nov to 6 Dec 2026, column
// "Actual closing balance": what each driver still owed when the sheet
// closed. The sheet counted Sunday 6 Dec in that week, so in Kivu Daily's
// first week (6 to 12 Dec) Sunday 6 is marked "In last sheet" and not
// charged again.
export const FIRST_WEEK = '2026-12-06';
export const SHEET_BALANCES: { name: string; plate: string; rate: number; owes: number }[] = [
  { name: 'Nambajimana Eric', plate: 'RAK 416 Q', rate: 45000, owes: 275000 },
  { name: 'Dominic Supervisor', plate: 'RAK 239 L', rate: 45000, owes: 100000 },
  { name: 'Twizeyimana Peter', plate: 'RAQ 417 Q', rate: 45000, owes: 95000 },
  { name: 'Mupenzi Felix', plate: 'RAD 413 L', rate: 45000, owes: 135000 },
  { name: 'Biza Abdoul Karim', plate: 'RAK 679 J', rate: 45000, owes: 315000 },
  { name: 'Niyonkuru Fabrice', plate: 'RAK 342 M', rate: 45000, owes: 180000 },
  { name: 'Ngirimana Asiel', plate: 'RAK 676 J', rate: 45000, owes: 45000 },
  { name: 'Freddy Kanyabutembo', plate: 'RAK 219 K', rate: 50000, owes: 350000 },
  { name: 'Pascal Irasubiza', plate: 'RAF 936 C', rate: 60000, owes: 60000 },
  { name: 'Masengesho Bruce', plate: 'RAK 238 L', rate: 45000, owes: 185000 },
  { name: 'Niyomugabo Jean Damour', plate: 'RAK 066 P', rate: 45000, owes: 235000 },
  { name: 'Elie Dusabe', plate: 'RAK 679 J', rate: 45000, owes: 180000 },
  { name: 'Irutingabo Divin Doit', plate: 'RAG260T', rate: 45000, owes: 0 },
  { name: 'Ntwari Bruno', plate: 'RAC 407 I', rate: 45000, owes: 0 },
  { name: 'Habimana Joseph', plate: 'RAK 678 J', rate: 45000, owes: 225000 },
  { name: 'Kevin Mugisha', plate: 'RAK 879 E', rate: 45000, owes: 90000 },
  { name: 'Hakizimana Essau', plate: 'RAK 139 I', rate: 45000, owes: -180000 },
  { name: 'Niyitegeka Jacques', plate: '', rate: 45000, owes: 20000 },
  { name: 'Uwimpanye Aline', plate: 'RAG260T', rate: 45000, owes: 90000 },
];

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z ]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !['supervisor'].includes(w));
/** The app's driver for a sheet name: two name words in common, or one rare word. */
export function matchDriver(name: string, drivers: DriverLite[]): DriverLite | null {
  const words = norm(name);
  let best: DriverLite | null = null, score = 0;
  for (const d of drivers) {
    const dw = norm(d.full_name);
    const common = words.filter((w) => dw.includes(w) || dw.some((x) => x.length > 4 && w.length > 4 && (x.startsWith(w.slice(0, 5)) || w.startsWith(x.slice(0, 5))))).length;
    if (common > score) { score = common; best = d; }
  }
  return score >= 2 || (score === 1 && words.length === 1) ? best : score === 1 ? best : null;
}
