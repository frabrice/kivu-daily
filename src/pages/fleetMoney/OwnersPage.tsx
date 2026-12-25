import { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import Modal from '../../components/Modal';
import DateInput from '../../components/DateInput';
import { AccountPick, Field, Loading, NotLoaded, Photos, Save } from '../../components/fleetMoney/parts';
import { supabase } from '../../lib/supabase';
import { errorText } from '../../lib/checkIns';
import { kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { whatsappLink } from '../../lib/dispatch';
import { sundayOf, useRecoveryWeek } from '../../lib/recovery';
import { useAccess } from '../../os/access';
import { dayText, left, moneyYes, openProof, ownerDay, OwnerPay, ownersOf, useOwnerPays, useRefreshMoney } from '../../lib/fleetMoney';
import { rwf } from '../../ui/kit';
import { simpleButton, SimplePage, SimpleSection } from '../../ui/simple';

const s = (n: number) => (n === 1 ? '' : 's');
const first = (n: string | null) => (n ?? '').trim().split(/\s+/)[0] || 'dear partner';
const paidText = (o: OwnerPay) => `Hello ${first(o.owner)}, Kivu Ride has paid you ${rwf(left(o))} for ${o.plate}${o.item?.deduct ? ` (${rwf(o.amount + (o.tx_status === 'posted' ? o.item.deduct : 0))} less ${rwf(Number(o.item.deduct))} of repairs)` : ''}. Thank you for trusting us.`;
const laterText = (o: OwnerPay, day: string) => `Hello ${first(o.owner)}, your payment of ${rwf(left(o))} for ${o.plate} will reach you on ${dayText(day)}. We are sorry for the wait and wanted you to know today.`;
/** The account comes only from Administration, so a missing one is said out loud. */
const PayTo = ({ to }: { to: string | null }) => (to ? <>{to}</> : <span className="text-danger">no account written yet</span>);

export default function OwnersPage() {
  const a = useAccess();
  const today = kigaliToday();
  const week = sundayOf(today);
  const q = useOwnerPays();
  const rec = useRecoveryWeek(week);
  const refresh = useRefreshMoney();
  const o = ownersOf(q.data ?? [], today);
  const [off, setOff] = useState<Set<string>>(new Set());     // left out of the list on purpose
  const [extra, setExtra] = useState<Set<string>>(new Set()); // old ones still to pay, added to it
  const [days, setDays] = useState<Record<string, string>>({});
  const [act, setAct] = useState<{ kind: 'pay' | 'later'; o: OwnerPay } | { kind: 'claim'; list: OwnerPay[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const collected = (rec.data?.payments ?? []).reduce((x, p) => x + Number(p.amount), 0);
  const list = [...o.prepare, ...o.old.filter((x) => extra.has(x.tx))];
  const picked = list.filter((x) => !off.has(x.tx));
  const dayOf = (x: OwnerPay) => days[x.tx] ?? ownerDay(x.due, x.pay_day, today);
  // Costs of an owner come off their first payment in the list, as the database does it.
  const cut = new Map<string, number>(); const seen = new Map<string, number>();
  for (const x of picked) { const rest = seen.get(x.owner_id ?? '') ?? x.owner_costs; const c = Math.min(rest, x.amount); cut.set(x.tx, c); seen.set(x.owner_id ?? '', rest - c); }
  const total = picked.reduce((n, x) => n + x.amount - (cut.get(x.tx) ?? 0), 0);
  const send = async () => {
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('send_owner_list', { p_items: picked.map((x) => ({ tx: x.tx, pay_on: dayOf(x) })) });
    setBusy(false);
    if (e) { setError(errorText(e, 'The list was not sent. Try again.')); return; }
    setExtra(new Set()); await refresh();
  };
  const [make, setMake] = useState(false);
  const makeWeek = async () => { setMake(true); setError(''); const { error: e } = await supabase.rpc('sync_vehicle_obligations'); setMake(false); if (e) setError(errorText(e, 'The amounts could not be worked out.')); else await refresh(); };
  const byOwner = [...o.old.filter((x) => !extra.has(x.tx)).reduce((m, x) => m.set(x.owner_id ?? x.tx, [...(m.get(x.owner_id ?? x.tx) ?? []), x]), new Map<string, OwnerPay[]>()).values()];
  const approver = moneyYes(a);
  return (
    <SimplePage over="Car owners" title={q.isLoading ? 'Payments to owners' : o.needed ? `Owners still get ${rwf(o.needed)} this week` : 'No owner waits for this week’s money'}>
      <p className="-mt-6 text-fg-muted">{rwf(collected)} came in from drivers this week.{o.needed > collected ? ` ${rwf(o.needed - collected)} is missing: tell Administration today, and each owner before their day.` : ''}</p>
      {(q.error) && <NotLoaded />}
      {error && <p role="alert" className="text-danger">{error}</p>}
      {q.isLoading ? <Loading /> : <>
        <SimpleSection title="This week’s list" right={list.length > 0 && <b className="tabular-nums">{rwf(total)}</b>}>
          {list.length ? <>
            <p className="text-[14px] text-fg-muted mb-2">It is ready by itself. Check the days, then send it before Tuesday noon: Administration says yes once for the whole week.</p>
            <ul className="divide-y divide-line border-b border-line">{list.map((x) => (
              <li key={x.tx} className="flex flex-wrap items-center gap-x-5 gap-y-2 py-3.5">
                <label className="flex-1 min-w-[220px] flex items-start gap-3"><input type="checkbox" className="mt-1.5 w-4 h-4" checked={!off.has(x.tx)} onChange={() => setOff((z) => { const n = new Set(z); if (n.has(x.tx)) n.delete(x.tx); else n.add(x.tx); return n; })} />
                  <span><span className="block font-medium">{x.owner ?? 'Owner not written'}, {x.plate}</span><span className="block text-[14px] text-fg-muted">{rwf(x.amount)}{cut.get(x.tx) ? ` less ${rwf(cut.get(x.tx)!)} of costs` : ''}{x.due < week ? `, from ${dayText(x.due)}` : ''}. <PayTo to={x.pay_to} /></span></span></label>
                <DateInput wrapperClassName="w-[170px]" value={dayOf(x)} min={today} max={shiftDay(today, 45)} onChange={(v) => setDays((z) => ({ ...z, [x.tx]: v }))} />
              </li>))}</ul>
            <button type="button" className="mt-4 btn-primary min-h-[48px] px-6 text-[16px] disabled:opacity-50" disabled={busy || !picked.length} onClick={send}>{busy ? 'Sending' : approver ? `Approve ${picked.length} payment${s(picked.length)}` : `Send ${picked.length} to Administration`}</button>
          </> : <p className="py-4 text-fg-muted">{o.waiting.length || o.toPay.length || o.paid.length ? 'Everything of this week is in the list below.' : 'Nothing is ready for this week yet.'} <button type="button" className="link min-h-[44px]" disabled={make} onClick={makeWeek}>{make ? 'Looking' : 'Look for new amounts'}</button></p>}
        </SimpleSection>

        {o.toPay.length > 0 && <SimpleSection title="To pay" right={<b className="tabular-nums">{rwf(o.toPay.reduce((n, x) => n + left(x), 0))}</b>}>
          <ul className="divide-y divide-line border-b border-line">{o.toPay.map((x) => { const day = x.item!.pay_on!; const moved = x.item!.pay_to !== x.pay_to; return (
            <li key={x.tx} className="flex flex-wrap items-center gap-x-5 gap-y-2 py-4">
              <div className="flex-1 min-w-[220px]"><p className="font-medium">{x.owner}, {x.plate} <b className="tabular-nums">{rwf(left(x))}</b></p>
                <p className="text-[14px] text-fg-muted"><span className={day <= today ? 'text-danger font-medium' : ''}>{day < today ? `Late: it was for ${dayText(day)}` : day === today ? 'Today' : dayText(day)}</span>. <PayTo to={x.pay_to} />{moved ? '. The account changed after the yes: Administration looks again first' : ''}</p></div>
              <button type="button" className={simpleButton} onClick={() => setAct({ kind: 'later', o: x })}>Pay later</button>
              <button type="button" className={simpleButton} disabled={moved} onClick={() => setAct({ kind: 'pay', o: x })}>I paid it</button>
            </li>); })}</ul>
        </SimpleSection>}

        {o.waiting.length > 0 && <SimpleSection title="Waiting for Administration’s yes">
          <ul className="divide-y divide-line border-b border-line">{o.waiting.map((x) => <li key={x.tx} className="flex justify-between gap-6 py-3.5"><span className="font-medium">{x.owner}, {x.plate}<span className="block text-[14px] font-normal text-fg-muted">{x.item!.status === 'claimed' ? `Paid on ${dayText(x.item!.paid_on!)}, to confirm` : `For ${dayText(x.item!.pay_on!)}`}</span></span><span className="tabular-nums">{rwf(left(x))}</span></li>)}</ul>
        </SimpleSection>}

        {byOwner.length > 0 && <SimpleSection title="Older payments, never marked" right={<b className="tabular-nums">{rwf(byOwner.flat().reduce((n, x) => n + x.amount, 0))}</b>}>
          <p className="text-[14px] text-fg-muted mb-2">Open the bank statement. Mark what was really paid, with the proof. What was not paid goes into the list above with a day before 15 January.</p>
          <ul className="divide-y divide-line border-b border-line">{byOwner.map((g) => (
            <li key={g[0].owner_id ?? g[0].tx} className="flex flex-wrap items-center gap-x-5 gap-y-2 py-4">
              <div className="flex-1 min-w-[220px]"><p className="font-medium">{g[0].owner ?? 'Owner not written'}</p><p className="text-[14px] text-fg-muted">{g.length} payment{s(g.length)}, {rwf(g.reduce((n, x) => n + x.amount, 0))}. {[...new Set(g.map((x) => x.plate))].join(', ')}</p></div>
              <button type="button" className={simpleButton} onClick={() => setAct({ kind: 'claim', list: g })}>Check them</button>
            </li>))}</ul>
        </SimpleSection>}

        <SimpleSection title="Paid this week">
          <ul className="divide-y divide-line border-b border-line">{o.paid.map((x) => (
            <li key={x.tx} className="flex flex-wrap items-center gap-x-5 gap-y-2 py-3.5"><div className="flex-1 min-w-[220px]"><p className="font-medium">{x.owner}, {x.plate} <b className="tabular-nums">{rwf(left(x))}</b></p><p className="text-[14px] text-fg-muted">{dayText(x.item!.paid_on!)}</p></div>
              {x.item!.proof_path && <button type="button" className="min-h-[44px] px-2 link" onClick={() => void openProof(x.item!.proof_path!)}>Proof</button>}
              {x.phone && <a className={`${simpleButton} gap-2`} target="_blank" rel="noreferrer" href={whatsappLink(x.phone, paidText(x))}><MessageCircle size={16} /> Tell the owner</a>}</li>))}
            {!o.paid.length && <li className="py-4 text-fg-muted">Nobody yet.</li>}</ul>
        </SimpleSection>
      </>}
      {act?.kind === 'pay' && <PayOwner o={act.o} onClose={() => setAct(null)} />}
      {act?.kind === 'later' && <Later o={act.o} onClose={() => setAct(null)} />}
      {act?.kind === 'claim' && <Claim list={act.list} onToPay={(ids) => { setExtra((z) => new Set([...z, ...ids])); setAct(null); window.scrollTo({ top: 0, behavior: 'smooth' }); }} onClose={() => setAct(null)} />}
    </SimplePage>
  );
}

function useRun(onDone: () => void) {
  const refresh = useRefreshMoney();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: string, args: Record<string, unknown>[]) => {
    setBusy(true); setError('');
    for (const a of args) { const { error: e } = await supabase.rpc(fn, a); if (e) { setError(errorText(e, 'It was not saved. Try again.')); setBusy(false); await refresh(); return; } }
    setBusy(false); await refresh(); onDone();
  };
  return { busy, error, run };
}

function PayOwner({ o, onClose }: { o: OwnerPay; onClose: () => void }) {
  const { busy, error, run } = useRun(onClose);
  const [account, setAccount] = useState('');
  const [proof, setProof] = useState<string[]>([]);
  return (
    <Modal open onClose={onClose} title={`${rwf(left(o))} to ${o.owner}`} subtitle={`${o.plate}. ${o.pay_to || 'No account written'}`}>
      <form className="space-y-6 text-[16px]" onSubmit={(e) => { e.preventDefault(); void run('pay_owner_item', [{ p_id: o.item!.id, p_account: account, p_proof: proof[0] ?? null }]); }}>
        <AccountPick value={account} onChange={setAccount} />
        <Photos label="Proof of payment" hint="A photo or screenshot of the transfer." folder="owners" value={proof} onChange={setProof} />
        <Save busy={busy} error={error} missing={!account ? 'Choose the account.' : left(o) > 0 && !proof.length ? 'Add the proof.' : ''}>It is paid</Save>
      </form>
    </Modal>
  );
}

function Later({ o, onClose }: { o: OwnerPay; onClose: () => void }) {
  const { busy, error, run } = useRun(onClose);
  const today = kigaliToday();
  const [day, setDay] = useState('');
  const [why, setWhy] = useState('');
  return (
    <Modal open onClose={onClose} title={`Pay ${o.owner} later`} subtitle={`${o.plate}, ${rwf(left(o))}. Administration is told at once`}>
      <form className="space-y-6 text-[16px]" onSubmit={(e) => { e.preventDefault(); void run('move_owner_item', [{ p_id: o.item!.id, p_day: day, p_reason: why }]); }}>
        <div><p className="font-medium mb-1.5">The new day</p><DateInput value={day} min={today} max={shiftDay(today, 45)} onChange={setDay} /></div>
        <Field label="Why?">{(id) => <input id={id} className="input" maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="For example: not enough came in this week" />}</Field>
        {day && o.phone && <a className={`${simpleButton} gap-2`} target="_blank" rel="noreferrer" href={whatsappLink(o.phone, laterText(o, day))}><MessageCircle size={16} /> Tell the owner first</a>}
        <Save busy={busy} error={error} missing={!day ? 'Choose the new day.' : why.trim().length < 5 ? 'Write why.' : ''}>Move it</Save>
      </form>
    </Modal>
  );
}

/** Several payments made in one transfer are marked together. */
function Claim({ list, onToPay, onClose }: { list: OwnerPay[]; onToPay: (ids: string[]) => void; onClose: () => void }) {
  const { busy, error, run } = useRun(onClose);
  const today = kigaliToday();
  const [on, setOn] = useState<Set<string>>(new Set(list.length === 1 ? [list[0].tx] : []));
  const [paid, setPaid] = useState(false);
  const [day, setDay] = useState('');
  const [account, setAccount] = useState('');
  const [proof, setProof] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const chosen = list.filter((x) => on.has(x.tx));
  return (
    <Modal open onClose={onClose} title={list[0].owner ?? 'Payments'} subtitle="Choose the payments, then say if they were paid" maxWidth="max-w-lg">
      <form className="space-y-6 text-[16px]" onSubmit={(e) => { e.preventDefault(); void run('claim_owner_paid', chosen.map((x) => ({ p_tx: x.tx, p_paid_on: day, p_account: account, p_proof: proof[0] ?? null, p_note: note }))); }}>
        <ul className="divide-y divide-line border-y border-line">{list.map((x) => <li key={x.tx}><label className="flex items-center gap-3 py-3 min-h-[44px]"><input type="checkbox" className="w-4 h-4" checked={on.has(x.tx)} onChange={() => setOn((z) => { const n = new Set(z); if (n.has(x.tx)) n.delete(x.tx); else n.add(x.tx); return n; })} /><span className="flex-1">{dayText(x.due)}, {x.plate}</span><span className="tabular-nums">{rwf(x.amount)}</span></label></li>)}</ul>
        <p className="font-medium">{chosen.length ? `${rwf(chosen.reduce((n, x) => n + x.amount, 0))} chosen` : 'Nothing chosen yet'}</p>
        {!paid ? <div className="flex flex-wrap gap-3"><button type="button" className={simpleButton} disabled={!chosen.length} onClick={() => setPaid(true)}>These were paid</button><button type="button" className={simpleButton} disabled={!chosen.length} onClick={() => onToPay(chosen.map((x) => x.tx))}>Still to pay</button></div> : <>
          <div><p className="font-medium mb-1.5">Paid on, as the bank shows</p><DateInput value={day} max={today} onChange={setDay} /></div>
          <AccountPick value={account} onChange={setAccount} />
          <Photos label="Proof, or a photo of the statement" folder="owners" value={proof} onChange={setProof} />
          <Field label="Note" hint="Needed only when there is no photo: where did you see it?">{(id) => <input id={id} className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
          <Save busy={busy} error={error} missing={!chosen.length ? 'Choose the payments.' : !day ? 'Choose the day.' : !account ? 'Choose the account.' : !proof.length && note.trim().length < 5 ? 'Add the proof, or write where you saw it.' : ''}>Send to Administration</Save>
        </>}
      </form>
    </Modal>
  );
}
