import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { Access } from '../os/access';
import { kigaliDay, kigaliToday } from './kigali';
import { shiftDay } from './fleet';
import { Card, Show, started } from './showRules';
import { After, Kind, Num, numbersDue, Purpose, Scene, StudioStep, VoteRow } from './studioRules';

// The Studio (migration 20270108091000): everyone reads, functions write.
export type Captions = Partial<Record<'rw' | 'en' | 'fr', string>>;
export interface StudioFile { path: string; name: string }
export interface StudioPost {
  id: string; title: string | null; caption: string | null; step: StudioStep; step_at: string; medium: 'video' | 'picture'; kind: Kind | null; purpose: Purpose | null; one_thing: string | null; audience: string | null; length_s: number | null; sound: string | null; language: string | null;
  scenes: Scene[]; captions: Captions; cover: string | null; files: StudioFile[]; platforms: string[]; post_date: string | null; post_time: string | null; promised_on: string | null; posted_at: string | null; post_url: string | null; people_in: boolean; consent_ok: boolean; wait_note: string | null;
  ask: 'script' | 'post' | 'boost' | null; ask_at: string | null; answer: string | null; answer_yes: boolean | null; answer_at: string | null; script_ok_at: string | null; post_ok_at: string | null; boosted: boolean; boost_yes_at: string | null; budget: number | null; lesson: string | null; idea_by: string | null; created_at: string;
  show_id: string | null; show_day: string | null; cards: Card[]; opens: string | null; closes: string | null;
}
export interface Note { id: string; post_id: string; scene: number | null; body: string; by_id: string | null; created_at: string; done_at: string | null }
export interface Film { id: string; day: string; from_t: string; to_t: string; place: string; needs_car: boolean; note: string | null; posts: string[]; state: 'asked' | 'yes' | 'no' | 'off'; answer: string | null; asked_at: string }
export interface Stat extends Num { post_id: string }
export interface StudioData { posts: StudioPost[]; shows: Show[]; notes: Note[]; films: Film[]; stats: Stat[]; votes: VoteRow[]; after: Record<string, After>; people: Record<string, string>; comments: string | null }
const COLS = 'id, title, caption, step, step_at, medium, kind, purpose, one_thing, audience, length_s, sound, language, scenes, captions, cover, files, platforms, post_date, post_time, promised_on, posted_at, post_url, people_in, consent_ok, wait_note, ask, ask_at, answer, answer_yes, answer_at, script_ok_at, post_ok_at, boosted, boost_yes_at, budget, lesson, idea_by, created_at, show_id, show_day, cards, opens, closes';

export const isStudioLead = (a: Access) => a.isMd || a.duties.has('social_media');
export const useStudio = (enabled = true) => useQuery({
  queryKey: ['studio', 'all'], enabled, refetchInterval: 60_000,
  queryFn: async (): Promise<StudioData> => {
    const t = kigaliToday();
    const [p, n, f, s, v, a, w, d, h] = await Promise.all([
      supabase.from('content_calendar').select(COLS).order('post_date', { ascending: true, nullsFirst: false }).limit(600), supabase.from('studio_notes').select('*').order('created_at').limit(1000),
      supabase.from('studio_films').select('*').gte('day', shiftDay(t, -30)).order('day').order('from_t'), supabase.from('content_post_stats').select('post_id, platform, captured_at, views, likes, comments, shares, saves').order('captured_at', { ascending: false }).limit(3000),
      supabase.from('content_votes').select('week_start, post_id, voter_id').gte('week_start', shiftDay(t, -120)), supabase.rpc('studio_after'), supabase.from('profiles').select('id, full_name'), supabase.from('studio_days').select('day').order('day', { ascending: false }).limit(1),
      supabase.from('studio_shows').select('*').order('created_at'),
    ]);
    const bad = [p, n, f, s, v, h].find((x) => x.error); if (bad?.error) throw bad.error;
    return {
      shows: (h.data ?? []) as Show[], posts: (p.data ?? []) as unknown as StudioPost[], notes: (n.data ?? []) as Note[], films: (f.data ?? []) as Film[], votes: (v.data ?? []) as VoteRow[], comments: (d.data?.[0]?.day as string | undefined) ?? null,
      stats: ((s.data ?? []) as (Omit<Stat, 'at'> & { captured_at: string })[]).map((x) => ({ ...x, at: x.captured_at })), after: Object.fromEntries(((a.data ?? []) as (After & { post_id: string })[]).map((x) => [x.post_id, x])),
      people: Object.fromEntries(((w.data ?? []) as { id: string; full_name: string }[]).map((x) => [x.id, x.full_name.trim().split(' ').slice(-1)[0]])),
    };
  },
});
export interface ScoreWeek { week: string; learning: boolean; lines: { key: string; label: string; have: number; total: number | null; points: number | null }[] }
export const useStudioScore = (weeks = 4, enabled = true) => useQuery({ queryKey: ['studio', 'score', weeks], enabled, queryFn: async () => { const { data, error } = await supabase.rpc('studio_score', { p_weeks: weeks }); if (error) throw error; return (data ?? []) as ScoreWeek[]; } });

