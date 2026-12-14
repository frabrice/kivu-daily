import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { BellRing, Check, CheckCircle2, Clock, Download, Eye, FileSignature, Pencil, Send, ShieldCheck, UserRound } from 'lucide-react';
import { supabase, PayrollEmployee } from '../../lib/supabase';
import { todayStr } from '../../lib/utils';
import { Box, EmptyState, Label, rwf, StatCard, StatGrid } from '../../ui/kit';
import Modal from '../../components/Modal';
import DateInput from '../../components/DateInput';
import { ageOn, CONTRACT_STATUS, EMPLOYMENT_LABEL, EmploymentType, ownDetailGaps, payAccountOf, StaffContract } from '../../lib/staff';
import { benefitsOf, payFromNet, type Benefit } from '../../lib/rwPayroll';
import { BenefitsEditor, PayCard } from '../../components/finance/StaffPayParts';
import { ContractStage, contractStage, issueContract, openStaffFile, outOfDate, previewContract, termsGaps } from '../../lib/staffContractIssue';

// Finance → Staff & contracts → Contracts: everyone with a Kivu Daily
// account, on the way to a signed employment contract. They fill in their
// own details on My contract & pay; the MD clicks a person to set the job
// and pay, previews and issues - one by one or all the ready ones at once.

type BoardRow = { p: PayrollEmployee; contract: StaffContract | null };

