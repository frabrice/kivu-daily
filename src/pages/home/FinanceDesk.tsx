import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, CalendarCheck, CheckCircle2, Circle, Clock, HandCoins, Landmark, ListChecks, Scale } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useFinanceData, movedMoney, KIVU_REVENUE_TYPES, TYPE_META, nextInternalPaymentDate } from '../../lib/finance';
import { useFleetData, computeDepositStanding, fineAmountPaid } from '../../lib/fleet';
import { addDays, today } from '../../lib/performance';
import { Box, Label, rwf, rwfShort } from '../../ui/kit';
import { BudgetVsSpent, CommissionsWeek, DatesDue, MonthEndPack } from '../../components/finance/DeskExtras';

// Finance's desk (MD, 6 Dec 2026): the questions a finance lead asks every
// morning, each answered from the books - where our money is, who owes us,
// who we owe and when, what waits on Finance, what looks wrong, and whether
// last month is closed.

interface Invoice { id: string; number: string; client_id: string; due_date: string | null; total: number; amount_paid: number; status: string; client: { name: string } | null }
type Bucket = 'b7' | 'b30' | 'b30p';
const BUCKETS: { key: Bucket; label: string }[] = [{ key: 'b7', label: '1–7 days' }, { key: 'b30', label: '8–30 days' }, { key: 'b30p', label: 'Over 30 days' }];
const bucketOf = (days: number): Bucket => (days <= 7 ? 'b7' : days <= 30 ? 'b30' : 'b30p');
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
const monthName = (ym: string) => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const short = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function useFinanceDesk() {
  const fin = useFinanceData();
  const fleet = useFleetData();
  const inv = useQuery({
    queryKey: ['finance-desk-invoices'], refetchInterval: 5 * 60_000,
    queryFn: async () => ((await supabase.from('business_invoices').select('id, number, client_id, due_date, total, amount_paid, status, client:business_clients(name)').not('status', 'in', '(void,draft,paid)')).data as unknown as Invoice[] | null) ?? [],
  });
  const t = today();

  return useMemo(() => {
    const loading = fin.loading || fleet.loading;
    const tx = fin.transactions.filter((x) => !x.transfer_group_id);

    // Where our money is.
    const accounts = fin.accounts.map((a) => {
      const toPay = fin.transactions.filter((x) => x.account_id === a.id && x.direction === 'out' && (x.status === 'pending' || x.status === 'checked')).reduce((s, x) => s + Number(x.amount), 0);
      const lastRec = fin.reconciliations.filter((r) => r.account_id === a.id).sort((x, y) => y.period.localeCompare(x.period))[0] ?? null;
      return { a, balance: fin.balances[a.key] ?? 0, toPay, lastRec };
    });
    const cash = accounts.reduce((s, x) => s + x.balance, 0);

    // Who owes us, by how long.
    const owed: Record<Bucket, number> & { total: number } = { b7: 0, b30: 0, b30p: 0, total: 0 };
    const rows: { kind: string; who: string; amount: number; days: number; to: string }[] = [];
    const add = (kind: string, who: string, amount: number, days: number, to: string) => {
      if (amount <= 0) return;
      owed[bucketOf(days)] += amount; owed.total += amount;
      rows.push({ kind, who, amount, days, to });
    };
    const lines: Record<string, Record<Bucket, number> & { total: number; n: number }> = {};
    const line = (k: string, amount: number, days: number) => { const l = (lines[k] ??= { b7: 0, b30: 0, b30p: 0, total: 0, n: 0 }); l[bucketOf(days)] += amount; l.total += amount; l.n += 1; };
    for (const d of fleet.drivers.filter((x) => x.contract_status === 'active' && x.start_date)) {
      const s = computeDepositStanding(d, fleet.deposits.filter((x) => x.driver_id === d.id), t);
      if (s.owes <= 0) continue;
      const days = Math.max(1, s.paidThrough ? daysBetween(s.paidThrough, t) : daysBetween(d.start_date!, t));
      add('Deposit', d.full_name.trim(), s.owes, days, `/fleet/drivers/${d.id}`); line('Drivers’ deposits', s.owes, days);
    }
    for (const f of fleet.fines) {
      const left = Number(f.amount) - fineAmountPaid(f.id, fleet.finePayments);
      if (left <= 0) continue;
      const days = Math.max(1, daysBetween(f.fine_date, t));
      const who = (f as unknown as { driver?: { full_name?: string } }).driver?.full_name?.trim() ?? 'A driver';
      add('Fine', who, left, days, '/recovery/fines'); line('Fines', left, days);
    }
    for (const i of inv.data ?? []) {
      const left = Number(i.total) - Number(i.amount_paid ?? 0);
      if (left <= 0) continue;
      const days = i.due_date ? Math.max(0, daysBetween(i.due_date, t)) : 0;
      add('Invoice', `${i.client?.name ?? 'Company'} · ${i.number}`, left, days, '/trips/invoices'); line('Company invoices', left, days);
    }
    rows.sort((a, b) => b.amount - a.amount);

    // Who we owe, and when: money out written down but not yet paid.
    const unpaidOut = tx.filter((x) => x.direction === 'out' && (x.status === 'pending' || x.status === 'checked'));
    const byType = new Map<string, { label: string; amount: number; n: number; oldest: string }>();
    for (const x of unpaidOut) {
      const k = x.type; const cur = byType.get(k) ?? { label: TYPE_META[x.type]?.label ?? (x.type.charAt(0).toUpperCase() + x.type.slice(1).replace(/_/g, ' ')), amount: 0, n: 0, oldest: x.transaction_date };
      cur.amount += Number(x.amount); cur.n += 1; if (x.transaction_date < cur.oldest) cur.oldest = x.transaction_date;
      byType.set(k, cur);
    }
    const weOwe = [...byType.values()].sort((a, b) => b.amount - a.amount);
    const owe = weOwe.reduce((s, x) => s + x.amount, 0);
    const ym = t.slice(0, 7);
    const payrollThisMonth = fin.payrollRuns.find((r) => r.period.startsWith(ym));
    const payDay = fin.payrollSettings ? nextInternalPaymentDate(fin.payrollSettings.internal_payment_day).toISOString().slice(0, 10) : null;
    const salaries = fin.payrollEmployees.filter((e) => e.status === 'active').reduce((s, e) => s + Number(e.monthly_salary ?? 0), 0);

    // What waits on Finance (and on the MD).
    const toCheck = tx.filter((x) => x.status === 'pending');
    const toApprove = tx.filter((x) => x.status === 'checked' && x.direction === 'out');
    const depositsWaiting = fleet.deposits.filter((d) => d.status === 'pending');
    const prevYm = addDays(`${ym}-01`, -1).slice(0, 7);
    const notMatched = accounts.filter((x) => !x.lastRec || x.lastRec.period.slice(0, 7) < prevYm);

    // What looks wrong.
    const flags: { text: string; to: string }[] = [];
    const oldDeposits = depositsWaiting.filter((d) => Date.now() - Date.parse(d.created_at) > 24 * 3600_000);
    if (oldDeposits.length) flags.push({ text: `${oldDeposits.length} driver payment${oldDeposits.length === 1 ? '' : 's'} logged more than a day ago and still not confirmed (${rwf(oldDeposits.reduce((s, d) => s + Number(d.amount), 0))})`, to: '/finance/confirmations' });
    const noReceipt = tx.filter((x) => x.direction === 'out' && Number(x.amount) >= 200_000 && !x.supporting_document_id && !x.system_generated && x.status !== 'rejected' && x.transaction_date >= addDays(t, -30));
    if (noReceipt.length) flags.push({ text: `${noReceipt.length} payment${noReceipt.length === 1 ? '' : 's'} of 200,000 or more in the last 30 days with no receipt attached`, to: '/finance/ledger' });
    const variance = accounts.filter((x) => x.lastRec && Math.abs(Number(x.lastRec.variance ?? 0)) >= 1);
    for (const v of variance) flags.push({ text: `${v.a.name}: the books and the bank differ by ${rwf(Math.abs(Number(v.lastRec!.variance)))} (${monthName(v.lastRec!.period.slice(0, 7))})`, to: '/finance/reconciliation' });
    const lateInvoices = (inv.data ?? []).filter((i) => i.due_date && i.due_date < t && Number(i.total) - Number(i.amount_paid ?? 0) > 0);
    if (lateInvoices.length) flags.push({ text: `${lateInvoices.length} company invoice${lateInvoices.length === 1 ? ' is' : 's are'} past the due date`, to: '/trips/invoices' });
    const longOwing = rows.filter((r) => r.kind === 'Deposit' && r.days > 7);
    if (longOwing.length) flags.push({ text: `${longOwing.length} driver${longOwing.length === 1 ? ' has' : 's have'} owed for more than a week`, to: '/recovery' });
    const oldPending = toCheck.filter((x) => x.transaction_date < addDays(t, -7));
    if (oldPending.length) flags.push({ text: `${oldPending.length} ledger entr${oldPending.length === 1 ? 'y has' : 'ies have'} waited more than a week to be checked`, to: '/finance/ledger' });

    // This month, and last month's close.
    const month = tx.filter((x) => x.transaction_date.startsWith(ym) && movedMoney(x));
    const mIn = month.filter((x) => x.direction === 'in').reduce((s, x) => s + Number(x.amount), 0);
    const mOut = month.filter((x) => x.direction === 'out').reduce((s, x) => s + Number(x.amount), 0);
    const mRevenue = month.filter((x) => KIVU_REVENUE_TYPES.includes(x.type)).reduce((s, x) => s + Number(x.amount), 0);
    const close = [
      { label: `Every account matched to the bank for ${monthName(prevYm)}`, ok: accounts.length > 0 && accounts.every((x) => x.lastRec && x.lastRec.period.slice(0, 7) >= prevYm), to: '/finance/reconciliation' },
      { label: `Staff payroll for ${monthName(prevYm)} paid`, ok: fin.payrollRuns.some((r) => r.period.startsWith(prevYm) && (r.status === 'approved' || r.status === 'paid')), to: '/finance/payroll' },
      { label: `No entry from ${monthName(prevYm)} left unchecked`, ok: !tx.some((x) => x.transaction_date.startsWith(prevYm) && (x.status === 'pending' || x.status === 'checked')), to: '/finance/ledger' },
      { label: `Owners paid for ${monthName(prevYm)}`, ok: !tx.some((x) => x.type === 'vehicle_owner_payment' && x.transaction_date.startsWith(prevYm) && (x.status === 'pending' || x.status === 'checked')), to: '/finance/owners' },
    ];

    // The next 30 days at the last 4 weeks' pace.
    const last28 = tx.filter((x) => x.transaction_date > addDays(t, -28) && x.transaction_date <= t && movedMoney(x));
    const in28 = last28.filter((x) => x.direction === 'in').reduce((s, x) => s + Number(x.amount), 0);
    const out28 = last28.filter((x) => x.direction === 'out').reduce((s, x) => s + Number(x.amount), 0);
    const in30 = Math.round((in28 / 28) * 30), out30 = Math.round((out28 / 28) * 30);
    const cash30 = cash + in30 - out30 - owe;

    return {
      loading, cash, accounts, owed, lines, rows, weOwe, owe, payrollThisMonth, payDay, salaries, tx, payrollRuns: fin.payrollRuns,
      toCheck, toApprove, depositsWaiting, notMatched, prevYm, flags, mIn, mOut, mRevenue, close, in30, out30, cash30,
      waitingCount: toCheck.length + depositsWaiting.length + notMatched.length,
    };
  }, [fin, fleet, inv.data, t]);
}

