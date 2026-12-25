import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, Lock, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { useAccess } from '../../os/access';
import DateInput from '../../components/DateInput';
import { supabase } from '../../lib/supabase';
import { kFormat, kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { shortName, thisWeek, useRotaDays } from '../../lib/rota';
import { useCallCenterPeople } from '../../lib/callCenterPeople';
import { CheckIn, CheckInKind, errorText, KIND, kindOf, num, privateDue, PROMISE_LABEL, PromiseRow, promiseState, questionsOf, turnToday, useCheckIn, useCheckIns, usePromises } from '../../lib/checkIns';
import { useNewPeople } from '../../lib/firstDays';
import { Label } from '../../ui/kit';
import { simpleButton, SimplePage, SimpleSection } from '../../ui/simple';

const day = (d: string, long = false) => kFormat(`${d}T12:00:00Z`, 'en-GB', { weekday: long ? 'long' : 'short', day: 'numeric', month: long ? 'long' : 'short' });
const PROMISE_TONE = { kept: 'success', late: 'attention', broken: 'danger', open: 'neutral' } as const;

export default function CheckInsPage() {
  const [params, setParams] = useSearchParams();
  const id = params.get('m');
  return id ? <Meeting key={id} id={id} onBack={() => setParams({})} /> : <Meetings onOpen={(m) => setParams({ m })} />;
}

// ------------------------------------------------------------ the list
function Meetings({ onOpen }: { onOpen: (id: string) => void }) {
  const { profile } = useAuth();
  const a = useAccess();
  const qc = useQueryClient();
  const today = kigaliToday();
  const leads = a.isMd || a.duties.has('route_call_center');
  const list = useCheckIns(shiftDay(today, -90));
  const promises = usePromises(shiftDay(today, -30), 'call_center');
  const people = useCallCenterPeople();
  const week = thisWeek();
  const rota = useRotaDays(week, shiftDay(week, 6));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [other, setOther] = useState('');

  const name = (id: string | null) => (id ? people.name(id) : '');
  const start = async (kind: CheckInKind, agent: string | null) => {
    setBusy(kind); setError('');
    const { data, error: e } = await supabase.rpc('start_check_in', { p_kind: kind, p_agent: agent });
    setBusy('');
    if (e || !data) { setError(errorText(e, 'The meeting could not be opened.')); return; }
    await qc.invalidateQueries({ queryKey: ['check-ins'] });
    onOpen(data as string);
  };

  const all = list.data ?? [];
  const agents = people.agents.map((p) => p.id);
  const turn = rota.data && list.data ? turnToday(agents, rota.data, all) : null;
  const metThisWeek = new Set(all.filter((c) => c.kind === 'agent' && c.status === 'done' && c.day >= week).map((c) => c.agent_id));
  // A new colleague at the end of their two weeks comes first.
  const ending = (useNewPeople(a.isMd).data ?? []).find((p) => p.until && p.until <= today && !all.some((c) => c.kind === 'private' && c.agent_id === p.profile_id && c.day >= (p.decided_on ?? p.started_on!)))?.profile_id;
  const priv = ending ?? privateDue(agents, all)[0] ?? null;
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
  const last = (kind: CheckInKind) => all.find((c) => c.kind === kind)?.day ?? '';
  const todays = all.filter((c) => c.day === today);
  const plan: { kind: CheckInKind; agent: string | null; note: string }[] = leads ? [
    { kind: 'daily' as const, agent: null, note: `${KIND.daily.minutes}. ${people.headName || 'The head'} fills in the form.` },
    ...(turn ? [{ kind: 'agent' as const, agent: turn, note: `${KIND.agent.minutes}. ${name(turn)} fills in the form.` }] : []),
    ...(dow === 6 ? [{ kind: 'weekly' as const, agent: null, note: `${KIND.weekly.minutes}. The week, each agent, and next week.` }] : []),
    ...(last('monthly') < shiftDay(today, -27) && (dow === 6 || !!last('monthly')) ? [{ kind: 'monthly' as const, agent: null, note: `${KIND.monthly.minutes}. The last four weeks.` }] : []),
    ...(a.isMd && priv ? [{ kind: 'private' as const, agent: priv, note: `Once a month. Only you and ${name(priv)} can read it.` }] : []),
  ].filter((p) => !todays.some((c) => c.kind === p.kind && c.agent_id === p.agent)) : [];
  const titleOf = (kind: CheckInKind, agent: string | null) => (agent && agent !== profile?.id ? `${KIND[kind].title === KIND.agent.title ? 'Weekly meeting' : KIND[kind].title} with ${name(agent)}` : KIND[kind].title);
  const openPromises = (promises.data ?? []).filter((p) => promiseState(p) === 'open' || promiseState(p) === 'broken');

  return (
    <SimplePage over="Call Center meetings" title={leads ? 'Today’s meetings' : 'Your meetings'}>
      {(error || list.error) && <p role="alert" className="text-danger -mt-6">{error || 'The meetings could not be loaded. Reload in a moment.'}</p>}
      <SimpleSection title={leads ? 'To hold today' : 'Open now'}>
        {list.isLoading || people.loading ? <div className="h-24 skeleton rounded-[10px]" /> : (
          <ul className="divide-y divide-line border-b border-line">
            {all.filter((c) => c.status === 'open').map((c) => (
              <li key={c.id} className="flex items-center gap-4 py-[18px]">
                <div className="flex-1 min-w-0"><p className="font-medium">{titleOf(c.kind, c.agent_id)}</p><p className="text-[14px] text-fg-muted">{c.day === today ? `Started at ${kFormat(c.started_at, 'en-GB', { hour: '2-digit', minute: '2-digit' })}.` : `From ${day(c.day)}, not finished.`} {c.recorder_id === profile?.id ? 'You fill in the form.' : `${name(c.recorder_id)} fills in the form.`}</p></div>
                <button type="button" className={simpleButton} onClick={() => onOpen(c.id)}>Open</button>
              </li>
            ))}
            {plan.map((p) => (
              <li key={p.kind} className="flex items-center gap-4 py-[18px]">
                <div className="flex-1 min-w-0"><p className="font-medium flex items-center gap-2">{titleOf(p.kind, p.agent)}{p.kind === 'private' && <Lock size={14} aria-label="Private" className="text-fg-muted" />}</p><p className="text-[14px] text-fg-muted">{p.note}</p></div>
                <button type="button" className={simpleButton} disabled={!!busy} onClick={() => start(p.kind, p.agent)}>{busy === p.kind ? 'Opening' : 'Start'}</button>
              </li>
            ))}
            {!plan.length && !all.some((c) => c.status === 'open') && <li className="py-4 text-fg-muted">{leads ? 'Every meeting of today is done.' : 'No meeting is open. The form appears here when Administration or the head starts it.'}</li>}
          </ul>
        )}
        {leads && !people.loading && (
          <div className="mt-4 flex flex-wrap items-center gap-3 text-[15px]">
            <label htmlFor="other-meeting" className="text-fg-muted">Another meeting</label>
            <select id="other-meeting" className="input w-auto" value={other} onChange={(e) => setOther(e.target.value)}>
              <option value="">Choose</option>
              {people.agents.map((p) => <option key={p.id} value={`agent:${p.id}`}>With {shortName(p.full_name)}, and the head</option>)}
              {a.isMd && people.agents.map((p) => <option key={p.id} value={`private:${p.id}`}>Private with {shortName(p.full_name)}</option>)}
              <option value="weekly:">Weekly review</option><option value="monthly:">Monthly review</option>
            </select>
            {other && <button type="button" className={simpleButton} disabled={!!busy} onClick={() => { const [k, id] = other.split(':'); void start(k as CheckInKind, id || null); }}>Start</button>}
          </div>
        )}
      </SimpleSection>

      {leads && people.agents.length > 0 && list.data && (
        <SimpleSection title="Met this week" right={<span className="text-fg-muted tabular-nums">{metThisWeek.size} of {people.agents.length}</span>}>
          <ul className="flex flex-wrap gap-2 pt-2">
            {people.agents.map((p) => <li key={p.id}><Label tone={metThisWeek.has(p.id) ? 'success' : 'neutral'} icon={metThisWeek.has(p.id) ? Check : undefined}>{shortName(p.full_name)}{metThisWeek.has(p.id) ? '' : ', not yet'}</Label></li>)}
          </ul>
        </SimpleSection>
      )}

      {openPromises.length > 0 && (
        <SimpleSection title="Promises still open">
          <PromiseList items={openPromises} name={name} me={profile?.id} />
        </SimpleSection>
      )}

      <SimpleSection title="Finished meetings">
        <ul className="divide-y divide-line border-b border-line">
          {all.filter((c) => c.status === 'done').slice(0, 30).map((c) => (
            <li key={c.id}><button type="button" onClick={() => onOpen(c.id)} className="w-full text-left flex flex-wrap items-center gap-x-4 gap-y-1 py-3.5 min-h-[44px] hover:bg-hover rounded-[8px]">
              <span className="w-28 text-fg-muted tabular-nums">{day(c.day)}</span><span className="flex-1 min-w-[180px] font-medium">{titleOf(c.kind, c.agent_id)}</span>
              <span className="text-[14px] text-fg-muted">{(promises.data ?? []).filter((p) => p.check_in_id === c.id).map((p) => PROMISE_LABEL[promiseState(p)]).join(', ')}</span></button></li>
          ))}
          {!all.some((c) => c.status === 'done') && <li className="py-4 text-fg-muted">No meeting is finished yet.</li>}
        </ul>
      </SimpleSection>
    </SimplePage>
  );
}

export function PromiseList({ items, name, me }: { items: PromiseRow[]; name: (id: string) => string; me?: string }) {
  const qc = useQueryClient();
  const tick = async (p: PromiseRow) => { await supabase.rpc('tick_promise', { p_id: p.id, p_done: !p.done_at }); await qc.invalidateQueries({ queryKey: ['check-in-promises'] }); };
  return (
    <ul className="divide-y divide-line border-b border-line">
      {items.map((p) => {
        const st = promiseState(p);
        return (
          <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3.5">
            <div className="flex-1 min-w-[200px]"><p className="font-medium">{p.text}</p><p className="text-[14px] text-fg-muted">{p.owner_id === me ? 'You' : name(p.owner_id)}, by {day(p.due)}</p></div>
            {!p.task_id && p.owner_id === me && <button type="button" className={simpleButton} onClick={() => tick(p)}>{p.done_at ? 'Not done yet' : 'Done'}</button>}
            <Label tone={PROMISE_TONE[st]}>{PROMISE_LABEL[st]}</Label>
          </li>
        );
      })}
    </ul>
  );
}

// ------------------------------------------------------------ one meeting
export function Meeting({ id, onBack }: { id: string; onBack: () => void }) {
  const { profile } = useAuth();
  const a = useAccess();
  const people = useCallCenterPeople();
  const [mine, setMine] = useState(false); // I am the one typing: do not refetch over my words
  const q = useCheckIn(id, !mine);
  const c = q.data;
  const writes = !!c && c.status === 'open' && (c.recorder_id === profile?.id || (c.kind === 'agent' && !a.isMd && a.duties.has('route_call_center')));
  useEffect(() => { setMine(writes); }, [writes]);
  const back = <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 min-h-[44px] text-fg-muted hover:text-fg"><ArrowLeft size={16} /> All meetings</button>;
  if (q.isLoading || people.loading) return <div className="mx-auto max-w-[820px] pt-8 space-y-4">{[0, 1, 2].map((i) => <div key={i} className="h-24 skeleton rounded-[10px]" />)}</div>;
  if (!c) return <div className="mx-auto max-w-[820px] pt-8">{back}<p className="mt-4">This meeting is not there, or it is private.</p></div>;
  return <Form key={`${c.id}${writes}`} c={c} writes={writes} back={back} name={people.name} />;
}

function Form({ c, writes, back, name }: { c: CheckIn; writes: boolean; back: React.ReactNode; name: (id: string) => string }) {
  const { profile } = useAuth();
  const a = useAccess();
  const qc = useQueryClient();
  const today = kigaliToday();
  const open = c.status === 'open';
  const [why, setWhy] = useState<Record<string, string>>(() => Object.fromEntries(c.numbers.map((n) => [n.key, n.why ?? ''])));
  const [said, setSaid] = useState<Record<string, string>>(() => Object.fromEntries(c.numbers.map((n) => [n.key, n.said ?? ''])));
  const [answers, setAnswers] = useState<Record<string, string>>(() => ({ ...c.answers }));
  const [promises, setPromises] = useState<{ text: string; due: string }[]>([{ text: '', due: shiftDay(today, 1) }]);
  const [saved, setSaved] = useState<'' | 'saving' | 'saved' | 'error'>('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const recorder = c.recorder_id === profile?.id ? 'You' : name(c.recorder_id);

  // Live words of the person filling it in, for whoever watches.
  const show = writes ? { why, said, answers } : { why: Object.fromEntries(c.numbers.map((n) => [n.key, n.why ?? ''])), said: Object.fromEntries(c.numbers.map((n) => [n.key, n.said ?? ''])), answers: c.answers };

  const all = usePromises(shiftDay(c.day, -60));
  const before = useMemo(() => (all.data ?? []).filter((p) => p.owner_id === c.recorder_id && p.check_in_id !== c.id && p.due <= shiftDay(c.day, 1) && p.due >= shiftDay(c.day, -10) && (c.kind === 'private' ? !p.task_id : !!p.task_id)).slice(0, 6), [all.data, c]);
  const made = (all.data ?? []).filter((p) => p.check_in_id === c.id);

  const first = useRef(true);
  const send = async () => {
    setSaved('saving');
    const { error: e } = await supabase.rpc('save_check_in', { p_id: c.id, p_why: why, p_said: said, p_answers: answers });
    setSaved(e ? 'error' : 'saved');
    if (e) setError(errorText(e, 'Your answers were not saved.'));
    return !e;
  };
  useEffect(() => {
    if (!writes) return;
    if (first.current) { first.current = false; return; }
    const t = window.setTimeout(() => void send(), 900);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [why, said, answers]);

  const missing = [
    ...(c.kind === 'private' ? [] : c.numbers.filter((n) => !n.ok && show.why[n.key]?.trim().length < 3).map((n) => `explain “${n.label}”`)),
    ...questionsOf(c).filter((x) => x.required && !(show.answers[x.key] ?? '').trim()).map((x) => `answer “${x.label}”`),
  ];
  const real = promises.filter((p) => p.text.trim());
  const finish = async () => {
    setError(''); setBusy(true);
    if (writes && !(await send())) { setBusy(false); return; }
    const { error: e } = await supabase.rpc('finish_check_in', { p_id: c.id, p_promises: real });
    setBusy(false);
    if (e) { setError(errorText(e, 'The meeting could not be finished.')); return; }
    await Promise.all(['check-in', 'check-ins', 'check-in-promises', 'md-asks', 'team-day'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
  };

  const from = c.answers._from, to = c.answers._to;
  const canFinish = open && (writes || a.isMd);
  return (
    <div className="animate-fade-in mx-auto max-w-[820px] pt-3 pb-16 text-[16px] leading-normal">
      {back}
      <header className="mt-2">
        <p className="text-fg-muted">{day(c.day, true)}. {kindOf(c).minutes}. {kindOf(c).about}.</p>
        <h1 className="mt-1 text-[28px] md:text-[34px] leading-[1.15] font-semibold tracking-[-0.02em]">{kindOf(c).title}{c.agent_id && c.agent_id !== profile?.id ? `: ${name(c.agent_id)}` : ''}</h1>
        <p className="mt-2 text-fg-muted">{c.kind === 'private' && <Lock size={14} className="inline mr-1.5 -mt-0.5" />}{open ? (writes ? 'You fill in this form while you talk. It saves by itself.' : `${recorder} fill${recorder === 'You' ? '' : 's'} in the form. You see the words as they are written.`) : `Finished. Filled in by ${recorder === 'You' ? 'you' : recorder}.`}{c.kind === 'private' ? ' Only the two of you can read it.' : ''}</p>
      </header>

      {before.length > 0 && <section className="mt-10"><h2 className="text-[20px] font-semibold mb-1">What was promised last time</h2><PromiseList items={before} name={name} me={profile?.id} /></section>}

      {c.numbers.length > 0 && (
        <section className="mt-10">
          <h2 className="text-[20px] font-semibold">The numbers</h2>
          <p className="text-fg-muted text-[14px]">{from ? `Counted by Kivu Daily, ${from === to ? day(from) : `${day(from)} to ${day(to)}`}.` : 'Counted by Kivu Daily.'}{c.kind === 'private' ? '' : ' Explain every number below the goal.'}</p>
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {c.numbers.map((n) => (
              <li key={n.key} className="py-4">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="font-medium">{n.label}</span>
                  <span className="flex items-center gap-2"><b className="text-[20px] tabular-nums">{n.total === null ? num(n.have) : `${num(n.have)} of ${num(n.total)}`}</b>{n.total !== null && <Label tone={n.ok ? 'success' : 'danger'}>{n.ok ? 'Good' : 'Below the goal'}</Label>}</span>
                </div>
                {writes ? (
                  <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_190px]">
                    <textarea rows={2} className="input resize-y" aria-label={`Explain: ${n.label}`} placeholder={n.ok || c.kind === 'private' ? 'Anything to add? (optional)' : 'Why, and what will change?'} value={why[n.key]} onChange={(e) => setWhy((s) => ({ ...s, [n.key]: e.target.value }))} />
                    <input className="input self-start" aria-label={`Your own count: ${n.label}`} placeholder="Your count, if different" value={said[n.key]} onChange={(e) => setSaid((s) => ({ ...s, [n.key]: e.target.value }))} />
                  </div>
                ) : (show.why[n.key] || show.said[n.key]) && <p className="mt-1.5 text-fg-muted whitespace-pre-wrap">{show.why[n.key]}{show.said[n.key] && <span className="block text-[14px]">Own count: {show.said[n.key]}</span>}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-10 space-y-6">
        <h2 className="text-[20px] font-semibold">What you talked about</h2>
        {questionsOf(c).map((x) => (
          <div key={x.key}>
            <label htmlFor={`q-${x.key}`} className="block font-medium mb-1.5">{x.label}{x.required && writes && <span className="text-fg-muted font-normal text-[14px]"> Needed</span>}</label>
            {writes ? <textarea id={`q-${x.key}`} rows={3} className="input resize-y" value={answers[x.key] ?? ''} onChange={(e) => setAnswers((s) => ({ ...s, [x.key]: e.target.value }))} />
              : <p id={`q-${x.key}`} className={`whitespace-pre-wrap ${show.answers[x.key] ? '' : 'text-fg-muted'}`}>{show.answers[x.key] || (open ? 'Nothing yet' : 'No answer')}</p>}
          </div>
        ))}
      </section>

      {(a.isMd || c.md_note) && <MdNote c={c} editable={a.isMd} />}

      <section className="mt-10">
        <h2 className="text-[20px] font-semibold">{open ? `What ${recorder === 'You' ? 'you promise' : `${recorder} promises`}` : 'What was promised'}</h2>
        {!open ? (made.length ? <PromiseList items={made} name={name} me={profile?.id} /> : <p className="py-3 text-fg-muted">Nothing was promised.</p>) : canFinish ? (
          <>
            <p className="text-fg-muted text-[14px] mb-3">{c.kind === 'private' ? 'Up to three, or none. They stay between the two of you.' : 'One to three. Each becomes a task and comes back at the next meeting.'}</p>
            <ul className="space-y-3">
              {promises.map((p, i) => (
                <li key={i} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_180px_44px] items-start">
                  <input className="input" aria-label={`Promise ${i + 1}`} placeholder={c.team === 'fleet' ? 'For example: meet Eric before Friday and sign a plan' : 'For example: call every client back before 15:00'} maxLength={300} value={p.text} onChange={(e) => setPromises((s) => s.map((y, j) => (j === i ? { ...y, text: e.target.value } : y)))} />
                  <DateInput value={p.due} onChange={(v) => setPromises((s) => s.map((y, j) => (j === i ? { ...y, due: v } : y)))} />
                  {promises.length > 1 && <button type="button" aria-label={`Remove promise ${i + 1}`} className="btn-ghost h-11 w-11 grid place-items-center" onClick={() => setPromises((s) => s.filter((_, j) => j !== i))}><Trash2 size={16} /></button>}
                </li>
              ))}
            </ul>
            {promises.length < 3 && <button type="button" className="mt-3 inline-flex items-center gap-1.5 min-h-[44px] link" onClick={() => setPromises((s) => [...s, { text: '', due: shiftDay(today, 1) }])}><Plus size={15} /> Add another promise</button>}
          </>
        ) : <p className="py-3 text-fg-muted">Written at the end of the meeting.</p>}
      </section>

      {error && <p role="alert" className="mt-6 text-danger">{error}</p>}
      {canFinish && (
        <div className="mt-8 flex flex-wrap items-center gap-4">
          <button type="button" className="btn-primary min-h-[48px] px-6 text-[16px] disabled:opacity-50" disabled={busy || missing.length > 0 || (c.kind !== 'private' && real.length === 0)} onClick={finish}>{busy ? 'Saving' : 'Finish the meeting'}</button>
          <p className="flex-1 min-w-[200px] text-[14px] text-fg-muted">{missing.length ? `Before finishing: ${missing[0]}${missing.length > 1 ? `, and ${missing.length - 1} more` : ''}.` : c.kind !== 'private' && !real.length ? 'Before finishing: write one promise.' : saved === 'saving' ? 'Saving' : saved === 'saved' ? 'Everything is saved.' : ''}</p>
        </div>
      )}
      {!open && <p className="mt-8 text-[14px]"><Link to={c.team === 'fleet' ? '/fleet/results' : c.agent_id ? `/call-center/results?p=${c.agent_id}` : '/call-center/results'} className="link">See the results</Link></p>}
    </div>
  );
}

function MdNote({ c, editable }: { c: CheckIn; editable: boolean }) {
  const [note, setNote] = useState(c.md_note ?? '');
  const [state, setState] = useState('');
  const save = async () => { if (note.trim() === (c.md_note ?? '')) return; setState('Saving'); const { error } = await supabase.rpc('note_check_in', { p_id: c.id, p_note: note }); setState(error ? 'Your note was not saved.' : 'Saved'); };
  return (
    <section className="mt-10">
      <h2 className="text-[20px] font-semibold">Note from Administration</h2>
      {editable ? <><label htmlFor="md-note" className="block text-fg-muted text-[14px] mb-1.5">{c.kind === 'private' ? (c.team === 'fleet' ? 'They can read it too. Nobody else can.' : 'The agent can read it too. The head cannot.') : 'Everyone in this meeting can read it.'}</label><textarea id="md-note" rows={3} className="input resize-y" value={note} onChange={(e) => { setNote(e.target.value); setState(''); }} onBlur={save} /><p className="mt-1 text-[14px] text-fg-muted" aria-live="polite">{state}</p></>
        : <p className="mt-1 whitespace-pre-wrap">{c.md_note}</p>}
    </section>
  );
}
