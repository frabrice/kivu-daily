import { useMemo, useState } from 'react';
import { CalendarCheck, Car, Info, RotateCcw, Wallet } from 'lucide-react';
import { supabase, Driver, DriverContractEvent, DriverDeposit, DriverModel, DriverRestDay, DriverShift, Vehicle } from '../../lib/supabase';
import { todayStr } from '../../lib/utils';
import {
  CONTRACT_CAN_RETURN, CONTRACT_RENEW_CHANGES, CONTRACT_RENEW_REASONS, REST_DAYS, carSeats, computeDepositStanding, contractSettlement, formatDateLabelSafe,
  formatRwf, seatFree, shiftDay, shiftLabel, DRIVER_MODELS, modelWeekly,
} from '../../lib/fleet';
import Modal from '../Modal';
import DateInput from '../DateInput';
import { LegalDocFields } from '../legal/LegalDocFields';
import { LegalDraft, draftError, emptyDraft, uploadDraft } from '../../lib/legalDocs';

// The model and the seat on the car (MD, 12 Nov 2026).
type Choice = 'day' | 'night' | 'both_shifts' | 'solo_car';
const rwfN = (n: number) => n.toLocaleString('en-US');
const CHOICES: { key: Choice; model: DriverModel; seat: DriverShift; label: string; sub: string }[] = [
  { key: 'day', model: 'one_shift', seat: 'day', label: 'Day shift', sub: `${rwfN(modelWeekly('one_shift'))} a week` },
  { key: 'night', model: 'one_shift', seat: 'night', label: 'Night shift', sub: `${rwfN(modelWeekly('one_shift'))} a week` },
  { key: 'both_shifts', model: 'both_shifts', seat: 'full', label: 'Both shifts', sub: `${rwfN(modelWeekly('both_shifts'))} a week · the whole car` },
  { key: 'solo_car', model: 'solo_car', seat: 'full', label: 'Solo car', sub: `${rwfN(modelWeekly('solo_car'))} a week · alone, every day` },
];

