import { LEGACY_PATH } from './registry';

// Links in emails and notifications use the old addresses: /?page=<key>&…
// and /?ticket=<id>. This turns them into the app's real addresses, for the
// first load (OsApp) and for every notification that is clicked.
export function legacyPath(search: string, dept: string | null): string | null {
  const p = new URLSearchParams(search);
  const ticket = p.get('ticket');
  const page = p.get('page');
  const q = (k: string, name = k) => (p.get(k) ? `?${name}=${encodeURIComponent(p.get(k)!)}` : '');
  if (!ticket && !page) return null;
  switch (page) {
    case 'call_center_meeting': return `/call-center/meetings${q('m')}`;
    case 'first_days': return `/call-center/results${q('p')}`;
    case 'driver_follow_up': return '/call-center/driver-follow-up';
    case 'call_center_rota': return `/call-center/rota`;
    case 'recovery_fines': return '/recovery/fines';
    case 'fines_today': return '/call-center/fines';
    case 'messages': return `/call-center/messages${q('m')}`;
    case 'transport': return `/call-center/transport${q('t')}`;
    case 'driver_success': return `/call-center/driver-success${q('t')}`;
    case 'driver_problems': return '/driver-problems';
    case 'lost_trips': return '/call-center/lost-trips';
    case 'applications': return `/fleet/applications${q('app')}`;
    case 'studio': return `/growth/studio${p.get('p') ? q('p') : q('t')}`;
    case 'rooms': return '/meetings/rooms';
    case 'approvals': return '/approvals';
    case 'my_rides': return '/me/transport';
    case 'write': return '/call-center/write';
    case 'owner_news': return '/call-center/write?t=owners';
    case 'news': return '/docs/announcements';
    case 'car_papers': return '/call-center/papers';
    case 'driver_papers': return '/call-center/papers?t=drivers';
    case 'fleet_branding': return '/fleet/branding';
    case 'fleet_home': return '/?as=fleet';
    case 'fleet_approvals': return '/fleet/approvals';
    case 'fleet_suppliers': return '/fleet/suppliers';
    case 'fleet_expenses': return '/fleet/expenses';
    case 'fleet_owners': return '/fleet/owners';
    case 'fleet_care': return '/fleet/care';
    case 'it_desk': return dept === 'it' ? '/' : '/me/tasks';
    case 'it_desk_md': return '/?as=it';
    case 'whats_new': return '/docs/whats-new';
    case 'it_checkin': return '/product/team?checkin=1';
    case 'it_inbox': return '/product/inbox';
    case 'tasks': return '/me/tasks';
    case 'people_today': return '/people/today';
    case 'settings': return '/settings';
    case 'meeting': return `/meetings${p.get('m') ? q('m') : q('tab')}`;
    case 'company_review': return `/company/review${q('month')}`;
    case 'company_budget': return `/company/budgets${q('b')}`;
    case 'it_health': return `/product/health${q('tab')}`;
    case 'it_review': return `/product/review${q('week')}`;
    case 'it_release': return `/product/releases${q('r')}`;
    case 'it_roadmap': return `/product/roadmap${q('i')}`;
    case 'it_issue': return `/product/issues${q('issue')}`;
  }
  if (ticket) {
    const own = page === 'from_call_center' || dept !== 'call_center';
    return `${own ? '/me/cases' : '/call-center/cases'}?ticket=${encodeURIComponent(ticket)}`;
  }
  if (page === 'from_call_center') return '/me/cases';
  return (page && LEGACY_PATH[page]) || null;
}

/** Where a notification's link really goes inside the app. */
export function notificationTarget(link: string | null | undefined, dept: string | null): string | null {
  if (!link) return null;
  if (/^https?:\/\//.test(link)) {
    try { const u = new URL(link); if (u.origin !== window.location.origin) return null; link = u.pathname + u.search; } catch { return null; }
  }
  if (link.startsWith('/?') || link.startsWith('?')) return legacyPath(link.slice(link.indexOf('?')), dept) ?? '/';
  // Only addresses inside the app: never "//other-site" or a backslash trick.
  return link.startsWith('/') && !link.startsWith('//') && !link.includes('\\') ? link : null;
}
