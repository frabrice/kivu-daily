import { supabase, Profile, Task, Department } from './supabase';
import { fetchAll } from './fetchAll';
import { todayStr, dateStr } from './utils';
import { createFeed, feedsBy, useFeed } from './feed';

export interface EmployeeWithStats extends Profile {
  todayTasks: Task[];
  todayPct: number;
  todayCompleted: number;
  todayTotal: number;
  streak: number;
}

// People and departments (small), shared by every page that only needs names.
const peopleFeed = createFeed<{ profiles: Profile[]; departments: Department[] }>({
  name: 'people', live: ['profiles'],
  load: async () => {
    const [p, d] = await Promise.all([
      supabase.from('profiles').select('*, department:departments(*)').eq('is_active', true),
      supabase.from('departments').select('*').order('name'),
    ]);
    if (p.error) throw new Error(p.error.message);
    return { profiles: (p.data as Profile[]) ?? [], departments: (d.data as Department[]) ?? [] };
  },
});
const NONE: never[] = [];
export function usePeople() {
  const d = useFeed(peopleFeed);
  return { profiles: d?.profiles ?? (NONE as Profile[]), departments: d?.departments ?? (NONE as Department[]), loading: !d, reload: peopleFeed.reload };
}

// Everyone's tasks with all details: only for the pages that search or compare them.
const everyTask = createFeed<Task[]>({
  name: 'company-tasks', live: ['tasks'],
  load: async () => {
    const r = await fetchAll<Task>(() => supabase.from('tasks').select('*').order('id'));
    if (r.error) throw new Error(r.error.message);
    return r.data ?? [];
  },
});
const reloadCompany = async () => { await Promise.all([peopleFeed.reload(), everyTask.reload()]); };
export function useCompanyData() {
  const { profiles, departments, loading } = usePeople();
  const tasks = useFeed(everyTask);
  return { profiles, departments, allTasks: tasks ?? (NONE as Task[]), loading: loading || !tasks, reload: reloadCompany };
}

// Administration's home: only the finished tasks this person still has to review.
const reviewsFeed = feedsBy<Task[]>((me) => ({
  name: 'tasks-to-review', live: ['tasks'],
  load: async () => {
    const r = await fetchAll<Task>(() => supabase.from('tasks').select('*').eq('assigned_by', me).eq('completed', true).is('review_status', null)
      .order('completed_at', { ascending: false, nullsFirst: false }).order('id'));
    if (r.error) throw new Error(r.error.message);
    return r.data ?? [];
  },
}));
export function useToReview(me: string | undefined) {
  const feed = reviewsFeed(me);
  return { reviews: useFeed(feed) ?? (NONE as Task[]), reload: feed?.reload ?? reloadCompany };
}

export function computeStreakForTasks(tasks: Pick<Task, 'date' | 'completed'>[]): number {
  const completedDates = new Set(tasks.filter((t) => t.completed).map((t) => t.date));
  let streak = 0;
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  if (!completedDates.has(dateStr(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
    if (!completedDates.has(dateStr(cursor))) return 0;
  }
  while (completedDates.has(dateStr(cursor))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function buildEmployeeStats(profile: Profile, allTasks: Task[]): EmployeeWithStats {
  const userTasks = allTasks.filter((t) => t.user_id === profile.id);
  const today = todayStr();
  const todayTasks = userTasks.filter((t) => t.date === today);
  const todayCompleted = todayTasks.filter((t) => t.completed).length;
  const todayTotal = todayTasks.length;
  const todayPct = todayTotal === 0 ? 0 : (todayCompleted / todayTotal) * 100;
  const streak = computeStreakForTasks(userTasks);
  return { ...profile, todayTasks, todayPct, todayCompleted, todayTotal, streak };
}

export function departmentStats(deptId: string, employees: EmployeeWithStats[]) {
  const deptEmployees = employees.filter((e) => e.department_id === deptId);
  const activeToday = deptEmployees.filter((e) => e.todayTotal > 0);
  const totalTasks = deptEmployees.reduce((s, e) => s + e.todayTotal, 0);
  const completedTasks = deptEmployees.reduce((s, e) => s + e.todayCompleted, 0);
  const pct = totalTasks === 0 ? 0 : (completedTasks / totalTasks) * 100;
  return { deptEmployees, activeToday: activeToday.length, totalTasks, completedTasks, pct };
}
