import { lazy, LazyExoticComponent, ComponentType } from 'react';
import { Bell, Undo2, Wrench, Briefcase, ClipboardList, Contact, Eye, HandCoins, UserCheck,
  Activity, AlertTriangle, ArrowLeftRight, BarChart3, BookOpen, Calendar, CalendarClock, CalendarOff, Car, CarFront, ClipboardCheck,
  Route, Flag, Inbox, FileSignature, FileText, Gauge, Headphones, HelpCircle, Home, Image as Landmark, LayoutDashboard, ListTodo, LucideIcon, Mail,
  Megaphone, MessageSquare, Package, Paintbrush, PhoneCall, PhoneIncoming, Radio, Receipt, ReceiptText, Rocket, Search, Settings, Shield, ShieldCheck,
  Target, Timer, TrendingUp, Trophy, Truck, UserCog, Users2, Wallet, Building2, BookMarked, ScrollText, CalendarCheck, Gavel, Compass, Coins, Send, SlidersHorizontal,
  MonitorSmartphone, FileWarning, MapPin, Crown, Baby, KeyRound, Layers, Sparkles, Globe2, Clapperboard, Presentation,
} from 'lucide-react';
import { MessageCircle } from 'lucide-react';
import { Access } from './access';
import { withChunkReload } from '../lib/chunkReload';
import { seesFines, seesPapers } from '../lib/finesPapers';
import { seesMessages, seesOwnerNews, writesMessages } from '../lib/messages';
import { seesTransport } from '../lib/transport';
import { answersProblems, seesSuccess } from '../lib/success';
import { seesRooms } from '../lib/rooms';

// The whole app in one table: every module (rail icon), every page in its
// sidebar, its address, and who may see it. The shell, the router, the
// command palette, How to Use and the mobile menu all read from here.

export type BadgeKey = 'itInbox' | 'itProposed' | 'planBudgets' | 'myCases' | 'unreadComments' | 'carFollowups' | 'overdueDeposits' | 'pendingPauses' | 'openIssues' | 'pendingFinance' | 'myOpenTasks' | 'missingContracts' | 'missingAgreements' | 'driverAdjust' | 'missing';

export interface PageDef {
  id: string;
  path: string;
  label: string;
  icon: LucideIcon;
  component: LazyExoticComponent<ComponentType>;
  can?: (a: Access) => boolean;
  badge?: BadgeKey;
  group?: string;          // sidebar section heading
  keywords?: string;       // extra words for the command palette
  description?: string;    // shown in How to Use and the palette
  full?: boolean;          // fills the window edge to edge and scrolls inside (Mail)
  hidden?: boolean;        // has an address but no menu entry (old pages folded into others)
}

export interface ModuleDef {
  id: string;
  label: string;
  icon: LucideIcon;
  base: string;
  pages: PageDef[];
  shortcut?: string;       // "g f" etc.
}

// Every page loads through withChunkReload: right after a deploy, a stale
// page file reloads the app with the new version instead of an error.
const early = new WeakMap<object, () => Promise<unknown>>();
const L = (f: () => Promise<{ default: ComponentType<never> }>) => {
  const page = lazy(withChunkReload(f as () => Promise<{ default: ComponentType }>));
  early.set(page, f);
  return page;
};
/** Starts downloading a page when the mouse or finger reaches its link, so it opens at once. */
export const warmUp = (page: PageDef) => { early.get(page.component)?.().catch(() => undefined); };
// A list page with its number strip on top (see strips.tsx).
type StripName = 'DriversStrip' | 'CarsStrip' | 'DepositsStrip' | 'DaysOffStrip' | 'FinesStrip' | 'CasesStrip' | 'GrowthStrip' | 'ProductStrip' | 'PeopleStrip';
const LS = (f: () => Promise<{ default: ComponentType<never> }>, strip: StripName) => {
  const page = lazy(withChunkReload(() => Promise.all([f(), import('./strips')]).then(([p, s]) => ({ default: s.withStrip(p.default as ComponentType, s[strip]) }))));
  early.set(page, () => Promise.all([f(), import('./strips')]));
  return page;
};

// ---- adapters for pages that need props from the old app shells
const A = {
  StaffTasks: L(() => import('./adapters').then((m) => ({ default: m.StaffTasks }))),
  StaffCalendar: L(() => import('./adapters').then((m) => ({ default: m.StaffCalendar }))),
  StaffAnalytics: L(() => import('./adapters').then((m) => ({ default: m.StaffAnalytics }))),
  MyCases: L(() => import('./adapters').then((m) => ({ default: m.MyCases }))),
  CallCases: L(() => import('./adapters').then((m) => ({ default: m.CallCases }))),
  CallCasesStripped: LS(() => import('./adapters').then((m) => ({ default: m.CallCases })), 'CasesStrip'),
  StaffLeaderboard: L(() => import('./adapters').then((m) => ({ default: m.StaffLeaderboard }))),
  PeopleSearch: L(() => import('./adapters').then((m) => ({ default: m.PeopleSearch }))),
  Activity: L(() => import('./adapters').then((m) => ({ default: m.ActivityLog }))),
  Help: L(() => import('./adapters').then((m) => ({ default: m.Help }))),
  Departments: LS(() => import('./adapters').then((m) => ({ default: m.Departments })), 'PeopleStrip'),
  Performance: L(() => import('./adapters').then((m) => ({ default: m.Performance }))),
  Home: L(() => import('./adapters').then((m) => ({ default: m.Home }))),
};

const md = (a: Access) => a.isMd;
const staff = (a: Access) => !a.isMd;
// Recovery: Fleet, Finance, IT, and anyone the MD gave it to (e.g. Business Development).
/** Placide's money and Administration's yes; Finance keeps its access. */
const fleetMoney = (a: Access) => a.in('finance') || a.duties.has('car_recovery');
const rec = (a: Access) => a.in('fleet', 'finance', 'it') || a.grants.has('recovery');

