// @ts-nocheck: a copy of src/lib/staff.ts, checked there. Do not edit: run node scripts/build-mr-kivu-contracts.mjs
import type { Benefit } from './rwPayroll.ts';
// Staff pay and contracts: the month-by-month salary picture shared by
// Finance → Staff and each employee's "My contract & pay".
//
// Salaries are NET and monthly. Each month worked is due on a pay day: in
// that month, or in the following one (pay_lag 1, e.g. November paid on 5
// December). A month is owed day by day at the salary in force (promotions
// and raises keep their date), from the day the person started.

export type EmploymentType = 'probation' | 'full_time';
export const EMPLOYMENT_LABEL: Record<EmploymentType, string> = { probation: 'Probation', full_time: 'Full-time' };

export interface StaffContract {
  id: string; employee_id?: string; number: string; issued_on: string;
  status: 'issued' | 'signed' | 'confirmed' | 'replaced';
  issued_file: string; signed_file: string | null; signed_at: string | null; confirmed_at: string | null;
  terms?: StaffContractTerms;
}
export const CONTRACT_STATUS: Record<StaffContract['status'], { label: string; tone: 'attention' | 'info' | 'success' | 'neutral' }> = {
  issued: { label: 'Waiting for their signature', tone: 'attention' },
  signed: { label: 'Signed, to check', tone: 'info' },
  confirmed: { label: 'Signed and confirmed', tone: 'success' },
  replaced: { label: 'Replaced', tone: 'neutral' },
};

export interface SalaryPayment {
  id: string; employee_id?: string; period: string; kind: 'salary' | 'incentive' | 'other';
  amount: number; paid_on: string; method: string | null; reference?: string | null; note?: string | null;
}
export const PAY_KIND: Record<SalaryPayment['kind'], string> = { salary: 'Salary', incentive: 'Incentive', other: 'Other' };

/** A promotion, raise or other change, with the date it takes effect. */
export interface StaffChange {
  id: string; employee_id?: string; kind: 'promotion' | 'pay' | 'confirmed' | 'other'; effective_from: string;
  before: ChangeTerms; after: ChangeTerms; note: string | null; created_at?: string;
}
export interface ChangeTerms {
  position: string | null; title: string | null; monthly_salary: number; incentives: number; incentives_note: string | null;
  employment_type: EmploymentType; probation_end: string | null;
}
export const CHANGE_KIND: Record<StaffChange['kind'], string> = { promotion: 'Promotion', pay: 'Pay change', confirmed: 'Confirmed full-time', other: 'Change' };

export interface PayPerson {
  start_date: string | null; monthly_salary: number; pay_day?: number | null; pay_lag?: number | null; end_date?: string | null;
  pay_setup_at?: string | null;
}

export interface SalaryMonth {
  period: string;        // YYYY-MM-01, the month worked
  payDate: string;       // YYYY-MM-DD, when its salary is due
  due: number;           // salary for the month (part of it in the first month, or around a pay change)
  paid: number;          // salary paid for it
  extra: number;         // incentives and other payments for it
  state: 'paid' | 'part' | 'late' | 'upcoming';
}

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const daysIn = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
export const monthOf = (d: string) => `${d.slice(0, 7)}-01`;
export const nextMonth = (period: string) => { const y = Number(period.slice(0, 4)), m = Number(period.slice(5, 7)); return m === 12 ? `${y + 1}-01-01` : `${y}-${pad(m + 1)}-01`; };
export const prevMonth = (period: string) => { const y = Number(period.slice(0, 4)), m = Number(period.slice(5, 7)); return m === 1 ? `${y - 1}-12-01` : `${y}-${pad(m - 1)}-01`; };
export const monthName = (period: string, long = true) =>
  new Date(`${period.slice(0, 7)}-01T00:00:00`).toLocaleDateString('en-GB', { month: long ? 'long' : 'short', year: 'numeric' });
export const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;

/** "on the 5th of the following month" / "on the 28th of the month". */
export const payRule = (day: number, lag: number) => `on the ${ordinal(day)} of ${lag ? 'the following month' : 'the month'}`;

/** The day a month's salary is due: the pay day of that month (or of the next one when paid in arrears). */
export function payDateOf(period: string, payDay: number, lag = 0) {
  const p = lag ? nextMonth(period) : period;
  const y = Number(p.slice(0, 4)), m = Number(p.slice(5, 7)) - 1;
  return ymd(y, m, Math.min(payDay, daysIn(y, m)));
}

/** The net salary in force on a day, from the change history. */
export function salaryOn(p: PayPerson, changes: StaffChange[], day: string) {
  const later = changes.filter((c) => c.effective_from > day).sort((a, b) => a.effective_from.localeCompare(b.effective_from))[0];
  return later ? Number(later.before.monthly_salary) : Number(p.monthly_salary);
}

/** The salary owed for a month: day by day at the salary in force, from the day they started. */
export function dueFor(p: PayPerson, changes: StaffChange[], period: string) {
  const y = Number(period.slice(0, 4)), m = Number(period.slice(5, 7)) - 1;
  const n = daysIn(y, m);
  let total = 0;
  for (let d = 1; d <= n; d++) {
    const day = ymd(y, m, d);
    if (p.start_date && day < p.start_date) continue;
    if (p.end_date && day > p.end_date) continue;
    total += salaryOn(p, changes, day) / n;
  }
  return Math.round(total);
}

