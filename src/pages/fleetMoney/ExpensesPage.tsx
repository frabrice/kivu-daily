import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import Modal from '../../components/Modal';
import DateInput from '../../components/DateInput';
import ExpenseModal from '../../components/fleetMoney/ExpenseModal';
import { AccountPick, Field, Loading, NotLoaded, Photos, Save } from '../../components/fleetMoney/parts';
import { supabase } from '../../lib/supabase';
import { errorText } from '../../lib/checkIns';
import { kFormat, kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { sundayOf } from '../../lib/recovery';
import { useCarMoney } from '../../lib/carMoney';
import { BEARS, dayText, Expense, noReceipt, openProof, SERVICE, useCarsAndDrivers, useExpenses, useRefreshMoney, useSuppliers } from '../../lib/fleetMoney';
import { Label, rwf, rwfShort } from '../../ui/kit';
import { simpleButton, SimplePage, SimpleSection } from '../../ui/simple';

export const periods = (today: string): [string, string, string][] => {
  const w = sundayOf(today), m = `${today.slice(0, 7)}-01`, before = shiftDay(m, -1);
  return [['This week', w, today], ['Last week', shiftDay(w, -7), shiftDay(w, -1)], ['This month', m, today], ['Last month', `${before.slice(0, 7)}-01`, before]];
};
const STATUS = { waiting: ['Waits for a yes', 'attention'], approved: ['Yes, not paid yet', 'accent'], paid: ['Paid', 'success'], refused: ['No', 'danger'], cancelled: ['Cancelled', 'neutral'] } as const;

export function useExpenseNames() {
  const { data: suppliers = [] } = useSuppliers();
  const { data: fleet } = useCarsAndDrivers();
  return {
    who: (e: Expense) => suppliers.find((s) => s.id === e.supplier_id)?.name ?? e.paid_to ?? 'Someone',
    car: (e: Expense) => (e.vehicle_id ? fleet?.cars.find((c) => c.id === e.vehicle_id)?.plate_number ?? 'A car' : 'Office'),
    driver: (e: Expense) => fleet?.drivers.find((d) => d.id === e.driver_id)?.full_name.trim() ?? 'the driver',
  };
}

export default function ExpensesPage() {
  const [params, setParams] = useSearchParams();
  const today = kigaliToday();
  const [p, setP] = useState(0);
  const [, from, to] = periods(today)[p];
  const q = useExpenses(shiftDay(today, -65));
  const names = useExpenseNames();
  const [adding, setAdding] = useState(params.get('new') === '1');
  const [open, setOpen] = useState<string | null>(null);
  const [paying, setPaying] = useState<Expense | null>(null);
  const all = q.data ?? [];
  const shown = all.filter((e) => e.spent_on >= from && e.spent_on <= to && e.status !== 'waiting' && e.status !== 'approved');
  const paid = shown.filter((e) => e.status === 'paid');
  const total = paid.reduce((s, e) => s + e.amount, 0), ours = paid.filter((e) => e.bears === 'kivu').reduce((s, e) => s + e.amount, 0);
  const approved = all.filter((e) => e.status === 'approved'), waiting = all.filter((e) => e.status === 'waiting'), bare = all.filter((e) => noReceipt(e, today));
  const one = all.find((e) => e.id === open) ?? null;
  const row = (e: Expense, right: React.ReactNode, note?: string) => (
    <li key={e.id} className="flex items-center gap-4 py-3.5">
      <button type="button" className="flex-1 min-w-0 text-left min-h-[44px] rounded-[8px] hover:bg-hover" onClick={() => setOpen(e.id)}>
        <span className="block font-medium">{SERVICE[e.service]}, {names.car(e)}</span>
        <span className="block text-[14px] text-fg-muted">{note ?? `${dayText(e.spent_on)}, ${names.who(e)}${e.bears === 'kivu' ? '' : `. ${BEARS[e.bears]} pays`}`}</span>
      </button>{right}
    </li>
  );
  return (
    <SimplePage over="Fleet expenses" title={q.isLoading ? 'Expenses' : `${rwf(total)} spent ${['this week', 'last week', 'this month', 'last month'][p]}`}>
      <div className="-mt-6 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary min-h-[44px] px-5 text-[15px]" onClick={() => setAdding(true)}>Record an expense</button>
        <Link to="/fleet/suppliers" className={simpleButton}>Suppliers</Link>
        <div role="group" aria-label="Which days" className="flex flex-wrap gap-1">{periods(today).map(([t], i) => <button key={t} type="button" aria-pressed={i === p} onClick={() => setP(i)} className={`min-h-[44px] px-3 rounded-[10px] text-[15px] ${i === p ? 'bg-accent-muted font-semibold' : 'text-fg-muted hover:bg-hover'}`}>{t}</button>)}</div>
      </div>
      {q.error && <NotLoaded />}
      {(approved.length > 0 || waiting.length > 0 || bare.length > 0) && (
        <SimpleSection title="To finish">
          <ul className="divide-y divide-line border-b border-line">
            {approved.map((e) => row(e, <button type="button" className={simpleButton} onClick={() => setPaying(e)}>Pay it</button>, `${rwf(e.amount)} to ${names.who(e)}. Administration said yes`))}
            {bare.map((e) => row(e, <button type="button" className={simpleButton} onClick={() => setOpen(e.id)}>Add receipt</button>, `${rwf(e.amount)} on ${dayText(e.spent_on)}. The receipt is missing`))}
            {waiting.map((e) => row(e, <Label tone="attention">Waits for a yes</Label>, `${rwf(e.amount)} to ${names.who(e)}. Do not pay yet`))}
          </ul>
        </SimpleSection>
      )}
      <SimpleSection title="Every expense" right={total !== ours && <span className="text-[14px] text-fg-muted">{rwf(ours)} is ours, the rest comes back</span>}>
        {q.isLoading ? <Loading /> : <ul className="divide-y divide-line border-b border-line">
          {shown.map((e) => row(e, <span className="shrink-0 text-right"><b className={`tabular-nums ${e.status === 'paid' ? '' : 'line-through text-fg-muted'}`}>{rwf(e.amount)}</b>{(noReceipt(e, today) || e.status !== 'paid') && <span className="block"><Label tone={e.status === 'paid' ? 'danger' : STATUS[e.status][1]}>{e.status === 'paid' ? 'No receipt' : STATUS[e.status][0]}</Label></span>}</span>))}
          {!shown.length && <li className="py-4 text-fg-muted">Nothing is recorded for these days.</li>}
        </ul>}
      </SimpleSection>
      <CarsMoney from={from} to={to} />
      {adding && <ExpenseModal onClose={() => { setAdding(false); if (params.get('new')) setParams({}, { replace: true }); }} />}
      {one && <ExpenseDetail e={one} names={names} onClose={() => setOpen(null)} />}
      {paying && <PayModal e={paying} who={names.who(paying)} onClose={() => setPaying(null)} />}
    </SimplePage>
  );
}

function CarsMoney({ from, to }: { from: string; to: string }) {
  const q = useCarMoney(from, to);
  const rows = (q.data ?? []).filter((c) => c.brought || c.owner || c.cost);
  return (
    <SimpleSection title="What each car leaves us">
      <p className="text-[14px] text-fg-muted mb-2">Paid in by its drivers, less what its owner gets, less what we spent on it. Work for companies is not counted here.</p>
      {q.isLoading ? <Loading /> : q.error ? <NotLoaded /> : !rows.length ? <p className="py-4 text-fg-muted">Nothing to count for these days.</p> : (
        <div className="overflow-x-auto"><table className="w-full min-w-[480px] text-[15px] tabular-nums">
          <thead><tr className="text-left text-[14px] text-fg-muted border-b border-line"><th className="py-2 font-medium">Car</th><th className="font-medium text-right">Brought in</th><th className="font-medium text-right">To the owner</th><th className="font-medium text-right">Cost</th><th className="font-medium text-right">Left for us</th></tr></thead>
          <tbody className="divide-y divide-line border-b border-line">{rows.map((c) => (
            <tr key={c.id}><th scope="row" className="py-2.5 text-left font-medium"><Link to={`/fleet/cars/${c.id}`} className="hover:underline underline-offset-4">{c.plate}</Link>{c.company && <span className="block text-[13px] font-normal text-fg-muted">With a company</span>}</th>
              <td className="text-right">{rwfShort(c.brought)}</td><td className="text-right">{rwfShort(c.owner)}</td><td className="text-right">{rwfShort(c.cost)}</td><td className={`text-right font-semibold ${c.left < 0 && !c.company ? 'text-danger' : ''}`}>{rwfShort(c.left)}</td></tr>))}</tbody>
        </table></div>
      )}
    </SimpleSection>
  );
}

export function PayModal({ e, who, onClose }: { e: Expense; who: string; onClose: () => void }) {
  const refresh = useRefreshMoney();
  const today = kigaliToday();
  const [account, setAccount] = useState('');
  const [day, setDay] = useState(today);
  const [receipt, setReceipt] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true); setError('');
    const { error: x } = await supabase.rpc('pay_expense', { p_id: e.id, p_account: account, p_day: day, p_receipt: receipt[0] ?? null });
    setBusy(false);
    if (x) { setError(errorText(x, 'It was not saved. Try again.')); return; }
    await refresh(); onClose();
  };
  return (
    <Modal open onClose={onClose} title={`${rwf(e.amount)} to ${who}`} subtitle={`${SERVICE[e.service]}. Pay it, then write it here`}>
      <form className="space-y-6 text-[16px]" onSubmit={(x) => { x.preventDefault(); if (account) void save(); }}>
        <AccountPick value={account} onChange={setAccount} />
        <div><p className="font-medium mb-1.5">Paid on</p><DateInput value={day} max={today} onChange={setDay} /></div>
        <Photos label="The receipt" folder="receipts" value={receipt} onChange={setReceipt} />
        <Save busy={busy} error={error} missing={account ? '' : 'Choose the account.'}>It is paid</Save>
      </form>
    </Modal>
  );
}

