import { Link, useLocation } from 'react-router-dom';
import { useUnreadNews } from '../../lib/messages';

/** News nobody should miss: a line on top of every page until it is read. */
export default function NewsBar() {
  const path = useLocation().pathname;
  const l = useUnreadNews().data ?? [];
  if (!l.length || path === '/docs/announcements') return null;
  return (
    <Link to="/docs/announcements" className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 min-h-[48px] px-4 py-2.5 rounded-[10px] bg-accent-muted text-[15px] hover:underline underline-offset-4">
      <span className="min-w-0"><b>News:</b> {l[0].title}{l.length > 1 && ` and ${l.length - 1} more`}</span><span className="font-semibold text-accent-fg">Read it</span>
    </Link>
  );
}
