import type { Access } from '../../os/access';
import type { NavKey } from '../AppShell';
import { ModuleDef, PageDef, visibleModules, visiblePages } from '../../os/registry';
import { HELP_CONTENT, HelpEntry } from '../../lib/helpContent';

// Mr. Kivu's welcome tour: what he says to each role.
//
// The first time (version 1), Mr. Kivu shows each person EVERYTHING they
// have: every page of their own work, their own day, every other module they
// can open, what he can do, and how to get the most out of Kivu Daily. The
// page list comes from the registry (so a new page joins the tour by
// itself), the words from the page's description, the How to use help
// (src/lib/helpContent.ts) and the notes below. The tour is split into
// chapters; any chapter can be skipped.
//
// Later, when Mr. Kivu gets a major new skill, add the next version to
// WHATS_NEW and raise TOUR_VERSION: people who saw an older version get only
// those few "what's new" steps, once. Small changes never show a tour.
//
// Staff-facing text says "Administration", never "the MD".

export interface TourStep {
  id: string;
  title: string;
  body: string;
  points?: string[];
  // What to point at: CSS selectors, the first one visible on screen wins.
  // No target (or none visible, e.g. on a phone): the card sits in the middle.
  target?: string[];
  // Open this page first, so the menu and the page are the real ones.
  // Skipped when the person can't open that page.
  page?: string;
  // The small label next to what we point at.
  hint?: string;
  // The part of the tour this step belongs to ("Skip this part" jumps past it).
  chapter?: string;
}

export interface TourContext {
  access: Access;
  firstName: string;
  // Mr. Kivu makes PDF and Excel files (on when that skill is live).
  files: boolean;
}

// Mr. Kivu makes PDF and Excel files (branch claude/mr-kivu-explore-files).
// Turn on in the release that deploys that skill: the tour becomes version 2,
// so people who saw version 1 get the short "what's new" once, and people who
// never saw it get the full tour with files in it.
export const FILES_READY = true;

// Version 3: the department dashboards review (Dec 2026). Each person gets the
// steps for what changed in their own work, once.
export const TOUR_VERSION = FILES_READY ? 3 : 1;

// ------------------------------------------------------------ where things are
const ORB = ['button[aria-label^="Ask Mr. Kivu"] .mk-orb', 'button[aria-label^="Ask Mr. Kivu"]'];
const CREATE = ['button[aria-label="Create new"]'];
const SEARCH = ['button[aria-label="Search"]'];
const BELL = ['button[aria-label^="Notifications"]'];
const ACCOUNT = ['button[aria-label="Account menu"]'];
const TABS = ['div[role="tablist"][aria-label="Open pages"]'];
const link = (path: string) => [`aside a[href="${path}"]`, `nav a[href="${path}"]`, `a[href="${path}"]`];
const mod = (label: string, path: string) => [`nav[aria-label="Modules"] button[aria-label="${label}"]`, `nav[aria-label="Main"] a[href="${path}"]`];
const key = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ + J' : 'Ctrl + J';

// Who can see driver money (driver_money_viewer() in the database): they also get payment and fine files.
const seesMoney = (a: Access) => a.isMd || ['fleet', 'finance', 'it', 'call_center'].includes(a.dept ?? '') || a.grants.has('recovery');
const filesLine = (c: TourContext) => `Make files: ask for a PDF or an Excel of ${seesMoney(c.access) ? 'trips, payments, drivers, cars, shifts and more' : 'trips, drivers, cars, shifts and more'}, and download it from the chat (the link works for an hour)`;

// Short tours for later skills: version -> steps.
export const WHATS_NEW: Record<number, { title: string; steps: (c: TourContext) => TourStep[] }> = FILES_READY ? {
  2: {
    title: 'I make PDF and Excel files now',
    steps: (c) => [
      { id: 'new-files', target: ORB, hint: `Ask me here (${key})`,
        title: 'Ask me for a PDF or an Excel',
        body: 'Ask in your own words, for example "make me an Excel of this week\'s trips". If I need to know more (PDF or Excel, which dates), I ask. Then a card appears under my answer with a Download button.',
        points: [
          seesMoney(c.access)
            ? 'Trips, driver payments, fines, drivers, cars, the team, shifts and company invoices'
            : 'Trips, drivers, cars, the team and shifts. Files leave out driver money, and the card says what was left out',
          'The link works for an hour. Need it again later? Just ask again',
        ] },
      { id: 'new-explore', target: ORB,
        title: 'I know Kivu Explore and Tahura too',
        body: 'Ask me how an Explore booking works: paying, moving the date, refunds, and who to call.' },
    ],
  },
  3: {
    title: 'Your dashboards have new parts',
    steps: (c) => dashboardNews(c.access),
  },
} : {};

