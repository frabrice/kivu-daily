import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Check, RotateCcw, Search, Sparkles, X } from 'lucide-react';
import { supabase, Driver } from '../../lib/supabase';
import { driverTermsLabel, shiftDay } from '../../lib/fleet';
import { todayStr } from '../../lib/utils';
import { Box, EmptyState, Label, PageHeader, rwf } from '../../ui/kit';
import Modal from '../../components/Modal';
import DateInput from '../../components/DateInput';

// Start drivers afresh (MD, 6 Dec 2026): the driver stays, their old money
// records move to an archive, and a new contract starts on the chosen day
// with nothing paid and nothing owed. See migration 20261207080000.

interface Model { key: string; label: string; daily_rate: number; active: boolean }
interface Preview { driver_id: string; deposits: number; deposits_total: number; fines: number; finance_rows: number; pauses: number; calls: number }
interface FreshStart { id: string; driver_id: string; start_date: string; model: string; daily_rate: number; counts: Record<string, number>; created_at: string; undone_at: string | null }

const WORKING = ['active', 'ready', 'flagged'];
const nextMonday = (today: string) => {
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
  return shiftDay(today, dow === 1 ? 0 : (8 - dow) % 7 || 7);
};

export default function FreshStartPage() {
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const only = params.get('driver');
  const [start, setStart] = useState(nextMonday(todayStr()));
  const [model, setModel] = useState('solo_car');
  const [q, setQ] = useState('');
  const [showAll, setShowAll] = useState(!!only);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<Record<string, string>>({});

  const { data, isLoading } = useQuery({
    queryKey: ['fresh-start'],
    queryFn: async () => {
      const [d, v, m, f] = await Promise.all([
        supabase.from('drivers').select('id, full_name, phone, stage, vehicle_id, model, shift, start_date, contract_status').order('full_name'),
        supabase.from('vehicles').select('id, plate_number'),
        supabase.from('driver_models').select('key, label, daily_rate, active').order('sort'),
        supabase.from('driver_fresh_starts').select('id, driver_id, start_date, model, daily_rate, counts, created_at, undone_at').order('created_at', { ascending: false }),
      ]);
      const drivers = (d.data ?? []) as Driver[];
      const p = await supabase.rpc('driver_fresh_start_preview', { p_drivers: drivers.map((x) => x.id) });
      return {
        drivers, plates: new Map(((v.data ?? []) as { id: string; plate_number: string }[]).map((x) => [x.id, x.plate_number])),
        models: (m.data ?? []) as Model[], starts: (f.data ?? []) as FreshStart[],
        preview: new Map(((p.data ?? []) as Preview[]).map((x) => [x.driver_id, x])),
      };
    },
  });

  const drivers = data?.drivers ?? [];
  const defaultPick = useMemo(() => new Set(only ? [only] : drivers.filter((d) => d.vehicle_id && WORKING.includes(d.stage)).map((d) => d.id)), [drivers, only]);
  const sel = picked ?? defaultPick;
  const toggle = (id: string) => { const n = new Set(sel); if (n.has(id)) n.delete(id); else n.add(id); setPicked(n); };
  const chosenModel = data?.models.find((m) => m.key === model);
  const lastStart = (id: string) => data?.starts.find((s) => s.driver_id === id && !s.undone_at);

  const list = drivers.filter((d) => (showAll || (d.vehicle_id && WORKING.includes(d.stage)) || sel.has(d.id))
    && (!q || `${d.full_name} ${d.phone ?? ''} ${d.vehicle_id ? data?.plates.get(d.vehicle_id) ?? '' : ''}`.toLowerCase().includes(q.toLowerCase())));
  const chosen = drivers.filter((d) => sel.has(d.id));
  const totals = chosen.reduce((s, d) => {
    const p = data?.preview.get(d.id);
    return { payments: s.payments + (p?.deposits ?? 0), money: s.money + Number(p?.deposits_total ?? 0), fines: s.fines + (p?.fines ?? 0) };
  }, { payments: 0, money: 0, fines: 0 });

  const run = async () => {
    setRunning(true);
    const batch = crypto.randomUUID();
    const out: Record<string, string> = {};
    for (const d of chosen) {
      const { error } = await supabase.rpc('driver_fresh_start', { p_driver: d.id, p_start: start, p_model: model, p_batch: batch });
      out[d.id] = error ? error.message : 'ok';
      setResults({ ...out });
    }
    setRunning(false);
    setConfirming(false);
    setPicked(new Set(chosen.filter((d) => out[d.id] !== 'ok').map((d) => d.id)));
    qc.invalidateQueries();
  };

  const undo = async (s: FreshStart) => {
    const name = drivers.find((d) => d.id === s.driver_id)?.full_name ?? 'this driver';
    if (!window.confirm(`Undo the fresh start of ${name}? Their old payments, fines and terms come back.`)) return;
    const { error } = await supabase.rpc('driver_fresh_start_undo', { p_id: s.id });
    if (error) window.alert(error.message);
    qc.invalidateQueries();
  };

  const done = Object.values(results).filter((r) => r === 'ok').length;
  const failed = Object.entries(results).filter(([, r]) => r !== 'ok');

  return (
    <div className="space-y-4 animate-fade-in pb-20">
      <PageHeader icon={Sparkles} title="Start drivers afresh"
        subtitle="The driver stays. Their old payments, fines and days off move to an archive, and a new contract starts on the day you pick, with nothing paid and nothing owed." />

      <Box>
        <div className="flex flex-wrap items-end gap-4">
          <label className="space-y-1">
            <span className="block text-caption font-medium text-fg-muted">They start on</span>
            <DateInput value={start} onChange={setStart} />
          </label>
          <label className="space-y-1">
            <span className="block text-caption font-medium text-fg-muted">On</span>
            <select className="input" value={model} onChange={(e) => setModel(e.target.value)}>
              {(data?.models ?? []).filter((m) => m.active).map((m) => <option key={m.key} value={m.key}>{m.label} · {Number(m.daily_rate).toLocaleString()} a day</option>)}
            </select>
          </label>
          <p className="text-caption text-fg-muted flex-1 min-w-[220px]">
            From {start} each of them owes {chosenModel ? rwf(Number(chosenModel.daily_rate)) : '…'} for every working day, paid the day before as usual.
          </p>
        </div>
      </Box>

      {done > 0 && (
        <div className="rounded-card border border-success/40 bg-success/5 px-4 py-3 text-body flex items-center gap-2">
          <Check size={16} className="text-success" /> {done} {done === 1 ? 'driver starts' : 'drivers start'} afresh on {start}.
          {failed.length > 0 && <span className="text-danger">{failed.length} could not: see the list.</span>}
        </div>
      )}

      <Box padded={false} title={<span>Drivers <span className="text-fg-subtle font-normal">· {sel.size} chosen</span></span>}
        right={
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
              <input className="input pl-8 h-8 w-48" placeholder="Find a driver" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <button className="btn-ghost" onClick={() => setShowAll((s) => !s)}>{showAll ? 'Only drivers with a car' : 'Show every driver'}</button>
          </div>
        }>
        {isLoading ? <div className="p-4 space-y-2">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-12 rounded-lg" />)}</div> : list.length === 0 ? (
          <EmptyState title="No drivers here" />
        ) : (
          <table className="w-full text-body">
            <thead>
              <tr className="text-left text-micro uppercase tracking-wide text-fg-subtle border-b border-line">
                <th className="w-10 px-4 py-2"><input type="checkbox" aria-label="Choose all" checked={list.every((d) => sel.has(d.id))} onChange={(e) => setPicked(new Set(e.target.checked ? [...sel, ...list.map((d) => d.id)] : [...sel].filter((id) => !list.some((d) => d.id === id))))} /></th>
                <th className="px-2 py-2 font-semibold">Driver</th>
                <th className="px-2 py-2 font-semibold hidden md:table-cell">Now</th>
                <th className="px-4 py-2 font-semibold text-right">Goes to the archive</th>
              </tr>
            </thead>
            <tbody>
              {list.map((d) => {
                const p = data?.preview.get(d.id);
                const last = lastStart(d.id);
                const r = results[d.id];
                return (
                  <tr key={d.id} onClick={() => toggle(d.id)} className={`border-b border-line last:border-0 cursor-pointer ${sel.has(d.id) ? 'bg-brand/5' : 'hover:bg-hover/50'}`}>
                    <td className="px-4 py-2.5"><input type="checkbox" checked={sel.has(d.id)} onChange={() => toggle(d.id)} onClick={(e) => e.stopPropagation()} aria-label={`Choose ${d.full_name}`} /></td>
                    <td className="px-2 py-2.5">
                      <p className="font-medium">{d.full_name}</p>
                      <p className="text-caption text-fg-muted">{d.vehicle_id ? data?.plates.get(d.vehicle_id) : 'No car'}{last ? ` · started afresh ${last.start_date}` : ''}</p>
                      {r && r !== 'ok' && <p className="text-caption text-danger mt-0.5">{r}</p>}
                    </td>
                    <td className="px-2 py-2.5 hidden md:table-cell text-fg-muted">
                      {driverTermsLabel(d)} <span className="text-fg-subtle">· {d.stage}</span>
                    </td>
                    <td className="px-4 py-2.5 text-right text-fg-muted tabular-nums">
                      {r === 'ok' ? <Label tone="success" icon={Check}>Done</Label>
                        : p && (p.deposits || p.fines || p.pauses) ? (
                          <span>{p.deposits} payments · {rwf(Number(p.deposits_total))}{p.fines ? ` · ${p.fines} fines` : ''}</span>
                        ) : <span className="text-fg-subtle">Nothing</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Box>

      {(data?.starts ?? []).some((s) => !s.undone_at) && (
        <Box title="Started afresh" icon={Archive} padded={false}>
          <ul className="divide-y divide-line">
            {data!.starts.filter((s) => !s.undone_at).slice(0, 50).map((s) => (
              <li key={s.id} className="flex items-center gap-3 px-4 py-2.5">
                <div className="flex-1 min-w-0">
                  <p className="font-medium truncate">{drivers.find((d) => d.id === s.driver_id)?.full_name ?? 'Driver'}</p>
                  <p className="text-caption text-fg-muted">From {s.start_date} · {Number(s.daily_rate).toLocaleString()} a day · archived {s.counts?.driver_deposits ?? 0} payments, {s.counts?.driver_fines ?? 0} fines</p>
                </div>
                <button className="btn-ghost" onClick={() => undo(s)}><RotateCcw size={14} /> Undo</button>
              </li>
            ))}
          </ul>
        </Box>
      )}

      {/* The action, always in reach */}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[min(640px,calc(100vw-2rem))]">
        <div className="card shadow-2xl flex items-center gap-3 px-4 py-3">
          <p className="flex-1 text-body"><b>{sel.size}</b> {sel.size === 1 ? 'driver' : 'drivers'} · start {start}</p>
          {picked && <button className="btn-ghost" onClick={() => setPicked(null)}><X size={14} /> Reset</button>}
          <button className="btn-primary" disabled={sel.size === 0 || running} onClick={() => setConfirming(true)}><Sparkles size={14} /> Start afresh</button>
        </div>
      </div>

      <Modal open={confirming} onClose={() => !running && setConfirming(false)} title={`Start ${sel.size} ${sel.size === 1 ? 'driver' : 'drivers'} afresh?`}>
        <div className="space-y-3 text-body">
          <p>From <b>{start}</b> they are on <b>{chosenModel?.label}</b> at <b>{chosenModel ? rwf(Number(chosenModel.daily_rate)) : ''}</b> a day, with nothing paid and nothing owed.</p>
          <p className="text-fg-muted">Moved to the archive: {totals.payments} payments ({rwf(totals.money)}), {totals.fines} fines, their days off and payment calls, and the Finance rows those made. You can undo each one from this page.</p>
          {running && <p className="text-caption text-fg-muted">Working… {Object.keys(results).length} of {sel.size}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button className="btn-secondary" disabled={running} onClick={() => setConfirming(false)}>Cancel</button>
            <button className="btn-primary" disabled={running} onClick={() => { setResults({}); run(); }}>{running ? 'Starting…' : 'Yes, start afresh'}</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
