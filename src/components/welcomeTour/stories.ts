import type { Access } from '../../os/access';

// Mr. Kivu's welcome tour: what he says to each role.
//
// Version 1 is the full introduction, shown to everyone at their next login.
// When Mr. Kivu gets a major new skill, add the next version to WHATS_NEW and
// raise TOUR_VERSION: people who saw an older version get only the short
// "what's new" steps; people who never saw any get the full tour.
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
export const FILES_READY = false;

export const TOUR_VERSION = FILES_READY ? 2 : 1;

// Who can see driver money (recovery_staff() in the database): they also get payment and fine files.
const seesMoney = (a: Access) => a.isMd || ['fleet', 'finance', 'it'].includes(a.dept ?? '') || a.grants.has('recovery');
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
} : {};

// ------------------------------------------------------------ where things are
const ORB = ['button[aria-label^="Ask Mr. Kivu"] .mk-orb', 'button[aria-label^="Ask Mr. Kivu"]'];
const CREATE = ['button[aria-label="Create new"]'];
const SEARCH = ['button[aria-label="Search"]'];
const link = (path: string) => [`aside a[href="${path}"]`, `nav a[href="${path}"]`, `a[href="${path}"]`];
const mod = (label: string, path: string) => [`nav[aria-label="Modules"] button[aria-label="${label}"]`, `nav[aria-label="Main"] a[href="${path}"]`];
const key = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ + J' : 'Ctrl + J';

// ------------------------------------------------------------ shared steps
function hello(c: TourContext, role: string): TourStep {
  return {
    id: 'hello',
    title: `Hello${c.firstName ? `, ${c.firstName}` : ''}. I'm Mr. Kivu.`,
    body: `I'm Kivu Ride's assistant, here in Kivu Daily with you. Allow me to take you through everything you can do as ${role}, and what I can help you with. It takes about two minutes.`,
  };
}

function search(): TourStep {
  return {
    id: 'search', target: SEARCH, hint: 'Click here',
    title: 'Find anything fast',
    body: 'Search jumps to any page, driver, car or person. Press Ctrl K (or /) from anywhere.',
  };
}

function myTasks(c: TourContext): TourStep {
  return {
    id: 'tasks', page: '/me/tasks', target: mod('My work', '/me/tasks'), hint: 'Your day starts here',
    title: 'Your tasks for today',
    body: c.access.isMd
      ? 'Your own tasks, and the tasks you gave the team. Some update themselves when the work is done in Kivu Daily.'
      : 'Administration and your head give you tasks here every day. Some tick themselves when the work is done in Kivu Daily; the rest you mark done yourself, with a note.',
  };
}

function helps(c: TourContext, examples: string[]): TourStep {
  return {
    id: 'helps', target: ORB, hint: `Click here, or ${key}`,
    title: 'What I can help you with',
    body: 'Open me from any page and ask in English, Kinyarwanda or French. I read the live numbers with your own access, so I see only what you see.',
    points: [
      `Look things up: ${examples.map((e) => `"${e}"`).join(' or ')}`,
      ...(c.files ? [filesLine(c)] : []),
      'Guide you: "How do I…?" and I give you the steps and a link to the page',
      'Select any text on a page, and "Ask Mr. Kivu" explains it',
    ],
  };
}

function improve(c: TourContext): TourStep {
  return {
    id: 'improve', target: CREATE, hint: 'Request to IT is in here',
    title: 'Help me get better',
    body: c.access.isMd
      ? 'When one of my answers is wrong, press the thumbs down under it, so it is kept for fixing. Ideas for me or for Kivu Daily go to IT with + then "Request to IT".'
      : c.access.dept === 'it'
      ? 'When one of my answers is wrong, press the thumbs down under it: Administration sees it and has me fixed. Requests from the whole company arrive in your IT Inbox.'
      : 'When one of my answers is wrong or missing something, press the thumbs down under it: Administration sees it and has me fixed. Got an idea for me or for Kivu Daily? Use + then "Request to IT".',
  };
}

