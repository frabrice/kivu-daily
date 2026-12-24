import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { edgeFunctionError } from './edgeFunctions';

// Every driver of the Kivu Ride app on the map: where they are, or were last.
export type CarState = 'trip' | 'online' | 'offline';
export interface LiveCar {
  id: number; name: string; phone: string | null; plate: string | null; state: CarState;
  lat: number | null; lng: number | null; heading: number | null; at: string | null; driver: string | null;
}
export const CAR_STATE: Record<CarState, { label: string; color: string }> = {
  trip: { label: 'On a trip', color: '#1D6FE8' },
  online: { label: 'Online', color: '#1E9E4A' },
  offline: { label: 'Offline', color: '#76818F' },
};

export function useLiveCars() {
  return useQuery({
    queryKey: ['live-map'], refetchInterval: 30_000, staleTime: 15_000,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke('live-map', { body: {} });
      if (error) throw new Error(await edgeFunctionError(error));
      return data as { at: string; cars: LiveCar[] };
    },
  });
}

/** "just now", "12 min ago", "3 h ago", "4 days ago". */
export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return 'never seen';
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (m < 2) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}
