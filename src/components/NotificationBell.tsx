import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Bell, CheckCheck } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useNotifications } from '../lib/notifications';
import { timeAgo } from '../lib/utils';
import { bodyOf, NotifIcon, NOTIFICATIONS_PATH, openPath, titleOf } from './notifications/kit';

export default function NotificationBell() {
  const { profile } = useAuth();
  const nav = useNavigate();
  const { notifications, unreadCount, markRead, markAllRead } = useNotifications(profile?.id, 12);
  const [open, setOpen] = useState(false);
  const [ring, setRing] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const lastUnread = useRef(unreadCount);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onClick); document.removeEventListener('keydown', onKey); };
  }, []);

  // Ring the bell when something new comes in.
  useEffect(() => {
    if (unreadCount > lastUnread.current) setRing(true);
    lastUnread.current = unreadCount;
  }, [unreadCount]);

  const go = (path: string) => { setOpen(false); nav(path); };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="relative p-2 rounded-xl text-fg-subtle hover:text-fg-muted hover:bg-hover transition-colors"
        aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        aria-expanded={open}
      >
        <Bell size={19} className={ring ? 'animate-bell' : ''} onAnimationEnd={() => setRing(false)} />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 bg-red-500 text-white text-micro font-bold rounded-full flex items-center justify-center">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-[min(420px,calc(100vw-1.5rem))] card p-0 z-50 animate-scale-in shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-line">
            <p className="text-sm font-semibold">
              Notifications{unreadCount > 0 && <span className="ml-1.5 text-fg-subtle font-normal">{unreadCount} unread</span>}
            </p>
            {unreadCount > 0 && (
              <button onClick={markAllRead} className="text-xs text-brand-600 dark:text-brand-300 flex items-center gap-1 hover:underline">
                <CheckCheck size={13} /> Mark all read
              </button>
            )}
          </div>

          <div className="max-h-[min(460px,60vh)] overflow-y-auto p-1.5">
            {notifications.length === 0 && (
              <p className="text-sm text-fg-subtle text-center py-8">No notifications yet.</p>
            )}
            {notifications.map((n) => {
              const body = bodyOf(n);
              return (
                <button
                  key={n.id}
                  onClick={() => { if (!n.read) markRead(n.id); go(openPath(n.id)); }}
                  className={`w-full text-left flex gap-3 p-2.5 rounded-xl transition-colors ${n.read ? 'hover:bg-hover' : 'bg-brand/5 hover:bg-brand/10'}`}
                >
                  <NotifIcon n={n} size={15} />
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm leading-snug ${n.read ? 'text-fg-muted' : 'text-fg font-semibold'}`}>{titleOf(n)}</span>
                    {body && <span className="block text-xs text-fg-subtle mt-0.5 line-clamp-2">{body}</span>}
                    <span className="block text-[11px] text-fg-subtle mt-1">{timeAgo(n.created_at)}</span>
                  </span>
                  {!n.read && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-500" aria-label="Unread" />}
                </button>
              );
            })}
          </div>

          <button
            onClick={() => go(NOTIFICATIONS_PATH)}
            className="w-full flex items-center justify-center gap-1.5 px-4 py-3 border-t border-line text-sm font-medium text-brand-700 dark:text-brand-300 hover:bg-hover"
          >
            View all notifications <ArrowRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
