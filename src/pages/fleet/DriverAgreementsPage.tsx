import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FilePlus2, FileSignature, Search } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { todayStr } from '../../lib/utils';
import { Box, EmptyState, PageHeader, rwf, StatCard, StatGrid } from '../../ui/kit';
import Modal from '../../components/Modal';
import DateInput from '../../components/DateInput';
import { CONTRACT_LANGS, ContractLang } from '../../lib/driverContractPdf';
import { AgreementRow, AgreementStatus, DriverAgreement, issueDriverAgreement, openAgreementFile, UploadSigned, useDriverAgreements } from '../../lib/driverAgreements';
import { dailyRateOn, DRIVER_MODELS } from '../../lib/fleet';
import { SampleAgreementsButton } from '../../components/legal/ContractPreview';

// Fleet → Driver agreements: every driver agreement on file. One is made
// either from an application (Start working) or here, by filling in the
// driver's details - for a driver already working (their details filled in
// from Kivu Daily) or for anyone else. The PDF comes out already signed by
// the MD and stamped; once the driver signs it, the signed copy is uploaded
// and kept next to it.

type DriverModelKey = keyof typeof DRIVER_MODELS;
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const dmy = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const plusDays = (d: string, n: number) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };

interface WorkingDriver {
  id: string; full_name: string; phone: string | null; phone_alt: string | null; licence_number: string | null; start_date: string | null;
  model: string | null; rest_day: string | null; rate_history: unknown; collateral_amount: number | null; plate: string | null; car_model: string | null;
  application: Record<string, string | null> | null;
}

