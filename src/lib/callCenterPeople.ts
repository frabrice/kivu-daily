import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { useDuties } from './callTickets';
import { shortName } from './rota';

export interface CcPerson { id: string; full_name: string; responsibility_label: string | null }

/** The Call Center: its head and the agents who answer to them. */
export function useCallCenterPeople() {
  const duties = useDuties();
  const head = duties.route_call_center?.profile_id ?? null;
  const q = useQuery({
    queryKey: ['cc-people'], staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('id, full_name, responsibility_label, is_active, department:departments(slug)').order('full_name');
      if (error) throw error;
      return (data ?? []) as unknown as (CcPerson & { is_active: boolean; department: { slug: string } | null })[];
    },
  });
  return useMemo(() => {
    const names = new Map((q.data ?? []).map((p) => [p.id, shortName(p.full_name)]));
    return {
      loading: q.isLoading, head, headName: head ? names.get(head) ?? '' : '',
      agents: (q.data ?? []).filter((p) => p.is_active && p.department?.slug === 'call_center' && p.id !== head) as CcPerson[],
      name: (id: string) => names.get(id) ?? 'Someone',
      full: (id: string) => q.data?.find((p) => p.id === id) ?? null,
    };
  }, [q.data, q.isLoading, head]);
}