// What changed on each department's dashboards (dashboard review, Dec 2026).
// A step whose page the person can't open is skipped by the tour.
function dashboardNews(a: Access): TourStep[] {
  const d = a.dept ?? '';
  const out: TourStep[] = [];
  const step = (id: string, page: string, title: string, body: string, points?: string[]): TourStep =>
    ({ id: `n3-${id}`, page, target: link(page), hint: 'New here', title, body, points });
  if (d === 'call_center') {
    out.push(
      step('our-drivers', '/call-center/our-drivers', 'Our drivers: payments and who should be driving',
        'Each driver now shows what they owe, what they paid this week, their next payment date and unpaid fines. You can see them, Recovery records them. So when a driver asks "did you get my payment?", you can answer.',
        ['The "Who should be driving now" tab is the old Ours On Shift page', 'Click a driver\'s name to open their page and log a call about money: Recovery sees it too']),
      step('commissions', '/call-center/commissions', 'Commission calls: the list makes itself',
        'Every morning, "To call today" lists the drivers who owe commission from their cash trips. No more typing names and amounts: call, then tap what they said.'),
      step('new-call', '/call-center/cases', 'New call: the caller\'s trips',
        'Type the caller\'s phone number and their last 5 trips appear with the fare and how they paid. Tap the trip they are calling about: it is saved with the case.'),
      step('live', '/call-center', 'Live board: your numbers and riders to call back',
        'At the top, your own numbers today. Below, today\'s commission calls and promises due, and riders who gave a low rating, wrote a complaint or were flagged in the last 3 days.'),
      step('team', '/call-center/team', 'Team and Directory are one page', 'Who is in charge of what, and the phone directory, now as two tabs.'),
    );
  }
  if (d === 'fleet' || d === 'finance' || a.isMd) {
    out.push(step('fleet', '/fleet', 'Fleet: papers, each car\'s week, servicing',
      'The Fleet overview has new boxes.',
      ['Papers expiring: RURA licence, insurance, registration and driving licences, in one list',
        'Each car this week: its fares against 360,000 a week, weakest car first',
        'When riders find no driver: the hours to move a shift or freelance cover to',
        'Servicing: each car\'s mileage and km to its next service']));
  }
  if (d === 'fleet' || d === 'finance' || a.grants.has('recovery') || a.isMd) {
    out.push(step('recovery', '/recovery', 'Recovery: promises due today',
      'This week starts with the drivers who promised to pay today and haven\'t yet. When you open a driver in My drivers, you also see the last calls to them, from Recovery and the Call Center.'));
  }
  if (d === 'it') {
    out.push(
      step('health', '/product/health', 'Health: messages and data sync',
        'Two new tabs. Messages shows the emails and notifications that didn\'t arrive, and lets you check if one person got theirs. Data sync shows whether the Kivu Ride app syncs are on time, and what differs.'),
      step('answers', '/admin/mr-kivu', 'Mr. Kivu answers is yours now',
        'What staff ask me and what I answer. The ones marked "Not right" or that failed are your bug list.'),
      { id: 'n3-it-money', title: 'Driver money: you see it, Recovery records it',
        body: 'Since 18 December IT no longer records driver payments. The Payments log, Receipts and Open & close weeks pages left your menu; This week, My drivers and Fines are there to see.' },
    );
  }
  if (d === 'finance') {
    out.push(
      { id: 'n3-desk', page: '/', target: mod('Home', '/'), hint: 'Your home', title: 'Your desk: dates due and the month-end pack',
        body: 'Lower on your home page:',
        points: ['Dates due this month: PAYE, RSSB and VAT by the 15th, pay day, owner and supplier payments',
          'Commissions of the last 7 days, and budgets against what was spent',
          'The month-end pack: last month in one Excel or PDF, one click'] },
      step('non-insider', '/non-insider', 'Non-Insider: who owes commission',
        'You can open Non-Insider now. At the top, each driver who owes commission from the last 14 days, and whether the Call Center called them.'),
    );
  }
  if (d === 'marketing_sales_bd') {
    out.push(
      step('content', '/growth/content', 'The Content calendar is yours', 'Plan, edit and post the content from here.'),
      { id: 'n3-growth', page: '/', target: mod('Home', '/'), hint: 'Your home', title: 'Riders and companies, in numbers',
        body: 'Lower on your home page:',
        points: ['New riders this week, riders who came back, trips per rider, the busiest hours and top pickup areas',
          'Each company this month against last month: the ones slowing down say "call them"'] },
    );
  }
  if (a.isMd) {
    out.push({ id: 'n3-md', page: '/', target: mod('Home', '/'), hint: 'Your home', title: 'Every department against its goal',
      body: 'Your home now has one line per department with three numbers against a goal, green, amber or red, and "Things that slipped": idle cars, old cases, broken promises, expired papers and late tasks.' });
  }
  out.push({ id: 'n3-search', target: SEARCH, hint: 'Click here', title: 'Search a phone number',
    body: 'Type a phone number and find everything with it: the driver, the cases and their trips. #1234 finds a trip, and a company name finds the company. Trips, Calls & cases and Companies also have an Excel button now.' });
  return out;
}

