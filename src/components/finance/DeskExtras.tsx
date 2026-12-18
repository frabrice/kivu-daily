import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, Coins, FileSpreadsheet, Loader2, PiggyBank } from 'lucide-react';
import { download, fileName, Report, Section, toExcel, toPdf } from '../../lib/fleetExports';
import { movedMoney, TYPE_META } from '../../lib/finance';
import { supabase } from '../../lib/supabase';
import { addDays, today } from '../../lib/performance';
import { paye, RATES } from '../../lib/rwPayroll';
import { exemptMap, loadCommissions, summarise } from '../../lib/commissions';
import type { useFinanceDesk } from '../../pages/home/FinanceDesk';
import { Box, Label, rwf } from '../../ui/kit';

// Three more boxes on Finance's desk (dashboard review, Dec 2026).
//
// Dates due: one list for the month of what must be paid and by when.
//  - PAYE and RSSB on last month's payroll, by the 15th (RRA and RSSB file
//    and pay monthly by the 15th of the next month: have the accountant
//    confirm). Worked from the payroll run's gross salaries with the rates
//    in lib/rwPayroll (PAYE bands; pension both sides, maternity both
//    sides, occupational hazards).
//  - VAT on last month's company invoices, by the 15th.
//  - Staff pay day, owner payouts and supplier payments written down in the
//    ledger and not paid yet, on their date.
// Commissions this week: the 10% expected, taken by the app, cash owed, and
//   what the Call Center recorded as paid, plus promises kept.
// Budgets against spending: every approved budget running now, its amount
//   against what the ledger spent on it, and what it should have spent by now.

