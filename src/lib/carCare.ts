import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { shiftDay } from './fleet';
import { kigaliToday } from './kigali';
import { sundayOf } from './recovery';
import { shareOfToday } from './fleetRules';

// Handovers, weekly checks, repairs and papers of our cars (migration 20270102091000).
export const CHECK_LINES = [['tyres', 'Tyres'], ['brakes', 'Brakes'], ['lights', 'Lights'], ['battery', 'Battery'], ['clean', 'Clean'], ['body', 'Body and paint'], ['dashcam', 'Dashcam'], ['phone', 'Phone and GPS'], ['papers', 'Papers inside']] as const;
export const HANDOVER_PAPERS = [['insurance', 'Insurance'], ['yellow_card', 'Yellow card'], ['inspection', 'Inspection'], ['rura', 'RURA licence'], ['autorisation', 'Authorisation']] as const;
export type CheckAnswer = 'ok' | 'problem' | 'none';
export interface CarCheck { id: string; vehicle_id: string; day: string; items: Record<string, CheckAnswer>; km: number | null; note: string | null; photos: string[]; created_at: string }
export interface Handover { id: string; vehicle_id: string; driver_id: string | null; kind: 'given' | 'taken'; km: number; battery: number | null; damage: string | null; papers: string[]; photos: string[]; driver_agrees: boolean; driver_note: string | null; day: string; created_at: string }
export interface Repair { id: string; vehicle_id: string; supplier_id: string | null; what: string; stopped: boolean; in_on: string; due_on: string; first_due_on: string; moved_reason: string | null; out_on: string | null; result: string | null }
export interface Paper { vehicle_id: string; plate: string; kind: 'insurance' | 'rura' | 'control'; ends_on: string | null; source: 'file' | 'app' | null }
export interface CarDriverChange { vehicle_id: string; driver_id: string; from_date: string }

export function useCarCare(enabled = true) {
  const today = kigaliToday();
  return useQuery({
    queryKey: ['car-care', today], enabled, refetchInterval: 5 * 60_000,
    queryFn: async () => {
      const [checks, handovers, repairs, papers, changes] = await Promise.all([
        supabase.from('car_checks').select('*').gte('day', shiftDay(today, -35)).order('day', { ascending: false }),
        supabase.from('car_handovers').select('*').gte('day', shiftDay(today, -120)).order('created_at', { ascending: false }),
        supabase.from('car_repairs').select('*').order('in_on', { ascending: false }).limit(300),
        supabase.rpc('car_papers'),
        supabase.from('driver_car_assignments').select('vehicle_id, driver_id, from_date').gte('from_date', shiftDay(today, -7)),
      ]);
      const bad = checks.error ?? handovers.error ?? repairs.error ?? papers.error ?? changes.error;
      if (bad) throw bad;
      return { checks: (checks.data ?? []) as CarCheck[], handovers: (handovers.data ?? []) as Handover[], repairs: (repairs.data ?? []) as Repair[], papers: (papers.data ?? []) as Paper[], changes: (changes.data ?? []) as CarDriverChange[] };
    },
  });
}
export type CarCare = NonNullable<ReturnType<typeof useCarCare>['data']>;

/** The cars still to check this week, those waiting longest first. */
export function toCheck<T extends { id: string; plate: string }>(cars: T[], checks: CarCheck[], today = kigaliToday()): T[] {
  const week = sundayOf(today);
  const last = (id: string) => checks.find((c) => c.vehicle_id === id)?.day ?? '';
  return cars.filter((c) => last(c.id) < week).sort((a, b) => last(a.id).localeCompare(last(b.id)) || a.plate.localeCompare(b.plate));
}
export const checksToday = (leftToCheck: number, doneToday: number, today = kigaliToday()) => shareOfToday(leftToCheck, doneToday, today);
export const daysTo = (d: string, today = kigaliToday()) => Math.round((Date.parse(`${d}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 864e5);
export const paperName = { insurance: 'Insurance', rura: 'RURA licence', control: 'Contrôle technique' } as const;
/** Ended, or ending within 30 days. */
export const papersSoon = (papers: Paper[], today = kigaliToday()) => papers.filter((p) => p.ends_on && daysTo(p.ends_on, today) <= 30).sort((a, b) => a.ends_on!.localeCompare(b.ends_on!));
/** A driver got a car, and there is no form of the handover. */
export const missingForms = (c: CarCare) => c.changes.filter((x) => !c.handovers.some((h) => h.vehicle_id === x.vehicle_id && h.driver_id === x.driver_id && h.day >= shiftDay(x.from_date, -1) && h.day <= shiftDay(x.from_date, 1)));
