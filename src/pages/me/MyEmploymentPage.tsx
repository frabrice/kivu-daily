import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, BadgeCheck, Briefcase, CalendarClock, Check, CheckCircle2, Download, FileSignature, HeartPulse, History, Pencil, Send, Upload, Wallet } from 'lucide-react';
import DateInput from '../../components/DateInput';
import { benefitName, benefitsOf, payFromNet } from '../../lib/rwPayroll';
import { supabase } from '../../lib/supabase';
import { todayStr } from '../../lib/utils';
import { Box, EmptyState, Label, PageHeader, rwf, StatCard, StatGrid } from '../../ui/kit';
import { CHANGE_KIND, CONTRACT_STATUS, EMPLOYMENT_LABEL, EmploymentType, monthName, ownDetailGaps, OwnDetails, PAY_KIND, payAccountOf, payRule, paySummary, SalaryMonth, SalaryPayment, salaryMonths, StaffChange, StaffContract } from '../../lib/staff';

// My contract & pay: an employee's own job, contract and salary. They
// download the contract Kivu Ride issued (already signed and stamped),
// sign it and upload it back; they see what they have been paid and when
// the next salary comes. Read through my_employment(): nobody sees anyone
// else's.

interface Mine {
  employee: {
    id: string; full_name: string; position: string | null; title: string | null; email: string | null; phone: string | null;
    national_id: string | null; address: string | null;
    id_type: 'national_id' | 'passport'; date_of_birth: string | null; nationality: string | null;
    next_of_kin_name: string | null; next_of_kin_relationship: string | null; next_of_kin_phone: string | null;
    pay_to: 'bank' | 'momo' | null; bank_name: string | null; bank_account_name: string | null; bank_account_number: string | null;
    momo_number: string | null; momo_name: string | null; rssb_number: string | null; stated_start_date: string | null; details_sent_at: string | null;
    id_copy_file: string | null; id_copy_back_file: string | null;
    benefits?: unknown;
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

function useMyEmployment() {
  return useQuery({
    queryKey: ['my-employment'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('my_employment');
      if (error) throw error;
      return (data ?? null) as Mine | null;
    },
  });
}

/** On Home: what is left to do for their contract, until it is signed. */
export function ContractNudge() {
  const { data } = useMyEmployment();
  if (!data) return null;
  const contract = data.contracts.find((c) => c.status !== 'replaced') ?? null;
  const sent = !!data.employee.details_sent_at;
  const msg = contract?.status === 'issued' ? { t: 'Your employment contract is ready to sign', b: 'Download it, sign it and upload the signed copy.', go: 'Sign my contract' }
    : !contract && !sent ? { t: 'Get your employment contract', b: 'Fill in your details (ID, date of birth, address, next of kin, salary account, start date) so your contract can be made.', go: 'Get my contract' }
    : null;
  if (!msg) return null;
  return (
    <Link to="/me/employment" className="flex flex-wrap items-center gap-3 rounded-card border border-attention/40 bg-attention/5 px-4 py-3 mb-4 hover:bg-attention/10">
      <FileSignature size={18} className="text-attention shrink-0" />
      <span className="flex-1 min-w-[12rem]"><span className="block text-body font-medium">{msg.t}</span><span className="block text-caption text-fg-muted">{msg.b}</span></span>
      <span className="btn-primary h-8">{msg.go} <ArrowRight size={14} /></span>
    </Link>
  );
}

export default function MyEmploymentPage() {
  const { data, isLoading } = useMyEmployment();
  const [editing, setEditing] = useState(false);
  const today = todayStr();

  if (isLoading) return <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-20 rounded-lg" />)}</div>;
  if (!data) return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader icon={Briefcase} title="My contract & pay" />
      <EmptyState icon={Briefcase} title="You're not on the staff list yet" body="Once Administration or Finance adds you with the email you use here, your contract and pay show on this page." />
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
  const hasTerms = Number(e.monthly_salary) > 0;
  const showForm = !contract && (!e.details_sent_at || editing);
  const probationLeft = probation && e.probation_end ? Math.ceil((new Date(`${e.probation_end}T00:00:00`).getTime() - new Date(`${today}T00:00:00`).getTime()) / 86400000) : null;

  return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader icon={Briefcase} title={e.full_name}
        subtitle={`${e.position ?? ''}${e.title && e.title !== e.position ? ` · “${e.title}” on the website` : ''}`}
        labels={hasTerms ? (probation ? <Label tone="attention">On probation</Label> : <Label tone="success" icon={BadgeCheck}>Full-time</Label>) : undefined}
        actions={!contract && !showForm ? <button className="btn-secondary" onClick={() => setEditing(true)}><Pencil size={14} /> Edit my details</button> : undefined} />

      {!contract && <ContractSteps sent={!!e.details_sent_at} />}
      {showForm && <MyContractDetails e={e} onDone={() => setEditing(false)} />}
      {contract && contract.status === 'issued' && <SignContract contract={contract} employeeId={e.id} />}

      {hasTerms && <StatGrid cols={4}>
        <StatCard icon={Wallet} label="Net salary" value={rwf(Number(e.monthly_salary))} sub={setup ? `a month, paid ${rule}` : 'a month'} />
        <StatCard icon={CalendarClock} label={sum.next?.state === 'late' ? 'Next salary (late)' : 'Next pay day'} value={sum.next ? dmy(sum.next.payDate) : '—'} sub={sum.next ? `${rwf(sum.next.due - sum.next.paid)} for ${monthName(sum.next.period)}` : setup ? 'Nothing coming yet' : 'Being set up by Finance'} tone={sum.next?.state === 'late' ? 'danger' : undefined} />
        <StatCard label={`Paid to you in ${today.slice(0, 4)}`} value={rwf(sum.paidThisYear)} sub={sum.paidExtra ? `incl. ${rwf(sum.paidExtra)} incentives/other` : 'Salary'} tone="success" />
        <StatCard label="Still to be paid" value={rwf(sum.owed)} sub={sum.owed ? `${sum.late.length} ${sum.late.length === 1 ? 'month' : 'months'} past the pay day` : 'You are paid up to date'} tone={sum.owed ? 'danger' : 'success'} />
      </StatGrid>}

      <div className="grid lg:grid-cols-2 gap-4">
        <Box title="My job" icon={Briefcase}>
          <dl className="space-y-2 text-body">
            {([
              ['Position', e.position],
              ['Title on the website', e.title],
              ['Started', e.start_date && dmy(e.start_date)],
              ['Type', !hasTerms ? null : probation ? `Probation until ${e.probation_end ? dmy(e.probation_end) : '—'}${probationLeft !== null && probationLeft >= 0 ? ` (${probationLeft} days left)` : ''}` : `${EMPLOYMENT_LABEL.full_time}, no end date`],
              ['Net salary', hasTerms ? `${rwf(Number(e.monthly_salary))} a month${setup ? `, paid ${rule}` : ''}${payAccountOf(e) ?? e.payment_method ? ` by ${payAccountOf(e) ?? e.payment_method}` : ''}` : 'Being set by Administration'],
              ['Gross salary', hasTerms ? `${rwf(payFromNet(Number(e.monthly_salary), benefitsOf(e.benefits)).gross)} a month, before the PAYE, RSSB and CBHI Kivu Ride pays for you` : null],
              ['Benefits', benefitsOf(e.benefits).length ? benefitsOf(e.benefits).map((b) => `${benefitName(b)} (${rwf(b.amount)} a ${b.per})`).join(' · ') : null],
              ['Performance bonus', Number(e.incentives) ? `Up to ${rwf(Number(e.incentives))} a month${e.incentives_note ? `, ${e.incentives_note}` : ''}` : null],
            ] as [string, string | null][]).filter(([, v]) => v).map(([l, v]) => (
              <div key={l} className="flex gap-3"><dt className="w-40 shrink-0 text-fg-muted">{l}</dt><dd>{v}</dd></div>
            ))}
          </dl>
          <div className="mt-3 rounded-lg bg-inset px-3 py-2 text-caption text-fg-muted flex gap-2">
            <HeartPulse size={15} className="shrink-0 text-fg-subtle mt-0.5" />
            <span>Your salary is what you receive: Kivu Ride pays your income tax (PAYE), RSSB and CBHI on top.{benefitsOf(e.benefits).some((b) => b.kind === 'medical') ? ' Kivu Ride also pays your medical insurance.' : ''}</span>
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
              {contract.status === 'signed' && <p className="text-caption text-fg-muted">Thanks: Administration or Finance will check your signed copy.</p>}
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

/** Where they are on the way to a signed contract. */
function ContractSteps({ sent }: { sent: boolean }) {
  const steps = [
    { t: 'Your details', b: sent ? 'Sent, thank you' : 'Fill them in below', state: sent ? 'done' : 'now' },
    { t: 'Job and pay', b: 'Administration adds your position, salary and dates', state: sent ? 'now' : 'next' },
    { t: 'Sign', b: 'Download, sign and upload your contract', state: 'next' },
  ];
  return (
    <div className="rounded-card border border-line bg-surface p-4">
      <p className="text-body font-semibold mb-3 flex items-center gap-2"><FileSignature size={16} className="text-accent" /> Get my contract</p>
      <ol className="grid sm:grid-cols-3 gap-3">
        {steps.map((x, i) => (
          <li key={x.t} className={`flex gap-2.5 rounded-lg px-3 py-2 ${x.state === 'now' ? 'bg-accent/10 border border-accent/30' : 'bg-inset'}`}>
            <span className={`grid place-items-center size-6 shrink-0 rounded-full text-caption font-semibold ${x.state === 'done' ? 'bg-success text-white' : x.state === 'now' ? 'bg-accent text-white' : 'bg-line text-fg-muted'}`}>{x.state === 'done' ? <Check size={13} /> : i + 1}</span>
            <span><span className="block text-body font-medium">{x.t}</span><span className="block text-caption text-fg-muted">{x.b}</span></span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Everything the contract needs from the employee themself. */
function MyContractDetails({ e, onDone }: { e: Mine['employee']; onDone: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState({
    full_name: e.full_name ?? '', id_type: e.id_type ?? 'national_id', national_id: e.national_id ?? '', date_of_birth: e.date_of_birth ?? '', nationality: e.nationality ?? 'Rwandan',
    phone: e.phone ?? '', address: e.address ?? '',
    next_of_kin_name: e.next_of_kin_name ?? '', next_of_kin_relationship: e.next_of_kin_relationship ?? '', next_of_kin_phone: e.next_of_kin_phone ?? '',
    pay_to: (e.pay_to ?? '') as '' | 'bank' | 'momo', bank_name: e.bank_name ?? '', bank_account_name: e.bank_account_name ?? '', bank_account_number: e.bank_account_number ?? '',
    momo_number: e.momo_number ?? '', momo_name: e.momo_name ?? '', rssb_number: e.rssb_number ?? '', stated_start_date: e.stated_start_date ?? e.start_date ?? '',
    id_copy_file: e.id_copy_file ?? '', id_copy_back_file: e.id_copy_back_file ?? '',
  });
  const [saving, setSaving] = useState<'draft' | 'send' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const set = (k: keyof typeof v) => (x: string) => { setV((o) => ({ ...o, [k]: x })); setSaved(false); };
  const trimmed: OwnDetails = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' ? x.trim() || null : x])) as OwnDetails;
  const gaps = ownDetailGaps(trimmed);

  const save = async (send: boolean) => {
    setSaving(send ? 'send' : 'draft'); setErr(null);
    const { error } = await supabase.rpc('update_my_employment_details', { p: { ...v, send } });
    setSaving(null);
    if (error) { setErr(error.message); return; }
    qc.invalidateQueries({ queryKey: ['my-employment'] });
    if (send) onDone(); else setSaved(true);
  };

  const field = (l: string, k: keyof typeof v, props: Record<string, unknown> = {}, req = true, hint?: string) => (
    <label className="block"><span className="text-caption text-fg-muted">{l}{req && <span className="text-danger"> *</span>}</span>
      <input className="input mt-1" value={v[k]} onChange={(x) => set(k)(x.target.value)} {...props} />
      {hint && <span className="text-micro text-fg-subtle">{hint}</span>}</label>
  );
  const section = (t: string, children: React.ReactNode, sub?: string) => (
    <section className="space-y-2">
      <p className="text-caption font-semibold uppercase tracking-wide text-fg-subtle">{t}</p>
      {sub && <p className="text-caption text-fg-muted -mt-1">{sub}</p>}
      {children}
    </section>
  );
  const choice = <T extends string>(value: T, opts: [T, string][], on: (x: T) => void) => (
    <div className="mt-1 flex gap-1.5">
      {opts.map(([k, l]) => <button key={k} type="button" onClick={() => on(k)} className={`flex-1 h-9 rounded-lg border text-sm font-medium ${value === k ? 'border-accent bg-accent/10 text-fg' : 'border-line text-fg-muted hover:bg-hover'}`}>{l}</button>)}
    </div>
  );

  return (
    <Box title="My details for my contract" icon={Pencil}>
      <div className="space-y-5">
        <p className="text-body text-fg-muted">These go on your employment contract and in your staff file. Only you, Administration and Finance see them.</p>
        {section('About me', (
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">{field('Full name, as on your ID', 'full_name')}</div>
            <div><span className="text-caption text-fg-muted">ID document <span className="text-danger">*</span></span>{choice(v.id_type, [['national_id', 'National ID'], ['passport', 'Passport']], (x) => set('id_type')(x))}</div>
            {field(v.id_type === 'passport' ? 'Passport number' : 'National ID number', 'national_id', { placeholder: v.id_type === 'passport' ? '' : '1 1990 8 0012345 6 78' })}
            <label className="block"><span className="text-caption text-fg-muted">Date of birth <span className="text-danger">*</span></span><DateInput value={v.date_of_birth} onChange={set('date_of_birth')} /></label>
            {field('Nationality', 'nationality')}
            <div className="sm:col-span-2 grid sm:grid-cols-2 gap-3">
              <IdCopy label={`A photo or scan of your ${v.id_type === 'passport' ? 'passport' : 'ID'} (front)`} side="front" employeeId={e.id} file={v.id_copy_file} onFile={set('id_copy_file')} required />
              {v.id_type !== 'passport' && <IdCopy label="The back of your ID" side="back" employeeId={e.id} file={v.id_copy_back_file} onFile={set('id_copy_back_file')} />}
            </div>
            {field('Phone', 'phone', { inputMode: 'tel', placeholder: '07…' })}
            {field('Where you live', 'address', { placeholder: 'District, sector, cell, village' })}
          </div>
        ))}
        {section('Next of kin', (
          <div className="grid sm:grid-cols-3 gap-3">
            {field('Full name', 'next_of_kin_name')}
            {field('Relationship', 'next_of_kin_relationship', { placeholder: 'e.g. Mother, Brother, Wife' })}
            {field('Phone', 'next_of_kin_phone', { inputMode: 'tel' })}
          </div>
        ), 'Who we call if something happens to you and we can’t reach you.')}
        {section('Where your salary goes', (
          <div className="space-y-3">
            <div className="max-w-sm">{choice(v.pay_to, [['bank', 'Bank account'], ['momo', 'Mobile Money']], (x) => set('pay_to')(x))}</div>
            {v.pay_to === 'bank' && <div className="grid sm:grid-cols-3 gap-3">{field('Bank', 'bank_name', { placeholder: 'e.g. Bank of Kigali' })}{field('Account number', 'bank_account_number')}{field('Name on the account', 'bank_account_name')}</div>}
            {v.pay_to === 'momo' && <div className="grid sm:grid-cols-2 gap-3">{field('Mobile Money number', 'momo_number', { inputMode: 'tel' })}{field('Name on the number', 'momo_name')}</div>}
          </div>
        ))}
        {section('My job', (
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block"><span className="text-caption text-fg-muted">The day I started at Kivu Ride <span className="text-danger">*</span></span><DateInput value={v.stated_start_date} onChange={set('stated_start_date')} /><span className="text-micro text-fg-subtle">Administration confirms it on your contract.</span></label>
            {field('RSSB number', 'rssb_number', {}, false, 'If you already have one')}
          </div>
        ))}
        {payAccountOf(trimmed) && <p className="text-caption text-fg-muted">Your contract will say your salary is paid by {payAccountOf(trimmed)}.</p>}
        {err && <p className="text-caption text-danger">{err}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
          {gaps.length > 0 && <p className="mr-auto text-caption text-fg-muted">Still to fill in: {gaps.join(', ')}.</p>}
          {saved && <span className="text-caption text-success flex items-center gap-1"><Check size={13} /> Saved</span>}
          <button className="btn-secondary" disabled={!!saving} onClick={() => save(false)}>{saving === 'draft' ? 'Saving…' : 'Save for later'}</button>
          <button className="btn-primary" disabled={!!saving || gaps.length > 0} onClick={() => save(true)}><Send size={14} /> {saving === 'send' ? 'Sending…' : e.details_sent_at ? 'Send my updated details' : 'Send my details'}</button>
        </div>
      </div>
    </Box>
  );
}

/** Uploads a photo or scan of the ID to their own folder (kept for the records). */
function IdCopy({ label, side, employeeId, file, onFile, required }: { label: string; side: 'front' | 'back'; employeeId: string; file: string; onFile: (path: string) => void; required?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const upload = async (f: File) => {
    setErr(null);
    if (f.size > 10 * 1024 * 1024) { setErr('The file is over 10 MB. Take the photo again, or scan it smaller.'); return; }
    const ext = f.type === 'application/pdf' ? 'pdf' : f.type === 'image/png' ? 'png' : f.type === 'image/jpeg' ? 'jpg' : null;
    if (!ext) { setErr('Upload a photo (JPG or PNG) or a PDF.'); return; }
    setBusy(true);
    const path = `${employeeId}/id-${side}-${Date.now()}.${ext}`;
    const up = await supabase.storage.from('staff-contracts').upload(path, f, { contentType: f.type });
    setBusy(false);
    if (up.error) { setErr(up.error.message); return; }
    onFile(path);
  };
  return (
    <div>
      <span className="text-caption text-fg-muted">{label}{required && <span className="text-danger"> *</span>}</span>
      <div className={`mt-1 flex items-center gap-2 rounded-lg border px-3 h-10 ${file ? 'border-success/40 bg-success/5' : 'border-dashed border-line'}`}>
        {file ? <><CheckCircle2 size={15} className="text-success" /><span className="flex-1 text-body">Added</span><button type="button" className="text-caption text-accent hover:underline" onClick={() => openFile(file)}>View</button></>
          : <span className="flex-1 text-caption text-fg-subtle">Photo or PDF, up to 10 MB</span>}
        <button type="button" className="btn-secondary h-7 text-caption" disabled={busy} onClick={() => input.current?.click()}><Upload size={13} /> {busy ? 'Uploading…' : file ? 'Replace' : 'Add'}</button>
        <input ref={input} type="file" accept="image/jpeg,image/png,application/pdf" capture="environment" className="hidden" onChange={(ev) => { const x = ev.target.files?.[0]; ev.target.value = ''; if (x) upload(x); }} />
      </div>
      {err && <p className="text-caption text-danger mt-1">{err}</p>}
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
