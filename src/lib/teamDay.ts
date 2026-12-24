import { supabase } from './supabase';

// Everyone's tasks for a day, for the people the caller may see: team_day()
// (migration 20261101190000). Used by Team today and the heads' homes.

export interface DayTask {
  id: string; user_id: string; title: string; completed: boolean; completed_at: string | null; due_time: string | null; priority: string | null;
  smart_key: string | null; smart_total: number | null; smart_done: number | null; recurring: boolean; assigned_by: string | null;
  review_status: string | null; carried: boolean; auto_completed: boolean | null; created_at: string; meeting: boolean;
}
export interface TeamDay {
  scope: 'all' | string[];
  people: { id: string; full_name: string; responsibility_label: string | null; dept: string | null; dept_name: string | null }[];
  tasks: DayTask[];
  shifts: { agent_id: string; started_at: string; ended_at: string | null; status: string; slot: string }[];
  working_on: { profile_id: string; issue_id: number; title: string; at: string }[];
  last_seen: { actor_id: string; at: string }[];
}

export async function fetchTeamDay(day: string): Promise<TeamDay> {
  const { data, error } = await supabase.rpc('team_day', { p_day: day });
  if (error) throw error;
  return data as TeamDay;
}

// A list task (e.g. "Call 7 drivers") counts each of its items.
export const units = (t: DayTask) => (t.smart_total && t.smart_total > 0 ? t.smart_total : 1);
export const doneUnits = (t: DayTask) => (t.completed ? units(t) : Math.min(units(t), t.smart_total ? t.smart_done ?? 0 : 0));
export const progress = (tasks: DayTask[]) => ({ total: tasks.reduce((s, t) => s + units(t), 0), done: tasks.reduce((s, t) => s + doneUnits(t), 0) });
// Late: still open after its due time (any open task of a past day).
export function isLate(t: DayTask, day: string, today: string, nowHm: string) {
  if (t.completed) return false;
  if (day < today) return true;
  return day === today && !!t.due_time && t.due_time.slice(0, 5) < nowHm;
}
