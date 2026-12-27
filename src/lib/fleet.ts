import { useEffect, useState, useCallback } from 'react';
import { supabase, Driver, Vehicle, DriverDeposit, DriverFine, DriverFinePayment, DriverContractEvent, DriverDocument, DriverDocumentType, DriverStage, DriverContractStatus, DriverRestDay, DriverShift, DepositPaymentMethod, Profile } from './supabase';
import { fetchAll } from './fetchAll';
import { todayStr } from './utils';

// Who may change Fleet data - kept in step with the RLS policies. Call
// Center sees the same bundled Fleet view but read-only (confirmed with
// the operator): the only thing they may set is a Non-Insider car's
// branding / device answers, see canSetCarInterest.
const FLEET_EDIT_DEPARTMENTS = ['fleet', 'it'];

export function canEditFleet(profile: Profile | null | undefined): boolean {
  return profile?.role === 'managing_director' || FLEET_EDIT_DEPARTMENTS.includes(profile?.department?.slug ?? '');
}

// Moving a driver to another model (One shift, Both shifts, Solo car):
// Fleet, Finance and the MD (MD, 12 Nov 2026) - change_driver_model checks it too.
export function canChangeDriverModel(profile: Profile | null | undefined): boolean {
  return profile?.role === 'managing_director' || ['fleet', 'finance'].includes(profile?.department?.slug ?? '');
}

// Is branded / allows branding / wants our device, plus a note - via the
// set_platform_car_interest RPC.
export function canSetCarInterest(profile: Profile | null | undefined): boolean {
  return canEditFleet(profile) || profile?.department?.slug === 'call_center';
}

// Driver documents (ID, criminal record, medical) are hidden from Call Center.
export function canSeeDriverDocuments(profile: Profile | null | undefined): boolean {
  return profile?.department?.slug !== 'call_center';
}

// Who can pause a driver's days (sick, car in the garage...): the
// driver-payments follow-up (Janviere), the Fleet Manager (Bertrand) and
// the MD. The MD or Finance approve or reject afterwards.
export const PAUSE_REASONS: { key: import('./supabase').PauseReason; label: string }[] = [
  { key: 'sick', label: 'Sick' },
  { key: 'garage', label: 'Car in the garage' },
  { key: 'accident', label: 'Accident' },
  { key: 'family', label: 'Family emergency' },
  { key: 'leave', label: 'Approved leave' },
  { key: 'other', label: 'Other' },
];
export const PAUSE_REASON_LABEL = Object.fromEntries(PAUSE_REASONS.map((r) => [r.key, r.label])) as Record<import('./supabase').PauseReason, string>;
export function canRecordPause(profile: Profile | null | undefined, duties: Record<string, { profile_id: string | null }>): boolean {
  if (!profile) return false;
  return profile.role === 'managing_director' || duties.driver_payment_followup?.profile_id === profile.id || duties.fleet_manager?.profile_id === profile.id;
}
export function canReviewPause(profile: Profile | null | undefined): boolean {
  return !!profile && (profile.role === 'managing_director' || profile.department?.slug === 'finance');
}

// Deposits, fines, what a driver owes: never shown to the Call Center
// (MD's rule, 8 Oct 2026). The database refuses them the data too.
export function canSeeDriverPayments(profile: Profile | null | undefined): boolean {
  return !!profile && profile.department?.slug !== 'call_center';
}

