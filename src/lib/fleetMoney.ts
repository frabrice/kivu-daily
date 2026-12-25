import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { shrink } from './carCards';
import { kigaliToday, kFormat } from './kigali';
import { shiftDay } from './fleet';
import { sundayOf } from './recovery';
import { Access } from '../os/access';
import { dayOfOwner } from './fleetRules';

// Placide's money (migration 20270102090000): suppliers, expenses, owner
// payments, old debts and the bank check. Everything is written by functions.

export type ServiceKey = 'garage' | 'parts' | 'tyres' | 'battery' | 'towing' | 'painting' | 'body' | 'branding' | 'washing' | 'gps' | 'dashcam' | 'phone' | 'sim' | 'uniforms'
  | 'insurance' | 'inspection' | 'rura' | 'charging' | 'transport' | 'airtime' | 'office' | 'other';
export const SERVICE_GROUPS: { label: string; items: [ServiceKey, string][] }[] = [
  { label: 'Repairs', items: [['garage', 'Garage'], ['parts', 'Spare parts'], ['tyres', 'Tyres'], ['battery', 'Battery'], ['towing', 'Towing']] },
  { label: 'Look', items: [['painting', 'Painting'], ['body', 'Body work'], ['branding', 'Branding'], ['washing', 'Washing']] },
  { label: 'Equipment', items: [['gps', 'GPS'], ['dashcam', 'Dashcam'], ['phone', 'Phone'], ['sim', 'SIM card'], ['uniforms', 'Uniforms']] },
  { label: 'Papers', items: [['insurance', 'Insurance'], ['inspection', 'Inspection'], ['rura', 'RURA']] },
  { label: 'Every day', items: [['charging', 'Charging'], ['transport', 'Transport'], ['airtime', 'Airtime'], ['office', 'Office supplies'], ['other', 'Something else']] },
];
export const SERVICE = Object.fromEntries(SERVICE_GROUPS.flatMap((g) => g.items)) as Record<ServiceKey, string>;
/** Small daily costs may be paid to someone who is not a saved supplier. */
export const NO_SUPPLIER_NEEDED: ServiceKey[] = ['charging', 'transport', 'airtime', 'office', 'washing', 'other'];
/** Already counted when a new car paid its onboarding fee. */
export const IN_ONBOARDING: ServiceKey[] = ['branding', 'uniforms', 'phone', 'gps', 'dashcam'];

export interface Supplier {
  id: string; name: string; phone: string | null; services: ServiceKey[]; pay_method: 'momo' | 'bank' | 'cash' | null; pay_number: string | null; pay_name: string | null; note: string | null;
  status: 'waiting' | 'approved' | 'stopped'; new_pay: { method: string | null; number: string | null; name: string | null } | null; created_at: string;
}
export type Bears = 'kivu' | 'owner' | 'driver';
export const BEARS: Record<Bears, string> = { kivu: 'Kivu Ride', owner: 'The car’s owner', driver: 'The driver' };
export type ExpenseStatus = 'waiting' | 'approved' | 'paid' | 'refused' | 'cancelled';
export interface Expense {
  id: string; service: ServiceKey; supplier_id: string | null; paid_to: string | null; vehicle_id: string | null; what: string | null; amount: number; spent_on: string; account_id: string | null;
  bears: Bears; driver_id: string | null; owner_left: number; receipt_path: string | null; receipt_at: string | null; status: ExpenseStatus; decision_note: string | null; decided_at: string | null;
  repair_id: string | null; created_by: string | null; created_at: string;
}
export interface OwnerItem {
  id: string; status: 'sent' | 'approved' | 'claimed' | 'paid'; amount: number; deduct: number; pay_on: string | null; first_pay_on: string | null; moved_reason: string | null; pay_to: string | null;
  proof_path: string | null; paid_on: string | null; note: string | null; sent_at: string; decided_at: string | null;
}
export interface OwnerPay {
  tx: string; due: string; amount: number; tx_status: string; plate: string; vehicle_id: string; owner_id: string | null; owner: string | null; phone: string | null; pay_day: string | null; pay_to: string;
  item: OwnerItem | null; owner_costs: number;
}
export interface OldDebt {
  driver_id: string; full_name: string; phone: string | null; plate: string | null; last_week: string; owes: number; paid_since: number; cancelled: number;
  promised_at: string | null; promised_amount: number | null; last_call: string | null; followed: boolean;
}
export interface PayAccount { id: string; key: string; name: string; bank_name: string | null }

/** Who works with this money: Administration, Finance, and whoever takes cars back. */
export const fleetMoney = (a: Access) => a.in('finance') || a.duties.has('car_recovery');
export const moneyYes = (a: Access) => a.isMd || a.duties.has('money_approver');