export default function FinanceDesk({ desk }: { desk: ReturnType<typeof useFinanceDesk> }) {
  const d = desk;
  if (d.loading) return <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-56 skeleton rounded-card" />)}</div>;
  const maxLine = Math.max(1, ...Object.values(d.lines).map((l) => l.total));
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 xl:grid-cols-[1.25fr_1fr] gap-4">
        <Box title="Where our money is" icon={Landmark} padded={false} right={<Link to="/finance/accounts" className="text-caption link">Accounts</Link>}>
          <ul className="divide-y divide-line-muted">
            {d.accounts.map(({ a, balance, toPay, lastRec }) => (
              <li key={a.id}><Link to="/finance/accounts" className="flex items-center gap-3 px-4 py-3 hover:bg-hover">
                <span className="w-9 h-9 rounded-[11px] bg-inset flex items-center justify-center shrink-0"><Landmark size={15} className="text-accent-fg" /></span>
                <span className="flex-1 min-w-0">
                  <span className="block text-small font-semibold truncate">{a.name}</span>
                  <span className="block text-caption text-fg-muted truncate">{lastRec ? `Matched to the bank for ${monthName(lastRec.period.slice(0, 7))}` : 'Never matched to the bank'}{toPay ? ` · ${rwf(toPay)} to pay out` : ''}</span>
                </span>
                <span className="text-ui font-bold tabular-nums">{rwf(balance)}</span>
              </Link></li>
            ))}
          </ul>
          <div className="grid grid-cols-3 border-t border-line-muted">
            <div className="px-4 py-3"><p className="text-micro uppercase tracking-wide text-fg-subtle">Next 30 days in</p><p className="text-body font-semibold tabular-nums text-accent-fg">+{rwfShort(d.in30)}</p></div>
            <div className="px-4 py-3 border-l border-line-muted"><p className="text-micro uppercase tracking-wide text-fg-subtle">Out, plus what we owe</p><p className="text-body font-semibold tabular-nums">−{rwfShort(d.out30 + d.owe)}</p></div>
            <div className="px-4 py-3 border-l border-line-muted"><p className="text-micro uppercase tracking-wide text-fg-subtle">Cash in 30 days</p><p className={`text-body font-bold tabular-nums ${d.cash30 < 0 ? 'text-danger' : ''}`}>{rwfShort(d.cash30)}</p></div>
          </div>
          <p className="px-4 pb-3 text-caption text-fg-subtle">An estimate at the last four weeks' pace, after paying everything already written down.</p>
        </Box>

        <Box title="Waiting on Finance" icon={ListChecks} padded={false}>
          <ul className="divide-y divide-line-muted">
            {[
              { n: d.toCheck.length, label: 'ledger entries to check', sub: d.toCheck.length ? rwf(d.toCheck.reduce((s, x) => s + Number(x.amount), 0)) : null, to: '/finance/ledger' },
              { n: d.toApprove.length, label: 'payments checked, waiting for Administration', sub: d.toApprove.length ? rwf(d.toApprove.reduce((s, x) => s + Number(x.amount), 0)) : null, to: '/finance/ledger' },
              { n: d.depositsWaiting.length, label: 'driver payments for Administration to confirm', sub: d.depositsWaiting.length ? rwf(d.depositsWaiting.reduce((s, x) => s + Number(x.amount), 0)) : null, to: '/finance/confirmations' },
              { n: d.notMatched.length, label: `account${d.notMatched.length === 1 ? '' : 's'} to match to the bank for ${monthName(d.prevYm)}`, sub: d.notMatched.map((x) => x.a.name).join(', ') || null, to: '/finance/reconciliation' },
            ].map((x) => (
              <li key={x.label}><Link to={x.to} className="flex items-center gap-3 px-4 py-3 hover:bg-hover">
                <span className={`w-9 h-9 rounded-[11px] flex items-center justify-center text-ui font-bold tabular-nums ${x.n ? 'bg-[#FDF3E1] text-[#8A5A00] dark:bg-attention/15 dark:text-attention' : 'bg-inset text-fg-subtle'}`}>{x.n}</span>
                <span className="flex-1 min-w-0"><span className="block text-small">{x.label}</span>{x.sub && <span className="block text-caption text-fg-muted truncate">{x.sub}</span>}</span>
                {x.n ? <Clock size={14} className="text-attention" /> : <CheckCircle2 size={14} className="text-accent-fg" />}
              </Link></li>
            ))}
          </ul>
        </Box>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Box title="Who owes us" icon={ArrowDownLeft} padded={false} right={<span className="text-small font-semibold tabular-nums">{rwf(d.owed.total)}</span>}>
          <div className="px-4 pt-3">
            <div className="flex h-2.5 rounded-full overflow-hidden bg-inset gap-[2px]">
              {BUCKETS.map((b, i) => d.owed[b.key] > 0 && <span key={b.key} style={{ width: `${(d.owed[b.key] / Math.max(1, d.owed.total)) * 100}%`, background: ['#9DCB99', '#E3A33B', '#DC2626'][i] }} />)}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-caption text-fg-muted">
              {BUCKETS.map((b, i) => <span key={b.key} className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full" style={{ background: ['#9DCB99', '#E3A33B', '#DC2626'][i] }} />{b.label} <b className="text-fg tabular-nums">{rwfShort(d.owed[b.key])}</b></span>)}
            </div>
          </div>
          <ul className="mt-2 divide-y divide-line-muted border-t border-line-muted">
            {Object.entries(d.lines).map(([k, l]) => (
              <li key={k} className="px-4 py-2.5">
                <div className="flex items-baseline gap-2 text-small"><span className="font-medium flex-1">{k}</span><span className="text-caption text-fg-muted">{l.n}</span><span className="font-semibold tabular-nums w-28 text-right">{rwf(l.total)}</span></div>
                <div className="mt-1.5 h-1.5 rounded-full bg-inset overflow-hidden"><div className="h-full rounded-full bg-accent" style={{ width: `${(l.total / maxLine) * 100}%` }} /></div>
              </li>
            ))}
            {!Object.keys(d.lines).length && <li className="px-4 py-6 text-center text-small text-fg-muted">Nobody owes Kivu Ride anything.</li>}
          </ul>
          {d.rows.length > 0 && (
            <div className="border-t border-line-muted">
              <p className="px-4 pt-3 text-micro uppercase tracking-wide text-fg-subtle">Largest amounts</p>
              <ul className="pb-2">
                {d.rows.slice(0, 6).map((r) => (
                  <li key={`${r.kind}${r.who}${r.amount}`}><Link to={r.to} className="flex items-center gap-2 px-4 py-1.5 text-small hover:bg-hover">
                    <Label tone={r.days > 30 ? 'danger' : r.days > 7 ? 'attention' : 'neutral'}>{r.kind}</Label>
                    <span className="flex-1 min-w-0 truncate">{r.who}</span>
                    <span className="text-caption text-fg-muted">{r.days} day{r.days === 1 ? '' : 's'}</span>
                    <span className="font-semibold tabular-nums w-24 text-right">{rwf(r.amount)}</span>
                  </Link></li>
                ))}
              </ul>
            </div>
          )}
        </Box>

        <Box title="Who we owe, and when" icon={ArrowUpRight} padded={false} right={<span className="text-small font-semibold tabular-nums">{rwf(d.owe)}</span>}>
          <ul className="divide-y divide-line-muted">
            {d.weOwe.map((x) => (
              <li key={x.label}><Link to="/finance/ledger" className="flex items-center gap-3 px-4 py-2.5 hover:bg-hover">
                <span className="flex-1 min-w-0"><span className="block text-small font-medium truncate">{x.label}</span><span className="block text-caption text-fg-muted">{x.n} payment{x.n === 1 ? '' : 's'} · oldest {short(x.oldest)}</span></span>
                <span className="text-small font-semibold tabular-nums">{rwf(x.amount)}</span>
              </Link></li>
            ))}
            {!d.weOwe.length && <li className="px-4 py-6 text-center text-small text-fg-muted">Every payment written down has been paid.</li>}
            {d.payDay && (
              <li><Link to="/finance/payroll" className="flex items-center gap-3 px-4 py-2.5 hover:bg-hover">
                <CalendarCheck size={15} className="text-accent-fg" />
                <span className="flex-1 min-w-0"><span className="block text-small font-medium">Staff salaries</span><span className="block text-caption text-fg-muted">{d.payrollThisMonth ? `This month's payroll is ${d.payrollThisMonth.status}` : 'This month’s payroll is not prepared yet'} · paid on {short(d.payDay)}</span></span>
                <span className="text-small font-semibold tabular-nums">{rwf(d.payrollThisMonth?.total_amount ?? d.salaries)}</span>
              </Link></li>
            )}
          </ul>
        </Box>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Box title="Look at this" icon={AlertTriangle} padded={false}>
          {d.flags.length ? (
            <ul className="divide-y divide-line-muted">
              {d.flags.map((f) => <li key={f.text}><Link to={f.to} className="flex items-start gap-2.5 px-4 py-2.5 text-small hover:bg-hover"><AlertTriangle size={14} className="text-attention mt-0.5 shrink-0" />{f.text}</Link></li>)}
            </ul>
          ) : <p className="px-4 py-6 text-center text-small text-fg-muted flex items-center justify-center gap-2"><CheckCircle2 size={14} className="text-accent-fg" /> Nothing looks wrong in the books.</p>}
        </Box>

        <Box title={`This month · ${monthName(today().slice(0, 7))}`} icon={HandCoins} padded={false}>
          <div className="grid grid-cols-3 divide-x divide-line-muted border-b border-line-muted">
            <div className="px-4 py-3"><p className="text-micro uppercase tracking-wide text-fg-subtle">Money in</p><p className="text-ui font-bold tabular-nums text-accent-fg">{rwfShort(d.mIn)}</p></div>
            <div className="px-4 py-3"><p className="text-micro uppercase tracking-wide text-fg-subtle">Money out</p><p className="text-ui font-bold tabular-nums">{rwfShort(d.mOut)}</p></div>
            <div className="px-4 py-3"><p className="text-micro uppercase tracking-wide text-fg-subtle">Kivu revenue</p><p className="text-ui font-bold tabular-nums">{rwfShort(d.mRevenue)}</p></div>
          </div>
          <p className="px-4 pt-3 text-micro uppercase tracking-wide text-fg-subtle flex items-center gap-1.5"><Scale size={11} /> Closing {monthName(d.prevYm)}</p>
          <ul className="py-1">
            {d.close.map((c) => (
              <li key={c.label}><Link to={c.to} className="flex items-center gap-2.5 px-4 py-1.5 text-small hover:bg-hover">
                {c.ok ? <CheckCircle2 size={15} className="text-accent-fg shrink-0" /> : <Circle size={15} className="text-fg-subtle shrink-0" />}
                <span className={c.ok ? 'text-fg-muted' : ''}>{c.label}</span>
              </Link></li>
            ))}
          </ul>
          <p className="px-4 pb-3 text-caption text-fg-subtle">{d.close.filter((c) => c.ok).length} of {d.close.length} done</p>
        </Box>
      </div>

      <div className="flex justify-end"><MonthEndPack desk={d} /></div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <DatesDue desk={d} />
        <div className="space-y-4">
          <CommissionsWeek />
          <BudgetVsSpent />
        </div>
      </div>
    </div>
  );
}
