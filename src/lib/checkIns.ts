import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { kigaliToday } from './kigali';
import { shiftDay } from './fleet';
import { RotaEntry, thisWeek } from './rota';

// Meetings with a form (migration 20261229092000). The numbers come from the
// records; the person responsible explains them. Promises become tasks.

/** The Call Center's meetings, or those of whoever runs the cars and their money. */
export type Team = 'call_center' | 'fleet';
export type CheckInKind = 'daily' | 'agent' | 'weekly' | 'monthly' | 'private';
export interface CheckInNumber { key: string; label: string; have: number; total: number | null; ok: boolean; why?: string; said?: string }
export interface CheckIn {
  id: string; kind: CheckInKind; day: string; lead_id: string; agent_id: string | null; recorder_id: string; status: 'open' | 'done';
  team: Team; numbers: CheckInNumber[]; answers: Record<string, string>; md_note: string | null; started_at: string; finished_at: string | null;
}
export interface PromiseRow {
  id: string; check_in_id: string; owner_id: string; text: string; due: string; task_id: string | null; done_at: string | null;
  task: { completed: boolean; completed_at: string | null } | null;
  check_in?: { team: Team } | null;
}
export interface Ask { id: string; from_id: string; text: string; created_at: string; answer: string | null; answered_at: string | null }

export const KIND: Record<CheckInKind, { title: string; minutes: string; about: string }> = {
  daily: { title: 'Daily meeting', minutes: '10 minutes', about: 'Administration and the Call Center head' },
  agent: { title: 'Weekly meeting with an agent', minutes: '15 to 30 minutes', about: 'Administration, the head and the agent' },
  weekly: { title: 'Weekly review', minutes: '30 minutes', about: 'Administration and the head, every Saturday' },
  monthly: { title: 'Monthly review', minutes: '45 minutes', about: 'Administration and the head' },
  private: { title: 'Private one-on-one', minutes: '30 minutes', about: 'Administration and the agent only' },
};

export interface Question { key: string; label: string; required?: boolean }
const NEEDS: Question = { key: 'needs_md', label: 'What do you need from Administration?' };
export const QUESTIONS: Record<CheckInKind, Question[]> = {
  daily: [
    { key: 'wrong', label: 'What went wrong since we last met, and why?', required: true },
    { key: 'help', label: 'Who needs help today, and with what?', required: true },
    { key: 'stuck', label: 'What is stuck with another team?' }, NEEDS,
  ],
  agent: [
    { key: 'proud', label: 'Which call or work are you proud of this week?', required: true },
    { key: 'hard', label: 'What was hard, and what would have helped?', required: true },
    { key: 'role', label: 'Your extra role: what did you finish, what is left?', required: true },
    { key: 'better', label: 'What will you do better next week?' }, NEEDS,
  ],
  weekly: [
    { key: 'grew', label: 'Who grew this week, and how?', required: true },
    { key: 'struggling', label: 'Who is struggling, and what is your plan for them?', required: true },
    { key: 'clients', label: 'What did clients and drivers complain about most?', required: true },
    { key: 'next', label: 'Is next week’s shift plan strong enough? Where is it weak?' }, NEEDS,
  ],
  monthly: [
    { key: 'changed', label: 'What changed in the Call Center this month?', required: true },
    { key: 'strengths', label: 'What did you do well as a leader?', required: true },
    { key: 'learn', label: 'What do you want to learn next?', required: true },
    { key: 'reward', label: 'Who deserves a thank you or a reward, and why?' }, NEEDS,
  ],
  private: [
    { key: 'feel', label: 'How are you doing, at work and outside?', required: true },
    { key: 'treated', label: 'How are you treated by the team and by your head?' },
    { key: 'grow', label: 'Where do you want to grow?' },
    { key: 'change', label: 'If you could change one thing here, what would it be?' }, NEEDS,
  ],
};