// Start a new contract for a driver whose contract ended: new start date,
// a new first payment and/or credit carried from days they had already
// paid for, car/shift/rest day, and what changed. Shows when they'll be
// paid through and their next payment before saving.
export default function RenewContractDrawer({ driver, drivers, vehicles, deposits, contractEvents, initialVehicleId, onClose, onSaved }: {
  driver: Driver; drivers: Driver[]; vehicles: Vehicle[]; deposits: DriverDeposit[]; contractEvents: DriverContractEvent[]; initialVehicleId?: string; onClose: () => void; onSaved: () => void;
}) {
  const lastEnd = useMemo(() => contractEvents.filter((e) => e.driver_id === driver.id && e.event_type === 'ended').sort((a, b) => b.event_date.localeCompare(a.event_date))[0] ?? null, [contractEvents, driver.id]);
  const myDeposits = useMemo(() => deposits.filter((d) => d.driver_id === driver.id), [deposits, driver.id]);
  // Credit from the old contract: what they'd paid beyond its last day.
  const suggestedCredit = useMemo(() => {
    const saved = Number((lastEnd?.meta as { credit?: number } | null)?.credit ?? NaN);
    if (!Number.isNaN(saved)) return saved;
    return lastEnd ? contractSettlement(driver, myDeposits, lastEnd.event_date).credit : 0;
  }, [lastEnd, driver, myDeposits]);
  const canReturn = (lastEnd?.meta as { can_return?: string } | null)?.can_return;

  const [reasonKey, setReasonKey] = useState('');
  const [otherReason, setOtherReason] = useState('');
  const [startDate, setStartDate] = useState(todayStr());
  // Solo car only (MD, 15 Dec 2026): no day, night or both-shifts contracts.
  const choice: Choice = 'solo_car';
  const picked = CHOICES.find((c) => c.key === choice)!;
  const shift = picked.seat;
  const terms = DRIVER_MODELS[picked.model];
  const [vehicleId, setVehicleId] = useState(initialVehicleId ?? '');
  const [restDay, setRestDay] = useState<DriverRestDay | ''>(driver.rest_day ?? '');
  const [paidFirst, setPaidFirst] = useState(true);
  const [firstAmount, setFirstAmount] = useState(String(modelWeekly('solo_car')));
  const [firstDate, setFirstDate] = useState(todayStr());
  const [useCredit, setUseCredit] = useState(suggestedCredit > 0);
  const [creditAmount, setCreditAmount] = useState(String(suggestedCredit || ''));
  const [changes, setChanges] = useState<string[]>(driver.model && driver.model !== 'solo_car' ? ['Now on Solo car'] : []);
  const [agreedNext, setAgreedNext] = useState('');
  const [details, setDetails] = useState('');
  const [contract, setContract] = useState<LegalDraft>(emptyDraft(todayStr()));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Pressed Renew with something missing: list it and outline those fields.
  const [tried, setTried] = useState(false);

  const cars = vehicles.map((v) => ({ v, free: seatFree(v.id, shift, drivers, driver.id), seats: carSeats(v.id, drivers, driver.id) }));
  const first = paidFirst ? Number(firstAmount.replace(/[^\d]/g, '')) || 0 : 0;
  const credit = useCredit ? Number(creditAmount.replace(/[^\d]/g, '')) || 0 : 0;
  const reason = reasonKey === 'other' ? otherReason.trim() : CONTRACT_RENEW_REASONS.find((r) => r.key === reasonKey)?.label ?? '';

  // What the new contract looks like with these numbers.
  const preview = useMemo(() => {
    if (!startDate) return null;
    const hyp: Driver = {
      ...driver, contract_status: 'active', start_date: startDate, shift, model: picked.model, rest_day: terms.restDay ? (restDay || null) as Driver['rest_day'] : null,
      rate_history: [{ from: startDate, daily: terms.daily, model: picked.model, rest_day: terms.restDay ? (restDay || null) as Driver['rest_day'] : null }],
      payments_from: lastEnd ? shiftDay(lastEnd.event_date, 1) : startDate, opening_credit: credit,
      initial_deposit_paid: first > 0, initial_deposit_amount: first > 0 ? first : null, initial_deposit_date: first > 0 ? firstDate : null, pauses: [],
    };
    const on = startDate > todayStr() ? startDate : todayStr();
    return computeDepositStanding(hyp, myDeposits, on);
  }, [driver, startDate, shift, picked.model, terms, restDay, lastEnd, credit, first, firstDate, myDeposits]);

  const contractError = draftError('driver_contract', contract);
  // Everything required, in the order it appears; each knows where it is.
  const missing: { id: string; label: string }[] = [
    !reasonKey && { id: 'rn-reason', label: 'why they are renewing' },
    reasonKey === 'other' && !otherReason.trim() && { id: 'rn-other', label: 'the reason, in words' },
    !startDate && { id: 'rn-start', label: 'the new start date' },
    terms.restDay && !restDay && { id: 'rn-rest', label: 'the rest day' },
    paidFirst && !(first > 0) && { id: 'rn-first', label: 'the first payment amount (or untick it)' },
    paidFirst && !firstDate && { id: 'rn-first', label: 'the first payment date' },
    useCredit && !(credit > 0) && { id: 'rn-credit', label: 'the amount still paid ahead (or untick it)' },
    !!contractError && { id: 'rn-contract', label: contractError.replace(/\.$/, '').replace(/^./, (c) => c.toLowerCase()) },
  ].filter(Boolean) as { id: string; label: string }[];
  const canSave = missing.length === 0;
  const bad = (id: string) => tried && missing.some((m) => m.id === id);
  const ring = (id: string) => (bad(id) ? 'ring-2 ring-danger/60 rounded-lg' : '');
  const goTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const save = async () => {
    if (!canSave) { setTried(true); goTo(missing[0].id); return; }
    setSaving(true);
    setError('');
    // The new signed contract is uploaded, then the renewal and the
    // contract are saved together.
    const up = await uploadDraft('driver_contract', driver.id, contract);
    if ('error' in up) { setSaving(false); setError(up.error); return; }
    const { error: err } = await supabase.rpc('renew_driver_contract_with_contract', {
      doc: up.doc,
      p: {
        driver_id: driver.id, start_date: startDate, reason_key: reasonKey, reason, details: details.trim(),
        vehicle_id: vehicleId || null, model: picked.model, shift: vehicleId ? shift : null, rest_day: terms.restDay ? restDay : null,
        first_payment: first > 0 ? first : null, first_payment_date: firstDate, opening_credit: credit,
        changes, agreed_next_payment: agreedNext || null,
      },
    });
    setSaving(false);
    if (err) { setError(err.message); return; }
    onSaved();
    onClose();
  };

  const label = 'block text-caption font-medium mb-1.5 text-fg-muted';
  return (
    <Modal open onClose={onClose} title="Renew contract" subtitle={`${driver.full_name}${lastEnd ? ` · ended ${formatDateLabelSafe(lastEnd.event_date)} (${lastEnd.reason})` : ''}`} maxWidth="max-w-2xl">
      <div className="space-y-5">
        {canReturn === 'no' && <p className="text-small text-danger bg-danger-muted rounded-md px-3 py-2 flex items-start gap-2"><Info size={14} className="mt-0.5 shrink-0" /> When this contract ended it was marked “do not rehire”. Make sure renewing has been agreed.</p>}
        {canReturn === 'conditions' && <p className="text-small text-attention bg-attention-muted rounded-md px-3 py-2 flex items-start gap-2"><Info size={14} className="mt-0.5 shrink-0" /> They could come back only under conditions{lastEnd?.details ? `: ${lastEnd.details}` : ''}.</p>}

        <section className="grid sm:grid-cols-2 gap-3">
          <label className={`block ${ring('rn-reason')}`} id="rn-reason">
            <span className={label}>Why renew? <span className="text-danger">*</span></span>
            <select value={reasonKey} onChange={(e) => setReasonKey(e.target.value)} className="input" autoFocus>
              <option value="" disabled>Choose a reason…</option>
              {CONTRACT_RENEW_REASONS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
            </select>
          </label>
          <label className={`block ${ring('rn-start')}`} id="rn-start">
            <span className={label}>New start date <span className="text-danger">*</span></span>
            <DateInput value={startDate} onChange={setStartDate} />
          </label>
          {reasonKey === 'other' && <label className={`block sm:col-span-2 ${ring('rn-other')}`} id="rn-other"><span className={label}>The reason <span className="text-danger">*</span></span><input value={otherReason} onChange={(e) => setOtherReason(e.target.value)} className="input" /></label>}
        </section>

        <section>
          <p className={label}>How they'll work</p>
          <div className="rounded-md border border-accent bg-accent/10 px-3 py-2">
            <span className="block text-small font-semibold">Solo car</span>
            <span className="block text-caption text-fg-muted">The car alone · {rwfN(terms.daily)} a day, every day · {rwfN(modelWeekly('solo_car'))} a week</span>
          </div>
          <div className="grid sm:grid-cols-2 gap-3 mt-3">
            <label className="block">
              <span className={label}><Car size={12} className="inline -mt-0.5" /> Car</span>
              <select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} className="input">
                <option value="">No car yet</option>
                {cars.map(({ v, free, seats }) => (
                  <option key={v.id} value={v.id} disabled={!free}>
                    {v.plate_number}{free ? '' : ` — ${seats.full ? `${seats.full.full_name} has the whole car` : `${shift === 'full' ? 'has drivers' : `${shiftLabel(shift)} taken`}`}`}
                  </option>
                ))}
              </select>
            </label>
            {terms.restDay ? (
              <label className={`block ${ring('rn-rest')}`} id="rn-rest">
                <span className={label}>Rest day <span className="text-danger">*</span></span>
                <select value={restDay} onChange={(e) => setRestDay(e.target.value as DriverRestDay)} className="input">
                  <option value="" disabled>Choose…</option>
                  {REST_DAYS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                </select>
              </label>
            ) : (
              <div><span className={label}>Rest day</span><p className="text-small text-fg-muted pt-2">None: Solo car works every day.</p></div>
            )}
          </div>
        </section>

        <section className="grid sm:grid-cols-2 gap-3">
          <div id="rn-first" className={`rounded-lg border p-3 space-y-2 ${bad('rn-first') ? 'border-danger ring-2 ring-danger/40' : 'border-line'}`}>
            <label className="flex items-center gap-2 text-small font-medium"><input type="checkbox" checked={paidFirst} onChange={(e) => setPaidFirst(e.target.checked)} /> Paid a new first payment</label>
            {paidFirst && (
              <div className="grid grid-cols-2 gap-2">
                <span className="text-caption text-fg-muted">Amount (RWF) <span className="text-danger">*</span></span><span className="text-caption text-fg-muted">Paid on <span className="text-danger">*</span></span>
                <input value={firstAmount} onChange={(e) => setFirstAmount(e.target.value)} inputMode="numeric" className="input" aria-label="First payment amount" />
                <DateInput value={firstDate} onChange={setFirstDate} />
              </div>
            )}
            <p className="text-caption text-fg-muted">A full week on {picked.label.toLowerCase()} is {formatRwf(modelWeekly(picked.model))}{terms.salary ? '' : ', with no monthly salary'}.</p>
          </div>
          <div id="rn-credit" className={`rounded-lg border p-3 space-y-2 ${bad('rn-credit') ? 'border-danger ring-2 ring-danger/40' : 'border-line'}`}>
            <label className="flex items-center gap-2 text-small font-medium"><input type="checkbox" checked={useCredit} onChange={(e) => setUseCredit(e.target.checked)} /> Still had paid days left</label>
            {useCredit && <input value={creditAmount} onChange={(e) => setCreditAmount(e.target.value)} inputMode="numeric" className="input" aria-label="Credit carried over" placeholder="Amount in RWF" />}
            <p className="text-caption text-fg-muted">
              {suggestedCredit > 0 ? `When the contract ended they had ${formatRwf(suggestedCredit)} paid ahead.` : 'Nothing was paid ahead when the contract ended.'}
              {credit > 0 && (Math.floor(credit / terms.daily) >= 1 ? ` That covers ${Math.floor(credit / terms.daily)} working day${Math.floor(credit / terms.daily) === 1 ? '' : 's'}.` : ` That is less than one working day (${formatRwf(terms.daily)}); it still counts towards the first week.`)}
            </p>
          </div>
        </section>

        {preview && (
          <section className="rounded-lg bg-inset border border-line-muted p-3 grid sm:grid-cols-3 gap-3 text-small">
            <div><p className="text-caption text-fg-muted flex items-center gap-1"><Wallet size={11} /> Paid in for this contract</p><p className="font-semibold tabular-nums">{formatRwf(preview.totalPaid)}</p></div>
            <div><p className="text-caption text-fg-muted flex items-center gap-1"><CalendarCheck size={11} /> Paid through</p><p className="font-semibold">{preview.paidThrough ? formatDateLabelSafe(preview.paidThrough) : 'Not covered yet'}</p></div>
            <div><p className="text-caption text-fg-muted flex items-center gap-1"><RotateCcw size={11} /> Next payment</p><p className="font-semibold">{preview.nextDueAmount > 0 ? `${formatRwf(preview.nextDueAmount)} by ${preview.nextDueDate ? formatDateLabelSafe(preview.nextDueDate) : '—'}` : 'Nothing due yet'}</p></div>
            {!preview.isCleared && <p className="sm:col-span-3 text-danger">Not cleared to drive on the start date — {formatRwf(preview.dailyRule ? preview.owedNow : preview.weekBehind)} short{preview.dailyRule ? '' : ' for the first week'}.</p>}
          </section>
        )}

        <section className="space-y-3">
          <div>
            <p className={label}>What changed in how they work?</p>
            <div className="flex flex-wrap gap-1.5">
              {CONTRACT_RENEW_CHANGES.map((c) => (
                <button key={c} type="button" onClick={() => setChanges((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]))}
                  className={`label ${changes.includes(c) ? 'border-accent/50 bg-accent/10 text-accent-fg' : 'border-line text-fg-muted bg-surface-2 hover:bg-hover'}`}>{c}</button>
              ))}
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block">
              <span className={label}>Agreed next payment date (optional)</span>
              <DateInput value={agreedNext} onChange={setAgreedNext} />
              <span className="block text-caption text-fg-subtle mt-1">Only if you agreed something different from the usual rule (each day paid before it is driven).</span>
            </label>
            <label className="block">
              <span className={label}>Notes</span>
              <textarea value={details} onChange={(e) => setDetails(e.target.value)} rows={3} className="input resize-none" placeholder="New terms, conditions, warnings…" />
            </label>
          </div>
        </section>

        <div id="rn-contract" className={ring('rn-contract')}>
          <LegalDocFields kind="driver_contract" draft={contract} onChange={setContract} title="The new contract — signed and stamped *" />
        </div>
        {error && <div className="text-caption text-danger bg-danger-muted rounded-md px-3 py-2">{error}</div>}
        {tried && missing.length > 0 && (
          <div className="rounded-lg border border-danger/40 bg-danger/5 px-3 py-2 text-small">
            <p className="font-semibold text-danger">Before renewing, fill in {missing.length === 1 ? 'this' : `these ${missing.length}`}:</p>
            <ul className="mt-1 space-y-0.5">
              {missing.map((m, i) => <li key={i}><button type="button" className="text-left underline decoration-dotted underline-offset-2 hover:text-danger" onClick={() => goTo(m.id)}>• {m.label.charAt(0).toUpperCase() + m.label.slice(1)}</button></li>)}
            </ul>
          </div>
        )}
        <div className="flex items-center justify-between gap-2 pt-3 border-t border-line-muted">
          <p className="text-caption text-fg-muted">
            {missing.length > 0 ? <span>Still to fill in: <b className="text-fg">{missing.length}</b> · <span className="text-danger">*</span> is required</span>
              : <span className="text-positive font-medium">Everything needed is filled in.</span>}
            {CONTRACT_CAN_RETURN.find((c) => c.key === canReturn) ? <span className="block">When it ended: {CONTRACT_CAN_RETURN.find((c) => c.key === canReturn)!.label.toLowerCase()}</span> : null}
          </p>
          <div className="flex gap-2">
            <button onClick={onClose} className="btn-ghost">Cancel</button>
            <button onClick={save} disabled={saving} className="btn-primary disabled:opacity-50">{saving ? 'Renewing…' : 'Renew contract'}</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
