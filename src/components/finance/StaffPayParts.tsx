import { useState } from 'react';
import { Gift, Plus, Trash2 } from 'lucide-react';
import { rwf } from '../../ui/kit';
import { Benefit, BENEFIT_KINDS, BenefitKind, benefitName, monthlyOf, PayBreakdown, RATES } from '../../lib/rwPayroll';

// Pieces of Staff & contracts: the benefits a person gets (picked from a
// list, "Other" for anything else) and what their pay comes to - the gross
// salary behind the net, and the monthly cost to Kivu Ride.

/** Pick benefits from a list; each with its cost a month or a year. */
export function BenefitsEditor({ value, onChange }: { value: Benefit[]; onChange: (v: Benefit[]) => void }) {
  const [adding, setAdding] = useState<BenefitKind | ''>('');
  const used = new Set(value.filter((b) => b.kind !== 'other').map((b) => b.kind));
  const add = (kind: BenefitKind) => { onChange([...value, { kind, label: null, amount: 0, per: kind === 'medical' ? 'year' : 'month', taxable: BENEFIT_KINDS[kind].taxable }]); setAdding(''); };
  const put = (i: number, patch: Partial<Benefit>) => onChange(value.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  return (
    <div className="space-y-2">
      {value.map((b, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(14rem,auto)_auto_auto] gap-2 items-center">
          {b.kind === 'other'
            ? <input className="input h-9" placeholder="What is it?" value={b.label ?? ''} onChange={(e) => put(i, { label: e.target.value })} />
            : <span className="text-body font-medium truncate" title={BENEFIT_KINDS[b.kind].hint}>{BENEFIT_KINDS[b.kind].label}</span>}
          <div className="flex items-center gap-1">
            <input className="input h-9 w-32 text-right tabular-nums" inputMode="numeric" placeholder="RWF" value={b.amount ? b.amount.toLocaleString('en-US') : ''} onChange={(e) => put(i, { amount: Number(e.target.value.replace(/[^\d]/g, '')) || 0 })} />
            <select className="input h-9 w-[6.5rem] px-2" value={b.per} onChange={(e) => put(i, { per: e.target.value as Benefit['per'] })}>
              <option value="month">a month</option><option value="year">a year</option>
            </select>
          </div>
          <label className="flex items-center gap-1 text-caption text-fg-muted" title="Counted as income for PAYE and RSSB"><input type="checkbox" checked={b.taxable} onChange={(e) => put(i, { taxable: e.target.checked })} /> taxed</label>
          <button type="button" className="p-1.5 rounded hover:bg-hover text-fg-subtle" title="Remove" onClick={() => onChange(value.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
          {b.per === 'year' && b.amount > 0 && <p className="col-span-4 -mt-1 text-micro text-fg-subtle">= {rwf(monthlyOf(b))} a month</p>}
        </div>
      ))}
      <div className="flex items-center gap-2">
        <select className="input h-9 max-w-xs" value={adding} onChange={(e) => { const k = e.target.value as BenefitKind; if (k) add(k); }}>
          <option value="">+ Add a benefit…</option>
          {(Object.keys(BENEFIT_KINDS) as BenefitKind[]).filter((k) => k === 'other' || !used.has(k)).map((k) => <option key={k} value={k}>{BENEFIT_KINDS[k].label}</option>)}
        </select>
        {value.length === 0 && <span className="text-caption text-fg-subtle flex items-center gap-1"><Plus size={12} /> rent, transport, medical insurance, gym, …</span>}
      </div>
    </div>
  );
}

/** Net → gross → cost to Kivu Ride, a month. */
export function PayCard({ pay, benefits, bonus }: { pay: PayBreakdown; benefits: Benefit[]; bonus?: number }) {
  const row = (l: string, v: number, o: { strong?: boolean; muted?: boolean; sign?: string } = {}) => (
    <div className={`flex justify-between gap-3 py-0.5 ${o.strong ? 'font-semibold text-fg' : o.muted ? 'text-fg-muted' : ''}`}>
      <span>{l}</span><span className="tabular-nums">{o.sign ?? ''}{rwf(v)}</span>
    </div>
  );
  if (!(pay.net > 0)) return <p className="text-caption text-fg-subtle">Enter the net salary to see the gross salary and the monthly cost.</p>;
  const pct = (x: number) => `${+(x * 100).toFixed(1)}%`;
  return (
    <div className="grid sm:grid-cols-2 gap-3 text-body">
      <div className="rounded-lg bg-inset px-3 py-2">
        <p className="text-micro uppercase tracking-wide text-fg-subtle font-semibold mb-1">Their salary, a month</p>
        {row('Net salary (they receive)', pay.net, { strong: true })}
        {row('PAYE (income tax)', pay.paye, { muted: true, sign: '+ ' })}
        {row(`RSSB pension, their ${pct(RATES.pension)}`, pay.pensionEmployee, { muted: true, sign: '+ ' })}
        {row(`Maternity, their ${pct(RATES.maternity)}`, pay.maternityEmployee, { muted: true, sign: '+ ' })}
        {row(`CBHI (Mutuelle) ${pct(RATES.cbhi)}`, pay.cbhi, { muted: true, sign: '+ ' })}
        <div className="border-t border-line mt-1 pt-1">{row('Gross salary', pay.gross, { strong: true })}</div>
        {pay.taxableBenefits > 0 && <p className="text-micro text-fg-subtle mt-1">PAYE and RSSB include {rwf(pay.taxableBenefits)} of taxed benefits.</p>}
      </div>
      <div className="rounded-lg bg-accent/5 border border-accent/20 px-3 py-2">
        <p className="text-micro uppercase tracking-wide text-fg-subtle font-semibold mb-1">Cost to Kivu Ride, a month</p>
        {row('Gross salary', pay.gross)}
        {benefits.filter((b) => b.amount > 0).map((b, i) => <div key={i}>{row(benefitName(b), monthlyOf(b), { muted: true, sign: '+ ' })}</div>)}
        {row(`RSSB pension, Kivu Ride's ${pct(RATES.pension)}`, pay.pensionEmployer, { muted: true, sign: '+ ' })}
        {row(`Maternity ${pct(RATES.maternity)} + hazards ${pct(RATES.hazards)}`, pay.maternityEmployer + pay.hazards, { muted: true, sign: '+ ' })}
        <div className="border-t border-line mt-1 pt-1">{row('Total cost', pay.cost, { strong: true })}</div>
        {!!bonus && <p className="text-micro text-fg-subtle mt-1 flex items-center gap-1"><Gift size={11} /> Plus the performance bonus when earned (up to {rwf(bonus)}).</p>}
      </div>
      <p className="sm:col-span-2 text-micro text-fg-subtle">Rwanda rates checked {RATES.checkedOn}: PAYE 0/10/20/30%, RSSB pension {pct(RATES.pension)} + {pct(RATES.pension)}, maternity {pct(RATES.maternity)} each, hazards {pct(RATES.hazards)}, CBHI {pct(RATES.cbhi)}. Have the accountant confirm them.</p>
    </div>
  );
}
