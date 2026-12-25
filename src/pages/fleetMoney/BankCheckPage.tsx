import { useState } from 'react';
import { Link } from 'react-router-dom';
import RecordIncomeModal from '../../components/fleetMoney/RecordIncomeModal';
import { digits, Loading, NotLoaded } from '../../components/fleetMoney/parts';
import { supabase } from '../../lib/supabase';
import { errorText } from '../../lib/checkIns';
import { BankAccount, useBankBoard } from '../../lib/approvals';
import { useRefreshMoney } from '../../lib/fleetMoney';
import { kFormat } from '../../lib/kigali';
import { rwf } from '../../ui/kit';
import { simpleButton, SimplePage, SimpleSection } from '../../ui/simple';

/** Saturday: what each account really shows, against what Kivu Daily says it should. */
export default function BankCheckPage() {
  const q = useBankBoard();
  const [income, setIncome] = useState(false);
  return (
    <SimplePage over="Every Saturday, 5 minutes" title="Does the bank agree with Kivu Daily?">
      <div className="-mt-6"><p className="text-fg-muted max-w-[640px]">Open each account and write what it shows. The first time sets the starting point. From then on Kivu Daily says what should be there, from every deposit, payment and expense recorded since.</p>
        <div className="mt-4 flex flex-wrap gap-3"><button type="button" className={simpleButton} onClick={() => setIncome(true)}>Record income</button><Link to="/finance/ledger" className={simpleButton}>See every line</Link></div></div>
      {q.error ? <NotLoaded /> : q.isLoading ? <Loading /> : (q.data ?? []).map((b) => <Account key={`${b.id}${b.last?.at ?? ''}`} b={b} />)}
      {income && <RecordIncomeModal onClose={() => setIncome(false)} />}
    </SimplePage>
  );
}

function Account({ b }: { b: BankAccount }) {
  const refresh = useRefreshMoney();
  const [v, setV] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const expected = b.expected === null ? null : Number(b.expected);
  const diff = v && expected !== null ? Number(v) - expected : 0;
  const save = async () => {
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('save_bank_check', { p_account: b.id, p_shown: Number(v), p_note: note });
    setBusy(false);
    if (e) setError(errorText(e, 'It was not saved. Try again.')); else await refresh();
  };
  const lastDiff = b.last && b.last.expected !== null ? Number(b.last.shown) - Number(b.last.expected) : 0;
  return (
    <SimpleSection title={b.name}>
      <p className="text-fg-muted">{expected === null ? 'Not checked yet.' : <>It should show <b className="text-fg tabular-nums">{rwf(expected)}</b>.</>}{b.last && ` Last check ${kFormat(b.last.at, 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}: ${rwf(Number(b.last.shown))}${lastDiff ? `, ${rwf(Math.abs(lastDiff))} ${lastDiff > 0 ? 'more' : 'less'} than expected (${b.last.note ?? 'no note'})` : ''}.`}</p>
      <form className="mt-3 flex flex-wrap items-center gap-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <input className="input w-56 tabular-nums" inputMode="numeric" aria-label={`What ${b.name} shows, in RWF`} placeholder="The bank shows" value={v ? Number(v).toLocaleString('en-US') : ''} onChange={(e) => setV(digits(e.target.value).slice(0, 12))} />
        {diff !== 0 && <><span className="font-medium text-danger">{rwf(Math.abs(diff))} {diff > 0 ? 'more' : 'less'}</span><input className="input flex-1 min-w-[220px]" aria-label="What do you know about the difference?" placeholder="What explains it? For example: a bank fee" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></>}
        {v && diff === 0 && expected !== null && <span className="font-medium text-success">It agrees</span>}
        <button className={simpleButton} disabled={busy || !v || (diff !== 0 && note.trim().length < 3)}>{busy ? 'Saving' : 'Save'}</button>
      </form>
      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
    </SimpleSection>
  );
}
