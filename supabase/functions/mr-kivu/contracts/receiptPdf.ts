// @ts-nocheck: a copy of src/lib/receiptPdf.ts, checked there. Do not edit: run node scripts/build-mr-kivu-contracts.mjs
import { enWords } from './driverContractPdf.ts';

// A Kivu Ride receipt (A5): proof of payment for whoever paid, in English and
// Kinyarwanda. No signature or stamp: it carries its own number and a QR code
// that opens the public check page (/receipt/<number>?c=<code>), where anyone
// can see it is real and not voided.

export type ReceiptReason = 'first_deposit' | 'collateral' | 'payment' | 'fine' | 'other';
export const RECEIPT_REASONS: { key: ReceiptReason; en: string; rw: string }[] = [
  { key: 'first_deposit', en: 'First deposit', rw: 'Amafaranga ya mbere yo gutangira' },
  { key: 'collateral', en: 'Guarantee (collateral)', rw: 'Ingwate' },
  { key: 'payment', en: 'Car payment', rw: "Kwishyura imodoka" },
  { key: 'fine', en: 'Fine', rw: 'Amande' },
  { key: 'other', en: 'Other', rw: 'Ibindi' },
];
export const reasonEn = (r: ReceiptReason) => RECEIPT_REASONS.find((x) => x.key === r)?.en ?? r;

export interface ReceiptData {
  number: string; code: string;
  payer_name: string; payer_phone: string | null; plate: string | null;
  paid_on: string; amount: number; method: 'momo' | 'bank'; bank_name: string | null; reference: string | null;
  reason: ReceiptReason; note: string | null;
  issued_on: string; issued_by: string | null;
  status: 'issued' | 'voided' | 'preview';
  company: { legal_name: string; tin: string; address: string; phone: string; email: string; website: string };
  /** Where the QR code points: this site's /receipt page. */
  checkUrl: string;
}

const NAVY = '#17263A';
const GREEN = '#4F7B3E';
const LEAF = '#E9F0E4';
const MUTED = '#5B6B7F';
const LINE = '#D5DCE4';
const W = 419.53, H = 595.28; // A5