// Shared by every Fleet page (Driver Pipeline, Vehicles, Deposits, Fines) so
// each can be its own nav destination without re-fetching/duplicating the
// same four tables four times over.
// One shared copy for every page and panel that uses it (it used to be
// fetched again by each one, with its own live channel): fetched once,
// reused for 30 seconds when a page opens, and refreshed once per burst of
// changes (a second after the last one), whoever is showing it.
interface FleetSnapshot {
  drivers: Driver[]; vehicles: Vehicle[]; deposits: DriverDeposit[]; fines: DriverFine[];
  finePayments: DriverFinePayment[]; contractEvents: DriverContractEvent[]; driverDocuments: DriverDocument[];
}
const EMPTY_FLEET: FleetSnapshot = { drivers: [], vehicles: [], deposits: [], fines: [], finePayments: [], contractEvents: [], driverDocuments: [] };
const fleetStore = {
  snap: null as FleetSnapshot | null, at: 0, user: null as string | null,
  inflight: null as Promise<void> | null, listeners: new Set<() => void>(),
  channel: null as ReturnType<typeof supabase.channel> | null, timer: undefined as ReturnType<typeof setTimeout> | undefined,
};
async function fetchFleet(): Promise<FleetSnapshot> {
  const [d, v, dep, fin, finePay, contractEvts, docs] = await Promise.all([
    supabase.from('drivers').select('*, vehicle:vehicles!drivers_vehicle_id_fkey(*), pauses:driver_pauses(*)').order('created_at', { ascending: false }),
    supabase.from('vehicles').select('*').order('created_at', { ascending: false }),
    fetchAll(() => supabase.from('driver_deposits').select('*').order('paid_date', { ascending: false }).order('id')),
    fetchAll(() => supabase.from('driver_fines').select('*, driver:drivers(*), vehicle:vehicles(*)').order('fine_date', { ascending: false }).order('id')),
    supabase.from('driver_fine_payments').select('*').order('paid_date', { ascending: false }),
    supabase.from('driver_contract_events').select('*').order('event_date', { ascending: false }),
    supabase.from('driver_documents').select('*'),
  ]);
  return {
    drivers: (d.data as Driver[]) ?? [], vehicles: (v.data as Vehicle[]) ?? [], deposits: (dep.data as DriverDeposit[]) ?? [],
    fines: (fin.data as DriverFine[]) ?? [], finePayments: (finePay.data as DriverFinePayment[]) ?? [],
    contractEvents: (contractEvts.data as DriverContractEvent[]) ?? [], driverDocuments: (docs.data as DriverDocument[]) ?? [],
  };
}
onOtherPerson(() => { fleetStore.snap = null; fleetStore.at = 0; fleetStore.listeners.forEach((l) => l()); });
function refreshFleet(force: boolean): Promise<void> {
  // A forced reload (after a save) waits for the one under way, then reads again.
  if (fleetStore.inflight) return force ? fleetStore.inflight.then(() => refreshFleet(true)) : fleetStore.inflight;
  if (!force && fleetStore.snap && Date.now() - fleetStore.at < 30_000) return Promise.resolve();
  fleetStore.inflight = (async () => {
    // Another person signed in on this computer: never show the last one's data.
    const user = (await supabase.auth.getSession()).data.session?.user?.id ?? null;
    if (user !== fleetStore.user) { fleetStore.snap = null; fleetStore.user = user; }
    try {
      fleetStore.snap = await fetchFleet();
      fleetStore.at = Date.now();
    } finally {
      fleetStore.inflight = null;
      fleetStore.listeners.forEach((l) => l());
    }
  })();
  return fleetStore.inflight;
}
function watchFleet() {
  if (fleetStore.channel) return;
  const soon = () => { clearTimeout(fleetStore.timer); fleetStore.timer = setTimeout(() => { refreshFleet(true); }, 1000); };
  let ch = supabase.channel(`fleet-feed-${Math.random().toString(36).slice(2)}`);
  for (const table of ['drivers', 'vehicles', 'driver_deposits', 'driver_fines', 'driver_fine_payments', 'driver_contract_events', 'driver_documents', 'driver_pauses']) {
    ch = ch.on('postgres_changes', { event: '*', schema: 'public', table }, soon);
  }
  fleetStore.channel = ch.subscribe();
}

export function useFleetData() {
  const [, rerender] = useState(0);
  useEffect(() => {
    const l = () => rerender((n) => n + 1);
    fleetStore.listeners.add(l);
    watchFleet();
    refreshFleet(false);
    return () => {
      fleetStore.listeners.delete(l);
      // Nobody showing it any more: stop listening (the copy stays for the next page).
      if (!fleetStore.listeners.size && fleetStore.channel) { supabase.removeChannel(fleetStore.channel); fleetStore.channel = null; }
    };
  }, []);
  const reload = useCallback(() => refreshFleet(true), []);
  const snap = fleetStore.snap ?? EMPTY_FLEET;
  return { ...snap, loading: !fleetStore.snap, reload };
}