const STAGE: Record<ContractStage, { label: string; tone: 'neutral' | 'attention' | 'info' | 'success' | 'accent' }> = {
  waiting: { label: 'Waiting for their details', tone: 'neutral' },
  needs_you: { label: 'Needs your terms', tone: 'attention' },
  ready: { label: 'Ready to issue', tone: 'accent' },
  issued: { label: 'Issued, waiting for signature', tone: 'info' },
  signed: { label: 'Signed copy to check', tone: 'attention' },
  confirmed: { label: 'Signed and confirmed', tone: 'success' },
};
const dmy = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export default function ContractsBoard({ rows, sharedDay, openId, onOpen }: {
  rows: BoardRow[]; sharedDay: number; openId: string | null; onOpen: (id: string | null) => void;
}) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // The MD is listed too (14 Dec 2026: to test the process with his own contract).
  const people = rows
    .map((r) => ({ ...r, stage: contractStage(r.p, r.contract, sharedDay), stale: outOfDate(r.p, r.contract, sharedDay) }));
  const count = (s: ContractStage[]) => people.filter((r) => s.includes(r.stage)).length;
  const ready = people.filter((r) => r.stage === 'ready');
  const notSent = people.filter((r) => !r.p.details_sent_at && r.p.linked_profile_id && r.stage === 'waiting');
  const selected = openId ? people.find((r) => r.p.id === openId) ?? null : null;

  const ask = async () => {
    if (!window.confirm(`Send a notification to ${notSent.length} ${notSent.length === 1 ? 'person' : 'people'} asking them to fill in their details for their contract?`)) return;
    setBusy('ask'); setNote(null);
    const { data, error } = await supabase.rpc('request_staff_details', { p_employees: null });
    setBusy(null);
    setNote(error ? error.message : `Asked ${data} ${data === 1 ? 'person' : 'people'}. They see it in their notifications and on their Home page.`);
  };
  const issueAll = async () => {
    if (!window.confirm(`Issue ${ready.length} contract${ready.length === 1 ? '' : 's'} now, with your signature and stamp? Each person is told it's ready to sign.`)) return;
    setBusy('all'); setNote(null);
    const done: string[] = []; const failed: string[] = [];
    for (const r of ready) {
      try { await issueContract(r.p, sharedDay); done.push(r.p.full_name); } catch (e) { failed.push(`${r.p.full_name} (${(e as Error).message})`); }
    }
    setBusy(null);
    qc.invalidateQueries({ queryKey: ['staff-pay'] });
    setNote(`Issued ${done.length}${failed.length ? `. Not issued: ${failed.join('; ')}` : '.'}`);
  };

  return (
    <div className="space-y-4">
      <StatGrid cols={4}>
        <StatCard label="Details sent" value={`${people.filter((r) => r.p.details_sent_at).length} of ${people.length}`} sub={notSent.length ? `${notSent.length} haven't sent theirs yet` : 'Everyone has sent theirs'} tone={notSent.length ? undefined : 'success'} />
        <StatCard label="Needs your terms" value={String(count(['needs_you']))} sub="Their details are in: add job and pay" tone={count(['needs_you']) ? 'attention' : undefined} />
        <StatCard label="Ready to issue" value={String(ready.length)} sub="Everything filled in" tone={ready.length ? 'attention' : undefined} />
        <StatCard label="Contracts signed" value={`${count(['confirmed'])} of ${people.length}`} sub={`${count(['issued'])} waiting for a signature · ${count(['signed'])} to check`} tone={count(['confirmed']) === people.length && people.length ? 'success' : undefined} />
      </StatGrid>

      <Box padded={false} title={<span>Employment contracts <span className="text-fg-subtle font-normal">{people.length}</span></span>}
        right={<div className="flex flex-wrap gap-2">
          {notSent.length > 0 && <button className="btn-secondary h-8" disabled={!!busy} onClick={ask}><BellRing size={14} /> {busy === 'ask' ? 'Asking…' : `Ask for their details (${notSent.length})`}</button>}
          <button className="btn-primary h-8" disabled={!!busy || !ready.length} onClick={issueAll}><Send size={14} /> {busy === 'all' ? 'Issuing…' : `Issue all ready (${ready.length})`}</button>
        </div>}>
        {note && <p className="mx-4 mt-3 rounded-lg bg-inset px-3 py-2 text-body">{note}</p>}
        {people.length === 0 ? <EmptyState icon={FileSignature} title="Nobody on the staff list" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-body">
              <thead>
                <tr className="text-micro uppercase tracking-wide text-fg-subtle border-b border-line">
                  <th className="pl-4 pr-2 py-2 text-left font-semibold w-8">#</th>
                  <th className="px-2 py-2 text-left font-semibold">Person</th>
                  <th className="px-2 py-2 text-left font-semibold">Their details</th>
                  <th className="px-2 py-2 text-left font-semibold">Type · start</th>
                  <th className="px-2 py-2 text-right font-semibold">Net salary</th>
                  <th className="px-2 py-2 text-right font-semibold hidden lg:table-cell">Gross · cost</th>
                  <th className="px-2 py-2 text-right font-semibold hidden md:table-cell">Pay day</th>
                  <th className="px-4 py-2 text-left font-semibold">Contract</th>
                </tr>
              </thead>
              <tbody>
                {people.map(({ p, contract, stage, stale }, i) => {
                  const theirs = ownDetailGaps(p);
                  return (
                    <tr key={p.id} onClick={() => onOpen(p.id)} className="border-b border-line last:border-0 cursor-pointer hover:bg-hover/40 align-top">
                      <td className="pl-4 pr-2 py-2.5 text-fg-subtle tabular-nums">{i + 1}</td>
                      <td className="px-2 py-2.5">
                        <p className="font-medium">{p.full_name}</p>
                        <p className="text-caption text-fg-muted">{p.position ?? <span className="text-fg-subtle">No position yet</span>}{!p.linked_profile_id && <span className="text-fg-subtle"> · no login</span>}</p>
                      </td>
                      <td className="px-2 py-2.5">
                        {theirs.length === 0
                          ? <span className="inline-flex items-center gap-1 text-success text-caption font-medium"><CheckCircle2 size={13} /> {p.details_sent_at ? `Sent ${dmy(p.details_sent_at.slice(0, 10))}` : 'Complete'}</span>
                          : <span className="text-caption text-fg-muted"><Clock size={12} className="inline -mt-0.5 mr-1" />{theirs.length} missing</span>}
                      </td>
                      <td className="px-2 py-2.5">
                        {(p.employment_type ?? 'full_time') === 'probation'
                          ? <Label tone="attention">Probation{p.probation_end ? ` to ${dmy(p.probation_end)}` : ''}</Label>
                          : <Label tone="success">Full-time</Label>}
                        <p className="text-caption text-fg-muted mt-0.5">{p.start_date ? `From ${dmy(p.start_date)}` : p.stated_start_date ? <span className="text-attention">They say {dmy(p.stated_start_date)}</span> : 'No start date'}</p>
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums whitespace-nowrap">{Number(p.monthly_salary) > 0 ? rwf(Number(p.monthly_salary)) : <span className="text-fg-subtle">—</span>}
                        {p.employment_type === 'probation' && Number(p.salary_after_probation) > 0 && <p className="text-caption text-fg-muted">then {rwf(Number(p.salary_after_probation))}</p>}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums hidden lg:table-cell whitespace-nowrap">{Number(p.monthly_salary) > 0 ? (() => { const b = benefitsOf(p.benefits); const x = payFromNet(Number(p.monthly_salary), b); return <>{rwf(x.gross)}<p className="text-caption text-fg-muted">costs {rwf(x.cost)}{b.length ? ` · ${b.length} benefit${b.length === 1 ? '' : 's'}` : ''}</p></>; })() : <span className="text-fg-subtle">—</span>}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums hidden md:table-cell">{p.pay_day ?? sharedDay}</td>
                      <td className="px-4 py-2.5">
                        <Label tone={STAGE[stage].tone}>{STAGE[stage].label}</Label>
                        <p className="text-caption text-fg-muted mt-0.5">{stage === 'needs_you' ? `Add: ${termsGaps(p).join(', ')}` : stale ? `${contract!.number} is out of date: issue again` : contract && stage !== 'ready' ? contract.number : ''}</p>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Box>
      <p className="text-caption text-fg-muted">Everyone with a Kivu Daily account is listed: a new account joins the list on its own, and a switched-off account leaves it. Click a person to set their job and pay. Each contract carries your signature and the stamp; the person is told it's ready, signs it and uploads it.</p>

      {selected && <TermsModal row={selected} sharedDay={sharedDay} onClose={() => onOpen(null)} />}
    </div>
  );
}

// ------------------------------------------------------------ one person: their details, your terms

function TermsModal({ row, sharedDay, onClose }: { row: BoardRow & { stage: ContractStage; stale: boolean }; sharedDay: number; onClose: () => void }) {
  const qc = useQueryClient();
  const { p, contract } = row;
  const [f, setF] = useState({
    position: p.position ?? '', title: p.title ?? '', employment_type: (p.employment_type ?? 'full_time') as EmploymentType,
    start_date: p.start_date ?? p.stated_start_date ?? '', probation_end: p.probation_end ?? '',
    monthly_salary: Number(p.monthly_salary) > 0 ? String(Number(p.monthly_salary)) : '', salary_after_probation: Number(p.salary_after_probation) > 0 ? String(Number(p.salary_after_probation)) : '',
    incentives: Number(p.incentives) > 0 ? String(Number(p.incentives)) : '', incentives_note: p.incentives_note ?? '', pay_day: p.pay_day ? String(p.pay_day) : '',
  });
  const [benefits, setBenefitsRaw] = useState<Benefit[]>(() => benefitsOf(p.benefits));
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const setBenefits = (b: Benefit[]) => { setBenefitsRaw(b); setDone(null); };
  const set = (k: keyof typeof f) => (v: string) => { setF((x) => ({ ...x, [k]: v })); setDone(null); };
  const digits = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => set(k)(e.target.value.replace(/[^\d]/g, ''));

  const probation = f.employment_type === 'probation';
  const merged: PayrollEmployee = {
    ...p, position: f.position.trim() || null, title: f.title.trim() || null, employment_type: f.employment_type, start_date: f.start_date || null,
    probation_end: probation ? f.probation_end || null : null, monthly_salary: Number(f.monthly_salary) || 0,
    salary_after_probation: probation && f.salary_after_probation ? Number(f.salary_after_probation) : null,
    incentives: Number(f.incentives) || 0, incentives_note: f.incentives_note.trim() || null, pay_day: f.pay_day ? Number(f.pay_day) : null,
    benefits: benefitsOf(benefits),
  };
  const pay = payFromNet(merged.monthly_salary, benefitsOf(benefits));
  const otherUnnamed = benefits.some((b) => b.kind === 'other' && b.amount > 0 && !b.label?.trim());
  const yours = termsGaps(merged);
  const theirs = ownDetailGaps(merged);
  const payDayBad = !!f.pay_day && (Number(f.pay_day) < 1 || Number(f.pay_day) > 31);
  const changed = (['position', 'title', 'employment_type', 'start_date', 'probation_end', 'monthly_salary', 'salary_after_probation', 'incentives', 'incentives_note', 'pay_day'] as const)
    .some((k) => String(merged[k] ?? '') !== String(p[k] ?? '')) || JSON.stringify(benefitsOf(benefits)) !== JSON.stringify(benefitsOf(p.benefits));
  const willBeStale = contract ? outOfDate(merged, contract, sharedDay) : false;
  const canIssue = !yours.length && !theirs.length && !payDayBad && !otherUnnamed && (!contract || willBeStale || contract.status === 'replaced');

  const save = async () => {
    const { error } = await supabase.from('payroll_employees').update({
      position: merged.position, title: merged.title, employment_type: merged.employment_type, start_date: merged.start_date, probation_end: merged.probation_end,
      monthly_salary: merged.monthly_salary, salary_after_probation: merged.salary_after_probation, incentives: merged.incentives, incentives_note: merged.incentives_note,
      pay_day: merged.pay_day, benefits: merged.benefits, updated_at: new Date().toISOString(),
    }).eq('id', p.id);
    if (error) throw error;
  };
  const run = async (what: 'save' | 'preview' | 'issue') => {
    setBusy(what); setErr(null); setDone(null);
    try {
      if (what === 'preview') await previewContract(merged, sharedDay);
      else {
        if (changed) await save();
        if (what === 'issue') {
          if (contract && contract.status !== 'replaced' && !window.confirm(`${p.full_name} already has ${contract.number}. Issue a new one? The old one is marked replaced and they sign the new one.`)) { setBusy(null); qc.invalidateQueries({ queryKey: ['staff-pay'] }); return; }
          const n = await issueContract(merged, sharedDay);
          setDone(`Issued ${n}. ${p.linked_profile_id ? `${p.full_name} is told it's ready to sign.` : `${p.full_name} has no login: give them the contract to sign.`}`);
        } else setDone('Saved.');
        qc.invalidateQueries({ queryKey: ['staff-pay'] });
      }
    } catch (e) { setErr((e as Error).message); }
    setBusy(null);
  };
  const remind = async () => {
    setBusy('remind'); setErr(null);
    const { error } = await supabase.rpc('request_staff_details', { p_employees: [p.id] });
    setBusy(null);
    if (error) setErr(error.message); else setDone(`${p.full_name} is reminded to fill in their details.`);
  };

  const fact = (l: string, v: string | null | undefined, need = false) => (
    <div className="flex gap-3 py-1 border-b border-line/60 last:border-0">
      <dt className="w-32 shrink-0 text-caption text-fg-muted pt-0.5">{l}</dt>
      <dd className={`text-body ${v ? '' : need ? 'text-danger' : 'text-fg-subtle'}`}>{v || (need ? 'Missing' : '—')}</dd>
    </div>
  );
  const field = (l: string, k: keyof typeof f, props: Record<string, unknown> = {}, req = false, hint?: string) => (
    <label className="block"><span className="text-caption text-fg-muted">{l}{req && <span className="text-danger"> *</span>}</span>
      <input className="input mt-1" value={f[k]} onChange={(e) => set(k)(e.target.value)} {...props} />
      {hint && <span className="text-micro text-fg-subtle">{hint}</span>}</label>
  );

  return (
    <Modal open onClose={onClose} maxWidth="max-w-2xl" title={p.full_name}
      subtitle={<span className="flex flex-wrap items-center gap-2"><Label tone={STAGE[row.stage].tone}>{STAGE[row.stage].label}</Label>{contract && <span className="text-caption text-fg-muted">{contract.number} · {CONTRACT_STATUS[contract.status].label}</span>}</span>}>
      <div className="grid md:grid-cols-2 gap-5">
        <section>
          <div className="flex items-center justify-between mb-1">
            <p className="text-caption font-semibold uppercase tracking-wide text-fg-subtle flex items-center gap-1.5"><UserRound size={13} /> Their details</p>
            {theirs.length > 0 && p.linked_profile_id && <button className="text-caption text-accent hover:underline" disabled={!!busy} onClick={remind}><BellRing size={12} className="inline -mt-0.5" /> Remind them</button>}
          </div>
          <p className="text-caption text-fg-muted mb-2">{p.details_sent_at ? `Sent ${dmy(p.details_sent_at.slice(0, 10))}.` : p.linked_profile_id ? 'They fill these in on My contract & pay.' : 'No Kivu Daily login: fill these in on the Pay tab → Edit details.'}</p>
          <dl>
            {fact('Full name', p.full_name, true)}
            {fact(p.id_type === 'passport' ? 'Passport' : 'National ID', p.national_id, true)}
            <div className="flex gap-3 py-1 border-b border-line/60">
              <dt className="w-32 shrink-0 text-caption text-fg-muted pt-0.5">{p.id_type === 'passport' ? 'Passport copy' : 'ID copy'}</dt>
              <dd className="text-body">{p.id_copy_file
                ? <span className="flex gap-3"><button className="text-accent hover:underline" onClick={() => openStaffFile(p.id_copy_file!)}>{p.id_copy_back_file ? 'Front' : 'View'}</button>{p.id_copy_back_file && <button className="text-accent hover:underline" onClick={() => openStaffFile(p.id_copy_back_file!)}>Back</button>}</span>
                : <span className="text-danger">Missing</span>}</dd>
            </div>
            {fact('Date of birth', p.date_of_birth ? `${dmy(p.date_of_birth)} (${ageOn(p.date_of_birth, todayStr())})` : null, true)}
            {fact('Nationality', p.nationality, true)}
            {fact('Phone', p.phone, true)}
            {fact('Email', p.email, true)}
            {fact('Lives in', p.address, true)}
            {fact('Next of kin', p.next_of_kin_name ? `${p.next_of_kin_name}${p.next_of_kin_relationship ? ` (${p.next_of_kin_relationship})` : ''}${p.next_of_kin_phone ? ` · ${p.next_of_kin_phone}` : ''}` : null, true)}
            {fact('Salary to', payAccountOf(p), true)}
            {fact('RSSB number', p.rssb_number)}
            {fact('Says they started', p.stated_start_date ? dmy(p.stated_start_date) : null, !p.start_date)}
          </dl>
        </section>

        <section className="space-y-3">
          <p className="text-caption font-semibold uppercase tracking-wide text-fg-subtle flex items-center gap-1.5"><Pencil size={13} /> Job and pay (you set these)</p>
          {field('Position', 'position', { placeholder: 'e.g. Call Center Agent' }, true)}
          {field('Title on the website', 'title', { placeholder: 'Optional' })}
          <div>
            <span className="text-caption text-fg-muted">Type <span className="text-danger">*</span></span>
            <div className="mt-1 flex gap-1.5">
              {(['probation', 'full_time'] as const).map((t) => (
                <button key={t} type="button" onClick={() => set('employment_type')(t)} className={`flex-1 h-9 rounded-lg border text-sm font-medium ${f.employment_type === t ? 'border-accent bg-accent/10 text-fg' : 'border-line text-fg-muted hover:bg-hover'}`}>{EMPLOYMENT_LABEL[t]}</button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="text-caption text-fg-muted">Start date <span className="text-danger">*</span></span><DateInput value={f.start_date} onChange={set('start_date')} />
              {p.stated_start_date && f.start_date !== p.stated_start_date && <button type="button" className="text-micro text-accent hover:underline" onClick={() => set('start_date')(p.stated_start_date!)}>They say {dmy(p.stated_start_date)}: use it</button>}</label>
            {probation && <label className="block"><span className="text-caption text-fg-muted">Probation ends <span className="text-danger">*</span></span><DateInput value={f.probation_end} onChange={set('probation_end')} min={f.start_date || undefined} /></label>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {field(probation ? 'Net salary in probation' : 'Net monthly salary', 'monthly_salary', { inputMode: 'numeric', onChange: digits('monthly_salary'), placeholder: 'RWF' }, true, 'What they receive; on the contract')}
            {probation && field('Net salary after probation', 'salary_after_probation', { inputMode: 'numeric', onChange: digits('salary_after_probation'), placeholder: 'RWF' }, false, 'Your note only; not on this contract')}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {field('Performance bonus, up to a month', 'incentives', { inputMode: 'numeric', onChange: digits('incentives'), placeholder: '0' })}
            {field('Pay day', 'pay_day', { inputMode: 'numeric', onChange: digits('pay_day'), placeholder: `${sharedDay} (usual)` }, false, 'Day of the month')}
          </div>
          {Number(f.incentives) > 0 && field('The bonus is paid for', 'incentives_note', { placeholder: 'e.g. reaching the monthly targets' })}
        </section>
      </div>

      <section className="mt-5 space-y-2">
        <p className="text-caption font-semibold uppercase tracking-wide text-fg-subtle">Benefits and incentives</p>
        <p className="text-caption text-fg-muted -mt-1">What Kivu Ride pays for them besides the salary. Each one goes on the contract; a yearly cost is counted a month.</p>
        <BenefitsEditor value={benefits} onChange={setBenefits} />
        {otherUnnamed && <p className="text-caption text-danger">Name the "Other" benefit.</p>}
      </section>
      <section className="mt-4">
        <PayCard pay={pay} benefits={benefitsOf(benefits)} bonus={merged.incentives || undefined} />
      </section>

      <div className="mt-5 border-t border-line pt-3 space-y-2">
        {(yours.length > 0 || theirs.length > 0) && (
          <p className="text-caption text-fg-muted">To issue, still needed{yours.length ? <> from you: <b className="text-fg">{yours.join(', ')}</b></> : ''}{yours.length && theirs.length ? ';' : ''}{theirs.length ? <> from them: <b className="text-fg">{theirs.join(', ')}</b></> : ''}.</p>
        )}
        {payDayBad && <p className="text-caption text-danger">The pay day is a day of the month, 1 to 31.</p>}
        {contract && !willBeStale && contract.status !== 'replaced' && <p className="text-caption text-fg-muted">{contract.number} matches these terms. Change something to issue an updated one.</p>}
        {err && <p className="text-caption text-danger">{err}</p>}
        {done && <p className="text-caption text-success flex items-center gap-1"><Check size={13} /> {done}</p>}
        <div className="flex flex-wrap items-center gap-2">
          {contract && <button className="btn-secondary mr-auto" onClick={() => openStaffFile(contract.signed_file ?? contract.issued_file)}><Download size={14} /> {contract.signed_file ? 'Signed copy' : 'Issued contract'}</button>}
          <span className="flex-1" />
          <button className="btn-secondary" disabled={!!busy || !changed || payDayBad || otherUnnamed} onClick={() => run('save')}><Check size={14} /> {busy === 'save' ? 'Saving…' : 'Save'}</button>
          <button className="btn-secondary" disabled={!!busy || yours.length > 0} onClick={() => run('preview')}><Eye size={14} /> {busy === 'preview' ? 'Drafting…' : 'Preview'}</button>
          <button className="btn-primary" disabled={!!busy || !canIssue} onClick={() => run('issue')}>{contract && contract.status !== 'replaced' ? <ShieldCheck size={14} /> : <Send size={14} />} {busy === 'issue' ? 'Issuing…' : contract && contract.status !== 'replaced' ? 'Save and issue again' : 'Save and issue'}</button>
        </div>
      </div>
    </Modal>
  );
}
