import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, FileSignature } from 'lucide-react';
import Modal from '../Modal';
import DateInput from '../DateInput';
import { supabase, type PaymentDay, type Vehicle, type VehicleOwner } from '../../lib/supabase';
import { todayStr } from '../../lib/utils';
import { CONTRACT_LANGS, type ContractLang } from '../../lib/driverContractPdf';
import { oneYearFrom, type OwnerModel } from '../../lib/ownerAgreementPdf';
import { issueOwnerAgreement, ownerAgreementDraft, useOwnerAgreements, type OwnerAgreementInput } from '../../lib/ownerAgreements';
import { DAILY_OWNER_PAYOUT_DEFAULT, MONTHLY_MANAGEMENT_FEE_DEFAULT, ONBOARDING_FEE, OWNER_PAYOUT_DAYS_PER_WEEK } from '../../lib/finance';
import { PdfPreview } from '../legal/ContractPreview';
import { rwf } from '../../ui/kit';

// Finance → Agreements → Make an owner agreement. Pick the owner: what Kivu
// Daily already knows (name, phone, bank, their cars and the daily rate) is
// filled in; complete the rest (ID or TIN, address, each car's year and
// chassis), pick how they are paid and the language, look at the draft, and
// make it. The PDF comes out signed by the MD and stamped, ready for the
// owner to sign; what was filled in is kept on the owner and the cars.

