import { supabase, PayrollEmployee } from './supabase';
import { todayStr } from './utils';
import { EmploymentType, ownDetailGaps, payAccountOf, StaffContract, StaffContractTerms } from './staff';
import { staffContractBlob } from './staffContractPdf';
import { benefitsOf, payFromNet } from './rwPayroll';

// Making and issuing a staff employment contract (Finance → Staff & contracts).
// The employee's own details come from what they filled in on My contract &
// pay; the job and pay terms from the MD. The PDF carries the MD's signature
// and stamp; once issued, the employee is told and signs it.

/** The terms printed on the contract, from the person's record. */
export function buildTerms(p: PayrollEmployee, sharedDay: number): StaffContractTerms {
  return {
    full_name: p.full_name, national_id: p.national_id ?? null, phone: p.phone ?? null, email: p.email ?? null, address: p.address ?? null,
    id_type: p.id_type ?? 'national_id', date_of_birth: p.date_of_birth ?? null, nationality: p.nationality ?? null, rssb_number: p.rssb_number ?? null,
    position: p.position ?? '', title: p.title ?? null, employment_type: (p.employment_type ?? 'full_time') as EmploymentType,
    start_date: p.start_date!, probation_end: p.employment_type === 'probation' ? p.probation_end ?? null : null,
    monthly_salary: Number(p.monthly_salary), incentives: Number(p.incentives ?? 0), incentives_note: p.incentives_note ?? null,
    pay_day: p.pay_day ?? sharedDay, pay_lag: p.pay_lag ?? 0, payment_method: payAccountOf(p) ?? p.payment_method ?? null,
    benefits: benefitsOf(p.benefits), gross_salary: payFromNet(Number(p.monthly_salary), benefitsOf(p.benefits)).gross,
  };
}

export async function renderContract(number: string, terms: StaffContractTerms) {
  const [company, signing] = await Promise.all([
    supabase.rpc('agreement_company'),
    supabase.from('company_signing').select('key, image'),
  ]);
  const c = (company.data ?? {}) as Record<string, string | null>;
  const img = Object.fromEntries((signing.data ?? []).map((r: { key: string; image: string }) => [r.key, r.image]));
  return staffContractBlob({
    number, issuedOn: todayStr(), t: terms,
    company: { legal_name: c.legal_name ?? 'Kivu Ride Ltd', tin: c.tin ?? '', address: c.address ?? 'Kigali, Rwanda', phone: c.phone ?? '', email: c.email ?? '', website: c.website ?? '' },
  }, { signature: img.md_signature ?? null, stamp: img.company_stamp ?? null });
}

/** Opens a draft (not saved, numbered DRAFT) in a new tab. */
export async function previewContract(p: PayrollEmployee, sharedDay: number) {
  const w = window.open('', '_blank');
  try {
    const { blob } = await renderContract('DRAFT', buildTerms(p, sharedDay));
    const url = URL.createObjectURL(blob);
    if (w) w.location.href = url; else window.open(url, '_blank');
  } catch (e) { w?.close(); throw e; }
}

/** Numbers, renders, stores and issues the contract; the employee is notified. */
export async function issueContract(p: PayrollEmployee, sharedDay: number) {
  const n = await supabase.rpc('next_staff_contract_number');
  if (n.error) throw n.error;
  const terms = buildTerms(p, sharedDay);
  const { blob } = await renderContract(n.data as string, terms);
  const path = `${p.id}/issued-${n.data}.pdf`;
  const up = await supabase.storage.from('staff-contracts').upload(path, blob, { contentType: 'application/pdf', upsert: true });
  if (up.error) throw up.error;
  const r = await supabase.rpc('issue_staff_contract', { p_employee: p.id, p_number: n.data, p_terms: terms, p_file: path });
  if (r.error) throw r.error;
  return n.data as string;
}

export async function openStaffFile(path: string) {
  const w = window.open('', '_blank');
  const { data, error } = await supabase.storage.from('staff-contracts').createSignedUrl(path, 600);
  if (error || !data) { w?.close(); window.alert(error?.message ?? 'Could not open the file'); return; }
  if (w) w.location.href = data.signedUrl; else window.location.href = data.signedUrl;
}

/** The job and pay terms the MD still has to set (the employee's own details are separate). */
export function termsGaps(p: PayrollEmployee): string[] {
  return [
    !p.position?.trim() && 'position',
    !p.start_date && 'start date',
    !(Number(p.monthly_salary) > 0) && 'net salary',
    p.employment_type === 'probation' && !p.probation_end && 'probation end',
    p.employment_type === 'probation' && p.probation_end && p.start_date && p.probation_end <= p.start_date && 'probation end after the start',
    !p.email && 'email',
  ].filter(Boolean) as string[];
}

/** True when the job or pay changed since the contract was issued. */
export function outOfDate(p: PayrollEmployee, c: StaffContract | null, sharedDay: number) {
  const t = c?.terms;
  if (!t) return false;
  return t.position !== (p.position ?? '') || (t.title ?? null) !== (p.title ?? null) || Number(t.monthly_salary) !== Number(p.monthly_salary)
    || Number(t.incentives) !== Number(p.incentives ?? 0) || t.employment_type !== (p.employment_type ?? 'full_time') || (t.probation_end ?? null) !== (p.probation_end ?? null)
    || Number(t.pay_day) !== Number(p.pay_day ?? sharedDay) || Number(t.pay_lag ?? 0) !== Number(p.pay_lag ?? 0) || t.start_date !== p.start_date
    || JSON.stringify(t.benefits ?? []) !== JSON.stringify(benefitsOf(p.benefits));
}

export type ContractStage = 'confirmed' | 'signed' | 'issued' | 'ready' | 'needs_you' | 'waiting';

/** Where a person is on the way to a signed contract. */
export function contractStage(p: PayrollEmployee, c: StaffContract | null, sharedDay: number): ContractStage {
  const stale = c ? outOfDate(p, c, sharedDay) : false;
  if (c && !stale) return c.status === 'confirmed' ? 'confirmed' : c.status === 'signed' ? 'signed' : 'issued';
  if (ownDetailGaps(p).length) return 'waiting';
  return termsGaps(p).length ? 'needs_you' : 'ready';
}