const get = async <T,>(q: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> => { const { data, error } = await q; if (error) throw error; return (data ?? []) as T; };

export const useSuppliers = (enabled = true) => useQuery({ queryKey: ['suppliers'], enabled, queryFn: () => get<Supplier[]>(supabase.from('suppliers').select('*').order('name')) });
/** Expenses from a day on, and every one still open whatever its day. */
export const useExpenses = (from: string, enabled = true) => useQuery({
  queryKey: ['expenses', from], enabled, refetchInterval: 2 * 60_000,
  queryFn: async () => (await get<Expense[]>(supabase.from('expenses').select('*').or(`spent_on.gte.${from},status.in.(waiting,approved)`).order('spent_on', { ascending: false }).order('created_at', { ascending: false })))
    .map((e) => ({ ...e, amount: Number(e.amount), owner_left: Number(e.owner_left) })),
});
export const useOwnerPays = (from: string | null = null, enabled = true) => useQuery({
  queryKey: ['owner-pays', from], enabled, refetchInterval: 2 * 60_000,
  queryFn: async () => (await get<OwnerPay[]>(supabase.rpc('owner_pay_board', { p_from: from }))).map((o) => ({ ...o, amount: Number(o.amount), owner_costs: Number(o.owner_costs) })),
});
export const useOldDebts = (enabled = true) => useQuery({
  queryKey: ['old-debts'], enabled, refetchInterval: 5 * 60_000,
  queryFn: async () => (await get<OldDebt[]>(supabase.rpc('old_debts'))).map((d) => ({ ...d, owes: Number(d.owes) })),
});
export const usePayAccounts = () => useQuery({ queryKey: ['pay-accounts'], staleTime: 10 * 60_000, queryFn: () => get<PayAccount[]>(supabase.rpc('pay_accounts')) });
export const useFleetSettings = () => useQuery({
  queryKey: ['fleet-settings'], staleTime: 5 * 60_000,
  queryFn: async () => (await get<{ expense_limit: number; score_from: string }[]>(supabase.from('fleet_settings').select('expense_limit, score_from')))[0] ?? null,
});
export interface CarRow { id: string; plate_number: string; owner_id: string | null }
export interface DriverRow { id: string; full_name: string; phone: string | null; vehicle_id: string | null; contract_status: string }
export const useCarsAndDrivers = (enabled = true) => useQuery({
  queryKey: ['cars-and-drivers'], enabled, staleTime: 60_000,
  queryFn: async () => {
    const [cars, drivers] = await Promise.all([
      get<CarRow[]>(supabase.from('vehicles').select('id, plate_number, owner_id').order('plate_number')),
      get<DriverRow[]>(supabase.from('drivers').select('id, full_name, phone, vehicle_id, contract_status').order('full_name')),
    ]);
    return { cars, drivers };
  },
});

/** After any change of money: every page that counts it looks again. */
export function useRefreshMoney() {
  const qc = useQueryClient();
  return () => Promise.all(['suppliers', 'expenses', 'expense-log', 'owner-pays', 'old-debts', 'fleet-scores', 'bank-board', 'car-care', 'car-money', 'recovery-week'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
}

const PROOFS = 'fleet-proofs';
/** Saves a photo (made smaller) or a PDF in the private folder, and gives back where it is. */
export async function uploadProof(folder: 'receipts' | 'owners' | 'handovers' | 'checks', file: File): Promise<string> {
  const pdf = file.type === 'application/pdf';
  if (!pdf && !file.type.startsWith('image/')) throw new Error('Choose a photo or a PDF.');
  if (pdf && file.size > 10 * 1024 * 1024) throw new Error('This PDF is too big (10 MB at most).');
  const body = pdf ? file : await shrink(file).catch(() => { throw new Error('This photo could not be read. Take it again, or choose a JPEG.'); });
  const path = `${folder}/${kigaliToday()}/${crypto.randomUUID()}.${pdf ? 'pdf' : 'jpg'}`;
  const { error } = await supabase.storage.from(PROOFS).upload(path, body, { contentType: pdf ? 'application/pdf' : 'image/jpeg', upsert: false });
  if (error) throw new Error('The photo was not saved. Check the connection and try again.');
  return path;
}
export async function openProof(path: string) {
  const tab = window.open('', '_blank'); // opened by the tap itself, so the browser does not block it
  const { data, error } = await supabase.storage.from(PROOFS).createSignedUrl(path, 300);
  if (error || !data?.signedUrl) { tab?.close(); window.alert('The file could not be opened. Try again.'); return; }
  if (tab) tab.location.href = data.signedUrl; else window.location.href = data.signedUrl;
}

/** The owner's own day, on or after the day the payment is due; never before today. */
export const ownerDay = (due: string, payDay: string | null, today = kigaliToday()) => dayOfOwner(due, payDay, today);
export const dayText = (d: string) => kFormat(`${d}T12:00:00Z`, 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
export const left = (o: OwnerPay) => (o.item ? Number(o.item.amount) - Number(o.item.deduct) : Math.max(0, o.amount - o.owner_costs));

/** What owners need this week, what came in, and the part that is still old. */
export function ownersOf(list: OwnerPay[], today = kigaliToday()) {
  const from = sundayOf(today), to = shiftDay(from, 6);
  const open = list.filter((o) => ['pending', 'checked'].includes(o.tx_status));
  return {
    old: open.filter((o) => o.due < from && !o.item),                 // before this week, never marked
    prepare: open.filter((o) => o.due >= from && o.due <= to && !o.item),
    waiting: open.filter((o) => o.item?.status === 'sent' || o.item?.status === 'claimed'),
    toPay: open.filter((o) => o.item?.status === 'approved').sort((a, b) => (a.item!.pay_on ?? '').localeCompare(b.item!.pay_on ?? '')),
    paid: list.filter((o) => o.item?.status === 'paid' && (o.item.paid_on ?? '') >= from),
    needed: open.filter((o) => (o.due >= from && o.due <= to && !o.item) || o.item?.status === 'sent' || (o.item?.status === 'approved' && (o.item.pay_on ?? '') <= to)).reduce((s, o) => s + left(o), 0),
  };
}

/** The last price paid for this service to this supplier, and whether a new one is far above it. */
export function priceHint(expenses: Expense[], supplier: string, service: string, amount: number): { last: Expense | null; high: boolean } {
  const last = expenses.filter((e) => e.supplier_id === supplier && e.service === service && e.status === 'paid').sort((a, b) => b.spent_on.localeCompare(a.spent_on))[0] ?? null;
  return { last, high: !!last && amount > last.amount * 1.3 };
}
export const noReceipt = (e: Expense, today = kigaliToday()) => e.status === 'paid' && !e.receipt_path && e.spent_on < today;
