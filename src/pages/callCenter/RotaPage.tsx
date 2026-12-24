import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, ChevronLeft, ChevronRight, Copy, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAccess } from '../../os/access';
import { ShiftSlot, SLOTS } from '../../lib/shifts';
import { entryKey, rotaDays, RotaEntry, rotaProblems, shortName, thisWeek, useRotaWeek } from '../../lib/rota';
import { kigaliToday } from '../../lib/kigali';
import { sundayOf } from '../../lib/recovery';
import { PageHeader } from '../../ui/kit';

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });

// Call Center > Shift plan: who works which shift this week. The head and
// Administration plan it here; everyone else reads it.
export default function RotaPage() {
  const access = useAccess();
  const canPlan = access.isMd || access.duties.has('route_call_center');
  const me = access.profile?.id;
  const qc = useQueryClient();
  // ?week=2027-01-03 opens that week (any day of it will do).
  const [params] = useSearchParams();
  const [week, setWeek] = useState(() => { const w = params.get('week') ?? ''; return /^\d{4}-\d{2}-\d{2}$/.test(w) && !Number.isNaN(Date.parse(w)) ? sundayOf(w) : thisWeek(); });
  const days = useMemo(() => rotaDays(week), [week]);
  const saved = useRotaWeek(week);
  const [draft, setDraft] = useState<RotaEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const people = useQuery({
    queryKey: ['cc-rota-people'],
    queryFn: async () => {
      const { data, error: e } = await supabase.from('profiles').select('id, full_name, is_active, department:departments(slug)');
      if (e) throw e;
      return ((data ?? []) as unknown as { id: string; full_name: string; is_active: boolean; department: { slug: string } | null }[])
        .filter((p) => p.department?.slug === 'call_center').sort((a, b) => a.full_name.localeCompare(b.full_name));
    },
  });
  const name = (id: string) => people.data?.find((p) => p.id === id)?.full_name.trim() ?? 'Former agent';
  const agents = (people.data ?? []).filter((p) => p.is_active);

  const entries = draft ?? saved.data?.entries ?? [];
  const before = new Set((saved.data?.entries ?? []).map(entryKey));
  const changed = !!draft && (draft.length !== before.size || draft.some((e) => !before.has(entryKey(e))));
  const problems = rotaProblems(entries, days, (id) => shortName(name(id)));
  const today = kigaliToday();

  // Closing the tab with unsaved shifts asks first.
  useEffect(() => {
    if (!changed) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [changed]);

  const go = (w: string) => {
    if (changed && !window.confirm('Leave this week without saving your changes?')) return;
    setDraft(null); setError(''); setDone(''); setWeek(w);
  };
  const edit = (next: RotaEntry[]) => { setDraft(next); setDone(''); setError(''); };
  const add = (day: string, slot: ShiftSlot, agent_id: string) => { if (agent_id) edit([...entries, { day, slot, agent_id }]); };
  const remove = (x: RotaEntry) => edit(entries.filter((e) => entryKey(e) !== entryKey(x)));

  const copyLastWeek = async () => {
    setBusy(true); setError('');
    const { data, error: e } = await supabase.from('call_center_rota').select('day, slot, agent_id').eq('week_start', addDays(week, -7));
    setBusy(false);
    if (e) { setError(e.message); return; }
    const active = new Set(agents.map((a) => a.id));
    const list = ((data ?? []) as RotaEntry[]).filter((x) => active.has(x.agent_id)).map((x) => ({ ...x, day: addDays(x.day, 7) }));
    if (!list.length) { setError('Last week has no plan to copy.'); return; }
    edit(list);
  };

  const save = async () => {
    if (!draft || !saved.data) return;
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('save_call_center_rota', { p_week: week, p_version: saved.data.version, p_entries: draft });
    setBusy(false);
    if (e) { setError(e.message); return; }
    await qc.invalidateQueries({ queryKey: ['cc-rota', week] });
    qc.invalidateQueries({ queryKey: ['cc-rota-mine'] });
    qc.invalidateQueries({ queryKey: ['cc-rota-days'] });
    setDraft(null);
    setDone('Saved. Everyone whose shifts changed is being emailed.');
  };

  const cell = (d: string, slot: ShiftSlot) => {
    const here = entries.filter((e) => e.day === d && e.slot === slot).sort((a, b) => name(a.agent_id).localeCompare(name(b.agent_id)));
    const free = agents.filter((a) => !here.some((e) => e.agent_id === a.id));
    return (
      <div className="space-y-1">
        {here.map((e) => (
          <div key={e.agent_id} className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-small ${e.agent_id === me ? 'bg-accent/15 text-accent-fg font-semibold' : 'bg-inset'}`}>
            <span className="flex-1 truncate" title={name(e.agent_id)}>{shortName(name(e.agent_id))}</span>
            {canPlan && <button onClick={() => remove(e)} disabled={busy} className="text-fg-subtle hover:text-danger" aria-label={`Remove ${name(e.agent_id)} from ${fmt(d, { weekday: 'long' })} ${slot}`}><X size={13} /></button>}
          </div>
        ))}
        {canPlan && free.length > 0 && (
          <select value="" disabled={busy || saved.isLoading} onChange={(ev) => add(d, slot, ev.target.value)} aria-label={`Add someone on ${fmt(d, { weekday: 'long' })} ${slot}`}
            className="w-full bg-transparent text-caption text-fg-subtle rounded-lg px-1.5 py-1 hover:bg-hover cursor-pointer">
            <option value="">+ Add</option>
            {free.map((a) => <option key={a.id} value={a.id}>{shortName(a.full_name)}</option>)}
          </select>
        )}
        {!canPlan && here.length === 0 && <span className="text-caption text-fg-subtle">—</span>}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader icon={CalendarDays} title="Shift plan" subtitle={canPlan ? 'Plan the week, then save once. Whoever is affected gets an email.' : 'Who works when. Your own shifts are highlighted.'} />

      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => go(addDays(week, -7))} className="btn-ghost p-2" aria-label="Previous week"><ChevronLeft size={16} /></button>
        <p className="text-body font-semibold min-w-[170px] text-center">{fmt(week, { day: 'numeric', month: 'short' })} – {fmt(days[6], { day: 'numeric', month: 'short', year: 'numeric' })}</p>
        <button onClick={() => go(addDays(week, 7))} className="btn-ghost p-2" aria-label="Next week"><ChevronRight size={16} /></button>
        {week !== thisWeek() && <button onClick={() => go(thisWeek())} className="btn-ghost">This week</button>}
        {canPlan && (
          <div className="ml-auto flex items-center gap-2">
            {entries.length === 0 && saved.isSuccess && <button onClick={copyLastWeek} disabled={busy} className="btn-secondary"><Copy size={14} /> Copy last week</button>}
            {changed && <button onClick={() => edit(saved.data?.entries ?? [])} disabled={busy} className="btn-ghost">Undo changes</button>}
            <button onClick={save} disabled={busy || !changed} className="btn-primary disabled:opacity-50">{busy ? 'Working…' : 'Save the week'}</button>
          </div>
        )}
      </div>

      {error && <p role="alert" className="text-small text-danger">{error}</p>}
      {done && <p role="status" className="text-small text-success">{done}</p>}
      {(saved.isError || people.isError) && <p role="alert" className="text-small text-danger">The plan could not be loaded. Refresh the page to try again.</p>}
      {canPlan && entries.length > 0 && problems.length > 0 && (
        <ul className="text-small text-attention space-y-0.5">{problems.slice(0, 6).map((p) => <li key={p}>{p}</li>)}</ul>
      )}

      {saved.isLoading || people.isLoading ? <div className="h-72 skeleton rounded-card" /> : (
        <>
          {/* Computer: the week side by side */}
          <div className="hidden lg:block card overflow-hidden">
            <table className="w-full table-fixed">
              <thead>
                <tr>
                  <th className="w-28" />
                  {days.map((d) => (
                    <th key={d} className={`px-2 py-3 text-left text-caption font-medium ${d === today ? 'text-accent-fg' : 'text-fg-muted'}`}>
                      {fmt(d, { weekday: 'short' })} <span className="tabular-nums">{fmt(d, { day: 'numeric' })}</span>{d === today && ' · today'}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {SLOTS.map((s) => (
                  <tr key={s.key} className="align-top border-t border-line-muted">
                    <th className="px-4 py-3 text-left"><span className="block text-small font-semibold">{s.label}</span><span className="block text-caption font-normal text-fg-subtle">{s.hours}</span></th>
                    {days.map((d) => <td key={d} className="px-1.5 py-2.5">{cell(d, s.key)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Phone: one day after the other */}
          <div className="lg:hidden space-y-3">
            {days.map((d) => (
              <section key={d} className="card p-4">
                <h2 className="text-body font-semibold mb-2">{fmt(d, { weekday: 'long', day: 'numeric', month: 'short' })}{d === today && <span className="text-accent-fg"> · today</span>}</h2>
                <div className="space-y-3">
                  {SLOTS.map((s) => <div key={s.key} className="grid grid-cols-[92px_1fr] gap-3"><div><p className="text-small">{s.label}</p><p className="text-micro text-fg-subtle">{s.hours}</p></div>{cell(d, s.key)}</div>)}
                </div>
              </section>
            ))}
          </div>
          {canPlan && agents.length > 0 && (
            <p className="text-small text-fg-muted">Shifts each: {agents.map((a) => `${shortName(a.full_name)} ${entries.filter((e) => e.agent_id === a.id).length}`).join(' · ')}</p>
          )}
        </>
      )}
    </div>
  );
}