interface LogRow { id: string; action: string; before: Partial<Expense> | null; note: string | null; by_id: string | null; at: string }
const ACTION: Record<string, string> = { asked: 'Asked Administration', recorded: 'Recorded', approved: 'Yes', refused: 'No', paid: 'Paid', receipt: 'Receipt added', corrected: 'Corrected', cancelled: 'Cancelled' };
export function ExpenseDetail({ e, names, onClose }: { e: Expense; names: ReturnType<typeof useExpenseNames>; onClose: () => void }) {
  const refresh = useRefreshMoney();
  const [mode, setMode] = useState<'' | 'fix' | 'cancel'>('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const log = useQuery({
    queryKey: ['expense-log', e.id],
    queryFn: async () => {
      const [l, p] = await Promise.all([supabase.from('expense_log').select('id, action, before, note, by_id, at').eq('expense_id', e.id).order('at'), supabase.from('profiles').select('id, full_name')]);
      if (l.error) throw l.error;
      const by = new Map(((p.data ?? []) as { id: string; full_name: string }[]).map((x) => [x.id, x.full_name]));
      return ((l.data ?? []) as LogRow[]).map((x) => ({ ...x, by: by.get(x.by_id ?? '') ?? '' }));
    },
  });
  const run = async (fn: string, args: Record<string, unknown>) => {
    setBusy(true); setError('');
    const { error: x } = await supabase.rpc(fn, args);
    setBusy(false);
    if (x) { setError(errorText(x, 'It was not saved. Try again.')); return false; }
    await refresh(); return true;
  };
  if (mode === 'fix') return <ExpenseModal expense={e} onClose={onClose} />;
  return (
    <Modal open onClose={onClose} title={`${SERVICE[e.service]}, ${names.car(e)}`} subtitle={`${rwf(e.amount)} to ${names.who(e)}, ${dayText(e.spent_on)}`} maxWidth="max-w-lg">
      <div className="space-y-6 text-[16px]">
        <p><Label tone={STATUS[e.status][1]}>{STATUS[e.status][0]}</Label></p>
        {e.what && <p>{e.what}</p>}
        <p className="text-fg-muted">{e.bears === 'kivu' ? 'Kivu Ride bears this cost.' : e.bears === 'driver' ? `Added to what ${names.driver(e)} owes.` : e.owner_left > 0 ? `${rwf(e.owner_left)} still comes off the owner’s next payment.` : e.status === 'paid' ? 'Taken off the owner’s payment.' : 'It comes off the owner’s payment once it is paid.'}</p>
        {e.decision_note && <p>Administration: {e.decision_note}</p>}
        {e.receipt_path && <button type="button" className={simpleButton} onClick={() => void openProof(e.receipt_path!)}>See the receipt</button>}
        {e.status === 'paid' && !e.receipt_path && <Photos label="The receipt" folder="receipts" value={[]} onChange={(v) => { if (v[0]) void run('add_expense_receipt', { p_id: e.id, p_receipt: v[0] }); }} />}
        <div><p className="font-medium mb-1">What happened</p>
          {log.isLoading ? <Loading /> : <ul className="divide-y divide-line border-y border-line text-[15px]">{(log.data ?? []).map((l) => (
            <li key={l.id} className="py-2.5"><span className="font-medium">{ACTION[l.action] ?? l.action}</span><span className="text-fg-muted">{l.by ? ` by ${l.by}` : ''}, {kFormat(l.at, 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
              {l.note && <p>{l.note}</p>}{l.before?.amount !== undefined && <p className="text-[14px] text-fg-muted">Before: {rwf(Number(l.before.amount))}, {SERVICE[l.before.service!]}, {dayText(l.before.spent_on!)}</p>}</li>))}</ul>}
        </div>
        {error && <p role="alert" className="text-danger">{error}</p>}
        {!['cancelled', 'refused'].includes(e.status) && (mode === 'cancel' ? (
          <form className="space-y-3" onSubmit={async (x) => { x.preventDefault(); if (await run('correct_expense', { p_id: e.id, p: null, p_note: note })) onClose(); }}>
            <Field label="Why is it cancelled?" hint="It stays visible, crossed out, and no longer counts.">{(id) => <input id={id} className="input" value={note} onChange={(x) => setNote(x.target.value)} />}</Field>
            <div className="flex gap-3"><button className={simpleButton} disabled={busy || note.trim().length < 5}>Cancel this expense</button><button type="button" className="min-h-[44px] px-3 text-fg-muted" onClick={() => setMode('')}>Go back</button></div>
          </form>
        ) : <div className="flex flex-wrap gap-3">{e.status === 'paid' && <button type="button" className={simpleButton} onClick={() => setMode('fix')}>Correct it</button>}<button type="button" className="min-h-[44px] px-3 text-fg-muted hover:text-fg" onClick={() => setMode('cancel')}>Cancel it</button></div>)}
      </div>
    </Modal>
  );
}
