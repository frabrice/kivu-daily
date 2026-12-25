// @ts-nocheck: a copy of src/lib/staffContractPdf.ts, checked there. Do not edit: run node scripts/build-mr-kivu-contracts.mjs
// The employment contract, filled in from Finance → Staff: Kivu Ride's
// letterhead, the employee's details, eleven clauses, and the signature boxes
// - the company side already carries the MD's signature and the stamp.
// Salaries are stated NET: Kivu Ride pays PAYE, RSSB and (full-time) medical
// insurance on top. Written against Law No 66/2018 regulating labour in
// Rwanda; have a lawyer read it before relying on it.

import { enWords } from './driverContractPdf.ts';
import { ordinal, type StaffContractTerms } from './staff.ts';
import { benefitName } from './rwPayroll.ts';

export interface StaffContractData {
  number: string;
  issuedOn: string;
  company: { legal_name: string; tin: string; address: string; phone: string; email: string; website: string };
  t: StaffContractTerms;
  sample?: boolean;            // blanks instead of amounts and dates, no signature
  draft?: boolean;             // marked DRAFT across the page (Mr. Kivu's drafts)
}

const NAVY = '#17263A';
const GREEN = '#4F7B3E';
const MUTED = '#5B6B7F';
const LINE = '#D5DCE4';
const TINT = '#F3F6F2';

// A sample has no amounts or dates: they print as blanks to fill in.
const num = (n: number) => (Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '__________');
const date = (d: string | null) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '____ / ____ / ________');
const money = (n: number) => (Number.isFinite(n) ? `${num(n)} RWF (${enWords(n)} Rwandan francs)` : '__________ RWF');
const nth = (n: number) => (Number.isFinite(n) && n > 0 ? ordinal(n) : '____');

type Run = string | { text: string; bold?: boolean };

