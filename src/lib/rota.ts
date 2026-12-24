import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { ShiftSlot, SLOTS } from './shifts';
import { sundayOf, weekDays } from './recovery';
import { kigaliToday } from './kigali';

// The Call Center's planned shifts (migration 20261224120000). The head plans
// a week, Sunday to Saturday; the database emails whoever is affected.

export interface RotaEntry { day: string; slot: ShiftSlot; agent_id: string }
export interface RotaWeek { version: number; updated_at: string | null; entries: RotaEntry[] }

/** The name people call them by: "Igiraneza Uwase Benitha" is Benitha. */
export const shortName = (full: string) => full.trim().split(/\s+/).slice(-1)[0];
/** When a planned shift ends (Kigali is UTC+2 all year; nights end the next morning). */
const END_HOUR: Record<ShiftSlot, number> = { morning: 15, afternoon: 23, night: 31 };
export const shiftEnds = (e: { day: string; slot: ShiftSlot }) => Date.parse(`${e.day}T00:00:00Z`) + (END_HOUR[e.slot] - 2) * 3600_000;

const START_HOUR: Record<ShiftSlot, number> = { morning: 7, afternoon: 15, night: 23 };
export const shiftStarts = (e: { day: string; slot: ShiftSlot }) => Date.parse(`${e.day}T00:00:00Z`) + (START_HOUR[e.slot] - 2) * 3600_000;

/** The team's planned shifts between two days, both included, soonest first. */
export function useRotaDays(from: string, to: string) {
  return useQuery({
    queryKey: ['cc-rota-days', from, to],
    refetchInterval: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('call_center_rota').select('day, slot, agent_id').gte('day', from).lte('day', to);
      if (error) throw error;
      return ((data ?? []) as RotaEntry[]).sort((a, b) => shiftStarts(a) - shiftStarts(b));
    },
  });
}

export const thisWeek = () => sundayOf(kigaliToday());
export const rotaDays = weekDays;
export const entryKey = (e: RotaEntry) => `${e.day}|${e.slot}|${e.agent_id}`;

export function useRotaWeek(week: string) {
  return useQuery({
    queryKey: ['cc-rota', week],
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<RotaWeek> => {
      const [w, r] = await Promise.all([
        supabase.from('call_center_rota_weeks').select('version, updated_at').eq('week_start', week).maybeSingle(),
        supabase.from('call_center_rota').select('day, slot, agent_id').eq('week_start', week),
      ]);
      if (w.error) throw w.error;
      if (r.error) throw r.error;
      const head = w.data as { version: number; updated_at: string } | null;
      return { version: head?.version ?? 0, updated_at: head?.updated_at ?? null, entries: (r.data ?? []) as RotaEntry[] };
    },
  });
}

/** One agent's planned shifts from a day on, soonest first. */
export function useMyRota(agentId: string | undefined, from: string, days = 7) {
  return useQuery({
    queryKey: ['cc-rota-mine', agentId, from, days],
    enabled: !!agentId,
    queryFn: async () => {
      const to = new Date(Date.parse(`${from}T00:00:00Z`) + (days - 1) * 86400000).toISOString().slice(0, 10);
      const { data, error } = await supabase.from('call_center_rota').select('day, slot, agent_id').gte('day', from).lte('day', to);
      if (error) throw error;
      const all = (data ?? []) as RotaEntry[];
      const order = SLOTS.map((s) => s.key);
      return all.filter((e) => e.agent_id === agentId)
        .sort((a, b) => a.day.localeCompare(b.day) || order.indexOf(a.slot) - order.indexOf(b.slot))
        .map((e) => ({ ...e, withIds: all.filter((x) => x.day === e.day && x.slot === e.slot && x.agent_id !== agentId).map((x) => x.agent_id) }));
    },
  });
}

/** What the planner should look at again: nobody on a shift, or no rest between two shifts. */
export function rotaProblems(entries: RotaEntry[], days: string[], name: (id: string) => string): string[] {
  const out: string[] = [];
  const label = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });
  const at = (e: RotaEntry) => days.indexOf(e.day) * 3 + SLOTS.findIndex((s) => s.key === e.slot);
  const empty = days.flatMap((d) => SLOTS.filter((s) => !entries.some((e) => e.day === d && e.slot === s.key)).map((s) => `${label(d)} ${s.label.toLowerCase()}`));
  if (empty.length) out.push(empty.length > 6 ? `${empty.length} shifts have nobody yet.` : `Nobody on: ${empty.join(', ')}.`);
  for (const id of new Set(entries.map((e) => e.agent_id))) {
    const mine = entries.filter((e) => e.agent_id === id).sort((a, b) => at(a) - at(b));
    mine.forEach((e, i) => {
      if (i && at(e) - at(mine[i - 1]) === 1) out.push(`${name(id)} has no rest between ${label(mine[i - 1].day)} ${mine[i - 1].slot} and ${label(e.day)} ${e.slot}.`);
    });
  }
  return out;
}
