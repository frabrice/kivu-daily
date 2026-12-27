import { useState } from 'react';
import Modal from '../Modal';
import DateInput from '../DateInput';
import { supabase } from '../../lib/supabase';
import { errorText } from '../../lib/checkIns';
import { kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { useAccess } from '../../os/access';
import { rwf } from '../../ui/kit';
import {
  Bears, BEARS, dayText, Expense, IN_ONBOARDING, moneyYes, NO_SUPPLIER_NEEDED, priceHint, SERVICE, SERVICE_GROUPS, ServiceKey, useCarsAndDrivers, useExpenses, useFleetSettings, useRefreshMoney, useSuppliers,
} from '../../lib/fleetMoney';
import { AccountPick, Choice, Field, Money, Photos, Save } from './parts';
import SupplierModal from './SupplierModal';

const LAST = 'kivu-last-pay-account';

/** One expense, in under a minute: what, who, which car, how much, the receipt, and who bears it. */
export default function ExpenseModal({ expense, vehicle, repair, service: firstService, supplier: firstSupplier, start, onSaved, onClose }: {
  expense?: Expense; vehicle?: string; repair?: string; service?: ServiceKey; supplier?: string | null; start?: { paidTo: string; amount: number; what: string; office?: boolean }; onSaved?: (id: string) => Promise<void>; onClose: () => void;
}) {
  const a = useAccess();
  const approver = moneyYes(a);
  const refresh = useRefreshMoney();
  const today = kigaliToday();
  const { data: suppliers = [] } = useSuppliers();
  const { data: fleet } = useCarsAndDrivers();
  const { data: past = [] } = useExpenses(shiftDay(today, -365));
  const limit = Number(useFleetSettings().data?.expense_limit ?? 50000);
  const [service, setService] = useState<ServiceKey | ''>(expense?.service ?? firstService ?? '');
  const [supplier, setSupplier] = useState(expense?.supplier_id ?? firstSupplier ?? '');
  const [paidTo, setPaidTo] = useState(expense?.paid_to ?? start?.paidTo ?? '');
  const [car, setCar] = useState(expense ? expense.vehicle_id ?? 'office' : vehicle ?? (start?.office ? 'office' : ''));
  const [what, setWhat] = useState(expense?.what ?? start?.what ?? '');
  const [amount, setAmount] = useState(expense ? String(Math.round(expense.amount)) : start ? String(Math.round(start.amount)) : '');
  const [day, setDay] = useState(expense?.spent_on ?? today);
  const [account, setAccountRaw] = useState(expense?.account_id ?? localStorage.getItem(LAST) ?? '');
  const [receipt, setReceipt] = useState<string[]>([]);
  const [bears, setBears] = useState<Bears>(expense?.bears ?? 'kivu');
  const [driver, setDriver] = useState(expense?.driver_id ?? '');
  const [note, setNote] = useState('');
  const [adding, setAdding] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const setAccount = (id: string) => { setAccountRaw(id); localStorage.setItem(LAST, id); };

  const n = Number(amount);
  const forService = suppliers.filter((s) => s.status !== 'stopped' && (!service || s.services.includes(service)));
  const others = suppliers.filter((s) => s.status !== 'stopped' && !forService.includes(s));
  const chosen = suppliers.find((s) => s.id === supplier) ?? null;
  const free = !!service && NO_SUPPLIER_NEEDED.includes(service);
  const { last, high } = priceHint(past.filter((e) => e.id !== expense?.id), supplier, service, n);
  const carRow = fleet?.cars.find((c) => c.id === car);
  const onCar = fleet?.drivers.filter((d) => d.vehicle_id === car && d.contract_status !== 'ended') ?? [];
  // The same people paid on the same day count together, so a cost split in two still asks.
  const sameDay = past.filter((e) => e.status === 'paid' && e.spent_on === day && !e.decided_at && (supplier ? e.supplier_id === supplier : !e.supplier_id && !!paidTo.trim() && e.paid_to?.trim().toLowerCase() === paidTo.trim().toLowerCase())).reduce((s, e) => s + e.amount, 0);
  const asks = !expense && !approver && (n + sameDay > limit || chosen?.status === 'waiting');

  const missing = !service ? 'Choose what it was for.' : !supplier && !free ? 'Choose the supplier.' : !supplier && paidTo.trim().length < 2 ? 'Write who was paid.' : !car ? 'Choose the car, or the office.'
    : !n ? 'Write the amount.' : service === 'other' && what.trim().length < 3 ? 'Write what it was for.' : bears === 'driver' && !driver ? 'Choose the driver who pays.' : bears === 'owner' && !carRow?.owner_id ? 'Only a car with an owner can send the cost to an owner.'
    : !asks && !account ? 'Choose the account.' : expense && note.trim().length < 5 ? 'Say what was wrong.' : photoBusy ? 'Wait for the photo.' : '';

  const save = async () => {
    setBusy(true); setError('');
    const p = { service, supplier_id: supplier || null, paid_to: supplier ? null : paidTo, vehicle_id: car === 'office' ? null : car, what, amount: n, spent_on: asks ? today : day, account_id: account || null, bears, driver_id: bears === 'driver' ? driver : null, receipt_path: receipt[0] ?? null, repair_id: repair ?? null };
    const { data: id, error: e } = expense ? await supabase.rpc('correct_expense', { p_id: expense.id, p, p_note: note }) : await supabase.rpc('record_expense', { p });
    setBusy(false);
    if (e) { setError(errorText(e, 'The expense was not saved. Try again.')); return; }
    if (onSaved && !expense) await onSaved(id as string);
    await refresh(); onClose();
  };

  return (
    <>
      <Modal open onClose={onClose} title={expense ? 'Correct this expense' : 'Record an expense'} subtitle={expense ? 'The old version is kept too' : 'Less than a minute'} maxWidth="max-w-lg">
        <form className="space-y-6 text-[16px]" onSubmit={(e) => { e.preventDefault(); if (!missing) void save(); }}>
          <Field label="1. What was it for?">{(id) => (
            <select id={id} className="input" value={service} onChange={(e) => { const k = e.target.value as ServiceKey; setService(k); if (chosen && !chosen.services.includes(k)) setSupplier(''); }}>
              <option value="">Choose</option>
              {SERVICE_GROUPS.map((g) => <optgroup key={g.label} label={g.label}>{g.items.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</optgroup>)}
            </select>)}</Field>

          <div>
            <Field label="2. Who was paid?" hint={chosen ? [chosen.phone, chosen.pay_number && `Pay to ${chosen.pay_number}${chosen.pay_name ? `, ${chosen.pay_name}` : ''}`, chosen.status === 'waiting' && 'waits for a yes from Administration'].filter(Boolean).join('. ') : undefined}>{(id) => (
              <select id={id} className="input" value={supplier} onChange={(e) => (e.target.value === 'new' ? setAdding(true) : setSupplier(e.target.value))}>
                <option value="">{free ? 'Someone else, not saved' : 'Choose'}</option>
                {forService.map((s) => <option key={s.id} value={s.id}>{s.name}{s.status === 'waiting' ? ' (waits for a yes)' : ''}</option>)}
                {others.length > 0 && <optgroup label="Other suppliers">{others.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>}
                <option value="new">Add a new supplier</option>
              </select>)}</Field>
            {free && !supplier && <input className="input mt-2" aria-label="Who was paid" placeholder="Who was paid, for example: Moto to the garage" maxLength={120} value={paidTo} onChange={(e) => setPaidTo(e.target.value)} />}
          </div>

          <Field label="3. For which car?" hint={service && IN_ONBOARDING.includes(service as ServiceKey) && !expense ? 'For a car that has just joined, this may already be counted in its onboarding fee.' : undefined}>{(id) => (
            <select id={id} className="input" value={car} onChange={(e) => { setCar(e.target.value); setDriver(''); if (e.target.value === 'office') setBears('kivu'); }}>
              <option value="">Choose</option><option value="office">Not a car: the office</option>
              {fleet?.cars.map((c) => <option key={c.id} value={c.id}>{c.plate_number}</option>)}
            </select>)}</Field>

          <div className="space-y-4">
            <Field label="4. How much?" hint={last ? <span className={high ? 'text-danger font-medium' : ''}>{high ? 'Much higher than last time. ' : ''}Last time: {rwf(last.amount)} on {dayText(last.spent_on)}.</span> : undefined}>{(id) => <Money id={id} value={amount} onChange={setAmount} />}</Field>
            {asks && n > 0 ? <p className="rounded-[10px] bg-inset px-4 py-3 text-[15px]">{chosen?.status === 'waiting' ? 'This supplier is new' : `This is above ${rwf(limit)}${sameDay ? ' with what was already paid that day' : ''}`}, so Administration says yes first. Pay only after the yes.</p>
              : <AccountPick value={account} onChange={setAccount} />}
            {!asks && <div><p className="font-medium mb-1.5">Paid on</p><DateInput value={day} max={today} onChange={setDay} /></div>}
          </div>

          {!expense && <Photos label="5. The receipt" hint="No receipt yet? Save it now and add the photo before tomorrow evening." folder="receipts" value={receipt} onChange={setReceipt} onBusy={setPhotoBusy} />}

          <Field label={service === 'other' ? 'What was it?' : 'What was done? (optional)'}>{(id) => <input id={id} className="input" maxLength={500} value={what} onChange={(e) => setWhat(e.target.value)} placeholder="For example: front bumper and one light" />}</Field>

          {car !== 'office' && <div className="space-y-3">
            <Choice label="6. Who bears the cost?" items={(Object.keys(BEARS) as Bears[]).map((k) => [k, BEARS[k]])} value={bears} onChange={(k) => { setBears(k); if (k === 'driver' && onCar.length === 1) setDriver(onCar[0].id); }} />
            {bears === 'owner' && <p className="text-[15px] text-fg-muted">It comes off the owner’s next payment. Administration sees it in Tuesday’s list.</p>}
            {bears === 'driver' && <Field label="Which driver?" hint="It is added to what they owe, once Administration confirms it.">{(id) => (
              <select id={id} className="input" value={driver} onChange={(e) => setDriver(e.target.value)}>
                <option value="">Choose</option>
                {onCar.length > 0 && <optgroup label="On this car">{onCar.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</optgroup>}
                <optgroup label="Other drivers">{fleet?.drivers.filter((d) => !onCar.includes(d)).map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</optgroup>
              </select>)}</Field>}
          </div>}
          {expense && <Field label="What was wrong?">{(id) => <input id={id} className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: I typed one zero too many" />}</Field>}
          <Save busy={busy} error={error} missing={missing}>{expense ? 'Save the correction' : asks ? 'Ask Administration' : `Save${service ? ` ${SERVICE[service as ServiceKey].toLowerCase()}` : ''}`}</Save>
        </form>
      </Modal>
      {adding && <SupplierModal service={service || undefined} approver={approver} onClose={() => setAdding(false)} onSaved={setSupplier} />}
    </>
  );
}
