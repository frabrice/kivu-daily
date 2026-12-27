import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Star } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { StudioPost, useStudioUrl } from '../../lib/studio';
import { Card, carName, emptyCard, firstName, fullCards, Show, stampOf, twice } from '../../lib/showRules';
import { Field } from '../fleetMoney/parts';
import { AddFile } from './forms';
import { dayText } from './bits';

export interface ShowDriver { id: string; name: string; car: string | null; shown: string | null; trips: number; stars: number | null; stars_n: number }
export const useShowDrivers = (enabled: boolean) => useQuery({ queryKey: ['studio', 'drivers'], enabled, staleTime: 5 * 60_000, queryFn: async () => { const { data, error } = await supabase.rpc('studio_drivers'); if (error) throw error; return (data ?? []) as ShowDriver[]; } });

function Shot({ path, alt, empty, className }: { path?: string | null; alt: string; empty: string; className: string }) {
  const url = useStudioUrl(path ?? null);
  return <span className={`grid place-items-center overflow-hidden bg-inset text-fg-muted text-[13px] text-center ${className}`}>{url ? <img src={url} alt={alt} className="h-full w-full object-cover" /> : <span className="px-2">{empty}</span>}</span>;
}

/** The cards of one episode: a person or a story each, as they fall in the video. */
export default function ShowCards({ p, show, cards, opens, closes, wordsLocked, photosLocked, onChange, onWords }: {
  p: StudioPost; show: Show; cards: Card[]; opens: string; closes: string; wordsLocked: boolean; photosLocked: boolean; onChange: (l: Card[]) => void; onWords: (x: { opens?: string; closes?: string }) => void;
}) {
  const people = show.card_kind === 'driver', l = fullCards(cards, show.cards_n);
  const drivers = useShowDrivers(people && !wordsLocked);
  const all = drivers.data ?? [], fresh = all.filter((x) => !x.shown), seen = all.filter((x) => x.shown).sort((a, b) => a.shown!.localeCompare(b.shown!));
  const put = (i: number, x: Partial<Card>) => onChange(l.map((c, j) => (j === i ? { ...c, ...x } : c)));
  const swap = (i: number, j: number) => { const n = [...l]; [n[i], n[j]] = [n[j], n[i]]; onChange(n); };
  const choose = (i: number, id: string) => { const d = all.find((x) => x.id === id); onChange(l.map((c, j) => (j !== i ? c : d ? { ...emptyCard(), driver_id: d.id, name: firstName(d.name), car: carName(d.car), trips: d.trips, stars: d.stars, stars_n: d.stars_n } : { ...emptyCard() }))); };
  return (
    <div className="space-y-6">
      {wordsLocked ? <p><span className="block text-[14px] text-fg-muted">It starts with</span>{opens}</p> : <Field label="It starts with">{(id) => <textarea id={id} rows={2} maxLength={300} className="input resize-y" value={opens} onChange={(e) => onWords({ opens: e.target.value })} />}</Field>}
      {people && !wordsLocked && all.length > 0 && <p className="text-fg-muted">{seen.length} of our {all.length} drivers were in the show already.</p>}
      {drivers.error && <p role="alert" className="text-danger">The list of drivers could not be loaded. Reload the page.</p>}
      <ol className="space-y-5">{l.map((c, i) => {
        const stamp = stampOf(c), who = c.name.trim() || `number ${i + 1}`;
        return (
          <li key={i} className="rounded-[20px] border border-line p-4 sm:p-6 grid grid-cols-1 sm:grid-cols-[176px_minmax(0,1fr)] gap-6">
            <div className="flex sm:block items-start gap-4">
              <div className="relative w-[128px] sm:w-[164px] shrink-0 -rotate-2">
                <span className="block bg-white p-2 pb-8 rounded-[6px] shadow-[0_8px_24px_rgba(20,35,58,.18)]"><Shot path={c.photo} alt={c.name} empty={people ? 'The photo of the driver' : 'The picture'} className="aspect-[4/5] rounded-[3px]" /></span>
                <span aria-hidden className="absolute bottom-1.5 inset-x-2 text-center font-semibold text-[#14233A] truncate">{c.name || `Number ${i + 1}`}</span>
                <span aria-hidden className="absolute -left-2 -top-3 h-10 w-10 grid place-items-center rounded-full bg-[#14233A] text-white text-[20px] font-bold">{i + 1}</span>
                {stamp && <span className="absolute -right-3 bottom-9 rotate-[-10deg] rounded-[6px] border-2 border-[#517A4F] bg-white px-2 py-0.5 text-[13px] font-bold uppercase text-[#517A4F] max-w-[130px]">{stamp}</span>}
              </div>
              {people && (c.car_photo || !photosLocked) && <Shot path={c.car_photo} alt={c.car ?? 'The car'} empty="The photo of the car" className="aspect-[4/3] w-[128px] sm:w-[164px] sm:mt-6 rounded-[10px] rotate-1 shadow-[0_6px_18px_rgba(20,35,58,.14)]" />}
            </div>
            <div className="min-w-0 space-y-5">
              <div className="flex items-start justify-between gap-3"><h3 className="text-[20px] font-semibold">Number {i + 1}{c.name ? `, ${c.name}` : ''}</h3>
                {!wordsLocked && <span className="flex -mt-2 -mr-2 shrink-0"><button type="button" disabled={i === 0} aria-label={`${who} earlier`} className="h-11 w-11 grid place-items-center text-fg-muted hover:text-fg disabled:opacity-30" onClick={() => swap(i, i - 1)}><ArrowUp size={17} /></button><button type="button" disabled={i === l.length - 1} aria-label={`${who} later`} className="h-11 w-11 grid place-items-center text-fg-muted hover:text-fg disabled:opacity-30" onClick={() => swap(i, i + 1)}><ArrowDown size={17} /></button></span>}</div>
              {wordsLocked ? <dl className="space-y-3">{([[people ? 'The car' : null, c.car], ['Mr. Kivu says', c.says], [people ? 'Fun fact' : 'And then', c.fun], ['The stamp', stamp]] as [string | null, string | null | undefined][]).filter((x) => x[0] && x[1]).map(([k, v]) => <div key={k}><dt className="text-[14px] text-fg-muted">{k}</dt><dd>{v}</dd></div>)}</dl> : <>
                {people && <Field label="Which driver?">{(id) => <select id={id} className="input" value={c.driver_id ?? (c.name || c.says ? 'other' : '')} onChange={(e) => choose(i, e.target.value)}>
                  <option value="">Choose a driver</option>
                  <optgroup label="Not in the show yet">{fresh.map((x) => <option key={x.id} value={x.id}>{x.name}{x.car ? `, ${carName(x.car)}` : ''}</option>)}</optgroup>
                  {seen.length > 0 && <optgroup label="In the show before">{seen.map((x) => <option key={x.id} value={x.id}>{x.name}, on {dayText(x.shown!, { day: 'numeric', month: 'long' })}</option>)}</optgroup>}
                  <option value="other">Somebody who is not on the list</option></select>}</Field>}
                {twice(l, i) && <p role="alert" className="-mt-3 text-attention font-medium">This driver is on two cards.</p>}
                {!!c.trips && <p className="-mt-3 text-[15px] text-fg-muted inline-flex flex-wrap items-center gap-x-1.5"><Star size={15} /> From the app: {c.trips} trip{c.trips === 1 ? '' : 's'}{c.stars ? `, ${c.stars.toFixed(1)} stars from ${c.stars_n} clients` : '. Not enough stars from clients yet'}</p>}
                <div className={people ? 'grid grid-cols-1 sm:grid-cols-2 gap-5' : ''}><Field label={people ? 'Name on the screen' : 'Its title'}>{(id) => <input id={id} maxLength={40} className="input" value={c.name} onChange={(e) => put(i, { name: e.target.value })} />}</Field>
                  {people && <Field label="The car">{(id) => <input id={id} maxLength={40} className="input" value={c.car ?? ''} onChange={(e) => put(i, { car: e.target.value })} />}</Field>}</div>
                <Field label="What does Mr. Kivu say?" hint={people ? 'Short, like a friend. For example: good trips, smart guy.' : undefined}>{(id) => <textarea id={id} rows={2} maxLength={160} className="input resize-y" value={c.says} onChange={(e) => put(i, { says: e.target.value })} />}</Field>
                <Field label={people ? 'Fun fact' : 'And then?'} hint={people ? 'It must be true. For example: opens the door for you, even when you are late.' : 'The end that makes people smile.'}>{(id) => <textarea id={id} rows={2} maxLength={160} className="input resize-y" value={c.fun} onChange={(e) => put(i, { fun: e.target.value })} />}</Field>
                <Field label="A stamp from Mr. Kivu" hint={people ? 'Two or three words. Empty: the real stars or trips from the app.' : 'Two or three words, if you want.'}>{(id) => <input id={id} maxLength={24} className="input" value={c.stamp ?? ''} onChange={(e) => put(i, { stamp: e.target.value })} />}</Field></>}
              {!photosLocked && <div className="space-y-3"><div className="flex flex-wrap gap-3"><AddFile folder={`posts/${p.id}`} picture label={c.photo ? 'Another photo' : people ? 'Photo of the driver' : 'Add the picture'} onDone={(photo) => put(i, { photo })} />{people && <AddFile folder={`posts/${p.id}`} picture label={c.car_photo ? 'Another car photo' : 'Photo of the car'} onDone={(car_photo) => put(i, { car_photo })} />}</div>
                <label className="flex items-start gap-3 min-h-[44px] pt-2"><input type="checkbox" className="h-5 w-5 mt-0.5 shrink-0" checked={!!c.agreed} onChange={(e) => put(i, { agreed: e.target.checked })} /><span>{people ? `${c.name.trim() || 'The driver'} said yes to be in it, and the fun fact is true` : 'It is true, and nobody in it can be recognised without a yes'}</span></label></div>}
              {photosLocked && <p className="text-[15px] text-fg-muted">{c.agreed ? (people ? 'Said yes to be in it.' : 'Checked: it is true.') : 'The yes is not written yet.'}</p>}
            </div>
          </li>);
      })}</ol>
      {wordsLocked ? <p><span className="block text-[14px] text-fg-muted">It ends with</span>{closes}</p> : <Field label="It ends with">{(id) => <textarea id={id} rows={2} maxLength={300} className="input resize-y" value={closes} onChange={(e) => onWords({ closes: e.target.value })} />}</Field>}
    </div>
  );
}
