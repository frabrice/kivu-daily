import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Download, Eye, EyeOff, Plus, Receipt, Search, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { todayStr } from '../../lib/utils';
import { companyAndSigning } from '../../lib/driverAgreements';
import { receiptBlob, reasonEn, RECEIPT_REASONS, type ReceiptData, type ReceiptReason } from '../../lib/receiptPdf';
import { PdfPreview, saveBlob } from '../../components/legal/ContractPreview';
import Modal from '../../components/Modal';
import DateInput from '../../components/DateInput';
import { EmptyState, Label, PageHeader, rwf, StatCard, StatGrid } from '../../ui/kit';

// Recovery → Receipts: proof of payment for whoever pays Kivu Ride, mostly a
// driver's first deposit. Fill in who paid, when, how much and why; the PDF
// receipt comes out branded and numbered, with a QR code anyone can scan to
// check it is real. Every receipt is kept here; a wrong one is voided, never
// deleted. A receipt doesn't record the money: record the payment in
// Recovery as usual.

interface ReceiptRow {
  id: string; number: string; code: string; driver_id: string | null; payer_name: string; payer_phone: string | null; plate: string | null;
  paid_on: string; amount: number; method: 'momo' | 'bank'; bank_name: string | null; reference: string | null; reason: ReceiptReason; note: string | null;
  status: 'issued' | 'voided'; void_reason: string | null; voided_at: string | null; created_at: string; created_by: string | null;
  maker: { full_name: string } | null;
}

const checkUrl = (r: { number: string; code: string }) => `${window.location.origin}/receipt/${encodeURIComponent(r.number)}?c=${r.code}`;

async function pdfOf(r: Omit<ReceiptRow, 'id' | 'created_by' | 'void_reason' | 'voided_at' | 'driver_id' | 'maker'> & { maker: { full_name: string } | null }, status: ReceiptData['status']) {
  const { company } = await companyAndSigning();
  return receiptBlob({
    number: r.number, code: r.code, payer_name: r.payer_name, payer_phone: r.payer_phone, plate: r.plate, paid_on: r.paid_on, amount: Number(r.amount),
    method: r.method, bank_name: r.bank_name, reference: r.reference, reason: r.reason, note: r.note,
    issued_on: r.created_at.slice(0, 10), issued_by: r.maker?.full_name ?? null, status, company, checkUrl: checkUrl(r),
  });
}

