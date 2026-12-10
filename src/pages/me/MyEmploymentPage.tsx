import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Briefcase, CalendarClock, CheckCircle2, Download, FileSignature, HeartPulse, History, Upload, Wallet } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { todayStr } from '../../lib/utils';
import { Box, EmptyState, Label, PageHeader, rwf, StatCard, StatGrid } from '../../ui/kit';
import { CHANGE_KIND, CONTRACT_STATUS, EMPLOYMENT_LABEL, EmploymentType, monthName, PAY_KIND, payRule, paySummary, SalaryMonth, SalaryPayment, salaryMonths, StaffChange, StaffContract } from '../../lib/staff';

// My contract & pay: an employee's own job, contract and salary. They
// download the contract Kivu Ride issued (already signed and stamped),
// sign it and upload it back; they see what they have been paid and when
// the next salary comes. Read through my_employment(): nobody sees anyone
// else's.

interface Mine {
  employee: {
    id: string; full_name: string; position: string | null; title: string | null; email: string | null; phone: string | null;
    national_id: string | null; address: string | null;
    start_date: string | null; employment_type: EmploymentType; probation_end: string | null; monthly_salary: number;
    incentives: number; incentives_note: string | null; pay_day: number | null; payment_method: string | null; salary_from: string | null; pay_lag: number; pay_setup_at: string | null;
  };
  pay_day_default: number;
  contracts: StaffContract[];
  payments: SalaryPayment[];
  changes: StaffChange[];
}

const dmy = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const STATE: Record<SalaryMonth['state'], { label: string; tone: 'success' | 'attention' | 'danger' | 'neutral' }> = {
  paid: { label: 'Paid', tone: 'success' }, part: { label: 'Part paid', tone: 'attention' }, late: { label: 'Not paid yet', tone: 'danger' }, upcoming: { label: 'Coming', tone: 'neutral' },
};

async function openFile(path: string) {
  const w = window.open('', '_blank');
  const { data, error } = await supabase.storage.from('staff-contracts').createSignedUrl(path, 600);
  if (error || !data) { w?.close(); window.alert(error?.message ?? 'Could not open the file'); return; }
  if (w) w.location.href = data.signedUrl; else window.location.href = data.signedUrl;
}

