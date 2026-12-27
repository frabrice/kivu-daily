import type { Task } from './supabase';

// Ask Mr. Kivu something from anywhere in Kivu Daily: his panel opens with
// the quote shown above the question, and he answers straight away.
// MrKivu.tsx listens for this event.
export const ASK_EVENT = 'mrkivu:ask';
export type AskDetail = { quote: string; question: string };

export function askMrKivu(detail: AskDetail) {
  window.dispatchEvent(new CustomEvent<AskDetail>(ASK_EVENT, { detail }));
}

/** Opens his panel, with no question yet. */
export const OPEN_EVENT = 'mrkivu:open';
export const openMrKivu = () => window.dispatchEvent(new Event(OPEN_EVENT));

export const TASK_QUESTION =
  'How do I get this task done, step by step, in Kivu Daily? And how do I do it well and get the most out of it?';

type TaskLike = Pick<Task, 'title' | 'description' | 'priority'> &
  Partial<Pick<Task, 'due_time' | 'smart_key' | 'recurring_task_id' | 'is_carried_over'>>;

/** What Mr. Kivu needs to know about a task, in a few plain lines. */
export function taskQuote(task: TaskLike, pageLabel?: string | null): string {
  const lines = [`My task: ${task.title.trim()}`];
  const desc = task.description?.replace(/\s+/g, ' ').trim();
  if (desc) lines.push(`Details: ${desc.length > 400 ? `${desc.slice(0, 400)}…` : desc}`);
  if (pageLabel) lines.push(`It's done on the page: ${pageLabel}`);
  const when = [
    task.priority === 'high' ? 'urgent' : '',
    task.due_time ? `due by ${task.due_time}` : '',
    task.recurring_task_id ? 'a standing duty, every day' : '',
    task.smart_key ? 'it ticks itself off as the work gets done' : '',
    task.is_carried_over ? 'carried over from an earlier day' : '',
  ].filter(Boolean);
  if (when.length) lines.push(`Note: ${when.join('; ')}`);
  return lines.join('\n');
}