// ------------------------------------------------------------ what each page is
// The How to use help, for the pages it still describes as they are today.
const HELP_FOR: Record<string, NavKey> = {
  '/finance/revenue': 'finance_revenue', '/finance/collections': 'finance_fleet_collections', '/finance/owners': 'finance_vehicle_owners',
  '/finance/confirmations': 'finance_deposit_confirmations', '/finance/payroll': 'finance_payroll', '/finance/driver-payroll': 'finance_driver_payroll',
  '/finance/suppliers': 'finance_suppliers', '/finance/transfers': 'finance_transfers', '/finance/expenses': 'finance_expense_claims',
  '/finance/accounts': 'finance_accounts', '/finance/reconciliation': 'finance_reconciliation',
  '/me/calendar': 'calendar', '/me/analytics': 'analytics', '/me/comments': 'comments', '/me/cases': 'from_call_center',
  '/docs/documents': 'documents', '/docs/announcements': 'announcements', '/docs/meeting-notes': 'meetings', '/settings': 'settings',
  '/call-center/cases': 'call_center_tickets', '/call-center/scripts': 'call_center_scripts', '/call-center/queue': 'call_center_queue',
  '/call-center/directory': 'call_center_directory', '/call-center/outreach': 'call_center_outreach', '/call-center/analytics': 'call_analytics',
  '/non-insider': 'non_insider', '/fleet/branding': 'fleet_branding',
};
const help = (path: string): HelpEntry | undefined => { const k = HELP_FOR[path]; return k ? HELP_CONTENT[k] : undefined; };