export const DRIVER_DOCUMENT_TYPES: { key: DriverDocumentType; label: string }[] = [
  { key: 'application_letter', label: 'Application Letter' },
  { key: 'cv', label: 'CV' },
  { key: 'id', label: 'National ID' },
  { key: 'driving_license', label: 'Driving License' },
  { key: 'medical_certificate', label: 'Medical Certificate' },
  { key: 'criminal_record', label: 'Criminal Record' },
  { key: 'discipline_certificate', label: 'Discipline Certificate (Village Chief)' },
];

export const STAGES: { key: DriverStage; label: string; color: string }[] = [
  { key: 'applying', label: 'Applying', color: '#9ca3af' },
  { key: 'raw', label: 'Raw', color: '#f97316' },
  { key: 'ready', label: 'Ready', color: '#2F8C86' },
  { key: 'active', label: 'Active', color: '#4F7B3E' },
  { key: 'flagged', label: 'Flagged', color: '#ef4444' },
  { key: 'inactive', label: 'Inactive', color: '#6b7280' },
];

// What Fleet can pick by hand. 'Active' is back in the list (MD, 27 Nov
// 2026): a driver on a car can be made Active from the form even before
// their first payment is recorded. Without a car it still shows as Ready.
export const MANUAL_STAGES = STAGES;

interface StageLike {
  stage: DriverStage;
  vehicle_id: string | null;
  initial_deposit_paid: boolean;
  contract_status: DriverContractStatus;
  opening_credit?: number | null;
}

// 'Active' is never something Fleet sets directly - it's true exactly
// when a driver has a car, has paid their initial deposit, and their
// contract hasn't ended, so the pipeline can't drift out of sync with
// reality the way a manually-picked stage could. If a driver's stored
// stage is a leftover 'active' from before this existed but they no
// longer qualify (car reassigned, contract ended), this falls back to
// 'ready' rather than trusting the stale stored value.
export function effectiveStage<T extends StageLike>(driver: T): DriverStage {
  // A renewed driver whose only money is credit carried from the old contract counts too.
  // Or Fleet made them Active by hand (MD, 27 Nov 2026) - still only while on a car.
  const isActive = driver.contract_status === 'active' && !!driver.vehicle_id && (driver.initial_deposit_paid || Number(driver.opening_credit ?? 0) > 0 || driver.stage === 'active');
  if (isActive) return 'active';
  return driver.stage === 'active' ? 'ready' : driver.stage;
}

// Ended drivers still available to pick as "who this new hire replaces" -
// once claimed by some other driver's replaced_driver_id (DB-enforced to
// at most one claim each), they drop out of this list for good.
export function availableForReplacement(drivers: Driver[], excludeDriverId?: string): Driver[] {
  const claimed = new Set(drivers.map((d) => d.replaced_driver_id).filter((id): id is string => !!id));
  return drivers.filter((d) => d.contract_status === 'ended' && d.id !== excludeDriverId && !claimed.has(d.id));
}

// How each contract event reads in a driver's history.
export const CONTRACT_EVENT_LABEL: Record<string, string> = { ended: 'Ended', reactivated: 'Reactivated', renewed: 'Renewed', shift_changed: 'Shift changed', model_changed: 'Model changed' };

