import { useCallback } from 'react';
import {
  supabase, FinanceAccount, FinanceTransaction, FinanceTransactionType, FinanceDirection,
  FinanceReconciliation, FinanceAdjustment, PayrollRun, PayrollEmployee, PayrollSettings, Driver, DriverDeposit, Vehicle, VehicleOwner, Profile, Document as Doc,
} from './supabase';
import { fetchAll } from './fetchAll';
import { todayStr } from './utils';
import { createFeed, useFeed } from './feed';
import { linkTransactions } from './financeLinks';

// Every dedicated Finance page (Revenue, Fleet Collections, Vehicle-Owner
// Payments, Payroll, Suppliers, Transfers, Expense Claims, Accounts,
// Reconciliation, Dashboard) reads from this one shared load - the SOP's
// bank accounts and transaction ledger are one underlying model, just
// presented as separate pages instead of tabs sharing one screen.
// The schedule syncs count what exists and add what is missing, so two runs
// at the same moment could add the same week twice. Every page in this tab
// shares one run at a time (a page that embeds another both load the books).
let syncing: Promise<void> | null = null;
function syncSchedules(): Promise<void> {
  syncing ??= (async () => {
    try { await supabase.rpc('sync_vehicle_obligations'); } catch { /* ignore */ }
    // Driver payroll (150,000/month per driver, counted from their own
    // start date) is generated the same schedule-driven way.
    try { await supabase.rpc('sync_driver_payroll'); } catch { /* ignore */ }
  })().finally(() => { setTimeout(() => { syncing = null; }, 10_000); });
  return syncing;
}

// One copy of the books for all Finance pages: moving from one page to the
// next shows them at once, and reads them again behind the scenes.
interface Books {
  accounts: FinanceAccount[]; transactions: FinanceTransaction[]; reconciliations: FinanceReconciliation[];
  payrollRuns: PayrollRun[]; payrollEmployees: PayrollEmployee[]; payrollSettings: PayrollSettings | null;
  drivers: Driver[]; deposits: DriverDeposit[]; vehicles: Vehicle[]; owners: VehicleOwner[]; employees: Profile[];
  documents: Doc[]; adjustments: FinanceAdjustment[];
}
const EMPTY_BOOKS: Books = {
  accounts: [], transactions: [], reconciliations: [], payrollRuns: [], payrollEmployees: [], payrollSettings: null,
  drivers: [], deposits: [], vehicles: [], owners: [], employees: [], documents: [], adjustments: [],
};

async function loadBooks(prev: Books | null): Promise<Books> {
  // Weekly margin, owner payouts and monthly management fees are schedule-
  // driven off each vehicle's operation_start_date, not tied to any single
  // driver deposit - this brings the ledger current every time Finance
  // opens the app, without needing a cron job. Awaited first so freshly
  // generated rows show up in the same load.
  await syncSchedules();

  const all = await Promise.all([
    supabase.from('finance_accounts').select('*').order('key'),
    fetchAll<FinanceTransaction>(() => supabase.from('finance_transactions').select('*')
      .order('transaction_date', { ascending: false })
      .order('created_at', { ascending: false }).order('id')),
    supabase.from('finance_reconciliations').select('*, account:finance_accounts(*), reconciler:profiles(*)').order('period', { ascending: false }),
    supabase.from('payroll_runs').select('*, lines:payroll_lines(*, employee:payroll_employees(*))').order('period', { ascending: false }),
    supabase.from('payroll_employees').select('*').order('full_name'),
    supabase.from('payroll_settings').select('*').eq('id', true).maybeSingle(),
    supabase.from('drivers').select('*, vehicle:vehicles!drivers_vehicle_id_fkey(*), pauses:driver_pauses(*)'),
    fetchAll<DriverDeposit>(() => supabase.from('driver_deposits').select('*').order('id')),
    supabase.from('vehicles').select('*, owner:vehicle_owners(*)'),
    supabase.from('vehicle_owners').select('*').order('full_name'),
    supabase.from('profiles').select('*').order('full_name'),
    supabase.from('documents').select('*').order('created_at', { ascending: false }),
    supabase.from('finance_adjustments').select('*').order('created_at', { ascending: false }),
  ]);
  // Never replace good figures with half a set because the connection dropped.
  const bad = all.find((r) => r.error);
  if (bad && prev) throw new Error(bad.error!.message);
  const [acc, tx, rec, pr, pe, ps, d, dep, v, own, emp, docs, adj] = all;

  const accounts = (acc.data as FinanceAccount[]) ?? [], drivers = (d.data as Driver[]) ?? [], vehicles = (v.data as Vehicle[]) ?? [];
  const people = (emp.data as Profile[]) ?? [], documents = (docs.data as Doc[]) ?? [];
  return {
    accounts, drivers, vehicles, documents,
    transactions: linkTransactions((tx.data as FinanceTransaction[]) ?? [], { accounts, vehicles, drivers, people, documents }),
    reconciliations: (rec.data as FinanceReconciliation[]) ?? [],
    payrollRuns: (pr.data as PayrollRun[]) ?? [],
    payrollEmployees: (pe.data as PayrollEmployee[]) ?? [],
    payrollSettings: (ps.data as PayrollSettings | null) ?? null,
    deposits: (dep.data as DriverDeposit[]) ?? [],
    owners: (own.data as VehicleOwner[]) ?? [],
    employees: people.filter((x) => x.is_active),
    adjustments: (adj.data as FinanceAdjustment[]) ?? [],
  };
}

