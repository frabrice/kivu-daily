// The videos of the Studio: what is posted and where. No imports, so the tests can read it.
export type VideoPlace = 'YouTube' | 'Instagram' | 'TikTok' | 'X';
export const PLACES: VideoPlace[] = ['YouTube', 'Instagram', 'TikTok', 'X'];
export type VideoGroup = 'kivu' | 'drivers' | 'riders' | 'kids' | 'prestige' | 'other';
export const GROUPS: [VideoGroup, string][] = [['kivu', 'Meet Mr. Kivu'], ['drivers', 'For drivers'], ['riders', 'For riders'], ['kids', 'Kivu Kids, for parents'], ['prestige', 'Kivu Prestige'], ['other', 'Other videos']];
export type VideoLanguage = 'en' | 'rw' | 'fr' | 'any';
export const LANGUAGE: Record<VideoLanguage, string> = { en: 'English', rw: 'Kinyarwanda', fr: 'French', any: 'All languages' };

export interface VideoOut { video_id: string; platform: VideoPlace; posted_on: string; url: string | null }
export interface Video {
  id: string; film: string; grp: VideoGroup; sort: number; name: string; about: string | null; language: VideoLanguage; seconds: number | null; voice: 'later' | 'in' | 'none';
  cover: string | null; tall: string | null; wide: string | null; tall_bytes: number | null; wide_bytes: number | null; out: VideoOut[];
}
export type Shape = 'tall' | 'wide';
/** YouTube takes the wide file; the others take the tall one. */
export const shapeFor = (p: VideoPlace): Shape => (p === 'YouTube' ? 'wide' : 'tall');
export const isOut = (v: Pick<Video, 'out'>) => v.out.length > 0;

export type VideoFilter = 'all' | 'not' | 'posted';
export interface FilmOf { film: string; grp: VideoGroup; name: string; about: string | null; cover: string | null; seconds: number | null; versions: Video[] }
/** One film with its languages, in the order they are watched. English first. */
export function films(l: Video[], filter: VideoFilter): FilmOf[] {
  const by = new Map<string, Video[]>();
  for (const v of [...l].sort((a, b) => a.sort - b.sort || a.language.localeCompare(b.language))) if (filter === 'all' || isOut(v) === (filter === 'posted')) by.set(v.film, [...(by.get(v.film) ?? []), v]);
  return [...by.values()].map((x) => ({ film: x[0].film, grp: x[0].grp, name: x[0].name, about: x[0].about, cover: x.find((v) => v.cover)?.cover ?? null, seconds: x[0].seconds, versions: x }));
}
export const size = (n: number | null) => (n ? `${Math.max(1, Math.round(n / 1_048_576))} MB` : '');
/** The name of the file on the phone or the computer: "Kivu Ride - Sign up - English - YouTube.mp4". */
export const fileName = (v: Pick<Video, 'name' | 'language'>, shape: Shape) => `${['Kivu Ride', v.name.replace(/[\\/:*?"<>|]+/g, ''), v.language === 'any' ? '' : LANGUAGE[v.language], shape === 'wide' ? 'YouTube' : 'Phone'].filter(Boolean).join(' - ')}.mp4`;
