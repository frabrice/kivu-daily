import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { kigaliDay } from './kigali';

// Reminders a head sends to their team (migration 20261224130000): an email
// and a notification with what is still open. Not twice within two hours.

export type ReminderKind = 'work' | 'shift';
export interface Reminder { to_id: string; kind: ReminderKind; created_at: string }
export const REMIND_AGAIN_MS = 2 * 3600_000;

export function useReminders() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['work-reminders'], refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('work_reminders').select('to_id, kind, created_at')
        .gte('created_at', `${kigaliDay(Date.now())}T00:00:00+02:00`).order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as Reminder[];
    },
  });
  /** When this person was last reminded, if that was in the last two hours. */
  const recent = (id: string, kind: ReminderKind): string | null => {
    const r = q.data?.find((x) => x.to_id === id && x.kind === kind);
    return r && Date.now() - Date.parse(r.created_at) < REMIND_AGAIN_MS ? r.created_at : null;
  };
  const send = async (ids: string[], kind: ReminderKind) => {
    const { error } = await supabase.rpc('remind_colleagues', { p_ids: ids, p_kind: kind });
    if (error) throw error;
    await qc.invalidateQueries({ queryKey: ['work-reminders'] });
  };
  return { recent, send };
}
