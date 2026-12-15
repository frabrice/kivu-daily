import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, Driver, DriverDeposit, FinanceTransaction, Vehicle, VehicleOwner } from './supabase';
import { contractPayments, shiftDay, workingCost } from './fleet';
import { todayStr } from './utils';

// The Saturday close: every week runs Sunday to Saturday and is checked and
// closed on its Saturday. See migration 20261207080000.

export type CloseArea = 'drivers' | 'owners' | string;

export interface WeekClose {
  id: string;
  area: CloseArea;
  week_start: string;
  status: 'open' | 'closed';
  checks: Record<string, { by: string | null; by_name?: string | null; at: string }>;
  summary: Record<string, unknown> | null;
  note: string | null;
  closed_by: string | null;
  closed_at: string | null;
  reopened_by: string | null;
  reopened_at: string | null;
  reopen_reason: string | null;
}

/** The Sunday that starts the week holding `day`. */
export function weekStartOf(day: string): string {
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  return shiftDay(day, -dow);
}
export const weekEndOf = (start: string) => shiftDay(start, 6);
/** The week to close now: this week from Saturday on, otherwise last week. */
export function weekToClose(today = todayStr()): string {
  const ws = weekStartOf(today);
  return new Date(`${today}T12:00:00Z`).getUTCDay() === 6 ? ws : shiftDay(ws, -7);
}
export function weekLabel(start: string): string {
  const a = new Date(`${start}T12:00:00Z`);
  const b = new Date(`${weekEndOf(start)}T12:00:00Z`);
  const d = (x: Date, m: boolean) => x.toLocaleDateString('en-GB', { day: 'numeric', month: m ? 'short' : undefined, timeZone: 'UTC' });
  return `${d(a, a.getUTCMonth() !== b.getUTCMonth())} – ${d(b, true)} ${b.getUTCFullYear()}`;
}

export function useWeekCloses(week: string) {
  return useQuery({
    queryKey: ['week-closes', week],
    queryFn: async () => {
      const { data, error } = await supabase.from('week_closes').select('*').eq('week_start', week);
      if (error) throw error;
      return (data ?? []) as WeekClose[];
    },
  });
}

export function useSaveWeekClose(week: string) {
  const qc = useQueryClient();
  return async (area: CloseArea, input: { checks?: WeekClose['checks']; note?: string | null; summary?: Record<string, unknown> | null; close?: boolean }) => {
    const { error } = await supabase.rpc('week_close_save', {
      p_area: area, p_week: week, p_checks: input.checks ?? {}, p_note: input.note ?? null, p_summary: input.summary ?? null, p_close: !!input.close,
    });
    await qc.invalidateQueries({ queryKey: ['week-closes', week] });
    if (error) throw new Error(error.message);
  };
}

export async function reopenWeek(area: CloseArea, week: string, reason: string) {
  const { error } = await supabase.rpc('week_reopen', { p_area: area, p_week: week, p_reason: reason });
  if (error) throw new Error(error.message);
}

// ------------------------------------------------------------ drivers

export interface DriverWeekRow {
  driver: Driver;
  car: string | null;
  due: number;          // what the working days of this week cost
  paid: number;         // payments dated in this week
  unconfirmed: number;  // of which not confirmed by Administration yet
  balance: number;      // at the end of the week (or today): + ahead, - owes
  payments: DriverDeposit[];
}

export function useDriverWeek(week: string) {
  return useQuery({
    queryKey: ['week-drivers', week],
    queryFn: async () => {
      const [d, dep, v] = await Promise.all([
        supabase.from('drivers').select('*, pauses:driver_pauses(start_date, end_date, approval_status, reason)'),
        supabase.from('driver_deposits').select('*'),
        supabase.from('vehicles').select('id, plate_number'),
      ]);
      if (d.error) throw d.error;
      return { drivers: (d.data ?? []) as Driver[], deposits: (dep.data ?? []) as DriverDeposit[], vehicles: (v.data ?? []) as Pick<Vehicle, 'id' | 'plate_number'>[] };
    },
  });
}

export function driverWeekRows(data: { drivers: Driver[]; deposits: DriverDeposit[]; vehicles: Pick<Vehicle, 'id' | 'plate_number'>[] }, week: string, today = todayStr()): DriverWeekRow[] {
  const we = weekEndOf(week);
  const asOf = today < we ? today : we;
  const plate = new Map(data.vehicles.map((v) => [v.id, v.plate_number]));
  const byDriver = new Map<string, DriverDeposit[]>();
  for (const x of data.deposits) (byDriver.get(x.driver_id) ?? byDriver.set(x.driver_id, []).get(x.driver_id)!).push(x);
  const rows: DriverWeekRow[] = [];
  for (const driver of data.drivers) {
    const start = driver.start_date;
    const deps = byDriver.get(driver.id) ?? [];
    const from = driver.payments_from ?? null;
    const inWeek = deps.filter((x) => x.paid_date >= week && x.paid_date <= we && (!from || x.paid_date >= from));
    const working = !!start && start <= we && !!driver.vehicle_id && ['active', 'ready', 'flagged'].includes(driver.stage);
    if (!working && inWeek.length === 0) continue;
    const begin = [week, start ?? week, from ?? week].sort().pop()!;
    const due = working && begin <= asOf ? workingCost(driver, begin, asOf) : 0;
    const paid = inWeek.reduce((s, x) => s + Number(x.amount), 0);
    const unconfirmed = inWeek.filter((x) => x.status !== 'confirmed').reduce((s, x) => s + Number(x.amount), 0);
    const paidToDate = contractPayments(driver, deps).filter((p) => p.date <= asOf).reduce((s, p) => s + p.amount, 0);
    const cost = start && start <= asOf ? workingCost(driver, start, asOf) : 0;
    rows.push({ driver, car: driver.vehicle_id ? plate.get(driver.vehicle_id) ?? null : null, due, paid, unconfirmed, balance: paidToDate - cost, payments: inWeek });
  }
  return rows.sort((a, b) => a.balance - b.balance || a.driver.full_name.localeCompare(b.driver.full_name));
}

