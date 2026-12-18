import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { addDays, today } from './performance';

// Papers that expire, in one list (dashboard review, 18 Dec 2026): the RURA
// licence typed in Kivu Daily (vehicles.rura_license_expiry_date), the car's
// insurance and registration synced from the Kivu Ride app
// (platform_vehicles, our cars only) and the driving licence of our active
// drivers (drivers.license_expiry). An expired paper stops a car.

export type PaperKind = 'rura' | 'insurance' | 'registration' | 'licence';
export const PAPER_LABEL: Record<PaperKind, string> = { rura: 'RURA licence', insurance: 'Insurance', registration: 'Registration', licence: 'Driving licence' };

export interface Paper { key: string; kind: PaperKind; expires: string; expired: boolean; who: 'car' | 'driver'; id: string; name: string }

export function usePapers(days = 30, enabled = true) {
  return useQuery({
    queryKey: ['papers-expiring', days],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Paper[]> => {
      const t = today();
      const until = addDays(t, days);
      const [v, pv, d] = await Promise.all([
        supabase.from('vehicles').select('id, plate_number, rura_license_expiry_date').not('rura_license_expiry_date', 'is', null).lte('rura_license_expiry_date', until),
        supabase.from('platform_vehicles').select('plate, insurance_expiry, registration_expiry, kivu_vehicle_id').not('kivu_vehicle_id', 'is', null),
        supabase.from('drivers').select('id, full_name, license_expiry, contract_status').eq('contract_status', 'active').not('license_expiry', 'is', null).lte('license_expiry', until),
      ]);
      const out: Paper[] = [];
      for (const x of (v.data ?? []) as { id: string; plate_number: string; rura_license_expiry_date: string }[]) {
        out.push({ key: `r${x.id}`, kind: 'rura', expires: x.rura_license_expiry_date, expired: x.rura_license_expiry_date < t, who: 'car', id: x.id, name: x.plate_number });
      }
      for (const x of (pv.data ?? []) as { plate: string; insurance_expiry: string | null; registration_expiry: string | null; kivu_vehicle_id: string }[]) {
        if (x.insurance_expiry && x.insurance_expiry <= until) out.push({ key: `i${x.kivu_vehicle_id}`, kind: 'insurance', expires: x.insurance_expiry, expired: x.insurance_expiry < t, who: 'car', id: x.kivu_vehicle_id, name: x.plate });
        if (x.registration_expiry && x.registration_expiry <= until) out.push({ key: `g${x.kivu_vehicle_id}`, kind: 'registration', expires: x.registration_expiry, expired: x.registration_expiry < t, who: 'car', id: x.kivu_vehicle_id, name: x.plate });
      }
      for (const x of (d.data ?? []) as { id: string; full_name: string; license_expiry: string }[]) {
        out.push({ key: `l${x.id}`, kind: 'licence', expires: x.license_expiry, expired: x.license_expiry < t, who: 'driver', id: x.id, name: x.full_name });
      }
      return out.sort((a, b) => a.expires.localeCompare(b.expires));
    },
  });
}
