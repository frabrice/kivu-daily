// Shows (MD, 27 Dec 2026): the same video idea every week, with other cards.
// The first is the Friday 5: five drivers, a report by Mr. Kivu.
import { type Scene, speakSeconds } from './studioRules.ts';

export interface Card { driver_id?: string | null; name: string; car?: string | null; says: string; fun: string; stamp?: string | null; photo?: string | null; car_photo?: string | null; agreed?: boolean; trips?: number | null; stars?: number | null; stars_n?: number | null }
export interface Show { id: string; name: string; byline: string | null; about: string | null; weekday: number; post_time: string; start_on: string; cards_n: number; card_kind: 'driver' | 'free'; one_thing: string; opens: string; closes: string; active: boolean }
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const emptyCard = (): Card => ({ name: '', says: '', fun: '' });
/** Always as many cards as the show has. */
export const fullCards = (l: Card[], n: number): Card[] => Array.from({ length: Math.max(n, l.length) }, (_, i) => l[i] ?? emptyCard());
export const written = (c: Card) => !!c.name.trim() && !!c.says.trim() && !!c.fun.trim();
/** "UWIMANA Eric" is Eric on the screen. */
export const firstName = (full: string) => { const w = full.trim().split(/\s+/); const x = w.find((y) => y !== y.toUpperCase()) ?? w[w.length - 1] ?? ''; return x.charAt(0).toUpperCase() + x.slice(1).toLowerCase(); };
/** "GEELY EX2" is Geely EX2; BYD stays BYD. */
export const carName = (t: string | null | undefined) => (t ?? '').trim().split(/\s+/).map((w) => (/\d/.test(w) || w.length <= 3 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())).join(' ');
/** What lands last: a word from Mr. Kivu, or the real stars or trips from the app. */
export const stampOf = (c: Card) => c.stamp?.trim() || (c.stars ? `${c.stars.toFixed(1)} stars` : (c.trips ?? 0) >= 10 ? `${c.trips} trips` : '');
const end = (t: string) => { const x = t.trim(); return !x || /[.!?…]$/.test(x) ? x : `${x}.`; };

export type Beat = { part: 'open' | 'drop' | 'story' | 'close'; card: number };
/** The whole script, from the cards: the opening, two beats for each card, the end. */
export function cardScenes(show: Pick<Show, 'name' | 'card_kind'>, cards: Card[], opens: string, closes: string): { scenes: Scene[]; beats: Beat[] } {
  const scenes: Scene[] = [], beats: Beat[] = []; let t = 0;
  const add = (beat: Beat, least: number, see: string, words: string, voice: string) => { const n = Math.max(least, speakSeconds(voice)); scenes.push({ from: t, to: t + n, see, words, voice }); beats.push(beat); t += n; };
  const ours = cards.filter((c) => c.name.trim());
  if (!ours.length) return { scenes, beats };
  add({ part: 'open', card: -1 }, 3, `Boom. ${ours.length} photo${ours.length === 1 ? '' : 's'} fall on the table, one after the other. Mr. Kivu looks up from the report`, show.name.toUpperCase(), end(opens));
  ours.forEach((c, i) => {
    const name = c.name.trim(), car = c.car?.trim(), stamp = stampOf(c), n = i + 1;
    if (show.card_kind === 'driver') add({ part: 'drop', card: i }, 3, `Boom. The photo of ${name} falls.${car ? ` Boom. The car lands next to it: ${car}` : ''}`, `${n}. ${name.toUpperCase()}`, `Number ${n}. ${name}!${car ? ` ${end(car)}` : ''}`);
    else add({ part: 'drop', card: i }, 2, `Boom. The picture of “${name}” falls`, `${n}. ${name.toUpperCase()}`, `Number ${n}. ${end(name)}`);
    add({ part: 'story', card: i }, 4, `Mr. Kivu reads from the report, then winks.${stamp ? ` Boom. The stamp lands: ${stamp}` : ''}`, stamp.toUpperCase(), show.card_kind === 'driver' ? `${end(c.says)} Fun fact: ${end(c.fun)}` : `${end(c.says)} ${end(c.fun)}`);
  });
  add({ part: 'close', card: -1 }, 4, `All ${ours.length === 1 ? 'of it' : `${ours.length} photos`} together on the table. The logo and our words`, 'WHO IS YOUR NUMBER 1?', end(closes));
  if (ours.length === 1) scenes[scenes.length - 1].words = show.name.toUpperCase();
  return { scenes, beats };
}
/** An episode counts as planned when somebody has started its cards. */
export const started = (p: { show_id?: string | null; cards?: unknown[] | null }) => !p.show_id || !!p.cards?.length;
export function cardsReady(l: Card[], n: number) { const k = fullCards(l, n).filter(written).length; return { ok: k >= n && l.every(written), label: `All ${n} cards are written${k < n ? ` (${k} so far)` : ''}` }; }
/** The same driver twice in one episode, or shown before while others wait. */
export function twice(l: Card[], i: number) { const id = l[i]?.driver_id; return !!id && l.some((c, j) => j !== i && c.driver_id === id); }
const list = (l: string[], and: string) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} ${and} ${l[l.length - 1]}`);
/** First captions, from the names. A Kinyarwanda reader checks them. */
export function captionsFrom(show: Pick<Show, 'name' | 'byline'>, l: Card[]) {
  const n = l.map((c) => c.name.trim()).filter(Boolean), tail = '\n\nBeyond Transport, Into the Future.\n#KivuRide #MrKivu #Kigali';
  return { rw: `${show.name}, raporo ya Mr. Kivu. 🎬\n${list(n, 'na')}.\nNi nde wa mbere kuri wowe? Twandikire muri comments. 👇${tail}`, en: `${show.name}${show.byline ? `, ${show.byline.charAt(0).toLowerCase()}${show.byline.slice(1)}` : ''}. 🎬\n${list(n, 'and')}.\nWho is your number 1? Tell us in the comments. 👇${tail}` };
}