// ------------------------------------------------------------ owners

export interface OwnerWeekRow {
  owner: VehicleOwner;
  cars: string[];
  due: number;       // weekly payouts dated in this week
  paid: number;      // of those, paid (approved or posted) + paid by hand this week
  unpaid: number;    // of those, not paid yet
  older: number;     // payouts from before this week still not paid
  oldest: string | null;
}

export function useOwnerWeek() {
  return useQuery({
    queryKey: ['week-owners'],
    queryFn: async () => {
      const [o, v, t] = await Promise.all([
        supabase.from('vehicle_owners').select('*').order('full_name'),
        supabase.from('vehicles').select('id, plate_number, owner_id, weekly_owner_payout_amount'),
        supabase.from('finance_transactions').select('id, type, amount, status, transaction_date, linked_vehicle_id, system_generated, reference, description').eq('type', 'vehicle_owner_payment'),
      ]);
      if (o.error) throw o.error;
      return { owners: (o.data ?? []) as VehicleOwner[], vehicles: (v.data ?? []) as Vehicle[], tx: (t.data ?? []) as FinanceTransaction[] };
    },
  });
}

const PAID = new Set(['approved', 'posted']);
const UNPAID = new Set(['pending', 'checked']);

export function ownerWeekRows(data: { owners: VehicleOwner[]; vehicles: Vehicle[]; tx: FinanceTransaction[] }, week: string): OwnerWeekRow[] {
  const we = weekEndOf(week);
  return data.owners.map((owner) => {
    const cars = data.vehicles.filter((v) => v.owner_id === owner.id);
    const ids = new Set(cars.map((c) => c.id));
    const mine = data.tx.filter((t) => t.linked_vehicle_id && ids.has(t.linked_vehicle_id));
    const payouts = mine.filter((t) => t.system_generated);
    const thisWeek = payouts.filter((t) => t.transaction_date >= week && t.transaction_date <= we && t.status !== 'rejected');
    const byHand = mine.filter((t) => !t.system_generated && PAID.has(t.status) && t.transaction_date >= week && t.transaction_date <= we);
    const olderUnpaid = payouts.filter((t) => t.transaction_date < week && UNPAID.has(t.status));
    return {
      owner,
      cars: cars.map((c) => c.plate_number),
      due: thisWeek.reduce((s, t) => s + Number(t.amount), 0),
      paid: thisWeek.filter((t) => PAID.has(t.status)).reduce((s, t) => s + Number(t.amount), 0) + byHand.reduce((s, t) => s + Number(t.amount), 0),
      unpaid: thisWeek.filter((t) => UNPAID.has(t.status)).reduce((s, t) => s + Number(t.amount), 0),
      older: olderUnpaid.reduce((s, t) => s + Number(t.amount), 0),
      oldest: olderUnpaid.map((t) => t.transaction_date).sort()[0] ?? null,
    };
  }).filter((r) => r.cars.length > 0 || r.due > 0 || r.older > 0)
    .sort((a, b) => b.unpaid + b.older - (a.unpaid + a.older) || a.owner.full_name.localeCompare(b.owner.full_name));
}

// ------------------------------------------------------------ departments

// Each department's Saturday checklist: what must be true before its week is closed.
export const DEPT_CHECKLISTS: Record<string, { label: string; items: { key: string; label: string }[] }> = {
  fleet: { label: 'Fleet', items: [
    { key: 'payments', label: 'Every driver payment of the week is recorded' },
    { key: 'days_off', label: 'Days off and car handovers are recorded' },
    { key: 'fines', label: 'Fines and damages of the week are recorded' },
    { key: 'followups', label: 'Drivers who owe were called and the calls logged' },
  ] },
  finance: { label: 'Finance', items: [
    { key: 'drivers', label: 'Driver reconciliation is closed' },
    { key: 'owners', label: 'Owners paid this week are recorded as paid' },
    { key: 'bank', label: 'Bank and MoMo balances match the statements' },
    { key: 'expenses', label: 'Expenses and supplier payments of the week are recorded with receipts' },
  ] },
  call_center: { label: 'Call Center', items: [
    { key: 'cases', label: 'Every case of the week is closed or handed over' },
    { key: 'shifts', label: 'Every shift was started and ended' },
    { key: 'posts', label: 'Every agent’s post of the week is registered' },
  ] },
  marketing_sales_bd: { label: 'Growth', items: [
    { key: 'campaigns', label: 'Campaign results of the week are recorded' },
    { key: 'leads', label: 'New leads and clients are in Kivu Daily' },
    { key: 'post_of_week', label: 'Post of the week is chosen' },
  ] },
  social_media: { label: 'Social media', items: [
    { key: 'posts', label: 'All posts of the week are registered' },
    { key: 'post_of_week', label: 'Post of the week is chosen' },
  ] },
  it: { label: 'IT & Product', items: [
    { key: 'issues', label: 'New issues are triaged and assigned' },
    { key: 'review', label: 'The weekly review is written' },
    { key: 'releases', label: 'What shipped this week is recorded' },
  ] },
};
