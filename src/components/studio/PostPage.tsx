import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, ArrowUp, Check, Circle, ExternalLink, Trash2 } from 'lucide-react';
import DateInput from '../DateInput';
import { Choice, Field } from '../fleetMoney/parts';
import { useAccess } from '../../os/access';
import { useAct } from '../../lib/rooms';
import { askMrKivu } from '../../lib/mrKivuAsk';
import { kigaliDay, kigaliToday } from '../../lib/kigali';
import { isStudioLead, isVideo, StudioData, StudioPost, useStudioUrl } from '../../lib/studio';
import { captionsFrom, Card, cardScenes, cardsReady, fullCards } from '../../lib/showRules';
import { brandCheck, chain, clock, KIND, Kind, mainNumber, PURPOSE, readyPost, readyScript, Scene, sceneLate, speakSeconds, spokenWords, totals, totalSeconds } from '../../lib/studioRules';
import { rwf } from '../../ui/kit';
import { simpleButton, SimpleSection } from '../../ui/simple';
import { CopyButton, Cover, dayText, PurposeTag, thumb, waits, who } from './bits';
import { AddFile, BoostForm, NumbersForm, PostedForm, purposeItems } from './forms';
import { Decide } from './Decide';
import FilmView from './FilmView';
import ShowCards from './ShowCards';
import ShowPlay from './ShowPlay';

const APPS = ['Instagram', 'TikTok', 'Facebook', 'WhatsApp status', 'YouTube', 'LinkedIn'];
const LANG: [('rw' | 'en' | 'fr'), string][] = [['rw', 'Kinyarwanda'], ['en', 'English'], ['fr', 'French']];
type Draft = Pick<StudioPost, 'title' | 'medium' | 'kind' | 'purpose' | 'one_thing' | 'audience' | 'length_s' | 'sound' | 'language' | 'scenes' | 'captions' | 'cover' | 'files' | 'platforms' | 'post_date' | 'post_time' | 'people_in' | 'consent_ok' | 'wait_note' | 'cards' | 'opens' | 'closes'>;
const FIELDS = ['title', 'medium', 'kind', 'purpose', 'one_thing', 'audience', 'length_s', 'sound', 'language', 'scenes', 'captions', 'cover', 'files', 'platforms', 'post_date', 'post_time', 'people_in', 'consent_ok', 'wait_note', 'cards', 'opens', 'closes'] as const;
const draftOf = (p: StudioPost) => Object.fromEntries(FIELDS.map((k) => [k, p[k]])) as unknown as Draft;

