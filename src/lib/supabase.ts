import { createClient } from '@supabase/supabase-js';
import { getViewAs } from './viewAsStore';

const url = import.meta.env.VITE_SUPABASE_URL as string;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

// MD in someone's dashboard (lib/viewAsStore.ts): every database request
// carries x-kd-view-as so the server records the MD as the one who did it,
// each change is written to the visit's history, and the few actions that
// would act on the MD's own record are stopped.
const SELF_ONLY: Record<string, string> = {
  start_call_center_shift: 'start a shift',
  end_call_center_shift: 'end a shift',
  confirm_it_work: 'confirm IT work',
  decline_meeting: 'decline a meeting',
};
// Reads and automatic syncs a page runs by itself: not worth a history line.
const QUIET_RPC = new Set([
  'team_day', 'shift_stats', 'call_center_analytics', 'call_center_drivers', 'call_center_our_drivers', 'recovery_sync_no_car_days', 'company_trips_daily', 'company_month_facts', 'company_money_live',
  'company_campaign_results', 'company_budget_spending', 'it_trip_health', 'it_initiative_spending', 'get_survey_progress', 'free_times_for',
  'booking_free_times', 'series_clashes', 'validate_collector_email', 'ensure_meeting_occurrences', 'sync_vehicle_obligations', 'sync_driver_payroll',
  'sync_issue_task', 'generate_recurring_tasks', 'users_stats', 'users_list',
]);
const KIND: Record<string, string> = { POST: 'add', PATCH: 'change', PUT: 'change', DELETE: 'delete' };

async function viewAsFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const v = getViewAs();
  if (!v) return fetch(input, init);
  const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const u = new URL(href);
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const rest = u.pathname.match(/\/rest\/v1\/(rpc\/)?([^/?]+)/);
  const fn = u.pathname.match(/\/functions\/v1\/([^/?]+)/);
  if (rest?.[1] && SELF_ONLY[rest[2]]) {
    record(v.session, 'blocked', rest[2], 400, '');
    const message = `You are in ${v.name}'s dashboard: you can't ${SELF_ONLY[rest[2]]} for them from here (it would be done for you). Ask them to do it from their own account.`;
    return new Response(JSON.stringify({ message, code: 'KD001', details: null, hint: null }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  }
  let res: Response;
  if (rest) {
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set('x-kd-view-as', v.id);
    res = await fetch(input, { ...init, headers });
  } else {
    res = await fetch(input, init);
  }
  const body = typeof init?.body === 'string' ? init.body : '';
  if (rest?.[1] && !rest[2].startsWith('view_as_') && !QUIET_RPC.has(rest[2])) record(v.session, 'action', rest[2], res.status, body);
  else if (rest && !rest[1] && KIND[method]) record(v.session, KIND[method], rest[2], res.status, [decodeURIComponent(u.search.slice(1)), body].filter(Boolean).join(' '));
  else if (fn && method === 'POST') record(v.session, 'function', fn[1], res.status, body);
  return res;
}

// Sensitive actions answer KD002 when no email code was entered in the last
// 15 minutes (require_fresh_code). The window (FreshCodeGate) asks for one,
// then the same call is sent again; if it is closed, the error goes back.
let freshCodeAsker: (() => Promise<boolean>) | null = null;
export const setFreshCodeAsker = (f: (() => Promise<boolean>) | null) => { freshCodeAsker = f; };
/** Opens the "Confirm it's you" window; true once a code was typed. For server functions, which appFetch does not retry. */
export const askFreshCode = async () => (freshCodeAsker ? freshCodeAsker() : false);
async function appFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const res = await viewAsFetch(input, init);
  if (res.status !== 400 || !freshCodeAsker) return res;
  const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!/\/rest\/v1\/rpc\//.test(href)) return res;
  const body = await res.clone().json().catch(() => null) as { code?: string } | null;
  if (body?.code !== 'KD002' || !(await freshCodeAsker())) return res;
  return viewAsFetch(input, init);
}

function record(session: string, kind: string, target: string, status: number, detail: string) {
  void supabase.rpc('view_as_log', { p_session: session, p_kind: kind, p_target: target, p_status: status, p_detail: detail.slice(0, 800) }).then(() => undefined);
}

export const supabase = createClient(url, anonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
  global: { fetch: appFetch },
});

export type Role = 'employee' | 'managing_director';

