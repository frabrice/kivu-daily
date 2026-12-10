import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Banknote, CalendarClock, Check, CheckCircle2, Download, Eye, FileSignature, History, Pencil, Plus, Search, Send, ShieldCheck, TrendingUp, Undo2, Users2, X } from 'lucide-react';
import { supabase, PayrollEmployee } from '../../lib/supabase';
import { todayStr } from '../../lib/utils';
import { Box, EmptyState, Label, PageHeader, rwf, StatCard, StatGrid } from '../../ui/kit';
import Modal from '../../components/Modal';
import DateInput from '../../components/DateInput';
import {
  CHANGE_KIND, CONTRACT_STATUS, dueFor, EMPLOYMENT_LABEL, EmploymentType, monthName, monthOf, nextMonth, PAY_KIND, payDateOf, payRule, paySummary,
  SalaryMonth, SalaryPayment, salaryMonths, StaffChange, StaffContract, StaffContractTerms,
} from '../../lib/staff';
import { staffContractBlob } from '../../lib/staffContractPdf';
import { SampleAgreementsButton } from '../../components/legal/ContractPreview';

// Finance → Staff: everyone Kivu Ride pays a salary. The MD and Finance keep
// each person's details, issue the employment contract (with the MD's
// signature and stamp) and record each salary as it is paid, so it's clear
// what has been paid and what is due.

interface StaffData {
  people: PayrollEmployee[];
  payments: SalaryPayment[];
  contracts: StaffContract[];
  changes: StaffChange[];
  sharedDay: number;
}

function useStaff() {
  return useQuery({
    queryKey: ['staff-pay'],
    queryFn: async (): Promise<StaffData> => {
      const [p, pay, c, s, ch] = await Promise.all([
        supabase.from('payroll_employees').select('*').eq('status', 'active').order('full_name'),
        supabase.from('staff_salary_payments').select('*').order('paid_on', { ascending: false }),
        supabase.from('staff_contracts').select('*').order('created_at', { ascending: false }),
        supabase.from('payroll_settings').select('internal_payment_day').maybeSingle(),
        supabase.from('staff_changes').select('*').order('effective_from', { ascending: false }),
      ]);
      if (p.error) throw p.error;
      return {
        people: (p.data ?? []) as PayrollEmployee[],
        payments: ((pay.data ?? []) as SalaryPayment[]).map((x) => ({ ...x, amount: Number(x.amount) })),
        contracts: (c.data ?? []) as StaffContract[],
        changes: (ch.data ?? []) as StaffChange[],
        sharedDay: Number(s.data?.internal_payment_day ?? 28),
      };
    },
  });
}