export const MODULES: ModuleDef[] = [
  {
    id: 'home', label: 'Home', icon: Home, base: '/', shortcut: 'g h',
    pages: [
      { id: 'home', path: '/', label: 'Home', icon: Home, component: A.Home, description: 'Your day: what needs you, your numbers, what changed.' },
    ],
  },
  {
    id: 'me', label: 'My work', icon: ListTodo, base: '/me', shortcut: 'g m',
    pages: [
      { id: 'my-tasks', path: '/me/tasks', label: 'My tasks', icon: ListTodo, component: A.StaffTasks, can: staff, badge: 'myOpenTasks', description: 'Your tasks for today, including the ones that update themselves.' },
      { id: 'md-tasks', path: '/me/tasks', label: 'Tasks', icon: ListTodo, component: L(() => import('../pages/MDTasksPage')), can: md, description: 'Your own tasks and tasks you gave the team.' },
      { id: 'approvals', path: '/approvals', label: 'Approvals', icon: ShieldCheck, component: L(() => import('../pages/os/YesPage')), can: md, keywords: 'approve yes no waiting decision script post boost filming budget money', description: 'Everything that waits for your yes, in one place.' },
      { id: 'my-calendar', path: '/me/calendar', label: 'Calendar', icon: Calendar, component: A.StaffCalendar, can: staff },
      { id: 'week-close', path: '/me/week-close', label: 'Saturday close', icon: CalendarCheck, component: L(() => import('../pages/close/WeekClosePage')), keywords: 'reconciliation reconcile close week saturday drivers owners payments checklist', description: 'Every Saturday: check the week, settle what is missing and close it.' },
      { id: 'my-transport', path: '/me/transport', label: 'Transport', icon: CarFront, component: L(() => import('../pages/me/MyTransportPage')), keywords: 'ride request team car moto pickup shift transport ask book', description: 'Ask for a ride, see if it is confirmed, and see which moto takes you to your shift.' },
      { id: 'my-employment', path: '/me/employment', label: 'My contract & pay', icon: Briefcase, component: L(() => import('../pages/me/MyEmploymentPage')), keywords: 'salary pay contract probation payslip employment sign upload insurance', description: 'Your job, your contract to download and sign, and your salary month by month.' },
      { id: 'my-notifications', path: '/me/notifications', label: 'Notifications', icon: Bell, component: L(() => import('../pages/NotificationsPage')), keywords: 'alerts inbox updates reminders', description: 'Everything Kivu Daily tells you, with the details and what to do.' },
      { id: 'my-cases', path: '/me/cases', label: 'Cases for me', icon: Headphones, component: A.MyCases, badge: 'myCases', keywords: 'from call center tickets', description: 'Callers the Call Center handed to you.' },
      { id: 'my-analytics', path: '/me/analytics', label: 'My analytics', icon: TrendingUp, component: A.StaffAnalytics, can: staff },
      { id: 'md-comments', path: '/me/comments', label: 'Comments', icon: MessageSquare, component: L(() => import('../pages/MDCommentsPage')), can: md, badge: 'unreadComments' },
    ],
  },
  {
    id: 'mail', label: 'Mail', icon: Mail, base: '/mail', shortcut: 'g l',
    pages: [
      { id: 'mail', path: '/mail', label: 'Mail', icon: Mail, component: L(() => import('../pages/mail/MailPage')), full: true, keywords: 'email inbox outlook purelymail send write signature drafts', description: 'Your company email: read, write and send without leaving Kivu Daily.' },
    ],
  },
  {
    id: 'dispatch', label: 'Dispatch', icon: Send, base: '/dispatch', shortcut: 'g b',
    pages: [
      { id: 'dispatch', path: '/dispatch', label: 'Dispatch', icon: Send, component: L(() => import('../pages/dispatch/DispatchPage')), keywords: 'book ride trip taxi hotline caller client friend family driver nearby fare estimate economy comfort', description: 'Book a Kivu Ride for a caller, a friend or family, and follow it live until the driver arrives.' },
    ],
  },
  {
    id: 'meetings', label: 'Meetings', icon: CalendarCheck, base: '/meetings', shortcut: 'g e',
    pages: [
      { id: 'meetings', path: '/meetings', label: 'Meetings', icon: CalendarCheck, component: L(() => import('../pages/meetings/MeetingsPage')), keywords: 'meeting attendance notes one-to-one booking daily fleet it call center 19:00', description: 'Regular meetings, attendance, notes, numbers, actions — and one-to-one bookings.' },
      { id: 'meeting-rooms', path: '/meetings/rooms', label: 'Meeting rooms', icon: CalendarCheck, component: L(() => import('../pages/meetings/RoomsPage')), can: seesRooms, keywords: 'room norrsken book number renette seats screen meeting', description: 'Which meetings need a room, the room of each meeting, and rooms to give back.' },
    ],
  },
  {
    id: 'fleet', label: 'Fleet', icon: Truck, base: '/fleet', shortcut: 'g f',
    pages: [
      { id: 'fleet-overview', path: '/fleet', label: 'Overview', icon: Gauge, component: L(() => import('../pages/os/FleetOverview')), can: (a) => a.in('fleet', 'it', 'finance') },
      { id: 'fleet-our-cars', path: '/fleet/our-cars', label: 'Our cars', icon: Car, component: L(() => import('../pages/fleet/OurCarsPage')), keywords: 'cars photos showroom plate driver online owner fines vehicles gallery', description: 'Every car as a photo card: its plate, its driver (online now or not), its state, its owner and its fines.' },
      { id: 'fleet-under-management', path: '/fleet/under-management', label: 'Under Management', icon: CarFront, component: L(() => import('../pages/fleet/UnderManagementPage')), can: (a) => a.in('fleet', 'it', 'finance'), keywords: 'online offline app drivers shift driving now live ours on shift sync kivu ride app fleet companies owners to confirm differences link create', description: 'Every car we manage and its drivers, in Kivu Daily and the Kivu Ride app: who is online, who is on shift, and what differs.' },
      { id: 'fleet-performance', path: '/fleet/performance', label: 'Driver performance', icon: Activity, component: L(() => import('../pages/fleet/DriverPerformancePage')), can: (a) => a.in('fleet', 'it', 'finance'), keywords: 'performance online hours trips offers ignored refused accepted acceptance rate stats drivers app', description: 'Every driver on a car we manage: time online in their shift, trips done, and the offers they accept, refuse or ignore.' },
      { id: 'fleet-driver-agreements', path: '/fleet/driver-agreements', label: 'Driver agreements', icon: FileSignature, component: L(() => import('../pages/fleet/DriverAgreementsPage')), can: (a) => a.in('fleet', 'it', 'call_center', 'finance'), keywords: 'contract agreement driver sign signed stamp upload make generate pdf', description: 'Make a driver agreement (signed and stamped), and keep the copy the driver signed.' },
      { id: 'driver-problems', path: '/driver-problems', label: 'Problems of drivers', icon: CarFront, component: L(() => import('../pages/fleet/DriverProblemsPage')), can: answersProblems, keywords: 'driver phone app problem garage payment answer solve', description: 'Drivers who cannot work until you solve something: a phone, a payment, a car.' },
      { id: 'fleet-applications', path: '/fleet/applications', label: 'Applications', icon: ClipboardList, component: L(() => import('../pages/fleet/ApplicationsPage')), can: (a) => a.in('fleet', 'it', 'call_center', 'finance'), keywords: 'apply application new driver recruit register sign up start working onboarding agreement contract', description: 'Drivers who applied on /apply: review their documents, accept, and start them working with a generated agreement.' },
      { id: 'fleet-drivers', path: '/fleet/drivers', label: 'Drivers', icon: Truck, component: L(() => import('../pages/fleet/FleetPipelinePage')), can: (a) => a.in('fleet', 'it', 'finance'), keywords: 'pipeline' },
      { id: 'fleet-cars', path: '/fleet/cars', label: 'Cars', icon: Car, component: LS(() => import('../pages/fleet/FleetVehiclesPage'), 'CarsStrip'), can: (a) => a.in('fleet', 'it', 'finance'), keywords: 'vehicles' },
      { id: 'fleet-trips', path: '/fleet/trips', label: 'Trips', icon: Route, component: L(() => import('../pages/os/TripsPage')), can: (a) => a.in('fleet', 'it'), keywords: 'rides trips stats platform', description: 'The trips our drivers make, and their numbers.' },
      { id: 'fleet-care', path: '/fleet/care', label: 'Checks & repairs', icon: Wrench, component: L(() => import('../pages/fleetMoney/CarCarePage')), can: (a) => a.in('fleet', 'it', 'finance'), keywords: 'check garage repair handover form papers insurance photos', description: 'Every car checked once a week, handovers with photos, repairs and papers.' },
      { id: 'fleet-expenses', path: '/fleet/expenses', label: 'Expenses', icon: Receipt, component: L(() => import('../pages/fleetMoney/ExpensesPage')), can: fleetMoney, group: 'Money', keywords: 'expense cost garage painting gps branding receipt record spend', description: 'Every expense with its receipt, and what each car leaves us.' },
      { id: 'fleet-owners', path: '/fleet/owners', label: 'Pay owners', icon: HandCoins, component: L(() => import('../pages/fleetMoney/OwnersPage')), can: fleetMoney, group: 'Money', keywords: 'car owners pay list tuesday proof', description: 'The week’s list, each owner on their day, with the proof.' },
      { id: 'fleet-suppliers', path: '/fleet/suppliers', label: 'Suppliers', icon: Contact, component: L(() => import('../pages/fleetMoney/SuppliersPage')), can: fleetMoney, group: 'Money', keywords: 'supplier garage painter phone payment number price', description: 'The people we work with, their prices and what they were paid.' },
      { id: 'fleet-approvals', path: '/fleet/approvals', label: 'Approvals', icon: ShieldCheck, component: L(() => import('../pages/fleetMoney/ApprovalsPage')), can: (a) => a.isMd || a.duties.has('money_approver'), group: 'Money', keywords: 'approve yes owners list expense limit supplier income', description: 'Every yes the fleet’s money needs, on one page.' },
      { id: 'fleet-meetings', path: '/fleet/meetings', label: 'Meetings', icon: CalendarCheck, component: L(() => import('../pages/fleetMoney/FleetMeetingsPage')), can: (a) => a.isMd || a.duties.has('car_recovery'), group: 'Results', keywords: 'daily meeting weekly review private promises', description: 'The daily, weekly and monthly meeting, each with a short form.' },
      { id: 'fleet-results', path: '/fleet/results', label: 'Results', icon: Activity, component: L(() => import('../pages/fleetMoney/FleetResultsPage')), can: (a) => a.isMd || a.duties.has('car_recovery'), group: 'Results', keywords: 'score of 100 performance', description: 'The score of the week, part by part.' },
      { id: 'fleet-freelancers', path: '/fleet/freelancers', label: 'Freelance drivers', icon: UserCog, component: L(() => import('../pages/fleet/FreelancersPage')), can: (a) => a.in('fleet', 'finance', 'it'), group: 'Money', keywords: 'freelance part-time cover shift 30k pool replacement', description: 'The pool that covers a shift the same day a driver does not pay.' },
      { id: 'fleet-days-off', path: '/fleet/days-off', label: 'Days off', icon: CalendarOff, component: LS(() => import('../pages/fleet/DriverPausesPage'), 'DaysOffStrip'), can: (a) => a.in('fleet', 'it', 'finance'), badge: 'pendingPauses', group: 'Money', keywords: 'pauses sick garage' },
      { id: 'fleet-contracts', path: '/fleet/contracts', label: 'Contracts', icon: FileSignature, component: L(() => import('../pages/os/LegalDocsPage').then((m) => ({ default: m.FleetContractsPage }))), can: (a) => a.in('fleet', 'it', 'finance'), badge: 'missingContracts', keywords: 'contract termination letter amendment signed stamped missing documents', description: 'Signed and stamped driver contracts, amendments and termination letters — and what is missing.' },
      { id: 'fleet-branding', path: '/fleet/branding', label: 'Branding & devices', icon: Paintbrush, component: L(() => import('../pages/fleet/BrandingDevicesPage')), can: (a) => a.in('fleet', 'it'), badge: 'carFollowups', group: 'Partners' },
      { id: 'non-insider', path: '/non-insider', label: 'Non-Insider', icon: CarFront, component: L(() => import('../pages/nonInsider/NonInsiderPage')), can: (a) => a.in('fleet', 'it'), group: 'Partners', keywords: 'platform drivers cars partners' },
    ],
  },
  {
    id: 'recovery', label: 'Recovery', icon: HandCoins, base: '/recovery', shortcut: 'g y',
    pages: [
      { id: 'recovery-week', path: '/recovery', label: 'This week', icon: Wallet, component: L(() => import('../pages/recovery/RecoveryWeekPage')), can: rec, keywords: 'deposits payments versement daily week drivers owe', description: 'Every driver of the week, day by day: paid, part paid, not paid.' },
      { id: 'recovery-drivers', path: '/recovery/drivers', label: 'My drivers', icon: UserCheck, component: L(() => import('../pages/recovery/RecoveryDriversPage')), can: rec, keywords: 'open driver confirm handover assign cars follow up calls owes next payment', description: 'The drivers you follow: open each one with them (what they owe, last and next payment, fines).' },
      { id: 'recovery-weeks', path: '/recovery/weeks', label: 'Open & close weeks', icon: CalendarCheck, component: L(() => import('../pages/recovery/RecoveryWeeksPage')), can: rec, keywords: 'open week close week reconciliation saturday carried balance', description: 'Open the week with every driver, close it on Saturday.' },
      { id: 'recovery-old-debts', path: '/recovery/old-debts', label: 'Old debts', icon: HandCoins, component: L(() => import('../pages/fleetMoney/OldDebtsPage')), can: (a) => a.in('fleet', 'finance') || a.grants.has('recovery') || a.duties.has('car_recovery'), keywords: 'debt stopped driver owes promise cancel', description: 'Drivers who stopped and still owe.' },
      { id: 'recovery-history', path: '/recovery/history', label: 'Week history', icon: Activity, component: L(() => import('../pages/recovery/RecoveryHistoryPage')), can: rec, keywords: 'performance weekly consistency drivers', description: 'How every driver did, week after week.' },
      { id: 'recovery-receipts', path: '/recovery/receipts', label: 'Receipts', icon: ReceiptText, component: L(() => import('../pages/recovery/ReceiptsPage')), can: rec, keywords: 'receipt proof of payment deposit first deposit collateral pdf qr', description: 'Make a branded receipt for whoever pays Kivu Ride (first deposits), and keep them all.' },
      { id: 'recovery-fines', path: '/recovery/fines', label: 'Fines', icon: Receipt, component: LS(() => import('../pages/fleet/FleetFinesPage'), 'FinesStrip'), can: (a) => rec(a) || a.duties.has('fines_tracker') },
      { id: 'recovery-payments', path: '/recovery/payments', label: 'Payments log', group: 'Records', icon: Wallet, component: L(() => import('../pages/fleet/FleetDepositsPage')), can: rec, badge: 'overdueDeposits' },
      { id: 'recovery-cars', path: '/recovery/cars', label: 'Cars: should vs did', group: 'Records', icon: Car, component: L(() => import('../pages/fleet/CarMoneyPage')), can: rec, keywords: 'car by car expected collected lost defaulted replaced freelance every franc', description: 'Every car: what it should have brought, what it did, who defaulted and who replaced them.' },
      { id: 'recovery-leaderboard', path: '/recovery/leaderboard', label: 'Leaderboard', group: 'Records', icon: Trophy, component: L(() => import('../pages/fleet/DepositLeaderboardPage')), can: rec },
    ],
  },
  {
    id: 'trips', label: 'Trips', icon: Route, base: '/trips', shortcut: 'g r',
    pages: [
      { id: 'trips', path: '/trips', label: 'All trips', icon: Route, component: L(() => import('../pages/os/TripsPage')), can: (a) => a.in('call_center', 'fleet', 'finance', 'it'), keywords: 'rides kivuride platform trips status rider driver fare', description: 'Every KivuRide trip and its live status, synced from the platform every 2 minutes.' },
      { id: 'trips-commissions', path: '/trips/commissions', label: 'Commissions', icon: Coins, component: L(() => import('../pages/os/CommissionsPage')), can: (a) => a.in('finance', 'call_center'), keywords: 'commission 10% expected collected owed cash mobile money drivers follow-up daily report', description: '10% of every completed trip: expected, taken by the app, and what drivers still owe from cash trips, day by day and driver by driver.' },
      { id: 'trips-branding', path: '/trips/branding', label: 'Branding sign-ups', icon: Paintbrush, component: L(() => import('../pages/os/BrandingSignupsPage')), can: (a) => a.in('finance', 'fleet', 'call_center') || a.duties.has('branding_signups'), keywords: 'non-insider branding device meter sign-up paid installed rodrigue', description: 'Non-Insider drivers who agreed to branding or our device on a call after a trip: contact, payment, installation.' },
      { id: 'trips-companies', path: '/trips/companies', label: 'Companies', icon: Building2, component: L(() => import('../pages/os/CompaniesPage')), can: (a) => a.in('finance', 'call_center', 'marketing_sales_bd') || a.duties.has('company_trips') || a.grants.has('business'), group: 'Business', keywords: 'business clients corporate company cevr billing riders', description: 'Companies whose people ride with Kivu Ride: their trips, weekly analytics, invoices and statement.' },
      { id: 'trips-invoices', path: '/trips/invoices', label: 'Invoices', icon: Receipt, component: L(() => import('../pages/os/InvoicesPage')), can: (a) => a.in('finance') || a.grants.has('business'), group: 'Business', keywords: 'invoice billing vat payments unpaid overdue statement', description: 'Every company invoice: unpaid and overdue first, payments, and the details printed on invoices.' },
    ],
  },
  {
    id: 'finance', label: 'Finance', icon: Wallet, base: '/finance', shortcut: 'g $',
    pages: [
      { id: 'finance-overview', path: '/finance', label: 'Overview', icon: LayoutDashboard, component: L(() => import('../pages/os/FinanceOverview')), can: (a) => a.in('finance'), description: 'What we made, spent and lost; money in and out; every car against its 360,000 a week.', keywords: 'made spent lost leakage commissions management fees onboarding owners' },
      { id: 'finance-ledger', path: '/finance/ledger', label: 'Ledger', icon: ScrollText, component: L(() => import('../pages/os/FinanceLedger')), can: (a) => a.in('finance'), badge: 'pendingFinance', keywords: 'transactions suppliers transfers expense claims payments', description: 'Every transaction in one place, with filters by type, status and account.' },
      { id: 'finance-bank-check', path: '/finance/bank-check', label: 'Bank check', icon: ShieldCheck, component: L(() => import('../pages/fleetMoney/BankCheckPage')), can: (a) => a.in('finance'), keywords: 'bank balance saturday difference reconcile income onboarding fee', description: 'Every Saturday: what the bank shows against Kivu Daily.' },
      { id: 'finance-confirmations', path: '/finance/confirmations', label: 'Deposit confirmations', icon: ShieldCheck, component: L(() => import('../pages/finance/FinanceDepositConfirmationsPage')), can: (a) => a.in('finance') },
      { id: 'finance-revenue', path: '/finance/revenue', label: 'Revenue', icon: TrendingUp, component: L(() => import('../pages/finance/FinanceRevenuePage')), can: (a) => a.in('finance'), group: 'Income' },
      { id: 'finance-collections', path: '/finance/collections', label: 'Fleet collections', icon: Wallet, component: L(() => import('../pages/finance/FinanceFleetCollectionsPage')), can: (a) => a.in('finance'), group: 'Income' },
      { id: 'finance-owners', path: '/finance/owners', label: 'Vehicle owners', icon: Car, component: L(() => import('../pages/finance/FinanceVehicleOwnersPage')), can: (a) => a.in('finance'), group: 'Owners' },
      { id: 'finance-receipts', path: '/finance/receipts', label: 'Receipts', icon: ReceiptText, component: L(() => import('../pages/recovery/ReceiptsPage')), can: rec, keywords: 'receipt proof of payment deposit', description: 'Receipts given to whoever pays Kivu Ride.' },
      { id: 'finance-agreements', path: '/finance/agreements', label: 'Agreements', icon: FileSignature, component: L(() => import('../pages/os/LegalDocsPage').then((m) => ({ default: m.FinanceAgreementsPage }))), can: (a) => a.in('finance') || a.duties.has('car_recovery'), badge: 'missingAgreements', group: 'Owners', keywords: 'management agreement owner signed stamped missing documents', description: 'Signed and stamped owner management agreements — and which owners are missing one.' },
      { id: 'finance-newsletters', path: '/finance/newsletters', label: 'Newsletters', icon: Mail, component: L(() => import('../pages/finance/NewslettersPage')), can: (a) => a.in('finance'), group: 'Owners' },
      { id: 'finance-staff', path: '/finance/staff', label: 'Staff & contracts', icon: FileSignature, component: L(() => import('../pages/finance/StaffPage')), can: (a) => a.in('finance'), group: 'Payroll', keywords: 'employees salaries contracts probation full-time incentives pay day paid due insurance rssb', description: 'Everyone Kivu Ride pays: their details, employment contract, and each salary as it is paid.' },
      { id: 'finance-payroll', path: '/finance/payroll', label: 'Payroll runs', icon: Users2, component: L(() => import('../pages/finance/FinancePayrollPage')), can: (a) => a.in('finance'), group: 'Payroll' },
      { id: 'finance-driver-payroll', path: '/finance/driver-payroll', label: 'Driver payroll', icon: Truck, component: L(() => import('../pages/finance/FinanceDriverPayrollPage')), can: (a) => a.in('finance'), group: 'Payroll' },
      { id: 'finance-suppliers', path: '/finance/suppliers', label: 'Supplier payments', icon: Truck, component: L(() => import('./adapters').then((m) => ({ default: m.ledgerOf('supplier_payment') }))), can: (a) => a.in('finance'), group: 'Payments', hidden: true },
      { id: 'finance-transfers', path: '/finance/transfers', label: 'Bank transfers', icon: ArrowLeftRight, component: L(() => import('./adapters').then((m) => ({ default: m.ledgerOf('transfer') }))), can: (a) => a.in('finance'), group: 'Payments', hidden: true },
      { id: 'finance-expenses', path: '/finance/expenses', label: 'Expense claims', icon: Receipt, component: L(() => import('./adapters').then((m) => ({ default: m.ledgerOf('expense_claim') }))), can: (a) => a.in('finance'), group: 'Payments', hidden: true },
      { id: 'finance-accounts', path: '/finance/accounts', label: 'Bank accounts', icon: Landmark, component: L(() => import('../pages/finance/FinanceAccountsPage')), can: (a) => a.in('finance'), group: 'Banks' },
      { id: 'finance-reconciliation', path: '/finance/reconciliation', label: 'Reconciliation', icon: ClipboardCheck, component: L(() => import('../pages/finance/FinanceReconciliationPage')), can: (a) => a.in('finance'), group: 'Banks' },
      { id: 'finance-team', path: '/finance/team', label: 'Team', icon: UserCog, component: L(() => import('../pages/finance/FinanceTeamPage')), can: (a) => a.in('finance'), group: 'Banks' },
    ],
  },
  {
    id: 'calls', label: 'Call Center', icon: PhoneCall, base: '/call-center', shortcut: 'g c',
    pages: [
      { id: 'calls-overview', path: '/call-center', label: 'Live board', icon: Gauge, component: L(() => import('../pages/os/CallCenterOverview')), can: (a) => a.in('call_center', 'finance'), description: 'Who is on shift, open cases by age, call-backs due and today\'s numbers.' },
      { id: 'calls-our-drivers', path: '/call-center/our-drivers', label: 'Our drivers', icon: Users2, component: L(() => import('../pages/callCenter/OurDriversPage')), can: (a) => a.in('call_center', 'fleet', 'finance', 'it'), keywords: 'drivers cars under management online offline plate phone started non-insider who drives', description: 'Every driver under management who has a car: the car, when they started, and whether they are online now. No money.' },
      { id: 'calls-on-shift', path: '/call-center/on-shift', label: 'Ours On Shift', icon: Radio, component: L(() => import('../pages/fleet/OnShiftPage')), can: (a) => a.dept === 'call_center', keywords: 'online offline app drivers shift driving now live', description: 'Our drivers who should be driving now: call anyone offline during their shift.' },
      { id: 'calls-rota', path: '/call-center/rota', label: 'Shift plan', icon: CalendarCheck, component: L(() => import('../pages/callCenter/RotaPage')), can: (a) => a.in('call_center'), keywords: 'rota timetable schedule planned shifts week who works when', description: 'Who works which shift this week. The Call Center head plans it, and changes are emailed.' },
      { id: 'calls-meetings', path: '/call-center/meetings', label: 'Team meetings', icon: CalendarCheck, component: L(() => import('../pages/callCenter/CheckInsPage')), can: (a) => a.in('call_center'), keywords: 'daily meeting weekly monthly one-to-one private form promises check-in head agent', description: 'Meetings with a form: the numbers, what was explained, and what was promised.' },
      { id: 'calls-results', path: '/call-center/results', label: 'Results', icon: Gauge, component: L(() => import('../pages/callCenter/ResultsPage')), can: (a) => a.in('call_center'), keywords: 'score performance results week on time calls saved promises agent', description: 'The score of the week, counted from the work itself.' },
      { id: 'calls-driver-follow-up', path: '/call-center/driver-follow-up', label: 'Driver follow-up', icon: CarFront, component: L(() => import('../pages/callCenter/DriverFollowUpPage')), can: (a) => a.in('call_center', 'fleet'), keywords: 'flag driver app money 22500 placide take car complaint accident trips', description: 'Drivers with too little money through the app, and every flagged driver.' },
      { id: 'calls-cases', path: '/call-center/cases', label: 'Calls & cases', icon: PhoneIncoming, component: A.CallCasesStripped, can: (a) => a.in('call_center'), keywords: 'tickets' },
      { id: 'calls-queue', path: '/call-center/queue', label: 'Call queue', icon: PhoneCall, component: L(() => import('../pages/callCenter/CallQueuePage')), can: (a) => a.in('call_center') },
      { id: 'calls-trip-calls', path: '/call-center/trip-calls', label: 'Calls after trips', icon: PhoneCall, component: L(() => import('../pages/callCenter/TripCallsPage')), can: (a) => a.in('call_center') || a.duties.has('branding_signups'), keywords: 'non-insider driver trip completed experience branding device meter priority', description: 'Call each Non-Insider driver after a trip: how is the app, and branding with our device for more passengers.' },
      { id: 'calls-commissions', path: '/call-center/commissions', label: 'Commission follow-up', icon: Coins, component: L(() => import('../pages/callCenter/CommissionFollowupPage')), can: (a) => a.in('call_center', 'finance') || a.plan === 'full', keywords: 'commission unpaid drivers follow-up collect', description: "Call every driver with yesterday's unpaid commission and record the outcome." },
      { id: 'calls-outreach', path: '/call-center/outreach', label: 'Outreach', icon: Megaphone, component: L(() => import('../pages/callCenter/OutreachPage')), can: (a) => a.in('call_center') , keywords: 'non-insider rounds calls log' },
      { id: 'calls-non-insider', path: '/non-insider', label: 'Non-Insider', icon: CarFront, component: L(() => import('../pages/nonInsider/NonInsiderPage')), can: (a) => a.dept === 'call_center', keywords: 'platform drivers cars partners' },
      { id: 'calls-messages', path: '/call-center/messages', label: 'Messages', icon: MessageCircle, component: L(() => import('../pages/callCenter/MessagesPage')), can: seesMessages, keywords: 'whatsapp email question answer waiting reply good answers mr kivu simbi communications', description: 'Everyone who waits for an answer, and the good answers to use.' },
      { id: 'calls-driver-success', path: '/call-center/driver-success', label: 'Driver success', icon: Users2, component: L(() => import('../pages/callCenter/DriverSuccessPage')), can: seesSuccess, keywords: 'joella drivers online call applicants new driver monday message problems success', description: 'Who to call today and why, the problems of drivers, new people, and the Monday messages.' },
      { id: 'calls-lost-trips', path: '/call-center/lost-trips', label: 'Cancelled trips', icon: CarFront, component: L(() => import('../pages/callCenter/LostTripsPage')), can: (a) => a.in('call_center'), keywords: 'cancelled trip lost after yes client call again reason', description: 'Trips cancelled after a driver said yes: call the client at once and write why.' },
      { id: 'calls-transport', path: '/call-center/transport', label: 'Transport', icon: CarFront, component: L(() => import('../pages/callCenter/TransportPage')), can: seesTransport, keywords: 'moto rider pickup team car ride request renette internal transport shift home', description: 'The motos of each shift, the rides people ask for, and the team car.' },
      { id: 'calls-write', path: '/call-center/write', label: 'Write to people', icon: Megaphone, component: L(() => import('../pages/callCenter/WritePage')), can: (a) => writesMessages(a) || seesOwnerNews(a), keywords: 'sms email newsletter drivers owners clients weekly news ready message send', description: 'Ready messages to drivers and clients, and the weekly news to car owners.' },
      { id: 'calls-fines', path: '/call-center/fines', label: 'Fines today', icon: Receipt, component: L(() => import('../pages/callCenter/FinesTodayPage')), can: seesFines, keywords: 'traffic fines police check every car cleared new daily', description: 'Every car checked for fines every day: new ones, cleared ones, and who pays.' },
      { id: 'calls-papers', path: '/call-center/papers', label: 'Car and driver papers', icon: FileSignature, component: L(() => import('../pages/callCenter/PapersPage')), can: seesPapers, keywords: 'yellow card insurance inspection controle technique rura authorisation contract termination letter tax number documents', description: 'Yellow card, insurance, contrôle technique and RURA of every car, and the contract and letter of every driver.' },
      { id: 'calls-team', path: '/call-center/team', label: 'Team', icon: Contact, component: L(() => import('../pages/callCenter/TeamPage')), can: (a) => a.in('call_center'), keywords: 'team colleagues who is in charge responsibilities duties hand over escalate contact staff', description: 'Everyone at Kivu Ride and what they are in charge of: who to hand a case to.' },
      { id: 'calls-directory', path: '/call-center/directory', label: 'Directory', icon: BookMarked, component: L(() => import('../pages/callCenter/CallDirectoryPage')), can: (a) => a.in('call_center') },
      { id: 'calls-refunds', path: '/call-center/refunds', label: 'Refunds', icon: Undo2, component: L(() => import('../pages/callCenter/RefundsPage')), can: (a) => a.in('call_center') || a.duties.has('refund_approver'), keywords: 'refund money back paid twice momo cash wrong fare approve decline customer', description: 'Ask for a customer\'s money back, and see what was decided. The refund approver checks and approves.' },
      { id: 'calls-reports', path: '/call-center/reports', label: 'Reports', icon: FileText, component: L(() => import('../pages/callCenter/ReportsPage')), can: (a) => a.in('call_center'), keywords: 'daily report shift report end of shift dispatched trips bookings app hotline no car cancelled got a car agents score ranking day range month', description: 'Did every app booking and hotline call get a car? Bookings, shifts, shift reports and agents, for any day or range.' },
      { id: 'calls-daily-report', path: '/call-center/daily-report', label: 'Reports', icon: FileText, component: L(() => import('../pages/callCenter/ReportsPage')), can: (a) => a.in('call_center'), hidden: true },
      { id: 'calls-scripts', path: '/call-center/scripts', label: 'Script Book', icon: BookOpen, component: L(() => import('../pages/callCenter/ScriptBookPage')), can: (a) => a.in('call_center') },
      { id: 'calls-shifts', path: '/call-center/shifts', label: 'Shifts & agents', icon: Timer, component: L(() => import('../pages/callCenter/ShiftsPerformancePage')), can: md, group: 'Performance' },
      { id: 'calls-analytics', path: '/call-center/analytics', label: 'Call analytics', icon: BarChart3, component: L(() => import('../pages/callCenter/CallAnalyticsPage')), can: (a) => a.in('finance'), group: 'Performance' },
    ],
  },
  {
    id: 'growth', label: 'Growth', icon: Target, base: '/growth', shortcut: 'g g',
    pages: [
      { id: 'presentations', path: '/growth/presentations', label: 'Presentations', icon: Presentation, component: L(() => import('../pages/growth/PresentationsPage')), keywords: 'training welcome kinyarwanda fines drivers money brand transport calls sales pitch deck slides pdf present full screen download hotels schools parents kids companies corporate events weddings car owners fleet investors', description: 'Presentations for clients, drivers and our own team: play them full screen in the meeting, or download the PDF.' },
      { id: 'growth-campaigns', path: '/growth/campaigns', label: 'Campaigns', icon: Target, component: LS(() => import('../pages/marketing/CampaignsPage'), 'GrowthStrip'), can: (a) => a.in('marketing_sales_bd'), keywords: 'marketing sales crm contacts' },
      { id: 'growth-followups', path: '/growth/follow-ups', label: 'Follow-ups', icon: CalendarClock, component: LS(() => import('../pages/marketing/FollowUpsPage'), 'GrowthStrip'), can: (a) => a.in('marketing_sales_bd') },
      { id: 'growth-studio', path: '/growth/studio', label: 'Studio', icon: Clapperboard, component: L(() => import('../pages/growth/StudioPage')), keywords: 'benitha social media video script post idea story vote boost post of the week content calendar instagram tiktok filming brand', description: 'Every post from an idea to its numbers: the week, scripts, results and the brand box. Everyone can send ideas.' },
    ],
  },
  {
    id: 'product', label: 'IT & Product', icon: Package, base: '/product', shortcut: 'g p',
    pages: [
      { id: 'it-overview', path: '/product', label: 'Overview', icon: Gauge, component: L(() => import('../pages/it/ItOverviewPage').then((m) => ({ default: m.ItOverview }))), can: (a) => a.in('it'), keywords: 'it product roadmap engineering', description: 'Milestones now, who is on what, what needs attention.' },
      { id: 'it-live', path: '/product/live', label: 'What is live', icon: Rocket, component: L(() => import('../pages/it/LivePage')), can: (a) => a.isMd || a.duties.has('route_it'), keywords: 'live working done jobs apps status', description: 'Say what is live, being built or not yet, one press for each job.' },
      { id: 'it-products', path: '/product/products', label: 'All products', icon: Package, component: L(() => import('../pages/it/ItProductPages').then((m) => ({ default: m.ItProducts }))), can: (a) => a.in('it'), group: 'Products', keywords: 'products rider driver prestige kids explore owner platform features progress', description: 'Every product: its features, how far each is, and the work on it.' },
      { id: 'it-product-rider', path: '/product/products/rider', label: 'Kivu Rider', icon: MapPin, component: L(() => import('../pages/it/ItProductPages').then((m) => ({ default: m.productPage('rider') }))), can: (a) => a.in('it'), group: 'Products', keywords: 'product features issues progress kivu rider' },
      { id: 'it-product-driver', path: '/product/products/driver', label: 'Kivu Driver', icon: Car, component: L(() => import('../pages/it/ItProductPages').then((m) => ({ default: m.productPage('driver') }))), can: (a) => a.in('it'), group: 'Products', keywords: 'product features issues progress kivu driver' },
      { id: 'it-product-prestige', path: '/product/products/prestige', label: 'Kivu Prestige', icon: Crown, component: L(() => import('../pages/it/ItProductPages').then((m) => ({ default: m.productPage('prestige') }))), can: (a) => a.in('it'), group: 'Products', keywords: 'product features issues progress kivu prestige' },
      { id: 'it-product-kids', path: '/product/products/kids', label: 'Kivu Kids', icon: Baby, component: L(() => import('../pages/it/ItProductPages').then((m) => ({ default: m.productPage('kids') }))), can: (a) => a.in('it'), group: 'Products', keywords: 'product features issues progress kivu kids' },
      { id: 'it-product-owner', path: '/product/products/owner', label: 'Kivu Owner', icon: KeyRound, component: L(() => import('../pages/it/ItProductPages').then((m) => ({ default: m.productPage('owner') }))), can: (a) => a.in('it'), group: 'Products', keywords: 'product features issues progress kivu owner' },
      { id: 'it-product-tahura', path: '/product/products/tahura', label: 'Tahura Africa', icon: Globe2, component: L(() => import('../pages/it/ItProductPages').then((m) => ({ default: m.productPage('tahura') }))), can: (a) => a.in('it'), group: 'Products', keywords: 'product tahura africa tourism api developer portal payments' },
      { id: 'it-tahura-developers', path: '/product/tahura-developers', label: 'Tahura developer portal', icon: Globe2, component: L(() => import('../pages/it/TahuraDeveloperPage')), can: (a) => a.in('it'), group: 'Products', keywords: 'tahura api developer portal keys webhooks integration kivu ride baptiste docs documentation', description: 'The Tahura API for Kivu Ride: the guide, API keys and webhooks. Needs the portal code.' },
      { id: 'it-product-platform', path: '/product/products/platform', label: 'Platform', icon: Layers, component: L(() => import('../pages/it/ItProductPages').then((m) => ({ default: m.productPage('platform') }))), can: (a) => a.in('it'), group: 'Products', keywords: 'product features issues progress platform' },
      { id: 'it-product-explore', path: '/product/products/explore', label: 'Kivu Explore', icon: Compass, component: L(() => import('../pages/it/ItProductPages').then((m) => ({ default: m.productPage('explore') }))), can: (a) => a.in('it'), group: 'Products', keywords: 'product features issues progress kivu explore' },
      { id: 'it-product-mrkivu', path: '/product/products/mrkivu', label: 'Mr. Kivu', icon: Sparkles, component: L(() => import('../pages/it/ItProductPages').then((m) => ({ default: m.productPage('mrkivu') }))), can: (a) => a.in('it'), group: 'Products', keywords: 'product features issues progress mr. kivu assistant voice agent' },
      { id: 'it-product', path: '/product/products/:key', label: 'Product', icon: Package, component: L(() => import('../pages/it/ItProductPages').then((m) => ({ default: m.ItProductPage }))), can: (a) => a.in('it'), hidden: true },
      { id: 'product-issues', path: '/product/issues', label: 'Issues', icon: AlertTriangle, component: L(() => import('../pages/it/ItPages').then((m) => ({ default: m.ItIssues }))), can: (a) => a.in('it'), group: 'Work', keywords: 'it stories bugs tasks board kanban', description: 'All IT work on a board or a table.' },
      { id: 'it-milestones', path: '/product/milestones', label: 'Milestones', icon: Flag, component: L(() => import('../pages/it/ItPages').then((m) => ({ default: m.ItMilestones }))), can: (a) => a.in('it'), group: 'Work', keywords: 'sprint milestone release plan', description: 'Time-boxed delivery with progress by area.' },
      { id: 'it-inbox', path: '/product/inbox', label: 'Inbox', icon: Inbox, component: L(() => import('../pages/it/ItPages').then((m) => ({ default: m.ItInbox }))), can: (a) => a.in('it'), group: 'Work', badge: 'itInbox', keywords: 'requests flags ideas triage', description: 'Requests from the company, triaged by the head of IT.' },
      { id: 'it-team', path: '/product/team', label: 'Team', icon: Users2, component: L(() => import('../pages/it/ItPages').then((m) => ({ default: m.ItTeam }))), can: (a) => a.in('it'), group: 'Work', keywords: 'check-in working on developers', description: 'What everyone is working on, and the daily check-ins.' },
      { id: 'it-roadmap', path: '/product/roadmap', label: 'Roadmap', icon: Route, component: L(() => import('../pages/it/ItPlanPages').then((m) => ({ default: m.ItRoadmap }))), can: (a) => a.in('it'), badge: 'itProposed', group: 'Plan', keywords: 'projects initiatives now next later timeline gantt', description: 'Milestones for every product: now, next and later, and the big projects.' },
      { id: 'it-app-uis', path: '/product/app-uis', label: 'App UIs', icon: MonitorSmartphone, component: L(() => import('../pages/it/AppUisPage')), can: (a) => a.in('it'), group: 'Ship', keywords: 'designs screens mockups prototype phone kivu ride explore ui ux figma canvas app screens present', description: 'The Kivu Ride and Kivu Explore app designs, live in a phone: tap through every screen and present them.' },
      { id: 'it-review', path: '/product/review', label: 'Weekly review', icon: CalendarCheck, component: L(() => import('../pages/it/ItShipPages').then((m) => ({ default: m.ItReview }))), can: (a) => a.in('it'), group: 'Ship', keywords: 'meeting weekly report retro pdf', description: 'The week on one page: progress per product, what moved and what is stuck.' },
      { id: 'it-health', path: '/product/health', label: 'Health', icon: Activity, component: L(() => import('../pages/it/ItHealthPage').then((m) => ({ default: m.ItHealth }))), can: (a) => a.in('it'), group: 'Ship', keywords: 'sentry github errors crashes commits trips completion metrics', description: 'Trips, app errors and code activity against our goals.' },
      { id: 'it-objectives', path: '/product/objectives', label: 'Objectives', icon: Target, component: L(() => import('../pages/it/ItPlanPages').then((m) => ({ default: m.ItObjectives }))), can: (a) => a.in('it'), group: 'Plan', keywords: 'okr goals key results quarter', description: 'Quarterly objectives and the key results that measure them.', hidden: true },
      { id: 'it-budget', path: '/product/budget', label: 'Budget', icon: Wallet, component: L(() => import('../pages/it/ItPlanPages').then((m) => ({ default: m.ItBudget }))), can: (a) => a.in('it', 'finance'), group: 'Plan', keywords: 'it spending money approved planned', description: 'IT project budgets: approved, planned, committed and spent.', hidden: true },
      { id: 'it-releases', path: '/product/releases', label: 'Releases', icon: Rocket, component: L(() => import('../pages/it/ItShipPages').then((m) => ({ default: m.ItReleases }))), can: (a) => a.in('it'), group: 'Ship', keywords: 'release version deploy store changelog notes', description: 'Versions going out, what they ship, the checklist and release notes.', hidden: true },
      { id: 'it-decisions', path: '/product/decisions', label: 'Decisions', icon: Gavel, component: L(() => import('../pages/it/ItShipPages').then((m) => ({ default: m.ItDecisions }))), can: (a) => a.in('it'), group: 'Ship', keywords: 'decision log adr why architecture', description: 'Why things are the way they are.', hidden: true },
    ],
  },
  {
    id: 'people', label: 'People', icon: Users2, base: '/people', shortcut: 'g t',
    pages: [
      { id: 'people-today', path: '/people/today', label: 'Team today', icon: ListTodo, component: L(() => import('../pages/os/TeamDayPage')), can: (a) => a.isMd || ['route_finance', 'route_operations', 'route_it', 'route_call_center'].some((d) => a.duties.has(d)), keywords: 'daily tasks everyone working on progress late done team day heads', description: "Everyone's tasks for the day: what they're on, how far, what's late. Heads see their own department." },
      { id: 'people-departments', path: '/people', label: 'Departments', icon: Building2, component: A.Departments, can: md, keywords: 'team staff employees' },
      { id: 'people-leaderboard', path: '/people/leaderboard', label: 'Leaderboard', icon: Trophy, component: A.StaffLeaderboard, can: md },
      { id: 'people-search', path: '/people/search', label: 'Search tasks', icon: Search, component: A.PeopleSearch, can: md },
      { id: 'people-activity', path: '/people/activity', label: 'Activity log', icon: Radio, component: A.Activity, can: md },
    ],
  },
  {
    id: 'insights', label: 'Insights', icon: Activity, base: '/insights', shortcut: 'g i',
    pages: [
      { id: 'insights', path: '/insights', label: 'Performance', icon: Activity, component: A.Performance, can: (a) => a.isMd || a.dept === 'finance', keywords: 'analytics kpi trends', description: 'People, drivers, cars, money and the Call Center over time.' },
      { id: 'insights-users', path: '/insights/users', label: 'Users', icon: Users2, component: L(() => import('../pages/insights/UsersPage')), can: (a) => a.isMd || a.dept === 'marketing_sales_bd', keywords: 'customers riders people downloads app store google play ios android whatsapp mr kivu phone numbers', description: 'Different people who use Kivu Ride: the app, the Call Center, the street and Mr. Kivu, and the app downloads.' },
    ],
  },
  {
    id: 'docs', label: 'Docs', icon: FileText, base: '/docs', shortcut: 'g d',
    pages: [
      { id: 'docs-announcements', path: '/docs/announcements', label: 'News', icon: Megaphone, component: L(() => import('../pages/AnnouncementsPage')), can: () => true, keywords: 'announcement announcements team news read', description: 'News for the whole team, and who has read it.' },
      { id: 'docs-meetings', path: '/docs/meetings', label: 'Meetings', icon: Calendar, component: L(() => import('../pages/meetings/MeetingsPage')), hidden: true },
      { id: 'docs-meeting-notes', path: '/docs/meeting-notes', label: 'Old meeting notes', icon: Calendar, component: L(() => import('../pages/MeetingsPage')), can: md, hidden: true },
      { id: 'docs-documents', path: '/docs/documents', label: 'Documents', icon: FileText, component: L(() => import('../pages/DocumentsPage')), can: md },
      { id: 'help', path: '/docs/help', label: 'How to use', icon: HelpCircle, component: A.Help },
      { id: 'whats-new', path: '/docs/whats-new', label: "What's new", icon: Rocket, component: L(() => import('../pages/os/WhatsNew')) },
    ],
  },
  {
    // The company plan: the MD and owners see everything, department heads their part.
    id: 'company', label: 'Company plan', icon: Compass, base: '/company', shortcut: 'g v',
    pages: [
      { id: 'company-direction', path: '/company', label: 'Direction', icon: Compass, component: L(() => import('../pages/company/CompanyPages').then((m) => ({ default: m.CompanyDirection }))), can: (a) => !!a.plan, keywords: 'vision mission north star strategy plan company', description: 'Vision, the North Star and what matters this quarter.' },
      { id: 'company-objectives', path: '/company/objectives', label: 'Objectives', icon: Target, component: L(() => import('../pages/company/CompanyPages').then((m) => ({ default: m.CompanyObjectives }))), can: (a) => !!a.plan, keywords: 'okr goals quarter key results company', description: 'Quarterly company objectives with live key results.' },
      { id: 'company-priorities', path: '/company/priorities', label: 'Priorities', icon: Flag, component: L(() => import('../pages/company/CompanyPages').then((m) => ({ default: m.CompanyPriorities }))), can: (a) => !!a.plan, keywords: 'priorities bets roadmap now next later not doing', description: 'One ranked list of company bets.' },
      { id: 'company-expansion', path: '/company/expansion', label: 'Expansion', icon: Route, component: L(() => import('../pages/company/GrowthPages').then((m) => ({ default: m.CompanyExpansion }))), can: (a) => !!a.plan, keywords: 'expansion provinces cities musanze rubavu huye rwamagana gates stages rwanda', description: 'The journey to all of Rwanda: stages, gates and what each needs.' },
      { id: 'company-marketing', path: '/company/marketing', label: 'Marketing plan', icon: Megaphone, component: L(() => import('../pages/company/GrowthPages').then((m) => ({ default: m.CompanyMarketing }))), can: (a) => !!a.plan, keywords: 'marketing plan activities channels drivers riders companies launch cost per result', description: 'Marketing activities grouped by what the company needs.' },
      { id: 'company-review', path: '/company/review', label: 'Monthly review', icon: CalendarCheck, component: L(() => import('../pages/company/ReviewPages').then((m) => ({ default: m.CompanyReview }))), can: (a) => a.plan === 'full', keywords: 'monthly review partners meeting report pdf board', description: "The partners' monthly meeting on one page, with notes and a PDF." },
      { id: 'company-decisions', path: '/company/decisions', label: 'Decisions', icon: Gavel, component: L(() => import('../pages/company/ReviewPages').then((m) => ({ default: m.CompanyDecisions }))), can: (a) => !!a.plan, keywords: 'decisions log why company', description: 'What the company decided and why.' },
      { id: 'company-money', path: '/company/money', label: 'Money', icon: Landmark, component: L(() => import('../pages/company/MoneyPage').then((m) => ({ default: m.CompanyMoney }))), can: (a) => a.plan === 'full', keywords: 'cash runway burn funding investors pipeline sources uses scenario break-even', description: 'Cash, runway, funding pipeline, sources & uses and scenarios.' },
      { id: 'company-budgets', path: '/company/budgets', label: 'Budgets', icon: Wallet, component: L(() => import('../pages/company/CompanyPages').then((m) => ({ default: m.CompanyBudgets }))), can: (a) => !!a.plan || a.dept === 'finance', badge: 'planBudgets', keywords: 'budget money spending marketing plan approve', description: 'Budgets built one by one, approved by Administration, spending from Finance.' },
    ],
  },
  {
    id: 'admin', label: 'Admin', icon: Shield, base: '/admin',
    pages: [
      { id: 'md-panel', path: '/admin', label: 'Administration', icon: Shield, component: L(() => import('../pages/MDPanel')), can: md, keywords: 'research charging stations email notifications recurring tasks' },
      { id: 'driver-adjust', path: '/admin/driver-adjust', label: 'Driver Adjust', icon: SlidersHorizontal, component: L(() => import('../pages/admin/DriverAdjustPage')), can: md, badge: 'driverAdjust', keywords: 'driver money confirm payments fines deposit paid until owes behind survey review approve', description: "Confirm every driver's money once, then confirm whatever anyone else records: payments, fines, adjustments." },
      { id: 'missing', path: '/admin/missing', label: 'Missing', icon: FileWarning, component: L(() => import('../pages/admin/MissingPage')), can: md, badge: 'missing', keywords: 'missing papers documents inspection agreement contract termination letter owner phone bank rura licence incomplete to do', description: 'Everything still missing on a car, a car owner or a driver: papers to upload and details to fill in.' },
      { id: 'mr-kivu-answers', path: '/admin/mr-kivu', label: 'Mr. Kivu answers', icon: Sparkles, component: L(() => import('../pages/admin/MrKivuAnswersPage')), can: md, keywords: 'mr kivu assistant ai helper questions answers wrong not right thumbs down failed cost handbook', description: 'What staff ask Mr. Kivu, his answers, the ones marked “Not right” or that failed, and what he costs.' },
      { id: 'dashboards', path: '/admin/dashboards', label: 'Open a dashboard', icon: Eye, component: L(() => import('../pages/admin/DashboardsPage')), can: md, keywords: 'view as see as open dashboard impersonate look at someone else staff screen what they see', description: "See Kivu Daily exactly as someone sees it, and use it; what you do there is recorded as you." },
      { id: 'settings', path: '/settings', label: 'Settings', icon: Settings, component: L(() => import('../pages/SettingsPage')) },
    ],
  },
];

