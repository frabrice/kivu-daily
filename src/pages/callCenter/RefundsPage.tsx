import { ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Loader2, Plus, Undo2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAccess } from '../../os/access';
import { usePageTitle } from '../../os/workspace';
import Modal from '../../components/Modal';
import { Details, EmptyState, Label, PageHeader, Tone, UnderlineTabs, fmtWhen, rwf } from '../../ui/kit';

// Call Center > Refunds (26 Dec 2026). The Call Center asks, the person with
// the duty "Refund approver" checks and decides, then records the MoMo
// transaction. Every rule is enforced in the database; this page never moves money.

type Status = 'requested' | 'approved' | 'declined' | 'refunded';
interface Refund {
  id: string; reference: string; trip_id: number; customer_name: string; customer_phone: string; refund_phone: string;
  paid_with: string; payment_reference: string | null; amount: number; reason: string; details: string; status: Status;
  requested_by: string; requested_at: string; decided_by: string | null; decided_at: string | null; decision_note: string | null;
  refunded_by: string | null; refunded_at: string | null; refund_reference: string | null;
}
interface Evidence {
  trip: { status: string; fare: number | null; payment_method: string | null; payment_status: string | null; rider: string | null; rider_phone: string | null; driver: string | null; plate: string | null; from: string | null; to: string | null; at: string } | null;
  whatsapp: { status: string; amount: number | null; reference: string | null; at: string | null } | null;
  requests: { payer: string; amount: number | null; reference: string | null; result: string | null; at: string }[];
}

const PAID: Record<string, string> = { momo_and_cash: 'MoMo and cash', momo: 'MoMo', cash: 'Cash', card: 'Card' };
const REASON: Record<string, string> = { paid_twice: 'Paid twice', wrong_fare: 'Wrong fare', no_ride: 'Paid, but no ride', other: 'Something else' };
const STATUS: Record<Status, { label: string; tone: Tone }> = {
  requested: { label: 'Waiting for a decision', tone: 'attention' }, approved: { label: 'Approved, money not sent yet', tone: 'info' },
  declined: { label: 'Declined', tone: 'danger' }, refunded: { label: 'Money sent', tone: 'success' },
};
const method = (m: string | null) => (m ? ({ mobile_money: 'MoMo', cash: 'Cash', card: 'Card', corporate: 'Company account' }[m] ?? m) : '—');

export default function RefundsPage() {
  usePageTitle('Refunds');
  const a = useAccess();
  const canAsk = a.dept === 'call_center';
  const canDecide = a.duties.has('refund_approver');
  const [tab, setTab] = useState<'open' | 'done'>('open');
  const [rows, setRows] = useState<Refund[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  const [asking, setAsking] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [r, p] = await Promise.all([
      supabase.from('refund_requests').select('*').order('requested_at', { ascending: false }).limit(500),
      supabase.from('profiles').select('id, full_name'),
    ]);
    setFailed(!!r.error);
    if (!r.error) setRows(r.data as Refund[]);
    setNames(Object.fromEntries(((p.data ?? []) as { id: string; full_name: string }[]).map((x) => [x.id, x.full_name.trim()])));
  }, []);
  useEffect(() => { load(); }, [load]);

  const open = useMemo(() => (rows ?? []).filter((r) => r.status === 'requested' || r.status === 'approved'), [rows]);
  const done = useMemo(() => (rows ?? []).filter((r) => r.status === 'declined' || r.status === 'refunded'), [rows]);
  const list = tab === 'open' ? open : done;
  const current = (rows ?? []).find((r) => r.id === openId) ?? null;

  return (
    <div className="space-y-4">
      <PageHeader icon={Undo2} title="Refunds" subtitle="The Call Center asks, the refund approver checks and decides. Never promise a refund before it is approved."
        actions={canAsk ? <button onClick={() => setAsking(true)} className="btn-primary"><Plus size={14} /> Ask for a refund</button> : undefined} />
      <UnderlineTabs value={tab} onChange={setTab} tabs={[
        { key: 'open', label: 'Open', count: open.length, tone: open.length ? 'danger' : undefined },
        { key: 'done', label: 'Finished', count: done.length },
      ]} />
      {failed && <p role="alert" className="text-small text-danger">The refunds could not be loaded. Check your internet, then <button onClick={load} className="link">try again</button>.</p>}
      {!rows ? (failed ? null : <div className="h-32 skeleton rounded-card" />) : list.length === 0
        ? <EmptyState icon={CheckCircle2} title={tab === 'open' ? 'No refund is waiting' : 'No finished refunds yet'} body={tab === 'open' ? 'A refund appears here when the Call Center asks for one.' : undefined} />
        : list.map((r) => (
          <button key={r.id} onClick={() => setOpenId(r.id)} className="card p-3 w-full text-left flex flex-wrap items-center gap-3 hover:border-brand/40">
            <div className="flex-1 min-w-[220px]">
              <p className="font-semibold">{rwf(Number(r.amount))} <span className="font-normal">to {r.customer_name}</span></p>
              <p className="text-caption text-fg-muted">{r.reference} · trip #{r.trip_id} · {REASON[r.reason]} · asked by {names[r.requested_by] ?? '—'}, {fmtWhen(r.requested_at)}</p>
            </div>
            <Label tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Label>
          </button>
        ))}
      {asking && <AskModal onClose={() => setAsking(false)} onSaved={() => { setAsking(false); setTab('open'); load(); }} />}
      {current && <RefundModal r={current} names={names} canDecide={canDecide && current.requested_by !== a.profile?.id} onClose={() => setOpenId(null)} onSaved={load} />}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block"><span className="text-caption font-semibold text-fg-muted">{label}</span>{children}</label>;
}

function AskModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ trip_id: '', amount: '', reason: 'paid_twice', paid_with: 'momo_and_cash', refund_phone: '', payment_reference: '', details: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const trip = f.trip_id.replace(/\D/g, ''), amount = f.amount.replace(/[^\d.]/g, '');
  const ready = !!trip && Number(amount) > 0 && f.refund_phone.trim().length >= 9 && f.details.trim().length >= 10;
  const save = async () => {
    setBusy(true); setErr('');
    const { error } = await supabase.rpc('request_refund', { p: { ...f, trip_id: trip, amount } });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    onSaved();
  };
  return (
    <Modal open onClose={onClose} title="Ask for a refund" subtitle="The refund approver gets it right away.">
      <div className="space-y-4 text-small">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Trip number *"><input className="input w-full mt-1" inputMode="numeric" value={f.trip_id} onChange={set('trip_id')} placeholder="e.g. 1639, from the Trips page" autoFocus /></Field>
          <Field label="Amount to give back (RWF) *"><input className="input w-full mt-1" inputMode="numeric" value={f.amount} onChange={set('amount')} placeholder="e.g. 2,500" /></Field>
          <Field label="Why *"><select className="input w-full mt-1" value={f.reason} onChange={set('reason')}>{Object.entries(REASON).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field label="How they paid *"><select className="input w-full mt-1" value={f.paid_with} onChange={set('paid_with')}>{Object.entries(PAID).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <Field label="MoMo number that gets the money *"><input className="input w-full mt-1" inputMode="tel" value={f.refund_phone} onChange={set('refund_phone')} placeholder="0788 123 456" /></Field>
          <Field label="MoMo transaction number"><input className="input w-full mt-1" value={f.payment_reference} onChange={set('payment_reference')} placeholder="From the customer's MoMo message" /></Field>
        </div>
        <Field label="What happened *"><textarea className="input w-full mt-1" rows={3} value={f.details} onChange={set('details')} placeholder="e.g. Approved the MoMo request after giving the driver 2,500 cash. The driver confirms the cash." /></Field>
        <p className="text-caption text-fg-muted">Call the driver first if the customer says they also paid cash. Never ask anyone for a MoMo PIN.</p>
        {err && <p role="alert" className="text-danger">{err}</p>}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="btn-secondary">Cancel</button>
          <button onClick={save} disabled={!ready || busy} className="btn-primary">{busy && <Loader2 size={14} className="animate-spin" />} Send the request</button>
        </div>
      </div>
    </Modal>
  );
}

function RefundModal({ r, names, canDecide, onClose, onSaved }: { r: Refund; names: Record<string, string>; canDecide: boolean; onClose: () => void; onSaved: () => Promise<void> }) {
  const [ev, setEv] = useState<Evidence | null>(null);
  const [evErr, setEvErr] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    let gone = false;
    supabase.rpc('refund_evidence', { p_trip: r.trip_id }).then(({ data, error }) => { if (gone) return; if (error) setEvErr(error.message); else setEv(data as Evidence); });
    return () => { gone = true; };
  }, [r.trip_id]);
  const run = async (fn: string, args: Record<string, unknown>) => {
    setBusy(true); setErr('');
    const { error } = await supabase.rpc(fn, args);
    if (error) { setBusy(false); setErr(error.message); return; }
    await onSaved();
    setBusy(false); setText('');
  };
  const t = ev?.trip;
  return (
    <Modal open onClose={onClose} title={`${r.reference}: ${rwf(Number(r.amount))}`} subtitle={STATUS[r.status].label} maxWidth="max-w-lg">
      <div className="space-y-5 text-small">
        <Details items={[
          { label: 'Customer', value: `${r.customer_name}, ${r.customer_phone}` },
          { label: 'Send the money to', value: r.refund_phone },
          { label: 'Why', value: REASON[r.reason] },
          { label: 'Customer says they paid with', value: PAID[r.paid_with] },
          { label: 'MoMo transaction', value: r.payment_reference ?? 'Not given' },
          { label: 'Asked by', value: `${names[r.requested_by] ?? '—'}, ${fmtWhen(r.requested_at)}` },
        ]} />
        <p className="whitespace-pre-wrap">{r.details}</p>
        <div>
          <p className="font-semibold mb-1">What our records show</p>
          {evErr ? <p className="text-danger">{evErr}</p> : !ev ? <div className="h-16 skeleton rounded-card" /> : !t ? <p className="text-fg-muted">This trip is not in Kivu Daily.</p> : (
            <Details items={[
              { label: `Trip #${r.trip_id}`, value: `${t.from ?? '—'} to ${t.to ?? '—'}, ${fmtWhen(t.at)}` },
              { label: 'Driver', value: [t.driver, t.plate].filter(Boolean).join(', ') || '—' },
              { label: 'Fare', value: t.fare != null ? rwf(Number(t.fare)) : '—' },
              { label: 'The app says', value: `${method(t.payment_method)}, ${t.payment_status ?? 'no status'} (trip ${t.status.replace(/_/g, ' ')})` },
              ...(ev.whatsapp ? [{ label: 'Mr. Kivu on WhatsApp', value: `${ev.whatsapp.status}${ev.whatsapp.amount ? `, ${rwf(Number(ev.whatsapp.amount))}` : ''}${ev.whatsapp.reference ? `, ref ${ev.whatsapp.reference}` : ''}` }] : []),
              ...ev.requests.map((q, i) => ({ label: `MoMo request ${i + 1}`, value: `0${q.payer.slice(-9)}, ${q.result ?? 'sent'}, ${fmtWhen(q.at)}${q.reference ? `, ref ${q.reference}` : ''}` })),
            ]} />
          )}
          {ev && <p className="text-caption text-fg-muted mt-2">Before approving, also find the payment on the InTouch statement: that is the proof the money arrived.</p>}
        </div>
        {r.decided_at && <p><b>{r.status === 'declined' ? 'Declined' : 'Approved'}</b> by {names[r.decided_by ?? ''] ?? '—'}, {fmtWhen(r.decided_at)}: {r.decision_note}</p>}
        {r.refunded_at && <p><b>Money sent</b> by {names[r.refunded_by ?? ''] ?? '—'}, {fmtWhen(r.refunded_at)}. MoMo transaction {r.refund_reference}</p>}
        {err && <p role="alert" className="text-danger">{err}</p>}
        {canDecide && r.status === 'requested' && (
          <div className="space-y-2">
            <Field label="What you checked, or why you decline *"><textarea className="input w-full mt-1" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. InTouch shows 2,500 received, and the driver confirms the cash" /></Field>
            <div className="flex justify-end gap-2">
              <button disabled={busy || text.trim().length < 5} onClick={() => run('decide_refund', { p_id: r.id, p_approve: false, p_note: text })} className="btn-secondary">Decline</button>
              <button disabled={busy || text.trim().length < 5} onClick={() => run('decide_refund', { p_id: r.id, p_approve: true, p_note: text })} className="btn-primary">{busy && <Loader2 size={14} className="animate-spin" />} Approve</button>
            </div>
          </div>
        )}
        {canDecide && r.status === 'approved' && (
          <div className="space-y-2">
            <Field label="After sending the money: the MoMo transaction number *"><input className="input w-full mt-1" value={text} onChange={(e) => setText(e.target.value)} placeholder="From the MoMo message" /></Field>
            <div className="flex justify-end"><button disabled={busy || text.trim().length < 4} onClick={() => run('mark_refunded', { p_id: r.id, p_reference: text })} className="btn-primary">{busy && <Loader2 size={14} className="animate-spin" />} The money is sent</button></div>
          </div>
        )}
      </div>
    </Modal>
  );
}
