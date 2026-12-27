import { useState } from 'react';
import { Plus } from 'lucide-react';
import Modal from '../Modal';
import DateInput from '../DateInput';
import { Choice, Field, Save } from '../fleetMoney/parts';
import { useAct } from '../../lib/rooms';
import { StudioData } from '../../lib/studio';
import { DAYS, Show, started } from '../../lib/showRules';
import { kigaliDay, kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { simpleButton, SimpleSection } from '../../ui/simple';
import { Cover, dayText, waits } from './bits';

/** Shows: what people wait for on their day, every week. */
export default function Shows({ d, lead, open }: { d: StudioData; lead: boolean; open: (id: string) => void }) {
  const [form, setForm] = useState<Show | 'new' | null>(null);
  const today = kigaliToday();
  return (<>
    <p className="-mt-4 max-w-[62ch] text-fg-muted">A show comes back every week on the same day, with new people or new stories. Its next episodes wait here and in the week by themselves.</p>
    {d.shows.map((s) => {
      const own = d.posts.filter((p) => p.show_id === s.id && p.step !== 'dropped'), next = own.filter((p) => p.step !== 'posted'), out = own.filter((p) => p.step === 'posted').sort((a, b) => b.posted_at!.localeCompare(a.posted_at!)).slice(0, 4);
      return (
        <SimpleSection key={s.id} title={s.name} right={lead && <button type="button" className={simpleButton} aria-label={`Change the show ${s.name}`} onClick={() => setForm(s)}>Change the show</button>}>
          <p className="max-w-[62ch]">{s.byline ? `${s.byline}. ` : ''}{s.about}</p>
          <p className="mt-1 text-fg-muted">{s.active ? `Every ${DAYS[s.weekday]} at ${s.post_time.slice(0, 5)}${s.start_on > today ? `, from ${dayText(s.start_on, { day: 'numeric', month: 'long' })}` : ''}` : 'Stopped for now'}</p>
          {next.length + out.length > 0 && <ul className="mt-6 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">{[...next, ...out].map((p) => <li key={p.id}><button type="button" className="group block w-full text-left" onClick={() => open(p.id)}><Cover p={p} className="group-hover:brightness-95" /><span className="block mt-2 font-medium leading-snug">{dayText(p.step === 'posted' ? kigaliDay(p.posted_at!) : p.post_date ?? p.show_day!, { weekday: 'long', day: 'numeric', month: 'long' })}</span><span className={`block text-[15px] ${p.ask ? 'text-attention font-medium' : 'text-fg-muted'}`}>{waits(p)}{started(p) && p.cards.length ? `. ${p.cards.map((c) => c.name).filter(Boolean).join(', ')}` : ''}</span></button></li>)}</ul>}
        </SimpleSection>);
    })}
    {lead && <button type="button" className={`${simpleButton} self-start inline-flex items-center gap-1.5`} onClick={() => setForm('new')}><Plus size={17} /> New show</button>}
    {form && <ShowForm show={form === 'new' ? null : form} onClose={() => setForm(null)} />}
  </>);
}

function ShowForm({ show, onClose }: { show: Show | null; onClose: () => void }) {
  const { busy, error, act } = useAct(['studio']);
  const [f, setF] = useState(() => ({ name: show?.name ?? '', byline: show?.byline ?? '', about: show?.about ?? '', weekday: show?.weekday ?? 3, post_time: show?.post_time.slice(0, 5) ?? '18:00', start_on: show?.start_on ?? shiftDay(kigaliToday(), 7), cards_n: show?.cards_n ?? 3, card_kind: show?.card_kind ?? ('free' as Show['card_kind']), one_thing: show?.one_thing ?? '', opens: show?.opens ?? '', closes: show?.closes ?? '', active: show?.active ?? true }));
  const set = (x: Partial<typeof f>) => setF((v) => ({ ...v, ...x }));
  const missing = f.name.trim().length < 2 ? 'Give the show a name.' : !f.one_thing.trim() ? 'Write what people must remember.' : !f.opens.trim() ? 'Write how it starts.' : !f.closes.trim() ? 'Write how it ends.' : !f.start_on ? 'Choose the first day.' : !f.post_time ? 'Choose the hour.' : undefined;
  return (
    <Modal open onClose={onClose} title={show ? `Change ${show.name}` : 'New show'}>
      <form className="space-y-6 text-[16px]" onSubmit={async (e) => { e.preventDefault(); if ((await act('save_studio_show', { p_id: show?.id ?? null, p: f })).ok) onClose(); }}>
        <Field label="Its name">{(id) => <input id={id} autoFocus maxLength={50} className="input" value={f.name} onChange={(e) => set({ name: e.target.value })} />}</Field>
        <Field label="The line under the name" hint="For example: a report by Mr. Kivu.">{(id) => <input id={id} maxLength={80} className="input" value={f.byline} onChange={(e) => set({ byline: e.target.value })} />}</Field>
        <Field label="What is it?" hint="One sentence.">{(id) => <textarea id={id} rows={2} maxLength={240} className="input resize-y" value={f.about} onChange={(e) => set({ about: e.target.value })} />}</Field>
        {!show && <Choice label="What is on its cards?" items={[['driver', 'Drivers'], ['free', 'Stories or questions']]} value={f.card_kind} onChange={(card_kind) => set({ card_kind })} />}
        <Choice label="How many cards?" items={['1', '3', '5'].map((x) => [x, x] as [string, string])} value={String(f.cards_n)} onChange={(x) => set({ cards_n: Number(x) })} />
        <Choice label="Which day?" items={DAYS.map((x, i) => [String(i), x] as [string, string])} value={String(f.weekday)} onChange={(x) => set({ weekday: Number(x) })} />
        <div className="grid grid-cols-2 gap-4"><Field label="Hour">{(id) => <input id={id} type="time" className="input" value={f.post_time} onChange={(e) => set({ post_time: e.target.value })} />}</Field><div><p className="font-medium mb-1.5">From</p><DateInput value={f.start_on} min={show ? undefined : kigaliToday()} onChange={(start_on) => set({ start_on })} /></div></div>
        <Field label="The one thing people must remember">{(id) => <input id={id} maxLength={160} className="input" value={f.one_thing} onChange={(e) => set({ one_thing: e.target.value })} />}</Field>
        <Field label="It starts with">{(id) => <textarea id={id} rows={2} maxLength={300} className="input resize-y" value={f.opens} onChange={(e) => set({ opens: e.target.value })} />}</Field>
        <Field label="It ends with">{(id) => <textarea id={id} rows={2} maxLength={300} className="input resize-y" value={f.closes} onChange={(e) => set({ closes: e.target.value })} />}</Field>
        {show && <><label className="flex items-center gap-3 min-h-[44px]"><input type="checkbox" className="h-5 w-5" checked={f.active} onChange={(e) => set({ active: e.target.checked })} /> The show goes on every week</label><p className="text-[14px] text-fg-muted">Episodes you already started stay as they are.</p></>}
        <Save busy={busy} error={error} missing={missing}>{show ? 'Save the show' : 'Start the show'}</Save>
      </form>
    </Modal>
  );
}