function bye(): TourStep {
  return {
    id: 'bye', target: ORB, hint: `Here, any time (${key})`,
    title: "That's the tour. I'm right here.",
    body: "I'm the glowing circle at the bottom of every page. To see this tour again, open me and press the map button at the top.",
  };
}

// ------------------------------------------------------------ the stories
type Story = { role: string; work: (c: TourContext) => TourStep[]; ask: (c: TourContext) => string[]; coach: (c: TourContext) => TourStep | null };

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
    role: 'a Call Center agent',
    work: () => [
      { id: 'cc-work', page: '/call-center', target: mod('Call Center', '/call-center'), hint: 'Your Call Center',
        title: 'Your work is the voice of Kivu Ride',
        body: 'You answer every caller on 6023, make sure every booking gets a car, and keep our drivers on the road. Start your shift here; end it here before you sign out.' },
      { id: 'cc-cases', page: '/call-center/cases', target: link('/call-center/cases'), hint: 'Click here',
        title: 'Calls & cases',
        body: 'Log every call. If you can\'t solve it, hand the case to the right person (the Team page says who looks after what) and follow it until it is closed.' },
      { id: 'cc-drivers', page: '/call-center/on-shift', target: link('/call-center/on-shift'), hint: 'Check this every shift',
        title: 'Our drivers on shift',
        body: 'Our Insider drivers who should be driving now. Call anyone who is offline during their shift. Our drivers get trips first.' },
      { id: 'cc-trip-calls', page: '/call-center/trip-calls', target: link('/call-center/trip-calls'), hint: 'Click here',
        title: 'Calls after trips',
        body: 'Call Non-Insider drivers after their trips: how is the app, and would they like branding or our device for more passengers.' },
      EXPLORE_CC,
    ],
    ask: () => ['Who is online now?', 'Which of our drivers are offline in their shift?'],
    coach: () => ({
      id: 'coach', target: ORB,
      title: "I'm here to help and guide you",
      body: 'I watch the Call Center numbers with you: calls answered, cases closed on time, bookings that got a car. When your numbers go low, I\'ll tell you, and show you how to bring them back up. Questions about driver money go to Finance or Administration.',
    }),
  },

  fleet: {
    role: 'Fleet & Operations',
    work: () => [
      { id: 'fl-work', page: '/fleet', target: mod('Fleet', '/fleet'), hint: 'Your Fleet',
        title: 'Your work keeps every car earning',
        body: 'Drivers, cars, shifts and days off: you make sure every car we manage is on the road with a driver who pays.' },
      { id: 'fl-um', page: '/fleet/under-management', target: link('/fleet/under-management'), hint: 'Click here',
        title: 'Under Management',
        body: 'Every car we manage and its drivers: who is online, who is on shift, and what is missing.' },
      { id: 'fl-apps', page: '/fleet/applications', target: link('/fleet/applications'), hint: 'New drivers arrive here',
        title: 'Applications',
        body: 'Drivers who applied: check their documents, accept them, and start them with a generated agreement.' },
      { id: 'fl-recovery', page: '/recovery', target: mod('Recovery', '/recovery'), hint: 'Every day',
        title: 'Recovery: this week',
        body: 'Every driver of the week, day by day: paid, part paid, not paid. Open the week on Monday and close it on Saturday.' },
      { id: 'fl-explore', title: 'Kivu Explore trips are coming',
        body: 'Travelers will book Tahura visits with a Kivu Ride car in one payment. Those rides have a set time and place, so the right driver must be ready. When a traveler moves the date, the driver moves too.' },
    ],
    ask: () => ['Which cars did not pay this week?', 'Who is offline in their shift now?'],
    coach: () => ({
      id: 'coach', target: ORB,
      title: 'I help you fill in the forms too',
      body: 'Send me a photo of an ID, a driving licence or a yellow card, and I fill in the new driver or new car form for you. You check it and save it. I also tell you early when a car stops paying or a driver keeps going offline.',
    }),
  },

  finance: {
    role: 'Finance',
    work: () => [
      { id: 'fi-work', page: '/finance', target: mod('Finance', '/finance'), hint: 'Your Finance',
        title: 'Your work is every franc in and out',
        body: 'What we made, spent and lost, and every car against its 360,000 a week.' },
      { id: 'fi-confirm', page: '/finance/confirmations', target: link('/finance/confirmations'), hint: 'Click here',
        title: 'Deposit confirmations',
        body: 'Confirm the deposits drivers say they paid, so Recovery and the drivers see the truth.' },
      { id: 'fi-owners', page: '/finance/owners', target: link('/finance/owners'), hint: 'Click here',
        title: 'Vehicle owners and payroll',
        body: 'Pay car owners what their car earned, run payroll for staff and drivers, and keep every receipt.' },
      { id: 'fi-invoices', page: '/trips/invoices', target: link('/trips/invoices'), hint: 'Unpaid first',
        title: 'Company invoices',
        body: 'Every company invoice, with unpaid and overdue ones first.' },
      { id: 'fi-explore', title: 'Kivu Explore and Tahura: the money',
        body: 'Kivu Ride is the seller. The traveler pays one charge with two lines: the visit at Tahura\'s price (no markup) and the Kivu Ride ride.',
        points: [
          'Kivu Ride earns its normal commission on the ride only',
          'Every Monday we settle with Tahura for the bookings completed the week before, net of refunds',
          'MoMo refunds will go through Administration\'s approval queue at first',
          'Amounts are kept in the currency charged, at the rate fixed when the booking was held',
        ] },
    ],
    ask: () => ['Which invoices are overdue?', 'What did drivers pay this week?'],
    coach: () => ({
      id: 'coach', target: ORB,
      title: 'I keep an eye on the money with you',
      body: 'Ask me who owes what, which owners are due, or how the week is going against target. When collections fall behind, I\'ll tell you early.',
    }),
  },

  it: {
    role: 'IT & Product',
    work: () => [
      { id: 'it-work', page: '/product', target: mod('IT & Product', '/product'), hint: 'Your IT & Product',
        title: 'Your work is building what Kivu Ride runs on',
        body: 'The apps, Kivu Daily, Tahura and me. Milestones now, who is on what, and what needs attention.' },
      { id: 'it-inbox', page: '/product/inbox', target: link('/product/inbox'), hint: 'Requests land here',
        title: 'The IT Inbox',
        body: 'Every "Request to IT" from the company arrives here: ideas, problems and needs, triaged by the head of IT.' },
      { id: 'it-issues', page: '/product/issues', target: link('/product/issues'), hint: 'Click here',
        title: 'Issues and milestones',
        body: 'All IT work on a board or a table, grouped into time-boxed milestones.' },
      { id: 'it-explore', page: '/product/products/explore', target: link('/product/products/explore'), hint: 'Click here',
        title: 'Kivu Explore and Tahura',
        body: 'Kivu Explore brings Tahura\'s visits into the Kivu Ride app with the ride in one payment. The Tahura developer portal (it needs the portal code) holds the API guide, keys and webhooks.' },
    ],
    ask: () => ['What is open in the IT inbox?', 'How many trips did the app do today?'],
    coach: () => ({
      id: 'coach', target: ORB,
      title: 'I fill in forms for you too',
      body: 'Send me an ID, licence or yellow-card photo and I fill in the new driver or car form. I\'m a product too: my page in All products shows what I can do and what comes next.',
    }),
  },

  marketing_sales_bd: {
    role: 'Marketing, Sales & BD',
    work: () => [
      { id: 'gr-work', page: '/growth/campaigns', target: mod('Growth', '/growth/campaigns'), hint: 'Your Growth',
        title: 'Your work brings riders, drivers and companies in',
        body: 'Campaigns, follow-ups and the companies whose people ride with Kivu Ride.' },
      { id: 'gr-follow', page: '/growth/follow-ups', target: link('/growth/follow-ups'), hint: 'Click here',
        title: 'Follow-ups',
        body: 'Every lead you talked to, and when to call them back.' },
    ],
    ask: () => ['How is the week going?', 'How do I add a campaign?'],
    coach: () => null,
  },

  social_media: {
    role: 'Social Media',
    work: () => [
      { id: 'sm-work', page: '/growth/posts', target: mod('Growth', '/growth/posts'), hint: 'Your Growth',
        title: 'Your work is how people see Kivu Ride',
        body: 'Posts, the post of the week, and the content calendar.' },
      { id: 'sm-cal', page: '/growth/content', target: link('/growth/content'), hint: 'Click here',
        title: 'Content calendar',
        body: 'Plan each post: idea, drafted, scheduled, posted.' },
    ],
    ask: () => ['How is the week going?', 'How do I plan a post?'],
    coach: () => null,
  },

  md: {
    role: 'Administration',
    work: () => [
      { id: 'md-home', page: '/', target: mod('Home', '/'), hint: 'Your day',
        title: 'You see the whole company',
        body: 'Home shows what needs you, the numbers and what changed. Every department, every driver and every franc is open to you.' },
      { id: 'md-team', page: '/people/today', target: mod('People', '/people/today'), hint: 'Every morning',
        title: 'Team today, and my drafts',
        body: 'Everyone\'s tasks for the day. Each morning at 06:00 I draft tasks for the team from the live numbers. You approve or skip them here; nothing reaches anyone without your OK.' },
      { id: 'md-dash', page: '/admin/dashboards', target: link('/admin/dashboards'), hint: 'Click here',
        title: 'Open anyone\'s dashboard',
        body: 'See Kivu Daily exactly as one person sees it. Open me there and press the map button to watch the tour they get.' },
      { id: 'md-explore', title: 'Kivu Explore and Tahura',
        body: 'Explore sells Tahura visits with a Kivu Ride car in one charge. Kivu Ride is the seller, settles with Tahura every Monday, and you will approve MoMo refunds in a refund queue here until they become automatic.' },
    ],
    ask: () => ['How is the week going?', 'Who is behind on their tasks today?'],
    coach: () => ({
      id: 'coach', target: ORB,
      title: 'I coach the team, you decide',
      body: 'I tell each person when their numbers go low and how to bring them back up. Their thumbs down on my answers come to you, so I keep getting better.',
    }),
  },
};