/** The same forms for the cars and their money: other words, other questions. */
const FLEET_KIND: Partial<typeof KIND> = {
  daily: { title: 'Daily meeting', minutes: '10 minutes', about: 'Money, cars and today, at 09:00' },
  weekly: { title: 'Weekly review', minutes: '45 minutes', about: 'Every Saturday, starting with the bank check' },
  private: { title: 'Private one-on-one', minutes: '30 minutes', about: 'Once a month, only the two of you' },
};
const FLEET_QUESTIONS: Partial<typeof QUESTIONS> = {
  daily: [
    { key: 'unpaid', label: 'Who did not pay yesterday, and what did they promise?', required: true },
    { key: 'cars', label: 'Which cars do not work today, and when are they back?', required: true },
    { key: 'owners', label: 'Is any owner’s payment at risk this week?' }, NEEDS,
  ],
  weekly: [
    { key: 'bank', label: 'Does the bank agree with Kivu Daily? If not, what explains it?', required: true },
    { key: 'drivers', label: 'Which drivers will not get better, and what is your plan for each?', required: true },
    { key: 'costs', label: 'Which car costs us more than it brings, and what do we do with it?', required: true },
    { key: 'next', label: 'What will be different next week?' }, NEEDS,
  ],
  private: [
    { key: 'feel', label: 'How are you doing, at work and outside?', required: true },
    { key: 'treated', label: 'How are you treated by the team, drivers and owners?' },
    { key: 'grow', label: 'Where do you want to grow?' },
    { key: 'change', label: 'If you could change one thing here, what would it be?' }, NEEDS,
  ],
};
export const kindOf = (c: { kind: CheckInKind; team: Team }) => (c.team === 'fleet' && FLEET_KIND[c.kind]) || KIND[c.kind];
export const questionsOf = (c: { kind: CheckInKind; team: Team }) => (c.team === 'fleet' && FLEET_QUESTIONS[c.kind]) || QUESTIONS[c.kind];

const FIELDS = 'id, team, kind, day, lead_id, agent_id, recorder_id, status, numbers, answers, md_note, started_at, finished_at';
const fail = <T,>({ data, error }: { data: T | null; error: unknown }): T => { if (error) throw error; return data as T; };

/** Every meeting this person may see, newest first, from a day on. */
export function useCheckIns(from: string, refetchInterval: number | false = 30_000, team: Team = 'call_center') {
  return useQuery({
    queryKey: ['check-ins', from, team], refetchInterval,
    queryFn: async () => (fail(await supabase.from('check_ins').select(FIELDS).eq('team', team).gte('day', from).order('day', { ascending: false }).order('started_at', { ascending: false })) ?? []) as CheckIn[],
  });
}
export function useCheckIn(id: string | null, live: boolean) {
  return useQuery({
    queryKey: ['check-in', id], enabled: !!id, refetchInterval: live ? 4000 : false,
    queryFn: async () => fail(await supabase.from('check_ins').select(FIELDS).eq('id', id!).maybeSingle()) as CheckIn | null,
  });
}
/** Promises of one team's meetings; no team: every one this person may see. */
export function usePromises(from: string, team?: Team) {
  return useQuery({
    queryKey: ['check-in-promises', from], refetchInterval: 60_000,
    queryFn: async () => (fail(await supabase.from('check_in_promises').select('id, check_in_id, owner_id, text, due, task_id, done_at, task:tasks(completed, completed_at), check_in:check_ins(team)').gte('due', from).order('due', { ascending: false })) ?? []) as unknown as PromiseRow[],
    select: (rows: PromiseRow[]) => (team ? rows.filter((p) => (p.check_in?.team ?? 'call_center') === team) : rows),
  });
}
export function useAsks() {
  return useQuery({
    queryKey: ['md-asks'], refetchInterval: 60_000,
    queryFn: async () => (fail(await supabase.from('md_asks').select('id, from_id, text, created_at, answer, answered_at').order('created_at', { ascending: false }).limit(60)) ?? []) as Ask[],
  });
}