/** Every month from the start to the next one due. */
export function salaryMonths(p: PayPerson, payments: SalaryPayment[], sharedDay: number, today: string, changes: StaffChange[] = []): SalaryMonth[] {
  if (!p.start_date) return [];
  const day = p.pay_day ?? sharedDay;
  const lag = p.pay_lag ?? 0;
  const out: SalaryMonth[] = [];
  let period = monthOf(p.start_date);
  const endMonth = p.end_date ? monthOf(p.end_date) : null;
  for (let i = 0; i < 240; i++) {
    const payDate = payDateOf(period, day, lag);
    const mine = payments.filter((x) => x.period === period);
    const paid = mine.filter((x) => x.kind === 'salary').reduce((s, x) => s + Number(x.amount), 0);
    const extra = mine.filter((x) => x.kind !== 'salary').reduce((s, x) => s + Number(x.amount), 0);
    const due = dueFor(p, changes, period);
    const state: SalaryMonth['state'] = paid >= due ? 'paid' : payDate < today ? 'late' : paid > 0 ? 'part' : 'upcoming';
    out.push({ period, payDate, due, paid, extra, state });
    if (payDate >= today || (endMonth && period >= endMonth)) break;
    period = nextMonth(period);
  }
  // payments for months outside the range still show
  for (const x of payments) if (!out.some((o) => o.period === x.period)) {
    out.push({ period: x.period, payDate: payDateOf(x.period, day, lag), due: 0, paid: x.kind === 'salary' ? Number(x.amount) : 0, extra: x.kind === 'salary' ? 0 : Number(x.amount), state: 'paid' });
  }
  return out.sort((a, b) => b.period.localeCompare(a.period));
}

export function paySummary(months: SalaryMonth[], today: string) {
  const owed = months.filter((m) => m.payDate < today).reduce((s, m) => s + Math.max(m.due - m.paid, 0), 0);
  const paidSalary = months.reduce((s, m) => s + m.paid, 0);
  const paidExtra = months.reduce((s, m) => s + m.extra, 0);
  const next = [...months].reverse().find((m) => m.paid < m.due) ?? null;  // the oldest month not fully paid
  const year = today.slice(0, 4);
  const paidThisYear = months.filter((m) => m.period.startsWith(year)).reduce((s, m) => s + m.paid + m.extra, 0);
  return { owed, paidSalary, paidExtra, next, paidThisYear, late: months.filter((m) => m.state === 'late') };
}

// ------------------------------------------------------------ the contract

/** What a contract says, frozen when it is issued. */
export interface StaffContractTerms {
  full_name: string; national_id: string | null; phone: string | null; email: string | null; address: string | null;
  position: string; title: string | null;
  employment_type: EmploymentType; start_date: string; probation_end: string | null;
  monthly_salary: number; incentives: number; incentives_note: string | null;
  pay_day: number; pay_lag: number; payment_method: string | null;
  // added 14 Dec 2026; older contracts don't have them
  id_type?: 'national_id' | 'passport'; date_of_birth?: string | null; nationality?: string | null; rssb_number?: string | null;
  // added 14 Dec 2026 (later): benefits Kivu Ride pays and the gross salary worked out from the net
  benefits?: Benefit[]; gross_salary?: number;
}

/** The employee's own details, as they fill them in (My contract & pay). */
export interface OwnDetails {
  full_name?: string | null; national_id?: string | null; phone?: string | null; address?: string | null; id_type?: 'national_id' | 'passport';
  date_of_birth?: string | null; nationality?: string | null;
  next_of_kin_name?: string | null; next_of_kin_relationship?: string | null; next_of_kin_phone?: string | null;
  pay_to?: 'bank' | 'momo' | null; bank_name?: string | null; bank_account_name?: string | null; bank_account_number?: string | null;
  momo_number?: string | null; momo_name?: string | null; rssb_number?: string | null; stated_start_date?: string | null; start_date?: string | null;
  id_copy_file?: string | null;
}

/** Where the salary goes, as the contract states it. */
export function payAccountOf(p: OwnDetails): string | null {
  if (p.pay_to === 'bank' && p.bank_name && p.bank_account_number) return `bank transfer to ${p.bank_name} account ${p.bank_account_number}${p.bank_account_name ? ` (${p.bank_account_name})` : ''}`;
  if (p.pay_to === 'momo' && p.momo_number) return `Mobile Money to ${p.momo_number}${p.momo_name ? ` (${p.momo_name})` : ''}`;
  return null;
}

/** What the employee still has to fill in before their contract can be made. */
export function ownDetailGaps(p: OwnDetails): string[] {
  return [
    !p.full_name?.trim() && 'full name',
    !p.national_id && (p.id_type === 'passport' ? 'passport number' : 'national ID number'),
    !p.id_copy_file && (p.id_type === 'passport' ? 'passport copy' : 'ID copy'),
    !p.date_of_birth && 'date of birth',
    !p.nationality && 'nationality',
    !p.phone && 'phone',
    !p.address && 'home address',
    (!p.next_of_kin_name || !p.next_of_kin_phone || !p.next_of_kin_relationship) && 'next of kin',
    !payAccountOf(p) && 'salary account',
    !p.stated_start_date && !p.start_date && 'start date',
  ].filter(Boolean) as string[];
}

export const ageOn = (dob: string, on: string) => {
  const [y, m, d] = dob.split('-').map(Number); const [y2, m2, d2] = on.split('-').map(Number);
  return y2 - y - (m2 < m || (m2 === m && d2 < d) ? 1 : 0);
};
