import { useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import Modal from '../Modal';
import DateInput from '../DateInput';
import { Choice, Field, Money, Save } from '../fleetMoney/parts';
import { useAuth } from '../../lib/auth';
import { useAct } from '../../lib/rooms';
import { StudioPost, uploadStudio } from '../../lib/studio';
import { PURPOSE } from '../../lib/studioRules';
import { kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';

const K = ['studio'];
/** Adds one picture or clip. */
export function AddFile({ folder, onDone, label, picture }: { folder: string; onDone: (path: string, name: string) => void; label: string; picture?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div>
      <button type="button" disabled={busy} onClick={() => ref.current?.click()} className="min-h-[44px] px-4 rounded-[10px] border border-dashed border-line-strong inline-flex items-center gap-2 text-[15px] hover:bg-hover disabled:opacity-60"><Camera size={17} /> {busy ? 'Saving the file' : label}</button>
      <input ref={ref} type="file" className="hidden" aria-label={label} accept={`image/jpeg,image/png,image/webp${picture ? '' : ',video/mp4,video/quicktime'}`} onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
        if (picture && !f.type.startsWith('image/')) { setError('Choose a photo.'); return; }
        setBusy(true); setError('');
        try { onDone(await uploadStudio(folder, f), f.name); } catch (x) { setError((x as Error).message); }
        setBusy(false);
      }} />
      {error && <p role="alert" className="mt-1 text-danger">{error}</p>}
    </div>
  );
}

export function IdeaForm({ to, onClose }: { to: string; onClose: (sent: boolean) => void }) {
  const { profile } = useAuth();
  const { busy, error, act } = useAct(K);
  const [text, setText] = useState('');
  const [file, setFile] = useState('');
  return (
    <Modal open onClose={() => onClose(false)} title="Send an idea">
      <form className="space-y-6 text-[16px]" onSubmit={async (e) => { e.preventDefault(); if ((await act('send_idea', { p_text: text, p_file: file || null })).ok) onClose(true); }}>
        <Field label="What did you see or hear today that people would love?" hint="One sentence is enough. Never a client’s name or number.">{(id) => <textarea id={id} autoFocus rows={4} maxLength={1000} className="input resize-y" value={text} onChange={(e) => setText(e.target.value)} />}</Field>
        {file ? <p>Your file is added. <button type="button" className="link min-h-[44px]" onClick={() => setFile('')}>Take it off</button></p> : <AddFile folder={`ideas/${profile?.id}`} label="Add a photo or a short clip" onDone={setFile} />}
        <Save busy={busy} error={error} missing={text.trim().length < 5 ? 'Write your idea first.' : undefined}>{`Send it to ${to}`}</Save>
      </form>
    </Modal>
  );
}

export function NewPost({ day, onClose }: { day: string | null; onClose: (id: string | null) => void }) {
  const { busy, error, act } = useAct(K);
  const [title, setTitle] = useState('');
  const [medium, setMedium] = useState<'video' | 'picture'>('video');
  return (
    <Modal open onClose={() => onClose(null)} title="New post">
      <form className="space-y-6 text-[16px]" onSubmit={async (e) => { e.preventDefault(); const r = await act<string>('save_studio_post', { p_id: null, p: { title, medium, ...(day ? { post_date: day } : {}) } }); if (!r.ok || !r.data) return; if ((await act('move_studio_post', { p_id: r.data, p_to: 'start' })).ok) onClose(r.data); }}>
        <Field label="Its name">{(id) => <input id={id} autoFocus maxLength={90} className="input" value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
        <Choice label="What is it?" items={[['video', 'A video, with a script'], ['picture', 'A picture']]} value={medium} onChange={setMedium} />
        <Save busy={busy} error={error} missing={title.trim().length < 2 ? 'Give it a name first.' : undefined}>Start it</Save>
      </form>
    </Modal>
  );
}

export function PostedForm({ p, onClose }: { p: StudioPost; onClose: () => void }) {
  const { busy, error, act } = useAct(K);
  const [url, setUrl] = useState('');
  return (
    <Modal open onClose={onClose} title="It is posted" subtitle={p.title}>
      <form className="space-y-6 text-[16px]" onSubmit={async (e) => { e.preventDefault(); if ((await act('post_is_out', { p_id: p.id, p_url: url })).ok) onClose(); }}>
        <Field label="Paste the link of the post" hint="In Instagram: the three dots, then Copy link.">{(id) => <input id={id} autoFocus inputMode="url" className="input" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} />}</Field>
        <Save busy={busy} error={error} missing={/^https:\/\/\S+/i.test(url.trim()) ? undefined : 'Paste the link first.'}>Save it</Save>
      </form>
    </Modal>
  );
}

