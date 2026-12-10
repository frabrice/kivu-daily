// Sample agreements: the same documents Kivu Daily issues - driver
// agreement, employment contract, owner management agreement - with blanks
// where a person's details go and no signature, marked SAMPLE. To show
// someone what we sign, or to fill in by hand.

import { companyAndSigning } from './driverAgreements';
import { driverContractBlob, type ContractLang } from './driverContractPdf';
import { staffContractBlob } from './staffContractPdf';
import { ownerAgreementBlob, type OwnerModel } from './ownerAgreementPdf';
import { OWNER_PAYOUT_DAYS_PER_WEEK } from './finance';

export type SampleKind = 'driver' | 'staff' | 'owner';
export const SAMPLE_KINDS: { key: SampleKind; label: string; langs: boolean }[] = [
  { key: 'driver', label: 'Driver agreement', langs: true },
  { key: 'staff', label: 'Employment contract', langs: false },
  { key: 'owner', label: 'Owner management agreement', langs: true },
];

const B = '______________________';
const NO = '______________';
const unsigned = { signature: null, stamp: null };

/** The sample as a PDF, ready to show or download. */
export async function sampleBlob(kind: SampleKind, lang: ContractLang, model: OwnerModel): Promise<{ blob: Blob; name: string }> {
  const { company } = await companyAndSigning();
  if (kind === 'driver') {
    const r = await driverContractBlob({
      lang, number: NO, issuedOn: '', company, sample: true,
      driver: {
        full_name: B, national_id: B, licence_number: B, licence_category: '____', phone: B, phone_alt: null,
        district: '__________', sector: '__________', cell: '__________', village: '__________', address_detail: B,
        village_chief_name: B, village_chief_phone: '__________', emergency_name: B, emergency_phone: B, emergency_relation: '__________',
      },
      car: { plate: '__________', model: null }, startDate: '', rate: 0, rhythm: 'daily', outsideKigali: false,
      collateral: 1, firstPayment: 0, defaultDays: 3, noticeDays: 7,
    }, unsigned);
    return { blob: r.blob, name: `Kivu-Ride-Driver-Agreement-SAMPLE-${lang.toUpperCase()}.pdf` };
  }
  if (kind === 'staff') {
    const r = await staffContractBlob({
      number: NO, issuedOn: '', company, sample: true,
      t: {
        full_name: B, national_id: B, phone: B, email: B, address: B, position: B, title: null,
        employment_type: 'full_time', start_date: '', probation_end: null,
        monthly_salary: NaN, incentives: 0, incentives_note: null, pay_day: NaN, pay_lag: 0, payment_method: null,
      },
    }, unsigned);
    return { blob: r.blob, name: 'Kivu-Ride-Employment-Contract-SAMPLE.pdf' };
  }
  const r = await ownerAgreementBlob({
    lang, number: NO, issuedOn: null, company, sample: true, model,
    owner: { type: 'person', full_name: '', national_id: null, tin: null, representative_name: null, representative_title: null, phone: '', email: null, address: '' },
    bank: { bank_name: '', account_number: '', account_name: '' },
    cars: [],
    paidDays: OWNER_PAYOUT_DAYS_PER_WEEK, payDay: null,
    monthlyFee: null, onboardingFee: null,
    startDate: null, endDate: null,
  }, unsigned);
  return { blob: r.blob, name: `Kivu-Ride-Management-Agreement-SAMPLE-${model === 'guaranteed' ? 'Guaranteed' : 'Shared'}-${lang.toUpperCase()}.pdf` };
}
