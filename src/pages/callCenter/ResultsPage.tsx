import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { useAccess } from '../../os/access';
import AssignTaskModal from '../../components/AssignTaskModal';
import { Profile, supabase } from '../../lib/supabase';
import { kFormat, kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { useCallCenterPeople } from '../../lib/callCenterPeople';
import { AREA, inSentence, KIND, num, scoreTone, useCheckIns, usePromises, useScores, WeekScore } from '../../lib/checkIns';
import { SLOTS } from '../../lib/shifts';
import { shortName, useMyRota } from '../../lib/rota';
import { Label } from '../../ui/kit';
import { simpleButton, SimplePage, SimpleSection } from '../../ui/simple';
import { FirstDaysOf, NewPeople } from '../../components/firstDays/FirstDays';
import { PromiseList } from './CheckInsPage';

const wk = (d: string) => kFormat(`${d}T12:00:00Z`, 'en-GB', { day: 'numeric', month: 'short' });

/** The score by part. A part with nothing to count this week is said so, not scored. */
export function ScoreDetail({ s, areas = AREA }: { s: WeekScore; areas?: typeof AREA }) {
  return (
    <ul className="divide-y divide-line border-b border-line">
      {s.lines.map((l) => (
        <li key={l.key} className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_130px_110px_90px] items-center gap-x-6 gap-y-1 py-3.5">
          <div><p className="font-medium">{l.label}</p><p className="text-[14px] text-fg-muted">{areas[l.area]}</p></div>
          <span className="tabular-nums text-right sm:text-left">{l.total === null ? num(l.have) : l.total === 0 ? 'Nothing to count' : `${num(l.have)} of ${num(l.total)}`}</span>
          <span className="hidden sm:block">{l.total ? <span aria-hidden className="block h-1.5 rounded-full bg-line overflow-hidden"><span className={`block h-full ${l.ok ? 'bg-success' : 'bg-danger'}`} style={{ width: `${Math.min(100, (l.have / l.total) * 100)}%` }} /></span> : null}</span>
          <span className="text-fg-muted text-[14px] tabular-nums sm:text-right">{l.points === null || !l.max ? '' : `${l.points} of ${l.max}`}</span>
        </li>
      ))}
    </ul>
  );
}
export const ScorePill = ({ s }: { s: WeekScore | undefined }) => (!s ? null : <Label tone={s.learning ? 'neutral' : scoreTone(s.score)}>{s.score === null ? 'No score yet' : `${s.score} of 100`}</Label>);

export function Weeks({ weeks, picked, onPick }: { weeks: WeekScore[]; picked: number; onPick: (i: number) => void }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Week">
      {weeks.map((w, i) => (
        <button key={w.week} type="button" aria-pressed={i === picked} onClick={() => onPick(i)}
          className={`min-h-[44px] px-4 rounded-[10px] border text-[15px] ${i === picked ? 'border-accent bg-accent-muted font-semibold' : 'border-line hover:bg-hover'}`}>
          {i === 0 ? 'This week' : i === 1 ? 'Last week' : `From ${wk(w.week)}`} <b className="tabular-nums ml-1">{w.score ?? 'none'}</b>
        </button>
      ))}
    </div>
  );
}

export default function ResultsPage() {
  const { profile } = useAuth();
  const a = useAccess();
  const [params] = useSearchParams();
  const leads = a.isMd || a.duties.has('route_call_center');
  const who = leads ? params.get('p') : profile?.id ?? null;
  return who ? <Person key={who} id={who} leads={leads} isMd={a.isMd} /> : <Team />;
}

function Team() {
  const people = useCallCenterPeople();
  const [i, setI] = useState(0);
  const scores = useScores(null, 4);
  const w = scores.data?.[i];
  const prev = scores.data?.[i + 1];
  const up = w?.score != null && prev?.score != null ? w.score - prev.score : null;
  return (
    <SimplePage over={`Call Center results${people.headName ? `, led by ${people.headName}` : ''}`} title={w ? (w.score === null ? 'Nothing to count yet this week' : `${w.score} of 100`) : 'Counting the week'}>
      {scores.error && <p role="alert" className="text-danger">The results could not be loaded. Reload in a moment.</p>}
      {scores.data && w && (
        <section className="-mt-6">
          <p className="text-fg-muted mb-5">{w.learning ? 'Learning weeks: the numbers show, but they do not count yet. ' : ''}{up === null ? '' : up === 0 ? 'The same as the week before.' : `${Math.abs(up)} ${up > 0 ? 'more' : 'less'} than the week before.`} Good from 80, to improve from 60.</p>
          <Weeks weeks={scores.data} picked={i} onPick={setI} />
          <div className="mt-6"><ScoreDetail s={w} /></div>
        </section>
      )}
      <NewPeople name={people.name} />
      <SimpleSection title="Each agent this week">
        <ul className="divide-y divide-line border-b border-line">
          {people.agents.map((p) => <AgentRow key={p.id} id={p.id} full={p.full_name} role={p.responsibility_label} />)}
        </ul>
      </SimpleSection>
    </SimplePage>
  );
}
function AgentRow({ id, full, role }: { id: string; full: string; role: string | null }) {
  const s = useScores(id, 1).data?.[0];
  return (
    <li><Link to={`/call-center/results?p=${id}`} className="flex flex-wrap items-center gap-x-6 gap-y-1 py-4 min-h-[44px] rounded-[8px] hover:bg-hover">
      <span className="w-48"><span className="block font-semibold">{shortName(full)}</span><span className="block text-[14px] text-fg-muted">{role ?? 'Call Center agent'}</span></span>
      <span className="flex-1 min-w-[200px] text-fg-muted text-[15px]">{s?.lines.filter((l) => l.total && !l.ok).map((l) => `${inSentence(l.label)} ${l.have} of ${l.total}`).join(', ') || (s ? 'Nothing below the goal' : '')}</span>
      <ScorePill s={s} />
    </Link></li>
  );
}