export function NumbersForm({ p, onClose }: { p: StudioPost; onClose: () => void }) {
  const { busy, error, act } = useAct(K);
  const apps = p.platforms.length ? p.platforms : ['Instagram'];
  const [app, setApp] = useState(apps[0]);
  const [done, setDone] = useState<string[]>([]);
  const [v, setV] = useState<Record<string, string>>({});
  const [lesson, setLesson] = useState(p.lesson ?? '');
  const n = (k: string) => (v[k] ? Number(v[k]) : null);
  const save = async () => {
    if (!(await act('save_post_numbers', { p_id: p.id, p_platform: app, p_views: n('views'), p_likes: n('likes'), p_comments: n('comments'), p_shares: n('shares'), p_saves: n('saves'), p_lesson: lesson || null })).ok) return;
    const now = [...done, app], next = apps.find((x) => !now.includes(x));
    if (!next) { onClose(); return; }
    setDone(now); setV({}); setApp(next);
  };
  return (
    <Modal open onClose={onClose} title={`Numbers from ${app}`} subtitle={p.title}>
      <form className="space-y-6 text-[16px]" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {apps.length > 1 && <p className="text-fg-muted">{done.length + 1} of {apps.length}. After this one, the next app opens.</p>}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">{[['views', 'Views'], ['likes', 'Likes'], ['comments', 'Comments'], ['shares', 'Shares'], ['saves', 'Saves']].map(([k, l], i) => <Field key={app + k} label={l}>{(id) => <input id={id} autoFocus={i === 0} inputMode="numeric" className="input tabular-nums" value={v[k] ?? ''} onChange={(e) => setV({ ...v, [k]: e.target.value.replace(/\D/g, '').slice(0, 9) })} />}</Field>)}</div>
        <Field label="What did we learn?" hint="One short sentence, for the next video.">{(id) => <input id={id} className="input" maxLength={300} value={lesson} onChange={(e) => setLesson(e.target.value)} />}</Field>
        <Save busy={busy} error={error} missing={v.views ? undefined : 'Write the views first.'}>Save the numbers</Save>
      </form>
    </Modal>
  );
}

export function BoostForm({ p, onClose }: { p: StudioPost; onClose: () => void }) {
  const { busy, error, act } = useAct(K);
  const [amount, setAmount] = useState('');
  return (
    <Modal open onClose={onClose} title="Ask to boost it" subtitle={p.title}>
      <form className="space-y-6 text-[16px]" onSubmit={async (e) => { e.preventDefault(); if ((await act('ask_studio', { p_id: p.id, p_what: 'boost', p_amount: Number(amount) })).ok) onClose(); }}>
        <Field label="How much money?" hint="Administration says yes or no. After a yes, the expense is recorded with the others.">{(id) => <Money id={id} value={amount} onChange={setAmount} />}</Field>
        <Save busy={busy} error={error} missing={Number(amount) > 0 ? undefined : 'Write how much first.'}>Ask</Save>
      </form>
    </Modal>
  );
}