const books = createFeed<Books>({
  name: 'finance', load: loadBooks, fresh: 5 * 60_000,
  live: ['finance_transactions', 'finance_reconciliations', 'payroll_runs', 'payroll_lines', 'payroll_employees', 'payroll_settings',
    'vehicle_owners', 'driver_deposits', 'finance_adjustments'],
});

export function useFinanceData() {
  const snap = useFeed(books);
  const {
    accounts, transactions, reconciliations, payrollRuns, payrollEmployees, payrollSettings,
    drivers, deposits, vehicles, owners, employees, documents, adjustments,
  } = snap ?? EMPTY_BOOKS;
  const loading = !snap;
  const load = books.reload;

  const accountBalance = useCallback(
    (accountId: string) => {
      const acc = accounts.find((a) => a.id === accountId);
      if (!acc) return 0;
      let bal = Number(acc.opening_balance);
      for (const t of transactions) {
        if (t.account_id !== accountId || !movedMoney(t)) continue;
        bal += t.direction === 'in' ? t.amount : -t.amount;
      }
      return bal;
    },
    [accounts, transactions]
  );

  const balances: Record<string, number> = {};
  for (const a of accounts) balances[a.key] = accountBalance(a.id);

  return {
    accounts, transactions, reconciliations, payrollRuns, payrollEmployees, payrollSettings,
    drivers, deposits, vehicles, owners, employees, documents, adjustments,
    loading, reload: load, accountBalance, balances,
  };
}

// A row is in an account's balance once the money really moved: money out
// once approved or paid, money in once received (checked or later). Pending
// and rejected rows don't change a balance (MD, 31 Oct 2026: balances must
// match the bank statement, so they can be adjusted to it).
export const movedMoney = (t: Pick<FinanceTransaction, 'direction' | 'status'>) =>
  t.status === 'approved' || t.status === 'posted' || (t.direction === 'in' && t.status === 'checked');

export const TYPE_META: Record<FinanceTransactionType, { label: string; defaultDirection: FinanceDirection }> = {
  revenue: { label: 'Revenue', defaultDirection: 'in' },
  fleet_collection: { label: 'Fleet Collection', defaultDirection: 'in' },
  vehicle_owner_payment: { label: 'Vehicle-Owner Payment', defaultDirection: 'out' },
  payroll: { label: 'Payroll', defaultDirection: 'out' },
  supplier_payment: { label: 'Supplier Payment', defaultDirection: 'out' },
  transfer: { label: 'Inter-Bank Transfer', defaultDirection: 'out' },
  expense_claim: { label: 'Expense Claim', defaultDirection: 'out' },
  other: { label: 'Other', defaultDirection: 'out' },
  onboarding_fee: { label: 'Onboarding Fee', defaultDirection: 'in' },
  management_margin: { label: 'Management Margin', defaultDirection: 'in' },
  driver_payroll: { label: 'Driver Payroll', defaultDirection: 'out' },
  app_commission: { label: 'App Commissions', defaultDirection: 'in' },
  adjustment: { label: 'Adjustment', defaultDirection: 'in' },
};