type Desk = ReturnType<typeof useFinanceDesk>;
const monthName = (ym: string) => new Date(`${ym}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const short = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

interface Due { key: string; date: string; label: string; amount: number | null; sub: string; to: string; done?: boolean }

export function DatesDue({ desk }: { desk: Desk }) {
  const t = today(), ym = t.slice(0, 7);
  const prevYm = addDays(`${ym}-01`, -1).slice(0, 7);
  const fifteenth = `${ym}-15`;
  const vat = useQuery({
    queryKey: ['desk-vat', prevYm], staleTime: 30 * 60_000,
    queryFn: async () => {
      const { data } = await supabase.from('business_invoices').select('vat_amount, status, issue_date').gte('issue_date', `${prevYm}-01`).lt('issue_date', `${ym}-01`).not('status', 'in', '(void,draft)');
      return ((data ?? []) as { vat_amount: number }[]).reduce((s, x) => s + Number(x.vat_amount ?? 0), 0);
    },
  });
  const items = useMemo(() => {
    const out: Due[] = [];
    const run = desk.payrollRuns.find((r) => r.period.startsWith(prevYm));
    if (run) {
      const gross = (run.lines ?? []).map((l) => Number(l.gross_amount ?? 0));
      const tax = gross.reduce((s, g) => s + paye(g), 0);
      const rssb = Math.round(gross.reduce((s, g) => s + g * (2 * RATES.pension + 2 * RATES.maternity + RATES.hazards), 0));
      const paid = desk.tx.some((x) => x.direction === 'out' && /paye|rra/i.test(`${x.description ?? ''} ${x.counterparty ?? ''}`) && x.transaction_date >= `${ym}-01` && x.status !== 'rejected');
      out.push({ key: 'paye', date: fifteenth, label: `PAYE on ${monthName(prevYm)} salaries`, amount: tax, sub: 'To RRA', to: '/finance/payroll', done: paid });
      const paidR = desk.tx.some((x) => x.direction === 'out' && /rssb/i.test(`${x.description ?? ''} ${x.counterparty ?? ''}`) && x.transaction_date >= `${ym}-01` && x.status !== 'rejected');
      out.push({ key: 'rssb', date: fifteenth, label: `RSSB on ${monthName(prevYm)} salaries`, amount: rssb, sub: 'Pension, maternity, occupational hazards', to: '/finance/payroll', done: paidR });
    } else {
      out.push({ key: 'payroll', date: fifteenth, label: `PAYE and RSSB for ${monthName(prevYm)}`, amount: null, sub: 'No payroll run for that month yet', to: '/finance/payroll' });
    }
    if (vat.data) {
      const paidV = desk.tx.some((x) => x.direction === 'out' && /\bvat\b|tva/i.test(`${x.description ?? ''}`) && x.transaction_date >= `${ym}-01` && x.status !== 'rejected');
      out.push({ key: 'vat', date: fifteenth, label: `VAT on ${monthName(prevYm)} company invoices`, amount: vat.data, sub: 'To RRA', to: '/trips/invoices', done: paidV });
    }
    if (desk.payDay && desk.payDay.startsWith(ym)) out.push({ key: 'payday', date: desk.payDay, label: 'Staff salaries', amount: desk.salaries, sub: desk.payrollThisMonth ? `Payroll run: ${desk.payrollThisMonth.status}` : 'Payroll not run yet', to: '/finance/payroll' });
    const open = desk.tx.filter((x) => x.direction === 'out' && (x.status === 'pending' || x.status === 'checked') && x.transaction_date <= `${ym}-31`);
    const group = (type: string, label: string, to: string) => {
      const byDay = new Map<string, number>();
      for (const x of open.filter((y) => y.type === type)) byDay.set(x.transaction_date, (byDay.get(x.transaction_date) ?? 0) + Number(x.amount));
      for (const [date, amount] of byDay) out.push({ key: `${type}${date}`, date, label, amount, sub: 'Written down, not paid yet', to });
    };
    group('vehicle_owner_payment', 'Owner payouts', '/finance/owners');
    group('supplier_payment', 'Supplier payments', '/finance/ledger');
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }, [desk, prevYm, ym, fifteenth, vat.data]);
  const left = items.filter((x) => !x.done);
  return (
    <Box title={`Dates due · ${monthName(ym)}`} icon={CalendarClock} padded={false} right={<span className="text-small font-semibold tabular-nums">{rwf(left.reduce((s, x) => s + (x.amount ?? 0), 0))}</span>}>
      <ul className="divide-y divide-line-muted">
        {items.map((x) => (
          <li key={x.key}><Link to={x.to} className={`flex items-center gap-3 px-4 py-2 hover:bg-hover ${x.done ? 'opacity-60' : ''}`}>
            <span className="w-14 shrink-0 text-caption font-medium tabular-nums">{short(x.date)}</span>
            <span className="flex-1 min-w-0"><span className="block text-small font-medium truncate">{x.label}</span><span className="block text-caption text-fg-muted truncate">{x.sub}</span></span>
            <span className="text-small font-semibold tabular-nums">{x.amount == null ? '—' : rwf(x.amount)}</span>
            {x.done ? <Label tone="success">Paid</Label> : x.date < t ? <Label tone="danger">Late</Label> : x.date <= addDays(t, 3) ? <Label tone="attention">Soon</Label> : null}
          </Link></li>
        ))}
        {!items.length && <li className="px-4 py-6 text-center text-small text-fg-muted">Nothing is due this month.</li>}
      </ul>
      <p className="px-4 py-2 border-t border-line-muted text-caption text-fg-subtle">PAYE, RSSB and VAT are filed and paid by the 15th; rates as checked on {RATES.checkedOn}. "Paid" when the ledger has a payment this month that names RRA, PAYE, RSSB or VAT.</p>
    </Box>
  );
}

export function CommissionsWeek() {
  const t = today(), from = addDays(t, -6);
  const q = useQuery({
    queryKey: ['desk-commissions', from], staleTime: 10 * 60_000,
    queryFn: async () => {
      const d = await loadCommissions(from, t);
      const s = summarise(d.trips, d.followups, [], exemptMap(d.trips));
      const promised = d.followups.filter((f) => f.outcome === 'promised' && f.promised_date && f.promised_date < t);
      const kept = promised.filter((p) => d.followups.some((f) => f.driver_name.trim().toLowerCase() === p.driver_name.trim().toLowerCase() && f.outcome === 'paid' && f.created_at > p.created_at)).length;
      return { s, promised: promised.length, kept };
    },
  });
  const s = q.data?.s.total;
  const fig = (l: string, v: number, tone?: string) => <div className="bg-surface px-4 py-2.5"><p className="text-caption text-fg-muted">{l}</p><p className={`text-small font-bold tabular-nums ${tone ?? ''}`}>{rwf(v)}</p></div>;
  return (
    <Box title="Commissions · last 7 days" icon={Coins} padded={false} right={<Link to="/trips/commissions" className="text-caption link">Open</Link>}>
      {!s ? <div className="h-24 skeleton rounded m-4" /> : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-line-muted">
            {fig('Expected (10%)', s.expected)}
            {fig('Taken by the app', s.byApp)}
            {fig('Paid after a call', s.paid, 'text-accent-fg')}
            {fig('Still to collect', s.owed, s.owed ? 'text-danger' : '')}
          </div>
          <p className="px-4 py-2 text-caption text-fg-muted border-t border-line-muted">
            Collected {Math.round(((s.byApp + s.paid) / Math.max(1, s.expected)) * 100)}% of what was expected · {s.trips} trips.
            {q.data!.promised ? ` Promises kept: ${q.data!.kept} of ${q.data!.promised}.` : ''}
          </p>
        </>
      )}
    </Box>
  );
}

interface B { id: string; name: string; status: string; start_month: string; months: number; approved_amount: number | null; department_slug: string | null }
export function BudgetVsSpent() {
  const t = today(), ym = t.slice(0, 7);
  const q = useQuery({
    queryKey: ['desk-budgets'], staleTime: 10 * 60_000,
    queryFn: async () => {
      const [b, l, s] = await Promise.all([
        supabase.from('company_budgets').select('id, name, status, start_month, months, approved_amount, department_slug').eq('status', 'approved'),
        supabase.from('company_budget_lines').select('budget_id, amount, recurrence, months'),
        supabase.rpc('company_budget_spending'),
      ]);
      return { budgets: (b.data as B[]) ?? [], lines: (l.data as { budget_id: string; amount: number; recurrence: string; months: number }[]) ?? [], spend: (s.data as { company_budget_id: string; amount: number }[]) ?? [] };
    },
  });
  const rows = useMemo(() => (q.data?.budgets ?? []).map((b) => {
    const planned = Number(b.approved_amount ?? 0) || (q.data!.lines.filter((l) => l.budget_id === b.id).reduce((s, l) => s + Number(l.amount) * (l.recurrence === 'monthly' ? Number(l.months || b.months || 1) : 1), 0));
    const spent = q.data!.spend.filter((x) => x.company_budget_id === b.id).reduce((s, x) => s + Number(x.amount), 0);
    const start = (b.start_month ?? ym).slice(0, 7);
    const elapsed = Math.max(0, Math.min(b.months || 1, (Number(ym.slice(0, 4)) - Number(start.slice(0, 4))) * 12 + Number(ym.slice(5, 7)) - Number(start.slice(5, 7)) + 1));
    const shouldBy = Math.round((planned * elapsed) / Math.max(1, b.months || 1));
    return { b, planned, spent, shouldBy, running: elapsed > 0 && elapsed <= (b.months || 1) };
  }).filter((x) => x.running || x.spent > x.planned).sort((a, b) => (b.spent - b.shouldBy) - (a.spent - a.shouldBy)), [q.data, ym]);
  return (
    <Box title="Budgets against spending" icon={PiggyBank} padded={false} right={<Link to="/company/budgets" className="text-caption link">Budgets</Link>}>
      {q.isLoading ? <div className="h-24 skeleton rounded m-4" /> : rows.length ? (
        <ul className="divide-y divide-line-muted">
          {rows.map(({ b, planned, spent, shouldBy }) => {
            const over = spent > planned, ahead = !over && spent > shouldBy * 1.1;
            return (
              <li key={b.id} className="px-4 py-2">
                <div className="flex items-center gap-2 text-small"><span className="flex-1 truncate font-medium">{b.name}</span><span className="tabular-nums">{rwf(spent)} <span className="text-fg-muted">of {rwf(planned)}</span></span>{over ? <Label tone="danger">Over</Label> : ahead ? <Label tone="attention">Ahead of plan</Label> : null}</div>
                <div className="relative h-1.5 mt-1 rounded-full bg-inset overflow-hidden">
                  <div className={`h-full rounded-full ${over ? 'bg-danger' : ahead ? 'bg-attention' : 'bg-accent'}`} style={{ width: `${Math.min(100, (spent / Math.max(1, planned)) * 100)}%` }} />
                  <div className="absolute top-0 bottom-0 w-px bg-fg" style={{ left: `${Math.min(100, (shouldBy / Math.max(1, planned)) * 100)}%` }} title={`By now: ${rwf(shouldBy)}`} />
                </div>
              </li>
            );
          })}
        </ul>
      ) : <p className="px-4 py-6 text-center text-small text-fg-muted">No approved budget is running this month.</p>}
      <p className="px-4 py-2 border-t border-line-muted text-caption text-fg-subtle">The line marks what each budget should have spent by this month, at an even pace.</p>
    </Box>
  );
}

// The month-end pack (dashboard review, Dec 2026): last month on one file,
// Excel or PDF, from what the desk already has: money in and out by type,
// cash by account, who owes us (by age), owner payouts, payroll and
// commissions. Made in the browser, like the Fleet exports.
export function MonthEndPack({ desk }: { desk: Desk }) {
  const [busy, setBusy] = useState<'xlsx' | 'pdf' | null>(null);
  const [err, setErr] = useState('');
  const t = today(), ym = t.slice(0, 7);
  const prevYm = addDays(`${ym}-01`, -1).slice(0, 7);
  const make = async (ext: 'xlsx' | 'pdf') => {
    setBusy(ext); setErr('');
    try {
      const from = `${prevYm}-01`, to = addDays(`${ym}-01`, -1);
      const month = desk.tx.filter((x) => x.transaction_date.startsWith(prevYm) && movedMoney(x));
      const byType = new Map<string, { label: string; dir: string; amount: number; n: number }>();
      for (const x of month) {
        const k = `${x.direction}:${x.type}`;
        const cur = byType.get(k) ?? { label: TYPE_META[x.type]?.label ?? x.type.replace(/_/g, ' '), dir: x.direction === 'in' ? 'Money in' : 'Money out', amount: 0, n: 0 };
        cur.amount += Number(x.amount); cur.n++; byType.set(k, cur);
      }
      const mIn = month.filter((x) => x.direction === 'in').reduce((s, x) => s + Number(x.amount), 0);
      const mOut = month.filter((x) => x.direction === 'out').reduce((s, x) => s + Number(x.amount), 0);
      const c = await loadCommissions(from, to);
      const cs = summarise(c.trips, c.followups, [], exemptMap(c.trips));
      const run = desk.payrollRuns.find((r) => r.period.startsWith(prevYm));
      const owners = month.filter((x) => x.type === 'vehicle_owner_payment');
      const sections: Section[] = [
        { title: 'Money in and out', columns: [{ header: 'Direction', key: 'dir', width: 12 }, { header: 'Type', key: 'label', width: 28 }, { header: 'Entries', key: 'n', kind: 'int' }, { header: 'Amount', key: 'amount', kind: 'money', width: 16 }],
          rows: [...byType.values()].sort((a, b) => a.dir.localeCompare(b.dir) || b.amount - a.amount) as never },
        { title: 'Cash by account', columns: [{ header: 'Account', key: 'name', width: 26 }, { header: 'Balance now', key: 'balance', kind: 'money', width: 16 }, { header: 'To pay from it', key: 'toPay', kind: 'money', width: 16 }, { header: 'Last matched to the bank', key: 'rec', width: 22 }],
          rows: desk.accounts.map((a) => ({ name: a.a.name, balance: a.balance, toPay: a.toPay, rec: a.lastRec ? monthName(a.lastRec.period.slice(0, 7)) : 'Never' })) as never },
        { title: 'Who owes us', columns: [{ header: 'What', key: 'kind', width: 12 }, { header: 'Who', key: 'who', width: 30 }, { header: 'Amount', key: 'amount', kind: 'money', width: 16 }, { header: 'Days', key: 'days', kind: 'int' }],
          rows: desk.rows.map((r) => ({ kind: r.kind, who: r.who, amount: r.amount, days: r.days })) as never, red: (r) => Number(r.days) > 30 },
        { title: 'Owner payouts', columns: [{ header: 'Date', key: 'date', kind: 'date' }, { header: 'Owner / note', key: 'who', width: 34 }, { header: 'Status', key: 'status' }, { header: 'Amount', key: 'amount', kind: 'money', width: 16 }],
          rows: owners.map((x) => ({ date: x.transaction_date, who: x.counterparty ?? x.description ?? '', status: x.status, amount: Number(x.amount) })) as never },
        { title: 'Payroll', columns: [{ header: 'Person', key: 'name', width: 28 }, { header: 'Gross', key: 'gross', kind: 'money' }, { header: 'Deductions', key: 'ded', kind: 'money' }, { header: 'Net', key: 'net', kind: 'money' }],
          rows: (run?.lines ?? []).map((l) => ({ name: (l.employee as { full_name?: string } | null | undefined)?.full_name ?? '', gross: Number(l.gross_amount), ded: Number(l.deductions), net: Number(l.net_amount) })) as never,
          note: run ? `Payroll run ${run.status}, total ${rwf(Number(run.total_amount))}.` : 'No payroll run for this month.' },
        { title: 'Commissions by driver', columns: [{ header: 'Driver', key: 'name', width: 26 }, { header: 'Trips', key: 'trips', kind: 'int' }, { header: 'Expected', key: 'expected', kind: 'money' }, { header: 'Taken by the app', key: 'byApp', kind: 'money' }, { header: 'Recorded paid', key: 'paid', kind: 'money' }, { header: 'Still to collect', key: 'owed', kind: 'money' }],
          rows: cs.drivers as never, red: (r) => Number(r.owed) > 0 },
      ];
      const r: Report = {
        title: 'Month-end pack', subtitle: monthName(prevYm), from, to,
        kpis: [
          { label: 'Money in', value: rwf(mIn) }, { label: 'Money out', value: rwf(mOut) }, { label: 'Net', value: rwf(mIn - mOut) },
          { label: 'Cash now', value: rwf(desk.cash), sub: 'all accounts, today' }, { label: 'Owed to us now', value: rwf(desk.owed.total) },
          { label: 'Commission expected', value: rwf(cs.total.expected) }, { label: 'Commission still to collect', value: rwf(cs.total.owed) },
          { label: 'Owner payouts', value: rwf(owners.reduce((s, x) => s + Number(x.amount), 0)) },
        ],
        sections,
        notes: ['Money in and out counts entries that moved money in the month (transfers between our own accounts left out).', 'Cash by account and who owes us are as of the day the pack was made.'],
      };
      download(ext === 'xlsx' ? await toExcel(r) : await toPdf(r), fileName(r, ext));
    } catch (e) { setErr((e as Error).message); }
    setBusy(null);
  };
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="text-caption text-fg-muted flex items-center gap-1"><FileSpreadsheet size={13} /> {monthName(prevYm)} pack:</span>
      {(['xlsx', 'pdf'] as const).map((e) => <button key={e} className="btn-secondary h-7 px-2 text-caption" disabled={!!busy} onClick={() => make(e)}>{busy === e ? <Loader2 size={12} className="animate-spin" /> : null}{e === 'xlsx' ? 'Excel' : 'PDF'}</button>)}
      {err && <span className="text-caption text-danger">{err}</span>}
    </span>
  );
}
