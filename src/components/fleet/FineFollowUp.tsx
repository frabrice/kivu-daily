import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing } from 'lucide-react';
import { supabase, DriverFine, DriverFinePayment } from '../../lib/supabase';
import { fineAmountPaid } from '../../lib/fleet';
import { fineDue } from '../../lib/recovery';
import { todayStr } from '../../lib/utils';
import { useAccess } from '../../os/access';
import { Box, Label, rwf } from '../../ui/kit';

interface FineAlert { id: string; fine_id: string; source: 'system' | 'person'; note: string | null; created_at: string; outcome: 'car_taken' | 'paid' | 'agreed' | null; outcome_note: string | null }
const OUTCOME = { car_taken: 'Car taken back', agreed: 'Agreement made', paid: 'Paid' } as const;
const short = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * Fines a driver still has to pay, the most urgent first. A fine is paid the
 * day the driver gets it, one more day at most; then the officer who takes cars
 * back is alerted (by the system at 08:00, or earlier from here).
 */
export default function FineFollowUp({ fines, payments }: { fines: DriverFine[]; payments: DriverFinePayment[] }) {
  const access = useAccess();
  const qc = useQueryClient();
  const canAnswer = access.isMd || access.duties.has('car_recovery') || access.in('fleet', 'finance') || access.grants.has('recovery');
  const canAlert = canAnswer || access.duties.has('fines_tracker');
  const [form, setForm] = useState<{ fine: string; kind: 'alert' | 'agreed' } | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const alerts = useQuery({
    queryKey: ['fine-alerts'],
    queryFn: async () => {
      const { data, error: e } = await supabase.from('fine_alerts').select('id, fine_id, source, note, created_at, outcome, outcome_note').order('created_at', { ascending: false });
      if (e) throw e;
      return (data ?? []) as FineAlert[];
    },
  });

  const today = todayStr();
  const open = fines
    .filter((f) => f.kind === 'fine' && f.driver_id && f.charged_to !== 'company')
    .map((f) => ({ f, left: Number(f.amount) - fineAmountPaid(f.id, payments), due: fineDue(f) }))
    .filter((x) => x.left > 0)
    .sort((a, b) => a.due.localeCompare(b.due));
  if (!open.length) return null;

  const run = async (call: PromiseLike<{ error: { message: string } | null }>) => {
    setBusy(true); setError('');
    const { error: e } = await call;
    setBusy(false);
    if (e) { setError(e.message); return; }
    setForm(null); setText('');
    qc.invalidateQueries({ queryKey: ['fine-alerts'] });
  };

  return (
    <Box title={`To be paid · ${open.length}`} icon={BellRing} padded={false}>
      {error && <p role="alert" className="px-4 pt-3 text-small text-danger">{error}</p>}
      <ul className="divide-y divide-line-muted">
        {open.map(({ f, left, due }) => {
          const last = alerts.data?.find((a) => a.fine_id === f.id);
          const waiting = last && !last.outcome;
          const writing = form?.fine === f.id ? form.kind : null;
          return (
            <li key={f.id} className="px-4 py-3 space-y-2">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <span className="min-w-[180px]"><span className="block text-body font-medium">{f.driver?.full_name ?? 'Unknown driver'}</span><span className="block text-caption text-fg-muted">{f.vehicle?.plate_number ?? 'No car'} · fine of {short(f.fine_date)}</span></span>
                <span className="text-body font-semibold tabular-nums">{rwf(left)}</span>
                {due < today ? <Label tone="danger">Late, was due {short(due)}</Label> : due === today ? <Label tone="attention">Last day to pay</Label> : <Label>Pay today, {short(due)} at the latest</Label>}
                {last && <span className="text-caption text-fg-muted">{waiting ? 'Alert sent, waiting for an answer' : `${OUTCOME[last.outcome!]}${last.outcome_note ? `: ${last.outcome_note}` : ''}`}</span>}
                <span className="ml-auto flex flex-wrap gap-2">
                  {canAnswer && waiting && (<>
                    <button disabled={busy} onClick={() => run(supabase.rpc('close_fine_alert', { p_alert: last.id, p_outcome: 'car_taken', p_note: null }))} className="btn-secondary h-8">Car taken back</button>
                    <button disabled={busy} onClick={() => { setForm({ fine: f.id, kind: 'agreed' }); setText(''); }} className="btn-ghost h-8">Agreement made</button>
                  </>)}
                  {canAlert && !waiting && alerts.isSuccess && <button disabled={busy} onClick={() => { setForm({ fine: f.id, kind: 'alert' }); setText(''); }} className="btn-secondary h-8">Alert to take the car</button>}
                </span>
              </div>
              {writing && (
                <form className="flex flex-wrap gap-2" onSubmit={(e) => {
                  e.preventDefault();
                  run(writing === 'alert' ? supabase.rpc('alert_unpaid_fine', { p_fine: f.id, p_note: text || null })
                    : supabase.rpc('close_fine_alert', { p_alert: last!.id, p_outcome: 'agreed', p_note: text }));
                }}>
                  <input autoFocus value={text} onChange={(e) => setText(e.target.value)} className="input flex-1 min-w-[200px]" aria-label={writing === 'alert' ? 'Note' : 'What was agreed'}
                    placeholder={writing === 'alert' ? 'Note (optional), e.g. refuses to pay' : 'What was agreed, and until when'} />
                  <button disabled={busy || (writing === 'agreed' && !text.trim())} className="btn-primary disabled:opacity-50">{writing === 'alert' ? 'Send alert' : 'Save'}</button>
                  <button type="button" onClick={() => setForm(null)} className="btn-ghost">Cancel</button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
    </Box>
  );
}