export const ADJ_TARGET: Record<FinanceAdjustment['target'], string> = { account: 'Bank balance', owner: 'Owed to owner', driver: 'Driver owes' };

// What Kivu owes an owner now (same sum as owner_owed() in the database):
// weekly payouts not paid yet + adjustments - owner payments logged by hand.
export function ownerOwed(ownerId: string, vehicles: Vehicle[], transactions: FinanceTransaction[], adjustments: FinanceAdjustment[]) {
  const cars = new Set(vehicles.filter((v) => v.owner_id === ownerId).map((v) => v.id));
  let unpaid = 0, byHand = 0;
  for (const t of transactions) {
    if (t.type !== 'vehicle_owner_payment' || !t.linked_vehicle_id || !cars.has(t.linked_vehicle_id)) continue;
    if (t.system_generated && (t.status === 'pending' || t.status === 'checked')) unpaid += Number(t.amount);
    if (!t.system_generated && (t.status === 'approved' || t.status === 'posted')) byHand += Number(t.amount);
  }
  const adjusted = adjustments.filter((a) => a.target === 'owner' && a.owner_id === ownerId).reduce((s, a) => s + Number(a.change), 0);
  return { owed: unpaid + adjusted - byHand, unpaid, adjusted, byHand };
}

// What actually counts as Kivu's own income for a "revenue" figure -
// fleet_collection is deliberately excluded even though it's cash 'in':
// most of it (240k of the 360k/week collected per managed car) is money
// that passes straight through to the vehicle owner, not Kivu's to keep.
// Only the margin on that spread, the flat monthly/onboarding fees, and
// whatever Finance logs directly as 'revenue' (trip commissions etc.)
// are genuine income.
export const KIVU_REVENUE_TYPES: FinanceTransactionType[] = ['revenue', 'management_margin', 'onboarding_fee', 'app_commission'];

export const STATUS_META = {
  pending: { label: 'Pending', color: '#9ca3af' },
  checked: { label: 'Checked', color: '#f97316' },
  approved: { label: 'Approved', color: '#2F8C86' },
  posted: { label: 'Posted', color: '#4F7B3E' },
  rejected: { label: 'Rejected', color: '#ef4444' },
} as const;

export const WEEKLY_DEPOSIT_AMOUNT = 180000; // mirrors Fleet's driver_deposits weekly amount

export function fmt(n: number): string {
  return `${Math.round(n).toLocaleString()} RWF`;
}

export function sumWhere(
  rows: FinanceTransaction[],
  type: FinanceTransactionType | FinanceTransactionType[],
  direction: FinanceDirection
): number {
  const types = Array.isArray(type) ? type : [type];
  return rows.filter((t) => types.includes(t.type) && t.direction === direction).reduce((s, t) => s + t.amount, 0);
}

// ============================================================
// CAR MANAGEMENT MODEL (confirmed with the operator 2026-09-19)
// ============================================================
// The two shift drivers on a managed car together pay 60,000/day x 6 =
// 360,000/week into Bank of Kigali - exactly WEEKLY_DEPOSIT_AMOUNT x 2,
// since it's the same driver_deposits system already tracked per driver.
// That's the car's operating remittance, not a refundable deposit. The
// owner is paid a flat daily rate x 6 days/week regardless of what was
// actually collected (Kivu absorbs collection risk) - 40,000/day is the
// default (240,000/week), but this varies by car/car type (e.g. Naya
// Solutions' car pays 45,000/day = 270,000/week), so it's editable per
// vehicle (see SetVehicleStartDateDrawer / OnboardVehicleOwnerDrawer).
// The gap between what's collected and what's paid out is Kivu's
// management margin, recognized straight to Equity. Owners also pay a
// separate flat monthly management fee, also to Equity.
export const WEEKLY_COLLECTION_TARGET = WEEKLY_DEPOSIT_AMOUNT * 2; // 360,000 - both shifts
export const OWNER_PAYOUT_DAYS_PER_WEEK = 6;
export const DAILY_OWNER_PAYOUT_DEFAULT = 40000;
export const WEEKLY_OWNER_PAYOUT_DEFAULT = DAILY_OWNER_PAYOUT_DEFAULT * OWNER_PAYOUT_DAYS_PER_WEEK; // 240,000
export const WEEKLY_MANAGEMENT_MARGIN_DEFAULT = WEEKLY_COLLECTION_TARGET - WEEKLY_OWNER_PAYOUT_DEFAULT; // 120,000
export const MONTHLY_MANAGEMENT_FEE_DEFAULT = 30000;

