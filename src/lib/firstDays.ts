import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { kigaliToday } from './kigali';

// A new person's first two weeks (migration 20261230091000). The database
// starts them, ticks a step only when it sees the work, and says who is told.
export type StepKey = 'tour' | 'details' | 'on_time' | 'calls' | 'handover' | 'meeting' | 'promise' | 'whole_shift' | 'score' | 'one_on_one';
export interface FirstStep { key: StepKey; pos: number; owner: 'them' | 'head' | 'md'; due: string; done_at: string | null; late_level: number }
export interface NewPerson {
  profile_id: string; started_on: string | null; until: string | null; tour_step: number; tour_done_at: string | null; tour_tries: number; score_seen_at: string | null;
  decision: 'ready' | 'more_time' | 'stopped' | null; decision_note: string | null; decided_on: string | null; closed_at: string | null; created_at: string; steps: FirstStep[];
}
export const STEP: Record<StepKey, { title: string; stuck: string; to: string }> = {
  tour: { title: 'Finish the tour with Mr. Kivu', stuck: 'the tour', to: '/' },
  details: { title: 'Fill in and send my details', stuck: 'their details', to: '/me/employment' },
  on_time: { title: 'Start a shift on time', stuck: 'starting on time', to: '/call-center/rota' },
  calls: { title: 'Save every call of one shift', stuck: 'saving calls', to: '/call-center/cases' },
  handover: { title: 'Write a handover', stuck: 'handovers', to: '/call-center' },
  meeting: { title: 'Have the first meeting', stuck: 'their first meeting', to: '/call-center/meetings' },
  promise: { title: 'Keep the first promise', stuck: 'their first promise', to: '/call-center/meetings' },
  whole_shift: { title: 'Do one whole shift right, in week two', stuck: 'a whole shift done right', to: '/call-center/rota' },
  score: { title: 'Look at my own score', stuck: 'looking at their score', to: '/call-center/results' },
  one_on_one: { title: 'Private one-on-one with Administration', stuck: 'the one-on-one', to: '/call-center/meetings' },
};
const FIELDS = 'profile_id, started_on, until, tour_step, tour_done_at, tour_tries, score_seen_at, decision, decision_note, decided_on, closed_at, created_at, steps:new_staff_steps(key, pos, owner, due, done_at, late_level)';
const sorted = (p: NewPerson): NewPerson => ({ ...p, steps: [...(p.steps ?? [])].sort((a, b) => a.pos - b.pos) });

/** Only my own row; null when I am not new. */
export function useMyFirstDays(id: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['my-first-days', id], enabled: enabled && !!id, refetchInterval: 60_000, retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.from('new_staff').select(FIELDS).eq('profile_id', id!).maybeSingle();
      if (error) throw error;
      return data ? sorted(data as unknown as NewPerson) : null;
    },
  });
}
/** Everyone still in their first weeks (their head and Administration only). */
export function useNewPeople(enabled: boolean) {
  return useQuery({
    queryKey: ['new-people'], enabled, refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('new_staff').select(FIELDS).is('closed_at', null).order('created_at');
      if (error) throw error;
      return ((data ?? []) as unknown as NewPerson[]).map(sorted);
    },
  });
}
export const dayNumber = (p: NewPerson, today = kigaliToday()) => (p.started_on ? Math.round((Date.parse(today) - Date.parse(p.started_on)) / 86400_000) + 1 : 0);
export const lateSteps = (p: NewPerson, today = kigaliToday()) => p.steps.filter((s) => !s.done_at && s.due < today);
/** "Day 4, 6 of 10 done, stuck on handovers" */
export function firstDaysLine(p: NewPerson, today = kigaliToday()) {
  if (!p.started_on) return 'Has not signed in yet';
  const late = lateSteps(p, today)[0];
  return `Day ${dayNumber(p, today)}, ${p.steps.filter((s) => s.done_at).length} of ${p.steps.length} done${late ? `, stuck on ${STEP[late.key].stuck}` : ''}`;
}
