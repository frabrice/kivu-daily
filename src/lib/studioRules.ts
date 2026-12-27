// The Studio (MD, 27 Dec 2026): one video, one purpose.
export type Kind = 'teaser' | 'how' | 'ride' | 'driver' | 'behind' | 'question' | 'kigali' | 'line';
export type Purpose = 'known' | 'talk' | 'trust' | 'ride' | 'drivers';
export type StudioStep = 'idea' | 'script' | 'filming' | 'editing' | 'ready' | 'posted' | 'dropped';
export const KIND: Record<Kind, { label: string; what: string; purpose: Purpose; seconds: number }> = {
  teaser: { label: 'Teaser', what: 'Something is coming. Shows little, says nothing more.', purpose: 'known', seconds: 10 },
  how: { label: 'How it works', what: 'One thing explained, step by step.', purpose: 'ride', seconds: 45 },
  ride: { label: 'Real ride', what: 'A client from the door to the place, as it really is.', purpose: 'trust', seconds: 30 },
  driver: { label: 'Driver’s story', what: 'One driver, one true story.', purpose: 'drivers', seconds: 45 },
  behind: { label: 'Behind the scenes', what: 'The office, the Call Center, the cars being washed.', purpose: 'trust', seconds: 25 },
  question: { label: 'Your question', what: 'A real question from a client, answered.', purpose: 'talk', seconds: 30 },
  kigali: { label: 'Kigali life', what: 'A small true moment of the city that people send to a friend.', purpose: 'talk', seconds: 15 },
  line: { label: 'Big line', what: 'One strong sentence on a clean picture.', purpose: 'known', seconds: 8 },
};
export const PURPOSE: Record<Purpose, { label: string; what: string; count: string }> = {
  known: { label: 'Be known', what: 'Many new people see our name.', count: 'views' },
  talk: { label: 'Make people talk', what: 'They comment and send it to a friend.', count: 'comments and shares' },
  trust: { label: 'Build trust', what: 'They see that we are safe and serious.', count: 'saves' },
  ride: { label: 'Get a ride', what: 'They ask for a car the same day.', count: 'more ride requests than a normal day' },
  drivers: { label: 'Find drivers', what: 'Good drivers apply.', count: 'more applications than a normal day' },
};
export const STEP: Record<StudioStep, string> = { idea: 'Idea', script: 'Writing', filming: 'To film', editing: 'To finish', ready: 'Ready to post', posted: 'Posted', dropped: 'Put away' };

export interface Scene { from: number; to: number; see: string; words: string; voice: string; done?: boolean }
const wordCount = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;
/** People speak about two and a half words in a second. */
export const speakSeconds = (t: string) => Math.ceil(wordCount(t) / 2.5);
export const sceneLate = (x: Scene) => speakSeconds(x.voice) - Math.max(0, x.to - x.from);
export const totalSeconds = (l: Scene[]) => l.reduce((n, x) => Math.max(n, x.to), 0);
export const spokenWords = (l: Scene[]) => l.reduce((n, x) => n + wordCount(x.voice), 0);
export const clock = (n: number) => { const s = Math.round(n * 100) / 100, x = String(Math.round((s % 60) * 100) / 100); return `${Math.floor(s / 60)}:${/^\d(\.|$)/.test(x) ? '0' : ''}${x}`; };
/** Each scene keeps its length and starts where the one before ends. */
export function chain(l: Scene[]): Scene[] { let t = 0; return l.map((x) => { const len = Math.max(1, x.to - x.from); const y = { ...x, from: t, to: t + len }; t += len; return y; }); }