export interface Profile {
  id: string;
  full_name: string;
  gender?: 'female' | 'male' | null;
  email: string | null;
  role: Role;
  department_id: string | null;
  avatar_url: string | null;
  is_active: boolean;
  terminated_at: string | null;
  // What they're in charge of, shown as "Name (Head of IT)" when the
  // Call Center assigns a ticket.
  responsibility_label: string | null;
  // Public LinkedIn profile, shown on kivuride.com's team.
  linkedin_url?: string | null;
  force_password_change: boolean;
  last_comment_seen_at: string | null;
  created_at: string;
  updated_at: string;
  department?: Department | null;
}

export type DepartmentSlug =
  | 'it'
  | 'marketing_sales_bd'
  | 'call_center'
  | 'social_media'
  | 'finance'
  | 'fleet'
  | 'admin';

export interface Department {
  id: string;
  name: string;
  slug: DepartmentSlug | null;
  created_at: string;
}

// 'active' is worked out by effectiveStage() in lib/fleet.ts from
// vehicle_id + initial_deposit_paid + contract_status, and since 27 Nov
// 2026 can also be stored when Fleet picks it by hand (counts only while
// the driver is on a car).
export type DriverStage = 'applying' | 'raw' | 'ready' | 'active' | 'flagged' | 'inactive';
export type RuraLicenseStatus = 'pending' | 'provided';
// 'full' = the whole car: both shifts, or Solo car (see DriverModel).
export type DriverShift = 'day' | 'night' | 'full';
// How a driver pays (table driver_models, MD 12 Nov 2026): one shift 30,000 x 6,
// both shifts 60,000 x 6, Solo car 45,000 x 7 (the car alone, no rest day).
export type DriverModel = 'one_shift' | 'both_shifts' | 'solo_car';
export type DriverRestDay = 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday';
export type DriverContractStatus = 'active' | 'ended';
export type ContractEventType = 'ended' | 'reactivated' | 'renewed' | 'shift_changed' | 'model_changed';

export type PaymentDay = 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday';

export interface VehicleOwner {
  id: string;
  full_name: string;
  phone: string;
  email: string | null;
  bank_name: string | null;
  account_number: string | null;
  payment_day: PaymentDay | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  // For the management agreement (migration 20261215090000).
  owner_type?: 'person' | 'company';
  national_id?: string | null;
  tin?: string | null;
  representative_name?: string | null;
  representative_title?: string | null;
  address?: string | null;
  account_name?: string | null;
  lang?: 'rw' | 'en' | 'fr' | null;
}

export interface Vehicle {
  id: string;
  plate_number: string;
  make: string | null;
  model: string | null;
  color: string | null;
  device_label: string | null;
  documents: string[];
  notes: string | null;
  given_date: string | null;
  operation_start_date: string | null;
  rura_license_status: RuraLicenseStatus;
  rura_license_issued_date: string | null;
  rura_license_expiry_date: string | null;
  // Brand new when we got it: no Kivu Ride inspection document needed.
  brand_new: boolean;
  owner_id: string | null;
  weekly_owner_payout_amount: number | null;
  monthly_management_fee_amount: number | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  owner?: VehicleOwner | null;
  // Why the car has no driver (migration 20261214090000).
  idle_reason?: 'garage' | 'maintenance' | 'battery' | 'accident' | 'fines' | 'rest_day' | 'looking' | 'other' | null;
  /** Working for a company (e.g. CEVR): its driver is paid monthly, the company pays the trips. */
  company_client_id?: string | null;
  company_driver_id?: string | null;
  company_since?: string | null;
  idle_note?: string | null;
  idle_since?: string | null;
  // For the owner's management agreement (migration 20261215090000).
  year?: number | null;
  chassis_number?: string | null;
  // One front-view photo in the vehicle-photos bucket (migration 20261224100000).
  photo_path?: string | null;
  photo_updated_at?: string | null;
}

// Days a driver is off (sick, car in the garage...): they cost nothing
// and aren't chased while the pause stands. See driver_pauses.
export type PauseReason = 'sick' | 'garage' | 'accident' | 'family' | 'leave' | 'other';
export interface DriverPause {
  id: string;
  driver_id: string;
  vehicle_id: string | null;
  group_id: string;
  reason: PauseReason;
  note: string | null;
  start_date: string;
  end_date: string | null;
  approval_status: 'pending' | 'approved' | 'rejected';
  review_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  proof_path: string | null;
  recorded_by: string | null;
  resumed_by: string | null;
  resumed_at: string | null;
  // The car owner isn't paid for these days either (so they aren't a loss).
  owner_payout_paused?: boolean;
  created_at: string;
}

