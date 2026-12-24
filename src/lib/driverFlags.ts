import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

// Half of a driver's daily deposit must come from trips in the app (MD, 24 Dec
// 2026). Agent asks, driver success helps, the head checks, Placide decides.
export type FlagStep = 'help' | 'check' | 'placide' | 'approve' | 'closed';
export type FlagKind = 'app_money' | 'complaint' | 'accident' | 'not_found' | 'other';
export const FLAG_KIND: Record<FlagKind, string> = { app_money: 'Too little money through the app', complaint: 'Client complaint or behaviour', accident: 'Accident or danger', not_found: 'Driver or car cannot be found', other: 'Another reason' };
export const FLAG_STEP: Record<FlagStep, string> = { help: 'Driver success helps', check: 'The head checks', placide: 'Placide decides', approve: 'Administration says yes or no', closed: 'Closed' };
export const FLAG_ACTION: Record<string, string> = {
  opened: 'Flagged', plan: 'Agreed a plan with the driver', to_check: 'Sent to the head', plan_ended: 'The plan’s date passed', improved: 'It got better, closed', more_time: 'Gave more time',
  to_placide: 'Sent to Placide', continue: 'The driver continues, closed', warning: 'Last warning, closed', car_taken: 'The car was taken, closed', ask_md: 'Asked to take the car', approved: 'Administration said yes', refused: 'Administration said no',
};
export const ASK_REASON = { few_trips: 'Few trips were sent', not_online: 'Was not online', outside_app: 'Worked outside the app', car_problem: 'Problem with the car', sick: 'Sick or resting', no_answer: 'Did not answer', other: 'Another reason' } as const;
export type AskReason = keyof typeof ASK_REASON;

export interface AppDay {
  driver_id: string; full_name: string; phone: string | null; plate: string | null; day: string; target: number; fares: number; trips: number; offered: number; accepted: number;
  excused: string | null; call_reason: AskReason | null; call_note: string | null; called_by: string | null;
}
export interface Flag {
  id: string; driver_id: string; kind: FlagKind; step: FlagStep; outcome: string | null; plan_until: string | null; created_at: string; moved_at: string; closed_at: string | null;
  driver: { full_name: string; phone: string | null } | null; vehicle: { plate_number: string } | null;
  log: { id: string; action: string; note: string | null; by_id: string | null; at: string }[];
}
export const under = (d: AppDay) => !d.excused && Number(d.fares) < Number(d.target);

export function useAppDays(from: string, to: string, enabled = true) {
  return useQuery({
    queryKey: ['driver-app-days', from, to], enabled, refetchInterval: 5 * 60_000,
    queryFn: async () => { const { data, error } = await supabase.rpc('driver_app_days', { p_from: from, p_to: to }); if (error) throw error; return (data ?? []) as AppDay[]; },
  });
}
export function useFlags(enabled = true) {
  return useQuery({
    queryKey: ['driver-flags'], enabled, refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('driver_flags').select('id, driver_id, kind, step, outcome, plan_until, created_at, moved_at, closed_at, driver:drivers(full_name, phone), vehicle:vehicles(plate_number), log:driver_flag_log(id, action, note, by_id, at)').order('moved_at', { ascending: false }).limit(200);
      if (error) throw error;
      return (data ?? []) as unknown as Flag[];
    },
  });
}
export function useCcSettings() {
  return useQuery({ queryKey: ['cc-settings'], staleTime: 5 * 60_000, queryFn: async () => { const { data, error } = await supabase.from('cc_settings').select('app_money_from, app_money_percent, score_from').maybeSingle(); if (error) throw error; return data as { app_money_from: string | null; app_money_percent: number; score_from: string } | null; } });
}
