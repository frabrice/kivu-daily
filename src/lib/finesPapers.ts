import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { shrink } from './carCards';
import { Access } from '../os/access';
import { Had } from './fineRules';

// The daily fines check, and the papers of cars and drivers (migration
// 20270103100000). Everything is written by functions of the database.

export type CheckResult = 'none' | 'same' | 'changed' | 'cant';
export interface FineCar {
  id: string; plate: string; name: string; color: string | null; company: string | null; yellow: boolean; tax: string | null; drivers: Had[];
  check: { result: CheckResult; reason: string | null; new: number; cleared: number; at: string } | null; last: string | null;
}
export interface BoardFine {
  id: string; car: string; date: string; time: string | null; amount: number; reason: string | null; driver: string | null; drove: string | null;
  company: boolean; unknown: boolean; confirmed: boolean; cleared: string | null; paid_by: 'driver' | 'company' | null; left: number;
}
export interface FineDay { day: string; answered: number; cant: number; new: number; cleared: number; sent_at: string | null; busy: boolean; shift: boolean }
export interface FineBoard {
  today: string; can_write: boolean; can_settle: boolean; sent_at: string | null; cars: FineCar[];
  people: { id: string; name: string; car: string | null; left: boolean }[]; fines: BoardFine[]; days: FineDay[];
}

export type PaperKind = 'vehicle_yellow_card' | 'vehicle_insurance' | 'vehicle_control' | 'vehicle_rura_license';
export const PAPER_KINDS: PaperKind[] = ['vehicle_yellow_card', 'vehicle_insurance', 'vehicle_control', 'vehicle_rura_license'];
export const PAPER: Record<PaperKind, string> = { vehicle_yellow_card: 'Yellow card', vehicle_insurance: 'Insurance', vehicle_control: 'Contrôle technique', vehicle_rura_license: 'RURA authorisation' };
export interface CarDoc { id: string; date: string; ends: string | null; path: string; file: string; by: string | null; at: string }
export interface PaperCell { needed: boolean; why: string | null; known: string | null; docs: CarDoc[] }
export interface PaperCar { id: string; plate: string; name: string; year: number | null; tax: string | null; cells: Record<PaperKind, PaperCell> }
export type DriverPaperKind = 'driver_contract' | 'driver_termination_letter';
export const DRIVER_PAPER: Record<DriverPaperKind, string> = { driver_contract: 'Contract', driver_termination_letter: 'Termination letter' };
export interface DriverDoc {
  id: string; kind: DriverPaperKind; date: string; effective: string | null; period: string | null; path: string; file: string; by: string | null; mine: boolean; at: string;
  state: 'waiting' | 'confirmed' | 'returned' | null; checked_by: string | null; note: string | null;
}
export interface PaperDriver { id: string; name: string; car: string | null; left: boolean; start: string | null; ended: string | null; needs: DriverPaperKind | null; have: boolean; docs: DriverDoc[] }
export interface PaperBoard { today: string; can_check: boolean; cars: PaperCar[]; drivers: PaperDriver[] }
export interface FinesLine {
  cars: number; answered: number; new: number; cleared: number; sent: boolean; open: number; open_total: number; unknown: number; unsettled: number;
  on_file: number; needed: number; ending: number; to_confirm: number; returned: number;
}

/** Who opens the fines page: whoever checks, the head of the Call Center, and whoever works with the cars. */
export const seesFines = (a: Access) => a.in('fleet', 'finance', 'it') || ['fines_tracker', 'car_recovery', 'route_call_center'].some((k) => a.duties.has(k));
/** Who opens the papers of cars and drivers. Not the staff's contracts, and not the owners' agreements. */
export const seesPapers = (a: Access) => a.in('fleet', 'it') || a.duties.has('fines_tracker') || a.duties.has('car_recovery');

async function call<T>(fn: string): Promise<T> { const { data, error } = await supabase.rpc(fn); if (error) throw error; return data as T; }
export const useFineBoard = () => useQuery({ queryKey: ['fine-board'], refetchInterval: 2 * 60_000, queryFn: () => call<FineBoard>('fine_board') });
export const usePaperBoard = () => useQuery({ queryKey: ['paper-board'], refetchInterval: 5 * 60_000, queryFn: () => call<PaperBoard>('paper_board') });
export const useFinesLine = (enabled = true) => useQuery({ queryKey: ['fines-papers-line'], enabled, refetchInterval: 2 * 60_000, queryFn: () => call<FinesLine>('fines_papers_line') });

export function useRefreshFines() {
  const qc = useQueryClient();
  return () => Promise.all(['fine-board', 'paper-board', 'fines-papers-line', 'fine-alerts-open', 'recovery-week', 'car-care', 'cc-scores'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
}

/** Saves the photo (made smaller) or the PDF in the private folder of that car or driver. */
export async function uploadPaper(kind: PaperKind | DriverPaperKind, subject: string, file: File): Promise<string> {
  const pdf = file.type === 'application/pdf';
  if (!pdf && !file.type.startsWith('image/')) throw new Error('Choose a photo or a PDF.');
  if (pdf && file.size > 10 * 1024 * 1024) throw new Error('This PDF is too big (10 MB at most).');
  const body = pdf ? file : await shrink(file).catch(() => { throw new Error('This photo could not be read. Take it again, or choose a JPEG.'); });
  const path = `${kind}/${subject}/${crypto.randomUUID()}.${pdf ? 'pdf' : 'jpg'}`;
  const { error } = await supabase.storage.from('legal-docs').upload(path, body, { contentType: pdf ? 'application/pdf' : 'image/jpeg', upsert: false });
  if (error) throw new Error('The paper was not saved. Check the connection and try again.');
  return path;
}
export async function openPaper(path: string) {
  const tab = window.open('', '_blank'); // opened by the tap itself, so the browser does not block it
  const { data, error } = await supabase.storage.from('legal-docs').createSignedUrl(path, 300);
  if (error || !data?.signedUrl) { tab?.close(); window.alert('The paper could not be opened. Try again.'); return; }
  if (tab) tab.location.href = data.signedUrl; else window.location.href = data.signedUrl;
}
