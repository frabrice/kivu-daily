import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Bell, CheckCheck, Mail, MailOpen } from 'lucide-react';
import { supabase, Notification, NotificationStat, NotificationTable } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useAccess } from '../os/access';
import { useNotifications } from '../lib/notifications';
import { notificationTarget } from '../os/legacyLinks';
import { timeAgo } from '../lib/utils';
import { EmptyState, PageHeader } from '../ui/kit';
import { bodyOf, dayLabel, NotifIcon, plain, RichText, TONE, titleOf, toneOf } from '../components/notifications/kit';

// Every notification, and one opened in full: what happened, the numbers,
// and the button that takes you where to act on it.
export default function NotificationsPage() {
  const { profile } = useAuth();
  const access = useAccess();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const { notifications, unreadCount, loading, markRead, markUnread, markAllRead } = useNotifications(profile?.id, 200);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [extra, setExtra] = useState<Notification | null>(null);
  const selectedId = params.get('n');

  // An older one that is not in the first 200: fetch it on its own.
  useEffect(() => {
    if (!selectedId || loading || notifications.some((n) => n.id === selectedId)) { setExtra(null); return; }
    supabase.from('notifications').select('*').eq('id', selectedId).maybeSingle().then(({ data }) => setExtra((data as Notification) ?? null));
  }, [selectedId, loading, notifications]);

  const selected = notifications.find((n) => n.id === selectedId) ?? (extra?.id === selectedId ? extra : null);

  // Opening one marks it read.
  useEffect(() => {
    if (selected && !selected.read) markRead(selected.id);
  }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = filter === 'unread' ? notifications.filter((n) => !n.read || n.id === selectedId) : notifications;
  const groups = useMemo(() => {
    const out: { label: string; items: Notification[] }[] = [];
    for (const n of shown) {
      const label = dayLabel(n.created_at);
      const last = out[out.length - 1];
      if (last?.label === label) last.items.push(n); else out.push({ label, items: [n] });
    }
    return out;
  }, [shown]);

  const select = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('n', id); else next.delete('n');
    setParams(next);
  };

  return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader icon={Bell} title="Notifications"
        subtitle="Everything Kivu Daily tells you, in one place. Open one to see the details and act on it."
        actions={unreadCount > 0 ? <button className="btn-secondary" onClick={markAllRead}><CheckCheck size={14} /> Mark all read</button> : undefined} />

      <div className="grid gap-4 lg:grid-cols-[minmax(320px,400px)_1fr] items-start">
        {/* The list (hidden on phones while one is open) */}
        <section className={`card p-0 overflow-hidden ${selected ? 'hidden lg:block' : ''}`}>
          <div className="flex items-center gap-1 p-2 border-b border-line">
            {(['all', 'unread'] as const).map((f) => (
              <button key={f} onClick={() => setFilter(f)}
                className={`px-3 h-8 rounded-[10px] text-sm font-medium ${filter === f ? 'bg-navy-800 text-white dark:bg-white/15' : 'text-fg-muted hover:bg-hover'}`}>
                {f === 'all' ? 'All' : `Unread${unreadCount ? ` (${unreadCount})` : ''}`}
              </button>
            ))}
          </div>
          <div className="max-h-[calc(100vh-240px)] overflow-y-auto">
            {loading && <div className="p-4 space-y-2">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-14 rounded-xl" />)}</div>}
            {!loading && shown.length === 0 && (
              <p className="text-sm text-fg-subtle text-center py-10">{filter === 'unread' ? 'You have read everything.' : 'No notifications yet.'}</p>
            )}
            {groups.map((g) => (
              <div key={g.label}>
                <p className="sticky top-0 z-10 bg-surface-2/95 backdrop-blur px-4 py-1.5 text-micro font-semibold uppercase tracking-wide text-fg-subtle">{g.label}</p>
                <div className="px-1.5 pb-1.5 space-y-0.5">
                  {g.items.map((n) => {
                    const active = n.id === selectedId;
                    const body = bodyOf(n);
                    return (
                      <button key={n.id} onClick={() => select(n.id)} aria-current={active || undefined}
                        className={`w-full text-left flex gap-3 p-2.5 rounded-xl transition-colors ${active ? 'bg-brand/10 ring-1 ring-brand/40' : n.read ? 'hover:bg-hover' : 'bg-brand/5 hover:bg-brand/10'}`}>
                        <NotifIcon n={n} size={15} />
                        <span className="min-w-0 flex-1">
                          <span className={`block text-sm leading-snug ${n.read ? 'text-fg-muted' : 'text-fg font-semibold'}`}>{titleOf(n)}</span>
                          {body && <span className="block text-xs text-fg-subtle mt-0.5 line-clamp-1">{body}</span>}
                          <span className="block text-[11px] text-fg-subtle mt-1">{timeAgo(n.created_at)}</span>
                        </span>
                        {!n.read && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-500" aria-label="Unread" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* The one that is open */}
        <section className={selected ? '' : 'hidden lg:block'}>
          {selected ? (
            <Detail n={selected} dept={access.dept}
              onBack={() => select(null)}
              onAct={(to) => { if (!selected.read) markRead(selected.id); nav(to); }}
              onToggleRead={() => (selected.read ? markUnread(selected.id) : markRead(selected.id))} />
          ) : (
            <div className="card">
              <EmptyState icon={Bell} title={notifications.length ? 'Pick a notification' : 'Nothing here yet'}
                body={notifications.length ? 'Its details and what to do about it open here.' : 'When something needs you, it shows up here and pops up on your screen.'} />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function Detail({ n, dept, onBack, onAct, onToggleRead }: {
  n: Notification; dept: string | null;
  onBack: () => void; onAct: (to: string) => void; onToggleRead: () => void;
}) {
  const tone = toneOf(n);
  const d = n.details ?? {};
  const target = notificationTarget(n.link, dept);
  const when = new Date(n.created_at);
  const message = plain(n.message);
  // The message is the short version of the intro: shown only when there is no intro.
  const showMessage = !!message && !d.intro && message !== plain(n.title);

  return (
    <article className="card p-0 overflow-hidden animate-fade-in">
      {tone && <div className={`h-1.5 ${TONE[tone].bar}`} />}
      <div className="p-5 sm:p-6 space-y-5">
        <button onClick={onBack} className="lg:hidden inline-flex items-center gap-1 text-sm text-fg-muted hover:text-fg"><ArrowLeft size={15} /> All notifications</button>

        <header className="flex gap-3.5">
          <NotifIcon n={n} size={20} />
          <div className="min-w-0 flex-1">
            <h2 className="text-lg sm:text-xl font-semibold leading-snug text-fg">{titleOf(n)}</h2>
            <p className="text-xs text-fg-subtle mt-1">
              {when.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })} at {when.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · {timeAgo(n.created_at)}
            </p>
          </div>
        </header>

        {d.intro && <p className="text-[15px] leading-relaxed text-fg-muted"><RichText text={d.intro} /></p>}
        {showMessage && <p className="text-[15px] leading-relaxed text-fg-muted"><RichText text={n.message} /></p>}
        {d.alert && <Alert tone={d.alert.tone} text={d.alert.text} />}
        {d.stats && d.stats.length > 0 && <Stats stats={d.stats} />}
        {d.table && d.table.rows.length > 0 && <Table t={d.table} />}
        {d.blocks?.map((b, i) => (
          <section key={i} className="space-y-3">
            {b.heading && <h3 className="text-sm font-semibold text-fg">{plain(b.heading)}</h3>}
            {b.text && <p className="text-sm leading-relaxed text-fg-muted"><RichText text={b.text} /></p>}
            {b.alert && <Alert tone={b.alert.tone} text={b.alert.text} />}
            {b.stats && b.stats.length > 0 && <Stats stats={b.stats} />}
            {b.table && b.table.rows.length > 0 && <Table t={b.table} />}
          </section>
        ))}
        {d.footnote && <p className="text-xs text-fg-subtle"><RichText text={d.footnote} /></p>}
      </div>

      {/* What you can do */}
      <footer className="flex flex-wrap items-center gap-2 px-5 sm:px-6 py-4 border-t border-line bg-inset/50">
        {target && (
          <button className="btn-primary" onClick={() => onAct(target)}>
            {n.action_label ? plain(n.action_label) : 'Open'} <ArrowRight size={14} />
          </button>
        )}
        <button className="btn-secondary" onClick={onToggleRead}>
          {n.read ? <><Mail size={14} /> Mark as unread</> : <><MailOpen size={14} /> Mark as read</>}
        </button>
        {!target && <span className="text-xs text-fg-subtle">Nothing to open for this one.</span>}
      </footer>
    </article>
  );
}

function Alert({ tone, text }: { tone: keyof typeof TONE; text: string }) {
  const t = TONE[tone] ?? TONE.info;
  return <div className={`rounded-xl border px-4 py-3 text-sm leading-relaxed ${t.box}`}><RichText text={text} /></div>;
}

function Stats({ stats }: { stats: NotificationStat[] }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
      {stats.map((s, i) => (
        <div key={i} className="rounded-xl border border-line bg-inset/60 px-3.5 py-3">
          <p className="text-micro font-semibold uppercase tracking-wide text-fg-subtle">{plain(s.label)}</p>
          <p className={`mt-1 text-lg font-semibold tabular-nums ${s.tone ? TONE[s.tone].text : 'text-fg'}`}>{plain(s.value)}</p>
          {s.sub && <p className="text-xs text-fg-subtle mt-0.5">{plain(s.sub)}</p>}
        </div>
      ))}
    </div>
  );
}

const ALIGN = { left: 'text-left', right: 'text-right', center: 'text-center' } as const;
const numeric = (v: string) => /^[\s\d.,%+\-–RWFrwfk]+$/.test(plain(v)) && /\d/.test(v);

function Table({ t }: { t: NotificationTable }) {
  const align = (c: number): keyof typeof ALIGN => t.align?.[c] ?? (t.rows.every((r) => !r[c] || numeric(r[c])) ? 'right' : 'left');
  return (
    <div className="overflow-x-auto rounded-xl border border-line">
      <table className="w-full text-sm">
        <thead className="bg-inset/70">
          <tr>{t.head.map((h, c) => <th key={c} className={`px-3 py-2 text-micro font-semibold uppercase tracking-wide text-fg-subtle whitespace-nowrap ${ALIGN[align(c)]}`}>{plain(h)}</th>)}</tr>
        </thead>
        <tbody>
          {t.rows.map((r, i) => {
            const tone = t.tones?.[i];
            return (
              <tr key={i} className={`border-t border-line ${tone ? TONE[tone].box : ''}`}>
                {r.map((cell, c) => <td key={c} className={`px-3 py-2 align-top ${ALIGN[align(c)]} ${align(c) === 'right' ? 'tabular-nums whitespace-nowrap' : ''} text-fg-muted`}><RichText text={cell} /></td>)}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