// Onboarding a new managed car: a one-time 140,000 fee (120k device +
// 20k branding) against 90k device cost + 15k branding cost + 15k
// uniforms (7,500 x 2 drivers) - a one-time margin of 20,000 per car.
export const ONBOARDING_FEE = 140000;
export const ONBOARDING_DEVICE_CHARGE = 120000;
export const ONBOARDING_DEVICE_COST = 90000;
export const ONBOARDING_BRANDING_CHARGE = 20000;
export const ONBOARDING_BRANDING_COST = 15000;
export const ONBOARDING_UNIFORM_COST_PER_DRIVER = 7500;
export const ONBOARDING_UNIFORM_COST = ONBOARDING_UNIFORM_COST_PER_DRIVER * 2;

// Driver Payroll: every driver who's paid their initial deposit earns a
// flat 150,000/month, counted from their own initial deposit date (the
// "official start date") - not the shared internal-staff payment date.
// A driver whose contract ends simply stops generating new months.
export const DRIVER_MONTHLY_SALARY = 150000;
// A driver on both shifts earns double (MD, 15 Oct 2026).
export const DRIVER_MONTHLY_SALARY_BOTH_SHIFTS = 300000;

// Internal Payroll: all payroll_employees are paid on one shared day of
// the month (default the 28th, capped there to sidestep February).
export function nextInternalPaymentDate(paymentDay: number, from: Date = new Date()): Date {
  const year = from.getFullYear();
  const month = from.getMonth();
  const thisMonth = new Date(year, month, paymentDay);
  thisMonth.setHours(0, 0, 0, 0);
  const today = new Date(year, month, from.getDate());
  today.setHours(0, 0, 0, 0);
  if (thisMonth.getTime() >= today.getTime()) return thisMonth;
  return new Date(year, month + 1, paymentDay);
}

export function daysUntil(target: Date, from: Date = new Date()): number {
  const a = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const b = new Date(target.getFullYear(), target.getMonth(), target.getDate());
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

export interface VehicleObligations {
  weeksElapsed: number;
  weeklyPayout: number;
  weeklyMargin: number;
  monthlyFee: number;
  ownerPaid: number;
  ownerPending: number;
  marginRecognized: number;
  managementFeeRecognized: number;
}

// What a managed car owes/earns, read back from the transactions
// sync_vehicle_obligations() already generated on the server - this
// doesn't compute anything new, it just totals what's already there.
export function computeVehicleObligations(vehicle: Vehicle, transactions: FinanceTransaction[]): VehicleObligations {
  const weeklyPayout = vehicle.weekly_owner_payout_amount ?? WEEKLY_OWNER_PAYOUT_DEFAULT;
  const weeklyMargin = WEEKLY_COLLECTION_TARGET - weeklyPayout;
  const monthlyFee = vehicle.monthly_management_fee_amount ?? MONTHLY_MANAGEMENT_FEE_DEFAULT;
  const weeksElapsed = vehicle.operation_start_date
    ? Math.max(Math.floor((new Date(todayStr()).getTime() - new Date(`${vehicle.operation_start_date}T00:00:00`).getTime()) / (7 * 86400000)), 0)
    : 0;

  const vehicleTx = transactions.filter((t) => t.linked_vehicle_id === vehicle.id);
  const ownerPaid = vehicleTx.filter((t) => t.type === 'vehicle_owner_payment' && t.status === 'posted').reduce((s, t) => s + t.amount, 0);
  const ownerPending = vehicleTx.filter((t) => t.type === 'vehicle_owner_payment' && t.status === 'pending').reduce((s, t) => s + t.amount, 0);
  const marginRecognized = vehicleTx.filter((t) => t.type === 'management_margin').reduce((s, t) => s + t.amount, 0);
  const managementFeeRecognized = vehicleTx
    .filter((t) => t.type === 'revenue' && t.description?.startsWith('Monthly management fee'))
    .reduce((s, t) => s + t.amount, 0);

  return { weeksElapsed, weeklyPayout, weeklyMargin, monthlyFee, ownerPaid, ownerPending, marginRecognized, managementFeeRecognized };
}