function clauses(d: StaffContractData): [string, Run[][]][] {
  const t = d.t;
  const probation = t.employment_type === 'probation';
  const b = (text: string) => ({ text, bold: true });
  return [
    ['Position and duties', [
      ['Kivu Ride employs the Employee as ', b(t.position), ...(t.title && t.title !== t.position ? [' (shown publicly as “', b(t.title), '”)'] : []), ', reporting to the Managing Director or to whoever the Managing Director names.'],
      ['The Employee carries out the duties of this position as described by Kivu Ride, follows its reasonable instructions, and may be asked to take on related tasks that fit their skills.'],
    ]],
    [probation ? 'Start, type of contract and probation' : 'Start and type of contract', probation ? [
      ['This contract is for an indefinite period and starts on ', b(date(t.start_date)), '. It begins with a probation period that ends on ', b(date(t.probation_end!)), '.'],
      ['During probation either party may end the contract as the law provides, by telling the other in writing.'],
      ['Before probation ends, Kivu Ride tells the Employee in writing whether they are confirmed. If they are, the parties sign a new full-time contract that sets the salary and terms from then on, with the benefits of clause 5 for full-time employees.'],
    ] : [
      ['This is a full-time contract for an indefinite period, starting on ', b(date(t.start_date)), '.'],
    ]],
    ['Place and hours of work', [
      ['The Employee works from Kivu Ride’s office in Kigali and wherever the work requires. Normal working time is forty-five (45) hours a week, on the schedule Kivu Ride sets. Extra hours are worked only when agreed, as the law provides.'],
    ]],
    ['Salary and incentives', [
      ['Kivu Ride pays the Employee a ', b('net monthly salary of ' + money(t.monthly_salary)), '. This is the amount the Employee receives', ...(t.gross_salary ? ['; with the tax and contributions Kivu Ride pays on top of it (clause 5), it is a ', b('gross monthly salary of ' + money(t.gross_salary))] : []), '.'],
      ['The salary for each month is paid by the ', b(nth(t.pay_day) + (t.pay_lag ? ' day of the following month' : ' day of that month')), ...(t.payment_method ? [' by ', b(t.payment_method)] : []), '. The first month is paid for the days from the start date. If the pay day falls on a weekend or a public holiday, the salary is paid on the working day before it.'],
      ...(t.incentives > 0 ? [[
        'In addition, the Employee can earn ', b('incentives of up to ' + money(t.incentives) + ' a month'),
        t.incentives_note ? `, ${t.incentives_note.replace(/\.$/, '')}` : '',
        '. Incentives depend on the targets the Managing Director sets and reviews; they are not part of the fixed salary and are paid only when earned.',
      ] as Run[]] : []),
    ]],
    [t.benefits?.length ? 'Tax, social security and benefits' : 'Tax, social security and insurance', [
      ['Because the salary is stated net, ', b('Kivu Ride pays on top of it'), ' the income tax (PAYE), the employee’s and the employer’s contributions to the Rwanda Social Security Board (RSSB) and the other charges the law puts on salaries. Nothing is taken from the net salary for them.'],
      // Contracts from 14 Dec 2026 list the benefits; earlier ones (and the sample) keep the insurance sentence.
      ...(t.benefits === undefined ? [probation
        ? ['Medical insurance: once the Employee is confirmed full-time, Kivu Ride provides them with medical insurance. It is not provided during probation.']
        : [b('Medical insurance: '), 'Kivu Ride provides the Employee with medical insurance for as long as they work full-time for Kivu Ride.']] as Run[][]
        : t.benefits.length ? [
          ['In addition, Kivu Ride provides the Employee with the following benefits, paid by Kivu Ride directly:'],
          ...t.benefits.map((x) => ['•  ', b(benefitName(x)), `: ${money(Number(x.amount))} a ${x.per}${x.kind === 'medical' ? ', the cost of the Employee’s medical insurance' : x.kind === 'rent' ? ' towards the Employee’s housing' : ''}.`] as Run[]),
          ['Kivu Ride also pays any tax due on these benefits. They are part of this employment and end with it; Kivu Ride may change a provider (such as the insurer or the landlord) as long as the benefit stays the same.'],
        ] : []),
    ]],
    ['Leave and holidays', [
      ['The Employee has paid annual leave of one and a half (1.5) working days for each month worked (eighteen days a year), taken on dates agreed with Kivu Ride, plus the official public holidays. Sick leave needs a medical certificate. Maternity, paternity and other leave are given as the law provides.'],
    ]],
    ['Conduct and company property', [
      ['The Employee acts honestly and professionally with colleagues, drivers, car owners, partners and customers; follows Kivu Ride’s rules and policies; and records their work truthfully in Kivu Daily and the company’s other tools.'],
      ['Phones, computers, accounts, cash, documents and anything else Kivu Ride entrusts to the Employee stay Kivu Ride’s property; they are used only for the work, kept with care, and returned when asked or when the contract ends.'],
    ]],
    ['Confidentiality and personal data', [
      ['The Employee keeps confidential, during and after this contract, Kivu Ride’s business information and the personal data of drivers, owners, customers and colleagues, and uses it only for their work, as the law on the protection of personal data requires.'],
    ]],
    ['Ending the contract', [
      [probation ? 'After probation, either party may end this contract' : 'Either party may end this contract by giving the other written notice of at least ', b('fifteen (15) days'), ' while the Employee has worked for Kivu Ride for less than one year, and ', b('thirty (30) days'), ' after one year or more, as the law provides.'],
      ['Kivu Ride may end the contract without notice for serious misconduct, as the law defines it. When the contract ends, the Employee returns all company property and Kivu Ride pays what is owed for the days worked and leave not taken.'],
    ]],
    ['Applicable law and disputes', [
      ['This contract is governed by the laws of Rwanda, in particular Law Nº 66/2018 of 30/08/2018 regulating labour in Rwanda. Any disagreement is first settled between the parties amicably; failing that, it goes to the labour inspector and then to the competent courts of Rwanda.'],
    ]],
    ['Whole agreement', [
      ['This contract is the whole agreement between the parties on the employment. Any change is made in writing and signed by both. Each party keeps a signed copy.'],
    ]],
  ];
}

export interface StaffContractImages { logo: string | null; signature: string | null; stamp: string | null }

