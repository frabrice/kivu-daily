import { useState } from 'react';
import { Copy, Play } from 'lucide-react';
import { isVideo, StudioData, StudioPost, useStudioUrl } from '../../lib/studio';
import { started } from '../../lib/showRules';
import { Kind, PURPOSE, Purpose, STEP } from '../../lib/studioRules';

export const dayText = (d: string, o: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
export const thumb = (n: number) => n.toLocaleString('en-US');
const DOT: Record<Purpose, string> = { known: '#2F6DA8', talk: '#C98A16', trust: '#517A4F', ride: '#0E7C86', drivers: '#8A5BA8' };
/** The purpose, always with its word: the colour only helps the eye. */
export const PurposeTag = ({ p }: { p: Purpose | null }) => (p ? <span className="inline-flex items-center gap-1.5"><i aria-hidden className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: DOT[p] }} />{PURPOSE[p].label}</span> : <span className="text-fg-muted">No purpose yet</span>);

export const waits = (p: StudioPost) => (p.ask === 'script' ? 'Script waits for a yes' : p.ask === 'post' ? 'Waits for a yes' : p.ask === 'boost' ? 'Boost waits for a yes' : p.answer_yes === false && !['posted', 'ready'].includes(p.step) ? 'Change it' : p.step === 'script' && !started(p) ? 'Cards to fill in' : STEP[p.step]);
const LOOK: Record<Kind, string> = { teaser: '#0B1420', how: '#2F5B7C', ride: '#2B4A2F', driver: '#5B4270', behind: '#4A4238', question: '#7A4E08', kigali: '#1F5C63', line: '#517A4F' };

/** The face of a post: its picture, or its first big words on a colour of its type. */
export function Cover({ p, className = '' }: { p: Pick<StudioPost, 'cover' | 'kind' | 'title' | 'scenes' | 'medium'> & Partial<Pick<StudioPost, 'cards'>>; className?: string }) {
  const face = p.cover ?? p.cards?.find((c) => c.photo)?.photo ?? null, url = useStudioUrl(face), film = !!face && isVideo(face);
  const words = p.scenes.find((x) => x.words.trim())?.words.trim() || p.title || '';
  return (
    <span className={`relative block aspect-[4/5] overflow-hidden rounded-[14px] border border-line bg-inset ${className}`}>
      {url ? film ? <video src={`${url}#t=0.5`} muted playsInline preload="metadata" className="absolute inset-0 h-full w-full object-cover" /> : <img src={url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
        : <span className="absolute inset-0 grid place-items-center p-3 text-center text-white" style={{ background: p.kind ? LOOK[p.kind] : '#3A4657' }}><span className="font-semibold leading-tight text-[15px] line-clamp-5 [overflow-wrap:anywhere]">{words}</span></span>}
      {p.medium === 'video' && <span className="absolute right-2 bottom-2 h-7 w-7 grid place-items-center rounded-full bg-black/60 text-white"><Play size={13} fill="currentColor" /><span className="sr-only">Video</span></span>}
    </span>
  );
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return <button type="button" disabled={!text.trim()} className="inline-flex items-center gap-1.5 min-h-[44px] px-3 link disabled:opacity-50" onClick={() => void navigator.clipboard.writeText(text).then(() => { setDone(true); window.setTimeout(() => setDone(false), 2000); })}><Copy size={15} /> <span aria-live="polite">{done ? 'Copied' : label}</span></button>;
}
export const who = (d: StudioData, id: string | null) => (id ? d.people[id] ?? 'Somebody' : 'Somebody');