/** One post from its script to its numbers. What you type is saved by itself. */
export default function PostPage({ p, d, onBack }: { p: StudioPost; d: StudioData; onBack: () => void }) {
  const a = useAccess(), lead = isStudioLead(a);
  const { busy, error: err, act } = useAct(['studio']);
  // Typing is saved quietly; the lists refresh when the page closes.
  const { error: saveErr, setError, act: keep } = useAct([]);
  const error = err || saveErr;
  const qc = useQueryClient();
  const [f, setF] = useState<Draft>(() => draftOf(p));
  const saved = useRef<Draft>(draftOf(p)), latest = useRef(f);
  const [state, setState] = useState<'' | 'saving' | 'saved' | 'failed'>('');
  const [open, setOpen] = useState<'' | 'play' | 'film' | 'posted' | 'numbers' | 'boost'>('');
  const [note, setNote] = useState<{ scene: number | null; text: string } | null>(null);
  latest.current = f;
  const locked = !lead || p.ask === 'script' || p.ask === 'post' || p.step === 'posted' || p.step === 'dropped';
  const scriptLocked = locked || !!p.script_ok_at || p.step === 'ready', postLocked = locked || p.step === 'ready';
  const changes = useCallback(() => Object.fromEntries(FIELDS.filter((k) => JSON.stringify(latest.current[k]) !== JSON.stringify(saved.current[k])).map((k) => [k, latest.current[k] ?? (k === 'captions' ? {} : '')])), []);
  const running = useRef<Promise<boolean> | null>(null);
  const flush = useCallback(async (): Promise<boolean> => {
    if (running.current) await running.current;
    const c = changes(); if (!Object.keys(c).length) return true;
    const sent = { ...latest.current };
    if ('length_s' in c && c.length_s === '') c.length_s = null as never;
    setState('saving');
    const job = keep('save_studio_post', { p_id: p.id, p: c }).then((r) => { if (r.ok) saved.current = sent; setState(r.ok ? 'saved' : 'failed'); return r.ok; });
    running.current = job; const ok = await job; running.current = null; return ok;
  }, [keep, changes, p.id]);
  // A second after the last letter; and when the page closes.
  useEffect(() => { if (locked || !Object.keys(changes()).length) return; const t = window.setTimeout(() => void flush(), 1200); return () => window.clearTimeout(t); }, [f, locked]); // eslint-disable-line react-hooks/exhaustive-deps
  const flushRef = useRef(flush); flushRef.current = flush;
  const lockedRef = useRef(locked); lockedRef.current = locked;
  useEffect(() => () => { void (lockedRef.current ? Promise.resolve(true) : flushRef.current()).then(() => qc.invalidateQueries({ queryKey: ['studio'] })); }, [qc]);
  // A step forward or an answer: take what the server says.
  useEffect(() => { const x = draftOf(p); if (!Object.keys(changes()).length) { saved.current = x; setF(x); } }, [p.step, p.ask, p.answer_at]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (x: Partial<Draft>) => { setError(''); setF((v) => ({ ...v, ...x })); };
  const go = async (fn: string, args: Record<string, unknown>) => { if (await flush()) await act(fn, { p_id: p.id, ...args }); };

  // An episode of a show: the cards write the script.
  const show = d.shows.find((x) => x.id === p.show_id) ?? null, cards = f.cards ?? [];
  const fixed = scriptLocked || !!show;
  const setCards = (l: Card[], w: { opens?: string; closes?: string } = {}) => { const opens = w.opens ?? f.opens ?? '', closes = w.closes ?? f.closes ?? ''; set({ cards: l, opens, closes, ...(show && !scriptLocked ? { scenes: cardScenes(show, l, opens, closes).scenes } : {}) }); };
  const video = f.medium === 'video';
  const words = spokenWords(f.scenes), speak = f.scenes.reduce((n, x) => n + speakSeconds(x.voice), 0), total = totalSeconds(f.scenes);
  const warn = brandCheck([f.title, ...f.scenes.flatMap((x) => [x.words, x.voice]), ...Object.values(f.captions)].join('\n'));
  const notes = d.notes.filter((x) => x.post_id === p.id);
  const stats = totals(d.stats.filter((x) => x.post_id === p.id)), main = mainNumber(p.purpose, stats, d.after[p.id]);
  const agreed = show ? fullCards(cards, show.cards_n).every((c) => c.agreed) : f.consent_ok;
  const checks = p.step === 'script' ? [...(show ? [cardsReady(cards, show.cards_n)] : []), ...readyScript(f as StudioPost)] : p.step === 'editing' ? [...(show ? [{ ok: fullCards(cards, show.cards_n).every((c) => c.photo), label: 'A photo on every card' }] : []), ...readyPost({ ...(f as StudioPost), ...(show ? { people_in: true, consent_ok: agreed } : {}) })] : [];
  const missing = checks.filter((x) => !x.ok);
  const setScene = (i: number, x: Partial<Scene>) => set({ scenes: f.scenes.map((s, j) => (j === i ? { ...s, ...x } : s)) });
  const swap = (i: number, j: number) => { const l = [...f.scenes]; [l[i], l[j]] = [l[j], l[i]]; set({ scenes: chain(l) }); };
  const quote = [`Script: ${f.title}`, f.kind && `Type: ${KIND[f.kind].label}`, f.purpose && `Purpose: ${PURPOSE[f.purpose].label}`, f.one_thing && `People must remember: ${f.one_thing}`, ...f.scenes.map((s) => `${s.from}-${s.to}s | ${s.see} | ${s.words} | ${s.voice}`)].filter(Boolean).join('\n').slice(0, 3500);
  const ask = (question: string) => askMrKivu({ quote, question });
  const canNote = lead || a.duties.has('route_call_center');
  const say = p.ask ? waits(p) : p.step === 'script' ? 'Write the script, then ask for a yes' : p.step === 'filming' ? 'The script has a yes. Film it' : p.step === 'editing' ? 'Finish it, then ask for a yes' : p.step === 'ready' ? `Approved. It goes out on ${p.post_date ? dayText(p.post_date) : 'its day'}${p.post_time ? ` at ${p.post_time.slice(0, 5)}` : ''}` : p.step === 'posted' ? `Posted on ${dayText(kigaliDay(p.posted_at!))}` : p.step === 'idea' ? `Idea from ${who(d, p.idea_by)}` : 'Put away';

  return (
    <div data-simple-page className="animate-fade-in mx-auto max-w-[1040px] pt-3 pb-16 md:pt-6 flex flex-col gap-12 text-[16px] leading-normal">
      <header>
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 min-h-[44px] text-fg-muted hover:text-fg"><ArrowLeft size={16} /> The Studio</button>
        <div className="mt-2 grid grid-cols-[92px_minmax(0,1fr)] sm:grid-cols-[132px_minmax(0,1fr)] gap-5 sm:gap-8 items-start">
          <Cover p={{ ...p, ...f }} />
          <div className="min-w-0">
            <p className="text-fg-muted">{say}</p>
            {locked ? <h1 className="mt-1 text-[28px] md:text-[36px] leading-[1.15] font-semibold tracking-[-0.02em]">{p.title}</h1> : <textarea aria-label="Name of the post" rows={1} maxLength={90} className="mt-1 w-full resize-none [field-sizing:content] bg-transparent text-[28px] md:text-[36px] leading-[1.15] font-semibold tracking-[-0.02em] rounded-[8px] outline-none focus-visible:ring-2 focus-visible:ring-accent" value={f.title ?? ''} onChange={(e) => set({ title: e.target.value.replace(/\n/g, ' ') })} />}
            <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1">{f.kind && <span>{KIND[f.kind].label}</span>}<PurposeTag p={f.purpose} /><span className="text-fg-muted">{video ? total ? `Video, ${total} seconds` : 'Video' : 'Picture'}</span></p>
            {!locked && <p role="status" className={`mt-1 text-[14px] ${state === 'failed' ? 'text-danger' : 'text-fg-muted'}`}>{state === 'saving' ? 'Saving' : state === 'failed' ? 'Not saved yet' : state === 'saved' ? 'Saved' : 'What you write is saved by itself'}</p>}
          </div>
        </div>
        {p.answer && !p.ask && p.step !== 'posted' && <p className={`mt-5 rounded-[14px] px-5 py-4 ${p.answer_yes ? 'bg-accent-muted' : 'bg-attention-muted'}`}><b>{p.answer_yes ? 'Yes. ' : 'Administration asks for a change: '}</b>{p.answer}</p>}
        {error && <p role="alert" className="mt-4 text-danger">{error}</p>}
        {a.isMd && p.ask && <div className="mt-6 rounded-[20px] border border-accent p-5 sm:p-6"><h2 className="text-[20px] font-semibold mb-3">{p.ask === 'script' ? 'Is this script good to film?' : p.ask === 'boost' ? `Boost it with ${rwf(Number(p.budget))}?` : `Can it go out on ${p.post_date ? dayText(p.post_date) : 'its day'}?`}</h2><Decide key={p.ask} fn="decide_studio" id={p.id} yes={p.ask === 'script' ? 'Yes, film it' : p.ask === 'boost' ? 'Yes, boost it' : 'Yes, post it'} no={p.ask === 'boost' ? 'No' : undefined} why={p.ask === 'boost' ? 'Why not?' : undefined} /></div>}
        {lead && <div className="mt-6 flex flex-wrap items-center gap-3">
          {p.step === 'idea' && <button type="button" disabled={busy} className="btn-primary min-h-[48px] px-6" onClick={() => void go('move_studio_post', { p_to: 'start' })}>Make this post</button>}
          {p.step === 'filming' && <><button type="button" className="btn-primary min-h-[48px] px-6" onClick={() => setOpen('film')}>Open the filming view</button><button type="button" disabled={busy} className={simpleButton} onClick={() => void go('move_studio_post', { p_to: 'filmed' })}>Everything is filmed</button></>}
          {p.step === 'ready' && <button type="button" className="btn-primary min-h-[48px] px-6" onClick={() => setOpen('posted')}>I posted it</button>}
          {p.step === 'posted' && <><button type="button" className="btn-primary min-h-[48px] px-6" onClick={() => setOpen('numbers')}>Add numbers</button>{!p.boosted && !p.boost_yes_at && !p.ask && <button type="button" className={simpleButton} onClick={() => setOpen('boost')}>Ask to boost it</button>}{p.boost_yes_at && !p.boosted && <button type="button" disabled={busy} className={simpleButton} onClick={() => void go('boost_is_on', {})}>The boost is on, {rwf(Number(p.budget))}</button>}</>}
          {p.ask && p.ask !== 'boost' && !a.isMd && <button type="button" disabled={busy} className={simpleButton} onClick={() => void go('move_studio_post', { p_to: 'back' })}>Take it back to change it</button>}
          {!p.ask && ((p.step === 'ready') || (video && p.script_ok_at && ['filming', 'editing'].includes(p.step))) && <button type="button" disabled={busy} className="min-h-[44px] px-3 text-fg-muted hover:text-fg" onClick={() => void go('move_studio_post', { p_to: 'again' })}>{p.step === 'ready' ? 'Change it again' : 'Change the script again'}</button>}
          {p.post_url && /^https:\/\//i.test(p.post_url) && <a href={p.post_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 min-h-[44px] link">Open the post <ExternalLink size={15} /></a>}
        </div>}
      </header>

      {p.step === 'idea' && p.caption && <SimpleSection title="The idea"><p className="max-w-[65ch] whitespace-pre-line">{p.caption}</p></SimpleSection>}

      {p.step === 'posted' && <SimpleSection title="Its numbers">
        {main && <p className="text-[32px] font-semibold tracking-[-0.02em] tabular-nums">{thumb(main.n)} <span className="text-[16px] font-normal tracking-normal text-fg-muted">{main.label}{main.usual !== null ? `, a normal day has ${main.usual}` : ''}</span></p>}
        {stats.has ? <p className="mt-1">{thumb(stats.views)} views, {thumb(stats.likes)} likes, {thumb(stats.comments)} comments, {thumb(stats.shares)} shares, {thumb(stats.saves)} saves</p> : <p className="text-fg-muted">No numbers yet. The first are due two days after the post.</p>}
        {p.lesson && <p className="mt-2"><b>We learned:</b> {p.lesson}</p>}</SimpleSection>}

      {show && <SimpleSection title={show.card_kind === 'driver' ? 'The drivers' : 'The cards'} right={cards.some((c) => c.name.trim()) && <button type="button" className={simpleButton} onClick={() => setOpen('play')}>Play it</button>}>
        <ShowCards p={p} show={show} cards={cards} opens={f.opens ?? ''} closes={f.closes ?? ''} wordsLocked={scriptLocked} photosLocked={postLocked} onChange={(l) => setCards(l)} onWords={(w) => setCards(cards, w)} />
      </SimpleSection>}

      {p.step !== 'idea' && <SimpleSection title="Why this post exists">
        {scriptLocked ? <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-4">{([['What people must remember', f.one_thing], ['For', f.audience], ['Sound', f.sound ? { voice_music: 'Voice and music', music: 'Music only', voice: 'Voice only', none: 'No sound' }[f.sound] : null], ['Language', f.language], ['Where', f.platforms.join(', ')], ['Waits for', p.step === 'posted' ? null : f.wait_note]] as [string, string | null][]).filter((x) => x[1]).map(([k, v]) => <div key={k}><dt className="text-[14px] text-fg-muted">{k}</dt><dd>{v}</dd></div>)}</dl>
          : <div className="space-y-6">
            <Choice label="Which type?" items={(Object.keys(KIND) as Kind[]).map((k) => [k, KIND[k].label])} value={f.kind ?? ''} onChange={(k) => set({ kind: k, purpose: f.purpose ?? KIND[k].purpose, length_s: f.length_s ?? (video ? KIND[k].seconds : null) })} />
            {f.kind && <p className="-mt-4 text-[14px] text-fg-muted">{KIND[f.kind].what}</p>}
            <Choice label="One purpose. What must it do?" items={purposeItems} value={f.purpose ?? ''} onChange={(purpose) => set({ purpose })} />
            {f.purpose && <p className="-mt-4 text-[14px] text-fg-muted">{PURPOSE[f.purpose].what} We count {PURPOSE[f.purpose].count}.</p>}
            <Field label="The one thing people must remember">{(id) => <input id={id} maxLength={160} className="input" value={f.one_thing ?? ''} onChange={(e) => set({ one_thing: e.target.value })} />}</Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6"><Field label="For whom?">{(id) => <input id={id} maxLength={120} className="input" value={f.audience ?? ''} onChange={(e) => set({ audience: e.target.value })} />}</Field><Field label="It waits for something?" hint="For example: after the teaser.">{(id) => <input id={id} maxLength={160} className="input" value={f.wait_note ?? ''} onChange={(e) => set({ wait_note: e.target.value })} />}</Field></div>
            {video && <Choice label="Sound" items={[['music', 'Music only'], ['voice_music', 'Voice and music'], ['voice', 'Voice only'], ['none', 'No sound']]} value={(f.sound ?? '') as 'music'} onChange={(sound) => set({ sound })} />}
            {video && <Choice label="Language" items={['Kinyarwanda', 'English', 'French', 'Mixed'].map((x) => [x, x] as [string, string])} value={f.language ?? ''} onChange={(language) => set({ language })} />}
          </div>}
      </SimpleSection>}

      {video && p.step !== 'idea' && <SimpleSection title="The script" right={f.scenes.length > 0 && <span className="tabular-nums text-fg-muted">{f.scenes.length} scenes, {clock(total)}</span>}>
        {f.scenes.length === 0 && <p className="py-3 text-fg-muted">{show ? 'Fill in the cards. The script writes itself here.' : scriptLocked ? 'No scenes are written.' : 'Start with the first two seconds: what stops the thumb?'}</p>}
        <ol className="divide-y divide-line border-b border-line">{f.scenes.map((x, i) => {
          const late = sceneLate(x), own = notes.filter((n) => n.scene === i);
          return (
            <li key={i} className="py-5 grid grid-cols-1 md:grid-cols-[112px_minmax(0,1fr)] gap-x-6 gap-y-3">
              <div className="flex md:flex-col items-center md:items-start gap-3"><b className="tabular-nums whitespace-nowrap">{clock(x.from)} to {clock(x.to)}</b>
                {!fixed && <label className="flex items-center gap-2 text-[14px] text-fg-muted"><input type="number" min={1} max={60} aria-label={`Seconds of scene ${i + 1}`} className="input w-[68px] tabular-nums" value={Math.max(1, x.to - x.from)} onChange={(e) => { const n = Math.min(60, Math.max(1, Number(e.target.value) || 1)); set({ scenes: chain(f.scenes.map((s, j) => (j === i ? { ...s, to: s.from + n } : s))) }); }} /> sec</label>}
                {!fixed && <span className="flex -ml-1"><button type="button" className="h-11 w-10 grid place-items-center text-fg-muted hover:text-fg disabled:opacity-30" disabled={i === 0} aria-label={`Scene ${i + 1} earlier`} onClick={() => swap(i, i - 1)}><ArrowUp size={16} /></button><button type="button" className="h-11 w-10 grid place-items-center text-fg-muted hover:text-fg disabled:opacity-30" disabled={i === f.scenes.length - 1} aria-label={`Scene ${i + 1} later`} onClick={() => swap(i, i + 1)}><ArrowDown size={16} /></button><button type="button" className="h-11 w-10 grid place-items-center text-fg-muted hover:text-danger" aria-label={`Take scene ${i + 1} out`} onClick={() => set({ scenes: chain(f.scenes.filter((_, j) => j !== i)) })}><Trash2 size={16} /></button></span>}
              </div>
              {fixed ? <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-3"><p><span className="block text-[14px] text-fg-muted">We see</span>{x.see}</p><p><span className="block text-[14px] text-fg-muted">Big words</span><b>{x.words || 'None'}</b></p><p><span className="block text-[14px] text-fg-muted">Voice</span>{x.voice || 'Silence'}</p></div>
                : <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">{([['see', 'We see'], ['words', 'Big words'], ['voice', 'Voice']] as ['see' | 'words' | 'voice', string][]).map(([k, l]) => <label key={k} className="block text-[14px] text-fg-muted">{l}<textarea rows={3} maxLength={500} className="input resize-y mt-1 text-[16px] text-fg" value={x[k]} onChange={(e) => setScene(i, { [k]: e.target.value })} /></label>)}</div>}
              {(late > 0 || own.length > 0 || canNote) && <div className="md:col-start-2 text-[15px] space-y-1">{late > 0 && <p className="text-attention font-medium">The voice needs about {late} second{late === 1 ? '' : 's'} more than this scene has.</p>}
                {own.map((n) => <p key={n.id} className={n.done_at ? 'text-fg-muted line-through' : ''}><b>{who(d, n.by_id)}:</b> {n.body} {!n.done_at && lead && <button type="button" className="link min-h-[44px] px-1" onClick={() => void act('studio_note_done', { p_note: n.id })}>Done</button>}</p>)}
                {canNote && (note?.scene === i ? <NoteForm v={note.text} busy={busy} onChange={(text) => setNote({ scene: i, text })} onClose={() => setNote(null)} onSave={async () => { if ((await act('add_studio_note', { p_id: p.id, p_scene: i, p_body: note.text })).ok) setNote(null); }} /> : <button type="button" className="min-h-[44px] link" onClick={() => setNote({ scene: i, text: '' })}>Write a note<span className="sr-only"> on scene {i + 1}</span></button>)}</div>}
            </li>
          );
        })}</ol>
        {!fixed && <button type="button" className={`${simpleButton} mt-4`} onClick={() => set({ scenes: chain([...f.scenes, { from: total, to: total + 3, see: '', words: '', voice: '' }]) })}>Add a scene</button>}
        {words > 0 && <p className={`mt-5 ${speak > total ? 'text-attention font-medium' : ''}`}>{words} words, about {speak} seconds to say. The video has {total}. {speak > total ? 'It is too long: cut words or give more time.' : speak > total * 0.85 ? 'It fits, but it is tight. Read it aloud with a clock.' : 'It fits.'}</p>}
        {show && !scriptLocked && total > 60 && <p className="mt-2 text-attention font-medium">Keep it under one minute. Take out {total - 60} second{total === 61 ? '' : 's'}: shorter words on the cards.</p>}
        {!scriptLocked && f.scenes.length > 0 && <div className="mt-4 flex flex-wrap items-center gap-2"><span className="text-fg-muted mr-1">Ask Mr. Kivu for</span>{([['three openings', 'Give me three other openings for the first two seconds. Keep the purpose and the one thing to remember.'], ['a shorter version', 'Make this script shorter without losing the one thing to remember. Show me what you cut.'], ['Kinyarwanda and French', 'Write the big words and the voice of this script in natural Kinyarwanda and in French, scene by scene. A native reader will check it.']] as [string, string][]).map(([l, qn]) => <button key={l} type="button" className="min-h-[44px] px-4 rounded-[10px] border border-line hover:bg-hover text-[15px]" onClick={() => ask(qn)}>{l}</button>)}</div>}
      </SimpleSection>}

      {!['idea', 'script', 'filming'].includes(p.step) && <SimpleSection title={video ? 'The video and the words with it' : 'The picture and the words with it'}>
        <div className="space-y-6">
          <div className="flex flex-wrap gap-4">{f.files.map((x) => <FileCard key={x.path} path={x.path} name={x.name} cover={f.cover === x.path} locked={postLocked} onCover={() => set({ cover: x.path })} onRemove={() => set({ files: f.files.filter((y) => y.path !== x.path), cover: f.cover === x.path ? f.files.find((y) => y.path !== x.path)?.path ?? null : f.cover })} />)}
            {!f.files.length && f.cover && <FileCard path={f.cover} name="The picture" cover locked={postLocked} onRemove={() => set({ cover: null })} />}</div>
          {!postLocked && <AddFile folder={`posts/${p.id}`} label={f.files.length ? 'Add another file' : video ? 'Add the video, or its first picture' : 'Add the picture'} onDone={(path, name) => set({ files: [...latest.current.files, { path, name }], cover: latest.current.cover ?? path })} />}
          {show && !postLocked && !f.captions.rw?.trim() && !f.captions.en?.trim() && <button type="button" className={simpleButton} onClick={() => set({ captions: { ...f.captions, ...captionsFrom(show, cards) } })}>Write the first captions from the cards</button>}
          {LANG.map(([k, l]) => (postLocked && !f.captions[k] ? null : <div key={k}>{postLocked ? <><p className="font-medium flex items-center gap-2">{l} <CopyButton text={f.captions[k] ?? ''} /></p><p className="whitespace-pre-line max-w-[65ch]">{f.captions[k]}</p></> : <Field label={`Caption in ${l}`}>{(id) => <textarea id={id} rows={5} maxLength={2200} className="input resize-y" value={f.captions[k] ?? ''} onChange={(e) => set({ captions: { ...f.captions, [k]: e.target.value } })} />}</Field>}</div>))}
          {!postLocked && !show && <><label className="flex items-center gap-3 min-h-[44px]"><input type="checkbox" className="h-5 w-5" checked={f.people_in} onChange={(e) => set({ people_in: e.target.checked, consent_ok: e.target.checked ? f.consent_ok : false })} /> We can recognise somebody in it</label>
            {f.people_in && <label className="flex items-center gap-3 min-h-[44px]"><input type="checkbox" className="h-5 w-5" checked={f.consent_ok} onChange={(e) => set({ consent_ok: e.target.checked })} /> Everyone in it agreed. For a child, the parent agreed</label>}</>}
        </div>
      </SimpleSection>}

      {p.step !== 'idea' && !locked && <SimpleSection title="When and where it goes out">
        <div className="space-y-6"><div className="grid grid-cols-2 gap-4 max-w-[420px]"><div><p className="font-medium mb-1.5">Day</p><DateInput value={f.post_date ?? ''} min={kigaliToday()} onChange={(v) => set({ post_date: v || null })} /></div><Field label="Hour">{(id) => <input id={id} type="time" className="input" value={f.post_time?.slice(0, 5) ?? ''} onChange={(e) => set({ post_time: e.target.value || null })} />}</Field></div>
          <fieldset><legend className="font-medium mb-1.5">Where?</legend><div className="flex flex-wrap gap-2">{APPS.map((x) => { const on = f.platforms.includes(x); return <button key={x} type="button" aria-pressed={on} onClick={() => set({ platforms: on ? f.platforms.filter((y) => y !== x) : [...f.platforms, x] })} className={`min-h-[44px] px-4 rounded-[10px] border text-[15px] ${on ? 'border-accent bg-accent-muted font-semibold' : 'border-line hover:bg-hover'}`}>{x}</button>; })}</div></fieldset></div>
      </SimpleSection>}

      {warn.length > 0 && p.step !== 'posted' && <section role="status" className="rounded-[14px] bg-attention-muted px-5 py-4"><h2 className="font-semibold">Look at this before you send it</h2><ul className="mt-1 list-disc pl-5">{warn.map((w) => <li key={w}>{w}</li>)}</ul></section>}

      {lead && !p.ask && (p.step === 'script' || p.step === 'editing') && <SimpleSection title={p.step === 'script' ? 'Ask for a yes, before filming' : 'Ask for a yes, before posting'}>
        <ul className="space-y-1.5">{checks.map((x) => <li key={x.label} className="flex items-center gap-2.5">{x.ok ? <Check size={18} className="text-success shrink-0" /> : <Circle size={16} className="text-fg-muted shrink-0" />}<span>{x.label}<span className="sr-only">{x.ok ? ', done' : ', still missing'}</span></span></li>)}</ul>
        <button type="button" disabled={busy || missing.length > 0} className="btn-primary mt-5 min-h-[48px] px-6 text-[16px] disabled:opacity-50" onClick={() => void go('ask_studio', { p_what: p.step === 'script' ? 'script' : 'post' })}>{busy ? 'Saving' : 'Ask Administration'}</button>
        {missing.length > 0 && <p className="mt-2 text-[14px] text-fg-muted">Still missing: {missing.map((x) => x.label.toLowerCase()).join(', ')}.</p>}
      </SimpleSection>}

      {canNote && p.step !== 'idea' && <SimpleSection title="Notes on the whole post">
        {notes.filter((n) => n.scene === null).map((n) => <p key={n.id} className={`py-1 ${n.done_at ? 'text-fg-muted line-through' : ''}`}><b>{who(d, n.by_id)}:</b> {n.body} {!n.done_at && lead && <button type="button" className="link min-h-[44px] px-1" onClick={() => void act('studio_note_done', { p_note: n.id })}>Done</button>}</p>)}
        {note && note.scene === null ? <NoteForm v={note.text} busy={busy} onChange={(text) => setNote({ scene: null, text })} onClose={() => setNote(null)} onSave={async () => { if ((await act('add_studio_note', { p_id: p.id, p_scene: null, p_body: note.text })).ok) setNote(null); }} /> : <button type="button" className="min-h-[44px] link" onClick={() => setNote({ scene: null, text: '' })}>Write a note</button>}
      </SimpleSection>}
      {lead && !['posted', 'dropped'].includes(p.step) && !p.ask && <button type="button" disabled={busy} className="self-start min-h-[44px] text-fg-muted hover:text-danger" onClick={() => { if (window.confirm('Put this post away? It leaves the week and the lists.')) void go('move_studio_post', { p_to: 'drop' }).then(onBack); }}>Put it away</button>}
      {open === 'play' && show && <ShowPlay show={show} cards={cards} opens={f.opens ?? ''} closes={f.closes ?? ''} onClose={() => setOpen('')} />}
      {open === 'film' && <FilmView p={p} lead={lead} onClose={() => setOpen('')} />}
      {open === 'posted' && <PostedForm p={p} onClose={() => setOpen('')} />}
      {open === 'numbers' && <NumbersForm p={p} onClose={() => setOpen('')} />}
      {open === 'boost' && <BoostForm p={p} onClose={() => setOpen('')} />}
    </div>
  );
}

const NoteForm = ({ v, busy, onChange, onSave, onClose }: { v: string; busy: boolean; onChange: (t: string) => void; onSave: () => void; onClose: () => void }) => (
  <form className="flex flex-wrap gap-2 py-1" onSubmit={(e) => { e.preventDefault(); onSave(); }}><input autoFocus aria-label="Your note" className="input flex-1 min-w-[220px]" maxLength={600} value={v} onChange={(e) => onChange(e.target.value)} /><button className={simpleButton} disabled={busy || !v.trim()}>Save the note</button><button type="button" className="min-h-[44px] px-2 text-fg-muted" onClick={onClose}>Go back</button></form>
);
function FileCard({ path, name, cover, locked, onCover, onRemove }: { path: string; name: string; cover: boolean; locked: boolean; onCover?: () => void; onRemove: () => void }) {
  const url = useStudioUrl(path);
  return (
    <figure className="w-[180px]">
      <div className="aspect-[4/5] rounded-[14px] overflow-hidden border border-line bg-inset">{url && (isVideo(path) ? <video src={url} controls playsInline preload="metadata" className="h-full w-full object-contain bg-black" /> : <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={name} className="h-full w-full object-cover" /></a>)}</div>
      <figcaption className="text-[14px]"><span className="block truncate pt-1">{cover ? 'Shown first' : name}</span>{!locked && <span className="flex gap-3">{!cover && onCover && <button type="button" className="link min-h-[44px]" onClick={onCover}>Show first</button>}<button type="button" className="min-h-[44px] text-fg-muted hover:text-danger" onClick={onRemove}>Take off</button></span>}{url && locked && <a className="link inline-flex min-h-[44px] items-center" href={url} download target="_blank" rel="noreferrer">Save it on this phone</a>}</figcaption>
    </figure>
  );
}
