import { CalendarCheck, CarFront, Contact, MessageCircle, Presentation, ShieldCheck, UserRound, Users2, Wallet } from 'lucide-react';
import { Access } from './access';
import { ModuleDef, moduleOfPath, PageDef, visibleModules, visiblePages } from './registry';

// The short menu (MD, 24 Dec 2026): the few places a person works in every
// day, and everything else one click away under More. Nothing is removed:
// every page keeps its address, and Search still finds all of them.

interface Item {
  id: string;             // the module, or a name of its own when `pages` is given
  label?: string;
  icon?: ModuleDef['icon'];
  with?: string[];        // other modules folded into this entry
  pages?: string[];       // only these pages, taken out of their module
  first?: string;         // the page it opens
}
const MD_MENU: Item[] = [
  { id: 'home' },
  { id: 'yes', label: 'Approvals', icon: ShieldCheck, pages: ['approvals'] },
  { id: 'me', label: 'Tasks' },
  { id: 'fleet', with: ['dispatch'] },
  { id: 'trips' },
  { id: 'users', label: 'Users', icon: UserRound, pages: ['insights-users'] },
  { id: 'presentations', label: 'Presentations', icon: Presentation, pages: ['presentations'] },
  { id: 'finance', label: 'Money', icon: Wallet, with: ['recovery'] },
  { id: 'calls' },
  { id: 'people' },
];
const HEAD_MENU: Item[] = [
  { id: 'home', label: 'My role' },
  { id: 'shift-plan', label: 'Shift plan', icon: CalendarCheck, pages: ['calls-rota'] },
  { id: 'messages', label: 'Messages', icon: MessageCircle, pages: ['calls-messages', 'calls-write'] },
  { id: 'transport', label: 'Transport', icon: CarFront, pages: ['calls-transport', 'meeting-rooms'] },
  { id: 'calls', label: 'Calls & cases', first: 'calls-cases' },
  { id: 'our-drivers', label: 'Our drivers', icon: Users2, pages: ['calls-driver-success', 'calls-driver-follow-up', 'calls-lost-trips', 'calls-our-drivers', 'calls-on-shift'] },
  { id: 'my-team', label: 'My team', icon: Contact, pages: ['calls-results', 'calls-meetings'] },
  { id: 'me', label: 'Tasks' },
];

export interface Menu { main: ModuleDef[]; more: ModuleDef[] }

export function menuFor(a: Access): Menu {
  const mods = visibleModules(a);
  const items = a.isMd ? MD_MENU : a.dept === 'call_center' && a.duties.has('route_call_center') ? HEAD_MENU : null;
  if (!items) return { main: mods, more: [] };
  const taken = new Set(items.flatMap((i) => i.pages ?? []));
  const used = new Set<string>();
  const main: ModuleDef[] = [];
  for (const i of items) {
    if (i.pages) {
      const pages = i.pages.map((id) => mods.flatMap((m) => visiblePages(m, a)).find((p) => p.id === id)).filter(Boolean) as PageDef[];
      if (pages.length) main.push({ id: i.id, label: i.label!, icon: i.icon!, base: pages[0].path, pages });
      continue;
    }
    const m = mods.find((x) => x.id === i.id);
    const others = (i.with ?? []).map((id) => mods.find((x) => x.id === id)).filter(Boolean) as ModuleDef[];
    if (!m) continue;
    used.add(m.id); others.forEach((o) => used.add(o.id));
    const own = visiblePages(m, a).filter((p) => !taken.has(p.id));
    const pages = [...own.filter((p) => p.id === i.first), ...own.filter((p) => p.id !== i.first),
      ...others.flatMap((o) => visiblePages(o, a).map((p) => ({ ...p, group: o.label })))];
    main.push({ ...m, label: i.label ?? m.label, icon: i.icon ?? m.icon, pages });
  }
  // A page with its own entry is not listed a second time under More.
  const more = mods.filter((m) => !used.has(m.id)).map((m) => ({ ...m, pages: m.pages.filter((p) => !taken.has(p.id)) })).filter((m) => visiblePages(m, a).length > 0);
  return { main, more };
}

/** The menu entry a page belongs to: the entry that lists it, else its module's. */
export function menuItemOf(path: string, menu: Menu, a: Access): ModuleDef | null {
  const all = [...menu.main, ...menu.more];
  const mod = moduleOfPath(path, a);
  const listed = all.filter((m) => m.pages.some((p) => p.path === path));
  return listed.find((m) => m.id === mod?.id) ?? listed[0]
    ?? all.find((m) => m.id === mod?.id) ?? all.find((m) => mod && m.pages.some((p) => mod.pages.some((q) => q.id === p.id))) ?? null;
}
