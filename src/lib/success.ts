import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { Access } from '../os/access';
import { errorText } from './checkIns';
import { Step, StepFacts, WeekRow } from './successRules';

// Driver success (migration 20270107090000). Everything is written by functions.

export type TalkStep = Exclude<Step, 'pay'> | 'new' | 'rule';
export type TalkReason = 'phone' | 'payment' | 'garage' | 'sick' | 'day_off' | 'accident' | 'left' | 'no_app' | 'not_heard' | 'far' | 'price' | 'client' | 'few_trips' | 'other';
export const TALK_REASON: Record<TalkReason, string> = {
  phone: 'Phone or app problem', not_heard: 'Does not hear the offers', far: 'Waits far from clients', price: 'The price', client: 'Problem with a client', few_trips: 'Too few trips', no_app: 'Does not want to work with the app',
  payment: 'Payment', garage: 'Car in the garage', sick: 'Sick', day_off: 'Day off', accident: 'Accident', left: 'Not our driver any more', other: 'Another reason',
};
export interface DayRow { day: string; online: number; excused: string | null; may: boolean | null; offered: number; accepted: number; trips: number; lost: number; fares: number; target: number | null }
export interface BoardDriver {
  id: string; name: string; phone: string | null; plate: string; started: string | null; kept_off: boolean; on_now: boolean; in_app: boolean; step: Step | null; facts: StepFacts | null; fines: number; rule_told: boolean; days: DayRow[];
  talk: { at: string; step: TalkStep; result: string; reason: TalkReason | null; agreed: string | null; check_on: string | null; kept: boolean | null; by: string | null } | null; pays_on: string | null;
}
export interface Item { kind: 'driver' | 'new' | 'applicant' | 'device'; ref: string; step: string | null; facts: StepFacts; tries: number; done_at: string | null }
export interface Problem { id: string; driver: string; phone: string | null; plate: string | null; reason: TalkReason; note: string | null; state: 'open' | 'date' | 'solved' | 'no'; source: 'person' | 'repeat'; answer: string | null; due: string; at: string; answered_at: string | null; who: string | null; mine: boolean }
export interface Applicant { id: string; name: string; phone: string; at: string; years: number | null; district: string | null; apps: string | null; licence_ends: string | null; status: string; verdict: 'good' | 'no' | null; why: string | null; can_start: string | null; wish: string | null; tries: number }
export interface Device { id: string; name: string; phone: string | null; plate: string | null; status: 'agreed' | 'contacted' | 'paid'; device: boolean; branding: boolean; price: number; date: string | null; at: string }
export type LossReason = 'too_far' | 'more_money' | 'client_changed' | 'client_absent' | 'car_problem' | 'no_answer' | 'other';
export const LOSS_REASON: Record<LossReason, string> = {
  too_far: 'The driver was too far', more_money: 'The driver asked for more money', client_changed: 'The client changed their mind', client_absent: 'The client did not come', car_problem: 'Problem with the car', no_answer: 'Nobody answers', other: 'Another reason',
};
export interface SuccessBoard {
  today: string; lead: boolean; holder: string | null; works: boolean; rule_from: string | null; score_from: string; items: Item[]; drivers: BoardDriver[]; problems: Problem[]; applicants: Applicant[]; devices: Device[];
  idle: { plate: string; state: string | null; why: string | null; since: string | null }[]; lost: { n: number; open: number; reasons: Partial<Record<LossReason, number>>; drivers: { name: string; n: number }[] }; asked: number;
  score: { key: string; label: string; have: number | null; total: number | null }[];
}
export interface LostTrip { id: number; at: string; yes_at: string; client: string | null; client_phone: string | null; from: string | null; to: string | null; driver: string | null; driver_phone: string | null; plate: string | null; ours: boolean }
export interface SuccessLine {
  mine: number; mine_late: number; lost_open?: number; ready?: number; applicants?: number; idle?: number; left?: number; total?: number; drivers?: number; may?: number; online8?: number; lost?: number; late?: number; to_send?: number;
}

export const seesSuccess = (a: Access) => a.isMd || ['driver_success', 'route_call_center', 'car_recovery'].some((d) => a.duties.has(d as never));
export const answersProblems = (a: Access) => a.isMd || ['route_it', 'car_recovery'].some((d) => a.duties.has(d as never));

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> { const { data, error } = await supabase.rpc(fn, args); if (error) throw error; return data as T; }
export const useSuccessBoard = (enabled = true) => useQuery({ queryKey: ['success-board'], enabled, refetchInterval: 60_000, queryFn: () => call<SuccessBoard>('success_board') });
export const useSuccessLine = (enabled = true) => useQuery({ queryKey: ['success-line'], enabled, refetchInterval: 60_000, queryFn: () => call<SuccessLine>('success_line') });
export const useLostTrips = (enabled = true) => useQuery({ queryKey: ['lost-trips'], enabled, refetchInterval: 60_000, queryFn: () => call<LostTrip[]>('lost_trips') });
export const useMyProblems = () => useQuery({ queryKey: ['driver-problems'], refetchInterval: 60_000, queryFn: () => call<Problem[]>('my_driver_problems') });
export const useSuccessWeek = (week: string, enabled: boolean) => useQuery({ queryKey: ['success-week', week], enabled, queryFn: () => call<{ week: string; busy: number[]; drivers: WeekRow[] }>('success_week', { p_week: week }) });

/** One write: says what went wrong, reads everything again when it worked. */
export function useSuccessAct() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const act = async (key: string, fn: string, args: Record<string, unknown>) => {
    setBusy(key); setError('');
    const { error: e } = await supabase.rpc(fn, args);
    if (e) setError(errorText(e, 'It was not saved. Check the connection and try again.'));
    else await Promise.all(['success-board', 'success-line', 'lost-trips', 'driver-problems', 'success-week', 'cc-scores', 'driver-flags', 'tasks'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
    setBusy('');
    return !e;
  };
  return { busy, error, act };
}
