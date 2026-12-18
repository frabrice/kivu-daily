import { matchPath } from 'react-router-dom';
import { Access } from './access';
import { MODULES, routeTable } from './registry';
import type { Task } from '../lib/supabase';

// Task links: the page where a task is done. A link is only ever an address
// inside Kivu Daily ("/finance/payroll", "/fleet/drivers/<id>"), never another
// site, so a task can't send anyone to a fake page. The database refuses
// anything else too (is_app_path, migration 20261222110000).

export const LINK_LABEL_MAX = 60;

/** The clean in-app address for a link, or null when it isn't one. A full
 *  address of this app (pasted from the browser) is turned into its path. */
export function safeAppPath(raw: string | null | undefined): string | null {
  let s = (raw ?? '').trim();
  if (!s) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) {
    try {
      const u = new URL(s);
      if (typeof window === 'undefined' || u.origin !== window.location.origin) return null;
      s = u.pathname + u.search;
    } catch { return null; }
  }
  if (s.length > 300 || !s.startsWith('/') || s.startsWith('//') || /[\\\s<>"'`]/.test(s) || /^\/[a-z][a-z0-9+.-]*:/i.test(s)) return null;
  try {
    const base = 'https://kivu.invalid';
    const u = new URL(s, base);
    if (u.origin !== base) return null;
    return u.pathname + u.search;
  } catch { return null; }
}

// Object pages (driver, car, case…) live outside the registry, in OsApp's
// routes. Keep these rules the same as there.
const OBJECT_PAGES: { pattern: string; label: string; can: (a: Access) => boolean }[] = [
  { pattern: '/fleet/drivers/:id', label: 'the driver', can: (a) => a.in('fleet', 'it', 'finance') },
  { pattern: '/fleet/cars/:id', label: 'the car', can: (a) => a.in('fleet', 'it', 'finance') },
  { pattern: '/finance/owners/:id', label: 'the car owner', can: (a) => a.in('finance') },
  { pattern: '/people/:id', label: 'the person', can: (a) => a.isMd || a.dept === 'finance' },
  { pattern: '/call-center/agents/:id', label: 'the agent', can: (a) => a.isMd },
  { pattern: '/cases/:id', label: 'the case', can: () => true },
  { pattern: '/non-insider/:id', label: 'the Non-Insider driver', can: (a) => a.in('fleet', 'it', 'call_center') },
];

const ALL_PAGES = MODULES.flatMap((m) => m.pages);

export type LinkPage = { label: string; allowed: boolean } | null;

/** Which page an address opens and whether this person may open it.
 *  null: no such page in Kivu Daily. */
export function pageOfLink(path: string, access: Access): LinkPage {
  const pathname = path.split('?')[0];
  const mine = routeTable(access).find((p) => matchPath(p.path, pathname));
  if (mine) return { label: mine.label, allowed: true };
  const obj = OBJECT_PAGES.find((o) => matchPath(o.pattern, pathname));
  if (obj) return { label: obj.label, allowed: obj.can(access) };
  const any = ALL_PAGES.find((p) => matchPath(p.path, pathname));
  return any ? { label: any.label, allowed: false } : null;
}

// Tasks made before links existed that still know their page.
const SMART_FALLBACK: Record<string, { to: string; label: string }> = {
  drivers_offline: { to: '/call-center/on-shift', label: 'Open Ours On Shift' },
};

/** Whether a task has a page to open (no need to know who is looking). */
export const hasTaskLink = (task: Pick<Task, 'link_path' | 'smart_key'>) =>
  !!safeAppPath(task.link_path) || !!(task.smart_key && SMART_FALLBACK[task.smart_key]);

export interface TaskLink { to: string; label: string; page: LinkPage }

/** The button a task shows, if it has a page. */
export function taskLink(task: Pick<Task, 'link_path' | 'link_label' | 'smart_key'>, access: Access): TaskLink | null {
  const to = safeAppPath(task.link_path);
  if (to) {
    const page = pageOfLink(to, access);
    const label = task.link_label?.trim().slice(0, LINK_LABEL_MAX) || (page ? `Open ${page.label}` : 'Open the page');
    return { to, label, page };
  }
  const fb = task.smart_key ? SMART_FALLBACK[task.smart_key] : undefined;
  return fb ? { to: fb.to, label: fb.label, page: pageOfLink(fb.to, access) } : null;
}

/** Pages a person creating a task can pick, grouped by module. */
export function pickablePages(access: Access): { module: string; pages: { path: string; label: string }[] }[] {
  return MODULES.map((m) => ({
    module: m.label,
    pages: m.pages.filter((p) => !p.hidden && !p.path.includes(':') && (!p.can || p.can(access)))
      .filter((p, i, xs) => xs.findIndex((x) => x.path === p.path) === i)
      .map((p) => ({ path: p.path, label: p.label })),
  })).filter((g) => g.pages.length > 0);
}