// Mr. Kivu's own words for a page: what it is (instead of the description),
// a tip, and the label he points with. Pages with no description need one.
type Note = { what?: string; tip?: string; hint?: string };
const NOTES: Record<string, Note> = {
  // My work
  '/me/tasks': { hint: 'Your day starts here', tip: 'Some tasks tick themselves when the work is done in Kivu Daily. Close the rest the same day, with a note when something is not done.' },
  '/me/week-close': { tip: 'Do it every Saturday, before the week is closed: what is missing now is easy to fix, later it is not.' },
  '/me/employment': { tip: 'Download your contract, sign it, and upload the signed copy here.' },
  '/me/notifications': { tip: 'Each notification says what to do. When the bell at the top shows a number, start here.' },
  // Call Center
  '/call-center': { tip: 'Keep it open during your shift: the oldest cases and the call-backs due are what to do next.' },
  '/call-center/our-drivers': { tip: 'Use it to answer "where is my driver?", to see who is online now, and to tell a driver what they paid and owe. Recovery records payments; you see them. The second tab shows who should be driving now.' },
  '/call-center/on-shift': { what: 'Our Insider drivers who should be driving now. Call anyone who is offline during their shift. Our drivers get trips first.', hint: 'Check this every shift' },
  '/call-center/trip-calls': { what: 'Call Non-Insider drivers after their trips: how is the app, and would they like branding or our device for more passengers.' },
  '/call-center/daily-report': { what: 'The Call Center report for any day: bookings, shifts and what each agent did.' },
  '/call-center/shifts': { what: 'Who worked which Call Center shift, and every agent\'s record.' },
  // Fleet & Recovery
  '/fleet': { what: 'Your Fleet at a glance: cars, drivers, papers expiring, each car\'s week against 360,000, the hours riders find no driver, and servicing.', tip: 'Start here every morning.' },
  '/fleet/drivers': { what: 'Every driver, from applying to active, with their papers, car, shift and history.', tip: 'Keep each driver\'s papers and phone number up to date: the Call Center and Finance use them too.' },
  '/fleet/cars': { what: 'Every car we manage: its owner, its drivers, its papers and its state.' },
  '/fleet/applications': { hint: 'New drivers arrive here' },
  '/fleet/days-off': { what: 'Driver days off and pauses (sick, garage, accident, leave).', tip: 'Enter a day off before it happens: an approved day off costs the driver nothing.' },
  '/recovery': { hint: 'Every day', tip: 'Look at it every morning: promises due today are at the top, then who has not paid for today. Open the week on Monday and close it on Saturday.' },
  '/call-center/commissions': { tip: 'The list to call is worked out from the cash trips every morning: call, then tap what the driver said.' },
  '/product/health': { tip: 'When someone says "I never got it", look in the Messages tab first.' },
  '/admin/mr-kivu': { tip: 'The answers marked "Not right" or that failed are the first things to fix.' },
  '/recovery/fines': { what: 'Every fine and damage charge on a driver, and what is still owed on it.' },
  '/recovery/payments': { what: 'Every driver payment, in order, with who recorded it.' },
  '/recovery/leaderboard': { what: 'Drivers ranked by how well they pay and work.' },
  // Finance
  '/finance': { hint: 'Your Finance' },
  '/finance/confirmations': { tip: 'Confirm deposits the same day they arrive, so Recovery and the drivers see the truth.' },
  '/finance/newsletters': { what: 'The newsletters that go to car owners about their cars.' },
  '/finance/team': { what: 'The Finance team and who does what.' },
  '/trips/invoices': { hint: 'Unpaid first', tip: 'Chase the overdue ones first.' },
  // IT & Product
  '/product/inbox': { hint: 'Requests land here', tip: 'Triage it every day: every "Request to IT" from the company arrives here.' },
  '/product/issues': { tip: 'Keep the board up to date: the weekly review and the health page are built from it.' },
  '/product/decisions': { tip: 'Write a decision down when you make it, with the reason.' },
  // Growth
  '/growth/campaigns': { what: 'Campaigns to bring riders, drivers and companies in, each with its contacts moving through a pipeline.' },
  '/growth/follow-ups': { what: 'Every lead you talked to, and when to call them back.', tip: 'Set the next call date before you hang up.' },
  '/growth/posts': { what: 'Our posts and the post of the week.' },
  '/growth/content': { what: 'Plan each post: idea, drafted, scheduled, posted.', tip: 'Plan the week\'s posts ahead, not on the day.' },
  // Shared
  '/meetings': { tip: 'Mark attendance and write the actions in the meeting, not after.' },
  '/docs/help': { what: 'How to use every page of Kivu Daily, step by step.' },
  '/dispatch': { tip: 'Book a ride for a caller, a friend or family, and follow it until the driver arrives.' },
  // Administration
  '/admin': { what: 'Administration\'s own panel: people, departments, recurring tasks and settings for the whole company.' },
  '/people': { what: 'Every department and its people.' },
  '/people/leaderboard': { what: 'The team ranked by tasks done this week.' },
  '/people/search': { what: 'Search every task in the company.' },
  '/people/activity': { what: 'Everything done in Kivu Daily, by whom and when.' },
};

const short = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const tipsOf = (path: string) => {
  const n = NOTES[path];
  const fromHelp = (help(path)?.tips ?? []).filter((t) => t.length <= 260).slice(0, n?.tip ? 1 : 2);
  return [...(n?.tip ? [n.tip] : []), ...fromHelp].map((t) => `Tip: ${t}`);
};

function pageStep(p: PageDef, chapter: string, m?: ModuleDef): TourStep {
  const n = NOTES[p.path];
  return {
    // The page in the menu; if the menu shows another module there, the module's own button.
    id: `p:${p.path}`, chapter, page: p.path, target: [...link(p.path), ...(m ? mod(m.label, p.path) : [])], hint: n?.hint ?? 'Click here',
    title: p.label,
    body: n?.what ?? p.description ?? help(p.path)?.blurb ?? `The ${p.label} page.`,
    points: tipsOf(p.path),
  };
}