// Why a contract ends, grouped for the dropdown. Keys are stored on the
// contract event (reason_key) so the reasons can be counted later.
export const CONTRACT_END_REASONS: { key: string; label: string; group: string }[] = [
  { key: 'missed_deposits', label: 'Did not pay the weekly deposits', group: 'Payments' },
  { key: 'late_payments', label: 'Kept paying late', group: 'Payments' },
  { key: 'commission_unpaid', label: 'Did not pay the commission on cash trips', group: 'Payments' },
  { key: 'fines_unpaid', label: 'Unpaid traffic fines', group: 'Payments' },
  { key: 'no_show', label: 'Stopped coming / left the car unused', group: 'Conduct and safety' },
  { key: 'misconduct', label: 'Misconduct or complaints from passengers', group: 'Conduct and safety' },
  { key: 'reckless_driving', label: 'Reckless driving, accidents or damage to the car', group: 'Conduct and safety' },
  { key: 'traffic_offences', label: 'Repeated traffic offences', group: 'Conduct and safety' },
  { key: 'fraud', label: 'Fraud or dishonesty (hidden trips, false records)', group: 'Conduct and safety' },
  { key: 'code_of_conduct', label: 'Broke the driver code of conduct', group: 'Conduct and safety' },
  { key: 'documents', label: 'Licence or documents expired, suspended or invalid', group: 'Conduct and safety' },
  { key: 'another_job', label: 'Found another job', group: "Driver's choice" },
  { key: 'relocated', label: 'Moved away from Kigali', group: "Driver's choice" },
  { key: 'personal_reasons', label: 'Personal or family reasons', group: "Driver's choice" },
  { key: 'medical', label: 'Sickness or medical reasons', group: "Driver's choice" },
  { key: 'resigned', label: 'Resigned without a reason', group: "Driver's choice" },
  { key: 'car_withdrawn', label: 'The owner took the car back or sold it', group: 'Car or company' },
  { key: 'car_off_road', label: 'Car off the road for a long time (repairs, accident)', group: 'Car or company' },
  { key: 'term_ended', label: 'The agreed term came to an end', group: 'Car or company' },
  { key: 'restructuring', label: 'Fewer cars or drivers needed', group: 'Car or company' },
  { key: 'moved_to_full_shift', label: 'Another driver took both shifts of the car', group: 'Car or company' },
  { key: 'other', label: 'Other (write it in)', group: 'Other' },
];
export const CONTRACT_END_DECIDED_BY = [
  { key: 'kivu', label: 'Kivu Ride ended it' },
  { key: 'driver', label: 'The driver left' },
  { key: 'mutual', label: 'Agreed together' },
] as const;
export const CONTRACT_CAN_RETURN = [
  { key: 'yes', label: 'Yes, welcome back' },
  { key: 'conditions', label: 'Only under conditions' },
  { key: 'no', label: 'No, do not rehire' },
] as const;

// Why a contract is renewed.
export const CONTRACT_RENEW_REASONS: { key: string; label: string }[] = [
  { key: 'paid_owed', label: 'Paid what they owed' },
  { key: 'issue_fixed', label: 'The problem was fixed' },
  { key: 'back_from_sickness', label: 'Back from sickness or leave' },
  { key: 'back_from_job', label: 'Came back from another job' },
  { key: 'returned_to_kigali', label: 'Back in Kigali' },
  { key: 'car_available', label: 'A car became available' },
  { key: 'second_chance', label: 'Second chance after a warning' },
  { key: 'new_terms', label: 'New agreement or new way of working' },
  { key: 'other', label: 'Other (write it in)' },
];
// What changed in how they work, ticked on renewal.
export const CONTRACT_RENEW_CHANGES = ['New car', 'New shift', 'Now on both shifts', 'Now on Solo car', 'New rest day', 'New payment terms', 'Probation period', 'Extra training'] as const;

export const DEPOSIT_PAYMENT_METHODS: { key: DepositPaymentMethod; label: string }[] = [
  { key: 'momo', label: 'MoMo' },
  { key: 'bank', label: 'Bank Transfer' },
];

export const REST_DAYS: { key: DriverRestDay; label: string; short: string }[] = [
  { key: 'monday', label: 'Monday', short: 'Mon' },
  { key: 'tuesday', label: 'Tuesday', short: 'Tue' },
  { key: 'wednesday', label: 'Wednesday', short: 'Wed' },
  { key: 'thursday', label: 'Thursday', short: 'Thu' },
  { key: 'friday', label: 'Friday', short: 'Fri' },
  { key: 'saturday', label: 'Saturday', short: 'Sat' },
  { key: 'sunday', label: 'Sunday', short: 'Sun' },
];

// The weekly-payment rule lives in a dependency-free shared module so the
// email notification engine computes exactly the same standing as the app.
export * from '../../supabase/functions/_shared/depositRules';
import { computeDepositStanding, daysUntilDate, contractPayments, workingCost, countWorkingDays, restDayOn } from '../../supabase/functions/_shared/depositRules';
import type { DepositLike, DepositPeriod, DepositStanding } from '../../supabase/functions/_shared/depositRules';
import { onOtherPerson } from './feed';

