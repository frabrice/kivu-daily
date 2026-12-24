// deno-lint-ignore no-explicit-any
type Any = any;
export type AppDriver = Record<string, Any>;
export interface Known { platform_driver_id: number; full_name: string | null; phone: string | null; vehicle_plate: string | null; kivu_driver_id: string | null; last_location_at: string | null; last_seen_at: string | null }
export interface LiveCar {
  id: number; name: string; phone: string | null; plate: string | null; state: "trip" | "online" | "offline";
  lat: number | null; lng: number | null; heading: number | null; at: string | null; driver: string | null;
}
type Get = (path: string) => Promise<{ ok: boolean; status: number; body: Any }>;

const PAGE = 100;
/** Every driver in the app, page by page (its lists page with skip and limit). */
export async function appDrivers(get: Get): Promise<AppDriver[]> {
  const out: AppDriver[] = [];
  for (let skip = 0; skip < 50 * PAGE; skip += PAGE) {
    const r = await get(`/admin/drivers?limit=${PAGE}&skip=${skip}`);
    const data = r.body?.data;
    if (!r.ok || !Array.isArray(data?.items)) throw new Error(`The app answered ${r.status} for its drivers`);
    out.push(...data.items);
    if (!data.has_next || !data.items.length) break;
  }
  return [...new Map(out.map((d) => [d.id, d])).values()];
}

const num = (...vs: Any[]) => { for (const v of vs) if (v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v))) return Number(v); return null; };

export function liveCars(list: AppDriver[], known: Known[], onTrip: Set<number>, inside: (lat: number, lng: number) => boolean): LiveCar[] {
  const byId = new Map(known.map((k) => [k.platform_driver_id, k]));
  return list.filter((d) => !d.is_deleted).map((d) => {
    const k = byId.get(d.id);
    const loc = d.current_location ?? d.last_location ?? d.location ?? {};
    let lat = num(d.current_lat, d.current_latitude, d.last_lat, d.latitude, d.lat, loc.lat, loc.latitude);
    let lng = num(d.current_lng, d.current_longitude, d.last_lng, d.longitude, d.lng, loc.lng, loc.longitude);
    // 0,0 or another country: a phone that had no signal, not a place.
    if (lat === null || lng === null || !inside(lat, lng)) { lat = null; lng = null; }
    const busy = onTrip.has(d.id) || /trip|busy|ride|pickup|arriv/i.test(String(d.driver_status ?? ""));
    return {
      id: d.id, name: d.full_name ?? k?.full_name ?? `Driver ${d.id}`, phone: d.phone ?? k?.phone ?? null, plate: d.vehicle_plate ?? k?.vehicle_plate ?? null,
      state: busy ? "trip" : d.is_online ? "online" : "offline", lat, lng, heading: num(d.current_heading, d.heading, d.bearing),
      at: d.last_location_update ?? k?.last_location_at ?? d.session_last_seen_at ?? k?.last_seen_at ?? null, driver: k?.kivu_driver_id ?? null,
    };
  });
}