// The pages of a module worth a step each: no hidden pages, no pages that
// need an id, each address once; the many product pages become one step.
function pageSteps(m: ModuleDef, a: Access, chapter: string): TourStep[] {
  const pages = visiblePages(m, a).filter((p, i, arr) => !p.hidden && !p.path.includes(':') && arr.findIndex((x) => x.path === p.path) === i);
  const out: TourStep[] = [];
  const products = pages.filter((p) => /^\/product\/products\/[^/]+$/.test(p.path));
  for (const p of pages) {
    if (products.includes(p)) {
      if (p !== products[0]) continue;
      out.push({ id: 'p:products', chapter, page: p.path, target: link(p.path), hint: 'Each product has a page',
        title: 'One page for every product',
        body: 'Each product has its own page: its features, how far each one is, and the work on it.',
        points: [products.map((x) => x.label).join(' · ')] });
      continue;
    }
    out.push(pageStep(p, chapter, m));
  }
  return out;
}

// A module the person can open but that is not their own work: one step.
function moduleStep(m: ModuleDef, a: Access, chapter: string): TourStep | null {
  const pages = visiblePages(m, a).filter((p, i, arr) => !p.hidden && !p.path.includes(':') && arr.findIndex((x) => x.path === p.path) === i);
  if (!pages.length) return null;
  const more = pages.length > 7 ? [`…and ${pages.length - 6} more pages`] : [];
  return {
    id: `m:${m.id}`, chapter, page: pages[0].path, target: mod(m.label, pages[0].path), hint: 'Click here',
    title: pages.length === 1 ? pages[0].label : m.label,
    body: pages.length === 1 ? (NOTES[pages[0].path]?.what ?? pages[0].description ?? `${m.label} is open to you too.`) : `${m.label} is open to you too. Its pages:`,
    points: pages.length === 1 ? tipsOf(pages[0].path).slice(0, 1) : [...pages.slice(0, more.length ? 6 : 7).map((p) => (p.description ? `${p.label}: ${short(p.description)}` : p.label)), ...more],
  };
}

// ------------------------------------------------------------ the roles
type Story = {
  role: string;          // "as <role>"
  work: string;          // the chapter about their work
  modules: string[];     // their own modules: every page gets a step
  intro: TourStep;       // their work in one sentence, pointing at their module
  extra?: TourStep[];    // after their pages (Kivu Explore and Tahura)
  ask: string[];         // what to ask Mr. Kivu
  coach?: TourStep;
  habits: string[];      // how to get the most out of it
};

const EXPLORE_CC: TourStep = {
  id: 'explore', title: 'Kivu Explore is coming, and you are its first line',
  body: 'Travelers will book visits from Tahura (tours, parks, experiences) inside the Kivu Ride app, with the ride there in one payment. When they call 6023, you help them.',
  points: [
    'Move the date: free, up to 24 hours before the start',
    'Cancel 24 hours or more before: everything back',
    'Cancel less than 24 hours before: the ride back if no driver has left yet, half of the visit',
    'Cancelled by the host, Tahura or Kivu Ride: everything back, always',
    'An exception (a no-show because of illness, say) needs Administration\'s OK',
  ],
};