const STATE: Record<SalaryMonth['state'], { label: string; tone: 'success' | 'attention' | 'danger' | 'neutral' }> = {
  paid: { label: 'Paid', tone: 'success' },
  part: { label: 'Part paid', tone: 'attention' },
  late: { label: 'Late', tone: 'danger' },
  upcoming: { label: 'Due', tone: 'neutral' },
};
const dmy = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export default function StaffPage() {
  const { data, isLoading } = useStaff();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [open, setOpenRaw] = useState<string | 'new' | null>(params.get('employee'));
  const setOpen = (id: string | 'new' | null) => {
    setOpenRaw(id);
    if (!id && params.get('employee')) { const n = new URLSearchParams(params); n.delete('employee'); setParams(n, { replace: true }); }
  };
  const [payAll, setPayAll] = useState(false);
  const today = todayStr();

  const rows = useMemo(() => (data ? data.people.map((p) => {
    const payments = data.payments.filter((x) => x.employee_id === p.id);
    const changes = data.changes.filter((x) => x.employee_id === p.id);
    const months = salaryMonths(p, payments, data.sharedDay, today, changes);
    const contract = data.contracts.find((c) => c.employee_id === p.id && c.status !== 'replaced') ?? null;
    const sum = paySummary(months, today);
    return { p, payments, changes, months, sum, contract, setup: !!p.pay_setup_at, current: sum.next };
  }) : []), [data, today]);

  if (isLoading || !data) return <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-14 rounded-lg" />)}</div>;

  const shown = rows.filter((r) => !q || `${r.p.full_name} ${r.p.position ?? ''} ${r.p.title ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  const thisMonth = monthOf(today);
  const ready = rows.filter((r) => r.setup);
  const monthRows = ready.flatMap((r) => r.months.filter((m) => monthOf(m.payDate) === thisMonth));
  const dueMonth = monthRows.reduce((s, m) => s + m.due, 0);
  const paidMonth = monthRows.reduce((s, m) => s + m.paid, 0);
  const late = ready.filter((r) => r.sum.owed > 0);
  const notSetUp = rows.filter((r) => !r.setup);
  const lateTotal = late.reduce((s, r) => s + r.sum.owed, 0);
  const paidYear = rows.reduce((s, r) => s + r.sum.paidThisYear, 0);
  const confirmed = rows.filter((r) => r.contract?.status === 'confirmed').length;
  const toCheck = rows.filter((r) => r.contract?.status === 'signed').length;
  const selected = open && open !== 'new' ? rows.find((r) => r.p.id === open) ?? null : null;

  return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader icon={Users2} title="Staff"
        subtitle="Everyone Kivu Ride pays a salary: their details, their contract, and each salary as it is paid. Salaries are net; Kivu Ride pays tax and RSSB on top."
        actions={<>
          <SampleAgreementsButton initial="staff" />
          <button className="btn-secondary" onClick={() => setPayAll(true)}><Banknote size={14} /> Record salaries paid</button>
          <button className="btn-primary" onClick={() => setOpen('new')}><Plus size={14} /> Add a person</button>
        </>} />

      <StatGrid cols={4}>
        <StatCard label={`Due in ${monthName(thisMonth)}`} value={rwf(paidMonth)} sub={`paid of ${rwf(dueMonth)} · ${rwf(Math.max(dueMonth - paidMonth, 0))} left`} tone={dueMonth && paidMonth >= dueMonth ? 'success' : undefined} />
        <StatCard label="Late" value={rwf(lateTotal)} sub={late.length ? `${late.length} ${late.length === 1 ? 'person' : 'people'} past their pay day${notSetUp.length ? ` · ${notSetUp.length} not set up` : ''}` : notSetUp.length ? `${notSetUp.length} not set up yet` : 'Nobody is waiting'} tone={lateTotal ? 'danger' : 'success'} />
        <StatCard label={`Paid in ${today.slice(0, 4)}`} value={rwf(paidYear)} sub="Salaries, incentives and other pay" />
        <StatCard label="Contracts signed" value={`${confirmed} of ${rows.length}`} sub={toCheck ? `${toCheck} signed copy to check` : `${rows.filter((r) => !r.contract).length} without a contract`} tone={toCheck ? 'attention' : confirmed === rows.length ? 'success' : undefined} />
      </StatGrid>

      {notSetUp.length > 0 && (
        <div className="rounded-card border border-attention/40 bg-attention/5 px-4 py-3 flex flex-wrap items-center gap-2">
          <CalendarClock size={16} className="text-attention" />
          <p className="flex-1 text-body">Set up pay for {notSetUp.length === 1 ? 'one person' : `${notSetUp.length} people`}: the last month already paid and when the next salary is due. Until then their months aren't counted.</p>
          <div className="flex flex-wrap gap-1.5">{notSetUp.map((r) => <button key={r.p.id} onClick={() => setOpen(r.p.id)} className="rounded-full border border-line bg-surface px-3 h-8 text-body hover:bg-hover">{r.p.full_name}</button>)}</div>
        </div>
      )}

      <Box padded={false} title={<span>People <span className="text-fg-subtle font-normal">{rows.length}</span></span>}
        right={<div className="relative"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" /><input className="input pl-8 h-8 w-44" placeholder="Name or position" value={q} onChange={(e) => setQ(e.target.value)} /></div>}>
        {rows.length === 0 ? <EmptyState icon={Users2} title="Nobody yet" body="Add the first person." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-body">
              <thead>
                <tr className="text-micro uppercase tracking-wide text-fg-subtle border-b border-line">
                  <th className="px-4 py-2 text-left font-semibold">Person</th>
                  <th className="px-2 py-2 text-left font-semibold hidden md:table-cell">Type</th>
                  <th className="px-2 py-2 text-right font-semibold">Net salary</th>
                  <th className="px-2 py-2 text-left font-semibold">Next salary</th>
                  <th className="px-2 py-2 text-left font-semibold hidden lg:table-cell">Contract</th>
                  <th className="px-4 py-2 text-right font-semibold">Owed</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(({ p, current, contract, sum, setup }) => (
                  <tr key={p.id} onClick={() => setOpen(p.id)} className="border-b border-line last:border-0 cursor-pointer hover:bg-hover/40">
                    <td className="px-4 py-2">
                      <p className="font-medium">{p.full_name}</p>
                      <p className="text-caption text-fg-muted">{p.position ?? 'No position'}{p.title && p.title !== p.position ? ` · “${p.title}”` : ''}{!p.linked_profile_id && <span className="text-fg-subtle"> · no login</span>}</p>
                    </td>
                    <td className="px-2 py-2 hidden md:table-cell">
                      {(p.employment_type ?? 'full_time') === 'probation'
                        ? <Label tone="attention">Probation{p.probation_end ? ` to ${dmy(p.probation_end)}` : ''}</Label>
                        : <Label tone="success">Full-time</Label>}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{rwf(Number(p.monthly_salary))}{Number(p.incentives ?? 0) > 0 && <p className="text-caption text-fg-muted">+ up to {rwf(Number(p.incentives))}</p>}</td>
                    <td className="px-2 py-2">
                      {!setup ? <Label tone="attention" icon={CalendarClock}>Set up pay</Label> : current ? <><Label tone={STATE[current.state].tone}>{STATE[current.state].label}</Label><p className="text-caption text-fg-muted mt-0.5">{rwf(current.due - current.paid)} for {monthName(current.period, false)} · {current.state === 'late' ? 'was due' : 'due'} {dmy(current.payDate)}</p></> : <span className="text-fg-subtle text-caption">{p.start_date ? 'Paid up' : 'No start date'}</span>}
                    </td>
                    <td className="px-2 py-2 hidden lg:table-cell">{contract ? <Label tone={CONTRACT_STATUS[contract.status].tone}>{CONTRACT_STATUS[contract.status].label}</Label> : <span className="text-caption text-fg-subtle">None yet</span>}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{setup && sum.owed > 0 ? <span className="font-semibold text-danger">{rwf(sum.owed)}</span> : <span className="text-fg-subtle">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Box>

      {open === 'new' && <PersonModal person={null} onClose={() => setOpen(null)} onSaved={(id) => setOpen(id)} />}
      {selected && <PersonPanel row={selected} sharedDay={data.sharedDay} contracts={data.contracts.filter((c) => c.employee_id === selected.p.id)} onClose={() => setOpen(null)} />}
      {payAll && <PayAllModal rows={rows} onClose={() => setPayAll(false)} />}
    </div>
  );
}

// ------------------------------------------------------------ one person

type Row = { p: PayrollEmployee; payments: SalaryPayment[]; changes: StaffChange[]; months: SalaryMonth[]; sum: ReturnType<typeof paySummary>; contract: StaffContract | null; setup: boolean };

function PersonPanel({ row, sharedDay, contracts, onClose }: { row: Row; sharedDay: number; contracts: StaffContract[]; onClose: () => void }) {
  const { p, months, payments, sum, changes, setup } = row;
  const [tab, setTab] = useState<'pay' | 'contract' | 'details'>('pay');
  const [editing, setEditing] = useState(false);
  const [changing, setChanging] = useState(false);
  const [settingUp, setSettingUp] = useState(false);
  const [paying, setPaying] = useState<SalaryMonth | 'new' | null>(null);
  const qc = useQueryClient();
  const remove = async (x: SalaryPayment) => {
    if (!window.confirm(`Remove the ${PAY_KIND[x.kind].toLowerCase()} payment of ${rwf(x.amount)} paid on ${dmy(x.paid_on)}?`)) return;
    const { error } = await supabase.from('staff_salary_payments').delete().eq('id', x.id);
    if (error) window.alert(error.message);
    qc.invalidateQueries({ queryKey: ['staff-pay'] });
  };

  return (
    <Modal open onClose={onClose} maxWidth="max-w-3xl" title={p.full_name}
      subtitle={<span>{p.position ?? 'No position'}{p.title && p.title !== p.position ? ` · shown as “${p.title}”` : ''} · {EMPLOYMENT_LABEL[(p.employment_type ?? 'full_time') as EmploymentType]}{p.employment_type === 'probation' && p.probation_end ? ` until ${dmy(p.probation_end)}` : ''}</span>}>
      <div className="space-y-4">
        <div className="flex flex-wrap justify-end gap-2 -mt-2">
          <button className="btn-secondary" onClick={() => setSettingUp(true)}><CalendarClock size={14} /> {setup ? 'Pay set-up' : 'Set up pay'}</button>
          <button className="btn-primary" onClick={() => setChanging(true)}><TrendingUp size={14} /> Promote or change pay</button>
        </div>
        <div className="flex gap-1 border-b border-line">
          {([['pay', 'Pay'], ['contract', 'Contract'], ['details', 'Details']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={`px-3 h-9 text-sm font-medium border-b-2 -mb-px ${tab === k ? 'border-accent text-fg' : 'border-transparent text-fg-muted hover:text-fg'}`}>{l}</button>
          ))}
        </div>

        {tab === 'pay' && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg bg-inset px-3 py-2"><p className="text-caption text-fg-muted">Net salary</p><p className="font-semibold tabular-nums">{rwf(Number(p.monthly_salary))}</p><p className="text-caption text-fg-muted">{setup ? `each month, ${payRule(p.pay_day ?? sharedDay, p.pay_lag ?? 0)}` : 'pay not set up'}</p></div>
              <div className="rounded-lg bg-inset px-3 py-2"><p className="text-caption text-fg-muted">Owed now</p><p className={`font-semibold tabular-nums ${sum.owed ? 'text-danger' : 'text-success'}`}>{rwf(sum.owed)}</p><p className="text-caption text-fg-muted">{sum.next ? `Next: ${rwf(sum.next.due - sum.next.paid)} for ${monthName(sum.next.period, false)}, ${sum.next.state === 'late' ? 'was due' : 'due'} ${dmy(sum.next.payDate)}` : '—'}</p></div>
              <div className="rounded-lg bg-inset px-3 py-2"><p className="text-caption text-fg-muted">Paid so far</p><p className="font-semibold tabular-nums">{rwf(sum.paidSalary + sum.paidExtra)}</p><p className="text-caption text-fg-muted">{sum.paidExtra ? `incl. ${rwf(sum.paidExtra)} incentives/other` : 'salary'}</p></div>
            </div>
            {!p.start_date && <p className="text-caption text-attention">Add a start date in Details to count salaries month by month.</p>}
            {p.start_date && !setup && (
              <div className="rounded-lg border border-attention/40 bg-attention/5 px-3 py-2 flex flex-wrap items-center gap-2">
                <p className="flex-1 text-body">Record which months are already paid and when the next salary is due.</p>
                <button className="btn-primary" onClick={() => setSettingUp(true)}><CalendarClock size={14} /> Set up pay</button>
              </div>
            )}
            <div className="flex justify-end"><button className="btn-primary" onClick={() => setPaying('new')}><Banknote size={14} /> Record a payment</button></div>
            <table className="w-full text-body">
              <thead><tr className="text-micro uppercase tracking-wide text-fg-subtle border-b border-line">
                <th className="py-2 text-left font-semibold">Month</th><th className="py-2 text-right font-semibold">Salary</th><th className="py-2 text-right font-semibold">Paid</th><th className="py-2 pl-3 text-left font-semibold">State</th><th />
              </tr></thead>
              <tbody>
                {months.map((m) => (
                  <tr key={m.period} className="border-b border-line last:border-0 align-top">
                    <td className="py-2"><p className="font-medium">{monthName(m.period)}</p><p className="text-caption text-fg-muted">pay day {dmy(m.payDate)}</p></td>
                    <td className="py-2 text-right tabular-nums">{rwf(m.due)}</td>
                    <td className="py-2 text-right tabular-nums">{rwf(m.paid)}{m.extra > 0 && <p className="text-caption text-fg-muted">+ {rwf(m.extra)} other</p>}</td>
                    <td className="py-2 pl-3"><Label tone={STATE[m.state].tone}>{STATE[m.state].label}</Label></td>
                    <td className="py-2 text-right">{m.paid < m.due && <button className="btn-ghost h-7 px-2 text-sm" onClick={() => setPaying(m)}>Pay</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {payments.length > 0 && (
              <div>
                <p className="text-caption font-semibold text-fg-muted mb-1">Payments recorded</p>
                <div className="divide-y divide-line rounded-lg border border-line">
                  {payments.map((x) => (
                    <div key={x.id} className="flex items-center gap-3 px-3 py-2 text-body">
                      <span className="w-24 text-fg-muted">{dmy(x.paid_on)}</span>
                      <span className="flex-1">{PAY_KIND[x.kind]} · {monthName(x.period)}{x.method ? <span className="text-fg-muted"> · {x.method}</span> : ''}{x.reference ? <span className="text-fg-subtle"> · {x.reference}</span> : ''}</span>
                      <span className="tabular-nums font-medium">{rwf(x.amount)}</span>
                      <button className="btn-ghost h-7 px-1.5" aria-label="Remove payment" onClick={() => remove(x)}><X size={13} /></button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'contract' && <ContractTab p={p} sharedDay={sharedDay} contracts={contracts} onSetUpPay={() => setSettingUp(true)} />}

        {tab === 'details' && (editing ? <PersonForm person={p} onDone={() => setEditing(false)} /> : (
          <div className="space-y-3">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-body">
              {([
                ['Email', p.email], ['Phone', p.phone], ['National ID', p.national_id], ['Address', p.address],
                ['Position', p.position], ['Title on the website', p.title], ['Started', p.start_date && dmy(p.start_date)],
                ['Type', `${EMPLOYMENT_LABEL[(p.employment_type ?? 'full_time') as EmploymentType]}${p.employment_type === 'probation' && p.probation_end ? ` until ${dmy(p.probation_end)}` : ''}`],
                ['Net monthly salary', rwf(Number(p.monthly_salary))], ['Incentives', Number(p.incentives ?? 0) ? `Up to ${rwf(Number(p.incentives))}${p.incentives_note ? ` · ${p.incentives_note}` : ''}` : null],
                ['Salary due', setup ? `Each month, ${payRule(p.pay_day ?? sharedDay, p.pay_lag ?? 0)}` : 'Not set up yet'], ['Paid by', p.payment_method],
                ['Kivu Daily login', p.linked_profile_id ? 'Yes' : 'None with this email'],
              ] as [string, string | null | undefined][]).map(([l, v]) => (
                <div key={l}><dt className="text-caption text-fg-muted">{l}</dt><dd className={v ? '' : 'text-fg-subtle'}>{v || '—'}</dd></div>
              ))}
            </dl>
            <div className="flex justify-end"><button className="btn-secondary" onClick={() => setEditing(true)}><Pencil size={14} /> Edit or fix details</button></div>
            <ChangeHistory changes={changes} />
          </div>
        ))}
      </div>
      {paying && <PaymentModal p={p} months={months} initial={paying === 'new' ? null : paying} onClose={() => setPaying(null)} />}
      {changing && <ChangeModal p={p} onClose={() => setChanging(false)} onDone={() => { setChanging(false); setTab(row.contract ? 'contract' : 'details'); }} />}
      {settingUp && <SetupPayModal p={p} changes={changes} payments={payments} sharedDay={sharedDay} onClose={() => setSettingUp(false)} />}
    </Modal>
  );
}

// ------------------------------------------------------------ details form

function PersonModal({ person, onClose, onSaved }: { person: PayrollEmployee | null; onClose: () => void; onSaved: (id: string) => void }) {
  return (
    <Modal open onClose={onClose} maxWidth="max-w-2xl" title={person ? `Edit ${person.full_name}` : 'Add a person'} subtitle="Their details, pay and contract terms.">
      <PersonForm person={person} onDone={(id) => (id ? onSaved(id) : onClose())} />
    </Modal>
  );
}

function PersonForm({ person, onDone }: { person: PayrollEmployee | null; onDone: (id?: string) => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    full_name: person?.full_name ?? '', email: person?.email ?? '', phone: person?.phone ?? '', national_id: person?.national_id ?? '', address: person?.address ?? '',
    position: person?.position ?? '', title: person?.title ?? '', start_date: person?.start_date ?? '',
    employment_type: (person?.employment_type ?? 'full_time') as EmploymentType, probation_end: person?.probation_end ?? '',
    monthly_salary: person ? String(Number(person.monthly_salary) || '') : '', incentives: person && Number(person.incentives) ? String(Number(person.incentives)) : '', incentives_note: person?.incentives_note ?? '',
    payment_method: person?.payment_method ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const missing = [
    !f.full_name.trim() && 'the name',
    !f.position.trim() && 'the position',
    !f.start_date && 'the start date',
    !(Number(f.monthly_salary) > 0) && 'the net salary',
    f.employment_type === 'probation' && !f.probation_end && 'when probation ends',
    f.employment_type === 'probation' && f.probation_end && f.start_date && f.probation_end <= f.start_date && 'a probation end after the start date',
  ].filter(Boolean) as string[];

  const save = async () => {
    setSaving(true); setErr(null);
    const row = {
      full_name: f.full_name.trim(), email: f.email.trim() || null, phone: f.phone.trim() || null, national_id: f.national_id.trim() || null, address: f.address.trim() || null,
      position: f.position.trim(), title: f.title.trim() || null, start_date: f.start_date, employment_type: f.employment_type,
      probation_end: f.employment_type === 'probation' ? f.probation_end : null, monthly_salary: Number(f.monthly_salary),
      incentives: Number(f.incentives) || 0, incentives_note: f.incentives_note.trim() || null,
      payment_method: f.payment_method.trim() || null, updated_at: new Date().toISOString(),
    };
    const res = person
      ? await supabase.from('payroll_employees').update(row).eq('id', person.id).select('id').single()
      : await supabase.from('payroll_employees').insert({ ...row, status: 'active' }).select('id').single();
    setSaving(false);
    if (res.error) { setErr(res.error.message); return; }
    qc.invalidateQueries({ queryKey: ['staff-pay'] });
    qc.invalidateQueries();
    onDone(person ? undefined : res.data.id);
  };

  const field = (l: string, k: keyof typeof f, props: Record<string, unknown> = {}, req = false) => (
    <label className="block"><span className="text-caption text-fg-muted">{l}{req && <span className="text-danger"> *</span>}</span>
      <input className="input mt-1" value={f[k]} onChange={(e) => set(k)(e.target.value)} {...props} /></label>
  );

  return (
    <div className="space-y-4">
      {person && <p className="rounded-lg bg-inset px-3 py-2 text-caption text-fg-muted">This is for filling in or fixing details. For a promotion, a raise or confirming after probation, use <b>Promote or change pay</b>: it keeps the date and the history, and earlier months stay at the old salary.</p>}
      <section className="space-y-2">
        <p className="text-caption font-semibold uppercase tracking-wide text-fg-subtle">Person</p>
        <div className="grid sm:grid-cols-2 gap-3">
          {field('Full name', 'full_name', {}, true)}
          {field('Email (links their Kivu Daily login)', 'email', { type: 'email' })}
          {field('Phone', 'phone')}
          {field('National ID', 'national_id')}
          <div className="sm:col-span-2">{field('Address', 'address', { placeholder: 'District, sector, cell' })}</div>
        </div>
      </section>
      <section className="space-y-2">
        <p className="text-caption font-semibold uppercase tracking-wide text-fg-subtle">Job</p>
        <div className="grid sm:grid-cols-2 gap-3">
          {field('Position', 'position', { placeholder: 'e.g. Call Center Agent' }, true)}
          {field('Title on the website', 'title', { placeholder: 'e.g. Customer Experience Lead' })}
          <label className="block"><span className="text-caption text-fg-muted">Start date <span className="text-danger">*</span></span><DateInput value={f.start_date} onChange={set('start_date')} /></label>
          <div>
            <span className="text-caption text-fg-muted">Type <span className="text-danger">*</span></span>
            <div className="mt-1 flex gap-1.5">
              {(['probation', 'full_time'] as const).map((t) => (
                <button key={t} type="button" onClick={() => set('employment_type')(t)} className={`flex-1 h-9 rounded-lg border text-sm font-medium ${f.employment_type === t ? 'border-accent bg-accent/10 text-fg' : 'border-line text-fg-muted hover:bg-hover'}`}>{EMPLOYMENT_LABEL[t]}</button>
              ))}
            </div>
          </div>
          {f.employment_type === 'probation' && <label className="block"><span className="text-caption text-fg-muted">Probation ends on <span className="text-danger">*</span></span><DateInput value={f.probation_end} onChange={set('probation_end')} min={f.start_date || undefined} /></label>}
        </div>
        <p className="text-caption text-fg-muted">{f.employment_type === 'full_time' ? 'Full-time: Kivu Ride provides medical insurance and pays tax and RSSB on top of the net salary.' : 'Probation: net salary, tax and RSSB paid by Kivu Ride; medical insurance starts once confirmed full-time.'}</p>
      </section>
      <section className="space-y-2">
        <p className="text-caption font-semibold uppercase tracking-wide text-fg-subtle">Pay</p>
        <div className="grid sm:grid-cols-2 gap-3">
          {field('Net monthly salary (RWF, what they receive)', 'monthly_salary', { inputMode: 'numeric' }, true)}
          {field('Incentives up to, a month (RWF)', 'incentives', { inputMode: 'numeric', placeholder: '0' })}
          {field('Incentives are paid for', 'incentives_note', { placeholder: 'e.g. reaching the monthly collection target' })}
          {field('Paid by', 'payment_method', { placeholder: 'e.g. Bank of Kigali transfer, MTN MoMo' })}
        </div>
      </section>
      {err && <p className="text-caption text-danger">{err}</p>}
      {missing.length > 0 && <p className="rounded-lg border border-attention/40 bg-attention/5 px-3 py-2 text-caption"><b>To save, still fill in:</b> {missing.join(', ')}.</p>}
      <div className="flex justify-end gap-2">
        <button className="btn-secondary" onClick={() => onDone()}>Cancel</button>
        <button className="btn-primary" disabled={missing.length > 0 || saving} onClick={save}><Check size={14} /> {saving ? 'Saving…' : 'Save'}</button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ the contract

async function buildTerms(p: PayrollEmployee, sharedDay: number): Promise<StaffContractTerms> {
  return {
    full_name: p.full_name, national_id: p.national_id ?? null, phone: p.phone ?? null, email: p.email ?? null, address: p.address ?? null,
    position: p.position ?? '', title: p.title ?? null, employment_type: (p.employment_type ?? 'full_time') as EmploymentType,
    start_date: p.start_date!, probation_end: p.employment_type === 'probation' ? p.probation_end ?? null : null,
    monthly_salary: Number(p.monthly_salary), incentives: Number(p.incentives ?? 0), incentives_note: p.incentives_note ?? null,
    pay_day: p.pay_day ?? sharedDay, pay_lag: p.pay_lag ?? 0, payment_method: p.payment_method ?? null,
  };
}

async function renderContract(number: string, terms: StaffContractTerms) {
  const [company, signing] = await Promise.all([
    supabase.rpc('agreement_company'),
    supabase.from('company_signing').select('key, image'),
  ]);
  const c = (company.data ?? {}) as Record<string, string | null>;
  const img = Object.fromEntries((signing.data ?? []).map((r: { key: string; image: string }) => [r.key, r.image]));
  return staffContractBlob({
    number, issuedOn: todayStr(), t: terms,
    company: { legal_name: c.legal_name ?? 'Kivu Ride Ltd', tin: c.tin ?? '', address: c.address ?? 'Kigali, Rwanda', phone: c.phone ?? '', email: c.email ?? '', website: c.website ?? '' },
  }, { signature: img.md_signature ?? null, stamp: img.company_stamp ?? null });
}

export async function openStaffFile(path: string) {
  const w = window.open('', '_blank');
  const { data, error } = await supabase.storage.from('staff-contracts').createSignedUrl(path, 600);
  if (error || !data) { w?.close(); window.alert(error?.message ?? 'Could not open the file'); return; }
  if (w) w.location.href = data.signedUrl; else window.location.href = data.signedUrl;
}

function ContractTab({ p, sharedDay, contracts, onSetUpPay }: { p: PayrollEmployee; sharedDay: number; contracts: StaffContract[]; onSetUpPay: () => void }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const current = contracts.find((c) => c.status !== 'replaced') ?? null;
  const old = contracts.filter((c) => c.status === 'replaced');
  const missing = contractGaps(p);
  const t = current?.terms;
  const outOfDate = !!t && (t.position !== (p.position ?? '') || (t.title ?? null) !== (p.title ?? null) || Number(t.monthly_salary) !== Number(p.monthly_salary)
    || Number(t.incentives) !== Number(p.incentives ?? 0) || t.employment_type !== (p.employment_type ?? 'full_time') || (t.probation_end ?? null) !== (p.probation_end ?? null)
    || Number(t.pay_day) !== Number(p.pay_day ?? sharedDay) || Number(t.pay_lag ?? 0) !== Number(p.pay_lag ?? 0));

  const preview = async () => {
    setBusy('preview');
    try {
      const { blob } = await renderContract('DRAFT', await buildTerms(p, sharedDay));
      window.open(URL.createObjectURL(blob), '_blank');
    } catch (e) { window.alert((e as Error).message); }
    setBusy(null);
  };
  const issue = async () => {
    if (current && !window.confirm(`${p.full_name} already has contract ${current.number}. Issue a new one? The old one will be marked replaced.`)) return;
    setBusy('issue');
    try {
      const n = await supabase.rpc('next_staff_contract_number');
      if (n.error) throw n.error;
      const terms = await buildTerms(p, sharedDay);
      const { blob } = await renderContract(n.data as string, terms);
      const path = `${p.id}/issued-${n.data}.pdf`;
      const up = await supabase.storage.from('staff-contracts').upload(path, blob, { contentType: 'application/pdf', upsert: true });
      if (up.error) throw up.error;
      const r = await supabase.rpc('issue_staff_contract', { p_employee: p.id, p_number: n.data, p_terms: terms, p_file: path });
      if (r.error) throw r.error;
      qc.invalidateQueries({ queryKey: ['staff-pay'] });
    } catch (e) { window.alert((e as Error).message); }
    setBusy(null);
  };
  const review = async (ok: boolean) => {
    const note = ok ? null : window.prompt('What is wrong with the signed copy? (they will see this)');
    if (!ok && !note) return;
    setBusy(ok ? 'ok' : 'back');
    const { error } = await supabase.rpc('review_signed_staff_contract', { p_contract: current!.id, p_ok: ok, p_note: note });
    if (error) window.alert(error.message);
    qc.invalidateQueries({ queryKey: ['staff-pay'] });
    setBusy(null);
  };

  return (
    <div className="space-y-3">
      {current ? (
        <div className="rounded-lg border border-line p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <FileSignature size={16} className="text-fg-muted" />
            <p className="font-medium">{current.number}</p>
            <span className="text-caption text-fg-muted">issued {dmy(current.issued_on)}</span>
            <Label tone={CONTRACT_STATUS[current.status].tone}>{CONTRACT_STATUS[current.status].label}</Label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary" onClick={() => openStaffFile(current.issued_file)}><Download size={14} /> Contract we issued</button>
            {current.signed_file && <button className="btn-secondary" onClick={() => openStaffFile(current.signed_file!)}><Eye size={14} /> Signed copy {current.signed_at && `· ${dmy(current.signed_at.slice(0, 10))}`}</button>}
          </div>
          {current.status === 'issued' && <p className="text-caption text-fg-muted">{p.linked_profile_id ? `${p.full_name} sees it on My contract & pay: they download it, sign it and upload it back.` : `${p.full_name} has no Kivu Daily login with this email: give them the contract to sign and keep the signed copy.`}</p>}
          {current.status === 'signed' && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-info/5 border border-info/30 px-3 py-2">
              <p className="flex-1 text-body">Check the signed copy: every page initialled and signed, the name and ID right.</p>
              <button className="btn-secondary" disabled={!!busy} onClick={() => review(false)}><Undo2 size={14} /> Send back</button>
              <button className="btn-primary" disabled={!!busy} onClick={() => review(true)}><ShieldCheck size={14} /> Confirm</button>
            </div>
          )}
          {current.status === 'confirmed' && <p className="text-caption text-success flex items-center gap-1"><CheckCircle2 size={13} /> Confirmed {current.confirmed_at && dmy(current.confirmed_at.slice(0, 10))}.</p>}
        </div>
      ) : <p className="text-body text-fg-muted">No contract yet. It is drafted from their details, with your signature and stamp already on it.</p>}

      {outOfDate && current?.status !== 'replaced' && (
        <p className="rounded-lg border border-attention/40 bg-attention/5 px-3 py-2 text-body flex items-start gap-2"><AlertTriangle size={15} className="text-attention mt-0.5 shrink-0" />
          Their job or pay changed since {current!.number} was issued. Issue an updated contract so the signed one matches.</p>
      )}
      {missing.length > 0 ? <FillGaps p={p} gaps={missing} onSetUpPay={onSetUpPay} /> : (
        <>
          <div className="flex flex-wrap justify-end gap-2">
            <button className="btn-secondary" disabled={!!busy} onClick={preview}><Eye size={14} /> {busy === 'preview' ? 'Drafting…' : 'Preview'}</button>
            <button className="btn-primary" disabled={!!busy} onClick={issue}><Send size={14} /> {busy === 'issue' ? 'Issuing…' : current ? 'Issue a new contract' : 'Issue the contract'}</button>
          </div>
        </>
      )}
      {old.length > 0 && <p className="text-caption text-fg-subtle">Earlier: {old.map((c) => <button key={c.id} className="underline mr-2" onClick={() => openStaffFile(c.issued_file)}>{c.number}</button>)}</p>}
    </div>
  );
}

// ------------------------------------------------------------ payments

function PaymentModal({ p, months, initial, onClose }: { p: PayrollEmployee; months: SalaryMonth[]; initial: SalaryMonth | null; onClose: () => void }) {
  const qc = useQueryClient();
  const today = todayStr();
  const first = initial ?? [...months].reverse().find((m) => m.paid < m.due) ?? months[0] ?? null;
  const [period, setPeriod] = useState(first?.period ?? monthOf(today));
  const [kind, setKind] = useState<SalaryPayment['kind']>('salary');
  const left = (per: string, k: SalaryPayment['kind']) => { const m = months.find((x) => x.period === per); return k === 'salary' && m ? Math.max(m.due - m.paid, 0) : 0; };
  const [amount, setAmount] = useState(String(left(first?.period ?? '', 'salary') || ''));
  const [paidOn, setPaidOn] = useState(today);
  const [method, setMethod] = useState(p.payment_method ?? '');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const periods = Array.from(new Set([...months.map((m) => m.period), monthOf(today)])).sort().reverse();

  const save = async () => {
    setSaving(true);
    const { error } = await supabase.from('staff_salary_payments').insert({ employee_id: p.id, period, kind, amount: Number(amount), paid_on: paidOn, method: method.trim() || null, reference: reference.trim() || null, note: note.trim() || null });
    setSaving(false);
    if (error) { window.alert(error.message); return; }
    qc.invalidateQueries({ queryKey: ['staff-pay'] });
    onClose();
  };

  return (
    <Modal open onClose={onClose} title={`Pay ${p.full_name}`} subtitle="Record it once the money has gone out. They are told.">
      <div className="space-y-3">
        <div className="flex gap-1.5">
          {(['salary', 'incentive', 'other'] as const).map((k) => (
            <button key={k} type="button" onClick={() => { setKind(k); setAmount(String(left(period, k) || '')); }} className={`flex-1 h-9 rounded-lg border text-sm font-medium ${kind === k ? 'border-accent bg-accent/10 text-fg' : 'border-line text-fg-muted hover:bg-hover'}`}>{PAY_KIND[k]}</button>
          ))}
        </div>
        <label className="block"><span className="text-caption text-fg-muted">For the month</span>
          <select className="input mt-1" value={period} onChange={(e) => { setPeriod(e.target.value); setAmount(String(left(e.target.value, kind) || '')); }}>
            {periods.map((x) => { const m = months.find((y) => y.period === x); return <option key={x} value={x}>{monthName(x)}{m ? ` · ${m.paid >= m.due ? 'paid' : `${rwf(m.due - m.paid)} left`}` : ''}</option>; })}
          </select></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className="text-caption text-fg-muted">Amount (RWF)</span><input className="input mt-1" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))} /></label>
          <label className="block"><span className="text-caption text-fg-muted">Paid on</span><DateInput value={paidOn} onChange={setPaidOn} max={today} /></label>
          <label className="block"><span className="text-caption text-fg-muted">Paid by</span><input className="input mt-1" value={method} onChange={(e) => setMethod(e.target.value)} placeholder="Bank transfer, MoMo, cash" /></label>
          <label className="block"><span className="text-caption text-fg-muted">Reference</span><input className="input mt-1" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Transaction ID" /></label>
        </div>
        <label className="block"><span className="text-caption text-fg-muted">Note</span><input className="input mt-1" value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!(Number(amount) > 0) || !paidOn || saving} onClick={save}><Check size={14} /> {saving ? 'Saving…' : `Record ${Number(amount) > 0 ? rwf(Number(amount)) : ''}`}</button>
        </div>
      </div>
    </Modal>
  );
}

/** Record a month's salaries for several people at once. */
function PayAllModal({ rows, onClose }: { rows: Row[]; onClose: () => void }) {
  const qc = useQueryClient();
  const today = todayStr();
  const periods = Array.from(new Set(rows.flatMap((r) => r.months.filter((m) => m.paid < m.due).map((m) => m.period)))).sort();
  const [period, setPeriod] = useState(periods[0] ?? monthOf(today));
  const due = rows.map((r) => ({ r, m: r.months.find((m) => m.period === period) })).filter((x) => x.m && x.m.paid < x.m.due) as { r: Row; m: SalaryMonth }[];
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [paidOn, setPaidOn] = useState(today);
  const [method, setMethod] = useState('');
  const [saving, setSaving] = useState(false);
  const amountOf = (x: { r: Row; m: SalaryMonth }) => picked[x.r.p.id] ?? String(x.m.due - x.m.paid);
  const [on, setOn] = useState<Set<string>>(new Set());
  const chosen = due.filter((x) => on.has(x.r.p.id) && Number(amountOf(x)) > 0);
  const total = chosen.reduce((s, x) => s + Number(amountOf(x)), 0);

  const save = async () => {
    setSaving(true);
    const { error } = await supabase.from('staff_salary_payments').insert(chosen.map((x) => ({
      employee_id: x.r.p.id, period, kind: 'salary', amount: Number(amountOf(x)), paid_on: paidOn, method: method.trim() || x.r.p.payment_method || null,
    })));
    setSaving(false);
    if (error) { window.alert(error.message); return; }
    qc.invalidateQueries({ queryKey: ['staff-pay'] });
    onClose();
  };

  return (
    <Modal open onClose={onClose} maxWidth="max-w-xl" title="Record salaries paid" subtitle="Tick the people paid; each is told their payment was recorded.">
      <div className="space-y-3">
        <div className="grid grid-cols-3 gap-3">
          <label className="block"><span className="text-caption text-fg-muted">Month</span>
            <select className="input mt-1" value={period} onChange={(e) => { setPeriod(e.target.value); setOn(new Set()); setPicked({}); }}>
              {(periods.length ? periods : [monthOf(today)]).map((x) => <option key={x} value={x}>{monthName(x)}</option>)}
            </select></label>
          <label className="block"><span className="text-caption text-fg-muted">Paid on</span><DateInput value={paidOn} onChange={setPaidOn} max={today} /></label>
          <label className="block"><span className="text-caption text-fg-muted">Paid by</span><input className="input mt-1" value={method} onChange={(e) => setMethod(e.target.value)} placeholder="Each person's usual" /></label>
        </div>
        {due.length === 0 ? <p className="text-body text-fg-muted py-4 text-center">Everyone is paid for {monthName(period)}.</p> : (
          <div className="divide-y divide-line rounded-lg border border-line">
            <label className="flex items-center gap-3 px-3 py-2 text-caption text-fg-muted">
              <input type="checkbox" checked={on.size === due.length} onChange={(e) => setOn(e.target.checked ? new Set(due.map((x) => x.r.p.id)) : new Set())} /> Everyone
            </label>
            {due.map((x) => (
              <label key={x.r.p.id} className="flex items-center gap-3 px-3 py-2">
                <input type="checkbox" checked={on.has(x.r.p.id)} onChange={(e) => { const n = new Set(on); if (e.target.checked) n.add(x.r.p.id); else n.delete(x.r.p.id); setOn(n); }} />
                <span className="flex-1"><span className="font-medium">{x.r.p.full_name}</span><span className="text-caption text-fg-muted"> · {x.m.paid ? `${rwf(x.m.paid)} paid already` : `due ${dmy(x.m.payDate)}`}</span></span>
                <input className="input h-8 w-32 text-right" inputMode="numeric" value={amountOf(x)} onChange={(e) => setPicked({ ...picked, [x.r.p.id]: e.target.value.replace(/[^\d]/g, '') })} />
              </label>
            ))}
          </div>
        )}
        <div className="flex items-center justify-end gap-2">
          <span className="mr-auto text-body">{chosen.length} {chosen.length === 1 ? 'person' : 'people'} · <b className="tabular-nums">{rwf(total)}</b></span>
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!chosen.length || !paidOn || saving} onClick={save}><Check size={14} /> {saving ? 'Saving…' : 'Record'}</button>
        </div>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------ promotions and pay changes

const CHANGE_HINT: Record<StaffChange['kind'], string> = {
  promotion: 'A new position or title, usually with a new salary.',
  pay: 'A raise (or a cut) in the salary or the incentives, same job.',
  confirmed: 'Probation is over: they become full-time, with medical insurance.',
  other: 'Any other change to the job or the pay.',
};

function ChangeModal({ p, onClose, onDone }: { p: PayrollEmployee; onClose: () => void; onDone: () => void }) {
  const qc = useQueryClient();
  const today = todayStr();
  const probation = (p.employment_type ?? 'full_time') === 'probation';
  const [kind, setKind] = useState<StaffChange['kind']>(probation ? 'confirmed' : 'promotion');
  const [f, setF] = useState({
    position: p.position ?? '', title: p.title ?? '', monthly_salary: String(Number(p.monthly_salary) || ''), incentives: String(Number(p.incentives ?? 0) || ''),
    incentives_note: p.incentives_note ?? '', employment_type: (p.employment_type ?? 'full_time') as EmploymentType, probation_end: p.probation_end ?? '',
  });
  const [from, setFrom] = useState(probation && p.probation_end && p.probation_end >= today ? p.probation_end : today);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const pickKind = (k: StaffChange['kind']) => { setKind(k); if (k === 'confirmed') setF((x) => ({ ...x, employment_type: 'full_time' })); };

  const before = { position: p.position ?? '', title: p.title ?? '', salary: Number(p.monthly_salary), incentives: Number(p.incentives ?? 0), type: p.employment_type ?? 'full_time' };
  const after = { position: f.position.trim(), title: f.title.trim(), salary: Number(f.monthly_salary), incentives: Number(f.incentives) || 0, type: f.employment_type };
  const diffs = [
    before.position !== after.position && ['Position', before.position || '—', after.position],
    before.title !== after.title && ['Title on the website', before.title || '—', after.title || '—'],
    before.salary !== after.salary && ['Net salary', rwf(before.salary), rwf(after.salary)],
    before.incentives !== after.incentives && ['Incentives up to', rwf(before.incentives), rwf(after.incentives)],
    before.type !== after.type && ['Type', EMPLOYMENT_LABEL[before.type as EmploymentType], EMPLOYMENT_LABEL[after.type]],
  ].filter(Boolean) as [string, string, string][];
  const ok = diffs.length > 0 && !!from && after.position && after.salary > 0 && (after.type !== 'probation' || !!f.probation_end);

  const save = async () => {
    setSaving(true); setErr(null);
    const { error } = await supabase.rpc('apply_staff_change', { p_employee: p.id, p: {
      kind, effective_from: from, position: after.position, title: after.title, monthly_salary: after.salary, incentives: after.incentives,
      incentives_note: f.incentives_note.trim(), employment_type: after.type, probation_end: f.probation_end || null, note: note.trim(),
    } });
    setSaving(false);
    if (error) { setErr(error.message); return; }
    qc.invalidateQueries({ queryKey: ['staff-pay'] });
    onDone();
  };

  return (
    <Modal open onClose={onClose} maxWidth="max-w-xl" title={`Promote or change pay · ${p.full_name}`} subtitle="Kept in their history with the date it takes effect. They are told.">
      <div className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          {(['promotion', 'pay', 'confirmed', 'other'] as const).filter((k) => k !== 'confirmed' || probation).map((k) => (
            <button key={k} type="button" onClick={() => pickKind(k)} className={`h-9 rounded-lg border text-sm font-medium ${kind === k ? 'border-accent bg-accent/10 text-fg' : 'border-line text-fg-muted hover:bg-hover'}`}>{CHANGE_KIND[k]}</button>
          ))}
        </div>
        <p className="text-caption text-fg-muted -mt-2">{CHANGE_HINT[kind]}</p>
        <div className="grid sm:grid-cols-2 gap-3">
          {(kind === 'promotion' || kind === 'other') && <>
            <label className="block"><span className="text-caption text-fg-muted">New position</span><input className="input mt-1" value={f.position} onChange={(e) => set('position')(e.target.value)} /></label>
            <label className="block"><span className="text-caption text-fg-muted">New title on the website</span><input className="input mt-1" value={f.title} onChange={(e) => set('title')(e.target.value)} /></label>
          </>}
          <label className="block"><span className="text-caption text-fg-muted">Net monthly salary (RWF)</span><input className="input mt-1" inputMode="numeric" value={f.monthly_salary} onChange={(e) => set('monthly_salary')(e.target.value.replace(/[^\d]/g, ''))} /></label>
          <label className="block"><span className="text-caption text-fg-muted">Incentives up to, a month (RWF)</span><input className="input mt-1" inputMode="numeric" value={f.incentives} onChange={(e) => set('incentives')(e.target.value.replace(/[^\d]/g, ''))} placeholder="0" /></label>
          {Number(f.incentives) > 0 && <div className="sm:col-span-2"><label className="block"><span className="text-caption text-fg-muted">Incentives are paid for</span><input className="input mt-1" value={f.incentives_note} onChange={(e) => set('incentives_note')(e.target.value)} /></label></div>}
          {kind === 'other' && <>
            <div>
              <span className="text-caption text-fg-muted">Type</span>
              <div className="mt-1 flex gap-1.5">{(['probation', 'full_time'] as const).map((t) => <button key={t} type="button" onClick={() => set('employment_type')(t)} className={`flex-1 h-9 rounded-lg border text-sm font-medium ${f.employment_type === t ? 'border-accent bg-accent/10 text-fg' : 'border-line text-fg-muted hover:bg-hover'}`}>{EMPLOYMENT_LABEL[t]}</button>)}</div>
            </div>
            {f.employment_type === 'probation' && <label className="block"><span className="text-caption text-fg-muted">Probation ends on</span><DateInput value={f.probation_end} onChange={set('probation_end')} /></label>}
          </>}
          <label className="block"><span className="text-caption text-fg-muted">Takes effect from</span><DateInput value={from} onChange={setFrom} min={p.start_date ?? undefined} /></label>
          <label className="block"><span className="text-caption text-fg-muted">Note (optional)</span><input className="input mt-1" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. after the November review" /></label>
        </div>
        {diffs.length > 0 ? (
          <div className="rounded-lg border border-line divide-y divide-line">
            {diffs.map(([l, a, b]) => <p key={l} className="flex gap-3 px-3 py-1.5 text-body"><span className="w-36 text-fg-muted">{l}</span><span className="text-fg-muted line-through">{a}</span><span>→</span><b>{b}</b></p>)}
            {from && <p className="px-3 py-1.5 text-caption text-fg-muted">From {dmy(from)}. Days before it are paid at the old salary; a month split by the date is paid part at each.</p>}
          </div>
        ) : <p className="text-caption text-fg-muted">Change something above to see the difference.</p>}
        {err && <p className="text-caption text-danger">{err}</p>}
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!ok || saving} onClick={save}><Check size={14} /> {saving ? 'Saving…' : 'Save the change'}</button>
        </div>
      </div>
    </Modal>
  );
}

function ChangeHistory({ changes }: { changes: StaffChange[] }) {
  if (!changes.length) return null;
  const line = (c: StaffChange) => {
    const out: string[] = [];
    if (c.before.position !== c.after.position) out.push(`${c.before.position ?? '—'} → ${c.after.position}`);
    if ((c.before.title ?? null) !== (c.after.title ?? null)) out.push(`title “${c.after.title ?? '—'}”`);
    if (Number(c.before.monthly_salary) !== Number(c.after.monthly_salary)) out.push(`salary ${rwf(Number(c.before.monthly_salary))} → ${rwf(Number(c.after.monthly_salary))}`);
    if (Number(c.before.incentives) !== Number(c.after.incentives)) out.push(`incentives ${rwf(Number(c.before.incentives))} → ${rwf(Number(c.after.incentives))}`);
    if (c.before.employment_type !== c.after.employment_type) out.push(EMPLOYMENT_LABEL[c.after.employment_type]);
    return out.join(' · ');
  };
  return (
    <div>
      <p className="text-caption font-semibold text-fg-muted mb-1 flex items-center gap-1"><History size={13} /> History</p>
      <div className="divide-y divide-line rounded-lg border border-line">
        {changes.map((c) => (
          <div key={c.id} className="px-3 py-2 text-body">
            <p><b>{CHANGE_KIND[c.kind]}</b> <span className="text-fg-muted">from {dmy(c.effective_from)}</span></p>
            <p className="text-caption text-fg-muted">{line(c)}{c.note ? ` · ${c.note}` : ''}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------ pay set-up

/** The months already paid before Kivu Daily, and when the next salary is due. */
function SetupPayModal({ p, changes, payments, sharedDay, onClose }: { p: PayrollEmployee; changes: StaffChange[]; payments: SalaryPayment[]; sharedDay: number; onClose: () => void }) {
  const qc = useQueryClient();
  const today = todayStr();
  const start = p.start_date ? monthOf(p.start_date) : monthOf(today);
  const months: string[] = [];
  for (let m = start; m <= monthOf(today) && months.length < 120; m = nextMonth(m)) months.push(m);
  const recorded = payments.filter((x) => x.kind === 'salary' && (x as SalaryPayment & { source?: string }).source !== 'setup');
  // what was set before, or a guess: nothing paid yet
  const setupPaid = payments.filter((x) => (x as SalaryPayment & { source?: string }).source === 'setup').map((x) => x.period).sort();
  const [paidThrough, setPaidThrough] = useState<string>(setupPaid.length ? setupPaid[setupPaid.length - 1] : '');
  const firstUnpaid = paidThrough ? nextMonth(paidThrough) : start;
  const guessDue = p.pay_setup_at ? payDateOf(firstUnpaid, p.pay_day ?? sharedDay, p.pay_lag ?? 0) : '';
  const [nextDue, setNextDue] = useState(guessDue);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // the pay day and whether it falls in the month or the next, read from the date given
  const lag = nextDue ? (monthOf(nextDue) > firstUnpaid ? 1 : 0) : 0;
  const day = nextDue ? Number(nextDue.slice(8, 10)) : 0;
  const tooFar = !!nextDue && (monthOf(nextDue) < firstUnpaid || monthOf(nextDue) > nextMonth(firstUnpaid));
  const back = paidThrough ? months.filter((m) => m <= paidThrough) : [];
  const backPay = back.map((m) => ({ period: m, amount: Math.max(dueFor(p, changes, m) - recorded.filter((x) => x.period === m).reduce((s, x) => s + Number(x.amount), 0), 0), paid_on: payDateOf(m, day || (p.pay_day ?? sharedDay), lag) }));
  const ok = !!nextDue && !tooFar && day >= 1;

  const save = async () => {
    setSaving(true); setErr(null);
    const { error } = await supabase.rpc('setup_staff_pay', { p_employee: p.id, p_pay_day: day, p_lag: lag, p_paid: backPay.filter((x) => x.amount > 0) });
    setSaving(false);
    if (error) { setErr(error.message); return; }
    qc.invalidateQueries({ queryKey: ['staff-pay'] });
    onClose();
  };

  return (
    <Modal open onClose={onClose} maxWidth="max-w-lg" title={`Pay set-up · ${p.full_name}`} subtitle={p.start_date ? `Started ${dmy(p.start_date)}. Net salary ${rwf(Number(p.monthly_salary))} a month.` : 'Add a start date first.'}>
      <div className="space-y-4">
        <label className="block"><span className="text-caption text-fg-muted">Last month fully paid</span>
          <select className="input mt-1" value={paidThrough} onChange={(e) => { setPaidThrough(e.target.value); setNextDue(''); }}>
            <option value="">None yet: their first month isn't paid</option>
            {months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
          </select></label>
        <label className="block"><span className="text-caption text-fg-muted">Their next salary ({monthName(firstUnpaid)}) is due on</span>
          <DateInput value={nextDue} onChange={setNextDue} min={firstUnpaid} /></label>
        {nextDue && (tooFar
          ? <p className="text-caption text-danger">Pick a date in {monthName(firstUnpaid)} or {monthName(nextMonth(firstUnpaid))}.</p>
          : <div className="rounded-lg bg-inset px-3 py-2 text-body space-y-1">
              <p>Each month's salary is due <b>{payRule(day, lag)}</b>: {monthName(firstUnpaid)} on <b>{dmy(nextDue)}</b>{nextDue < today && <span className="text-danger font-medium"> (already late)</span>}.</p>
              {back.length > 0 && <p className="text-caption text-fg-muted">{back.length === 1 ? monthName(back[0]) : `${monthName(back[0], false)} to ${monthName(back[back.length - 1], false)}`} will be recorded as paid ({rwf(backPay.reduce((s, x) => s + x.amount, 0))}), without telling them.</p>}
            </div>)}
        {err && <p className="text-caption text-danger">{err}</p>}
        <div className="flex justify-end gap-2">
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={!ok || saving || !p.start_date} onClick={save}><Check size={14} /> {saving ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------ what a contract needs

type Gap = { key: keyof PayrollEmployee | 'pay_setup'; label: string; kind: 'text' | 'email' | 'date' | 'money' | 'setup'; placeholder?: string };

/** Everything the contract prints, that isn't filled in yet. */
function contractGaps(p: PayrollEmployee): Gap[] {
  const g: (Gap | false)[] = [
    !p.full_name?.trim() && { key: 'full_name', label: 'Full name', kind: 'text' },
    !p.email && { key: 'email', label: 'Email (their Kivu Daily login)', kind: 'email' },
    !p.phone && { key: 'phone', label: 'Phone', kind: 'text' },
    !p.national_id && { key: 'national_id', label: 'National ID', kind: 'text', placeholder: '1 1990 8 0012345 6 78' },
    !p.address && { key: 'address', label: 'Address', kind: 'text', placeholder: 'District, sector, cell' },
    !p.position && { key: 'position', label: 'Position', kind: 'text' },
    !p.title && { key: 'title', label: 'Title on the website', kind: 'text' },
    !p.start_date && { key: 'start_date', label: 'Start date', kind: 'date' },
    !(Number(p.monthly_salary) > 0) && { key: 'monthly_salary', label: 'Net monthly salary (RWF)', kind: 'money' },
    p.employment_type === 'probation' && !p.probation_end && { key: 'probation_end', label: 'Probation ends on', kind: 'date' },
    !p.payment_method && { key: 'payment_method', label: 'Paid by', kind: 'text', placeholder: 'e.g. Bank of Kigali transfer, MTN MoMo' },
    !p.pay_setup_at && { key: 'pay_setup', label: 'Pay set-up (when their salary is due)', kind: 'setup' },
  ];
  return g.filter(Boolean) as Gap[];
}

/** Asks for every missing detail before a contract can be previewed or issued. */
function FillGaps({ p, gaps, onSetUpPay }: { p: PayrollEmployee; gaps: Gap[]; onSetUpPay: () => void }) {
  const qc = useQueryClient();
  const fields = gaps.filter((g) => g.kind !== 'setup');
  const needsSetup = gaps.some((g) => g.kind === 'setup');
  const [v, setV] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const filled = fields.filter((g) => (v[g.key] ?? '').trim()).length;
  const save = async () => {
    setSaving(true); setErr(null);
    const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
    for (const g of fields) { const x = (v[g.key] ?? '').trim(); if (x) row[g.key] = g.kind === 'money' ? Number(x) : x; }
    const { error } = await supabase.from('payroll_employees').update(row).eq('id', p.id);
    setSaving(false);
    if (error) { setErr(error.message); return; }
    setV({});
    qc.invalidateQueries({ queryKey: ['staff-pay'] });
  };
  return (
    <div className="rounded-lg border border-attention/40 bg-attention/5 p-3 space-y-3">
      <p className="text-body font-medium">Fill in what the contract needs first ({gaps.length} missing)</p>
      {fields.length > 0 && (
        <div className="grid sm:grid-cols-2 gap-3">
          {fields.map((g) => (
            <label key={g.key} className="block"><span className="text-caption text-fg-muted">{g.label} <span className="text-danger">*</span></span>
              {g.kind === 'date'
                ? <DateInput value={v[g.key] ?? ''} onChange={(x) => setV({ ...v, [g.key]: x })} />
                : <input className="input mt-1" type={g.kind === 'email' ? 'email' : 'text'} inputMode={g.kind === 'money' ? 'numeric' : undefined} placeholder={g.placeholder}
                    value={v[g.key] ?? ''} onChange={(e) => setV({ ...v, [g.key]: g.kind === 'money' ? e.target.value.replace(/[^\d]/g, '') : e.target.value })} />}
            </label>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {needsSetup && <button className="btn-secondary mr-auto" onClick={onSetUpPay}><CalendarClock size={14} /> Set up pay</button>}
        {fields.length > 0 && <button className="btn-primary" disabled={!filled || saving} onClick={save}><Check size={14} /> {saving ? 'Saving…' : `Save ${filled ? `(${filled} of ${fields.length})` : ''}`}</button>}
      </div>
      {err && <p className="text-caption text-danger">{err}</p>}
      <p className="text-caption text-fg-muted">Preview and Issue appear once everything is filled in.{fields.some((g) => ['national_id', 'phone', 'address'].includes(g.key)) && p.linked_profile_id ? ' They can also fill in their own ID, phone and address on My contract & pay.' : ''}</p>
    </div>
  );
}