export default function ReceiptsPage() {
  const { data = [], isLoading } = useQuery({
    queryKey: ['receipts'],
    queryFn: async () => {
      const { data, error } = await supabase.from('receipts').select('*, maker:profiles!receipts_created_by_fkey(full_name)').order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as ReceiptRow[];
    },
  });
  const [q, setQ] = useState('');
  const [making, setMaking] = useState(false);
  const [voiding, setVoiding] = useState<ReceiptRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const shown = data.filter((r) => !q.trim() || `${r.number} ${r.payer_name} ${r.payer_phone ?? ''} ${r.reference ?? ''} ${r.plate ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  const month = todayStr().slice(0, 7);
  const live = data.filter((r) => r.status === 'issued');
  const thisMonth = live.filter((r) => r.paid_on.startsWith(month));
  const download = async (r: ReceiptRow) => {
    setBusy(r.id);
    try { const { blob, name } = await pdfOf(r, r.status); saveBlob(blob, name); } catch (e) { window.alert((e as Error).message); }
    setBusy(null);
  };

  return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader icon={Receipt} title="Receipts"
        subtitle="Proof of payment for whoever pays Kivu Ride, mostly a driver's first deposit. Each receipt is numbered and has a QR code anyone can scan to check it is real. A receipt doesn't record the money: record the payment in Recovery too."
        actions={<button className="btn-primary" onClick={() => setMaking(true)}><Plus size={14} /> Make a receipt</button>} />
      <StatGrid cols={3}>
        <StatCard label="Receipts this month" value={thisMonth.length} sub={rwf(thisMonth.reduce((s, r) => s + Number(r.amount), 0))} />
        <StatCard label="First deposits this month" value={thisMonth.filter((r) => r.reason === 'first_deposit').length} sub={rwf(thisMonth.filter((r) => r.reason === 'first_deposit').reduce((s, r) => s + Number(r.amount), 0))} />
        <StatCard label="All receipts" value={live.length} sub={data.length > live.length ? `${data.length - live.length} voided` : 'none voided'} />
      </StatGrid>
      <div className="card p-0 overflow-x-auto">
        <div className="flex items-center gap-2 px-3 py-2 border-b border-line-muted">
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
            <input className="input pl-8 h-8 w-64" placeholder="Name, number, phone, transaction ID" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        {isLoading ? <div className="p-4 skeleton h-24" /> : shown.length === 0 ? <EmptyState icon={Receipt} title={q ? 'No receipt matches' : 'No receipt yet'} /> : (
          <table className="w-full text-body min-w-[820px]">
            <thead><tr className="text-caption text-fg-muted text-left bg-inset">
              {['Receipt', 'Paid by', 'For', 'Amount', 'Paid', 'Made by', ''].map((h) => <th key={h} className={`px-3 py-2 font-medium ${h === 'Amount' ? 'text-right' : ''}`}>{h}</th>)}
            </tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className={`border-t border-line-muted align-top ${r.status === 'voided' ? 'opacity-60' : ''}`}>
                  <td className="px-3 py-2"><p className="font-mono tabular-nums">{r.number}</p>{r.status === 'voided' && <Label tone="danger" icon={Ban} title={r.void_reason ?? undefined}>Voided</Label>}</td>
                  <td className="px-3 py-2"><p className="font-medium">{r.payer_name}</p><p className="text-caption text-fg-muted">{[r.payer_phone, r.plate].filter(Boolean).join(' · ') || '—'}</p></td>
                  <td className="px-3 py-2"><p>{reasonEn(r.reason)}</p>{r.note && <p className="text-caption text-fg-muted max-w-[16rem] truncate" title={r.note}>{r.note}</p>}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold">{rwf(Number(r.amount))}</td>
                  <td className="px-3 py-2 text-caption"><p className="tabular-nums">{r.paid_on}</p><p className="text-fg-muted">{r.method === 'bank' ? r.bank_name ?? 'Bank' : 'MoMo'}{r.reference ? ` · ${r.reference}` : ''}</p></td>
                  <td className="px-3 py-2 text-caption"><p>{r.maker?.full_name ?? '—'}</p><p className="text-fg-muted tabular-nums">{r.created_at.slice(0, 10)}</p></td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    <button className="btn-ghost text-caption" disabled={busy === r.id} onClick={() => download(r)}><Download size={13} /> {busy === r.id ? '…' : 'PDF'}</button>
                    {r.status === 'issued' && <button className="btn-ghost text-caption text-danger" onClick={() => setVoiding(r)}><Ban size={13} /> Void</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {making && <MakeReceiptModal onClose={() => setMaking(false)} />}
      {voiding && <VoidModal r={voiding} onClose={() => setVoiding(null)} />}
    </div>
  );
}

function VoidModal({ r, onClose }: { r: ReceiptRow; onClose: () => void }) {
  const qc = useQueryClient();
  const [why, setWhy] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setErr('');
    const { error } = await supabase.rpc('void_receipt', { p_id: r.id, p_reason: why.trim() });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    qc.invalidateQueries({ queryKey: ['receipts'] });
    onClose();
  };
  return (
    <Modal open onClose={onClose} maxWidth="max-w-md" title={`Void ${r.number}?`} subtitle={`${r.payer_name} · ${rwf(Number(r.amount))}. It stays in the list, marked voided, and its QR code then says it is no longer valid.`}>
      <div className="space-y-3">
        <input className="input" autoFocus placeholder="Why (wrong amount, wrong name…)" value={why} onChange={(e) => setWhy(e.target.value)} />
        {err && <p className="text-caption text-danger">{err}</p>}
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-danger" disabled={!why.trim() || busy} onClick={go}><Ban size={14} /> Void the receipt</button>
        </div>
      </div>
    </Modal>
  );
}

interface PersonLite { id: string; full_name: string; phone: string | null; vehicle_id: string | null }

function MakeReceiptModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const { profile } = useAuth();
  const today = todayStr();
  const people = useQuery({
    queryKey: ['receipt-people'],
    queryFn: async () => {
      const [d, v] = await Promise.all([
        supabase.from('drivers').select('id, full_name, phone, vehicle_id').order('full_name'),
        supabase.from('vehicles').select('id, plate_number').order('plate_number'),
      ]);
      return { drivers: (d.data ?? []) as PersonLite[], cars: (v.data ?? []) as { id: string; plate_number: string }[] };
    },
  });
  const [q, setQ] = useState('');
  const [driverId, setDriverId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [plate, setPlate] = useState('');
  const [paidOn, setPaidOn] = useState(today);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'momo' | 'bank'>('momo');
  const [bank, setBank] = useState('');
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState<ReceiptReason>('first_deposit');
  const [note, setNote] = useState('');
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const found = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (s.length < 2) return [];
    return (people.data?.drivers ?? []).filter((d) => d.full_name.toLowerCase().includes(s) || (d.phone ?? '').replace(/\s/g, '').includes(s.replace(/\s/g, ''))).slice(0, 8);
  }, [q, people.data]);
  const choose = (d: PersonLite) => {
    setDriverId(d.id); setName(d.full_name); setPhone(d.phone ?? ''); setQ('');
    setPlate(people.data?.cars.find((c) => c.id === d.vehicle_id)?.plate_number ?? '');
  };
  const n = Number(amount);
  const missing = [name.trim().length < 3 && 'who paid', !(n > 0) && 'amount', !paidOn && 'date paid', method === 'bank' && !bank.trim() && 'which bank', reason === 'other' && !note.trim() && 'what it is for'].filter(Boolean) as string[];
  const draft = () => ({
    number: 'KR-RCT-PREVIEW', code: 'preview', payer_name: name.trim() || '—', payer_phone: phone.trim() || null, plate: plate || null, paid_on: paidOn || today, amount: n || 0,
    method, bank_name: method === 'bank' ? bank.trim() || 'Bank' : null, reference: reference.trim() || null, reason, note: note.trim() || null,
    status: 'issued' as const, created_at: new Date().toISOString(), maker: profile ? { full_name: profile.full_name } : null,
  });

  const make = async () => {
    setBusy(true); setErr('');
    const { data, error } = await supabase.rpc('issue_receipt', { p: {
      driver_id: driverId, payer_name: name.trim(), payer_phone: phone.trim() || null, paid_on: paidOn, amount: n, method,
      bank_name: method === 'bank' ? bank.trim() : null, reference: reference.trim() || null, reason, note: note.trim() || null, plate: plate || null,
    } });
    if (error) { setBusy(false); setErr(error.message); return; }
    try {
      const r = data as ReceiptRow;
      const { blob, name: file } = await pdfOf({ ...r, maker: profile ? { full_name: profile.full_name } : null }, 'issued');
      saveBlob(blob, file);
    } catch (e) { setErr(`The receipt was made, but the PDF failed: ${(e as Error).message}. Download it from the list.`); }
    setBusy(false);
    qc.invalidateQueries({ queryKey: ['receipts'] });
    onClose();
  };

  const chip = (on: boolean) => `rounded-lg border px-3 h-9 text-body ${on ? 'border-accent bg-accent/10 font-semibold' : 'border-line hover:bg-hover'}`;
  return (
    <Modal open onClose={onClose} maxWidth="max-w-2xl" title="Make a receipt" subtitle="Who paid, when, how much and why. The PDF comes out numbered, with a QR code to check it.">
      <div className="space-y-4">
        <section className="space-y-2">
          <p className="text-caption font-semibold text-fg-muted">Who paid</p>
          {driverId ? (
            <div className="flex items-center justify-between rounded-lg bg-inset px-3 py-2">
              <span><b>{name}</b><span className="text-caption text-fg-muted"> · driver in Kivu Daily</span></span>
              <button className="btn-ghost px-1.5 h-7" aria-label="Someone else" onClick={() => { setDriverId(null); setName(''); setPhone(''); setPlate(''); }}><X size={14} /></button>
            </div>
          ) : (
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
              <input className="input pl-8" placeholder="Find a driver by name or phone, or just write the name below" value={q} onChange={(e) => setQ(e.target.value)} />
              {found.length > 0 && (
                <ul className="absolute z-20 mt-1 w-full rounded-lg border border-line bg-surface shadow-lg divide-y divide-line-muted">
                  {found.map((d) => <li key={d.id}><button className="w-full px-3 py-2 text-left hover:bg-hover" onClick={() => choose(d)}><span className="font-medium">{d.full_name}</span><span className="text-caption text-fg-muted">{d.phone ? ` · ${d.phone}` : ''}</span></button></li>)}
                </ul>
              )}
            </div>
          )}
          <div className="grid sm:grid-cols-3 gap-2">
            <label className="block"><span className="text-caption text-fg-muted">Full name <span className="text-danger">*</span></span><input className="input h-9 mt-1" value={name} disabled={!!driverId} onChange={(e) => setName(e.target.value)} /></label>
            <label className="block"><span className="text-caption text-fg-muted">Phone</span><input className="input h-9 mt-1" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
            <label className="block"><span className="text-caption text-fg-muted">Car (if any)</span>
              <select className="input h-9 mt-1" value={plate} onChange={(e) => setPlate(e.target.value)}>
                <option value="">None</option>{(people.data?.cars ?? []).map((c) => <option key={c.id} value={c.plate_number}>{c.plate_number}</option>)}
              </select></label>
          </div>
        </section>

        <section className="space-y-2">
          <p className="text-caption font-semibold text-fg-muted">The payment</p>
          <div className="grid sm:grid-cols-3 gap-2">
            <label className="block"><span className="text-caption text-fg-muted">Amount (RWF) <span className="text-danger">*</span></span><input className="input h-9 mt-1 text-right tabular-nums" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} /></label>
            <label className="block"><span className="text-caption text-fg-muted">Date paid <span className="text-danger">*</span></span><DateInput value={paidOn} onChange={setPaidOn} max={today} /></label>
            <label className="block"><span className="text-caption text-fg-muted">Transaction ID</span><input className="input h-9 mt-1 font-mono" placeholder="MoMo or bank reference" value={reference} onChange={(e) => setReference(e.target.value)} /></label>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-caption text-fg-muted mr-1">Paid by</span>
            <button className={chip(method === 'momo')} onClick={() => setMethod('momo')}>MoMo</button>
            <button className={chip(method === 'bank')} onClick={() => setMethod('bank')}>Bank</button>
            {method === 'bank' && <input className="input h-9 w-48" placeholder="Which bank" value={bank} onChange={(e) => setBank(e.target.value)} />}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-caption text-fg-muted mr-1">For</span>
            {RECEIPT_REASONS.map((r) => <button key={r.key} className={chip(reason === r.key)} onClick={() => setReason(r.key)}>{r.en}</button>)}
          </div>
          <label className="block"><span className="text-caption text-fg-muted">Details {reason === 'other' && <span className="text-danger">*</span>}</span>
            <input className="input h-9 mt-1" placeholder={reason === 'first_deposit' ? 'e.g. Starts on RAK 066 P on 14 Dec' : 'Printed on the receipt'} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        </section>

        {missing.length > 0 && <p className="rounded-lg border border-attention/40 bg-attention/5 px-3 py-2 text-caption"><b>Still to fill in:</b> {missing.join(', ')}.</p>}
        {preview && <PdfPreview load={() => pdfOf(draft(), 'preview')} deps={[name, phone, plate, paidOn, amount, method, bank, reference, reason, note]} height="60vh" />}
        {err && <p className="text-caption text-danger">{err}</p>}
        <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-line-muted">
          <button className="btn-ghost mr-auto" onClick={onClose}>Cancel</button>
          <button className="btn-secondary" onClick={() => setPreview((x) => !x)}>{preview ? <><EyeOff size={14} /> Hide the preview</> : <><Eye size={14} /> See the receipt</>}</button>
          <button className="btn-primary" disabled={missing.length > 0 || busy} onClick={make}><Receipt size={14} /> {busy ? 'Making…' : 'Make the receipt'}</button>
        </div>
      </div>
    </Modal>
  );
}