export default function MyEmploymentPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['my-employment'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('my_employment');
      if (error) throw error;
      return (data ?? null) as Mine | null;
    },
  });
  const today = todayStr();

  if (isLoading) return <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-20 rounded-lg" />)}</div>;
  if (!data) return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader icon={Briefcase} title="My contract & pay" />
      <EmptyState icon={Briefcase} title="You're not on the staff list yet" body="Once the MD or Finance adds you with the email you use here, your contract and pay show on this page." />
    </div>
  );

  const e = data.employee;
  const payments = data.payments.map((x) => ({ ...x, amount: Number(x.amount) }));
  const changes = data.changes ?? [];
  const setup = !!e.pay_setup_at;
  const months = setup ? salaryMonths(e, payments, data.pay_day_default, today, changes) : [];
  const sum = paySummary(months, today);
  const payDay = e.pay_day ?? data.pay_day_default;
  const rule = payRule(payDay, e.pay_lag ?? 0);
  const contract = data.contracts.find((c) => c.status !== 'replaced') ?? null;
  const probation = e.employment_type === 'probation';
  const probationLeft = probation && e.probation_end ? Math.ceil((new Date(`${e.probation_end}T00:00:00`).getTime() - new Date(`${today}T00:00:00`).getTime()) / 86400000) : null;

  return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader icon={Briefcase} title={e.full_name}
        subtitle={`${e.position ?? ''}${e.title && e.title !== e.position ? ` · “${e.title}” on the website` : ''}`}
        labels={probation ? <Label tone="attention">On probation</Label> : <Label tone="success" icon={BadgeCheck}>Full-time</Label>} />

      {(!e.national_id || !e.phone || !e.address) && <MyDetails e={e} />}
      {contract && contract.status === 'issued' && <SignContract contract={contract} employeeId={e.id} />}

      <StatGrid cols={4}>
        <StatCard icon={Wallet} label="Net salary" value={rwf(Number(e.monthly_salary))} sub={setup ? `a month, paid ${rule}` : 'a month'} />
        <StatCard icon={CalendarClock} label={sum.next?.state === 'late' ? 'Next salary (late)' : 'Next pay day'} value={sum.next ? dmy(sum.next.payDate) : '—'} sub={sum.next ? `${rwf(sum.next.due - sum.next.paid)} for ${monthName(sum.next.period)}` : setup ? 'Nothing coming yet' : 'Being set up by Finance'} tone={sum.next?.state === 'late' ? 'danger' : undefined} />
        <StatCard label={`Paid to you in ${today.slice(0, 4)}`} value={rwf(sum.paidThisYear)} sub={sum.paidExtra ? `incl. ${rwf(sum.paidExtra)} incentives/other` : 'Salary'} tone="success" />
        <StatCard label="Still to be paid" value={rwf(sum.owed)} sub={sum.owed ? `${sum.late.length} ${sum.late.length === 1 ? 'month' : 'months'} past the pay day` : 'You are paid up to date'} tone={sum.owed ? 'danger' : 'success'} />
      </StatGrid>

      <div className="grid lg:grid-cols-2 gap-4">
        <Box title="My job" icon={Briefcase}>
          <dl className="space-y-2 text-body">
            {([
              ['Position', e.position],
              ['Title on the website', e.title],
              ['Started', e.start_date && dmy(e.start_date)],
              ['Type', probation ? `Probation until ${e.probation_end ? dmy(e.probation_end) : '—'}${probationLeft !== null && probationLeft >= 0 ? ` (${probationLeft} days left)` : ''}` : `${EMPLOYMENT_LABEL.full_time}, no end date`],
              ['Net salary', `${rwf(Number(e.monthly_salary))} a month${setup ? `, paid ${rule}` : ''}${e.payment_method ? ` by ${e.payment_method}` : ''}`],
              ['Incentives', Number(e.incentives) ? `Up to ${rwf(Number(e.incentives))} a month${e.incentives_note ? `, ${e.incentives_note}` : ''}` : null],
            ] as [string, string | null][]).filter(([, v]) => v).map(([l, v]) => (
              <div key={l} className="flex gap-3"><dt className="w-40 shrink-0 text-fg-muted">{l}</dt><dd>{v}</dd></div>
            ))}
          </dl>
          <div className="mt-3 rounded-lg bg-inset px-3 py-2 text-caption text-fg-muted flex gap-2">
            <HeartPulse size={15} className="shrink-0 text-fg-subtle mt-0.5" />
            <span>Your salary is what you receive: Kivu Ride pays your income tax (PAYE) and RSSB on top. {probation ? 'Medical insurance starts once you are confirmed full-time.' : 'Kivu Ride also provides your medical insurance.'}</span>
          </div>
        </Box>

        <Box title="My contract" icon={FileSignature}>
          {!contract ? <p className="text-body text-fg-muted">Your contract hasn't been issued yet. You'll be told when it's ready.</p> : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-medium">{contract.number}</p>
                <span className="text-caption text-fg-muted">issued {dmy(contract.issued_on)}</span>
                <Label tone={CONTRACT_STATUS[contract.status].tone}>{contract.status === 'issued' ? 'Waiting for your signature' : contract.status === 'signed' ? 'Signed, being checked' : 'Signed and confirmed'}</Label>
              </div>
              <div className="flex flex-wrap gap-2">
                <button className="btn-secondary" onClick={() => openFile(contract.issued_file)}><Download size={14} /> Download the contract</button>
                {contract.signed_file && <button className="btn-secondary" onClick={() => openFile(contract.signed_file!)}><FileSignature size={14} /> My signed copy</button>}
              </div>
              {contract.status === 'signed' && <p className="text-caption text-fg-muted">Thanks: the MD or Finance will check your signed copy.</p>}
              {contract.status === 'confirmed' && <p className="text-caption text-success flex items-center gap-1"><CheckCircle2 size={13} /> Kivu Ride has your signed contract.</p>}
            </div>
          )}
        </Box>
      </div>

      <Box title="My pay, month by month" icon={Wallet} padded={false}>
        {months.length === 0 ? <EmptyState title={setup ? 'Nothing yet' : 'Finance is setting up your pay'} body={setup ? undefined : 'Your months will show here once the months already paid are recorded.'} /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-body">
              <thead><tr className="text-micro uppercase tracking-wide text-fg-subtle border-b border-line">
                <th className="px-4 py-2 text-left font-semibold">Month</th><th className="px-2 py-2 text-left font-semibold hidden sm:table-cell">Pay day</th>
                <th className="px-2 py-2 text-right font-semibold">Salary</th><th className="px-2 py-2 text-right font-semibold">Paid</th><th className="px-4 py-2 text-left font-semibold">State</th>
              </tr></thead>
              <tbody>
                {months.map((m) => (
                  <tr key={m.period} className="border-b border-line last:border-0">
                    <td className="px-4 py-2 font-medium">{monthName(m.period)}</td>
                    <td className="px-2 py-2 hidden sm:table-cell text-fg-muted">{dmy(m.payDate)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{rwf(m.due)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{rwf(m.paid)}{m.extra > 0 && <p className="text-caption text-fg-muted">+ {rwf(m.extra)} other</p>}</td>
                    <td className="px-4 py-2"><Label tone={STATE[m.state].tone}>{STATE[m.state].label}</Label></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {payments.length > 0 && (
          <div className="border-t border-line px-4 py-3">
            <p className="text-caption font-semibold text-fg-muted mb-1">Payments</p>
            {payments.map((x) => (
              <p key={x.id} className="flex gap-3 text-body py-0.5"><span className="w-36 text-fg-muted">{dmy(x.paid_on)}</span><span className="flex-1">{PAY_KIND[x.kind]} · {monthName(x.period)}{x.method ? <span className="text-fg-muted"> · {x.method}</span> : ''}</span><span className="tabular-nums font-medium">{rwf(x.amount)}</span></p>
            ))}
          </div>
        )}
      </Box>

      {changes.length > 0 && (
        <Box title="My history" icon={History}>
          <div className="space-y-2">
            {changes.map((c) => (
              <div key={c.id} className="text-body">
                <p><b>{CHANGE_KIND[c.kind]}</b> <span className="text-fg-muted">from {dmy(c.effective_from)}</span></p>
                <p className="text-caption text-fg-muted">
                  {c.before.position !== c.after.position ? `${c.before.position ?? '—'} → ${c.after.position} · ` : ''}
                  {Number(c.before.monthly_salary) !== Number(c.after.monthly_salary) ? `net salary ${rwf(Number(c.before.monthly_salary))} → ${rwf(Number(c.after.monthly_salary))}` : ''}
                  {c.before.employment_type !== c.after.employment_type ? ` · ${EMPLOYMENT_LABEL[c.after.employment_type]}` : ''}
                </p>
              </div>
            ))}
          </div>
        </Box>
      )}
    </div>
  );
}

/** Asks the employee for their own ID, phone and address, which the contract needs. */
function MyDetails({ e }: { e: Mine['employee'] }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ national_id: e.national_id ?? '', phone: e.phone ?? '', address: e.address ?? '' });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ok = v.national_id.trim() && v.phone.trim() && v.address.trim();
  const save = async () => {
    setSaving(true); setErr(null);
    const { error } = await supabase.rpc('update_my_employment_details', { p: v });
    setSaving(false);
    if (error) { setErr(error.message); return; }
    qc.invalidateQueries({ queryKey: ['my-employment'] });
  };
  return (
    <div className="rounded-card border border-attention/40 bg-attention/5 px-4 py-3 space-y-3">
      <p className="text-body font-medium">Complete your details for your contract</p>
      <div className="grid sm:grid-cols-3 gap-3">
        <label className="block"><span className="text-caption text-fg-muted">National ID <span className="text-danger">*</span></span><input className="input mt-1" value={v.national_id} onChange={(x) => setV({ ...v, national_id: x.target.value })} placeholder="1 1990 8 0012345 6 78" /></label>
        <label className="block"><span className="text-caption text-fg-muted">Phone <span className="text-danger">*</span></span><input className="input mt-1" value={v.phone} onChange={(x) => setV({ ...v, phone: x.target.value })} /></label>
        <label className="block"><span className="text-caption text-fg-muted">Address <span className="text-danger">*</span></span><input className="input mt-1" value={v.address} onChange={(x) => setV({ ...v, address: x.target.value })} placeholder="District, sector, cell" /></label>
      </div>
      {err && <p className="text-caption text-danger">{err}</p>}
      <div className="flex justify-end"><button className="btn-primary" disabled={!ok || saving} onClick={save}>{saving ? 'Saving…' : 'Save my details'}</button></div>
    </div>
  );
}

/** The banner asking the employee to download, sign and upload. */
function SignContract({ contract, employeeId }: { contract: StaffContract; employeeId: string }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const upload = async (file: File) => {
    setErr(null);
    if (file.size > 10 * 1024 * 1024) { setErr('The file is over 10 MB. Scan it smaller, or as a PDF.'); return; }
    const ext = file.type === 'application/pdf' ? 'pdf' : file.type === 'image/png' ? 'png' : file.type === 'image/jpeg' ? 'jpg' : null;
    if (!ext) { setErr('Upload a PDF, or a photo (JPG or PNG) of the signed pages.'); return; }
    setBusy(true);
    const path = `${employeeId}/signed-${contract.number}-${Date.now()}.${ext}`;
    const up = await supabase.storage.from('staff-contracts').upload(path, file, { contentType: file.type });
    if (up.error) { setBusy(false); setErr(up.error.message); return; }
    const { error } = await supabase.rpc('submit_signed_staff_contract', { p_contract: contract.id, p_file: path });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    qc.invalidateQueries({ queryKey: ['my-employment'] });
  };

  return (
    <div className="rounded-card border border-attention/40 bg-attention/5 px-4 py-3 space-y-2">
      <p className="text-body font-medium flex items-center gap-2"><FileSignature size={16} className="text-attention" /> Your employment contract is ready to sign</p>
      <ol className="text-body text-fg-muted list-decimal pl-5 space-y-0.5">
        <li>Download it. It is already signed and stamped by Kivu Ride.</li>
        <li>Print it, initial every page and sign in the box marked “The Employee”.</li>
        <li>Scan it (or take clear photos) and upload it here.</li>
      </ol>
      <div className="flex flex-wrap gap-2">
        <button className="btn-secondary" onClick={() => openFile(contract.issued_file)}><Download size={14} /> Download</button>
        <button className="btn-primary" disabled={busy} onClick={() => input.current?.click()}><Upload size={14} /> {busy ? 'Uploading…' : 'Upload the signed contract'}</button>
        <input ref={input} type="file" accept="application/pdf,image/jpeg,image/png" className="hidden" onChange={(ev) => { const f = ev.target.files?.[0]; ev.target.value = ''; if (f) upload(f); }} />
      </div>
      {err && <p className="text-caption text-danger">{err}</p>}
    </div>
  );
}