export const visiblePages = (m: ModuleDef, a: Access) => m.pages.filter((p) => !p.hidden && (!p.can || p.can(a)));
const allowedPages = (m: ModuleDef, a: Access) => m.pages.filter((p) => !p.can || p.can(a));
export const visibleModules = (a: Access) => MODULES.filter((m) => visiblePages(m, a).length > 0);

// Route table: first visible page per path wins (MD and staff variants
// can share one address).
export function routeTable(a: Access): PageDef[] {
  const seen = new Set<string>();
  const out: PageDef[] = [];
  for (const m of MODULES) for (const p of allowedPages(m, a)) if (!seen.has(p.path)) { seen.add(p.path); out.push(p); }
  return out;
}

export function moduleOfPath(path: string, a: Access): ModuleDef | null {
  const mods = visibleModules(a);
  const exact = mods.find((m) => m.pages.some((p) => p.path === path));
  if (exact && exact.id !== 'home') return exact;
  const best = mods.filter((m) => m.base !== '/' && (path === m.base || path.startsWith(`${m.base}/`))).sort((x, y) => y.base.length - x.base.length)[0];
  if (best) return best;
  if (path.startsWith('/non-insider')) return mods.find((m) => m.id === 'fleet') ?? mods.find((m) => m.id === 'calls') ?? null;
  if (path.startsWith('/settings')) return mods.find((m) => m.id === 'admin') ?? null;
  return exact ?? mods.find((m) => m.id === 'home') ?? null;
}

