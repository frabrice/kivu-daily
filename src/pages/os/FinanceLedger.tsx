import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowDownLeft, ArrowUpRight, Download, Hourglass, Plus, Scale, ScrollText, Search, SlidersHorizontal, X } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { useFinanceData, TYPE_META, STATUS_META, ADJ_TARGET } from '../../lib/finance';
import { FinanceAdjustment, FinanceTransaction, FinanceTransactionType } from '../../lib/supabase';
import { EntityLink } from '../../os/EntityLink';
import { Main, Num, Table } from '../../ui/Table';
import { Label, PageHeader, StatCard, StatGrid, Tone, UnderlineTabs, rwf, rwfShort } from '../../ui/kit';
import FinanceTransactionDrawer from '../../components/finance/FinanceTransactionDrawer';
import { addDays, today } from '../../lib/performance';

type View = 'all' | 'waiting' | 'approved' | 'posted' | 'rejected' | 'adjustments';
type Period = 'all' | 'month' | 'last_month' | '30d' | '7d';
const STATUS_TONE: Record<string, Tone> = { pending: 'attention', checked: 'info', approved: 'accent', posted: 'success', rejected: 'danger' };
const fmtDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' });

// Finance's one ledger: every transaction (revenue, collections, owners,
// payroll, suppliers, transfers, expense claims...) with filters, totals
// and the same drawer to view, check, approve or edit.
export default function FinanceLedger() {
  const { profile } = useAuth();
  const { accounts, transactions, drivers, vehicles, documents, adjustments, loading, reload } = useFinanceData();
  const canEdit = profile?.role === 'managing_director' || profile?.department?.slug === 'finance';
  const [params] = useSearchParams();
  const [view, setView] = useState<View>(() => { const v = params.get('view'); return v === 'adjustments' || v === 'waiting' ? v : 'all'; });
  const [type, setType] = useState<FinanceTransactionType | ''>(() => ((params.get('type') ?? '') in TYPE_META ? (params.get('type') as FinanceTransactionType) : ''));
  const [direction, setDirection] = useState<'' | 'in' | 'out'>('');
  const [account, setAccount] = useState('');
  const [period, setPeriod] = useState<Period>('all');
  const [q, setQ] = useState('');
  const [drawer, setDrawer] = useState<{ tx: FinanceTransaction | null; editing: boolean } | null>(null);
  const t = today();

  const range = useMemo((): [string, string] | null => {
    if (period === 'month') return [`${t.slice(0, 8)}01`, t];
    if (period === 'last_month') { const d = new Date(`${t.slice(0, 8)}01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); const s = d.toISOString().slice(0, 10); return [s, addDays(`${t.slice(0, 8)}01`, -1)]; }
    if (period === '30d') return [addDays(t, -29), t];
    if (period === '7d') return [addDays(t, -6), t];
    return null;
  }, [period, t]);

  const base = useMemo(() => {
    const term = q.trim().toLowerCase();
    return transactions.filter((x) => {
      if (type && x.type !== type) return false;
      if (direction && x.direction !== direction) return false;
      if (account && x.account_id !== account) return false;
      if (range && (x.transaction_date < range[0] || x.transaction_date > range[1])) return false;
      if (term && ![x.reference, x.description, x.counterparty, TYPE_META[x.type]?.label].some((v) => v?.toLowerCase().includes(term))) return false;
      return true;
    }).sort((a, b) => b.transaction_date.localeCompare(a.transaction_date) || b.created_at.localeCompare(a.created_at));
  }, [transactions, type, direction, account, range, q]);

  const inView = (x: FinanceTransaction, v: View) => v === 'all' || (v === 'waiting' ? x.status === 'pending' || x.status === 'checked' : x.status === v);
  const rows = base.filter((x) => inView(x, view));

  const counted = base.filter((x) => (x.status === 'posted' || x.status === 'approved') && x.type !== 'transfer' && x.type !== 'management_margin' && x.type !== 'adjustment');
  const totalIn = counted.filter((x) => x.direction === 'in').reduce((s, x) => s + x.amount, 0);
  const totalOut = counted.filter((x) => x.direction === 'out').reduce((s, x) => s + x.amount, 0);
  const waiting = base.filter((x) => inView(x, 'waiting'));
  const accName = (id: string) => accounts.find((a) => a.id === id)?.name ?? '—';
  const active = [type, direction, account, q].filter(Boolean).length + (period !== 'all' ? 1 : 0);

  const csv = () => {
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = rows.map((x) => [x.transaction_date, x.reference, TYPE_META[x.type]?.label ?? x.type, x.direction, x.amount, x.status, accName(x.account_id), x.counterparty ?? '', x.description ?? ''].map((v) => esc(String(v))).join(','));
    const blob = new Blob([['Date,Reference,Type,Direction,Amount,Status,Account,Counterparty,Description', ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `kivu-ledger-${t}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };

  if (loading) return <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-24 skeleton rounded-card" />)}</div>;

  const sel = 'input py-1 text-small w-auto';
  return (
    <div className="animate-fade-in">
      <PageHeader icon={ScrollText} title="Ledger" subtitle="Every transaction in one place. Click a row to view, check, approve or edit it."
        actions={<>
          <button onClick={csv} className="btn-secondary"><Download size={14} /> CSV</button>
          {canEdit && <button onClick={() => setDrawer({ tx: null, editing: true })} className="btn-primary"><Plus size={14} /> New transaction</button>}
        </>} />

      <StatGrid cols={4}>
        <StatCard icon={ArrowDownLeft} label="Money in" value={rwfShort(totalIn)} sub={`${rwf(totalIn)} · approved and posted`} tone="success" />
        <StatCard icon={ArrowUpRight} label="Money out" value={rwfShort(totalOut)} sub={rwf(totalOut)} />
        <StatCard icon={Scale} label="Net" value={rwfShort(totalIn - totalOut)} tone={totalIn - totalOut < 0 ? 'danger' : undefined} sub="Transfers, margin entries and adjustments left out" />
        <StatCard icon={Hourglass} label="Waiting for approval" value={waiting.length} tone={waiting.length ? 'attention' : undefined} sub={rwf(waiting.reduce((s, x) => s + x.amount, 0))} onClick={() => setView('waiting')} />
      </StatGrid>

      <div className="card">
        <div className="px-3 pt-1">
          <UnderlineTabs value={view} onChange={setView} tabs={[
            { key: 'all', label: 'All', count: base.length },
            { key: 'waiting', label: 'Waiting', count: base.filter((x) => inView(x, 'waiting')).length, tone: 'danger' },
            { key: 'approved', label: 'Approved', count: base.filter((x) => x.status === 'approved').length },
            { key: 'posted', label: 'Posted', count: base.filter((x) => x.status === 'posted').length },
            { key: 'rejected', label: 'Rejected', count: base.filter((x) => x.status === 'rejected').length },
            ...(adjustments.length ? [{ key: 'adjustments' as View, label: 'Adjustments', count: adjustments.length }] : []),
          ]} />
        </div>
        {view === 'adjustments' ? <AdjustmentsTable rows={adjustments} transactions={transactions} q={q} onSearch={setQ} onOpen={(tx) => setDrawer({ tx, editing: false })} /> : <>
        <div className="flex flex-wrap items-center gap-2 px-4 pb-3 -mt-1">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Reference, description, who" className="input pl-8 py-1 text-small" />
          </div>
          <select value={type} onChange={(e) => setType(e.target.value as FinanceTransactionType | '')} className={sel} aria-label="Type">
            <option value="">All types</option>
            {(Object.keys(TYPE_META) as FinanceTransactionType[]).map((k) => <option key={k} value={k}>{TYPE_META[k].label}</option>)}
          </select>
          <select value={direction} onChange={(e) => setDirection(e.target.value as '' | 'in' | 'out')} className={sel} aria-label="Direction">
            <option value="">In and out</option><option value="in">Money in</option><option value="out">Money out</option>
          </select>
          <select value={account} onChange={(e) => setAccount(e.target.value)} className={sel} aria-label="Account">
            <option value="">All accounts</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <select value={period} onChange={(e) => setPeriod(e.target.value as Period)} className={sel} aria-label="Period">
            <option value="all">Any date</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="month">This month</option><option value="last_month">Last month</option>
          </select>
          {active > 0 && <button onClick={() => { setType(''); setDirection(''); setAccount(''); setPeriod('all'); setQ(''); }} className="btn-ghost text-small flex items-center gap-1"><X size={12} /> Clear {active}</button>}
          <span className="ml-auto text-caption text-fg-muted tabular-nums">{rows.length} transaction{rows.length === 1 ? '' : 's'}</span>
        </div>
        <div className="border-t border-line-muted">
          <Table
            framed={false}
            rows={rows}
            rowKey={(x) => x.id}
            pageKey="ledger"
            pageSize={50}
            resetKey={`${view}|${type}|${direction}|${account}|${period}|${q}`}
            noun="transactions"
            empty={{ icon: ScrollText, title: 'No transactions match these filters.' }}
            onRowClick={(x) => setDrawer({ tx: x, editing: false })}
            columns={[
              {
                key: 'tx', header: 'Transaction',
                cell: (x) => <Main title={x.counterparty || x.description || TYPE_META[x.type]?.label || x.type}
                  sub={[fmtDay(x.transaction_date), TYPE_META[x.type]?.label ?? x.type, x.counterparty ? x.description : null].filter(Boolean).join(' · ')} />,
              },
              { key: 'ref', header: 'Reference', hide: 'lg', cell: (x) => <span className="font-mono text-small text-fg-muted whitespace-nowrap">{x.reference}</span> },
              {
                key: 'linked', header: 'Linked to', hide: 'md',
                cell: (x) => {
                  const car = x.linked_vehicle_id ? vehicles.find((v) => v.id === x.linked_vehicle_id) : null;
                  const drv = x.linked_driver_id ? drivers.find((d) => d.id === x.linked_driver_id) : null;
                  return <span className="whitespace-nowrap" onClick={(e) => (car || drv) && e.stopPropagation()}>{car ? <EntityLink type="car" id={car.id} label={car.plate_number} className="font-mono" /> : drv ? <EntityLink type="driver" id={drv.id} label={drv.full_name} /> : <span className="text-fg-subtle">—</span>}</span>;
                },
              },
              { key: 'status', header: 'Status', cell: (x) => <Label tone={STATUS_TONE[x.status] ?? 'neutral'}>{STATUS_META[x.status as keyof typeof STATUS_META]?.label ?? x.status}</Label> },
              { key: 'amount', header: 'Amount', align: 'right', cell: (x) => <Num value={`${x.direction === 'in' ? '+' : '−'}${rwf(x.amount)}`} tone={x.direction === 'in' ? 'success' : undefined} sub={accName(x.account_id)} /> },
            ]}
          />
        </div>
        </>}
      </div>

      {drawer && (
        <FinanceTransactionDrawer tx={drawer.tx} startEditing={drawer.editing} accounts={accounts} drivers={drivers} vehicles={vehicles} documents={documents}
          canEdit={canEdit} onClose={() => setDrawer(null)} onSaved={reload} />
      )}
    </div>
  );
}

// Every adjustment of a main number (bank balances, owed to owners, drivers'
// "owes"), with the number before and after, why, who and when.
function AdjustmentsTable({ rows, transactions, q, onSearch, onOpen }: { rows: FinanceAdjustment[]; transactions: FinanceTransaction[]; q: string; onSearch: (v: string) => void; onOpen: (tx: FinanceTransaction) => void }) {
  const term = q.trim().toLowerCase();
  const list = rows.filter((a) => !term || [a.label, a.reason, a.note, a.by_name, ADJ_TARGET[a.target]].some((v) => v?.toLowerCase().includes(term)));
  const txOf = (a: FinanceAdjustment) => (a.transaction_id ? transactions.find((t) => t.id === a.transaction_id) ?? null : null);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 px-4 pb-3 -mt-1">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
          <input value={q} onChange={(e) => onSearch(e.target.value)} placeholder="Name, reason, who" className="input pl-8 py-1 text-small" />
        </div>
        <span className="ml-auto text-caption text-fg-muted flex items-center gap-1.5"><SlidersHorizontal size={12} /> Not money in or out: each one sets a number to what it really is</span>
      </div>
      <div className="border-t border-line-muted">
        <Table
          framed={false}
          rows={list}
          rowKey={(a) => a.id}
          pageKey="ledger-adjustments"
          resetKey={q}
          noun="adjustments"
          empty={{ icon: SlidersHorizontal, title: 'No adjustments match.' }}
          onRowClick={(a) => { const tx = txOf(a); if (tx) onOpen(tx); }}
          columns={[
            {
              key: 'what', header: 'What',
              cell: (a) => {
                const tx = txOf(a);
                return <Main
                  title={<span onClick={(e) => e.stopPropagation()}>{a.target === 'driver' && a.driver_id ? <EntityLink type="driver" id={a.driver_id} label={a.label} /> : a.target === 'owner' && a.owner_id ? <EntityLink type="owner" id={a.owner_id} label={a.label} /> : a.label}</span>}
                  sub={<>{ADJ_TARGET[a.target]}{tx && <span className="font-mono"> · {tx.reference}</span>} · {new Date(a.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Africa/Kigali' })}{a.effective_date !== a.created_at.slice(0, 10) && ` (for ${new Date(`${a.effective_date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })})`}</>} />;
              },
            },
            { key: 'why', header: 'Why', hide: 'md', cell: (a) => <div className="min-w-0 max-w-[320px]"><p className="truncate" title={a.reason ?? undefined}>{a.reason}</p>{a.note && <p className="text-caption text-fg-muted truncate" title={a.note}>{a.note}</p>}</div> },
            { key: 'by', header: 'By', hide: 'lg', cell: (a) => <span className="text-fg-muted whitespace-nowrap">{a.by_name ?? '—'}</span> },
            {
              key: 'change', header: 'Change', align: 'right',
              cell: (a) => <Num value={`${a.change > 0 ? '+' : a.change < 0 ? '−' : ''}${rwf(Math.abs(a.change))}`} tone={a.change > 0 ? 'success' : a.change < 0 ? 'danger' : 'muted'} sub={`${rwfShort(a.from_amount)} → ${rwfShort(a.to_amount)}`} />,
            },
          ]}
        />
      </div>
    </>
  );
}
