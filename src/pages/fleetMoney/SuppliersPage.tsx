import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import SupplierModal from '../../components/fleetMoney/SupplierModal';
import ExpenseModal from '../../components/fleetMoney/ExpenseModal';
import Modal from '../../components/Modal';
import { Loading, NotLoaded } from '../../components/fleetMoney/parts';
import { kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { useAccess } from '../../os/access';
import { dayText, Expense, moneyYes, SERVICE, ServiceKey, Supplier, useExpenses, useSuppliers } from '../../lib/fleetMoney';
import { Label, rwf } from '../../ui/kit';
import { simpleButton, SimplePage, SimpleSection } from '../../ui/simple';
import { useExpenseNames } from './ExpensesPage';

const TONE = { waiting: 'attention', approved: 'success', stopped: 'neutral' } as const;
const WORD = { waiting: 'Waits for a yes', approved: 'Approved', stopped: 'We stopped' } as const;

export default function SuppliersPage() {
  const a = useAccess();
  const approver = moneyYes(a);
  const [params, setParams] = useSearchParams();
  const suppliers = useSuppliers();
  const expenses = useExpenses(shiftDay(kigaliToday(), -365));
  const [q, setQ] = useState('');
  const [service, setService] = useState<ServiceKey | ''>('');
  const [adding, setAdding] = useState(false);
  const all = suppliers.data ?? [];
  const used = [...new Set(all.flatMap((s) => s.services))];
  const shown = all.filter((s) => (!service || s.services.includes(service)) && `${s.name} ${s.phone ?? ''} ${s.pay_number ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  const paidTo = (id: string) => (expenses.data ?? []).filter((e) => e.supplier_id === id && e.status === 'paid');
  const one = all.find((s) => s.id === params.get('s')) ?? null;
  return (
    <SimplePage over={<Link to="/fleet/expenses" className="hover:text-fg">Fleet expenses</Link>} title="People we work with">
      <div className="-mt-6 flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary min-h-[44px] px-5 text-[15px]" onClick={() => setAdding(true)}>New supplier</button>
        <input className="input flex-1 min-w-[180px]" aria-label="Find a supplier" placeholder="Find a name or phone" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input w-auto" aria-label="What they do" value={service} onChange={(e) => setService(e.target.value as ServiceKey)}><option value="">Every service</option>{used.map((k) => <option key={k} value={k}>{SERVICE[k]}</option>)}</select>
      </div>
      {suppliers.error ? <NotLoaded /> : suppliers.isLoading ? <Loading /> : (
        <ul className="-mt-6 divide-y divide-line border-y border-line">
          {shown.map((s) => { const got = paidTo(s.id); return (
            <li key={s.id}><button type="button" onClick={() => setParams({ s: s.id })} className="w-full text-left flex flex-wrap items-center gap-x-6 gap-y-1 py-4 min-h-[44px] rounded-[8px] hover:bg-hover">
              <span className="flex-1 min-w-[200px]"><span className="block font-semibold">{s.name}</span><span className="block text-[14px] text-fg-muted">{s.services.map((k) => SERVICE[k]).join(', ')}</span></span>
              <span className="text-[14px] text-fg-muted">{got.length ? `${rwf(got.reduce((x, e) => x + e.amount, 0))} in a year` : 'Not paid yet'}</span>
              {(s.status !== 'approved' || s.new_pay) && <Label tone={s.new_pay ? 'attention' : TONE[s.status]}>{s.new_pay ? 'New number waits' : WORD[s.status]}</Label>}
            </button></li>); })}
          {!shown.length && <li className="py-4 text-fg-muted">{all.length ? 'Nobody by that name.' : 'Nobody is saved yet. Add the garage you use most first.'}</li>}
        </ul>
      )}
      {adding && <SupplierModal approver={approver} onClose={() => setAdding(false)} onSaved={(id) => setParams({ s: id })} />}
      {one && <Card s={one} paid={paidTo(one.id)} approver={approver} onClose={() => setParams({})} />}
    </SimplePage>
  );
}

function Card({ s, paid, approver, onClose }: { s: Supplier; paid: Expense[]; approver: boolean; onClose: () => void }) {
  const names = useExpenseNames();
  const [mode, setMode] = useState<'' | 'edit' | 'pay'>('');
  if (mode === 'edit') return <SupplierModal supplier={s} approver={approver} onClose={() => setMode('')} onSaved={() => undefined} />;
  if (mode === 'pay') return <ExpenseModal supplier={s.id} service={s.services.length === 1 ? s.services[0] : undefined} onClose={() => setMode('')} />;
  const usual = s.services.map((k) => { const x = paid.filter((e) => e.service === k).map((e) => e.amount).sort((a, b) => a - b); return { k, n: x.length, min: x[0], max: x[x.length - 1] }; }).filter((x) => x.n);
  return (
    <Modal open onClose={onClose} title={s.name} subtitle={s.services.map((k) => SERVICE[k]).join(', ')} maxWidth="max-w-lg">
      <div className="space-y-6 text-[16px]">
        <dl className="divide-y divide-line border-y border-line">
          {([['State', <Label key="l" tone={TONE[s.status]}>{WORD[s.status]}</Label>], ['Phone', s.phone ? <a key="p" className="link" href={`tel:${s.phone.replace(/[^\d+]/g, '')}`}>{s.phone}</a> : 'Not written'],
            ['Paid by', s.pay_method === 'cash' ? 'Cash' : s.pay_number ? `${s.pay_method === 'momo' ? 'MoMo' : 'Bank'} ${s.pay_number}${s.pay_name ? `, ${s.pay_name}` : ''}` : 'Not written'],
            ...(s.new_pay ? [['New number', `${s.new_pay.number ?? 'Cash'}, waits for a yes`]] : [])] as [string, React.ReactNode][]).map(([k, v]) => <div key={k} className="flex justify-between gap-6 py-3"><dt className="text-fg-muted">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}
        </dl>
        {s.note && <p className="whitespace-pre-wrap">{s.note}</p>}
        <div className="flex flex-wrap gap-3">{s.status !== 'stopped' && <button type="button" className={simpleButton} onClick={() => setMode('pay')}>Record an expense</button>}<button type="button" className={simpleButton} onClick={() => setMode('edit')}>Change</button></div>
        {usual.length > 0 && <SimpleSection title="Usual prices"><ul className="divide-y divide-line border-b border-line">{usual.map((u) => <li key={u.k} className="flex justify-between gap-6 py-3"><span>{SERVICE[u.k]}</span><span className="tabular-nums text-right">{u.min === u.max ? rwf(u.min) : `${rwf(u.min)} to ${rwf(u.max)}`}</span></li>)}</ul></SimpleSection>}
        <SimpleSection title="Everything paid" right={<b className="tabular-nums">{rwf(paid.reduce((x, e) => x + e.amount, 0))}</b>}>
          <ul className="divide-y divide-line border-b border-line">{paid.map((e) => <li key={e.id} className="flex justify-between gap-6 py-3"><span>{SERVICE[e.service]}, {names.car(e)}<span className="block text-[14px] text-fg-muted">{dayText(e.spent_on)}{e.what ? `. ${e.what}` : ''}</span></span><span className="tabular-nums">{rwf(e.amount)}</span></li>)}{!paid.length && <li className="py-3 text-fg-muted">Nothing yet.</li>}</ul>
        </SimpleSection>
      </div>
    </Modal>
  );
}