export type DepositTier = 'red' | 'yellow' | 'green' | 'neutral';

// Red: owes for days already worked, or not cleared to drive. Yellow:
// owes nothing yet but is behind on the week, or next Sunday's payment
// isn't in and Sunday is today or tomorrow. Green: already paid for the
// coming week. Neutral: up to date, mid-week, nothing to flag yet.
export function depositStandingTier(s: DepositStanding, today: string = todayStr()): DepositTier {
  if (!s.hasStarted) return 'neutral';
  // Daily rule: paying for today on the day itself is tolerated (amber), a day already gone unpaid is red.
  if (s.dailyRule && s.payToday) return 'yellow';
  if (!s.isCleared || s.owes > 0) return 'red';
  if (s.weekBehind > 0) return 'yellow';
  if (s.nextDueAmount <= 0) return 'green';
  if (s.nextDueDate && daysUntilDate(today, s.nextDueDate) <= 1) return 'yellow';
  return 'neutral';
}

export const DEPOSIT_TIER_STYLE: Record<DepositTier, { dot: string; text: string; badge: string }> = {
  red: { dot: 'bg-red-500', text: 'text-red-500', badge: 'text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-500/10' },
  yellow: { dot: 'bg-amber-400', text: 'text-amber-600 dark:text-amber-400', badge: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/10' },
  green: { dot: 'bg-emerald-500', text: 'text-emerald-600 dark:text-emerald-400', badge: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10' },
  neutral: { dot: 'bg-gray-200 dark:bg-white/10', text: 'text-fg-subtle', badge: 'text-fg-muted bg-inset ' },
};

// Some displays (the deposits list's side bar, the remaining-balance
// line) want a simpler 3-color read than the tier badge: green for every
// day that isn't a countdown yet, folding "neutral" into "green" rather
// than leaving it gray, yellow with one day left, red from the due day
// onward.
export function foldDepositTier(tier: DepositTier): 'red' | 'yellow' | 'green' {
  return tier === 'neutral' ? 'green' : tier;
}

export function depositRemainingColor(tier: DepositTier): string {
  return DEPOSIT_TIER_STYLE[foldDepositTier(tier)].text;
}

export function formatRwf(amount: number): string {
  return `${amount.toLocaleString()} RWF`;
}

// Under the daily rule (from DAILY_RULE_START): "Pay today", "Not paid",
// "Pays tomorrow", "Paid to <date>". Before it, the weekly labels:
// The badge on the right: Behind = the whole week still unpaid (it should
// have been paid on the week's first day). The red "Owes" line beside the
// name is depositOwesLabel.
export function depositStandingLabel(s: DepositStanding, today: string = todayStr()): string {
  if (!s.hasStarted) return 'Not started';
  if (s.dailyRule) {
    const lost = s.current?.daysLost ?? 0;
    if (s.payToday) return 'Pay today';
    if (!s.isCleared) return `Not paid${lost > 0 ? ` · ${lost}d lost` : ''}`;
    const days = s.nextDueDate ? daysUntilDate(today, s.nextDueDate) : null;
    if (days === 0) return 'Pays today for tomorrow';
    if (days === 1) return 'Pays tomorrow';
    return s.paidThrough ? `Paid to ${dayShort(s.paidThrough)}` : 'Cleared to drive';
  }
  if (s.weekBehind > 0) {
    const lost = s.ruleInForce ? s.current?.daysLost ?? 0 : 0;
    return `Behind ${formatRwf(s.weekBehind)}${lost > 0 ? ` · ${lost}d lost` : ''}`;
  }
  if (s.nextDueAmount <= 0) return 'Paid for next week';
  const days = s.nextDueDate ? daysUntilDate(today, s.nextDueDate) : null;
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  return s.ruleInForce ? 'Cleared to drive' : 'Up to date';
}

// The red line: working days already driven and not paid for. Null when
// nothing is owed (even if the driver is still behind on the week).
// The next payment, said the same way everywhere: Sunday is the last day,
// "due today" on that Sunday, and "not cleared" once Monday has come unpaid.
export function nextPaymentText(s: DepositStanding, today: string = todayStr()): { text: string; tone: 'danger' | 'attention' | 'muted' | 'good' } | null {
  if (!s.hasStarted) return s.nextDueDate ? { text: `First payment ${formatRwf(s.nextDueAmount)} on ${dayShort(s.nextDueDate)}`, tone: 'muted' } : null;
  // Daily rule: pay for the next day, the day before (the same day is tolerated).
  if (s.dailyRule) {
    const forDay = s.nextUnpaidDay ? dayShort(s.nextUnpaidDay) : '';
    if (s.graceUntil) return { text: `May drive until ${dayShort(s.graceUntil)} (adjusted)`, tone: 'attention' };
    if (s.payToday) return { text: `Today (${forDay}) isn't paid: ${formatRwf(s.nextDueAmount)} today at the latest, or the car is taken back`, tone: 'attention' };
    if (!s.isCleared) return { text: `Not paid since ${forDay}: owes ${formatRwf(s.owes)} — no car until paid`, tone: 'danger' };
    if (s.nextDueDate === today) return { text: `Pays today for ${forDay}: ${formatRwf(s.nextDueAmount)}`, tone: 'attention' };
    return { text: `Paid to ${s.paidThrough ? dayShort(s.paidThrough) : '—'} · next ${formatRwf(s.nextDueAmount)} by ${s.nextDueDate ? dayShort(s.nextDueDate) : '—'} for ${forDay}`, tone: 'good' };
  }
  if (s.ruleInForce && !s.isCleared) return { text: `Not cleared: ${formatRwf(s.owedNow)} was due by Sunday — no car until paid`, tone: 'danger' };
  if (s.nextDueAmount > 0 && s.nextDueDate) {
    return s.nextDueDate === today
      ? { text: `Due today (Sunday, last day): ${formatRwf(s.nextDueAmount)}`, tone: 'attention' }
      : { text: `Next payment: ${formatRwf(s.nextDueAmount)} by Sunday ${dayShort(s.nextDueDate)}`, tone: 'muted' };
  }
  return s.nextDueDate ? { text: `Paid for the week after Sunday ${dayShort(s.nextDueDate)}`, tone: 'good' } : null;
}
const dayShort = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export function depositOwesLabel(s: DepositStanding): string | null {
  return s.hasStarted && s.owes > 0 ? `Owes ${formatRwf(s.owes)}` : null;
}

export interface LeaderboardRow {
  driver: Driver;
  standing: DepositStanding;
  tier: DepositTier;
}

// One ranking, reused by Fleet's Leaderboard, the same tab inside the
// MD/Call Center/IT Fleet view, and Finance's Driver Leaderboard, so it
// can never drift between departments. Ended drivers and anyone without
// a vehicle or start date are excluded - there's nothing to rank.
export function buildDepositLeaderboard<T extends DepositLike & { driver_id: string }>(
  drivers: Driver[],
  deposits: T[],
  today: string = todayStr()
): LeaderboardRow[] {
  return drivers
    .filter((d) => d.contract_status !== 'ended' && d.vehicle_id && d.start_date)
    .map((d) => {
      const standing = computeDepositStanding(d, deposits.filter((dep) => dep.driver_id === d.id), today);
      return { driver: d, standing, tier: depositStandingTier(standing, today) };
    })
    .sort((a, b) => b.standing.score - a.standing.score || Number(b.standing.isCleared) - Number(a.standing.isCleared) || a.driver.full_name.localeCompare(b.driver.full_name));
}

// What a driver can owe besides the weekly payment, all recorded and paid
// like a fine (migration 20261119140000). Only a traffic fine needs the car.
export const FINE_KINDS: { key: import('./supabase').DriverFineKind; label: string; plural: string }[] = [
  { key: 'fine', label: 'Fine', plural: 'Fines' },
  { key: 'damage', label: 'Damage', plural: 'Damage' },
  { key: 'advance', label: 'Advance / loan', plural: 'Advances' },
  { key: 'other', label: 'Other money owed', plural: 'Other' },
];
export const fineKindLabel = (k: string | null | undefined) => FINE_KINDS.find((x) => x.key === k)?.label ?? 'Fine';

// Driver money someone other than the MD recorded waits for the MD (MD, 19 Nov 2026).
export const AWAITING_MD = 'Awaiting Administration';

export type FineStatus = 'unpaid' | 'partial' | 'paid';

export function fineAmountPaid(fineId: string, finePayments: DriverFinePayment[]): number {
  return finePayments.filter((p) => p.fine_id === fineId).reduce((sum, p) => sum + p.amount, 0);
}

export function fineStatus(fineAmount: number, amountPaid: number): FineStatus {
  if (amountPaid <= 0) return 'unpaid';
  if (amountPaid >= fineAmount) return 'paid';
  return 'partial';
}

export const FINE_STATUS_STYLE: Record<FineStatus, { dot: string; text: string; badge: string; border: string }> = {
  unpaid: { dot: 'bg-red-500', text: 'text-red-500', badge: 'text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-500/10', border: 'border-red-200 dark:border-red-500/20' },
  partial: { dot: 'bg-amber-400', text: 'text-amber-600 dark:text-amber-400', badge: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/10', border: 'border-amber-200 dark:border-amber-500/20' },
  paid: { dot: 'bg-emerald-500', text: 'text-emerald-600 dark:text-emerald-400', badge: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10', border: 'border-emerald-200 dark:border-emerald-500/20' },
};

export function fineStatusLabel(status: FineStatus, fineAmount: number, amountPaid: number): string {
  if (status === 'paid') return 'Paid in full';
  if (status === 'partial') return `${amountPaid.toLocaleString()} of ${fineAmount.toLocaleString()} RWF paid`;
  return 'Unpaid';
}

export function depositPeriodLabel(p: DepositPeriod): string {
  if (p.state === 'open') return p.daysLost > 0 ? `Not cleared · ${p.daysLost}d lost` : 'Not cleared';
  if (p.state === 'late') return `Cleared ${p.daysLost} day${p.daysLost === 1 ? '' : 's'} late`;
  return 'Cleared on time';
}

export function formatDateLabelSafe(d: string): string {
  try {
    return new Date(d + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return d;
  }
}

// ---------------------------------------------------------------- seats
// A car has a day seat and a night seat; a driver on both shifts ('full')
// takes the whole car. The database enforces the same rule (check_driver_seat).
export function carSeats(vehicleId: string, drivers: Driver[], excludeDriverId?: string) {
  const on = drivers.filter((d) => d.vehicle_id === vehicleId && d.contract_status === 'active' && d.id !== excludeDriverId && d.shift);
  const full = on.find((d) => d.shift === 'full') ?? null;
  return { day: full ?? on.find((d) => d.shift === 'day') ?? null, night: full ?? on.find((d) => d.shift === 'night') ?? null, full };
}
export function seatFree(vehicleId: string, shift: DriverShift, drivers: Driver[], excludeDriverId?: string): boolean {
  const s = carSeats(vehicleId, drivers, excludeDriverId);
  return shift === 'full' ? !s.day && !s.night : !s[shift];
}

// ---------------------------------------------------------------- contract settlement
// Where a driver stands on the day their contract ends: what they still
// owe for days driven, or how much they had paid beyond it (credit that
// can be carried into a renewed contract).
export function contractSettlement(driver: Driver, deposits: DepositLike[], endDate: string) {
  const deps = deposits.filter((d) => (d as { driver_id?: string }).driver_id === undefined || (d as { driver_id?: string }).driver_id === driver.id);
  if (!driver.start_date) return { owes: 0, credit: 0, paidThrough: null as string | null, totalPaid: 0, cost: 0, paid: 0, days: 0 };
  const s = computeDepositStanding(driver, deps, endDate);
  const cost = driver.start_date <= endDate ? workingCost(driver, driver.start_date, endDate) : 0;
  const paidByEnd = contractPayments(driver, deps).filter((p) => p.date <= endDate).reduce((t, p) => t + p.amount, 0);
  // cost / paid / days: the parts of the sum, for explaining it on screen.
  const days = driver.start_date <= endDate ? countWorkingDays(driver.start_date, endDate, (x) => restDayOn(driver, x), driver.pauses) : 0;
  return { owes: Math.max(0, cost - paidByEnd), credit: Math.max(0, paidByEnd - cost), paidThrough: s.paidThrough, totalPaid: s.totalPaid, cost, paid: paidByEnd, days };
}
