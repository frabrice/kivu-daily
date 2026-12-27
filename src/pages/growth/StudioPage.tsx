import { ReactNode, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { supabase } from '../../lib/supabase';
import { useAccess } from '../../os/access';
import { useDuties } from '../../lib/callTickets';
import { kigaliDay, kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { useAct } from '../../lib/rooms';
import { Film, isStudioLead, StudioData, StudioPost, studioTodo, useStudio, useStudioScore } from '../../lib/studio';
import { byKind, KIND, mainNumber, PURPOSE, Purpose, totals, winner } from '../../lib/studioRules';
import { Loading, NotLoaded } from '../../components/fleetMoney/parts';
import { CopyButton, Cover, dayText, PurposeTag, thumb, waits, who } from '../../components/studio/bits';
import { AlarmForm, FilmingForm, IdeaForm, NewPost, NumbersForm } from '../../components/studio/forms';
import Shows from '../../components/studio/Shows';
import Videos from '../../components/studio/Videos';
import { started } from '../../lib/showRules';
import PostPage from '../../components/studio/PostPage';
import { Need, NeedsYou, simpleButton, SimplePage, SimpleSection } from '../../ui/simple';

type Tab = 'week' | 'videos' | 'shows' | 'ideas' | 'scripts' | 'results' | 'brand';
const TABS: [Tab, string][] = [['week', 'Week'], ['videos', 'Videos'], ['shows', 'Shows'], ['ideas', 'Ideas'], ['scripts', 'In the making'], ['results', 'Results'], ['brand', 'Brand box']];
const s = (n: number) => (n === 1 ? '' : 's');
const ul = 'divide-y divide-line border-b border-line';
const sundayOf = (d: string) => shiftDay(d, -new Date(`${d}T12:00:00Z`).getUTCDay());
const dayOf = (p: StudioPost) => (p.step === 'posted' && p.posted_at ? kigaliDay(p.posted_at) : p.post_date);
const PER_WEEK = 4;

/** The Studio (MD, 27 Dec 2026): every post from an idea to its numbers. Everyone can read it and send ideas. */
export default function StudioPage() {
  const q = useStudio();
  const [params, setParams] = useSearchParams();
  const a = useAccess(), lead = isStudioLead(a);
  const holder = useDuties().social_media?.profile_id ?? null;
  const [form, setForm] = useState<'' | 'idea' | 'new' | 'filming' | 'alarm'>('');
  const [newDay, setNewDay] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const d = q.data, today = kigaliToday();
  const tab = (TABS.some(([k]) => k === params.get('t')) ? params.get('t') : 'week') as Tab;
  const open = (id: string) => { setParams({ p: id }); window.scrollTo(0, 0); };
  if (!d) return <SimplePage over="Social media" title="The Studio">{q.error ? <NotLoaded /> : <Loading />}</SimplePage>;
  const one = params.get('p');
  if (one) { const p = d.posts.find((x) => x.id === one); return p ? <PostPage key={p.id} p={p} d={d} onBack={() => setParams(p.show_id ? { t: 'shows' } : p.step === 'posted' ? { t: 'results' } : p.step === 'idea' ? { t: 'ideas' } : {})} /> : <SimplePage over="Social media" title="This post is not here any more."><button type="button" className={`${simpleButton} self-start`} onClick={() => setParams({})}>Open the Studio</button></SimplePage>; }

  const name = (holder && d.people[holder]) || 'Social media';
  const todo = studioTodo(d, today);
  const wk = sundayOf(today), mine = d.posts.filter((p) => !['idea', 'dropped'].includes(p.step) && started(p) && (dayOf(p) ?? '') >= wk && (dayOf(p) ?? '') <= shiftDay(wk, 6));
  const outN = mine.filter((p) => p.step === 'posted').length, ideas = d.posts.filter((p) => p.step === 'idea');
  const title = tab === 'ideas' ? (ideas.length ? `${ideas.length} idea${s(ideas.length)} from the team.` : 'What would people in Kigali love?') : tab === 'videos' ? 'Every video, and where it is posted.' : tab === 'shows' ? 'What people wait for, every week.' : tab === 'scripts' ? 'From the script to the last cut.' : tab === 'results' ? 'What works, and what we learned.' : tab === 'brand' ? 'Everything that makes it ours.'
    : mine.length ? `${mine.length} post${s(mine.length)} this week, ${outN ? `${outN} already out` : 'none out yet'}.` : 'Nothing is planned this week.';
  return (
    <SimplePage over={lead ? 'Social media' : `Social media, led by ${name}`} title={title}>
      <div className="-mt-8 flex flex-wrap items-center gap-3">
        {lead && <button type="button" className="btn-primary min-h-[44px] px-5 inline-flex items-center gap-1.5" onClick={() => { setNewDay(null); setForm('new'); }}><Plus size={17} /> New post</button>}
        <button type="button" className={simpleButton} onClick={() => { setSaid(''); setForm('idea'); }}>Send an idea</button>
        {lead && <button type="button" className={simpleButton} onClick={() => setForm('filming')}>Ask for filming time</button>}
        {lead && <button type="button" className="min-h-[44px] px-3 text-fg-muted hover:text-danger" onClick={() => setForm('alarm')}>Something serious happened</button>}
      </div>
      {said && <p role="status" className="-mt-8 text-success font-medium">{said}</p>}
      <nav aria-label="The Studio" className="-mt-6 flex gap-1 overflow-x-auto border-b border-line">{TABS.map(([k, l]) => <button key={k} type="button" aria-current={tab === k ? 'page' : undefined} onClick={() => setParams(k === 'week' ? {} : { t: k }, { replace: true })} className={`min-h-[44px] px-4 whitespace-nowrap border-b-2 -mb-px ${tab === k ? 'border-accent font-semibold' : 'border-transparent text-fg-muted hover:text-fg'}`}>{l}</button>)}</nav>
      {tab === 'week' && <Week d={d} lead={lead} open={open} todo={todo} name={name} onNew={(day) => { setNewDay(day); setForm('new'); }} />}
      {tab === 'videos' && <Videos lead={lead} />}
      {tab === 'shows' && <Shows d={d} lead={lead} open={open} />}
      {tab === 'ideas' && <Ideas d={d} lead={lead} open={open} ideas={ideas} />}
      {tab === 'scripts' && <Making d={d} open={open} />}
      {tab === 'results' && <Results d={d} open={open} holder={holder} name={name} />}
      {tab === 'brand' && <Brand d={d} />}
      {form === 'idea' && <IdeaForm to={name} onClose={(sent) => { setForm(''); if (sent) setSaid(`Sent to ${name}. You are told when your idea is chosen.`); }} />}
      {form === 'new' && <NewPost day={newDay} onClose={(id) => { setForm(''); if (id) open(id); }} />}
      {form === 'filming' && <FilmingForm posts={d.posts} onClose={() => setForm('')} />}
      {form === 'alarm' && <AlarmForm onClose={(sent) => { setForm(''); if (sent) setSaid('Administration and the head of the Call Center are told.'); }} />}
    </SimplePage>
  );
}

const Row = ({ p, note, right, open }: { p: StudioPost; note: ReactNode; right?: ReactNode; open: (id: string) => void }) => (
  <li className="flex items-center gap-4 py-3"><button type="button" onClick={() => open(p.id)} className="group flex flex-1 min-w-0 items-center gap-4 text-left"><Cover p={p} className="w-[60px] shrink-0 !rounded-[10px]" /><span className="min-w-0"><span className="block font-medium group-hover:underline underline-offset-4">{p.title}</span><span className="block text-[15px] text-fg-muted">{note}</span></span></button>{right}</li>
);

function Week({ d, lead, open, todo, name, onNew }: { d: StudioData; lead: boolean; open: (id: string) => void; todo: ReturnType<typeof studioTodo>; name: string; onNew: (day: string) => void }) {
  const today = kigaliToday(), now = sundayOf(today);
  const { busy, error, act } = useAct(['studio']);
  const [wk, setWk] = useState(now);
  const [numbers, setNumbers] = useState<StudioPost | null>(null);
  const days = Array.from({ length: 7 }, (_, i) => shiftDay(wk, i));
  const live = d.posts.filter((p) => !['idea', 'dropped'].includes(p.step));
  const inWeek = live.filter((p) => days.includes(dayOf(p) ?? '')), next = live.filter(started).filter((p) => { const x = dayOf(p) ?? ''; return x > shiftDay(now, 6) && x <= shiftDay(now, 13); }).length;
  const films = d.films.filter((f) => days.includes(f.day) && ['asked', 'yes'].includes(f.state));
  const needs: Need[] = !lead ? [] : [
    ...todo.out.map((p) => ({ id: `o${p.id}`, title: `Post “${p.title}”${p.post_date === today ? ` today${p.post_time ? ` at ${p.post_time.slice(0, 5)}` : ''}` : `, it was for ${dayText(p.post_date!)}`}`, note: 'It has a yes. Copy the words, post it, then paste the link', button: 'Open', onClick: () => open(p.id) })),
    ...todo.changes.map((p) => ({ id: `c${p.id}`, title: `Change “${p.title}”`, note: p.answer ?? '', button: 'Open', onClick: () => open(p.id) })),
    ...todo.numbers.map(({ p, after }) => ({ id: `n${p.id}`, title: `Write the numbers of “${p.title}”`, note: `${after} days after the post`, button: 'Write them', onClick: () => setNumbers(p) })),
    ...todo.film.map((p) => ({ id: `f${p.id}`, title: `Film “${p.title}”`, note: d.films.some((f) => f.posts.includes(p.id) && f.state === 'yes' && f.day >= today) ? 'The filming time has a yes' : 'The script has a yes. Ask for filming time if you need it', button: 'Film', onClick: () => open(p.id) })),
    ...todo.finish.filter((p) => !todo.changes.includes(p)).map((p) => ({ id: `e${p.id}`, title: `Finish “${p.title}”`, note: 'Add the file and the captions, then ask for a yes', button: 'Open', onClick: () => open(p.id) })),
    ...todo.write.filter((p) => !todo.changes.includes(p)).map((p) => ({ id: `w${p.id}`, title: started(p) ? `Finish the script of “${p.title}”` : `Fill in the cards of “${p.title}”`, note: started(p) ? 'Then ask for a yes' : 'Choose who is in it. The script writes itself', button: 'Write', onClick: () => open(p.id) })),
    ...(next < PER_WEEK ? [{ id: 'next', title: `Next week has ${next} of ${PER_WEEK} posts`, note: `It must be full on Saturday. ${todo.ideas} idea${s(todo.ideas)} to choose from`, button: 'Plan it', onClick: () => setWk(shiftDay(now, 7)) }] : []),
    { id: 'comments', title: 'Answer today’s comments and messages', note: 'A ride goes to the agent on shift. A complaint becomes a case', button: 'All answered', busy, done: todo.comments ? 'Done today' : undefined, onClick: () => void act('comments_answered', {}) },
  ];
  const last = (p: Purpose) => { const x = live.filter((y) => y.purpose === p && y.step === 'posted' && y.posted_at).map((y) => kigaliDay(y.posted_at!)).sort().pop(); return x ? Math.round((Date.parse(today) - Date.parse(x)) / 86_400_000) : null; };
  return (<>
    <section aria-label="The week">
      <div className="flex items-center gap-1 mb-4"><button type="button" aria-label="The week before" className="h-11 w-11 -ml-3 grid place-items-center rounded-full hover:bg-hover" onClick={() => setWk(shiftDay(wk, -7))}><ChevronLeft size={20} /></button><h2 className="text-[20px] font-semibold">{wk === now ? 'This week' : wk === shiftDay(now, 7) ? 'Next week' : `Week of ${dayText(wk, { day: 'numeric', month: 'long' })}`}</h2><button type="button" aria-label="The week after" className="h-11 w-11 grid place-items-center rounded-full hover:bg-hover" onClick={() => setWk(shiftDay(wk, 7))}><ChevronRight size={20} /></button>{wk !== now && <button type="button" className="min-h-[44px] px-2 link" onClick={() => setWk(now)}>This week</button>}</div>
      <div className="grid grid-cols-1 sm:grid-cols-4 lg:grid-cols-7 gap-x-3 gap-y-5">{days.map((day) => {
        const l = inWeek.filter((p) => dayOf(p) === day).sort((x, y) => (x.post_time ?? '').localeCompare(y.post_time ?? '')), f = films.filter((x) => x.day === day);
        return (
          <div key={day} className={`min-w-0 ${!l.length && !f.length ? 'max-sm:flex max-sm:items-center max-sm:justify-between' : ''}`}>
            <h3 className={`text-[15px] mb-1.5 ${day === today ? 'font-semibold text-accent-fg' : 'text-fg-muted'}`}>{dayText(day, { weekday: 'short', day: 'numeric' })}{day === today ? ', today' : ''}</h3>
            {l.map((p) => <button key={p.id} type="button" onClick={() => open(p.id)} className="group mb-3 w-full text-left max-sm:flex max-sm:gap-4 max-sm:items-center"><Cover p={p} className="max-sm:w-[84px] max-sm:shrink-0 group-hover:brightness-95" /><span className="min-w-0 block sm:mt-1.5"><span className="block font-medium leading-snug [overflow-wrap:anywhere]">{p.title}</span><span className="block text-[14px]"><PurposeTag p={p.purpose} /></span><span className={`block text-[14px] ${p.step === 'posted' ? 'text-success font-medium' : p.ask || day < today ? 'text-attention font-medium' : 'text-fg-muted'}`}>{waits(p)}{p.post_time && p.step !== 'posted' ? `, ${p.post_time.slice(0, 5)}` : ''}</span></span></button>)}
            {f.map((x) => <p key={x.id} className="mb-3 rounded-[12px] bg-inset px-3 py-2.5 text-[14px]"><b className="block text-[15px]">Filming</b>{x.from_t.slice(0, 5)} to {x.to_t.slice(0, 5)}, {x.place}{x.state === 'asked' && <span className="block text-attention font-medium">Waits for a yes</span>}{lead && <button type="button" disabled={busy} className="block min-h-[44px] link" onClick={() => { if (window.confirm('Cancel this filming time?')) void act('cancel_filming', { p_id: x.id }); }}>Cancel</button>}</p>)}
            {!l.length && !f.length && (day >= today && lead ? <button type="button" onClick={() => onNew(day)} aria-label={`Plan a post for ${dayText(day)}`} className="sm:w-full sm:aspect-[4/5] max-sm:min-h-[44px] max-sm:px-4 rounded-[14px] border border-dashed border-line-strong grid place-items-center text-fg-muted hover:bg-hover"><Plus size={20} /></button> : <p className="text-[14px] text-fg-muted">Nothing</p>)}
          </div>);
      })}</div>
    </section>
    {error && <p role="alert" className="text-danger">{error}</p>}
    {lead && <NeedsYou items={needs} />}
    {!lead && todo.waiting.length + todo.out.length > 0 && <SimpleSection title="Coming soon"><ul className={ul}>{[...todo.out, ...todo.waiting].map((p) => <Row key={p.id} p={p} open={open} note={`${waits(p)}${p.post_date ? `, for ${dayText(p.post_date)}` : ''}`} />)}</ul></SimpleSection>}
    <SimpleSection title="Is it balanced?"><ul className={ul}>{(Object.keys(PURPOSE) as Purpose[]).map((k) => { const n = inWeek.filter((p) => p.purpose === k).length, x = last(k); return <li key={k} className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 py-3.5"><span><span className="font-medium"><PurposeTag p={k} /></span><span className="block text-[14px] text-fg-muted">{PURPOSE[k].what}</span></span><span className="text-right">{n ? `${n} post${s(n)}` : 'None'}<span className="block text-[14px] text-fg-muted">{x === null ? 'never yet' : x === 0 ? 'last one today' : `last one ${x} day${s(x)} ago`}</span></span></li>; })}</ul></SimpleSection>
    <Films films={d.films.filter((f) => f.day >= today && f.state === 'no')} name={name} />
    {numbers && <NumbersForm p={numbers} onClose={() => setNumbers(null)} />}
  </>);
}
const Films = ({ films, name }: { films: Film[]; name: string }) => (films.length ? <SimpleSection title="Filming time with a no"><ul className={ul}>{films.map((f) => <li key={f.id} className="py-3.5"><b>{dayText(f.day)}, {f.from_t.slice(0, 5)} to {f.to_t.slice(0, 5)}</b><span className="block text-fg-muted">{f.answer ?? `${name} can ask for another time.`}</span></li>)}</ul></SimpleSection> : null);

function Ideas({ d, lead, open, ideas }: { d: StudioData; lead: boolean; open: (id: string) => void; ideas: StudioPost[] }) {
  const { busy, error, act } = useAct(['studio']);
  return (
    <SimpleSection title="Waiting to be chosen">
      {error && <p role="alert" className="text-danger">{error}</p>}
      {ideas.length ? <ul className={ul}>{[...ideas].reverse().map((p) => <Row key={p.id} p={p} open={open} note={`From ${who(d, p.idea_by)}, ${dayText(kigaliDay(p.created_at), { day: 'numeric', month: 'long' })}`} right={lead ? <button type="button" disabled={busy} className={simpleButton} aria-label={`Make this post: ${p.title}`} onClick={async () => { if ((await act('move_studio_post', { p_id: p.id, p_to: 'start' })).ok) open(p.id); }}>Make it</button> : undefined} />)}</ul>
        : <p className="py-4 text-fg-muted max-w-[60ch]">No idea is waiting. The best ones come from calls and cars: a question people ask every day, something a client said, a small moment in a car.</p>}
    </SimpleSection>
  );
}

function Making({ d, open }: { d: StudioData; open: (id: string) => void }) {
  const groups: [string, string, (p: StudioPost) => boolean][] = [['Waits for a yes', 'Administration reads these', (p) => !!p.ask && p.step !== 'posted'], ['Writing', 'The script is not finished', (p) => p.step === 'script' && !p.ask], ['To film', 'The script has a yes', (p) => p.step === 'filming'], ['To finish', 'Cut, music, words and captions', (p) => p.step === 'editing' && !p.ask], ['Ready to post', 'Approved, it waits for its day', (p) => p.step === 'ready']];
  const any = groups.some(([, , f]) => d.posts.some(f));
  return <>{!any && <p className="text-fg-muted">Nothing is in the making. Start with an idea, or press New post.</p>}{groups.map(([t, note, f]) => { const l = d.posts.filter(f); if (!l.length) return null; return <SimpleSection key={t} title={t} right={<span className="text-[14px] text-fg-muted">{note}</span>}><ul className={ul}>{l.map((p) => {
    const days = Math.floor((Date.now() - Date.parse(p.ask_at && p.ask ? p.ask_at : p.step_at)) / 86_400_000);
    return <Row key={p.id} p={p} open={open} note={<><PurposeTag p={p.purpose} />{p.post_date ? `, for ${dayText(p.post_date)}` : ', no day yet'}{p.wait_note ? `. Waits for: ${p.wait_note}` : ''}</>} right={days >= 3 && p.step !== 'ready' ? <span className="text-attention font-medium text-right text-[15px]">{days} days here</span> : undefined} />; })}</ul></SimpleSection>; })}</>;
}

function Results({ d, open, holder, name }: { d: StudioData; open: (id: string) => void; holder: string | null; name: string }) {
  const { profile } = useAuth();
  const a = useAccess();
  const { error, setError } = useAct([]);
  const [busy, setBusy] = useState(false);
  const [mineNow, setMineNow] = useState<string | null>(null);
  const today = kigaliToday(), sunday = new Date(`${today}T12:00:00Z`).getUTCDay() === 0, week = shiftDay(sundayOf(today), -7);
  const seesScore = a.isMd || a.duties.has('route_call_center') || (!!holder && holder === profile?.id);
  const score = useStudioScore(1, seesScore).data?.[0];
  const posted = d.posts.filter((p) => p.step === 'posted' && p.posted_at).sort((x, y) => y.posted_at!.localeCompare(x.posted_at!));
  const t = (p: StudioPost) => totals(d.stats.filter((x) => x.post_id === p.id)), main = (p: StudioPost) => mainNumber(p.purpose, t(p), d.after[p.id]);
  const inW = posted.filter((p) => { const x = kigaliDay(p.posted_at!); return x >= week && x <= shiftDay(week, 6); });
  const win = winner(inW.map((p) => ({ id: p.id, views: t(p).views, at: p.posted_at! })), d.votes, week);
  const myVote = mineNow ?? d.votes.find((v) => v.week_start === week && v.voter_id === profile?.id)?.post_id ?? null;
  const vote = async (id: string) => {
    setBusy(true); setError('');
    const r = myVote ? await supabase.from('content_votes').update({ post_id: id }).eq('week_start', week).eq('voter_id', profile!.id) : await supabase.from('content_votes').insert({ week_start: week, post_id: id });
    setBusy(false); if (r.error) setError('Your vote was not saved. Voting is open on Sunday only.'); else setMineNow(id);
  };
  const kinds = byKind(posted, (p) => (t(p).has ? t(p).views : null)), lessons = posted.filter((p) => p.lesson).slice(0, 6);
  return (<>
    {inW.length > 0 && <SimpleSection title={sunday ? 'Vote for the best post of last week' : 'Best post of last week'}>
      {!sunday && <p className="pb-3 text-fg-muted">{win ? `“${d.posts.find((p) => p.id === win.id)?.title}” won with ${win.votes} vote${s(win.votes)}.` : 'Nobody voted. Voting is open on Sunday, for everybody.'}</p>}
      {error && <p role="alert" className="text-danger">{error}</p>}
      <ul className="grid grid-cols-2 sm:grid-cols-4 gap-4">{inW.map((p) => <li key={p.id}><button type="button" className="block w-full text-left" onClick={() => open(p.id)}><Cover p={p} /><span className="block mt-1.5 font-medium leading-snug">{p.title}</span></button>{sunday && <button type="button" disabled={busy || myVote === p.id} className={`mt-1 w-full min-h-[44px] rounded-[10px] border ${myVote === p.id ? 'border-accent bg-accent-muted font-semibold' : 'border-line hover:bg-hover'}`} onClick={() => void vote(p.id)}>{myVote === p.id ? 'Your vote' : myVote ? 'Vote for this one' : 'Vote'}</button>}</li>)}</ul></SimpleSection>}
    <SimpleSection title="Every post, by its own purpose">
      {posted.length ? <ul className={ul}>{posted.slice(0, 40).map((p) => { const m = main(p); return <Row key={p.id} p={p} open={open} note={<><PurposeTag p={p.purpose} />, {dayText(kigaliDay(p.posted_at!), { day: 'numeric', month: 'long' })}</>} right={<span className="text-right shrink-0 max-w-[42%]">{m ? <><b className="text-[20px] tabular-nums">{thumb(m.n)}</b><span className="block text-[14px] text-fg-muted">{m.label}{m.usual !== null ? `, normal ${m.usual}` : ''}</span></> : <span className="text-[15px] text-fg-muted">{p.purpose === 'ride' || p.purpose === 'drivers' ? 'After one day' : 'No numbers yet'}</span>}</span>} />; })}</ul> : <p className="py-4 text-fg-muted max-w-[60ch]">Nothing is posted yet. After the first post, its numbers come here after two days and after seven.</p>}
      {posted.some((p) => p.purpose === 'ride' || p.purpose === 'drivers') && <p className="mt-3 text-[14px] text-fg-muted max-w-[65ch]">Ride requests and applications are counted for one day after the post, next to a normal day. This shows what happened after it. It does not prove that the post did it.</p>}
    </SimpleSection>
    {kinds.length > 0 && <SimpleSection title="Which type works?"><ul className={ul}>{kinds.map((k) => <li key={k.kind} className="flex justify-between gap-4 py-3.5"><span><b className="font-medium">{KIND[k.kind].label}</b><span className="block text-[14px] text-fg-muted">{k.posts} post{s(k.posts)}</span></span><span className="text-right">{k.early ? <span className="text-fg-muted">Too early to say</span> : <><b className="tabular-nums">{thumb(k.avg!)}</b><span className="block text-[14px] text-fg-muted">views each</span></>}</span></li>)}</ul><p className="mt-3 text-[14px] text-fg-muted">We say what works after three posts of the same type with numbers.</p></SimpleSection>}
    {lessons.length > 0 && <SimpleSection title="What we learned"><ul className={ul}>{lessons.map((p) => <li key={p.id} className="py-3.5"><p>{p.lesson}</p><p className="text-[14px] text-fg-muted">{p.title}</p></li>)}</ul></SimpleSection>}
    {seesScore && score && <SimpleSection title={`How ${holder === profile?.id ? 'your' : `${name}’s`} work is going this week`}><ul className={ul}>{score.lines.map((l) => <li key={l.key} className="flex justify-between gap-4 py-3.5"><span>{l.label}</span><span className="tabular-nums whitespace-nowrap">{l.total ? `${Number(l.have)} of ${Number(l.total)}` : <span className="text-fg-muted">Nothing to count yet</span>}</span></li>)}</ul>{score.learning && <p className="mt-3 text-[14px] text-fg-muted">These are learning weeks. It counts from Sunday 17 January 2027.</p>}</SimpleSection>}
  </>);
}

const COLOURS: [string, string, string][] = [['Kivu green', '#517A4F', 'The only green. Never a lighter or brighter one.'], ['White', '#FFFFFF', 'The ground of our picture posts.'], ['Dark blue', '#14233A', 'Words, and the night.']];
function Brand({ d }: { d: StudioData }) {
  const good = d.posts.filter((p) => p.cover && ['ready', 'posted'].includes(p.step)).slice(-8);
  return (<>
    <SimpleSection title="Our colours"><ul className={ul}>{COLOURS.map(([n, c, w]) => <li key={c} className="flex items-center gap-4 py-3"><span aria-hidden className="h-12 w-12 rounded-[12px] border border-line shrink-0" style={{ background: c }} /><span className="flex-1 min-w-0"><b className="font-medium">{n}</b> <span className="tabular-nums">{c}</span><span className="block text-[14px] text-fg-muted">{w}</span></span><CopyButton text={c} /></li>)}</ul></SimpleSection>
    <SimpleSection title="Our logo and our words"><div className="flex flex-wrap items-center gap-6 py-2"><img src="/kivu-ride-logo.png" alt="Kivu Ride logo" className="h-20 w-20 rounded-[18px]" /><div><p className="text-[20px] font-semibold">Beyond Transport, Into the Future</p><p className="text-fg-muted">Always beside the logo, at the end of a video.</p><div className="flex flex-wrap"><CopyButton text="Beyond Transport, Into the Future" label="Copy the words" /><a href="/kivu-ride-logo.png" download className="inline-flex items-center min-h-[44px] px-3 link">Save the logo</a></div></div></div></SimpleSection>
    <SimpleSection title="How people reach us"><ul className={ul}>{[['Call', '6023'], ['Mr. Kivu on WhatsApp', '0799 526 171'], ['The app', 'Kivu Ride, on iPhone and Android']].map(([k, v]) => <li key={k} className="flex items-center justify-between gap-4 py-2"><span><span className="block text-[14px] text-fg-muted">{k}</span><b>{v}</b></span><CopyButton text={v} /></li>)}</ul></SimpleSection>
    <SimpleSection title="Always, and never"><div className="grid grid-cols-1 sm:grid-cols-2 gap-8"><ul className="list-disc pl-5 space-y-2"><li>Real photos of our real cars, from our own folder.</li><li>One strong sentence, a lot of empty space.</li><li>Everyone in the picture agreed. For a child, the parent agreed.</li><li>Kinyarwanda first, then English.</li></ul><ul className="list-disc pl-5 space-y-2"><li>Never the word “move” or “moving”.</li><li>Never a picture of a car made by a computer.</li><li>Never a promise we cannot always keep, or a price without a yes.</li><li>Never a client’s name, phone, address or trip.</li></ul></div></SimpleSection>
    {good.length > 0 && <SimpleSection title="Good examples, already approved"><div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-4">{good.map((p) => <Cover key={p.id} p={p} />)}</div></SimpleSection>}
  </>);
}
