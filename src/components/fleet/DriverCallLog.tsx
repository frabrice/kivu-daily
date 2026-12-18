import { useQuery } from '@tanstack/react-query';
import { Headphones, PhoneCall } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { OUTCOME_LABEL, CallOutcome } from '../../lib/paymentCalls';
import { Label } from '../../ui/kit';

// One call log for a driver, shared by Recovery and the Call Center
// (dashboard review, Dec 2026): the calls about money (driver_payment_calls,
// which the Call Center can also log) and the Call Center's other calls to
// the driver (call_logs), newest first, so a driver isn't called twice about
// the same thing. Each side reads the other's calls through the read rules
// in migration 20261223090000.

type Entry = { id: string; at: string; source: 'payment' | 'call_center'; what: string; note: string | null; who: string | null; followup?: boolean };

export function useDriverCalls(driverId: string) {
  return useQuery({
    queryKey: ['driver-call-log', driverId], staleTime: 60_000,
    queryFn: async (): Promise<Entry[]> => {
      const [p, c] = await Promise.all([
        supabase.from('driver_payment_calls').select('id, outcome, note, happened_at, author:profiles!driver_payment_calls_created_by_fkey(full_name)').eq('driver_id', driverId).order('happened_at', { ascending: false }).limit(30),
        supabase.from('call_logs').select('id, note, created_at, outcome:call_outcomes(label, needs_followup), reason:call_reasons(label), caller:profiles(full_name)').eq('driver_id', driverId).order('created_at', { ascending: false }).limit(30),
      ]);
      const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);
      type P = { id: string; outcome: CallOutcome; note: string | null; happened_at: string; author: unknown };
      type C = { id: string; note: string | null; created_at: string; outcome: unknown; reason: unknown; caller: unknown };
      return [
        ...((p.data ?? []) as P[]).map((x) => ({ id: `p${x.id}`, at: x.happened_at, source: 'payment' as const, what: OUTCOME_LABEL[x.outcome] ?? x.outcome, note: x.note, who: one(x.author as { full_name: string } | null)?.full_name ?? null })),
        ...((c.data ?? []) as C[]).map((x) => {
          const o = one(x.outcome as { label: string; needs_followup: boolean } | null), r = one(x.reason as { label: string } | null);
          return { id: `c${x.id}`, at: x.created_at, source: 'call_center' as const, what: [r?.label, o?.label].filter(Boolean).join(': ') || 'Call', note: x.note, who: one(x.caller as { full_name: string } | null)?.full_name ?? null, followup: !!o?.needs_followup };
        }),
      ].sort((a, b) => b.at.localeCompare(a.at));
    },
  });
}

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kigali' });

export default function DriverCallLog({ driverId, only, limit = 8, title }: { driverId: string; only?: 'payment' | 'call_center'; limit?: number; title?: string }) {
  const q = useDriverCalls(driverId);
  const rows = (q.data ?? []).filter((e) => !only || e.source === only).slice(0, limit);
  if (q.isLoading) return <div className="h-12 skeleton rounded" />;
  return (
    <div>
      {title && <p className="text-caption font-medium text-fg-muted mb-1">{title}</p>}
      {rows.length ? (
        <ul className="divide-y divide-line-muted">
          {rows.map((e) => (
            <li key={e.id} className="py-1.5 flex items-start gap-2 text-small">
              {e.source === 'payment' ? <PhoneCall size={13} className="mt-0.5 text-fg-subtle shrink-0" /> : <Headphones size={13} className="mt-0.5 text-fg-subtle shrink-0" />}
              <span className="w-24 shrink-0 text-caption text-fg-muted tabular-nums">{when(e.at)}</span>
              <span className="flex-1 min-w-0">
                <span className="font-medium">{e.what}</span> {e.followup && <Label tone="attention">Follow up</Label>}
                <span className="block text-caption text-fg-muted truncate">{e.source === 'payment' ? 'About money' : 'Call Center'}{e.who ? ` · ${e.who.split(' ')[0]}` : ''}{e.note ? ` · “${e.note}”` : ''}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : <p className="text-caption text-fg-muted">No call recorded yet.</p>}
    </div>
  );
}