/** What the person in charge has to do now, the most urgent first. */
export function studioTodo(d: StudioData, today: string) {
  const live = d.posts.filter((p) => !['posted', 'dropped', 'idea'].includes(p.step));
  const saved = (id: string) => d.stats.filter((s) => s.post_id === id).map((s) => kigaliDay(s.at));
  return {
    out: live.filter((p) => p.step === 'ready' && !!p.post_date && p.post_date <= today), changes: live.filter((p) => !p.ask && p.answer_yes === false && !!p.answer_at && Date.parse(p.answer_at) >= Date.parse(p.step_at)),
    write: live.filter((p) => p.step === 'script' && !p.ask && (started(p) || (p.post_date ?? '') <= shiftDay(today, 10))), film: live.filter((p) => p.step === 'filming'), finish: live.filter((p) => p.step === 'editing' && !p.ask), waiting: live.filter((p) => p.ask),
    numbers: d.posts.filter((p) => p.step === 'posted' && p.posted_at).map((p) => ({ p, after: numbersDue(kigaliDay(p.posted_at!), saved(p.id), today) })).filter((x): x is { p: StudioPost; after: 2 | 7 } => x.after !== null && x.p.posted_at! > new Date(Date.now() - 30 * 86_400_000).toISOString()),
    ideas: d.posts.filter((p) => p.step === 'idea').length, comments: d.comments === today,
  };
}

const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/quicktime': 'mov' };
/** One picture or clip, at most 50 MB. Pictures are made smaller first. */
export async function uploadStudio(folder: string, file: File): Promise<string> {
  if (!TYPES[file.type]) throw new Error('Choose a picture (JPG, PNG) or a video (MP4).');
  let body: Blob = file, ext = TYPES[file.type];
  if (file.type.startsWith('image/') && file.size > 700_000) {
    const img = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    body = await new Promise<Blob>((ok) => c.toBlob((b) => ok(b ?? file), 'image/jpeg', 0.86)); ext = body === file ? ext : 'jpg';
  }
  if (body.size > 50 * 1024 * 1024) throw new Error('This file is larger than 50 MB. Make it smaller, or keep the video on your phone and add its first picture here.');
  const path = `${folder}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from('studio').upload(path, body, { contentType: body.type || file.type });
  if (error) throw new Error('The file was not saved. Check the connection and try again.');
  return path;
}
/** A picture from the store, or one that came with the website. */
export const useStudioUrl = (path: string | null) => useQuery({
  queryKey: ['studio-file', path], enabled: !!path, staleTime: 50 * 60_000,
  queryFn: async () => { if (path!.startsWith('/')) return path!; const { data, error } = await supabase.storage.from('studio').createSignedUrl(path!, 3600); if (error) throw error; return data.signedUrl; },
}).data ?? null;
export const isVideo = (path: string) => /\.(mp4|mov)$/i.test(path);