// Which car a driver was on, day by day (driver_car_assignments).
export interface DriverCarAssignment {
  id: string;
  driver_id: string;
  vehicle_id: string | null;
  from_date: string;
  to_date: string | null;
  source: 'live' | 'log' | 'fine' | 'current' | 'unknown' | 'manual';
  note: string | null;
}

export interface Driver {
  pauses?: DriverPause[];
  id: string;
  full_name: string;
  gender?: 'female' | 'male' | null;
  phone: string;
  email: string | null;
  start_date: string | null;
  initial_deposit_paid: boolean;
  initial_deposit_date: string | null;
  initial_deposit_amount: number | null;
  stage: DriverStage;
  notes: string | null;
  vehicle_id: string | null;
  shift: DriverShift | null;
  model: DriverModel;
  rest_day: DriverRestDay | null;
  // The weekday they usually pay on (MD, 23 Nov 2026) - a reminder only.
  payment_day?: PaymentDay | null;
  contract_status: DriverContractStatus;
  replaced_driver_id: string | null;
  // Current contract (set on renewal): payments before this date belong to the old contract.
  payments_from?: string | null;
  // Credit carried from the previous contract, counted as paid on start_date.
  opening_credit?: number | null;
  // Collateral (MD, 27 Nov 2026): security money held, never counted as paying
  // for days; given back at the end unless kept for debt, fines or damage.
  collateral_amount?: number | null;
  collateral_date?: string | null;
  collateral_returned?: number | null;
  collateral_kept?: number | null;
  collateral_kept_reason?: string | null;
  collateral_settled_on?: string | null;
  // Terms from each date within the current contract (model changes): rate, model and rest day.
  rate_history?: import('../../supabase/functions/_shared/depositRules').RateChange[] | null;
  // Adjust button entries (depositRules BalanceAdjustment).
  balance_adjustments?: import('../../supabase/functions/_shared/depositRules').BalanceAdjustment[] | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  vehicle?: Vehicle | null;
}

export type DriverDocumentType =
  | 'application_letter' | 'cv' | 'id' | 'driving_license'
  | 'medical_certificate' | 'criminal_record' | 'discipline_certificate';

export interface DriverDocument {
  id: string;
  driver_id: string;
  doc_type: DriverDocumentType;
  file_url: string;
  file_name: string;
  uploaded_by: string | null;
  uploaded_at: string;
}

export interface DriverContractEvent {
  id: string;
  driver_id: string;
  event_type: ContractEventType;
  reason: string;
  reason_key?: string | null;
  details: string | null;
  event_date: string;
  // Ended: decided_by, can_return, owed, fines_unpaid, paid_through, credit.
  // Renewed: previous_start/end, first_payment, opening_credit, vehicle_id, shift, rest_day, changes[], agreed_next_payment.
  meta?: Record<string, unknown> | null;
  created_by: string | null;
  created_at: string;
}

export type DepositPaymentMethod = 'momo' | 'bank';
export type DepositStatus = 'pending' | 'confirmed';

export interface DriverDeposit {
  id: string;
  driver_id: string;
  amount: number;
  paid_date: string;
  payment_method: DepositPaymentMethod;
  bank_name: string | null;
  status: DepositStatus;
  confirmed_by: string | null;
  confirmed_at: string | null;
  created_by: string | null;
  created_at: string;
}

// What a driver owes besides the weekly payment (migration 20261119140000).
export type DriverFineKind = 'fine' | 'damage' | 'advance' | 'other';

export interface DriverFine {
  id: string;
  /** null when the company pays it (charged_to 'company'). */
  driver_id: string | null;
  charged_to?: 'driver' | 'company';
  vehicle_id: string | null;
  kind: DriverFineKind;
  amount: number;
  fine_date: string;
  reason: string | null;
  // Pending until the MD confirms it (the MD's own entries are confirmed at once).
  status: DepositStatus;
  confirmed_by: string | null;
  confirmed_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  driver?: Driver | null;
  vehicle?: Vehicle | null;
}

export interface DriverFinePayment {
  id: string;
  fine_id: string;
  amount: number;
  paid_date: string;
  status: DepositStatus;
  confirmed_by: string | null;
  confirmed_at: string | null;
  created_by: string | null;
  created_at: string;
}