export default function DriverAgreementsPage() {
  const { data = [], isLoading } = useDriverAgreements();
  const [tab, setTab] = useState<'issued' | 'signed' | 'all'>('issued');
  const [q, setQ] = useState('');
  // ?make=<driver id>: open the form for that driver (from Recovery's week page).
  const [params, setParams] = useSearchParams();
  const makeFor = params.get('make');
  const [making, setMaking] = useState(!!makeFor);
  const live = data.filter((a) => a.status !== 'replaced');
  const shown = (tab === 'all' ? data : live.filter((a) => a.status === tab))
    .filter((a) => !q || `${a.driver_name} ${a.driver_phone ?? ''} ${a.number}`.toLowerCase().includes(q.toLowerCase().trim()));
  const waiting = live.filter((a) => a.status === 'issued').length;
  const signed = live.filter((a) => a.status === 'signed').length;

  return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader icon={FileSignature} title="Driver agreements"
        subtitle="Every driver agreement, already signed and stamped by Kivu Ride, and the copy the driver signed. Make one here, or from an application when a driver starts working."
        actions={<><SampleAgreementsButton initial="driver" /><button className="btn-primary" onClick={() => setMaking(true)}><FilePlus2 size={14} /> Make a driver agreement</button></>} />

      <StatGrid cols={3}>
        <StatCard label="Waiting for the driver's signature" value={waiting} tone={waiting ? 'attention' : 'success'} sub="Print, have them sign, upload the signed copy" onClick={() => setTab('issued')} />
        <StatCard label="Signed and on file" value={signed} tone="success" onClick={() => setTab('signed')} />
        <StatCard label="Agreements issued" value={live.length} sub={`${data.length - live.length} replaced by a newer one`} onClick={() => setTab('all')} />
      </StatGrid>

      <Box padded={false}
        title={<div className="flex flex-wrap items-center gap-1">
          {([['issued', 'Waiting for signature', waiting], ['signed', 'Signed', signed], ['all', 'All', data.length]] as const).map(([k, l, n]) => (
            <button key={k} onClick={() => setTab(k)} className={`px-3 h-8 rounded-[10px] text-sm font-medium ${tab === k ? 'bg-navy-800 text-white dark:bg-white/15' : 'text-fg-muted hover:bg-hover'}`}>{l} <span className="opacity-70">{n}</span></button>
          ))}
        </div>}
        right={<div className="relative"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" /><input className="input pl-8 h-8 w-44" placeholder="Driver, phone, number" value={q} onChange={(e) => setQ(e.target.value)} /></div>}>
        {isLoading ? <p className="p-4 text-fg-muted">Loading…</p> : shown.length === 0 ? <EmptyState icon={FileSignature} title="No agreements here" body="Make one with the button above." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-body">
              <thead>
                <tr className="text-micro uppercase tracking-wide text-fg-subtle border-b border-line">
                  <th className="px-4 py-2 text-left font-semibold">Driver</th>
                  <th className="px-2 py-2 text-left font-semibold">Agreement</th>
                  <th className="px-2 py-2 text-left font-semibold hidden md:table-cell">Car and rate</th>
                  <th className="px-2 py-2 text-left font-semibold">Status</th>
                  <th className="px-4 py-2 text-right font-semibold">Files</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((a) => (
                  <tr key={a.id} className="border-b border-line last:border-0 align-top">
                    <td className="px-4 py-2"><p className="font-medium">{a.driver_name}</p><p className="text-caption text-fg-muted">{a.driver_phone ?? '—'}</p></td>
                    <td className="px-2 py-2"><p className="tabular-nums">{a.number}</p><p className="text-caption text-fg-muted">{CONTRACT_LANGS.find((l) => l.key === a.lang)?.label} · {dmy(a.created_at)} · {a.application_id ? 'from an application' : 'made here'}</p></td>
                    <td className="px-2 py-2 hidden md:table-cell"><p>{a.data.car?.plate ?? 'No car'}</p><p className="text-caption text-fg-muted">{rwf(a.data.rate)} {a.data.rhythm === 'daily' ? 'a day' : 'a week'} · from {a.data.startDate}</p></td>
                    <td className="px-2 py-2"><AgreementStatus a={a} /></td>
                    <td className="px-4 py-2">
                      <div className="flex flex-wrap justify-end gap-1">
                        <button className="btn-ghost" onClick={() => openAgreementFile(a.issued_file)}>Issued</button>
                        {a.signed_file && <button className="btn-ghost" onClick={() => openAgreementFile(a.signed_file!)}>Signed copy</button>}
                        {a.status !== 'replaced' && <UploadSigned a={a} label={a.signed_file ? 'Replace' : 'Upload signed'} />}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Box>

      {making && <MakeAgreementModal driverId={makeFor ?? undefined} onClose={() => { setMaking(false); if (makeFor) { const n = new URLSearchParams(params); n.delete('make'); setParams(n, { replace: true }); } }} />}
    </div>
  );
}

// ------------------------------------------------------------ making one

const EMPTY = {
  full_name: '', national_id: '', licence_number: '', licence_category: 'B', phone: '', phone_alt: '',
  district: '', sector: '', cell: '', village: '', address_detail: '', village_chief_name: '', village_chief_phone: '',
  emergency_name: '', emergency_relation: '', emergency_phone: '',
};

function MakeAgreementModal({ onClose, driverId: forDriver }: { onClose: () => void; driverId?: string }) {
  const qc = useQueryClient();
  const today = todayStr();
  const { data: drivers = [] } = useQuery({
    queryKey: ['agreement-drivers'],
    queryFn: async () => { const { data, error } = await supabase.rpc('agreement_drivers'); if (error) throw error; return (data ?? []) as WorkingDriver[]; },
  });
  const { data: cars = [] } = useQuery({
    queryKey: ['application-cars'],
    queryFn: async () => { const { data } = await supabase.rpc('application_cars'); return (data ?? []) as { id: string; plate_number: string; model: string | null }[]; },
  });
  const agreements = useDriverAgreements().data ?? [];

  const [who, setWho] = useState<'driver' | 'new' | null>(null);
  const [driverId, setDriverId] = useState('');
  const [f, setF] = useState(EMPTY);
  const [model, setModel] = useState<DriverModelKey>('solo_car');
  const [daily, setDaily] = useState(String(DRIVER_MODELS.solo_car.daily));
  const [restDay, setRestDay] = useState('sunday');
  const [start, setStart] = useState(today);
  const [rhythm, setRhythm] = useState<'daily' | 'weekly'>('daily');
  const [outside, setOutside] = useState(false);
  const [carId, setCarId] = useState('');
  const [money, setMoney] = useState<'none' | 'payment' | 'collateral'>('none');
  const [amount, setAmount] = useState('');
  const [paidOn, setPaidOn] = useState(today);
  const [lang, setLang] = useState<ContractLang>('rw');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k: keyof typeof EMPTY) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const m = DRIVER_MODELS[model];

  const pickDriver = (id: string) => {
    setDriverId(id);
    const d = drivers.find((x) => x.id === id);
    if (!d) return;
    const a = d.application ?? {};
    setF({
      ...EMPTY, full_name: d.full_name, phone: d.phone ?? '', phone_alt: d.phone_alt ?? '', licence_number: d.licence_number ?? a.licence_number ?? '',
      licence_category: a.licence_category ?? 'B', national_id: a.national_id ?? '', district: a.district ?? '', sector: a.sector ?? '', cell: a.cell ?? '',
      village: a.village ?? '', address_detail: a.address_detail ?? '', village_chief_name: a.village_chief_name ?? '', village_chief_phone: a.village_chief_phone ?? '',
      emergency_name: a.emergency_name ?? '', emergency_relation: a.emergency_relation ?? '', emergency_phone: a.emergency_phone ?? '',
    });
    const mk = (d.model && d.model in DRIVER_MODELS ? d.model : 'solo_car') as DriverModelKey;
    setModel(mk);
    setDaily(String(dailyRateOn(d as never, today) || DRIVER_MODELS[mk].daily));
    if (d.rest_day) setRestDay(d.rest_day);
    if (d.start_date) setStart(d.start_date);
    setCarId(cars.find((c) => c.plate_number === d.plate)?.id ?? '');
    if (Number(d.collateral_amount) > 0) { setMoney('collateral'); setAmount(String(Number(d.collateral_amount))); }
    if (a.lang) setLang(a.lang as ContractLang);
  };
  // Opened for one driver: pick them once their list has loaded.
  const [prefilled, setPrefilled] = useState(false);
  useEffect(() => {
    if (!forDriver || prefilled || !drivers.length || !cars.length) return;
    setPrefilled(true);
    if (drivers.some((x) => x.id === forDriver)) { setWho('driver'); pickDriver(forDriver); }
  }, [forDriver, prefilled, drivers, cars]);
  const already = driverId ? agreements.filter((a) => a.driver_id === driverId && a.status !== 'replaced') : [];

  const rate = Number(daily) || 0;
  const amt = Number(amount) || 0;
  const days = money === 'payment' && rate ? Math.floor(amt / rate) : 0;
  const from = paidOn > start ? paidOn : start;
  const car = cars.find((c) => c.id === carId) ?? null;
  const required: [keyof typeof EMPTY, string][] = [
    ['full_name', 'full name'], ['national_id', 'national ID'], ['licence_number', 'licence number'], ['licence_category', 'licence category'], ['phone', 'phone'],
    ['district', 'district'], ['sector', 'sector'], ['cell', 'cell'], ['village', 'village'], ['address_detail', 'exact location'],
    ['village_chief_phone', "village chief's phone"], ['emergency_name', 'contact if unreachable'], ['emergency_relation', 'their relation'], ['emergency_phone', "the contact's phone"],
  ];
  const missing = [
    ...required.filter(([k]) => !f[k].trim()).map(([, l]) => l),
    !(rate > 0) && 'daily rate', !start && 'start date', money !== 'none' && !(amt > 0) && 'the amount given',
  ].filter(Boolean) as string[];

  const make = async () => {
    setBusy(true); setErr('');
    try {
      const n = await supabase.rpc('next_driver_agreement_number');
      if (n.error) throw n.error;
      const tr = (s: string) => s.trim() || null;
      await issueDriverAgreement({
        lang, number: n.data as string, issuedOn: today,
        driver: {
          full_name: f.full_name.trim(), national_id: f.national_id.trim(), licence_number: f.licence_number.trim(), licence_category: f.licence_category.trim(),
          phone: f.phone.trim(), phone_alt: tr(f.phone_alt), district: f.district.trim(), sector: f.sector.trim(), cell: f.cell.trim(), village: f.village.trim(),
          address_detail: tr(f.address_detail), village_chief_name: tr(f.village_chief_name), village_chief_phone: tr(f.village_chief_phone),
          emergency_name: f.emergency_name.trim(), emergency_phone: f.emergency_phone.trim(), emergency_relation: f.emergency_relation.trim(),
        },
        car: car ? { plate: car.plate_number, model: car.model } : null,
        startDate: start, rate: rhythm === 'weekly' ? rate * (m.restDay ? 6 : 7) : rate, rhythm, outsideKigali: outside,
        collateral: money === 'collateral' ? amt : 0, firstPayment: money === 'payment' ? amt : 0,
        firstPaymentDays: days || null, firstPaymentFrom: days ? from : null, firstPaymentTo: days ? plusDays(from, days - 1) : null,
        defaultDays: 3, noticeDays: 7,
      }, { driverId: who === 'driver' ? driverId || null : null });
      qc.invalidateQueries({ queryKey: ['driver-agreements'] });
      onClose();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };

  const choice = (on: boolean) => `rounded-lg border px-3 h-9 text-body ${on ? 'border-accent bg-accent/10 font-semibold' : 'border-line hover:bg-hover'}`;
  const field = (k: keyof typeof EMPTY, l: string, req = true, props: Record<string, unknown> = {}) => (
    <label className="block"><span className="text-caption text-fg-muted">{l}{req && <span className="text-danger"> *</span>}</span>
      <input className="input mt-1 h-9" value={f[k]} onChange={(e) => set(k)(e.target.value)} {...props} /></label>
  );
  const sorted = useMemo(() => drivers, [drivers]);

  return (
    <Modal open onClose={onClose} maxWidth="max-w-3xl" title="Make a driver agreement" subtitle="Fill in the driver and the terms. The PDF comes out signed and stamped by Kivu Ride, ready for the driver to sign.">
      <div className="space-y-4">
        <section className="space-y-2">
          <p className="text-caption font-semibold text-fg-muted">Who is it for?</p>
          <div className="flex flex-wrap gap-1.5">
            <button className={choice(who === 'driver')} onClick={() => setWho('driver')}>A driver already working</button>
            <button className={choice(who === 'new')} onClick={() => { setWho('new'); setDriverId(''); setF(EMPTY); }}>Someone else (fill everything in)</button>
          </div>
          {who === 'driver' && (
            <select className="input h-9 max-w-md" value={driverId} onChange={(e) => pickDriver(e.target.value)}>
              <option value="">Choose the driver…</option>
              {sorted.map((d) => <option key={d.id} value={d.id}>{d.full_name}{d.plate ? ` · ${d.plate}` : ''}{d.application ? '' : ' · no application'}</option>)}
            </select>
          )}
          {who === 'driver' && driverId && <p className="text-caption text-fg-muted">Filled in from Kivu Daily{drivers.find((d) => d.id === driverId)?.application ? ' and their application' : ''}. Check it and complete what's missing.</p>}
          {already.length > 0 && <div className="space-y-1"><p className="text-caption text-attention">They already have an agreement on file. A new one in the same language replaces it if it isn't signed yet.</p>{already.map((a) => <AgreementRow key={a.id} a={a} />)}</div>}
        </section>

        {who && (who === 'new' || driverId) && <>
          <section className="space-y-2">
            <p className="text-caption font-semibold text-fg-muted">The driver</p>
            <div className="grid sm:grid-cols-3 gap-2">
              {field('full_name', 'Full name')}
              {field('national_id', 'National ID')}
              {field('phone', 'Phone')}
              {field('licence_number', 'Licence number')}
              {field('licence_category', 'Licence category')}
              {field('phone_alt', 'Other phone', false)}
            </div>
          </section>
          <section className="space-y-2">
            <p className="text-caption font-semibold text-fg-muted">Where they live, and who to call</p>
            <div className="grid sm:grid-cols-4 gap-2">
              {field('district', 'District')}{field('sector', 'Sector')}{field('cell', 'Cell')}{field('village', 'Village')}
            </div>
            <div className="grid sm:grid-cols-3 gap-2">
              <div className="sm:col-span-3">{field('address_detail', 'Exact location', true, { placeholder: 'House, street, landmark' })}</div>
              {field('village_chief_name', "Village chief's name", false)}
              {field('village_chief_phone', "Village chief's phone")}
              <span />
              {field('emergency_name', 'If unreachable, call')}
              {field('emergency_relation', 'Their relation')}
              {field('emergency_phone', 'Their phone')}
            </div>
          </section>
          <section className="space-y-2">
            <p className="text-caption font-semibold text-fg-muted">The work and the pay</p>
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(DRIVER_MODELS) as DriverModelKey[]).map((k) => <button key={k} className={choice(model === k)} onClick={() => { setModel(k); setDaily(String(DRIVER_MODELS[k].daily)); }}>{DRIVER_MODELS[k].label} · {rwf(DRIVER_MODELS[k].daily)}/day</button>)}
            </div>
            <div className="grid sm:grid-cols-4 gap-2">
              <label className="block"><span className="text-caption text-fg-muted">Daily rate (RWF) <span className="text-danger">*</span></span><input className="input mt-1 h-9 tabular-nums" inputMode="numeric" value={daily} onChange={(e) => setDaily(e.target.value.replace(/\D/g, ''))} /></label>
              <label className="block"><span className="text-caption text-fg-muted">Start date <span className="text-danger">*</span></span><DateInput value={start} onChange={setStart} /></label>
              {m.restDay && <label className="block"><span className="text-caption text-fg-muted">Rest day</span><select className="input mt-1 h-9 capitalize" value={restDay} onChange={(e) => setRestDay(e.target.value)}>{DAYS.map((d) => <option key={d} value={d}>{d}</option>)}</select></label>}
              <label className="block"><span className="text-caption text-fg-muted">Car</span>
                <select className="input mt-1 h-9" value={carId} onChange={(e) => setCarId(e.target.value)}>
                  <option value="">No car yet</option>
                  {cars.map((c) => <option key={c.id} value={c.id}>{c.plate_number}{c.model ? ` · ${c.model}` : ''}</option>)}
                </select></label>
            </div>
            <div className="flex flex-wrap items-center gap-1.5"><span className="text-caption text-fg-muted mr-1">Pays</span>
              <button className={choice(rhythm === 'daily')} onClick={() => setRhythm('daily')}>Every day</button>
              <button className={choice(rhythm === 'weekly')} onClick={() => setRhythm('weekly')}>Every week ({rwf(rate * (m.restDay ? 6 : 7))})</button>
              <span className="text-caption text-fg-muted ml-3 mr-1">Outside Kigali</span>
              <button className={choice(!outside)} onClick={() => setOutside(false)}>Not allowed</button>
              <button className={choice(outside)} onClick={() => setOutside(true)}>Allowed</button>
            </div>
          </section>
          <section className="space-y-2">
            <p className="text-caption font-semibold text-fg-muted">Money given at the start</p>
            <div className="flex flex-wrap items-end gap-1.5">
              <button className={choice(money === 'none')} onClick={() => setMoney('none')}>Nothing</button>
              <button className={choice(money === 'payment')} onClick={() => setMoney('payment')}>A payment</button>
              <button className={choice(money === 'collateral')} onClick={() => setMoney('collateral')}>Collateral</button>
              {money !== 'none' && <>
                <label className="block ml-2"><span className="text-caption text-fg-muted">Amount (RWF)</span><input className="input mt-1 h-9 w-36 text-right tabular-nums" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} /></label>
                <label className="block"><span className="text-caption text-fg-muted">Given on</span><DateInput value={paidOn} onChange={setPaidOn} /></label>
              </>}
            </div>
            {money === 'payment' && amt > 0 && rate > 0 && <p className="text-caption text-fg-muted">The agreement says it covers <b className="text-fg">{days} day{days === 1 ? '' : 's'}</b>{days ? `, ${from} to ${plusDays(from, days - 1)}` : ''}. This only writes the agreement: record the money itself on the driver as usual.</p>}
          </section>
          <section className="flex flex-wrap items-center gap-1.5">
            <span className="text-caption font-semibold text-fg-muted mr-1">Agreement in</span>
            {CONTRACT_LANGS.map((l) => <button key={l.key} onClick={() => setLang(l.key)} className={choice(lang === l.key)}>{l.label}</button>)}
          </section>
          {missing.length > 0 && <p className="rounded-lg border border-attention/40 bg-attention/5 px-3 py-2 text-caption"><b>Still to fill in:</b> {missing.join(', ')}.</p>}
          {err && <p className="text-caption text-danger">{err}</p>}
        </>}

        <div className="flex justify-end gap-2 pt-2 border-t border-line-muted">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!who || (who === 'driver' && !driverId) || missing.length > 0 || busy} onClick={make}><FileSignature size={14} /> {busy ? 'Making the PDF…' : 'Make the agreement'}</button>
        </div>
      </div>
    </Modal>
  );
}

export type { DriverAgreement };
