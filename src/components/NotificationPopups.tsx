import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, X } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useNewNotifications } from '../lib/notifications';
import type { Notification } from '../lib/supabase';
import { bodyOf, NotifIcon, NOTIFICATIONS_PATH, openPath, TONE, titleOf, toneOf } from './notifications/kit';

// A strong popup for each notification that arrives while Kivu Daily is open.
// Up to three at once; urgent ones stay until closed, others leave after 12 s
// (the bar at the bottom shows the time left and stops while hovered).
const MAX = 3;
const STAY_MS = 12000;

export default function NotificationPopups() {
  const { profile } = useAuth();
  const nav = useNavigate();
  const [items, setItems] = useState<Notification[]>([]);

  useNewNotifications(profile?.id, (n) => {
    setItems((list) => (list.some((x) => x.id === n.id) ? list : [n, ...list].slice(0, MAX)));
  });

  const close = (id: string) => setItems((list) => list.filter((x) => x.id !== id));
  const open = (n: Notification) => { close(n.id); nav(openPath(n.id)); };

  if (items.length === 0) return null;
  return (
    <div className="fixed z-[70] top-16 right-3 left-3 sm:left-auto sm:w-[400px] flex flex-col gap-2.5 pointer-events-none" aria-live="polite" role="region" aria-label="New notifications">
      {items.map((n) => {
        const tone = toneOf(n);
        const urgent = tone === 'danger';
        const body = bodyOf(n);
        return (
          <div
            key={n.id}
            role={urgent ? 'alert' : 'status'}
            className="toast pointer-events-auto relative overflow-hidden rounded-2xl bg-surface-2 border border-line shadow-2xl ring-1 ring-black/5 dark:ring-white/10 animate-slide-in-right"
          >
            <span className={`absolute inset-y-0 left-0 w-1.5 ${tone ? TONE[tone].bar : 'bg-brand-500'}`} />
            <div className="flex gap-3 p-4 pl-5">
              <NotifIcon n={n} size={18} />
              <button onClick={() => open(n)} className="min-w-0 flex-1 text-left">
                <p className={`text-[11px] font-semibold uppercase tracking-wide ${tone ? TONE[tone].text : 'text-brand-700 dark:text-brand-300'}`}>
                  {urgent ? 'Urgent' : 'New notification'}
                </p>
                <p className="mt-0.5 text-[15px] font-semibold leading-snug text-fg">{titleOf(n)}</p>
                {body && <p className="mt-1 text-sm text-fg-muted line-clamp-2">{body}</p>}
              </button>
              <button onClick={() => close(n.id)} className="self-start -mr-1 -mt-1 p-1.5 rounded-lg text-fg-subtle hover:text-fg hover:bg-hover" aria-label="Close">
                <X size={16} />
              </button>
            </div>
            <div className="flex items-center gap-2 px-5 pb-4">
              <button onClick={() => open(n)} className="btn-primary">
                Open <ArrowRight size={14} />
              </button>
              <button onClick={() => { setItems([]); nav(NOTIFICATIONS_PATH); }} className="btn-ghost">View all</button>
            </div>
            {!urgent && (
              <span
                className={`toast-timer absolute bottom-0 left-0 h-[3px] w-full ${tone ? TONE[tone].bar : 'bg-brand-500'} opacity-60`}
                style={{ ['--toast-ms' as string]: `${STAY_MS}ms` }}
                onAnimationEnd={() => close(n.id)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
