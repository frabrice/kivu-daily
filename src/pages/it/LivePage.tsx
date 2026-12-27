import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import { useItAct } from '../../lib/itDesk';
import { Loading, NotLoaded } from '../../components/fleetMoney/parts';
import { SimplePage, SimpleSection } from '../../ui/simple';

interface Job { id: number; title: string; product_key: string | null; live_check: 'live' | 'working' | 'not_yet' | null; live_hint: string | null }
const ORDER = ['rider', 'driver', 'kids', 'prestige', 'owner', 'explore', 'mrkivu', 'platform', 'tahura'];
const NAME: Record<string, string> = { rider: 'Kivu Rider', driver: 'Kivu Driver', kids: 'Kivu Kids', prestige: 'Kivu Prestige', owner: 'Kivu Owner', explore: 'Kivu Explore', mrkivu: 'Mr. Kivu', platform: 'Behind the apps', tahura: 'Tahura' };
const SAY = [['live', 'Live'], ['working', 'Being built'], ['not_yet', 'Not yet']] as const;

/** One press for each job: what is really live (MD, 27 Dec 2026). */
export default function LivePage() {
  const q = useQuery({
    queryKey: ['it-live'], queryFn: async () => {
      const { data, error } = await supabase.from('it_issues').select('id, title, product_key, live_check, live_hint').or('status.not.in.(done,wont_do),live_check.not.is.null').order('id');
      if (error) throw error; return data as Job[];
    },
  });
  const { busy, error, act } = useItAct();
  const [now, setNow] = useState<Record<number, Job['live_check']>>({});
  const jobs = (q.data ?? []).map((j) => ({ ...j, live_check: j.id in now ? now[j.id] : j.live_check }));
  const left = jobs.filter((j) => !j.live_check).length;
  const groups = [...ORDER, ...new Set(jobs.map((j) => j.product_key ?? 'other').filter((k) => !ORDER.includes(k)))].map((k) => ({ k, l: jobs.filter((j) => (j.product_key ?? 'other') === k) })).filter((g) => g.l.length);
  const mark = async (j: Job, s: NonNullable<Job['live_check']>) => { const was = j.live_check; setNow((x) => ({ ...x, [j.id]: s })); if (!(await act(String(j.id), 'it_mark', { p_issue: j.id, p_state: s }))) setNow((x) => ({ ...x, [j.id]: was })); };
  return (
    <SimplePage over="One press for each. Kivu Daily then marks it under Baptiste’s work." title={!q.data ? 'What is live?' : left ? `What is live? ${left} to answer.` : 'Everything is answered.'}>
      {error && <p role="alert" className="-mt-6 text-danger font-medium">{error}</p>}
      {!q.data ? (q.error ? <NotLoaded /> : <Loading />) : groups.map((g) => (
        <SimpleSection key={g.k} title={NAME[g.k] ?? 'Other'} right={<span className="text-[14px] text-fg-muted">{g.l.filter((j) => j.live_check).length} of {g.l.length} answered</span>}>
          <ul className="divide-y divide-line border-b border-line">{g.l.map((j) => (
            <li key={j.id} className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-center py-4">
              <div className="min-w-0"><p id={`j${j.id}`} className="font-medium">{j.title}</p>{j.live_hint && <p className="text-[14px] text-fg-muted">{j.live_hint}</p>}</div>
              <div role="group" aria-labelledby={`j${j.id}`} className="grid grid-cols-3 rounded-[12px] border border-line overflow-hidden">{SAY.map(([s, l]) => (
                <button key={s} type="button" aria-pressed={j.live_check === s} disabled={busy === String(j.id)} onClick={() => void mark(j, s)} className={`min-h-[44px] px-3.5 text-[15px] whitespace-nowrap border-l first:border-l-0 border-line ${j.live_check === s ? (s === 'live' ? 'bg-accent-emphasis text-white font-semibold' : 'bg-inset font-semibold') : 'hover:bg-hover'}`}>{l}</button>))}</div>
            </li>))}</ul>
        </SimpleSection>))}
    </SimplePage>
  );
}
