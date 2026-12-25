import { useState } from 'react';
import Modal from '../Modal';
import { supabase } from '../../lib/supabase';
import { errorText } from '../../lib/checkIns';
import { ServiceKey, SERVICE_GROUPS, Supplier, useRefreshMoney } from '../../lib/fleetMoney';
import { Choice, Field, Save } from './parts';

/** Someone we work with: what they do, their phone and how they are paid. */
export default function SupplierModal({ supplier, service, name = '', approver, onClose, onSaved }: { supplier?: Supplier; service?: ServiceKey; name?: string; approver: boolean; onClose: () => void; onSaved: (id: string) => void }) {
  const refresh = useRefreshMoney();
  const [f, setF] = useState({
    name: supplier?.name ?? name, phone: supplier?.phone ?? '', services: supplier?.services ?? (service ? [service] : []) as ServiceKey[],
    pay_method: (supplier?.pay_method ?? '') as 'momo' | 'bank' | 'cash' | '', pay_number: supplier?.pay_number ?? '', pay_name: supplier?.pay_name ?? '', note: supplier?.note ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (x: Partial<typeof f>) => setF((o) => ({ ...o, ...x }));
  const toggle = (k: ServiceKey) => set({ services: f.services.includes(k) ? f.services.filter((x) => x !== k) : [...f.services, k] });
  const missing = f.name.trim().length < 2 ? 'Write the name.' : !f.services.length ? 'Choose what they do for us.' : !f.pay_method ? 'Choose how they are paid.' : f.pay_method !== 'cash' && !f.pay_number.trim() ? 'Write the number to pay.' : '';
  const save = async () => {
    setBusy(true); setError('');
    const { data, error: e } = await supabase.rpc('save_supplier', { p_id: supplier?.id ?? null, p: f });
    setBusy(false);
    if (e || !data) { setError(errorText(e, 'The supplier was not saved. Try again.')); return; }
    await refresh(); onSaved(data as string); onClose();
  };
  const paid = supplier && (supplier.pay_method ?? '') === f.pay_method && (supplier.pay_number ?? '') === f.pay_number && (supplier.pay_name ?? '') === f.pay_name;
  return (
    <Modal open onClose={onClose} title={supplier ? supplier.name : 'New supplier'} subtitle={supplier ? 'Change what we know about them' : approver ? 'You can pay them at once' : 'Administration says yes before the first payment'} maxWidth="max-w-lg">
      <form className="space-y-6 text-[16px]" onSubmit={(e) => { e.preventDefault(); if (!missing) void save(); }}>
        <Field label="Name">{(id) => <input id={id} className="input" maxLength={120} value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="For example: Garage Kinamba" />}</Field>
        <Field label="Phone">{(id) => <input id={id} className="input" inputMode="tel" maxLength={40} value={f.phone} onChange={(e) => set({ phone: e.target.value })} />}</Field>
        <fieldset><legend className="font-medium mb-1.5">What they do for us</legend>
          <div className="space-y-3">{SERVICE_GROUPS.map((g) => (
            <div key={g.label}><p className="text-[14px] text-fg-muted mb-1">{g.label}</p><div className="flex flex-wrap gap-2">{g.items.map(([k, t]) => (
              <button key={k} type="button" aria-pressed={f.services.includes(k)} onClick={() => toggle(k)} className={`min-h-[44px] px-3.5 rounded-[10px] border text-[15px] ${f.services.includes(k) ? 'border-accent bg-accent-muted font-semibold' : 'border-line hover:bg-hover'}`}>{t}</button>))}</div></div>))}</div>
        </fieldset>
        <Choice label="How they are paid" items={[['momo', 'MoMo'], ['bank', 'Bank'], ['cash', 'Cash']]} value={f.pay_method} onChange={(k) => set({ pay_method: k })} />
        {(f.pay_method === 'momo' || f.pay_method === 'bank') && <>
          <Field label={f.pay_method === 'momo' ? 'MoMo number or code' : 'Bank and account number'}>{(id) => <input id={id} className="input" maxLength={80} value={f.pay_number} onChange={(e) => set({ pay_number: e.target.value })} />}</Field>
          <Field label="Name on it">{(id) => <input id={id} className="input" maxLength={120} value={f.pay_name} onChange={(e) => set({ pay_name: e.target.value })} />}</Field>
        </>}
        {supplier && supplier.status === 'approved' && !paid && !approver && <p className="rounded-[10px] bg-inset px-4 py-3 text-[15px]">The old payment number stays in use until Administration says yes to the new one.</p>}
        <Field label="Note (optional)">{(id) => <textarea id={id} rows={2} className="input" maxLength={500} value={f.note} onChange={(e) => set({ note: e.target.value })} />}</Field>
        <Save busy={busy} error={error} missing={missing}>Save</Save>
      </form>
    </Modal>
  );
}
