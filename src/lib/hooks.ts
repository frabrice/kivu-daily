import { useEffect, useState } from 'react';
import { supabase, Task, Profile } from './supabase';
import { todayStr, dateStr, addDays } from './utils';
import { fetchAll } from './fetchAll';
import { feedsBy, useFeed } from './feed';
import { kigaliToday } from './kigali';

type DayDone = Pick<Task, 'date' | 'completed'>;
const EMPTY: never[] = [];
const nothing = async () => undefined;
const ok = <T,>(r: { data: T | null; error: { message: string } | null }): T => {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
};

// Every task the person ever had, with all its details (the calendar).
const allTasks = feedsBy<Task[]>((id) => ({
  name: 'tasks-all', live: [`tasks:user_id=eq.${id}`],
  load: async () => ok(await fetchAll<Task>(() => supabase.from('tasks').select('*').eq('user_id', id)
    .order('date', { ascending: false }).order('created_at', { ascending: true }).order('id'))),
}));
export function useTasks(userId: string | undefined) {
  const feed = allTasks(userId);
  const tasks = useFeed(feed);
  return { tasks: tasks ?? (EMPTY as Task[]), loading: !tasks, reload: feed?.reload ?? nothing };
}

// Day and done or not, for every task: enough for streaks and charts.
const readHistory = async (id: string) => ok(await fetchAll<DayDone>(() => supabase.from('tasks').select('date, completed').eq('user_id', id)
  .order('date', { ascending: false }).order('id')));

const history = feedsBy<DayDone[]>((id) => ({ name: 'tasks-history', live: [`tasks:user_id=eq.${id}`], load: () => readHistory(id) }));
export function useTaskHistory(userId: string | undefined) {
  return useFeed(history(userId)) ?? (EMPTY as DayDone[]);
}

/** The latest days that have tasks (today always counts), newest first. */
export function latestDays(list: DayDone[], n: number): string[] {
  return [...new Set([todayStr(), ...list.map((t) => t.date)])].sort().reverse().slice(0, n);
}

// My tasks: full details for the days the page shows, and the short history.
export const DAYS_SHOWN = 14;
const FIRST_LOOK = 21;
const myTasks = feedsBy<{ tasks: Task[]; history: DayDone[] }>((id) => ({
  name: 'tasks-mine', live: [`tasks:user_id=eq.${id}`],
  load: async () => {
    const between = (from: string, before?: string) => fetchAll<Task>(() => {
      const q = supabase.from('tasks').select('*').eq('user_id', id).gte('date', from);
      return (before ? q.lt('date', before) : q).order('date', { ascending: false }).order('created_at', { ascending: true }).order('id');
    });
    const guess = dateStr(addDays(new Date(), -FIRST_LOOK));
    const [recent, hist] = await Promise.all([between(guess), readHistory(id)]);
    const tasks = ok(recent);
    // Someone with few tasks: their 14 days go further back.
    const first = latestDays(hist, DAYS_SHOWN).slice(-1)[0];
    if (first < guess) tasks.push(...ok(await between(first, guess)));
    return { tasks, history: hist };
  },
}));
export function useMyTasks(userId: string | undefined) {
  const feed = myTasks(userId);
  const d = useFeed(feed);
  return { tasks: d?.tasks ?? (EMPTY as Task[]), history: d?.history ?? (EMPTY as DayDone[]), loading: !d, reload: feed?.reload ?? nothing };
}

// The home pages: today's list and the short history.
const LINE = 'id, user_id, title, date, completed, completed_at, priority, due_time, smart_key, smart_total, smart_done, created_at';
const myDay = feedsBy<{ today: Task[]; history: DayDone[] }>((id) => ({
  name: 'tasks-day', live: [`tasks:user_id=eq.${id}`],
  load: async () => {
    const [t, h] = await Promise.all([
      supabase.from('tasks').select(LINE).eq('user_id', id).eq('date', kigaliToday()).order('created_at', { ascending: true }),
      readHistory(id),
    ]);
    return { today: ok(t) as unknown as Task[], history: h };
  },
}));
export function useMyDay(userId: string | undefined) {
  const d = useFeed(myDay(userId));
  return { tasks: d?.today ?? (EMPTY as Task[]), history: d?.history ?? (EMPTY as DayDone[]) };
}

export function useUnreadComments(profile: Profile | null) {
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!profile) return;

    const load = async () => {
      // Get the last time user saw comments
      const lastSeen = profile.last_comment_seen_at;

      // Count comments addressed to this user that are newer than last seen
      let query = supabase
        .from('comments')
        .select('id', { count: 'exact', head: true })
        .eq('target_user_id', profile.id);

      if (lastSeen) {
        query = query.gt('created_at', lastSeen);
      }

      const { count } = await query;
      setUnreadCount(count ?? 0);
    };

    load();

    const channel = supabase
      .channel(`unread-comments-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'comments' }, (payload) => {
        if (payload.new && 'target_user_id' in payload.new) {
          const newComment = payload.new as { target_user_id: string; created_at: string };
          if (newComment.target_user_id === profile.id) {
            const lastSeen = profile.last_comment_seen_at;
            if (!lastSeen || newComment.created_at > lastSeen) {
              setUnreadCount((prev) => prev + 1);
            }
          }
        }
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [profile]);

  return unreadCount;
}

export function tasksForDate(tasks: Task[], date: string): Task[] {
  return tasks.filter((t) => t.date === date);
}

export function completionPct(tasks: Pick<Task, 'completed'>[]): number {
  if (tasks.length === 0) return 0;
  return (tasks.filter((t) => t.completed).length / tasks.length) * 100;
}

export function computeStreak(tasks: DayDone[]): number {
  // streak: consecutive days (ending today or yesterday) with >=1 completed task
  const completedDates = new Set(
    tasks.filter((t) => t.completed).map((t) => t.date)
  );
  let streak = 0;
  let cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  // allow streak to count from today or yesterday
  if (!completedDates.has(dateStr(cursor))) {
    cursor = addDays(cursor, -1);
    if (!completedDates.has(dateStr(cursor))) return 0;
  }
  while (completedDates.has(dateStr(cursor))) {
    streak++;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

export function longestStreak(tasks: DayDone[]): number {
  const completedDates = Array.from(new Set(tasks.filter((t) => t.completed).map((t) => t.date))).sort();
  if (completedDates.length === 0) return 0;
  let longest = 1;
  let current = 1;
  for (let i = 1; i < completedDates.length; i++) {
    const prev = new Date(completedDates[i - 1] + 'T00:00:00');
    const curr = new Date(completedDates[i] + 'T00:00:00');
    const diff = (curr.getTime() - prev.getTime()) / (1000 * 60 * 60 * 24);
    if (diff === 1) {
      current++;
      longest = Math.max(longest, current);
    } else {
      current = 1;
    }
  }
  return longest;
}

export function dailyCompletionMap(tasks: DayDone[]): Record<string, { total: number; completed: number; pct: number }> {
  const map: Record<string, { total: number; completed: number; pct: number }> = {};
  for (const t of tasks) {
    if (!map[t.date]) map[t.date] = { total: 0, completed: 0, pct: 0 };
    map[t.date].total++;
    if (t.completed) map[t.date].completed++;
  }
  for (const d of Object.keys(map)) {
    map[d].pct = map[d].total === 0 ? 0 : (map[d].completed / map[d].total) * 100;
  }
  return map;
}

export { todayStr, dateStr, addDays };
