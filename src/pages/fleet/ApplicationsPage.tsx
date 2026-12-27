import { ReactNode, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ClipboardList, Copy, ExternalLink, FileSignature, Phone, Play, Search, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAccess } from '../../os/access';
import { todayStr } from '../../lib/utils';
import { Box, EmptyState, Label, PageHeader, rwf, StatCard, StatGrid, Tone } from '../../ui/kit';
import Modal from '../../components/Modal';
import DateInput from '../../components/DateInput';
import { CONTRACT_LANGS, ContractData, ContractLang } from '../../lib/driverContractPdf';
import { AgreementRow, issueDriverAgreement, useDriverAgreements } from '../../lib/driverAgreements';
import { DRIVER_MODELS, offeredModels } from '../../lib/fleet';
import { EntityLink } from '../../os/EntityLink';
import { Applicant, seesSuccess, useSuccessBoard } from '../../lib/success';

type DriverModelKey = keyof typeof DRIVER_MODELS;

// Fleet -> Applications. Drivers apply themselves on /apply; Fleet reviews
// each one (documents included), accepts it, then "Start working" makes them
// a driver: a car, the first money (a payment spread over the days, or
// collateral set aside), the open Recovery week from their start day, and the
// agreement PDF in the language they choose.

type Status = 'new' | 'reviewing' | 'missing' | 'accepted' | 'rejected' | 'started';
interface App {
  id: string; submitted_at: string; status: Status; lang: ContractLang;
  full_name: string; phone: string; phone_alt: string | null; email: string | null; date_of_birth: string | null;
  national_id: string; licence_number: string; licence_category: string; licence_expiry: string | null;
  district: string; sector: string; cell: string; village: string; address_detail: string;
  village_chief_name: string | null; village_chief_phone: string;
  emergency_name: string; emergency_phone: string; emergency_relation: string;
  years_driving: number | null; other_apps: string | null; heard_from: string | null;
  files: Partial<Record<'id_front' | 'id_back' | 'licence_front' | 'licence_back' | 'photo', string>>;
  agreement_name: string; agreement_at: string; review_note: string | null; reviewed_at: string | null;
  driver_id: string | null; contract_number: string | null; contract_terms: Terms | null; started_at: string | null;
}
interface Terms {
  model: DriverModelKey; shift: 'day' | 'night' | 'full' | null; rest_day: string | null; vehicle_id: string | null; start_date: string; daily: number;
  rhythm: 'daily' | 'weekly'; outside_kigali: boolean; lang: ContractLang;
  money: { kind: 'payment' | 'collateral' | 'none'; amount: number | null; date: string; method: 'momo' | 'bank' | null; bank: string | null };
  plate?: string | null; model_name?: string | null; issued_on?: string;
}

const STATUS: Record<Status, { label: string; tone: Tone }> = {
  new: { label: 'New', tone: 'info' }, reviewing: { label: 'Reviewing', tone: 'attention' }, missing: { label: 'Missing something', tone: 'attention' },
  accepted: { label: 'Accepted', tone: 'success' }, rejected: { label: 'Rejected', tone: 'danger' }, started: { label: 'Working', tone: 'done' },
};
const FILE_LABEL = { id_front: 'ID front', id_back: 'ID back', licence_front: 'Licence front', licence_back: 'Licence back', photo: 'Face' } as const;
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const shiftDay = (d: string, n: number) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const dateShort = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function useApplications() {
  return useQuery({
    queryKey: ['driver-applications'],
    queryFn: async () => {
      // Cars come through application_cars(): the Call Center can't read drivers or vehicles themselves.
      const [a, v] = await Promise.all([
        supabase.from('driver_applications').select('*').order('submitted_at', { ascending: false }),
        supabase.rpc('application_cars'),
      ]);
      if (a.error) throw a.error;
      const cars = ((v.data ?? []) as { id: string; plate_number: string; model: string | null; drivers: { full_name: string; shift: string | null }[] }[]);
      return {
        apps: (a.data ?? []) as App[],
        cars: cars.map(({ id, plate_number, model }) => ({ id, plate_number, model })),
        onCars: cars.flatMap((c) => c.drivers.map((d, i) => ({ id: `${c.id}-${i}`, full_name: d.full_name, vehicle_id: c.id, shift: d.shift, stage: 'active' }))),
      };
    },
  });
}