// The MD's confirmation of one driver's money on a day (Driver Adjust).
export interface DriverMoneyReview {
  id: string;
  driver_id: string;
  reviewed_on: string;
  // 'terminated': the MD confirmed the contract was terminated; nothing else was changed and their money is closed.
  outcome: 'confirmed' | 'terminated';
  terminated_on: string | null;
  termination_reason: string | null;
  start_date: string | null;
  deposit_amount: number;
  deposit_date: string | null;
  last_payment_date: string | null;
  paid_until: string | null;
  model: string | null;
  daily_rate: number | null;
  rest_day: string | null;
  adjustment: number;
  we_owe_amount: number;
  we_owe_note: string | null;
  driver_agrees: boolean;
  notes: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  created_by: string | null;
  created_at: string;
}

export interface PlatformCar {
  id: string;
  external_id: number | null;
  plate_number: string;
  make: string | null;
  model: string | null;
  color: string | null;
  is_branded: boolean | null;
  allows_branding: boolean | null;
  willing_to_buy_device: boolean | null;
  notes: string | null;
  // Fleet Manager's follow-up once an owner allows branding / wants a device.
  branding_status: 'to_contact' | 'scheduled' | 'branded' | 'not_going_ahead' | null;
  branding_recorded_at: string | null;
  branding_recorded_by: string | null;
  device_status: 'to_contact' | 'agreed' | 'installed' | 'not_going_ahead' | null;
  device_recorded_at: string | null;
  device_recorded_by: string | null;
  followup_notes: string | null;
  followup_updated_at: string | null;
  followup_updated_by: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PlatformDriver {
  id: string;
  external_id: number | null;
  full_name: string;
  phone: string;
  email: string | null;
  is_owner: boolean | null;
  car_id: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  car?: PlatformCar | null;
}

export type ReviewStatus = 'completed' | 'in_progress' | 'not_done';

export interface Task {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  completed: boolean;
  date: string;
  completed_at: string | null;
  is_carried_over: boolean;
  original_date: string | null;
  parent_task_id: string | null;
  review_status: ReviewStatus | null;
  review_note: string | null;
  reviewed_at: string | null;
  assigned_by: string | null;
  source_meeting_id: string | null;
  // Set when the task was assigned in a meeting (migration 20261027100000).
  meeting_occurrence_id?: string | null;
  origin?: { kind: 'meeting'; id: string; title: string; day: string; start: string | null; by?: string | null; by_name?: string | null } | { kind: 'mr_kivu'; day: string } | null;
  // Set when the task was created from a standing duty (recurring_tasks).
  recurring_task_id?: string | null;
  due_time?: string | null;
  // Smart tasks (created from live data by the notifications engine):
  // the items they cover, progress, and whether the system completed them.
  smart_key?: string | null;
  smart_items?: { id: string; label: string; detail?: string; done: boolean; to?: string }[] | null;
  smart_total?: number | null;
  smart_done?: number | null;
  auto_completed?: boolean;
  priority?: 'low' | 'normal' | 'high';
  // The page where the task is done (an in-app address) and its button's
  // words (migration 20261222110000). See os/taskLinks.ts.
  link_path?: string | null;
  link_label?: string | null;
  created_at: string;
}

export type RecurringFrequency = 'daily' | 'mon_sat' | 'weekdays' | 'weekly' | 'monthly';

export interface RecurringTask {
  id: string;
  title: string;
  description: string | null;
  target_type: 'person' | 'department' | 'duty';
  target_profile_id: string | null;
  target_department_slug: string | null;
  target_duty: string | null;
  frequency: RecurringFrequency;
  weekdays: number[];
  month_day: number | null;
  due_time: string | null;
  // The page each day's task opens (copied onto the task; migration 20261222110000).
  link_path?: string | null;
  link_label?: string | null;
  is_active: boolean;
  sort_order: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Comment {
  id: string;
  author_id: string;
  target_user_id: string;
  task_date: string;
  task_id: string | null;
  parent_comment_id: string | null;
  content: string;
  created_at: string;
  updated_at: string;
  author?: Profile | null;
  target_user?: Profile | null;
  replies?: Comment[];
}

export interface Notification {
  id: string;
  user_id: string;
  type: string;
  message: string;
  link: string | null;
  read: boolean;
  created_at: string;
  // Rich notifications (what used to be an email): may be missing on old rows.
  title?: string | null;
  details?: NotificationDetails | null;
  action_label?: string | null;
  tone?: NotificationTone | null;
}

export type NotificationTone = 'danger' | 'warning' | 'good' | 'info';
export interface NotificationTable { head: string[]; rows: string[][]; align?: ('left' | 'right' | 'center')[]; tones?: (NotificationTone | null)[] }
export interface NotificationStat { label: string; value: string; sub?: string; tone?: NotificationTone }
export interface NotificationBlock { heading?: string; text?: string; table?: NotificationTable; stats?: NotificationStat[]; alert?: { tone: NotificationTone; text: string } }
export interface NotificationDetails {
  intro?: string;
  stats?: NotificationStat[];
  alert?: { tone: NotificationTone; text: string };
  table?: NotificationTable;
  blocks?: NotificationBlock[];
  footnote?: string;
}

export type MeetingVisibility = 'private' | 'md' | 'department' | 'company';

export interface Meeting {
  id: string;
  author_id: string;
  title: string;
  date: string;
  notes: string;
  visibility: MeetingVisibility;
  department_id: string | null;
  created_at: string;
  updated_at: string;
  author?: Profile | null;
}

export interface Announcement {
  id: string;
  author_id: string;
  title: string;
  body: string;
  created_at: string;
  author?: Profile | null;
}

export interface DocumentCategory {
  id: string;
  name: string;
  department_id: string | null;
  is_default: boolean;
  created_by: string | null;
  created_at: string;
}

export interface Document {
  id: string;
  uploader_id: string;
  department_id: string | null;
  title: string;
  description: string | null;
  file_url: string;
  category: string | null;
  category_id: string | null;
  created_at: string;
  uploader?: Profile | null;
  department?: Department | null;
  document_category?: DocumentCategory | null;
}

export type ContentStatus = 'idea' | 'drafted' | 'scheduled' | 'posted';

export interface ContentPost {
  id: string;
  post_date: string;
  platforms: string[];
  pillar: string | null;
  intent: string | null;
  audience: string | null;
  format: string | null;
  status: ContentStatus;
  boosted: boolean;
  budget: number | null;
  caption: string | null;
  performance_notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type CampaignStatus = 'active' | 'paused' | 'completed';

export interface Campaign {
  id: string;
  name: string;
  goal: string | null;
  owner_id: string | null;
  start_date: string | null;
  end_date: string | null;
  status: CampaignStatus;
  created_at: string;
  updated_at: string;
  owner?: Profile | null;
}

export type ContactStage = 'not_contacted' | 'contacted' | 'negotiating' | 'won' | 'lost';

export interface Contact {
  id: string;
  campaign_id: string;
  org_name: string;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  type_tag: string | null;
  stage: ContactStage;
  last_touch: string | null;
  next_follow_up: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CallReason {
  id: string;
  label: string;
  sort_order: number;
  created_at: string;
}

export interface CallOutcome {
  id: string;
  label: string;
  needs_followup: boolean;
  sort_order: number;
  created_at: string;
}

export interface CallScript {
  id: string;
  reason_id: string | null;
  title: string;
  body: string;
  created_by: string | null;
  created_at: string;
}

export interface CallLog {
  id: string;
  driver_id: string;
  caller_id: string;
  reason_id: string;
  outcome_id: string;
  note: string | null;
  created_at: string;
  driver?: Driver | null;
  caller?: Profile | null;
  reason?: CallReason | null;
  outcome?: CallOutcome | null;
}

export interface Product {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
}

export type MilestoneStatus = 'planned' | 'in_progress' | 'shipped';

export interface Milestone {
  id: string;
  product_id: string;
  name: string;
  description: string | null;
  target_date: string | null;
  status: MilestoneStatus;
  created_at: string;
}

export interface Feature {
  id: string;
  milestone_id: string;
  name: string;
  description: string | null;
  is_flag_inbox: boolean;
  created_at: string;
}

export type UserStoryStatus = 'backlog' | 'in_progress' | 'review' | 'done';
export type UserStoryPriority = 'low' | 'medium' | 'high';
export type UserStorySource = 'manual' | 'flagged';

export interface AcceptanceCriterion {
  text: string;
  done: boolean;
}

export interface UserStory {
  id: string;
  feature_id: string | null;
  product_id: string | null;
  linked_task_id: string | null;
  title: string | null;
  persona: string;
  need: string;
  benefit: string;
  details: string | null;
  acceptance_criteria: AcceptanceCriterion[];
  status: UserStoryStatus;
  priority: UserStoryPriority;
  assignee_id: string | null;
  source: UserStorySource;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  assignee?: Profile | null;
  product?: Product | null;
}

export interface ActivityLogEntry {
  id: string;
  actor_id: string | null;
  department_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  entity_label: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  // Set when the MD did it while in this person's dashboard (Admin > Open a dashboard).
  on_behalf_of?: string | null;
  actor?: Profile | null;
}

// ============================================================
// FINANCE
// ============================================================

export type FinanceAccountKey = 'equity' | 'bank_of_kigali' | 'im_bank' | 'momo';

export interface FinanceAccount {
  id: string;
  key: FinanceAccountKey;
  name: string;
  bank_name: string | null;
  purpose: string;
  opening_balance: number;
  opening_date: string;
  created_at: string;
}

export type FinanceTransactionType =
  | 'revenue'
  | 'fleet_collection'
  | 'vehicle_owner_payment'
  | 'payroll'
  | 'supplier_payment'
  | 'transfer'
  | 'expense_claim'
  | 'other'
  | 'onboarding_fee'
  | 'management_margin'
  | 'driver_payroll'
  | 'app_commission'
  | 'adjustment';

// One adjustment of a main Finance number (migration 20261101150000).
export interface FinanceAdjustment {
  id: string;
  target: 'account' | 'owner' | 'driver';
  account_id: string | null;
  owner_id: string | null;
  driver_id: string | null;
  label: string;
  from_amount: number;
  to_amount: number;
  change: number;
  note: string | null;
  reason: string;
  effective_date: string;
  transaction_id: string | null;
  created_by: string | null;
  by_name: string | null;
  created_at: string;
}

export type FinanceDirection = 'in' | 'out';
export type FinanceTransactionStatus = 'pending' | 'checked' | 'approved' | 'posted' | 'rejected';

export interface FinanceTransaction {
  id: string;
  reference: string;
  type: FinanceTransactionType;
  account_id: string;
  direction: FinanceDirection;
  amount: number;
  transaction_date: string;
  description: string | null;
  counterparty: string | null;
  linked_vehicle_id: string | null;
  linked_driver_id: string | null;
  source_deposit_id: string | null;
  transfer_group_id: string | null;
  status: FinanceTransactionStatus;
  prepared_by: string | null;
  checked_by: string | null;
  approved_by: string | null;
  checked_at: string | null;
  approved_at: string | null;
  supporting_document_id: string | null;
  it_initiative_id?: string | null;
  company_budget_id?: string | null;
  system_generated: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  account?: FinanceAccount | null;
  linked_vehicle?: Vehicle | null;
  linked_driver?: Driver | null;
  preparer?: Profile | null;
  checker?: Profile | null;
  approver?: Profile | null;
  supporting_document?: Document | null;
}

export interface FinanceReconciliation {
  id: string;
  account_id: string;
  period: string;
  statement_balance: number;
  system_balance: number;
  variance: number;
  notes: string | null;
  reconciled_by: string | null;
  reconciled_at: string;
  account?: FinanceAccount | null;
  reconciler?: Profile | null;
}

export type PayrollEmployeeStatus = 'active' | 'inactive';

export interface PayrollEmployee {
  id: string;
  full_name: string;
  position: string | null;
  start_date: string | null;
  monthly_salary: number;
  id_document_url: string | null;
  id_document_name: string | null;
  status: PayrollEmployeeStatus;
  end_date: string | null;
  linked_profile_id: string | null;
  notes: string | null;
  pending_removal: boolean;
  removal_requested_by: string | null;
  removal_requested_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  // employment details (Finance → Staff)
  email?: string | null;
  phone?: string | null;
  national_id?: string | null;
  address?: string | null;
  title?: string | null;
  employment_type?: 'probation' | 'full_time';
  probation_end?: string | null;
  incentives?: number;
  incentives_note?: string | null;
  pay_day?: number | null;
  payment_method?: string | null;
  salary_from?: string | null;
  pay_lag?: number | null;
  pay_setup_at?: string | null;
  // their own details for the contract (My contract & pay)
  date_of_birth?: string | null;
  nationality?: string | null;
  id_type?: 'national_id' | 'passport';
  next_of_kin_name?: string | null;
  next_of_kin_relationship?: string | null;
  next_of_kin_phone?: string | null;
  pay_to?: 'bank' | 'momo' | null;
  bank_name?: string | null;
  bank_account_name?: string | null;
  bank_account_number?: string | null;
  momo_number?: string | null;
  momo_name?: string | null;
  rssb_number?: string | null;
  stated_start_date?: string | null;
  details_sent_at?: string | null;
  salary_after_probation?: number | null;
  id_copy_file?: string | null;
  id_copy_back_file?: string | null;
  benefits?: unknown;   // Benefit[] (lib/rwPayroll)
}

export interface PayrollSettings {
  id: true;
  internal_payment_day: number;
  updated_by: string | null;
  updated_at: string;
}

export type PayrollRunStatus = 'draft' | 'checked' | 'approved' | 'paid';

export interface PayrollRun {
  id: string;
  period: string;
  status: PayrollRunStatus;
  total_amount: number;
  prepared_by: string | null;
  checked_by: string | null;
  approved_by: string | null;
  finance_transaction_id: string | null;
  created_at: string;
  updated_at: string;
  lines?: PayrollLine[];
}

export interface PayrollLine {
  id: string;
  payroll_run_id: string;
  employee_id: string;
  gross_amount: number;
  deductions: number;
  net_amount: number;
  created_at: string;
  employee?: PayrollEmployee | null;
}

// ============================================================
// CALL CENTER TICKETS ("From Call Center")
// ============================================================
export type CallTicketStatus = 'open' | 'in_progress' | 'waiting_on_caller' | 'resolved' | 'closed';
export type CallTicketPriority = 'normal' | 'urgent' | 'emergency';
// Script Book sections, plus the original categories kept for older tickets.
export type CallTicketCategory =
  | 'booking' | 'fares_payments' | 'before_pickup' | 'during_trip' | 'lost_property' | 'complaint' | 'emergency'
  | 'driver_support' | 'fleet_partner' | 'smart_account' | 'general'
  | 'app' | 'payment' | 'trip' | 'driver_behaviour' | 'lost_item' | 'other';
export type CallTicketCallerType =
  | 'passenger' | 'driver' | 'car_owner' | 'partner' | 'smart_account' | 'prospective_driver' | 'organization' | 'government_media' | 'other';
export type CallTicketChannel = 'call' | 'whatsapp' | 'sms' | 'web';
export type CallTicketOutcome = 'booking_dispatched' | 'booking_declined_wait' | 'booking_no_driver' | 'abusive_ended' | 'info_given';
export type CallTicketUpdateKind = 'created' | 'note' | 'status' | 'reassigned' | 'resolved' | 'closed' | 'reopened' | 'acknowledged' | 'callback';

export interface EmergencyDetails {
  location?: string;
  injuries?: string;
  services_called?: string[];
  people?: string;
}

export interface ScriptCard {
  id: string;
  section_key: string;
  section_title: string;
  section_order: number;
  card_order: number;
  situation: string;
  say: string | null;
  steps: string[];
  collect: string[];
  owner_duty: string | null;
  default_priority: CallTicketPriority;
  is_quick: boolean;
  approved: boolean;
  updated_by: string | null;
  updated_at: string;
}

export interface CallTicket {
  id: string;
  reference: string;
  caller_name: string;
  caller_phone: string;
  caller_email: string | null;
  caller_type: CallTicketCallerType;
  driver_id: string | null;
  category: CallTicketCategory;
  priority: CallTicketPriority;
  details: string;
  status: CallTicketStatus;
  resolved_on_call: boolean;
  assignee_id: string | null;
  created_by: string | null;
  resolution_note: string | null;
  resolved_at: string | null;
  resolved_by: string | null;
  closed_at: string | null;
  closed_by: string | null;
  last_activity_at: string;
  created_at: string;
  updated_at: string;
  channel: CallTicketChannel;
  script_card_id: string | null;
  situation: string | null;
  trip_reference: string | null;
  vehicle_plate: string | null;
  platform_driver_id: string | null;
  actions_taken: string | null;
  promised_update_at: string | null;
  first_response_at: string | null;
  assigned_at: string | null;
  callback_at: string | null;
  satisfaction: 'happy' | 'neutral' | 'unhappy' | null;
  driver_verified: boolean | null;
  emergency_details: EmergencyDetails | null;
  outcome_kind: CallTicketOutcome | null;
  md_acknowledged_at: string | null;
  md_acknowledged_by: string | null;
  // Only visible to departments that can read drivers (RLS returns null otherwise).
  // "Name · plate" stored on the ticket, readable by every department.
  driver_label: string | null;
  driver?: { full_name: string; vehicle: { plate_number: string } | null } | null;
  platform_driver?: { full_name: string; phone: string | null } | null;
}

export interface CallTicketUpdate {
  id: string;
  ticket_id: string;
  author_id: string | null;
  kind: CallTicketUpdateKind;
  body: string | null;
  from_status: CallTicketStatus | null;
  to_status: CallTicketStatus | null;
  from_assignee: string | null;
  to_assignee: string | null;
  created_at: string;
}

// ============================================================
// MD PANEL: NOTIFICATIONS (email engine - see notification_engine migration)
// ============================================================
export interface Responsibility {
  key: string;
  label: string;
  description: string | null;
  profile_id: string | null;
  updated_at: string;
}

export interface NotificationRule {
  key: string;
  label: string;
  description: string | null;
  schedule_label: string;
  audience: string[];
  phase: number;
  sort_order: number;
  enabled: boolean;
  area: string;
  // false where the app already raises its own in-app alert for this.
  in_app: boolean;
  // Set for personal emails each person can switch off in Settings.
  preference_key: string | null;
  updated_at: string;
  // instant = own email; digest = a line in Your day; bundled = a section of Your day; off = not sent
  delivery: 'instant' | 'digest' | 'bundled' | 'off';
}

export type NotificationOutboxStatus = 'pending' | 'sending' | 'sent' | 'failed';

export interface NotificationOutboxRow {
  id: string;
  rule_key: string;
  recipient_id: string | null;
  recipient_email: string;
  subject: string;
  status: NotificationOutboxStatus;
  attempts: number;
  error: string | null;
  is_test: boolean;
  created_at: string;
  sent_at: string | null;
}

// ============================================================
// MD PANEL: SURVEY CASES (Case 1 = Charging Stations)
// ============================================================
export type SurveyCaseStatus = 'active' | 'archived';

export interface SurveyCase {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  link_token: string;
  status: SurveyCaseStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface SurveyCollector {
  id: string;
  case_id: string;
  email: string;
  full_name: string | null;
  created_by: string | null;
  created_at: string;
}

export type GunType = 'type2' | 'ccs2' | 'chademo' | 'gbt' | 'other';
export type DowntimeFrequency = 'never' | 'rarely' | 'sometimes' | 'often';

export interface ChargingStation {
  id: string;
  case_id: string;
  station_number: number;
  owner_brand: string;
  location_name: string;
  latitude: number | null;
  longitude: number | null;
  reverse_geocoded_address: string | null;
  num_chargers: number;
  charger_brand: string | null;
  operator_name: string | null;
  buying_price_per_kwh: number;
  selling_price_per_kwh: number;
  cars_per_day: number;
  weekday_weekend_variation: boolean;
  weekend_cars_per_day: number | null;
  operates_24_7: boolean;
  operating_hours_note: string | null;
  avg_session_minutes: number | null;
  downtime_frequency: DowntimeFrequency | null;
  submitted_by_email: string;
  created_at: string;
  // Field follow-up (Henry Rugaba Mark, Oct 2026) - kept apart from the
  // numbers typed into the survey form.
  fu_cars_per_day_avg: number | null;
  fu_cars_per_day_min: number | null;
  fu_cars_per_day_max: number | null;
  fu_charge_minutes_avg: number | null;
  fu_charge_minutes_min: number | null;
  fu_charge_minutes_max: number | null;
  fu_operator_salary_avg: number | null;
  fu_operator_salary_min: number | null;
  fu_operator_salary_max: number | null;
  fu_shifts_per_day: number | null;
  fu_shift_hours: number | null;
  fu_technical_issues: string | null;
  fu_heat_note: string | null;
  fu_source: string | null;
  fu_recorded_at: string | null;
  guns?: ChargingStationGun[];
  photos?: ChargingStationPhoto[];
}

export interface ChargingStationGun {
  id: string;
  station_id: string;
  gun_type: GunType;
  gun_count: number;
  power_kw: number | null;
  created_at: string;
}

export interface ChargingStationPhoto {
  id: string;
  station_id: string;
  file_url: string;
  file_name: string | null;
  created_at: string;
}

// ============================================================
// NEWSLETTERS (starting with Vehicle Owners)
// ============================================================
export type NewsletterAudience = 'vehicle_owners';
export type NewsletterStatus = 'draft' | 'sent';

export interface Newsletter {
  id: string;
  audience: NewsletterAudience;
  subject: string;
  html_body: string;
  status: NewsletterStatus;
  sent_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface NewsletterVehicleReport {
  id: string;
  newsletter_id: string;
  vehicle_id: string;
  current_mileage: number | null;
  remaining_mileage_to_service: number | null;
  distance_this_week: number | null;
  total_earnings_so_far: number | null;
  personal_note: string | null;
  created_at: string;
  updated_at: string;
}

export type NewsletterSendStatus = 'sent' | 'failed';

export interface NewsletterSend {
  id: string;
  newsletter_id: string;
  owner_id: string;
  email: string;
  status: NewsletterSendStatus;
  error_message: string | null;
  sent_at: string;
}
