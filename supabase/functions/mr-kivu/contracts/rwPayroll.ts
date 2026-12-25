// @ts-nocheck: a copy of src/lib/rwPayroll.ts, checked there. Do not edit: run node scripts/build-mr-kivu-contracts.mjs
// Rwanda payroll: from the NET salary Kivu Ride promises, the GROSS salary
// and what each person costs a month. Kivu Ride pays the employee's PAYE,
// RSSB and CBHI on top, so the net they receive stays as agreed.
//
// Rates as researched on 14 Dec 2026 (RRA / RSSB pages and payroll guides);
// have the accountant confirm them, and update RATES when they change:
//  - PAYE, a month: 0% to 60,000 · 10% to 100,000 · 20% to 200,000 · 30% above.
//    Worked on the gross taxable income (salary + taxable benefits); guides
//    disagree on whether the employee's pension is taken off first - here
//    it is not (the cautious reading).
//  - RSSB pension: 6% employee + 6% employer since Jan 2025; rising by 2
//    points a year from Jan 2027 (7% + 7%) to 20% in 2030.
//  - Maternity leave: 0.3% employee + 0.3% employer.
//  - Occupational hazards: 2%, employer only.
//  - CBHI (Mutuelle): 0.5% of the net pay, from the employee.
// Benefits Kivu Ride pays directly (rent, transport, gym, ...) count as
// taxable income for PAYE and RSSB unless marked otherwise; medical
// insurance is not taxed here.

export const RATES = {
  checkedOn: '2026-12-14',
  paye: [[60_000, 0], [100_000, 0.1], [200_000, 0.2], [Infinity, 0.3]] as [number, number][],
  pensionFrom2027: { year: 2027, each: 0.07 },
  pension: 0.06,          // each side, 2026
  maternity: 0.003,       // each side
  hazards: 0.02,          // employer
  cbhi: 0.005,            // employee, of the net pay
};

export type BenefitKind = 'rent' | 'transport' | 'medical' | 'gym' | 'communication' | 'meals' | 'school' | 'other';
export interface Benefit { kind: BenefitKind; label: string | null; amount: number; per: 'month' | 'year'; taxable: boolean }

export const BENEFIT_KINDS: Record<BenefitKind, { label: string; taxable: boolean; hint: string }> = {
  rent: { label: 'Housing (rent)', taxable: true, hint: 'Rent Kivu Ride pays for them' },
  transport: { label: 'Transport', taxable: true, hint: 'Transport allowance or fuel' },
  medical: { label: 'Medical insurance', taxable: false, hint: 'The premium; a yearly one is shown a month' },
  gym: { label: 'Gym', taxable: true, hint: 'Membership' },
  communication: { label: 'Airtime and internet', taxable: true, hint: 'Phone and data' },
  meals: { label: 'Meals', taxable: true, hint: 'Lunch or meal allowance' },
  school: { label: 'Training / school fees', taxable: true, hint: 'Courses or school fees' },
  other: { label: 'Other', taxable: true, hint: 'Name it' },
};

export const benefitName = (b: Benefit) => (b.kind === 'other' ? b.label?.trim() || 'Other' : b.label?.trim() || BENEFIT_KINDS[b.kind].label);
export const monthlyOf = (b: Benefit) => Math.round(b.per === 'year' ? Number(b.amount) / 12 : Number(b.amount));

export function paye(taxable: number) {
  let tax = 0, from = 0;
  for (const [to, rate] of RATES.paye) {
    if (taxable > from) tax += (Math.min(taxable, to) - from) * rate;
    from = to;
  }
  return Math.round(tax);
}

export interface PayBreakdown {
  net: number; gross: number; benefits: number; taxableBenefits: number;
  paye: number; pensionEmployee: number; maternityEmployee: number; cbhi: number;
  pensionEmployer: number; maternityEmployer: number; hazards: number;
  cost: number;           // a month, to Kivu Ride: gross + benefits + employer contributions
}

/** The gross salary that leaves exactly `net` after PAYE, RSSB and CBHI, and the full cost. */
export function payFromNet(net: number, benefits: Benefit[] = []): PayBreakdown {
  const all = benefits.reduce((s, b) => s + monthlyOf(b), 0);
  const taxedB = benefits.filter((b) => b.taxable).reduce((s, b) => s + monthlyOf(b), 0);
  const parts = (g: number) => {
    const base = g + taxedB;
    const p = paye(base), pe = Math.round(base * RATES.pension), me = Math.round(base * RATES.maternity);
    const beforeCbhi = g - p - pe - me;
    const c = Math.round(Math.max(beforeCbhi, 0) * RATES.cbhi);
    return { base, p, pe, me, c, take: beforeCbhi - c };
  };
  if (!(net > 0)) return { net: 0, gross: 0, benefits: all, taxableBenefits: taxedB, paye: 0, pensionEmployee: 0, maternityEmployee: 0, cbhi: 0, pensionEmployer: 0, maternityEmployer: 0, hazards: 0, cost: all };
  // what they take home grows with the gross: find the gross by halving.
  let lo = net, hi = net * 3 + taxedB * 2 + 100_000;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (parts(mid).take < net) lo = mid; else hi = mid; }
  const gross = Math.ceil(hi);
  const x = parts(gross);
  const pensionEmployer = Math.round(x.base * RATES.pension), maternityEmployer = Math.round(x.base * RATES.maternity), hazards = Math.round(x.base * RATES.hazards);
  return {
    net, gross, benefits: all, taxableBenefits: taxedB, paye: x.p, pensionEmployee: x.pe, maternityEmployee: x.me, cbhi: x.c,
    pensionEmployer, maternityEmployer, hazards, cost: gross + all + pensionEmployer + maternityEmployer + hazards,
  };
}

/** Cleans a benefits list read from the database. */
export function benefitsOf(raw: unknown): Benefit[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((b) => b && Number(b.amount) > 0 && b.kind in BENEFIT_KINDS).map((b) => ({
    kind: b.kind, label: b.label ?? null, amount: Number(b.amount), per: b.per === 'year' ? 'year' : 'month', taxable: b.taxable !== false,
  }));
}