export default function ApplicationsPage() {
  const access = useAccess();
  const { data, isLoading } = useApplications();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<'open' | Status>('open');
  const [q, setQ] = useState('');
  const openId = params.get('app');
  const apps = data?.apps ?? [];
  // The first call of the person in charge of driver success, before Placide decides.
  const calls = new Map((useSuccessBoard(seesSuccess(access)).data?.applicants ?? []).map((x: Applicant) => [x.id, x]));
  const count = (s: Status) => apps.filter((a) => a.status === s).length;
  const shown = apps
    .filter((a) => (tab === 'open' ? ['new', 'reviewing', 'missing', 'accepted'].includes(a.status) : a.status === tab))
    .filter((a) => !q || `${a.full_name} ${a.phone} ${a.national_id}`.toLowerCase().includes(q.toLowerCase().trim()));
  const open = apps.find((a) => a.id === openId) ?? null;
  const close = () => { params.delete('app'); setParams(params, { replace: true }); };

  return (
    <div className="space-y-4">
      <PageHeader icon={ClipboardList} title="Applications"
        subtitle={<>Drivers apply themselves at <a className="link" href="/apply" target="_blank" rel="noreferrer">{window.location.host}/apply</a>. Review each one, accept it, then start them working.</>}
        actions={<button className="btn-ghost" onClick={() => navigator.clipboard?.writeText(`${window.location.origin}/apply`)}><Copy size={14} /> Copy the link</button>} />

      <StatGrid cols={4}>
        <StatCard label="To review" value={count('new') + count('reviewing')} tone={count('new') ? 'attention' : undefined} sub={`${count('new')} new`} />
        <StatCard label="Missing something" value={count('missing')} />
        <StatCard label="Ready to start" value={count('accepted')} tone={count('accepted') ? 'success' : undefined} />
        <StatCard label="Started working" value={count('started')} />
      </StatGrid>

      <Box padded={false}
        title={<div className="flex flex-wrap items-center gap-1">
          {([['open', 'Open'], ['new', 'New'], ['missing', 'Missing'], ['accepted', 'Accepted'], ['started', 'Working'], ['rejected', 'Rejected']] as const).map(([key, label]) => (
            <button key={key} onClick={() => setTab(key)} className={`px-3 h-8 rounded-[10px] text-sm font-medium ${tab === key ? 'bg-navy-800 text-white dark:bg-white/15' : 'text-fg-muted hover:bg-hover'}`}>
              {label}{key !== 'open' && <span className="ml-1 opacity-70">{count(key)}</span>}
            </button>
          ))}
        </div>}
        right={<div className="relative"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" /><input className="input pl-8 h-8 w-44" placeholder="Name, phone or ID" value={q} onChange={(e) => setQ(e.target.value)} /></div>}>
        {isLoading ? <p className="p-4 text-fg-muted">Loading…</p> : shown.length === 0 ? <EmptyState icon={ClipboardList} title="No applications here" body="Share the /apply link with drivers; what they send shows here." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-body">
              <thead>
                <tr className="text-micro uppercase tracking-wide text-fg-subtle border-b border-line">
                  <th className="px-4 py-2 text-left font-semibold">Applicant</th>
                  <th className="px-2 py-2 text-left font-semibold">Phone</th>
                  <th className="px-2 py-2 text-left font-semibold hidden md:table-cell">Lives in</th>
                  <th className="px-2 py-2 text-left font-semibold hidden sm:table-cell">Applied</th>
                  <th className="px-4 py-2 text-right font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((a) => (
                  <tr key={a.id} className="border-b border-line-muted hover:bg-hover cursor-pointer" onClick={() => setParams({ app: a.id })}>
                    <td className="px-4 py-2"><p className="font-medium">{a.full_name}</p><p className="text-caption text-fg-muted">Licence {a.licence_category} · {a.years_driving != null ? `${a.years_driving} yrs driving` : 'experience not given'}</p></td>
                    <td className="px-2 py-2 tabular-nums whitespace-nowrap">{a.phone}</td>
                    <td className="px-2 py-2 hidden md:table-cell text-fg-muted">{a.sector}, {a.district}</td>
                    <td className="px-2 py-2 hidden sm:table-cell text-fg-muted whitespace-nowrap">{dateShort(a.submitted_at)}</td>
                    <td className="px-4 py-2 text-right">{calls.get(a.id)?.verdict && <Label tone={calls.get(a.id)!.verdict === 'good' ? 'success' : 'neutral'}>{calls.get(a.id)!.verdict === 'good' ? 'Good at the first call' : 'Not good at the first call'}</Label>} <Label tone={STATUS[a.status].tone}>{STATUS[a.status].label}</Label></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Box>

      {open && data && <ApplicationModal app={open} cars={data.cars} onCars={data.onCars} onClose={close} />}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="min-w-0"><p className="text-micro uppercase tracking-wide text-fg-subtle">{label}</p><div className="text-body font-medium break-words">{children || '—'}</div></div>;
}

function useSignedUrls(files: App['files']) {
  return useQuery({
    queryKey: ['application-files', files],
    queryFn: async () => {
      const out: Record<string, string> = {};
      for (const [k, path] of Object.entries(files)) {
        if (!path) continue;
        const { data } = await supabase.storage.from('driver-applications').createSignedUrl(path, 3600);
        if (data?.signedUrl) out[k] = data.signedUrl;
      }
      return out;
    },
    staleTime: 30 * 60 * 1000,
  });
}

function ApplicationModal({ app, cars, onCars, onClose }: { app: App; cars: { id: string; plate_number: string; model: string | null }[]; onCars: { id: string; full_name: string; vehicle_id: string | null; shift: string | null; stage: string }[]; onClose: () => void }) {
  const qc = useQueryClient();
  const access = useAccess();
  const urls = useSignedUrls(app.files).data ?? {};
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState<null | 'missing' | 'rejected'>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const [lang, setLang] = useState<ContractLang>(app.contract_terms?.lang ?? app.lang);

  useEffect(() => { // opening a new application marks it as being reviewed
    if (app.status === 'new') supabase.rpc('review_driver_application', { p_id: app.id, p_status: 'reviewing' }).then(() => qc.invalidateQueries({ queryKey: ['driver-applications'] }));
  }, [app.id, app.status, qc]);

  const review = async (status: 'accepted' | 'missing' | 'rejected' | 'reviewing', n?: string) => {
    setSaving(true); setError('');
    const { error: e } = await supabase.rpc('review_driver_application', { p_id: app.id, p_status: status, p_note: n ?? null });
    setSaving(false);
    if (e) { setError(e.message); return; }
    setAsking(null); setNote('');
    qc.invalidateQueries({ queryKey: ['driver-applications'] });
  };

  const tel = (p: string) => <a className="link tabular-nums inline-flex items-center gap-1" href={`tel:${p.replace(/[^\d+]/g, '')}`}><Phone size={12} />{p}</a>;
  const wa = (p: string) => { const d = p.replace(/\D/g, ''); return `https://wa.me/${d.startsWith('250') ? d : `250${d.replace(/^0/, '')}`}`; };

  return (
    <Modal open onClose={onClose} title={app.full_name} subtitle={<>Applied {dateShort(app.submitted_at)} · <Label tone={STATUS[app.status].tone}>{STATUS[app.status].label}</Label>{app.contract_number ? ` · Agreement ${app.contract_number}` : ''}</>} maxWidth="max-w-3xl">
      <div className="space-y-4">
        {app.review_note && app.status !== 'started' && <p className="rounded-lg bg-inset px-3 py-2 text-caption"><b>{app.status === 'rejected' ? 'Why rejected' : 'Asked for'}:</b> {app.review_note}</p>}

        <section className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <Row label="Phone"><div className="space-y-0.5">{tel(app.phone)} <a className="link text-caption ml-1" href={wa(app.phone)} target="_blank" rel="noreferrer">WhatsApp</a>{app.phone_alt && <div>{tel(app.phone_alt)}</div>}</div></Row>
          <Row label="Email">{app.email}</Row>
          <Row label="Born">{app.date_of_birth}</Row>
          <Row label="National ID">{app.national_id}</Row>
          <Row label="Licence">{app.licence_number} · {app.licence_category}{app.licence_expiry ? ` · until ${app.licence_expiry}` : ''}</Row>
          <Row label="Experience">{app.years_driving != null ? `${app.years_driving} years` : ''}{app.other_apps ? ` · ${app.other_apps}` : ''}</Row>
          <Row label="Lives at">{app.village}, {app.cell}, {app.sector}, {app.district}</Row>
          <Row label="Exact location">{app.address_detail}</Row>
          <Row label="Village chief">{app.village_chief_name ? `${app.village_chief_name}, ` : ''}{tel(app.village_chief_phone)}</Row>
          <Row label="If unreachable">{app.emergency_name} ({app.emergency_relation}) {tel(app.emergency_phone)}</Row>
          <Row label="Heard from">{app.heard_from}</Row>
          <Row label="Accepted the terms">“{app.agreement_name}” · {dateShort(app.agreement_at)}</Row>
        </section>

        <section>
          <p className="text-caption font-semibold text-fg-muted mb-1.5">Documents</p>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {(Object.keys(FILE_LABEL) as (keyof typeof FILE_LABEL)[]).map((k) => (
              <a key={k} href={urls[k]} target="_blank" rel="noreferrer" className={`block rounded-lg border border-line overflow-hidden ${urls[k] ? 'hover:border-accent' : 'pointer-events-none opacity-50'}`}>
                <div className="aspect-[4/3] bg-inset flex items-center justify-center">
                  {urls[k] ? (app.files[k]?.endsWith('.pdf') ? <span className="text-caption">PDF</span> : <img src={urls[k]} alt={FILE_LABEL[k]} className="h-full w-full object-cover" />) : <span className="text-caption text-fg-subtle">Not sent</span>}
                </div>
                <p className="px-2 py-1 text-caption flex items-center justify-between">{FILE_LABEL[k]}{urls[k] && <ExternalLink size={11} />}</p>
              </a>
            ))}
          </div>
        </section>

        {error && <p className="text-caption text-danger">{error}</p>}

        {app.status === 'started' ? (
          <section className="rounded-lg border border-line p-3 space-y-2">
            <p className="text-body">Working since {app.contract_terms?.start_date}{app.contract_terms?.plate ? ` on ${app.contract_terms.plate}` : ''}. {app.driver_id && access.in('fleet', 'it') && <EntityLink type="driver" id={app.driver_id} label="Open the driver" />}</p>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-caption text-fg-muted">Agreement in</span>
              {CONTRACT_LANGS.map((l) => <button key={l.key} onClick={() => setLang(l.key)} className={`rounded-lg border px-3 h-8 text-sm ${lang === l.key ? 'border-accent bg-accent/10 font-semibold' : 'border-line hover:bg-hover'}`}>{l.label}</button>)}
              <GenerateButton app={app} lang={lang} />
            </div>
            <StoredAgreements appId={app.id} />
          </section>
        ) : asking ? (
          <section className="space-y-2">
            <textarea className="input min-h-[64px]" autoFocus placeholder={asking === 'missing' ? 'What is missing (e.g. the ID back photo is blurry)' : 'Why it is rejected'} value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="flex justify-end gap-2">
              <button className="btn-ghost" onClick={() => setAsking(null)}>Cancel</button>
              <button className="btn-primary" disabled={saving || !note.trim()} onClick={() => review(asking, note)}>{asking === 'missing' ? 'Save what is missing' : 'Reject'}</button>
            </div>
            {asking === 'missing' && <p className="text-caption text-fg-muted">Call or WhatsApp the driver to tell them; they can send a new application with the right documents.</p>}
          </section>
        ) : (
          <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-line-muted">
            <button className="btn-ghost text-danger" onClick={() => setAsking('rejected')}><X size={14} /> Reject</button>
            <button className="btn-ghost" onClick={() => setAsking('missing')}>Ask for something missing</button>
            {app.status !== 'accepted'
              ? <button className="btn-primary" disabled={saving} onClick={() => review('accepted')}><Check size={14} /> Accept</button>
              : <button className="btn-primary" onClick={() => setStarting(true)}><Play size={14} /> Start working</button>}
          </div>
        )}
      </div>
      {starting && <StartModal app={app} cars={cars} onCars={onCars} onClose={() => setStarting(false)} />}
    </Modal>
  );
}

/** Builds the agreement from the application and what Start working recorded. */
async function buildContract(app: App, lang: ContractLang): Promise<{ data: ContractData; signing: { signature: string | null; stamp: string | null } }> {
  const t = app.contract_terms!;
  const [settings, signing] = await Promise.all([
    supabase.rpc('agreement_company'),
    supabase.from('company_signing').select('key, image'),
  ]);
  const s = settings.data ?? {} as Record<string, string | null>;
  const img = Object.fromEntries((signing.data ?? []).map((r: { key: string; image: string }) => [r.key, r.image]));
  const amount = Number(t.money.amount ?? 0);
  const days = t.money.kind === 'payment' && t.daily ? Math.floor(amount / t.daily) : 0;
  const from = t.money.kind === 'payment' ? (t.money.date > t.start_date ? t.money.date : t.start_date) : null;
  return {
    data: {
      lang, number: app.contract_number!, issuedOn: t.issued_on ?? todayStr(),
      company: { legal_name: s.legal_name ?? 'KIVU RIDE Ltd', tin: s.tin ?? '', address: s.address ?? 'Kigali, Rwanda', phone: s.phone ?? '', email: s.email ?? '', website: s.website ?? '' },
      driver: {
        full_name: app.full_name, national_id: app.national_id, licence_number: app.licence_number, licence_category: app.licence_category,
        phone: app.phone, phone_alt: app.phone_alt, district: app.district, sector: app.sector, cell: app.cell, village: app.village, address_detail: app.address_detail,
        village_chief_name: app.village_chief_name, village_chief_phone: app.village_chief_phone,
        emergency_name: app.emergency_name, emergency_phone: app.emergency_phone, emergency_relation: app.emergency_relation,
      },
      car: t.plate ? { plate: t.plate, model: t.model_name ?? null } : null,
      startDate: t.start_date, rate: t.rhythm === 'weekly' ? t.daily * (t.rest_day ? 6 : 7) : t.daily, rhythm: t.rhythm, outsideKigali: !!t.outside_kigali,
      collateral: t.money.kind === 'collateral' ? amount : 0, firstPayment: t.money.kind === 'payment' ? amount : 0,
      firstPaymentDays: days || null, firstPaymentFrom: days && from ? from : null, firstPaymentTo: days && from ? shiftDay(from, days - 1) : null,
      defaultDays: 3, noticeDays: 7,
    },
    signing: { signature: img.md_signature ?? null, stamp: img.company_stamp ?? null },
  };
}

/** Issues the agreement (signed and stamped), keeps it on file and downloads it. */
function GenerateButton({ app, lang }: { app: App; lang: ContractLang }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <>
      <button className="btn-primary" disabled={busy || !app.contract_terms} onClick={async () => {
        setBusy(true); setError('');
        try {
          const { data } = await buildContract(app, lang);
          await issueDriverAgreement(data, { driverId: app.driver_id, applicationId: app.id });
          qc.invalidateQueries({ queryKey: ['driver-agreements'] });
        } catch (e) { setError((e as Error).message); }
        setBusy(false);
      }}><FileSignature size={14} /> {busy ? 'Making the PDF…' : 'Generate agreement'}</button>
      {error && <span className="text-caption text-danger">{error}</span>}
    </>
  );
}

/** The agreements issued for this application, with the signed copies. */
function StoredAgreements({ appId }: { appId: string }) {
  const { data = [] } = useDriverAgreements();
  const mine = data.filter((a) => a.application_id === appId && a.status !== 'replaced');
  if (!mine.length) return <p className="text-caption text-fg-muted">Generate the agreement: it is kept here, already signed and stamped. Once the driver signs it, upload the signed copy.</p>;
  return <div className="space-y-1.5">{mine.map((a) => <AgreementRow key={a.id} a={a} />)}</div>;
}

function StartModal({ app, cars, onCars, onClose }: { app: App; cars: { id: string; plate_number: string; model: string | null }[]; onCars: { id: string; full_name: string; vehicle_id: string | null; shift: string | null; stage: string }[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [model, setModel] = useState<DriverModelKey>('solo_car');
  const m = DRIVER_MODELS[model];
  const [daily, setDaily] = useState(String(m.daily));
  const [vehicle, setVehicle] = useState('');
  const [shift, setShift] = useState<'day' | 'night'>('day');
  const [restDay, setRestDay] = useState('sunday');
  const [start, setStart] = useState(todayStr());
  const [rhythm, setRhythm] = useState<'daily' | 'weekly'>('daily');
  const [outside, setOutside] = useState(false);
  const [kind, setKind] = useState<'payment' | 'collateral' | 'none' | null>(null);
  const [amount, setAmount] = useState('');
  const [paidOn, setPaidOn] = useState(todayStr());
  const [method, setMethod] = useState<'momo' | 'bank'>('momo');
  const [bank, setBank] = useState('');
  const [lang, setLang] = useState<ContractLang>(app.lang);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [started, setStarted] = useState<App | null>(null);

  useEffect(() => { setDaily(String(DRIVER_MODELS[model].daily)); }, [model]);
  const rate = Number(daily) || 0;
  const amt = Number(amount) || 0;
  const days = kind === 'payment' && rate ? Math.floor(amt / rate) : 0;
  const from = paidOn > start ? paidOn : start;
  const shiftOf = m.wholeCar ? 'full' : shift;
  const busy = (id: string) => onCars.filter((d) => d.vehicle_id === id && d.stage !== 'inactive');
  const clash = vehicle ? busy(vehicle).some((d) => d.shift === 'full' || shiftOf === 'full' || d.shift === shiftOf) : false;
  const ready = rate > 0 && start && kind && (kind === 'none' || amt > 0) && (kind !== 'payment' || method === 'momo' || bank.trim()) && !clash;

  const save = async () => {
    setSaving(true); setError('');
    const terms = {
      model, shift: vehicle ? shiftOf : null, rest_day: m.restDay ? restDay : null, vehicle_id: vehicle || null, start_date: start, daily: rate,
      rhythm, outside_kigali: outside, lang,
      money: { kind, amount: kind === 'none' ? null : amt, date: paidOn, method: kind === 'payment' ? method : null, bank: kind === 'payment' && method === 'bank' ? bank.trim() : null },
    };
    const { error: e } = await supabase.rpc('start_driver_from_application', { p_id: app.id, p: terms });
    if (e) { setSaving(false); setError(e.message); return; }
    const { data } = await supabase.from('driver_applications').select('*').eq('id', app.id).single();
    setSaving(false);
    qc.invalidateQueries({ queryKey: ['driver-applications'] });
    qc.invalidateQueries({ queryKey: ['recovery-week'] });
    setStarted(data as App);
  };

  const choice = (on: boolean) => `rounded-lg border px-3 h-9 text-body ${on ? 'border-accent bg-accent/10 font-semibold' : 'border-line hover:bg-hover'}`;

  if (started) return (
    <Modal open onClose={onClose} title={`${app.full_name} is working`} subtitle={`Agreement ${started.contract_number}`}>
      <div className="space-y-3">
        <p className="text-body">They are now a driver{started.contract_terms?.plate ? ` on ${started.contract_terms.plate}` : ''} from {start}, and in the open Recovery week from that day. {kind === 'payment' ? `The ${rwf(amt)} is recorded as a payment (not confirmed until Administration).` : kind === 'collateral' ? `The ${rwf(amt)} collateral is set aside on the driver.` : ''}</p>
        <div className="flex flex-wrap items-center gap-2">
          {CONTRACT_LANGS.map((l) => <button key={l.key} onClick={() => setLang(l.key)} className={choice(lang === l.key)}>{l.label}</button>)}
        </div>
        <div className="flex justify-end gap-2"><button className="btn-ghost" onClick={onClose}>Close</button><GenerateButton app={started} lang={lang} /></div>
      </div>
    </Modal>
  );

  return (
    <Modal open onClose={onClose} title={`Start ${app.full_name} working`} subtitle="Their car, their rate and the first money. Then the agreement." maxWidth="max-w-2xl">
      <div className="space-y-4">
        <section className="space-y-2">
          <p className="text-caption font-semibold text-fg-muted">How they work</p>
          <div className="flex flex-wrap gap-1.5">
            {offeredModels().map((k) => <button key={k} className={choice(model === k)} onClick={() => setModel(k)}>{DRIVER_MODELS[k].label} · {rwf(DRIVER_MODELS[k].daily)}/day</button>)}
          </div>
          <div className="grid sm:grid-cols-3 gap-2">
            <label className="block"><span className="text-caption text-fg-muted">Daily rate (RWF)</span><input className="input h-9 tabular-nums" inputMode="numeric" value={daily} onChange={(e) => setDaily(e.target.value.replace(/\D/g, ''))} /></label>
            <label className="block"><span className="text-caption text-fg-muted">Start date</span><DateInput value={start} onChange={setStart} /></label>
            {m.restDay && <label className="block"><span className="text-caption text-fg-muted">Rest day</span>
              <select className="input h-9 capitalize" value={restDay} onChange={(e) => setRestDay(e.target.value)}>{DAYS.map((d) => <option key={d} value={d}>{d}</option>)}</select></label>}
          </div>
          <div className="flex flex-wrap items-center gap-1.5"><span className="text-caption text-fg-muted mr-1">Pays</span>
            <button className={choice(rhythm === 'daily')} onClick={() => setRhythm('daily')}>Every day</button>
            <button className={choice(rhythm === 'weekly')} onClick={() => setRhythm('weekly')}>Every week ({rwf(rate * (m.restDay ? 6 : 7))})</button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5"><span className="text-caption text-fg-muted mr-1">Outside Kigali</span>
            <button className={choice(!outside)} onClick={() => setOutside(false)}>Not allowed</button>
            <button className={choice(outside)} onClick={() => setOutside(true)}>Allowed</button>
          </div>
        </section>

        <section className="space-y-2">
          <p className="text-caption font-semibold text-fg-muted">The car</p>
          <div className="flex flex-wrap gap-2">
            <select className="input h-9 w-60" value={vehicle} onChange={(e) => setVehicle(e.target.value)}>
              <option value="">No car yet</option>
              {cars.map((c) => { const on = busy(c.id); return <option key={c.id} value={c.id}>{c.plate_number}{c.model ? ` · ${c.model}` : ''}{on.length ? ` · ${on.map((d) => `${d.full_name.split(' ')[0]} (${d.shift ?? '?'})`).join(', ')}` : ' · free'}</option>; })}
            </select>
            {vehicle && !m.wholeCar && (['day', 'night'] as const).map((s) => <button key={s} className={choice(shift === s)} onClick={() => setShift(s)}>{s === 'day' ? 'Day shift' : 'Night shift'}</button>)}
          </div>
          {clash && <p className="text-caption text-danger">That car already has a driver on that shift. Choose another car or shift.</p>}
        </section>

        <section className="space-y-2">
          <p className="text-caption font-semibold text-fg-muted">Money given at the start</p>
          <div className="flex flex-wrap gap-1.5">
            <button className={choice(kind === 'payment')} onClick={() => setKind('payment')}>A payment</button>
            <button className={choice(kind === 'collateral')} onClick={() => setKind('collateral')}>Collateral</button>
            <button className={choice(kind === 'none')} onClick={() => setKind('none')}>Nothing</button>
          </div>
          {kind && kind !== 'none' && (
            <div className="flex flex-wrap items-end gap-2">
              <label className="block"><span className="text-caption text-fg-muted">Amount (RWF)</span><input className="input h-9 w-36 text-right tabular-nums" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} /></label>
              <label className="block"><span className="text-caption text-fg-muted">Given on</span><DateInput value={paidOn} onChange={setPaidOn} /></label>
              {kind === 'payment' && <>
                <button className={choice(method === 'momo')} onClick={() => setMethod('momo')}>MoMo</button>
                <button className={choice(method === 'bank')} onClick={() => setMethod('bank')}>Bank</button>
                {method === 'bank' && <input className="input h-9 w-36" placeholder="Which bank" value={bank} onChange={(e) => setBank(e.target.value)} />}
              </>}
            </div>
          )}
          {kind === 'payment' && amt > 0 && rate > 0 && (
            <p className="text-caption text-fg-muted">Spread over the days at {rwf(rate)}: covers <b className="text-fg">{days} day{days === 1 ? '' : 's'}</b>{days ? `, ${from} to ${shiftDay(from, days - 1)}` : ''}{amt % rate ? ` and ${rwf(amt % rate)} towards the next day` : ''}.</p>
          )}
          {kind === 'collateral' && amt > 0 && <p className="text-caption text-fg-muted">Set aside on the driver; it pays no day. Daily payments are recorded each day as usual.</p>}
        </section>

        <section className="flex flex-wrap items-center gap-1.5">
          <span className="text-caption font-semibold text-fg-muted mr-1">Agreement in</span>
          {CONTRACT_LANGS.map((l) => <button key={l.key} onClick={() => setLang(l.key)} className={choice(lang === l.key)}>{l.label}</button>)}
        </section>

        {error && <p className="text-caption text-danger">{error}</p>}
        <div className="flex justify-end gap-2 pt-2 border-t border-line-muted">
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!ready || saving} onClick={save}><Play size={14} /> {saving ? 'Starting…' : 'Start working'}</button>
        </div>
      </div>
    </Modal>
  );
}
