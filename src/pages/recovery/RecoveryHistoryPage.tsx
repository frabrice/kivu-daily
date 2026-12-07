import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { History, Search } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { Box, EmptyState, PageHeader, rwf } from '../../ui/kit';
import { k, weekName } from '../../lib/recovery';

// Recovery → Week history: how each driver did, week after week. A driver
// can have a bad week and then become consistent; this shows it at a glance.

interface Row { week_start: string; driver_id: string; plate: string | null; daily_rate: number; carried: number; closing_balance: number | null; closing: { expected?: number; paid?: number; days_paid?: number; days_due?: number } | null; left_on: string | null; joined_on: string | null }

export default function RecoveryHistoryPage() {
  const [q, setQ] = useState('');
  const { data, isLoading } = useQuery({
    queryKey: ['recovery-history'],
    queryFn: async () => {
      const [w, r, d] = await Promise.all([
        supabase.from('recovery_weeks').select('week_start, status, summary').order('week_start', { ascending: false }).limit(12),
        supabase.from('recovery_driver_weeks').select('week_start, driver_id, plate, daily_rate, carried, closing_balance, closing, left_on, joined_on'),
        supabase.from('drivers').select('id, full_name'),
      ]);
      return {
        weeks: (w.data ?? []) as { week_start: string; status: string; summary: { collected?: number; owner_payouts?: number; margin?: number } | null }[],
        rows: (r.data ?? []) as Row[],
        names: new Map(((d.data ?? []) as { id: string; full_name: string }[]).map((x) => [x.id, x.full_name])),
      };
    },
  });

  const weeks = useMemo(() => (data?.weeks ?? []).slice(0, 8).reverse(), [data]);
  const drivers = useMemo(() => {
    if (!data) return [];
    const ids = [...new Set(data.rows.map((r) => r.driver_id))];
    return ids.map((id) => ({ id, name: data.names.get(id) ?? 'Driver', rows: new Map(data.rows.filter((r) => r.driver_id === id).map((r) => [r.week_start, r])) }))
      .filter((d) => !q || d.name.toLowerCase().includes(q.toLowerCase()))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [data, q]);

  if (isLoading) return <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-12 rounded-lg" />)}</div>;
  return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader icon={History} title="Week history" subtitle="How every driver did, week after week: the share of their days paid, and what they carried out of the week." />
      {weeks.length === 0 ? <div className="card"><EmptyState icon={History} title="No weeks yet" body="Weeks show here once the first one is opened." /></div> : (
        <Box padded={false} right={<div className="relative"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" /><input className="input pl-8 h-8 w-44" placeholder="Driver" value={q} onChange={(e) => setQ(e.target.value)} /></div>}
          title="Days paid each week">
          <div className="overflow-x-auto">
            <table className="w-full text-body">
              <thead>
                <tr className="text-micro uppercase tracking-wide text-fg-subtle border-b border-line">
                  <th className="px-4 py-2 text-left font-semibold">Driver</th>
                  {weeks.map((w) => <th key={w.week_start} className="px-1 py-2 text-center font-semibold whitespace-nowrap"><Link to={`/recovery?week=${w.week_start}`} className="hover:underline">{weekName(w.week_start)}</Link></th>)}
                </tr>
              </thead>
              <tbody>
                {drivers.map((d) => (
                  <tr key={d.id} className="border-b border-line last:border-0">
                    <td className="px-4 py-2 font-medium whitespace-nowrap">{d.name}</td>
                    {weeks.map((w) => {
                      const r = d.rows.get(w.week_start);
                      if (!r) return <td key={w.week_start} className="px-1 py-2 text-center text-fg-subtle">·</td>;
                      if (w.status === 'open' || !r.closing) return <td key={w.week_start} className="px-1 py-2 text-center text-caption text-fg-subtle">open</td>;
                      const due = r.closing.days_due ?? 0, paid = r.closing.days_paid ?? 0;
                      const share = due ? paid / due : 1;
                      const tone = share >= 1 ? 'bg-success/15 text-success' : share >= 0.6 ? 'bg-attention/15 text-attention' : 'bg-danger/12 text-danger';
                      return (
                        <td key={w.week_start} className="px-1 py-1.5 text-center">
                          <span title={`Paid ${rwf(r.closing.paid ?? 0)} of ${rwf(r.closing.expected ?? 0)} · carried out ${rwf(r.closing_balance ?? 0)}`} className={`inline-flex flex-col items-center justify-center rounded-md min-w-[64px] h-10 ${tone}`}>
                            <span className="text-[12px] font-semibold tabular-nums">{paid}/{due} days</span>
                            <span className="text-[10px] tabular-nums opacity-80">{(r.closing_balance ?? 0) > 0 ? `owes ${k(r.closing_balance!)}` : (r.closing_balance ?? 0) < 0 ? `+${k(-r.closing_balance!)}` : 'clear'}</span>
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-line text-caption text-fg-muted">
                  <td className="px-4 py-2 font-semibold">Collected − owners</td>
                  {weeks.map((w) => <td key={w.week_start} className={`px-1 py-2 text-center tabular-nums ${(w.summary?.margin ?? 0) < 0 ? 'text-danger' : 'text-success'}`}>{w.summary?.margin !== undefined ? k(w.summary.margin) : '—'}</td>)}
                </tr>
              </tfoot>
            </table>
          </div>
        </Box>
      )}
    </div>
  );
}
