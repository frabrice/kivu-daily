import { useState } from 'react';
import Modal from '../../components/Modal';
import DateInput from '../../components/DateInput';
import LogCallDrawer from '../../components/fleet/LogCallDrawer';
import { Choice, Field, Loading, Money, NotLoaded, Save } from '../../components/fleetMoney/parts';
import { Driver, supabase } from '../../lib/supabase';
import { errorText } from '../../lib/checkIns';
import { kigaliDay, kigaliToday } from '../../lib/kigali';
import { useAccess } from '../../os/access';
import { dayText, OldDebt, useOldDebts, useRefreshMoney } from '../../lib/fleetMoney';
import { Label, rwf } from '../../ui/kit';
import { simpleButton, SimplePage, SimpleSection } from '../../ui/simple';

export const promiseBroken = (d: OldDebt) => !!d.promised_at && Date.parse(d.promised_at) < Date.now();

/** Drivers who stopped and still owe. Nobody falls off this list until it is paid, or Administration cancels it. */
export default function OldDebtsPage() {
  const a = useAccess();
  const q = useOldDebts();
  const refresh = useRefreshMoney();
  const [act, setAct] = useState<{ kind: 'call' | 'pay' | 'cancel'; d: OldDebt } | null>(null);
  const all = q.data ?? [];
  const staff = a.in('fleet', 'finance') || a.grants.has('recovery');
  const row = (d: OldDebt) => (
    <li key={d.driver_id} className="flex flex-wrap items-center gap-x-5 gap-y-2 py-4">
      <div className="flex-1 min-w-[230px]"><p className="font-medium">{d.full_name} <b className="tabular-nums">{rwf(d.owes)}</b></p>
        <p className="text-[14px] text-fg-muted">{d.plate ?? 'No car'}, last drove in the week of {dayText(d.last_week)}. {d.last_call ? `Last call ${dayText(kigaliDay(d.last_call))}.` : 'Not called since.'} {d.paid_since > 0 ? `Paid ${rwf(Number(d.paid_since))} since.` : ''}</p>
        {d.promised_at && <p className="mt-1"><Label tone={promiseBroken(d) ? 'danger' : 'attention'}>{promiseBroken(d) ? 'Promise not kept: ' : 'Promised '}{d.promised_amount ? `${rwf(Number(d.promised_amount))}, ` : ''}{dayText(kigaliDay(d.promised_at))}</Label></p>}</div>
      {staff && <>{d.phone && <a className={simpleButton} href={`tel:${d.phone.replace(/[^\d+]/g, '')}`}>Call</a>}
        <button type="button" className={simpleButton} onClick={() => setAct({ kind: 'call', d })}>Write the promise</button>
        <button type="button" className={simpleButton} onClick={() => setAct({ kind: 'pay', d })}>They paid</button></>}
      {a.isMd && !d.followed && <button type="button" className="min-h-[44px] px-2 text-fg-muted hover:text-fg" onClick={() => setAct({ kind: 'cancel', d })}>Cancel the debt</button>}
    </li>
  );
  const out = all.filter((d) => !d.followed), inWeek = all.filter((d) => d.followed);
  return (
    <SimplePage over="Recovery" title={q.isLoading ? 'Old debts' : all.length ? `${all.length} driver${all.length === 1 ? '' : 's'} who stopped still owe${all.length === 1 ? 's' : ''} ${rwf(all.reduce((n, d) => n + d.owes, 0))}` : 'Nobody who stopped owes us anything'}>
      {q.error ? <NotLoaded /> : q.isLoading ? <Loading /> : <>
        <SimpleSection title="Not in this week’s list"><p className="text-[14px] text-fg-muted mb-1">First check their garage and battery days: those were not theirs to pay. Then call, and write a date and an amount.</p>
          <ul className="divide-y divide-line border-b border-line">{out.map(row)}{!out.length && <li className="py-4 text-fg-muted">Nobody.</li>}</ul></SimpleSection>
        {inWeek.length > 0 && <SimpleSection title="Stopped, still followed in this week"><ul className="divide-y divide-line border-b border-line">{inWeek.map(row)}</ul></SimpleSection>}
      </>}
      {act?.kind === 'call' && <LogCallDrawer driver={{ id: act.d.driver_id, full_name: act.d.full_name, phone: act.d.phone } as Driver} owes={act.d.owes} canTake={false} onClose={() => setAct(null)} onSaved={() => void refresh()} />}
      {act && act.kind !== 'call' && <DebtMoney kind={act.kind} d={act.d} onClose={() => setAct(null)} />}
    </SimplePage>
  );
}

function DebtMoney({ kind, d, onClose }: { kind: 'pay' | 'cancel'; d: OldDebt; onClose: () => void }) {
  const refresh = useRefreshMoney();
  const today = kigaliToday();
  const [amount, setAmount] = useState(kind === 'cancel' ? String(Math.round(d.owes)) : '');
  const [day, setDay] = useState(today);
  const [method, setMethod] = useState<'momo' | 'bank'>('momo');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const n = Number(amount);
  const missing = !n ? 'Write the amount.' : n > d.owes ? `They owe ${rwf(d.owes)}.` : kind === 'cancel' && text.trim().length < 5 ? 'Write why.' : '';
  const save = async () => {
    setBusy(true); setError('');
    const { error: e } = kind === 'cancel' ? await supabase.rpc('cancel_old_debt', { p_driver: d.driver_id, p_amount: n, p_reason: text })
      // A driver still in this week's list pays into the week, like everybody.
      : d.followed ? await supabase.rpc('recovery_record_payment', { p_driver: d.driver_id, p_day: day, p_amount: n, p_method: method, p_bank: text || null, p_covers: 'balance' })
      : await supabase.rpc('record_old_debt_payment', { p_driver: d.driver_id, p_day: day, p_amount: n, p_method: method, p_bank: text || null });
    setBusy(false);
    if (e) { setError(errorText(e, 'It was not saved. Try again.')); return; }
    await refresh(); onClose();
  };
  return (
    <Modal open onClose={onClose} title={kind === 'pay' ? `${d.full_name} paid` : `Cancel the debt of ${d.full_name}`} subtitle={`Owes ${rwf(d.owes)}`}>
      <form className="space-y-6 text-[16px]" onSubmit={(e) => { e.preventDefault(); if (!missing) void save(); }}>
        <Field label={kind === 'pay' ? 'How much?' : 'How much is cancelled?'}>{(id) => <Money id={id} value={amount} onChange={setAmount} />}</Field>
        {kind === 'pay' ? <><div><p className="font-medium mb-1.5">Paid on</p><DateInput value={day} max={today} onChange={setDay} /></div>
          <Choice label="How?" items={[['momo', 'MoMo'], ['bank', 'Bank']]} value={method} onChange={setMethod} />
          {method === 'bank' && <Field label="Which bank? (optional)">{(id) => <input id={id} className="input" value={text} onChange={(e) => setText(e.target.value)} />}</Field>}</>
          : <Field label="Why?" hint="Kept with your name and today’s date.">{(id) => <input id={id} className="input" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />}</Field>}
        <Save busy={busy} error={error} missing={missing}>{kind === 'pay' ? 'Save the payment' : 'Cancel this debt'}</Save>
      </form>
    </Modal>
  );
}
