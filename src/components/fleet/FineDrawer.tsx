import { useState } from 'react';
import { Trash2, Pencil, Banknote } from 'lucide-react';
import { supabase, DriverFine, Driver, Vehicle, DriverFinePayment, DriverFineKind } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useAccess } from '../../os/access';
import { timeAgo, todayStr } from '../../lib/utils';
import { fineAmountPaid, fineStatus, FINE_STATUS_STYLE, fineStatusLabel, formatDateLabelSafe, FINE_KINDS, fineKindLabel, AWAITING_MD } from '../../lib/fleet';
import Modal from '../Modal';
import DateInput from '../DateInput';
import LogFinePaymentDrawer from './LogFinePaymentDrawer';

export default function FineDrawer({
  fine,
  startEditing,
  drivers,
  vehicles,
  payments,
  canEdit,
  onClose,
  onSaved,
}: {
  fine: DriverFine | null;
  startEditing: boolean;
  drivers: Driver[];
  vehicles: Vehicle[];
  payments: DriverFinePayment[];
  canEdit: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { profile } = useAuth();
  // The fines tracker records fines but cannot delete them; Recovery can.
  const access = useAccess();
  const canRemove = access.in('fleet', 'finance') || access.grants.has('recovery');
  const [editing, setEditing] = useState(startEditing && canEdit);
  const [driverId, setDriverId] = useState(fine?.driver_id ?? '');
  // Who pays: a driver, or Kivu Ride itself (not counted in any driver's money).
  const [onCompany, setOnCompany] = useState(fine?.charged_to === 'company');
  const [vehicleId, setVehicleId] = useState(fine?.vehicle_id ?? '');
  // A fine, damage, an advance or other money owed; only a traffic fine needs the car.
  const [kind, setKind] = useState<DriverFineKind>(fine?.kind ?? 'fine');
  const needsCar = kind === 'fine';
  const [amount, setAmount] = useState(fine ? String(fine.amount) : '');
  const [fineDate, setFineDate] = useState(fine?.fine_date ?? todayStr());
  const [reason, setReason] = useState(fine?.reason ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [logPaymentOpen, setLogPaymentOpen] = useState(false);

  const fineHistory = fine ? payments.filter((p) => p.fine_id === fine.id).sort((a, b) => b.paid_date.localeCompare(a.paid_date)) : [];
  const amountPaid = fine ? fineAmountPaid(fine.id, payments) : 0;
  const status = fine ? fineStatus(fine.amount, amountPaid) : 'unpaid';
  const statusStyle = FINE_STATUS_STYLE[status];
  const remaining = fine ? Math.max(fine.amount - amountPaid, 0) : 0;

  const save = async () => {
    const numAmount = Number(amount);
    if ((!onCompany && !driverId) || (needsCar && !vehicleId) || !numAmount || numAmount <= 0 || !fineDate) return;
    setSaving(true);
    setError('');
    const payload = {
      driver_id: onCompany ? null : driverId,
      charged_to: onCompany ? 'company' : 'driver',
      vehicle_id: vehicleId || null,
      kind,
      amount: numAmount,
      fine_date: fineDate,
      reason: reason.trim() || null,
      updated_at: new Date().toISOString(),
    };
    const { error: err } = fine
      ? await supabase.from('driver_fines').update(payload).eq('id', fine.id)
      : await supabase.from('driver_fines').insert({ ...payload, created_by: profile!.id });
    setSaving(false);
    if (err) { setError(err.message); return; }
    onSaved();
    onClose();
  };

  const remove = async () => {
    if (!fine) return;
    setSaving(true);
    await supabase.from('driver_fines').delete().eq('id', fine.id);
    setSaving(false);
    onSaved();
    onClose();
  };

  return (
    <Modal open onClose={onClose} title={fine ? `${fine.amount.toLocaleString()} RWF · ${fineKindLabel(fine.kind).toLowerCase()}` : 'Add Fine'} subtitle={fine ? timeAgo(fine.updated_at) + ' updated' : 'Amount, date, who pays (a driver or the company), and the car'} maxWidth="max-w-md">
      <div className="space-y-3">
        {fine?.status === 'pending' && <p className="text-caption text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 rounded-lg px-3 py-2">{AWAITING_MD}: it counts already; Administration confirms it in Driver Adjust.</p>}
        <div>
          <label className="block text-caption font-medium mb-1.5 text-fg-muted">What</label>
          <select value={kind} onChange={(e) => setKind(e.target.value as DriverFineKind)} disabled={!editing} className="input">
            {FINE_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-caption font-medium mb-1.5 text-fg-muted">Amount (RWF)</label>
            <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} disabled={!editing} className="input" placeholder="20000" autoFocus />
          </div>
          <div>
            <label className="block text-caption font-medium mb-1.5 text-fg-muted">Date</label>
            <DateInput value={fineDate} onChange={setFineDate} disabled={!editing} />
          </div>
        </div>
        <div>
          <label className="block text-caption font-medium mb-1.5 text-fg-muted">Who pays it</label>
          <div className="grid grid-cols-2 gap-1.5">
            {([[false, 'A driver'], [true, 'The company (Kivu Ride)']] as const).map(([v, l]) => (
              <button key={l} type="button" disabled={!editing} onClick={() => setOnCompany(v)}
                className={`h-9 rounded-lg border text-body ${onCompany === v ? 'border-accent bg-accent-muted/50 font-medium' : 'border-line hover:bg-hover'}`}>{l}</button>
            ))}
          </div>
          {onCompany && <p className="text-micro text-fg-subtle mt-1">Recorded for the company: it is not added to any driver's money.</p>}
        </div>
        {!onCompany && (
          <div>
            <label className="block text-caption font-medium mb-1.5 text-fg-muted">Driver</label>
            <select value={driverId ?? ''} onChange={(e) => setDriverId(e.target.value)} disabled={!editing} className="input">
              <option value="">Select a driver</option>
              {drivers.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
            </select>
          </div>
        )}
        <div>
          <label className="block text-caption font-medium mb-1.5 text-fg-muted">{needsCar ? 'Car Fined' : 'Car (optional)'}</label>
          <select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} disabled={!editing} className="input">
            <option value="">{needsCar ? 'Select a car' : 'No car'}</option>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.plate_number}{v.make || v.model ? ` — ${[v.make, v.model].filter(Boolean).join(' ')}` : ''}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-caption font-medium mb-1.5 text-fg-muted">Reason (optional)</label>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} disabled={!editing} rows={2} className="input resize-none" placeholder="e.g. speeding, illegal parking…" />
        </div>

        {fine && (
          <div className={`card p-3 border ${statusStyle.border}`}>
            <div className="flex items-center justify-between mb-2">
              <p className="text-micro font-semibold uppercase tracking-wide text-fg-subtle flex items-center gap-1.5"><Banknote size={12} /> Payment Status</p>
              <span className={`inline-flex items-center gap-1.5 text-micro font-medium px-2 py-0.5 rounded-full ${statusStyle.badge}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${statusStyle.dot}`} /> {fineStatusLabel(status, fine.amount, amountPaid)}
              </span>
            </div>
            {status !== 'paid' && (
              <p className="text-caption text-fg-muted mb-2">
                <span className="font-medium text-fg-muted ">{remaining.toLocaleString()} RWF</span> still owed
              </p>
            )}
            {fineHistory.length === 0 ? (
              <p className="text-caption text-fg-subtle mb-2">No payments logged yet.</p>
            ) : (
              <div className="space-y-1 mb-2">
                {fineHistory.map((p) => (
                  <div key={p.id} className="flex items-center justify-between text-caption py-1 border-b border-line-muted last:border-0">
                    <span className="text-fg-muted ">{formatDateLabelSafe(p.paid_date)}</span>
                    <span className="font-medium">{p.amount.toLocaleString()} RWF</span>
                  </div>
                ))}
              </div>
            )}
            {canEdit && status !== 'paid' && (
              <button type="button" onClick={() => setLogPaymentOpen(true)} className="btn-primary w-full text-center">
                Log Payment
              </button>
            )}
          </div>
        )}

        {error && <div className="text-caption text-red-600 bg-red-50 dark:bg-red-500/10 rounded-lg px-3 py-2">{error}</div>}

        {editing ? (
          <div className="flex justify-between gap-2 pt-3 border-t border-line-muted ">
            {fine && canRemove ? (
              <button onClick={remove} disabled={saving} className="btn-ghost text-red-500 flex items-center gap-1.5">
                <Trash2 size={13} /> Remove
              </button>
            ) : <span />}
            <div className="flex gap-2">
              <button onClick={() => (fine ? setEditing(false) : onClose())} className="btn-ghost">Cancel</button>
              <button onClick={save} disabled={saving || (!onCompany && !driverId) || (needsCar && !vehicleId) || !Number(amount) || !fineDate} className="btn-primary disabled:opacity-50">
                {saving ? 'Saving…' : fine ? 'Save Changes' : 'Add Fine'}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex justify-end gap-2 pt-3 border-t border-line-muted ">
            <button onClick={onClose} className="btn-ghost">Close</button>
            {canEdit && (
              <button onClick={() => setEditing(true)} className="btn-primary flex items-center gap-1.5">
                <Pencil size={13} /> Edit
              </button>
            )}
          </div>
        )}
      </div>

      {logPaymentOpen && fine && (
        <LogFinePaymentDrawer
          fine={fine}
          remaining={remaining}
          onClose={() => setLogPaymentOpen(false)}
          onSaved={onSaved}
        />
      )}
    </Modal>
  );
}