const STORIES: Record<string, Story> = {
  call_center: {
    role: 'a Call Center agent', work: 'Your Call Center', modules: ['calls', 'dispatch'],
    intro: { id: 'intro', target: mod('Call Center', '/call-center'), hint: 'Your Call Center',
      title: 'Your work is the voice of Kivu Ride',
      body: 'You answer every caller on 6023, make sure every booking gets a car, and keep our drivers on the road. Start your shift in Kivu Daily, and end it with the shift report before you sign out.' },
    extra: [EXPLORE_CC],
    ask: ['Who is online now?', 'Which of our drivers are offline in their shift?'],
    coach: { id: 'coach', target: ORB,
      title: "I'm here to help and guide you",
      body: 'I watch the Call Center numbers with you: calls answered, cases closed on time, bookings that got a car. When your numbers go low, I\'ll tell you, and show you how to bring them back up. You can see a driver\'s payments on Our drivers; Recovery records them.' },
    habits: [
      'Start your shift on time, and end it with the shift report',
      'Check "Who should be driving now" (in Our drivers) at the start and in the middle of every shift',
      'Log every call, even a short one, so nothing gets lost',
      'Hand a case on with a clear note, and follow it until the caller is told',
      'Not sure what to say? The Script Book has it, or ask me',
    ],
  },

  fleet: {
    role: 'Fleet & Operations', work: 'Your Fleet & Operations', modules: ['fleet', 'recovery'],
    intro: { id: 'intro', target: mod('Fleet', '/fleet'), hint: 'Your Fleet',
      title: 'Your work keeps every car earning',
      body: 'Drivers, cars, shifts, days off and payments: you make sure every car we manage is on the road with a driver who pays.' },
    extra: [{ id: 'explore', title: 'Kivu Explore trips are coming',
      body: 'Travelers will book Tahura visits with a Kivu Ride car in one payment. Those rides have a set time and place, so the right driver must be ready. When a traveler moves the date, the driver moves too.' }],
    ask: ['Which cars did not pay this week?', 'Who is offline in their shift now?'],
    coach: { id: 'coach', target: ORB,
      title: 'I help you fill in the forms too',
      body: 'Send me a photo of an ID, a driving licence or a yellow card, and I fill in the new driver or new car form for you. You check it and save it. I also tell you early when a car stops paying or a driver keeps going offline.' },
    habits: [
      'Look at Recovery every morning: who has not paid for today',
      'Open the week on Monday and close it on Saturday',
      'Enter days off before they happen',
      'Keep every driver\'s and car\'s papers up to date',
      'Send me ID and yellow-card photos instead of typing the forms',
    ],
  },

  finance: {
    role: 'Finance', work: 'Your Finance', modules: ['finance', 'trips'],
    intro: { id: 'intro', target: mod('Finance', '/finance'), hint: 'Your Finance',
      title: 'Your work is every franc in and out',
      body: 'What we made, spent and lost, the banks, owners, payroll and invoices, and every car against its 360,000 a week.' },
    extra: [{ id: 'explore', title: 'Kivu Explore and Tahura: the money',
      body: 'Kivu Ride is the seller. The traveler pays one charge with two lines: the visit at Tahura\'s price (no markup) and the Kivu Ride ride.',
      points: [
        'Kivu Ride earns its normal commission on the ride only',
        'Every Monday we settle with Tahura for the bookings completed the week before, net of refunds',
        'MoMo refunds will go through Administration\'s approval queue at first',
        'Amounts are kept in the currency charged, at the rate fixed when the booking was held',
      ] }],
    ask: ['Which invoices are overdue?', 'What did drivers pay this week?'],
    coach: { id: 'coach', target: ORB,
      title: 'I keep an eye on the money with you',
      body: 'Ask me who owes what, which owners are due, or how the week is going against target. When collections fall behind, I\'ll tell you early.' },
    habits: [
      'Confirm deposits the same day they arrive',
      'Do the Saturday close every week',
      'Chase overdue invoices first',
      'Match every account to its bank statement at least once a month',
    ],
  },

  it: {
    role: 'IT & Product', work: 'Your IT & Product', modules: ['product'],
    intro: { id: 'intro', target: mod('IT & Product', '/product'), hint: 'Your IT & Product',
      title: 'Your work is building what Kivu Ride runs on',
      body: 'The apps, Kivu Daily, Tahura and me. Kivu Explore brings Tahura\'s visits into the Kivu Ride app with the ride in one payment; the Tahura developer portal (it needs the portal code) holds the API guide, keys and webhooks.' },
    ask: ['What is open in the IT inbox?', 'How many trips did the app do today?'],
    coach: { id: 'coach', target: ORB,
      title: 'I fill in forms for you too',
      body: 'Send me an ID, licence or yellow-card photo and I fill in the new driver or car form. I\'m a product too: my page shows what I can do and what comes next.' },
    habits: [
      'Triage the Inbox every day',
      'Keep issues on the board up to date, so the weekly review is right',
      'Write decisions down when you make them',
    ],
  },

  marketing_sales_bd: {
    role: 'Marketing, Sales & BD', work: 'Your Growth', modules: ['growth'],
    intro: { id: 'intro', target: mod('Growth', '/growth/campaigns'), hint: 'Your Growth',
      title: 'Your work brings riders, drivers and companies in',
      body: 'Campaigns, follow-ups and the companies whose people ride with Kivu Ride.' },
    ask: ['How is the week going?', 'How do I add a campaign?'],
    habits: ['Log every lead the day you talk to them', 'Set the next call date before you hang up'],
  },

  social_media: {
    role: 'Social Media', work: 'Your Growth', modules: ['growth'],
    intro: { id: 'intro', target: mod('Growth', '/growth/posts'), hint: 'Your Growth',
      title: 'Your work is how people see Kivu Ride',
      body: 'Posts, the post of the week, and the content calendar.' },
    ask: ['How is the week going?', 'How do I plan a post?'],
    habits: ['Plan the week\'s posts ahead', 'Ask me what happened this week that is worth a post'],
  },

  md: {
    role: 'Administration', work: 'Running the company', modules: [],
    intro: { id: 'intro', page: '/', target: mod('Home', '/'), hint: 'Your day',
      title: 'You see the whole company',
      body: 'Home shows what needs you, the numbers and what changed. Every department, every driver and every franc is open to you.' },
    extra: [
      { id: 'md-team', page: '/people/today', target: link('/people/today'), hint: 'Every morning',
        title: 'Team today, and my drafts',
        body: 'Everyone\'s tasks for the day. Each morning at 06:00 I draft tasks for the team from the live numbers. You approve or skip them here; nothing reaches anyone without your OK.' },
      { id: 'md-dash', page: '/admin/dashboards', target: link('/admin/dashboards'), hint: 'Click here',
        title: 'Open anyone\'s dashboard',
        body: 'See Kivu Daily exactly as one person sees it. Open me there and press the map button to watch the tour they get.' },
      { id: 'md-explore', title: 'Kivu Explore and Tahura',
        body: 'Explore sells Tahura visits with a Kivu Ride car in one charge. Kivu Ride is the seller, settles with Tahura every Monday, and you will approve MoMo refunds in a refund queue here until they become automatic.' },
    ],
    ask: ['How is the week going?', 'Who is behind on their tasks today?'],
    coach: { id: 'coach', target: ORB,
      title: 'I coach the team, you decide',
      body: 'I tell each person when their numbers go low and how to bring them back up. Their thumbs down on my answers come to you, so I keep getting better.' },
    habits: [
      'Approve or skip my drafts each morning on Team today',
      'Use Open a dashboard to see what someone sees before you answer them',
      'Ask me for the week\'s numbers instead of opening five pages',
    ],
  },
};

