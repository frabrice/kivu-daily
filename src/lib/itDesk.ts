import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { supabase } from './supabase';
import { errorText } from './checkIns';

// The page of the person in charge of IT (migration 20270109090000).
// GitHub tells the work; everything here is written by functions.

export interface DeskDay { d: string; n: number }
export interface FirstThing { id: string; title: string; state: 'open' | 'ready'; note: string | null; ready_at: string | null }
export interface SaidLine { id: string; kind: 'done' | 'note' | 'stuck'; body: string; at: string; reply: string | null; answered_at: string | null }
export interface ItDesk {
  name: string | null; mine: boolean; days: DeskDay[]; week: number; total: number; areas: { a: string; n: number }[]; latest: { m: string; at: string; url: string | null }[]; github: string | null;
  app: { ok_at: string | null; down: string | null } | null; trips: { asked: number; done: number }; online: number;
  requests: { id: string; title: string; details: string | null; who: string | null; at: string }[];
  refunds: { id: string; name: string; amount: number; state: 'requested' | 'approved'; at: string }[];
  cases: { id: string; ref: string; name: string | null; what: string | null; at: string; urgent: boolean }[];
  first: FirstThing[]; said: SaidLine[]; live_left: number;
}

export const useItDesk = (enabled = true) => useQuery({
  queryKey: ['it-desk'], enabled, refetchInterval: 60_000,
  queryFn: async () => { const { data, error } = await supabase.rpc('it_desk'); if (error) throw error; return data as ItDesk; },
});

/** One write: says what went wrong, reads the page again when it worked. */
export function useItAct() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const act = async (key: string, fn: string, args: Record<string, unknown>) => {
    setBusy(key); setError('');
    const { error: e } = await supabase.rpc(fn, args);
    if (e) setError(errorText(e, 'It was not saved. Check the connection and try again.'));
    else await Promise.all(['it-desk', 'it-live', 'tasks'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
    setBusy('');
    return !e;
  };
  return { busy, error, act, clear: () => setError('') };
}
