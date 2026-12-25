import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

// Our cars as photo cards (Administration, 21 Dec 2026): one front-view
// photo per car, and the plain facts everybody on the team may see.
// Read through fleet_car_cards() (migration 20261224100000): no money.

export interface CarCardDriver { id: string; name: string; shift: string | null; online: boolean }
export interface CarCardData {
  id: string;
  plate: string;
  make: string | null;
  model: string | null;
  year: number | null;
  color: string | null;
  photo_path: string | null;
  photo_updated_at: string | null;
  idle_reason: string | null;
  idle_note: string | null;
  idle_since: string | null;
  company: string | null;
  company_since: string | null;
  owner: string | null;
  on_road_since: string | null;
  fines: number;
  drivers: CarCardDriver[];
}

export const PHOTO_BUCKET = 'vehicle-photos';

export type CardState = 'working' | 'company' | 'stopped' | 'no_driver';

export const IDLE_LABEL: Record<string, string> = {
  garage: 'Garage', maintenance: 'Maintenance', battery: 'Battery problem', accident: 'Accident',
  fines: 'Stopped for fines', rest_day: 'Rest day', looking: 'Waiting for a driver', other: 'Stopped',
};

/** Working, for a company, stopped (with a reason), or no driver: as on Fleet › Cars. */
export function cardState(c: CarCardData): CardState {
  if (c.company) return 'company';
  if (c.idle_reason && c.idle_reason !== 'looking') return 'stopped';
  return c.drivers.length ? 'working' : 'no_driver';
}

export function daysSince(d: string | null): number | null {
  if (!d) return null;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Kigali' });
  return Math.max(0, Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${d}T12:00:00Z`)) / 864e5));
}

export function useCarCards() {
  return useQuery({
    queryKey: ['fleet-car-cards'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('fleet_car_cards');
      if (error) throw error;
      const cars = (data ?? []) as CarCardData[];
      // One signed link per photo, for an hour (the bucket is private).
      const paths = cars.map((c) => c.photo_path).filter((p): p is string => !!p);
      const urls = new Map<string, string>();
      if (paths.length) {
        const { data: signed } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(paths, 3600);
        for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
      }
      return cars.map((c) => ({ ...c, photo_url: c.photo_path ? urls.get(c.photo_path) ?? null : null }));
    },
  });
}
export type CarCard = CarCardData & { photo_url: string | null };

/** The signed link to one car's photo (for the car page). */
export function useCarPhoto(path: string | null | undefined) {
  return useQuery({
    queryKey: ['car-photo', path], enabled: !!path, staleTime: 30 * 60_000,
    queryFn: async () => {
      const { data } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrl(path!, 3600);
      return data?.signedUrl ?? null;
    },
  });
}

/** Shrinks a photo to at most 1600 px wide, as JPEG, before it is uploaded. */
export async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / bitmap.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not read the photo.'))), 'image/jpeg', 0.85));
}

/** Uploads the car's front-view photo and puts it on the car. Fleet, IT and Administration. */
export async function uploadCarPhoto(vehicleId: string, file: File, oldPath: string | null): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Choose a photo (JPEG, PNG or WebP).');
  const blob = await shrink(file);
  const path = `${vehicleId}/${Date.now()}.jpg`;
  const up = await supabase.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (up.error) throw up.error;
  const { error } = await supabase.from('vehicles').update({ photo_path: path, photo_updated_at: new Date().toISOString() }).eq('id', vehicleId);
  if (error) { await supabase.storage.from(PHOTO_BUCKET).remove([path]); throw error; }
  if (oldPath) await supabase.storage.from(PHOTO_BUCKET).remove([oldPath]);
  return path;
}

// The drawn car for a car with no photo yet: roughly the car's own colour.
const COLOURS: [RegExp, string][] = [
  [/white|blanc|pearl/i, '#eef0f2'], [/silver|argent/i, '#c3c8ce'], [/gr[ae]+y|gris/i, '#8a9099'], [/black|noir/i, '#2a2f36'],
  [/yellow|jaune/i, '#e9b93a'], [/blue|bleu/i, '#3d6fb4'], [/red|rouge/i, '#c0392b'], [/green|vert/i, '#517A4F'],
  [/orange/i, '#e07b2e'], [/brown|marron|beige/i, '#8b6b4a'],
];
export function carFill(color: string | null): string {
  for (const [re, hex] of COLOURS) if (color && re.test(color)) return hex;
  return '#b8bec6';
}