export function FilmingForm({ posts, onClose }: { posts: StudioPost[]; onClose: () => void }) {
  const { busy, error, act } = useAct(K);
  const [f, setF] = useState({ day: shiftDay(kigaliToday(), 1), from: '09:00', to: '12:00', place: '', car: false, note: '' });
  const [ids, setIds] = useState<string[]>(posts.filter((p) => p.step === 'filming').map((p) => p.id));
  const list = posts.filter((p) => p.medium === 'video' && ['script', 'filming'].includes(p.step));
  return (
    <Modal open onClose={onClose} title="Ask for filming time">
      <form className="space-y-6 text-[16px]" onSubmit={async (e) => { e.preventDefault(); if ((await act('ask_filming', { p_day: f.day, p_from: f.from, p_to: f.to, p_place: f.place, p_car: f.car, p_posts: ids, p_note: f.note || null })).ok) onClose(); }}>
        <p className="text-fg-muted">Administration says yes or no to this time. After a yes, the head of the Call Center keeps you free of shifts.</p>
        <div className="grid grid-cols-2 sm:grid-cols-[1.4fr_1fr_1fr] gap-4">
          <div className="col-span-2 sm:col-span-1"><p className="font-medium mb-1.5">Day</p><DateInput value={f.day} min={kigaliToday()} onChange={(day) => setF({ ...f, day })} /></div>
          <Field label="From">{(id) => <input id={id} type="time" className="input" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />}</Field>
          <Field label="To">{(id) => <input id={id} type="time" className="input" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />}</Field></div>
        <Field label="Where?">{(id) => <input id={id} className="input" maxLength={120} value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} />}</Field>
        <label className="flex items-center gap-3 min-h-[44px]"><input type="checkbox" className="h-5 w-5" checked={f.car} onChange={(e) => setF({ ...f, car: e.target.checked })} /> I need a car for it</label>
        {list.length > 0 && <fieldset><legend className="font-medium mb-1">What will you film?</legend>{list.map((p) => <label key={p.id} className="flex items-center gap-3 min-h-[44px]"><input type="checkbox" className="h-5 w-5" checked={ids.includes(p.id)} onChange={(e) => setIds(e.target.checked ? [...ids, p.id] : ids.filter((x) => x !== p.id))} /> {p.title}{p.step === 'script' ? <span className="text-fg-muted">the script has no yes yet</span> : null}</label>)}</fieldset>}
        <Save busy={busy} error={error} missing={!f.day ? 'Choose the day.' : f.to <= f.from ? 'The end must be after the start.' : !f.place.trim() ? 'Write the place.' : undefined}>Ask for this time</Save>
      </form>
    </Modal>
  );
}

export function AlarmForm({ onClose }: { onClose: (sent: boolean) => void }) {
  const { busy, error, act } = useAct(K);
  const [text, setText] = useState('');
  return (
    <Modal open onClose={() => onClose(false)} title="Something serious">
      <form className="space-y-6 text-[16px]" onSubmit={async (e) => { e.preventDefault(); if ((await act('studio_alarm', { p_text: text })).ok) onClose(true); }}>
        <p>An angry comment that many people share, an accident, or a journalist. Administration and the head of the Call Center are told at once. Do not answer it yourself before that.</p>
        <Field label="What happened?" hint="Paste the link if there is one.">{(id) => <textarea id={id} autoFocus rows={4} maxLength={500} className="input resize-y" value={text} onChange={(e) => setText(e.target.value)} />}</Field>
        <Save busy={busy} error={error} missing={text.trim().length < 5 ? 'Write what happened first.' : undefined}>Tell them now</Save>
      </form>
    </Modal>
  );
}

/** The choice of a purpose, each with its one number. */
export const purposeItems = (Object.entries(PURPOSE) as [keyof typeof PURPOSE, (typeof PURPOSE)[keyof typeof PURPOSE]][]).map(([k, v]) => [k, v.label] as [keyof typeof PURPOSE, string]);