const GENERAL: Story = {
  role: 'part of the Kivu Ride team',
  work: () => [
    { id: 'gen-meetings', page: '/meetings', target: mod('Meetings', '/meetings'), hint: 'Click here',
      title: 'Meetings',
      body: 'Regular meetings, attendance, notes and actions, and one-to-one bookings.' },
    { id: 'gen-docs', page: '/docs/announcements', target: mod('Docs', '/docs/announcements'), hint: 'Click here',
      title: 'Announcements and documents',
      body: 'What Administration tells everyone, and the documents you need. "How to use" explains every page.' },
  ],
  ask: () => ['What are my tasks today?', 'Who is on shift today?'],
  coach: () => null,
};

export function storyKey(a: Access): string {
  if (a.isMd) return 'md';
  return a.dept && STORIES[a.dept] ? a.dept : 'general';
}

// The full introduction for this person.
export function fullTour(c: TourContext): TourStep[] {
  const s = STORIES[storyKey(c.access)] ?? GENERAL;
  const coach = s.coach(c);
  return [
    hello(c, s.role),
    ...s.work(c),
    myTasks(c),
    helps(c, s.ask(c)),
    ...(coach ? [coach] : [{
      id: 'coach', target: ORB,
      title: "I'm here to help and guide you",
      body: 'Stuck on a page, or not sure what to do next? Ask me. When your numbers go low, I\'ll tell you, and how to bring them back up.',
    }]),
    search(),
    improve(c),
    bye(),
  ];
}

// The short tour for people who already saw an older version.
export function whatsNewTour(c: TourContext, seen: number): TourStep[] {
  const versions = Object.keys(WHATS_NEW).map(Number).filter((v) => v > seen && v <= TOUR_VERSION).sort((x, y) => x - y);
  const steps = versions.flatMap((v) => WHATS_NEW[v].steps(c));
  if (!steps.length) return [];
  return [
    { id: 'new-hello', target: ORB, title: `${c.firstName ? `${c.firstName}, I` : 'I'} learned something new`, body: `${versions.map((v) => WHATS_NEW[v].title).join(' · ')}. Here is what changed, in a few steps.` },
    ...steps,
    bye(),
  ];
}