const GENERAL: Story = {
  role: 'part of the Kivu Ride team', work: 'Your work', modules: [],
  intro: { id: 'intro', target: mod('My work', '/me/tasks'), hint: 'Your work',
    title: 'Everything you need is in Kivu Daily',
    body: 'Your tasks, meetings, announcements and documents, and a way to ask for anything you need.' },
  ask: ['What are my tasks today?', 'Who is on shift today?'],
  habits: [],
};

export function storyKey(a: Access): string {
  if (a.isMd) return 'md';
  return a.dept && STORIES[a.dept] ? a.dept : 'general';
}

// ------------------------------------------------------------ the full tour
const CH = { welcome: 'Welcome', day: 'Your own day', also: 'Also open to you', me: 'How I help you', best: 'Getting the most out of it' };

export function fullTour(c: TourContext): TourStep[] {
  const a = c.access;
  const s = STORIES[storyKey(a)] ?? GENERAL;
  const mods = visibleModules(a);
  const own = new Set(s.modules);
  const ch = (chapter: string, steps: (TourStep | null)[]) => steps.filter((x): x is TourStep => !!x).map((x) => ({ ...x, chapter }));

  const work = ch(s.work, [s.intro, ...s.modules.map((id) => mods.find((m) => m.id === id)).filter((m): m is ModuleDef => !!m).flatMap((m) => pageSteps(m, a, s.work)), ...(s.extra ?? [])]);

  const home = mods.find((m) => m.id === 'home');
  const me = mods.find((m) => m.id === 'me');
  const day = ch(CH.day, [
    ...(home && !a.isMd ? [{ id: 'home', page: '/', target: mod('Home', '/'), hint: 'Click here', title: 'Home', body: 'Your day on one page: what needs you, your numbers and what changed.' }] : []),
    ...(me ? pageSteps(me, a, CH.day) : []),
  ]);

  // Everything else they can open, one step per module (Administration: the whole company).
  const rest = mods.filter((m) => !own.has(m.id) && m.id !== 'home' && m.id !== 'me');
  const also = ch(a.isMd ? 'The whole company' : CH.also, rest.map((m) => moduleStep(m, a, CH.also)));

  const coach = s.coach ?? { id: 'coach', target: ORB, title: "I'm here to help and guide you",
    body: 'Stuck on a page, or not sure what to do next? Ask me. When your numbers go low, I\'ll tell you, and how to bring them back up.' };
  const mrKivu = ch(CH.me, [
    { id: 'helps', target: ORB, hint: `Click here, or ${key}`,
      title: 'What I can help you with',
      body: 'Open me from any page and ask in English, Kinyarwanda or French. I read the live numbers with your own access, so I see only what you see.',
      points: [
        `Look things up: ${s.ask.map((e) => `"${e}"`).join(' or ')}`,
        ...(c.files ? [filesLine(c)] : []),
        'Guide you: "How do I…?" and I give you the steps and a link to the page',
        'Select any text on a page, and "Ask Mr. Kivu" explains it',
      ] },
    coach,
    { id: 'improve', target: CREATE, hint: 'Request to IT is in here',
      title: 'Help me get better',
      body: a.isMd
        ? 'When one of my answers is wrong, press the thumbs down under it, so it is kept for fixing. Ideas for me or for Kivu Daily go to IT with + then "Request to IT".'
        : a.dept === 'it'
          ? 'When one of my answers is wrong, press the thumbs down under it: Administration sees it and has me fixed. Requests from the whole company arrive in your IT Inbox.'
          : 'When one of my answers is wrong or missing something, press the thumbs down under it: Administration sees it and has me fixed. Got an idea for me or for Kivu Daily? Use + then "Request to IT".' },
  ]);

  const best = ch(CH.best, [
    { id: 'search', target: SEARCH, hint: 'Click here', title: 'Find anything fast',
      body: 'Search jumps to any page, driver, car, person, case, company or trip (#1234). Type a phone number to find everything with it. Press Ctrl K (or /) from anywhere.' },
    { id: 'create', target: CREATE, hint: 'Click here', title: 'Make something new from anywhere',
      body: 'The + button: a task for yourself, a new call or case, a request to IT, and more, depending on your work.' },
    { id: 'bell', target: BELL, hint: 'Click here', title: 'Your notifications',
      body: 'The bell shows a number when Kivu Daily has something for you. Each one says what happened and what to do.' },
    { id: 'tabs', target: TABS, hint: 'Your open pages', title: 'Pages stay open as tabs',
      body: 'Every page you open stays as a tab up here, like the ones from this tour. Pin the ones you use every day, and close the rest with "Close others".' },
    { id: 'account', target: ACCOUNT, hint: 'Click here', title: 'You and your settings',
      body: 'Your contract and pay, light or dark mode, settings and emails, the keyboard shortcuts (press ?) and What\'s new.' },
    { id: 'habits', title: 'How to get the most out of Kivu Daily',
      body: 'A few habits that make the biggest difference:',
      points: [
        'Start your day at Home, then My tasks',
        ...s.habits,
        'When the bell shows a number, open it',
        'Before guessing, ask me, in Kinyarwanda if you prefer',
      ] },
    { id: 'bye', target: ORB, hint: `Here, any time (${key})`,
      title: "That's everything. I'm right here.",
      body: "I'm the glowing circle at the bottom of every page. To see this tour again, open me and press the map button at the top." },
  ]);

  const body = [...work, ...day, ...also, ...mrKivu, ...best];
  const chapters = [...new Set(body.map((x) => x.chapter!))];
  const minutes = Math.max(2, Math.round((body.length * 9) / 60));
  const hello: TourStep = {
    id: 'hello', chapter: CH.welcome,
    title: `Hello${c.firstName ? `, ${c.firstName}` : ''}. I'm Mr. Kivu.`,
    body: `I'm Kivu Ride's assistant, here in Kivu Daily with you. Allow me to take you through everything you can do as ${s.role}, and what I can help you with. I'll show you every page you have and how to get the most out of it: about ${minutes} minutes, in ${chapters.length} parts.`,
    points: [
      ...chapters.map((name) => `${name} (${body.filter((x) => x.chapter === name).length})`),
      'Skip any part with "Skip this part", or stop any time: the map button in my panel brings the tour back',
    ],
  };
  return [hello, ...body];
}

// The short tour for people who already saw an older version.
export function whatsNewTour(c: TourContext, seen: number): TourStep[] {
  const versions = Object.keys(WHATS_NEW).map(Number).filter((v) => v > seen && v <= TOUR_VERSION).sort((x, y) => x - y);
  const steps = versions.flatMap((v) => WHATS_NEW[v].steps(c));
  if (!steps.length) return [];
  return [
    { id: 'new-hello', target: ORB, title: `${c.firstName ? `${c.firstName}, I` : 'I'} learned something new`, body: `${versions.map((v) => WHATS_NEW[v].title).join(' · ')}. Here is what changed, in a few steps.` },
    ...steps,
    { id: 'bye', target: ORB, hint: `Here, any time (${key})`, title: "That's what's new. I'm right here.",
      body: 'To see the whole tour again, open me and press the map button at the top.' },
  ];
}

