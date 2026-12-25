import { ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
import RecordIncomeModal from '../../components/fleetMoney/RecordIncomeModal';
import { Loading, NotLoaded } from '../../components/fleetMoney/parts';
import { supabase } from '../../lib/supabase';
import { errorText } from '../../lib/checkIns';
import { useApprovals } from '../../lib/approvals';
import { shiftDay } from '../../lib/fleet';
import { kigaliToday } from '../../lib/kigali';
import { useAccess } from '../../os/access';
import { BEARS, dayText, left, openProof, OwnerPay, priceHint, SERVICE, useExpenses, useFleetSettings, useRefreshMoney, useSuppliers } from '../../lib/fleetMoney';
import { rwf } from '../../ui/kit';
import { simpleButton, SimplePage, SimpleSection } from '../../ui/simple';
import { useExpenseNames } from './ExpensesPage';

/** One page for every yes: the owners' week, large expenses, new suppliers. */
export default function ApprovalsPage() {
  const a = useAccess();
  const w = useApprovals(true);
  const names = useExpenseNames();
  const refresh = useRefreshMoney();
  const past = useExpenses(shiftDay(kigaliToday(), -365)).data ?? [];
  const suppliers = useSuppliers().data ?? [];
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [no, setNo] = useState<{ key: string; why: string } | null>(null);
  const [income, setIncome] = useState(false);
  const run = async (key: string, fn: string, args: Record<string, unknown>) => {
    setBusy(key); setError('');
    const { error: e } = await supabase.rpc(fn, args);
    setBusy('');
    if (e) { setError(errorText(e, 'It was not saved. Try again.')); return; }
    setNo(null); await refresh();
  };
  /** Yes at once; no asks for a reason, except where none is needed. */
  const Answer = ({ k, yes, onYes, onNo, reason = true }: { k: string; yes: string; onYes: () => void; onNo: (why: string) => void; reason?: boolean }) => (
    <span className="flex gap-2"><button type="button" className="min-h-[44px] px-3 text-fg-muted hover:text-fg" disabled={!!busy} onClick={() => (reason ? setNo({ key: k, why: '' }) : onNo(''))}>No</button><button type="button" className={simpleButton} disabled={!!busy} onClick={onYes}>{busy === k ? 'Saving' : yes}</button></span>
  );
  const why = (k: string, onNo: (why: string) => void): ReactNode => no?.key === k && (
    <form className="w-full mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); onNo(no.why); }}>
      <input autoFocus className="input flex-1 min-w-[220px]" aria-label="Why not?" placeholder="Why not?" maxLength={500} value={no.why} onChange={(e) => setNo({ key: k, why: e.target.value })} />
      <button className={simpleButton} disabled={!!busy || no.why.trim().length < 3}>Send the no</button><button type="button" className="min-h-[44px] px-3 text-fg-muted" onClick={() => setNo(null)}>Go back</button></form>);
  const sum = (l: OwnerPay[]) => l.reduce((n, x) => n + left(x), 0);
  const group = (k: string, title: string, l: OwnerPay[], line: (x: OwnerPay) => ReactNode) => {
    if (!l.length) return null;
    const ids = l.map((x) => x.item!.id);
    const say = (yes: boolean, note = '') => void run(k, 'decide_owner_items', { p_ids: ids, p_yes: yes, p_note: note });
    return (
      <SimpleSection title={title} right={<Answer k={k} yes={`Yes to ${l.length === 1 ? 'it' : `all ${l.length}`}, ${rwf(sum(l))}`} onYes={() => say(true)} onNo={() => undefined} />}>
        {why(k, (n) => say(false, n))}
        <ul className="divide-y divide-line border-b border-line">{l.map((x) => (
          <li key={x.tx} className="flex flex-wrap items-center gap-x-5 gap-y-2 py-3.5"><div className="flex-1 min-w-[220px]"><p className="font-medium">{x.owner}, {x.plate}</p><p className="text-[14px] text-fg-muted">{line(x)}</p></div>
            {x.item!.proof_path && <button type="button" className="min-h-[44px] px-2 link" onClick={() => void openProof(x.item!.proof_path!)}>Proof</button>}<b className="tabular-nums">{rwf(left(x))}</b>
            {l.length > 1 && <span className="contents"><button type="button" className="min-h-[44px] px-2 text-fg-muted hover:text-fg" disabled={!!busy} onClick={() => setNo({ key: x.tx, why: '' })}>No</button>{why(x.tx, (n) => void run(x.tx, 'decide_owner_items', { p_ids: [x.item!.id], p_yes: false, p_note: n }))}</span>}
          </li>))}</ul>
      </SimpleSection>
    );
  };
  return (
    <SimplePage over="The fleet’s money" title={w.loading ? 'What waits for your yes' : w.count ? `${w.count === 1 ? 'One answer' : `${w.count} answers`} to give` : 'Nothing waits for your yes'}>
      <div className="-mt-6 flex flex-wrap gap-3">
        <button type="button" className={simpleButton} onClick={() => setIncome(true)}>Record income</button>
        <Link to="/finance/bank-check" className={simpleButton}>Bank check</Link>
        <Link to="/recovery/old-debts" className={simpleButton}>Old debts</Link>
      </div>
      {error && <p role="alert" className="text-danger">{error}</p>}
      {w.error ? <NotLoaded /> : w.loading ? <Loading /> : <>
        {group('sent', 'Owners to pay this week', w.sent, (x) => <>{dayText(x.item!.pay_on!)}. {x.pay_to || 'No account written'}{Number(x.item!.deduct) ? `. ${rwf(Number(x.item!.amount))} less ${rwf(Number(x.item!.deduct))} of costs` : ''}</>)}
        {w.costs.length > 0 && <SimpleSection title="Expenses, not paid yet"><ul className="divide-y divide-line border-b border-line">{w.costs.map((e) => {
          const hint = priceHint(past, e.supplier_id ?? '', e.service, e.amount), sup = suppliers.find((s) => s.id === e.supplier_id);
          const say = (yes: boolean, note = '') => void run(e.id, 'decide_expense', { p_id: e.id, p_yes: yes, p_note: note });
          return (
            <li key={e.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 py-4"><div className="flex-1 min-w-[230px]"><p className="font-medium">{rwf(e.amount)} for {SERVICE[e.service].toLowerCase()}, {names.car(e)}</p>
              <p className="text-[14px] text-fg-muted">{names.who(e)}{sup?.status === 'waiting' ? ', a new supplier: your yes is for them too' : ''}. {e.what ? `${e.what}. ` : ''}{BEARS[e.bears]} bears it.</p>
              {hint.last && <p className={`text-[14px] ${hint.high ? 'text-danger font-medium' : 'text-fg-muted'}`}>Last time: {rwf(hint.last.amount)} on {dayText(hint.last.spent_on)}.</p>}</div>
              {e.receipt_path && <button type="button" className="min-h-[44px] px-2 link" onClick={() => void openProof(e.receipt_path!)}>Paper</button>}
              <Answer k={e.id} yes="Yes" onYes={() => say(true)} onNo={() => undefined} />{why(e.id, (n) => say(false, n))}</li>); })}</ul></SimpleSection>}
        {w.people.length > 0 && <SimpleSection title="Suppliers"><ul className="divide-y divide-line border-b border-line">{w.people.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 py-4"><div className="flex-1 min-w-[230px]"><p className="font-medium">{s.new_pay ? `New payment number for ${s.name}` : `New: ${s.name}`}</p>
            <p className="text-[14px] text-fg-muted">{s.new_pay ? `From ${s.pay_number ?? 'cash'} to ${s.new_pay.number ?? 'cash'}${s.new_pay.name ? `, ${s.new_pay.name}` : ''}. Call them on ${s.phone ?? 'a number you know'} before you say yes` : `${s.services.map((k) => SERVICE[k]).join(', ')}. ${s.phone ?? 'No phone'}. ${s.pay_method === 'cash' ? 'Paid in cash' : `Pay to ${s.pay_number}${s.pay_name ? `, ${s.pay_name}` : ''}`}`}</p></div>
            <Answer k={s.id} yes="Yes" reason={false} onYes={() => void run(s.id, 'decide_supplier', { p_id: s.id, p_yes: true })} onNo={() => void run(s.id, 'decide_supplier', { p_id: s.id, p_yes: false })} /></li>))}</ul></SimpleSection>}
        {w.changed.length > 0 && <SimpleSection title="The owner’s account changed after your yes"><ul className="divide-y divide-line border-b border-line">{w.changed.map((x) => (
          <li key={x.tx} className="flex flex-wrap items-center gap-x-5 gap-y-2 py-4"><div className="flex-1 min-w-[230px]"><p className="font-medium">{x.owner}, {rwf(left(x))}</p><p className="text-[14px] text-fg-muted">Before: {x.item!.pay_to || 'none'}. Now: {x.pay_to || 'none'}</p></div>
            <button type="button" className={simpleButton} disabled={!!busy} onClick={() => void run(x.tx, 'renew_owner_item', { p_id: x.item!.id })}>Pay the new one</button></li>))}</ul></SimpleSection>}
        {group('claimed', 'Paid before, to confirm', w.claimed, (x) => <>Due {dayText(x.due)}, paid {dayText(x.item!.paid_on!)}{x.item!.note ? `. ${x.item!.note}` : ''}</>)}
      </>}
      {a.isMd && <Limit />}
      {income && <RecordIncomeModal onClose={() => setIncome(false)} />}
    </SimplePage>
  );
}

function Limit() {
  const refresh = useRefreshMoney();
  const s = useFleetSettings();
  const [v, setV] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const now = Number(s.data?.expense_limit ?? 50000);
  const save = async () => { const { error } = await supabase.rpc('set_expense_limit', { p_limit: Number(v) }); if (error) { setSaid(errorText(error, 'It was not saved.')); return; } await s.refetch(); await refresh(); setV(null); setSaid('Saved.'); };
  return (
    <SimpleSection title="The limit">
      {v === null ? <p className="text-fg-muted">Placide pays up to <b className="text-fg">{rwf(now)}</b> without asking. <button type="button" className="link min-h-[44px]" onClick={() => { setSaid(''); setV(String(now)); }}>Change it</button> {said}</p>
        : <form className="flex flex-wrap items-center gap-3" onSubmit={(e) => { e.preventDefault(); void save(); }}><input className="input w-40" inputMode="numeric" aria-label="Limit in RWF" value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ''))} /><button className={simpleButton} disabled={!v}>Save</button><button type="button" className="min-h-[44px] px-3 text-fg-muted" onClick={() => setV(null)}>Go back</button><span className="text-danger">{said}</span></form>}
    </SimpleSection>
  );
}