const money = (n: number) => `${Math.round(n).toLocaleString('en-US')}`;
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function receiptDoc(d: ReceiptData, logo: string | null) {
  const label = (en: string, rw: string) => ({ text: [{ text: en.toUpperCase(), bold: true, color: GREEN }, { text: `  ·  ${rw}`, color: MUTED, italics: true }], fontSize: 6.5, characterSpacing: 0.3 });
  const row = (en: string, rw: string, value: string) => ({ stack: [label(en, rw), { text: value, fontSize: 10.5, color: NAVY, margin: [0, 2, 0, 0] }], margin: [0, 0, 0, 9] });
  const reason = RECEIPT_REASONS.find((x) => x.key === d.reason)!;
  const paidBy = d.method === 'bank' ? `Bank${d.bank_name && d.bank_name !== 'Bank' ? ` (${d.bank_name})` : ''}` : 'Mobile Money (MoMo)';
  const preview = d.status === 'preview';
  // The bottom edge of the paper, torn into small teeth.
  const teeth: { x: number; y: number }[] = [];
  for (let x = 0, i = 0; x <= W + 10; x += 7, i++) teeth.push({ x, y: H - 10 + (i % 2 ? 0 : 6) });

  return {
    pageSize: 'A5', pageMargins: [30, 118, 30, 58],
    info: { title: `Receipt ${d.number}`, author: d.company.legal_name, subject: 'Kivu Ride receipt' },
    defaultStyle: { fontSize: 9.5, color: NAVY, lineHeight: 1.2 },
    watermark: d.status === 'voided' ? { text: 'VOID', color: '#C0392B', opacity: 0.18, bold: true, fontSize: 110 }
      : preview ? { text: 'PREVIEW', color: NAVY, opacity: 0.06, bold: true, fontSize: 80 } : undefined,
    background: () => ({
      canvas: [
        { type: 'rect', x: 0, y: 0, w: W, h: 96, color: NAVY },
        { type: 'rect', x: 0, y: 96, w: W, h: 4, color: GREEN },
        // a quiet circle in the top corner
        { type: 'ellipse', x: W - 20, y: 6, r1: 70, r2: 70, color: '#22344B' },
        // the torn bottom edge
        { type: 'polyline', points: [{ x: 0, y: H }, ...teeth, { x: W, y: H }], closePath: true, color: '#F1F3F5' },
      ],
    }),
    header: () => ({
      margin: [30, 22, 30, 0],
      columns: [
        logo ? { width: 52, stack: [{ canvas: [{ type: 'rect', x: 0, y: 0, w: 52, h: 52, r: 10, color: '#FFFFFF' }] }, { image: logo, width: 42, margin: [5, -47, 0, 0] }] } : { width: 0, text: '' },
        { width: '*', margin: [12, 6, 0, 0], stack: [
          { text: d.company.legal_name, color: '#FFFFFF', bold: true, fontSize: 13 },
          { text: 'Beyond transport. Into the future.', color: '#B9C7B1', fontSize: 7.5, italics: true, margin: [0, 2, 0, 0] },
        ] },
        { width: 'auto', alignment: 'right', margin: [0, 4, 0, 0], stack: [
          { text: 'RECEIPT', color: '#FFFFFF', bold: true, fontSize: 17, characterSpacing: 3 },
          { text: 'INYEMEZABWISHYU', color: '#B9C7B1', fontSize: 7, characterSpacing: 1.5 },
          { text: `Nº ${d.number}`, color: '#FFFFFF', fontSize: 8.5, margin: [0, 5, 0, 0] },
        ] },
      ],
    }),
    footer: () => ({
      margin: [30, 4, 30, 0], fontSize: 6.5, color: MUTED, alignment: 'center',
      text: [d.company.legal_name, d.company.tin && `TIN ${d.company.tin}`, d.company.address, d.company.phone, d.company.email, d.company.website].filter(Boolean).join('  ·  '),
    }),
    content: [
      // The amount, big.
      {
        table: { widths: ['*'], body: [[{
          fillColor: LEAF, margin: [14, 12, 14, 12], stack: [
            { columns: [
              label('Amount received', "Amafaranga yakiriwe"),
              { text: `Paid on ${day(d.paid_on)}`, alignment: 'right', fontSize: 7.5, color: MUTED },
            ] },
            { text: [{ text: money(d.amount), fontSize: 30, bold: true, color: GREEN }, { text: '  RWF', fontSize: 12, bold: true, color: GREEN }], margin: [0, 4, 0, 0] },
            { text: `${cap(enWords(d.amount))} Rwandan francs`, italics: true, fontSize: 8.5, color: MUTED, margin: [0, 2, 0, 0] },
          ],
        }]] },
        layout: { hLineWidth: () => 0, vLineWidth: (i: number) => (i === 0 ? 4 : 0), vLineColor: () => GREEN },
        margin: [0, 0, 0, 16],
      },
      {
        columns: [
          { width: '*', stack: [
            row('Received from', 'Twakiriye kwa', d.payer_name),
            ...(d.payer_phone ? [row('Phone', 'Telefoni', d.payer_phone)] : []),
            row('For', 'Impamvu', reason.en),
            ...(d.note ? [row('Details', 'Ibisobanuro', d.note)] : []),
          ] },
          { width: '*', stack: [
            row('Date paid', "Itariki yishyuriweho", day(d.paid_on)),
            row('Paid by', 'Uburyo bwo kwishyura', paidBy),
            ...(d.reference ? [row('Transaction ID', "Nimero y'ubwishyu", d.reference)] : []),
            ...(d.plate ? [row('Car', 'Imodoka', d.plate)] : []),
          ] },
        ],
        columnGap: 16,
      },
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: W - 60, y2: 0, lineWidth: 0.8, dash: { length: 3, space: 3 }, lineColor: LINE }], margin: [0, 4, 0, 12] },
      {
        columns: [
          { width: 84, stack: [
            { qr: d.checkUrl, fit: 80, foreground: NAVY },
          ] },
          { width: '*', margin: [12, 2, 0, 0], stack: [
            { text: 'Received with thanks.', bold: true, fontSize: 11, color: GREEN },
            { text: 'Murakoze cyane.', italics: true, fontSize: 9, color: MUTED, margin: [0, 1, 0, 6] },
            { text: 'Scan the code to check this receipt is real. It has no signature or stamp: the code is the proof.', fontSize: 7.5, color: MUTED },
            { text: "Suzuma kode kugira ngo umenye ko iyi nyemezabwishyu ari iy'ukuri.", fontSize: 7.5, color: MUTED, italics: true, margin: [0, 2, 0, 6] },
            { text: [{ text: 'Issued ', color: MUTED }, { text: day(d.issued_on), bold: true }, ...(d.issued_by ? [{ text: ' by ', color: MUTED }, { text: d.issued_by, bold: true }] : [])], fontSize: 7.5 },
          ] },
        ],
      },
      ...(d.status === 'voided' ? [{ text: 'This receipt was voided and is no longer valid.', color: '#C0392B', bold: true, alignment: 'center', margin: [0, 14, 0, 0] }] : []),
    ],
  };
}

export async function receiptBlob(d: ReceiptData) {
  const { getPdfMake, getLogoDataUrl } = await import('./pdfmake.ts');
  const [pdfMake, logo] = await Promise.all([getPdfMake(), getLogoDataUrl()]);
  const blob: Blob = await new Promise((res) => pdfMake.createPdf(receiptDoc(d, logo) as never).getBlob(res));
  const safe = d.payer_name.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '');
  return { blob, name: `Kivu-Ride-Receipt-${d.number}-${safe}.pdf` };
}
