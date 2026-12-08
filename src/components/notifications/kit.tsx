import { Fragment, ReactNode } from 'react';
import { AlertTriangle, Bell, CalendarDays, CheckCircle2, Info, ListTodo, MessageSquare, Siren } from 'lucide-react';
import type { Notification, NotificationTone } from '../../lib/supabase';

// What every notification surface (popup, bell, page) shares.

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ', middot: '·', rarr: '→', mdash: '—', ndash: '–' };
const decode = (s: string) => s.replace(/&(#?\w+);/g, (m, k) => ENTITIES[k] ?? m);

/** Plain text of a message that may carry the email's light markup. */
export function plain(s: string | null | undefined): string {
  return decode((s ?? '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
}

/** Renders the email's light markup safely: bold stays bold, every other tag is dropped. */
export function RichText({ text }: { text: string | null | undefined }) {
  const parts = (text ?? '').replace(/<br\s*\/?>/gi, '\n').split(/(<b>[\s\S]*?<\/b>|<strong>[\s\S]*?<\/strong>)/i);
  return (
    <>
      {parts.map((p, i) => {
        const bold = /^<(b|strong)>/i.test(p);
        const t = decode(p.replace(/<[^>]+>/g, ''));
        if (!t) return null;
        const lines = t.split('\n');
        const body: ReactNode = lines.map((l, j) => <Fragment key={j}>{j > 0 && <br />}{l}</Fragment>);
        return bold ? <strong key={i} className="font-semibold text-fg">{body}</strong> : <Fragment key={i}>{body}</Fragment>;
      })}
    </>
  );
}

// Up to the first . ! or ? followed by a space. No lookbehind: Safari before
// 16.4 can't run one, and it broke the notifications there.
const firstSentence = (m: string) => m.match(/^[\s\S]*?[.!?](?=\s)/)?.[0] ?? m;

/** A short title: the rich title, else the first sentence of the message. */
export function titleOf(n: Pick<Notification, 'title' | 'message' | 'type'>): string {
  if (n.title) return plain(n.title);
  const m = plain(n.message);
  const first = firstSentence(m);
  return first.length > 90 ? `${first.slice(0, 87)}…` : first || 'Notification';
}

/** The text under the title (empty when the title already says it all). */
export function bodyOf(n: Pick<Notification, 'title' | 'message'>): string {
  const m = plain(n.message);
  if (!n.title) {
    const first = firstSentence(m);
    return m.slice(first.length).trim();
  }
  return m === plain(n.title) ? '' : m;
}

export function toneOf(n: Pick<Notification, 'tone' | 'type'>): NotificationTone | null {
  if (n.tone) return n.tone;
  if (/emergency|urgent|overdue/.test(n.type)) return 'danger';
  return null;
}

export const TONE: Record<NotificationTone, { bar: string; chip: string; box: string; text: string }> = {
  danger: { bar: 'bg-red-500', chip: 'bg-red-500/10 text-red-600 dark:text-red-300', box: 'border-red-500/30 bg-red-500/[.06]', text: 'text-red-600 dark:text-red-300' },
  warning: { bar: 'bg-amber-500', chip: 'bg-amber-500/10 text-amber-700 dark:text-amber-300', box: 'border-amber-500/30 bg-amber-500/[.07]', text: 'text-amber-700 dark:text-amber-300' },
  good: { bar: 'bg-brand-500', chip: 'bg-brand-500/10 text-brand-700 dark:text-brand-300', box: 'border-brand-500/30 bg-brand-500/[.06]', text: 'text-brand-700 dark:text-brand-300' },
  info: { bar: 'bg-sky-500', chip: 'bg-sky-500/10 text-sky-700 dark:text-sky-300', box: 'border-sky-500/30 bg-sky-500/[.06]', text: 'text-sky-700 dark:text-sky-300' },
};

export function NotifIcon({ n, size = 16 }: { n: Pick<Notification, 'type' | 'tone'>; size?: number }) {
  const tone = toneOf(n);
  const t = n.type;
  const Icon = tone === 'danger' ? (/emergency/.test(t) ? Siren : AlertTriangle)
    : tone === 'warning' ? AlertTriangle
    : tone === 'good' ? CheckCircle2
    : /meeting/.test(t) ? CalendarDays
    : /task/.test(t) ? ListTodo
    : /comment|message/.test(t) ? MessageSquare
    : tone === 'info' ? Info : Bell;
  const cls = tone ? TONE[tone].chip : 'bg-navy-800/[.06] text-fg-muted dark:bg-white/10';
  return <span className={`shrink-0 grid place-items-center rounded-xl ${cls}`} style={{ width: size + 16, height: size + 16 }}><Icon size={size} /></span>;
}

/** "Today", "Yesterday" or the date, for grouping. */
export function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const that = new Date(d); that.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - that.getTime()) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff < 7) return d.toLocaleDateString('en-GB', { weekday: 'long' });
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: today.getFullYear() === d.getFullYear() ? undefined : 'numeric' });
}

export const NOTIFICATIONS_PATH = '/me/notifications';
export const openPath = (id: string) => `${NOTIFICATIONS_PATH}?n=${encodeURIComponent(id)}`;