/** What our brand never says. A warning, never a block. */
export function brandCheck(text: string): string[] {
  const t = text.toLowerCase(), out: string[] = [];
  if (/\b(move|moves|moving|moved|movement)\b/.test(t)) out.push('We never say “move” or “moving”. Say “ride” or “go”.');
  if (/\b(cheapest|guarantee[ds]?|never late|100 ?%|always on time|number one|no\.? ?1)\b/.test(t)) out.push('This is a promise we cannot always keep. Say what is true.');
  if (/\b\d[\d., ]*\s*(rwf|frw|francs?)\b/.test(t)) out.push('There is a price in it. Check it with Administration first.');
  if (/—/.test(text)) out.push('Write a full stop or a comma instead of the long dash.');
  if (new Set((text.match(/#[\p{L}\p{N}_]+/gu) ?? []).map((x) => x.toLowerCase())).size > 5) out.push('Too many hashtags. Five at most.');
  return out;
}

export interface Ready { ok: boolean; label: string }
export interface PostLike { medium: 'video' | 'picture'; kind: Kind | null; purpose: Purpose | null; one_thing: string | null; scenes: Scene[]; captions: Partial<Record<'rw' | 'en' | 'fr', string>>; cover: string | null; files: unknown[]; post_date: string | null; people_in: boolean; consent_ok: boolean; platforms: string[]; wait_note?: string | null }
export const readyScript = (p: PostLike): Ready[] => [
  { ok: !!p.kind, label: 'The type' }, { ok: !!p.purpose, label: 'One purpose' }, { ok: !!p.one_thing?.trim(), label: 'The one thing to remember' }, { ok: p.scenes.length > 0 && p.scenes.every((x) => x.see.trim()), label: 'Every scene says what we see' },
];
export const readyPost = (p: PostLike): Ready[] => [
  { ok: !!p.kind && !!p.purpose && !!p.one_thing?.trim(), label: 'Type, purpose and the one thing to remember' }, { ok: !!p.cover || p.files.length > 0, label: p.medium === 'picture' ? 'The picture' : 'The finished video, or its first picture' },
  { ok: !!p.captions.rw?.trim(), label: 'Caption in Kinyarwanda' }, { ok: !!p.captions.en?.trim(), label: 'Caption in English' }, { ok: !!p.post_date, label: 'The day it goes out' }, { ok: p.platforms.length > 0, label: 'Where it goes out' }, ...(p.people_in ? [{ ok: p.consent_ok, label: 'Everyone in it agreed' }] : []),
];

export interface Num { views: number; likes: number | null; comments: number | null; shares: number | null; saves: number | null; at: string; platform: string }
/** The newest numbers of each app, added together. */
export function totals(l: Num[]) {
  const last = new Map<string, Num>();
  for (const x of [...l].sort((a, b) => a.at.localeCompare(b.at))) last.set(x.platform, x);
  const sum = (k: 'views' | 'likes' | 'comments' | 'shares' | 'saves') => [...last.values()].reduce((n, x) => n + (x[k] ?? 0), 0);
  return { has: last.size > 0, views: sum('views'), likes: sum('likes'), comments: sum('comments'), shares: sum('shares'), saves: sum('saves') };
}
export interface After { chats: number; chats_usual: number; trips: number; trips_usual: number; applied: number; applied_usual: number }
/** The one number that says if the post did its work. */
export function mainNumber(p: Purpose | null, t: ReturnType<typeof totals>, a?: After | null): { n: number; usual: number | null; label: string } | null {
  if (p === 'ride') return a ? { n: Number(a.trips) + Number(a.chats), usual: Number(a.trips_usual) + Number(a.chats_usual), label: 'ride requests and new chats in one day' } : null;
  if (p === 'drivers') return a ? { n: Number(a.applied), usual: Number(a.applied_usual), label: 'applications in one day' } : null;
  if (!t.has) return null;
  return p === 'talk' ? { n: t.comments + t.shares, usual: null, label: 'comments and shares' } : p === 'trust' ? { n: t.saves, usual: null, label: 'saves' } : { n: t.views, usual: null, label: 'views' };
}
/** Which numbers are due: after 2 days and after 7, for each posted one. */
export function numbersDue(posted: string, saved: string[], today: string): 2 | 7 | null {
  const add = (n: number) => new Date(Date.parse(`${posted}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  for (const n of [7, 2] as const) if (today >= add(n)) return saved.some((d) => d >= add(n)) ? null : n;
  return null;
}
/** Results by type; fewer than three posts say nothing yet. */
export function byKind<P extends { kind: Kind | null; purpose: Purpose | null }>(l: P[], num: (p: P) => number | null) {
  return (Object.keys(KIND) as Kind[]).map((k) => { const own = l.filter((p) => p.kind === k), v = own.map(num).filter((n): n is number => n !== null); return { kind: k, posts: own.length, early: v.length < 3, avg: v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null }; }).filter((x) => x.posts > 0).sort((a, b) => Number(a.early) - Number(b.early) || (b.avg ?? 0) - (a.avg ?? 0));
}
export interface VoteRow { week_start: string; post_id: string; voter_id: string }
/** Most votes wins; at the same number, more views, then the earlier post. */
export function winner(l: { id: string; views: number; at: string }[], votes: VoteRow[], week: string) {
  const c = l.map((p) => ({ ...p, votes: votes.filter((v) => v.week_start === week && v.post_id === p.id).length })).filter((p) => p.votes);
  return c.sort((a, b) => b.votes - a.votes || b.views - a.views || a.at.localeCompare(b.at))[0] ?? null;
}