export function staffContractDoc(d: StaffContractData, img: StaffContractImages) {
  const c = d.company;
  const t = d.t;
  const title = 'Employment Contract';

  const label = (s: string) => ({ text: s, fontSize: 7, color: MUTED, margin: [0, 0, 0, 1] });
  const val = (s: string) => ({ text: s || '-', fontSize: 9, bold: true, color: NAVY });
  const cell = (l: string, v: string) => ({ stack: [label(l), val(v)], margin: [0, 2, 0, 2] });

  const BOX_H = 84;
  const box = () => ({ canvas: [{ type: 'rect', x: 0, y: 0, w: 235, h: BOX_H, r: 6, lineColor: LINE, lineWidth: 1 }] });

  const employeeSign = {
    stack: [
      { text: 'The Employee', bold: true, fontSize: 9, color: NAVY },
      { text: t.full_name, fontSize: 8, color: MUTED, margin: [0, 2, 0, 0] },
      { text: `${t.id_type === 'passport' ? 'Passport' : 'ID'} ${t.national_id ?? '________________'}`, fontSize: 8, color: MUTED, margin: [0, 2, 0, 0] },
      { ...box(), margin: [0, 6, 0, 2] },
      { text: 'Signature', fontSize: 7, color: MUTED },
      { text: 'Date', fontSize: 8, color: MUTED, margin: [0, 8, 0, 0] },
    ],
  };
  const companySign = {
    stack: [
      { text: 'On behalf of Kivu Ride', bold: true, fontSize: 9, color: NAVY },
      { text: 'Managing Director', fontSize: 8, color: MUTED, margin: [0, 2, 0, 0] },
      { text: ' ', fontSize: 8, margin: [0, 2, 0, 0] },
      { ...box(), margin: [0, 6, 0, 2] },
      // drawn over the box only when there is a signature or stamp (a sample has none)
      ...((img.signature || img.stamp) ? [{
        margin: [0, -(BOX_H + 2), 0, 2], columnGap: 0, height: BOX_H,
        columns: [
          img.signature ? { image: img.signature, width: 138, margin: [14, 20, 0, 0] } : { text: '', width: 152 },
          img.stamp ? { image: img.stamp, width: 82, margin: [6, 1, 0, 0] } : { text: '' },
        ],
      }] : []),
      { text: 'Signature · stamp', fontSize: 7, color: MUTED },
      { text: `Date ${d.sample ? '____ / ____ / ________' : date(d.issuedOn)}`, fontSize: 8, color: MUTED, margin: [0, 8, 0, 0] },
    ],
  };

  return {
    pageSize: 'A4',
    pageMargins: [40, 92, 40, 44],
    info: { title: `${title} ${d.number} · ${t.full_name}`, author: c.legal_name, subject: title },
    defaultStyle: { fontSize: 8.8, lineHeight: 1.2, color: '#1F2A37' },
    ...(d.sample ? { watermark: { text: 'SAMPLE', color: GREEN, opacity: 0.06, bold: true } } : d.draft ? { watermark: { text: 'DRAFT', color: GREEN, opacity: 0.06, bold: true } } : {}),
    header: (page: number, pages: number) => ({
      margin: [40, 24, 40, 0],
      stack: [
        {
          columns: [
            img.logo ? { image: img.logo, width: 46 } : { text: '', width: 46 },
            {
              stack: [
                { text: c.legal_name, bold: true, fontSize: 11, color: NAVY },
                { text: `TIN ${c.tin} · ${c.address}`, fontSize: 7.5, color: MUTED },
                { text: `${c.phone} · ${c.email} · ${c.website}`, fontSize: 7.5, color: MUTED },
              ], margin: [8, 4, 0, 0],
            },
            {
              stack: [
                { text: title, bold: true, fontSize: 12, color: GREEN, alignment: 'right' },
                { text: `Nº ${d.number}`, fontSize: 8, color: NAVY, alignment: 'right' },
                { text: `Page ${page} of ${pages}`, fontSize: 7.5, color: MUTED, alignment: 'right' },
              ], width: 190, margin: [0, 4, 0, 0],
            },
          ],
        },
        { canvas: [{ type: 'line', x1: 0, y1: 6, x2: 515, y2: 6, lineWidth: 2, lineColor: GREEN }] },
      ],
    }),
    footer: () => ({
      margin: [40, 10, 40, 0],
      columns: [
        { text: `${c.legal_name} · ${title} ${d.number}`, fontSize: 7, color: MUTED },
        { text: 'Initials ______', fontSize: 7, color: MUTED, alignment: 'right' },
      ],
    }),
    content: [
      { text: `This employment contract is made on ${date(d.issuedOn)} between:`, margin: [0, 0, 0, 4] },
      {
        table: {
          widths: ['*', '*'],
          body: [[
            { stack: [{ text: 'THE EMPLOYER', bold: true, fontSize: 8, color: GREEN }, val(c.legal_name), { text: `(“Kivu Ride”), TIN ${c.tin}, ${c.address}, represented by its Managing Director.`, fontSize: 8 }], fillColor: TINT, margin: [6, 5, 6, 5] },
            { stack: [{ text: 'THE EMPLOYEE', bold: true, fontSize: 8, color: GREEN }, val(t.full_name), { text: '(“the Employee”), whose details are below.', fontSize: 8 }], fillColor: TINT, margin: [6, 5, 6, 5] },
          ]],
        },
        layout: { hLineWidth: () => 0, vLineWidth: (i: number) => (i === 1 ? 6 : 0), vLineColor: () => '#FFFFFF' },
      },
      {
        margin: [0, 6, 0, 0],
        table: {
          widths: ['*', '*', '*'],
          body: [
            [cell(t.id_type === 'passport' ? 'Passport number' : 'National ID', t.national_id ?? ''), cell('Date of birth', t.date_of_birth ? date(t.date_of_birth) : (d.sample ? date(null) : '')), cell('Nationality', t.nationality ?? '')],
            [cell('Phone', t.phone ?? ''), cell('Email', t.email ?? ''), cell('Address', t.address ?? '')],
            [cell('Position', t.position + (t.title && t.title !== t.position ? ` (${t.title})` : '')), cell('Type', t.employment_type === 'probation' ? `On probation until ${date(t.probation_end!)}` : 'Full-time, indefinite'), cell('Start date', date(t.start_date))],
            [cell('Net monthly salary', `${num(t.monthly_salary)} RWF${t.gross_salary ? ` (gross ${num(t.gross_salary)})` : ''}`), cell('Paid on', `The ${nth(t.pay_day)} of ${t.pay_lag ? 'the following month' : 'each month'}${t.incentives > 0 ? ` · incentives up to ${num(t.incentives)} RWF` : ''}`), cell('Salary paid to', t.payment_method ?? '')],
          ],
        },
        layout: { hLineWidth: (i: number, node: { table: { body: unknown[] } }) => (i === 0 || i === node.table.body.length ? 0 : 0.6), vLineWidth: () => 0, hLineColor: () => LINE, paddingLeft: () => 0 },
      },
      ...clauses(d).map(([head, paras], i) => ({
        stack: [
          { text: `${i + 1}. ${head}`, bold: true, fontSize: 9.5, color: GREEN, margin: [0, 7, 0, 2] },
          ...paras.map((p) => ({ text: p.filter((r) => r !== ''), margin: [0, 0, 0, 2] })),
        ],
      })),
      { text: 'Signed in two copies, one for each party.', margin: [0, 10, 0, 0], color: MUTED },
      { margin: [0, 8, 0, 0], unbreakable: true, columns: [employeeSign, companySign], columnGap: 25 },
    ],
  };
}

/** Builds the PDF in the browser; returns it as a Blob (to store) and its file name. */
export async function staffContractBlob(d: StaffContractData, signing: { signature: string | null; stamp: string | null }) {
  const { getPdfMake, getLogoDataUrl } = await import('./pdfmake.ts');
  const [pdfMake, logo] = await Promise.all([getPdfMake(), getLogoDataUrl()]);
  const safe = d.t.full_name.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '');
  const blob: Blob = await new Promise((res) => pdfMake.createPdf(staffContractDoc(d, { logo, ...signing })).getBlob(res));
  return { blob, name: `Kivu-Ride-Employment-Contract-${safe}-${d.number}.pdf` };
}