export type PromiseState = 'kept' | 'late' | 'broken' | 'open';
export function promiseState(p: PromiseRow, today = kigaliToday()): PromiseState {
  const at = p.task_id ? (p.task?.completed ? p.task.completed_at : null) : p.done_at;
  if (at) return new Date(Date.parse(at) + 2 * 3600_000).toISOString().slice(0, 10) <= p.due ? 'kept' : 'late';
  return p.due < today ? 'broken' : 'open';
}
export const PROMISE_LABEL: Record<PromiseState, string> = { kept: 'Kept', late: 'Done late', broken: 'Not done', open: 'Open' };

/** The two shifts meet at 15:00, so whoever works the morning or the afternoon is there. */
const atThree = (rota: RotaEntry[], day: string) => new Set(rota.filter((e) => e.day === day && e.slot !== 'night').map((e) => e.agent_id));
/**
 * Whose turn it is today: someone at work at 15:00 whom Administration has not
 * met this week, first the one with the fewest days left, then the one met longest ago.
 */
export function turnToday(agents: string[], rota: RotaEntry[], checkIns: CheckIn[], day = kigaliToday(), week = thisWeek()): string | null {
  const met = (id: string) => checkIns.find((c) => c.kind === 'agent' && c.agent_id === id && c.status === 'done')?.day ?? '';
  const waiting = agents.filter((id) => met(id) < week);
  const here = atThree(rota, day);
  const left = (id: string) => Array.from({ length: 7 }, (_, i) => shiftDay(week, i)).filter((d) => d > day && atThree(rota, d).has(id)).length;
  return waiting.filter((id) => here.has(id)).sort((a, b) => left(a) - left(b) || met(a).localeCompare(met(b)))[0] ?? null;
}
/** Who has waited longest for a private one-on-one: none in the last 28 days. */
export function privateDue(agents: string[], checkIns: CheckIn[], day = kigaliToday()): string[] {
  const last = (id: string) => checkIns.find((c) => c.kind === 'private' && c.agent_id === id)?.day ?? '';
  return agents.filter((id) => last(id) < shiftDay(day, -28)).sort((a, b) => last(a).localeCompare(last(b)));
}

export interface ScoreLine { key: string; label: string; area: 'team' | 'duties' | 'promises'; max: number; have: number; total: number | null; ok: boolean; points: number | null }
export interface WeekScore { week: string; score: number | null; learning: boolean; lines: ScoreLine[] }
export const AREA: Record<ScoreLine['area'], string> = { team: 'Team results', duties: 'Duties as head', promises: 'Promises kept' };
export const FLEET_AREA: Record<ScoreLine['area'], string> = { team: 'Results', duties: 'Duties', promises: 'Promises kept' };
export function useFleetScores(weeks = 4, enabled = true) {
  return useQuery({
    queryKey: ['fleet-scores', weeks], enabled, staleTime: 60_000, refetchInterval: 5 * 60_000,
    queryFn: async () => fail(await supabase.rpc('fleet_scores', { p_weeks: weeks })) as WeekScore[],
  });
}
export const num = (n: number) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 1 });
export function useScores(agent: string | null, weeks = 4, enabled = true) {
  return useQuery({
    queryKey: ['cc-scores', agent, weeks], enabled, staleTime: 60_000, refetchInterval: 5 * 60_000,
    queryFn: async () => fail(await supabase.rpc('cc_scores', { p_agent: agent, p_weeks: weeks })) as WeekScore[],
  });
}
/** A label in the middle of a sentence: only the first letter changes, names keep theirs. */
export const inSentence = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
export const scoreTone = (n: number | null): 'success' | 'attention' | 'danger' | 'neutral' => (n === null ? 'neutral' : n >= 80 ? 'success' : n >= 60 ? 'attention' : 'danger');
export const errorText = (e: unknown, other: string) => (e as { message?: string })?.message || other;