export function pageOfPath(path: string, a: Access): PageDef | null {
  return routeTable(a).find((p) => p.path === path) ?? null;
}

// Old in-app keys (setActive('fleet') etc.) -> addresses.
export const LEGACY_PATH: Record<string, string> = {
  dashboard: '/', home: '/', tasks: '/me/tasks', calendar: '/me/calendar', analytics: '/me/analytics', comments: '/me/comments',
  from_call_center: '/me/cases', fleet: '/fleet', fleet_pipeline: '/fleet/drivers', fleet_vehicles: '/fleet/cars', fleet_deposits: '/recovery',
  fleet_fines: '/recovery/fines', fleet_leaderboard: '/recovery/leaderboard', fleet_branding: '/fleet/branding', driver_pauses: '/fleet/days-off',
  non_insider: '/non-insider', finance: '/finance', finance_dashboard: '/finance', finance_vehicle_owners: '/finance/owners',
  finance_newsletters: '/finance/newsletters', finance_ledger: '/finance/ledger', finance_deposit_confirmations: '/finance/confirmations', call_center: '/call-center', call_center_tickets: '/call-center/cases', call_analytics: '/call-center/analytics',
  marketing: '/growth/campaigns', social: '/growth/studio', it_hub: '/product/issues', performance: '/insights', departments: '/people',
  leaderboard: '/people/leaderboard', search: '/people/search', activity_log: '/people/activity', meetings: '/meetings',
  documents: '/docs/documents', announcements: '/docs/announcements', help: '/docs/help', admin: '/admin', settings: '/settings',
};