const DAYS: PaymentDay[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const digits = (s: string) => s.replace(/\D/g, '');

interface CarRow { vehicle_id: string; plate: string; make: string | null; model: string | null; colour: string | null; on: boolean; year: string; chassis: string; daily: string; start: string | null }

export default function MakeOwnerAgreementModal({ ownerId: initialOwner, onClose }: { ownerId?: string; onClose: () => void }) {
  const qc = useQueryClient();
  const today = todayStr();
  const { data: owners = [] } = useQuery({
    queryKey: ['agreement-owners'],
    queryFn: async () => { const { data, error } = await supabase.from('vehicle_owners').select('*').order('full_name'); if (error) throw error; return (data ?? []) as VehicleOwner[]; },
  });
  const { data: vehicles = [], isSuccess: vehiclesLoaded } = useQuery({
    queryKey: ['agreement-owner-cars'],
    queryFn: async () => { const { data, error } = await supabase.from('vehicles').select('*').not('owner_id', 'is', null).order('plate_number'); if (error) throw error; return (data ?? []) as Vehicle[]; },
  });
  const agreements = useOwnerAgreements().data ?? [];

  const [ownerId, setOwnerId] = useState(initialOwner ?? '');
  const [type, setType] = useState<'person' | 'company'>('person');
  const [f, setF] = useState({ full_name: '', national_id: '', tin: '', representative_name: '', representative_title: '', phone: '', email: '', address: '', bank_name: '', account_number: '', account_name: '' });
  const [cars, setCars] = useState<CarRow[]>([]);
  const [model, setModel] = useState<OwnerModel>('guaranteed');
  const [payDay, setPayDay] = useState<PaymentDay | ''>('');
  const [fee, setFee] = useState(String(MONTHLY_MANAGEMENT_FEE_DEFAULT));
  const [onboarding, setOnboarding] = useState(String(ONBOARDING_FEE));
  const [start, setStart] = useState(today);
  const [lang, setLang] = useState<ContractLang>('en');
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  // Filled in once per owner, so a refetch never wipes what was typed.
  const [filledFor, setFilledFor] = useState('');

  // Fill in what Kivu Daily knows about the owner and their cars.
  useEffect(() => {
    const o = owners.find((x) => x.id === ownerId);
    if (!o || filledFor === ownerId || !vehiclesLoaded) return;
    setFilledFor(ownerId);
    setType(o.owner_type ?? 'person');
    setF({
      full_name: o.full_name ?? '', national_id: o.national_id ?? '', tin: o.tin ?? '', representative_name: o.representative_name ?? '', representative_title: o.representative_title ?? '',
      phone: o.phone ?? '', email: o.email ?? '', address: o.address ?? '', bank_name: o.bank_name ?? '', account_number: o.account_number ?? '', account_name: o.account_name ?? o.full_name ?? '',
    });
    setPayDay(o.payment_day ?? '');
    if (o.lang) setLang(o.lang);
    const mine = vehicles.filter((v) => v.owner_id === o.id);
    setCars(mine.map((v) => ({
      vehicle_id: v.id, plate: v.plate_number, make: v.make, model: v.model, colour: v.color, on: true,
      year: v.year ? String(v.year) : '', chassis: v.chassis_number ?? '',
      daily: String(v.weekly_owner_payout_amount ? Math.round(Number(v.weekly_owner_payout_amount) / OWNER_PAYOUT_DAYS_PER_WEEK) : DAILY_OWNER_PAYOUT_DEFAULT),
      start: v.operation_start_date,
    })));
    const fees = mine.map((v) => Number(v.monthly_management_fee_amount)).filter((n) => n > 0);
    if (fees.length) setFee(String(fees[0]));
    const starts = mine.map((v) => v.operation_start_date).filter(Boolean).sort() as string[];
    setStart(starts[0] ?? today);
  }, [ownerId, owners, vehicles, vehiclesLoaded, filledFor, today]);

  const setCar = (i: number, patch: Partial<CarRow>) => setCars((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const chosen = cars.filter((c) => c.on);
  const company = type === 'company';
  const already = ownerId ? agreements.filter((a) => a.owner_id === ownerId && a.status !== 'replaced') : [];

  const missing = [
    !f.full_name.trim() && (company ? 'company name' : 'full name'),
    !company && !f.national_id.trim() && 'national ID',
    company && !f.tin.trim() && 'TIN',
    company && !f.representative_name.trim() && 'who signs for the company',
    company && !f.representative_title.trim() && 'their title',
    !f.phone.trim() && 'phone',
    !f.address.trim() && 'address',
    !f.bank_name.trim() && 'bank',
    !f.account_number.trim() && 'account number',
    !f.account_name.trim() && 'name on the account',
    !chosen.length && 'at least one car',
    ...chosen.flatMap((c) => [!(Number(c.daily) > 0) && `${c.plate}: amount per day`, !c.year && `${c.plate}: year`, !c.chassis.trim() && `${c.plate}: chassis number`]),
    !payDay && 'payment day',
    !(Number(fee) >= 0 && fee !== '') && 'management fee',
    !(Number(onboarding) >= 0 && onboarding !== '') && 'onboarding fee',
    !start && 'start date',
  ].filter(Boolean) as string[];

  const input = (): OwnerAgreementInput => ({
    lang, model, paidDays: OWNER_PAYOUT_DAYS_PER_WEEK, payDay: (payDay || null) as PaymentDay | null,
    monthlyFee: Number(fee), onboardingFee: Number(onboarding), startDate: start, endDate: start ? oneYearFrom(start) : null,
    owner: {
      type, full_name: f.full_name.trim(), national_id: company ? null : f.national_id.trim(), tin: f.tin.trim() || null,
      representative_name: company ? f.representative_name.trim() : null, representative_title: company ? f.representative_title.trim() : null,
      phone: f.phone.trim(), email: f.email.trim() || null, address: f.address.trim(),
    },
    bank: { bank_name: f.bank_name.trim(), account_number: f.account_number.trim(), account_name: f.account_name.trim() },
    cars: chosen.map((c) => ({ vehicle_id: c.vehicle_id, plate: c.plate, make: c.make, model: c.model, colour: c.colour, year: Number(c.year) || null, chassis: c.chassis.trim() || null, daily: Number(c.daily) })),
  });
  // A key that changes when anything on the draft does, to redraw it.
  const draftKey = useMemo(() => JSON.stringify([f, type, cars, model, payDay, fee, onboarding, start, lang]), [f, type, cars, model, payDay, fee, onboarding, start, lang]);

  const make = async () => {
    if (already.some((a) => a.status === 'signed') && !window.confirm(`${f.full_name} already has a signed agreement. Make a new one anyway?`)) return;
    setBusy(true); setErr('');
    try {
      await issueOwnerAgreement(ownerId, input(), today);
      qc.invalidateQueries({ queryKey: ['owner-agreements'] });
      qc.invalidateQueries({ queryKey: ['agreement-owners'] });
      qc.invalidateQueries({ queryKey: ['agreement-owner-cars'] });
      onClose();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };

  const choice = (on: boolean) => `rounded-lg border px-3 h-9 text-body ${on ? 'border-accent bg-accent/10 font-semibold' : 'border-line hover:bg-hover'}`;
  const field = (k: keyof typeof f, l: string, req = true, props: Record<string, unknown> = {}) => (
    <label className="block"><span className="text-caption text-fg-muted">{l}{req && <span className="text-danger"> *</span>}</span>
      <input className="input mt-1 h-9" value={f[k]} onChange={(e) => set(k)(e.target.value)} {...props} /></label>
  );
  const owner = owners.find((o) => o.id === ownerId);

  return (
    <Modal open onClose={onClose} maxWidth="max-w-2xl" title="Make an owner agreement"
      subtitle="Fill in the owner, their cars and the terms. Look at the draft, then make it: the PDF comes out signed and stamped by Kivu Ride, ready for the owner to sign.">
      <div className="space-y-4">
        <section className="space-y-2">
          <p className="text-caption font-semibold text-fg-muted">Owner</p>
          <select className="input h-9 max-w-md" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
            <option value="">Choose the owner…</option>
            {owners.map((o) => {
              const n = vehicles.filter((v) => v.owner_id === o.id).length;
              return <option key={o.id} value={o.id}>{o.full_name} · {n ? `${n} car${n === 1 ? '' : 's'}` : 'no car'}</option>;
            })}
          </select>
          <p className="text-caption text-fg-muted">A new owner is added when their car is onboarded (Finance → Vehicle owners). Only their own cars can go on the agreement.</p>
          {already.length > 0 && <p className="rounded-lg border border-attention/40 bg-attention/5 px-3 py-2 text-caption">{owner?.full_name} already has {already.map((a) => `${a.number} (${a.status === 'signed' ? 'signed' : 'not signed yet'})`).join(', ')}. A new one in the same language replaces one that isn't signed yet.</p>}
        </section>

        {owner && <>
          <section className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-caption font-semibold text-fg-muted mr-1">The owner is</span>
              <button className={choice(!company)} onClick={() => setType('person')}>A person</button>
              <button className={choice(company)} onClick={() => setType('company')}>A company</button>
            </div>
            <div className="grid sm:grid-cols-3 gap-2">
              {field('full_name', company ? 'Company name' : 'Full name')}
              {company ? field('tin', 'TIN') : field('national_id', 'National ID')}
              {!company ? field('tin', 'TIN (if any)', false) : <span className="hidden sm:block" />}
              {company && field('representative_name', 'Signs for the company')}
              {company && field('representative_title', 'Their title', true, { placeholder: 'e.g. Managing Director' })}
              {company && <span className="hidden sm:block" />}
              {field('phone', 'Phone')}
              {field('email', 'Email', false)}
              {field('address', 'Address', true, { placeholder: 'District, sector, street' })}
            </div>
          </section>

          <section className="space-y-2">
            <p className="text-caption font-semibold text-fg-muted">Where they are paid</p>
            <div className="grid sm:grid-cols-3 gap-2">
              {field('bank_name', 'Bank or MoMo')}
              {field('account_number', 'Account number')}
              {field('account_name', 'Name on the account')}
            </div>
          </section>

          <section className="space-y-2">
            <p className="text-caption font-semibold text-fg-muted">Cars on the agreement</p>
            {cars.length === 0 ? <p className="text-caption text-attention">This owner has no car in Kivu Daily yet. Put them on their car first.</p> : (
              <div className="rounded-lg border border-line divide-y divide-line-muted">
                {cars.map((c, i) => (
                  <div key={c.vehicle_id} className="grid grid-cols-[auto_1fr] sm:grid-cols-[auto_9rem_5rem_1fr_8rem] items-center gap-2 px-3 py-2">
                    <input type="checkbox" checked={c.on} onChange={(e) => setCar(i, { on: e.target.checked })} aria-label={`Include ${c.plate}`} />
                    <div className="min-w-0"><p className="font-mono font-semibold">{c.plate}</p><p className="text-caption text-fg-muted truncate">{[c.make, c.model, c.colour].filter(Boolean).join(' · ') || '—'}</p></div>
                    <label className="block col-start-2 sm:col-start-auto"><span className="text-micro text-fg-muted">Year</span><input className="input h-8 tabular-nums" inputMode="numeric" maxLength={4} value={c.year} disabled={!c.on} onChange={(e) => setCar(i, { year: digits(e.target.value) })} /></label>
                    <label className="block col-start-2 sm:col-start-auto"><span className="text-micro text-fg-muted">Chassis number</span><input className="input h-8 font-mono uppercase" value={c.chassis} disabled={!c.on} onChange={(e) => setCar(i, { chassis: e.target.value.toUpperCase() })} /></label>
                    <label className="block col-start-2 sm:col-start-auto"><span className="text-micro text-fg-muted">Owner gets a day</span><input className="input h-8 text-right tabular-nums" inputMode="numeric" value={c.daily} disabled={!c.on} onChange={(e) => setCar(i, { daily: digits(e.target.value) })} /></label>
                  </div>
                ))}
              </div>
            )}
            {chosen.length > 0 && <p className="text-caption text-fg-muted">Per week: {chosen.map((c) => `${c.plate} ${rwf(Number(c.daily) * OWNER_PAYOUT_DAYS_PER_WEEK)}`).join(' · ')} ({OWNER_PAYOUT_DAYS_PER_WEEK} days).</p>}
          </section>

          <section className="space-y-2">
            <p className="text-caption font-semibold text-fg-muted">How the owner is paid</p>
            <div className="grid sm:grid-cols-2 gap-1.5">
              <button className={`${choice(model === 'guaranteed')} !h-auto py-2 text-left`} onClick={() => setModel('guaranteed')}>
                <span className="block">Guaranteed</span><span className="block text-caption text-fg-muted font-normal">Paid every week in full, even when a driver misses. Kivu Ride carries the risk.</span>
              </button>
              <button className={`${choice(model === 'shared')} !h-auto py-2 text-left`} onClick={() => setModel('shared')}>
                <span className="block">Shared risk</span><span className="block text-caption text-fg-muted font-normal">Paid only for the days the driver actually paid.</span>
              </button>
            </div>
            <div className="grid sm:grid-cols-4 gap-2">
              <label className="block"><span className="text-caption text-fg-muted">Paid every <span className="text-danger">*</span></span>
                <select className="input mt-1 h-9 capitalize" value={payDay} onChange={(e) => setPayDay(e.target.value as PaymentDay)}>
                  <option value="">Choose…</option>{DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
                </select></label>
              <label className="block"><span className="text-caption text-fg-muted">Management fee a month, per car</span><input className="input mt-1 h-9 text-right tabular-nums" inputMode="numeric" value={fee} onChange={(e) => setFee(digits(e.target.value))} /></label>
              <label className="block"><span className="text-caption text-fg-muted">Onboarding, per car (once)</span><input className="input mt-1 h-9 text-right tabular-nums" inputMode="numeric" value={onboarding} onChange={(e) => setOnboarding(digits(e.target.value))} /></label>
              <label className="block"><span className="text-caption text-fg-muted">Starts on <span className="text-danger">*</span></span><DateInput value={start} onChange={setStart} /></label>
            </div>
            {start && <p className="text-caption text-fg-muted">One year: {start} to <b className="text-fg">{oneYearFrom(start)}</b>. Then you sit together and decide whether to renew.</p>}
          </section>

          <section className="flex flex-wrap items-center gap-1.5">
            <span className="text-caption font-semibold text-fg-muted mr-1">Agreement in</span>
            {CONTRACT_LANGS.map((l) => <button key={l.key} onClick={() => setLang(l.key)} className={choice(lang === l.key)}>{l.label}</button>)}
          </section>

          {missing.length > 0 && <p className="rounded-lg border border-attention/40 bg-attention/5 px-3 py-2 text-caption"><b>Still to fill in:</b> {missing.join(', ')}.</p>}
          {preview && <PdfPreview load={() => ownerAgreementDraft(input(), today)} deps={[draftKey]} height="70vh" />}
          {err && <p className="text-caption text-danger">{err}</p>}
        </>}

        <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-line-muted">
          <button className="btn-ghost mr-auto" onClick={onClose}>Cancel</button>
          {owner && <button className="btn-secondary" onClick={() => setPreview((x) => !x)}>{preview ? <><EyeOff size={14} /> Hide the draft</> : <><Eye size={14} /> See the draft</>}</button>}
          <button className="btn-primary" disabled={!owner || missing.length > 0 || busy} onClick={make}><FileSignature size={14} /> {busy ? 'Making the PDF…' : 'Make the agreement'}</button>
        </div>
      </div>
    </Modal>
  );
}