function Person({ id, leads, isMd }: { id: string; leads: boolean; isMd: boolean }) {
  const { profile } = useAuth();
  const people = useCallCenterPeople();
  const [i, setI] = useState(0);
  const [giving, setGiving] = useState(false);
  const today = kigaliToday();
  const scores = useScores(id, 4);
  const w = scores.data?.[i];
  const rota = useMyRota(id, today);
  const meetings = useCheckIns(shiftDay(today, -60));
  const promises = usePromises(shiftDay(today, -30), 'call_center');
  const tasks = useQuery({
    queryKey: ['person-tasks', id, today],
    queryFn: async () => {
      const { data, error } = await supabase.from('tasks').select('id, title, date, completed, due_time, review_status, review_note').eq('user_id', id).gte('date', shiftDay(today, -7)).order('date', { ascending: false }).limit(60);
      if (error) throw error;
      return (data ?? []) as { id: string; title: string; date: string; completed: boolean; due_time: string | null; review_status: string | null; review_note: string | null }[];
    },
  });
  const p = people.full(id);
  const me = id === profile?.id;
  // A new colleague's step: they looked at their own score.
  const seen = me && !!scores.data;
  useEffect(() => { if (seen) void supabase.rpc('saw_my_score').then(() => undefined); }, [seen]);
  const mine = (meetings.data ?? []).filter((c) => c.agent_id === id);
  const theirs = (promises.data ?? []).filter((x) => x.owner_id === id);
  return (
    <SimplePage over={leads ? <Link to="/call-center/results" className="inline-flex items-center gap-1.5 min-h-[44px] hover:text-fg"><ArrowLeft size={16} /> The whole team</Link> : 'Your results'} title={me ? 'My results' : people.name(id)}>
      <div className="-mt-6 flex flex-wrap items-center gap-3">
        <p className="flex-1 min-w-[200px] text-fg-muted">{p?.responsibility_label ?? 'Call Center agent'}. {w?.learning ? 'Learning weeks: the numbers show, but they do not count yet.' : 'Good from 80, to improve from 60.'}</p>
        {leads && !me && p && <button type="button" className={simpleButton} onClick={() => setGiving(true)}>Give a task</button>}
      </div>
      {leads && !me && <FirstDaysOf id={id} isMd={isMd} first={people.name(id)} />}
      {scores.error ? <p role="alert" className="text-danger">The results could not be loaded. Reload in a moment.</p> : scores.data && w ? <section><Weeks weeks={scores.data} picked={i} onPick={setI} /><div className="mt-6"><ScoreDetail s={w} /></div></section> : <div className="h-60 skeleton rounded-[10px]" />}
      {theirs.length > 0 && <SimpleSection title="Promises"><PromiseList items={theirs.slice(0, 8)} name={people.name} me={profile?.id} /></SimpleSection>}
      <SimpleSection title="Next shifts">
        <ul className="divide-y divide-line border-b border-line">
          {(rota.data ?? []).map((e) => <li key={`${e.day}${e.slot}`} className="flex flex-wrap gap-x-6 py-3"><span className="w-40 font-medium">{e.day === today ? 'Today' : kFormat(`${e.day}T12:00:00Z`, 'en-GB', { weekday: 'long', day: 'numeric', month: 'short' })}</span><span>{SLOTS.find((x) => x.key === e.slot)!.label} {SLOTS.find((x) => x.key === e.slot)!.hours}</span></li>)}
          {rota.data?.length === 0 && <li className="py-3 text-fg-muted">No shift is planned.</li>}
        </ul>
      </SimpleSection>
      <SimpleSection title="Tasks of the last week">
        <ul className="divide-y divide-line border-b border-line">
          {(tasks.data ?? []).map((t) => <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3"><span className="w-24 text-fg-muted text-[14px]">{wk(t.date)}</span><span className="flex-1 min-w-[180px]">{t.title}{t.review_note && <span className="block text-[14px] text-fg-muted">{t.review_note}</span>}</span><Label tone={t.completed ? 'success' : t.date < today ? 'danger' : 'neutral'}>{t.completed ? 'Done' : t.date < today ? 'Not done' : 'Open'}</Label></li>)}
          {tasks.data?.length === 0 && <li className="py-3 text-fg-muted">No tasks this week.</li>}
        </ul>
      </SimpleSection>
      {mine.length > 0 && <SimpleSection title="Meetings"><ul className="divide-y divide-line border-b border-line">{mine.slice(0, 10).map((c) => <li key={c.id}><Link to={`/call-center/meetings?m=${c.id}`} className="flex gap-6 py-3 min-h-[44px] items-center hover:bg-hover rounded-[8px]"><span className="w-24 text-fg-muted text-[14px]">{wk(c.day)}</span><span className="flex-1 font-medium">{KIND[c.kind].title}</span><span className="text-[14px] text-fg-muted">{c.status === 'open' ? 'Open now' : 'Finished'}</span></Link></li>)}</ul></SimpleSection>}
      {giving && p && <AssignTaskModal open onClose={() => setGiving(false)} employees={[p as unknown as Profile]} defaultUserId={id} onAssigned={() => void tasks.refetch()} />}
    </SimplePage>
  );
}
