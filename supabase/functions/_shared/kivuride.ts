import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

// The Kivu Ride app's partner API, places and trip status: shared by Dispatch
// (staff book for a caller) and Mr. Kivu on WhatsApp (riders book by chat).
// Moved out of dispatch/index.ts unchanged (21 Dec 2026).

export const liveKey = Deno.env.get("KIVURIDE_LIVE_API_KEY") ?? "";
export const testKey = Deno.env.get("KIVURIDE_API_KEY") ?? "";
export const apiBase = Deno.env.get("KIVURIDE_API_URL") || "https://kivuride.onrender.com";
export const sandboxReady = testKey.startsWith("kr_test_");
export const UA = "KivuDaily/1.0 (dispatch; kivuride.com)";

// deno-lint-ignore no-explicit-any
export type Any = any;
export class Stop extends Error {}

export const FINAL = ["completed", "cancelled", "failed"];
// Rwanda, a little wider: a pin outside it is a mistake.
export const inRwanda = (lat: number, lng: number) => lat > -2.95 && lat < -0.95 && lng > 28.75 && lng < 31.0;

// ------------------------------------------------------------------ the app's API
export interface ApiRes { status: number; ok: boolean; body: Any; timedOut?: boolean }
export async function api(method: string, path: string, opts: { body?: unknown; sandbox?: boolean; timeout?: number } = {}): Promise<ApiRes> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeout ?? 25_000);
  try {
    const res = await fetch(`${apiBase}${path}`, {
      method, signal: ctrl.signal,
      headers: { "X-API-Key": opts.sandbox ? testKey : (liveKey || testKey), Accept: "application/json", ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    return { status: res.status, ok: res.ok, body: await res.json().catch(() => null) };
  } catch (err) {
    return { status: 0, ok: false, body: { detail: err instanceof Error ? err.message : String(err) }, timedOut: true };
  } finally {
    clearTimeout(timer);
  }
}
export const said = (r: ApiRes) => {
  const b = r.body;
  const m = typeof b?.detail === "string" ? b.detail : Array.isArray(b?.detail) ? b.detail.map((x: Any) => `${(x?.loc ?? []).slice(-1)[0] ?? ""} ${x?.msg ?? x}`.trim()).join("; ") : b?.message ?? b?.error ?? "";
  return String(m || `The app answered ${r.status || "nothing"}`).slice(0, 300);
};

// Vehicle types change rarely: read once per instance, again after 10 minutes.
let typesCache: { at: number; list: Any[] } | null = null;
export async function vehicleTypes(): Promise<Any[]> {
  if (typesCache && Date.now() - typesCache.at < 600_000) return typesCache.list;
  const r = await api("GET", "/vehicle-types/");
  const list = (r.body?.data ?? r.body ?? []) as Any[];
  if (!r.ok || !Array.isArray(list)) throw new Stop("Could not read the car types from the app.");
  typesCache = { at: Date.now(), list: list.filter((t) => t.is_active !== false).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)) };
  return typesCache.list;
}

// ------------------------------------------------------------------ places
export interface Place { address: string; lat: number; lng: number; source: "ours" | "map" | "link" | "pin"; detail?: string; uses?: number }
export const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);

export async function places(db: SupabaseClient, q: string): Promise<Place[]> {
  q = q.trim().slice(0, 120);
  if (q.length < 2) return [];
  const [ours, map] = await Promise.all([
    db.rpc("dispatch_known_places", { p_q: q, p_limit: 5 }).then(({ data }) => ((data ?? []) as Any[]).map((p) => ({ address: p.address, lat: p.lat, lng: p.lng, source: "ours" as const, uses: Number(p.uses) }))),
    fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=7&lat=-1.95&lon=30.07&bbox=28.85,-2.85,30.9,-1.05&lang=en`, { headers: { "User-Agent": UA } })
      .then((r) => (r.ok ? r.json() : { features: [] }))
      .then((d) => ((d?.features ?? []) as Any[]).filter((f) => f?.properties?.countrycode === "RW").map((f) => {
        const p = f.properties;
        const name = p.name ?? [p.housenumber, p.street].filter(Boolean).join(" ");
        const detail = [p.name ? p.street : null, p.locality ?? p.district, p.city].filter((x, i, a) => x && a.indexOf(x) === i).join(", ");
        return { address: [name, detail].filter(Boolean).join(", "), lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], source: "map" as const, detail: p.osm_value?.replace(/_/g, " ") };
      }))
      .catch(() => [] as Place[]),
  ]);
  const seen = new Set<string>();
  return [...ours, ...map].filter((p) => {
    const k = p.address.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!k || seen.has(k) || !inRwanda(p.lat, p.lng)) return false;
    seen.add(k);
    return true;
  }).slice(0, 10);
}

export async function reverse(lat: number, lng: number): Promise<string> {
  try {
    const r = await fetch(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&limit=1&lang=en`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error(`photon ${r.status}`);
    const p = (await r.json())?.features?.[0]?.properties;
    const parts = [p?.name ?? [p?.housenumber, p?.street].filter(Boolean).join(" "), p?.name ? p?.street : null, p?.locality ?? p?.district, p?.city].filter((x, i, arr) => x && arr.indexOf(x) === i);
    if (parts.length) return parts.join(", ");
  } catch (e) { console.warn("reverse", String(e)); /* try the next one */ }
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=jsonv2&zoom=18&accept-language=en`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error(`nominatim ${r.status}`);
    const d = await r.json();
    const a = d?.address ?? {};
    const parts = [d?.name || null, a.road, a.neighbourhood ?? a.suburb, a.city ?? a.town ?? a.county].filter((x, i, arr) => x && arr.indexOf(x) === i);
    if (parts.length) return parts.join(", ");
  } catch (e) { console.warn("reverse", String(e)); /* fall through */ }
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

// Coordinates out of what an agent pastes: "-1.95, 30.06", a Google Maps
// link (long or maps.app.goo.gl), an OpenStreetMap link, a WhatsApp location.
const COORDS = [
  /@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/, /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
  /[?&](?:q|ll|query|destination|center|daddr|saddr)=(?:loc:)?(-?\d{1,2}\.\d+)(?:,|%2C)\s*(-?\d{1,3}\.\d+)/,
  /[?&]mlat=(-?\d{1,2}\.\d+)&mlon=(-?\d{1,3}\.\d+)/, /#map=\d+\/(-?\d{1,2}\.\d+)\/(-?\d{1,3}\.\d+)/,
  /^\s*(-?\d{1,2}\.\d{3,})\s*[,;\s]\s*(-?\d{1,3}\.\d{3,})\s*$/,
];
export const coordsIn = (s: string) => {
  for (const re of COORDS) { const m = s.match(re); if (m) { const lat = Number(m[1]), lng = Number(m[2]); if (inRwanda(lat, lng)) return { lat, lng }; } }
  return null;
};
const SHORT_HOSTS = ["maps.app.goo.gl", "goo.gl", "g.co", "maps.google.com", "www.google.com", "google.com", "www.openstreetmap.org", "osm.org"];
export async function fromLink(text: string): Promise<Place> {
  const direct = coordsIn(text);
  let found = direct;
  if (!found) {
    const url = text.match(/https?:\/\/\S+/)?.[0];
    if (!url) throw new Stop("Paste a Google Maps link, a WhatsApp location link or coordinates like -1.9536, 30.0606.");
    // Follow the short link (only map sites) until the address shows the coordinates.
    let next = url;
    for (let i = 0; i < 5 && !found; i++) {
      const host = new URL(next).hostname.toLowerCase();
      if (!SHORT_HOSTS.includes(host)) throw new Stop("Only Google Maps and OpenStreetMap links can be read.");
      const r = await fetch(next, { redirect: "manual", headers: { "User-Agent": UA } });
      const loc = r.headers.get("location");
      found = coordsIn(decodeURIComponent(next));
      if (found) break;
      if (!loc) {
        const html = await r.text().catch(() => "");
        found = coordsIn(decodeURIComponent(html.slice(0, 200_000)));
        break;
      }
      next = new URL(loc, next).toString();
      found = coordsIn(decodeURIComponent(next));
    }
    if (!found) throw new Stop("No location found in that link. Ask the client to share their location again, or search the place by name.");
  }
  return { address: await reverse(found.lat, found.lng), lat: found.lat, lng: found.lng, source: "link" };
}

// ------------------------------------------------------------------ quote
export async function quote(db: SupabaseClient, pickup: { lat: number; lng: number }, destination: { lat: number; lng: number }) {
  const types = await vehicleTypes();
  const [names, ...perType] = await Promise.all([
    db.from("platform_driver_status").select("platform_driver_id, full_name, vehicle_plate, kivu_driver_id"),
    ...types.map(async (t) => {
      const [est, near] = await Promise.all([
        api("POST", "/v2/partner/trips/estimate", { body: { pickup_lat: pickup.lat, pickup_lng: pickup.lng, destination_lat: destination.lat, destination_lng: destination.lng, vehicle_type: t.slug } }),
        api("GET", `/drivers/available?lat=${pickup.lat}&lng=${pickup.lng}&radius_km=5&vehicle_type=${encodeURIComponent(t.slug)}`),
      ]);
      return { t, est, near };
    }),
  ]);
  const byId = new Map<number, Any>(((names.data ?? []) as Any[]).map((d) => [d.platform_driver_id, d]));
  return types.map((t, i) => {
    const { est, near } = perType[i];
    const e = est.body?.data ?? {};
    const drivers = (Array.isArray(near.body) ? near.body : near.body?.data ?? []) as Any[];
    return {
      slug: t.slug, name: t.name, subtitle: t.subtitle ?? null, seats: t.seats ?? null,
      fare: est.ok ? e.estimated_fare ?? null : null, distance_km: e.distance_km ?? null, duration_minutes: e.duration_minutes ?? null,
      error: est.ok ? null : said(est),
      drivers: drivers.map((d) => {
        const known = byId.get(d.id);
        return {
          id: d.id, name: d.full_name ?? known?.full_name ?? null, plate: d.vehicle_plate ?? known?.vehicle_plate ?? null,
          car: [d.vehicle_make, d.vehicle_model, d.vehicle_color].filter(Boolean).join(" ") || null, distance_km: d.distance_km ?? null,
          status: d.status ?? null, rating: d.rating ?? null, ours: !!known?.kivu_driver_id, lat: d.current_lat ?? null, lng: d.current_lng ?? null,
        };
      }).sort((a, b) => (a.distance_km ?? 99) - (b.distance_km ?? 99)),
      drivers_ok: near.ok,
    };
  });
}

// ------------------------------------------------------------------ trips
export const trimTo = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
export function fromTrip(t: Any) {
  return {
    platform_trip_id: t.id ?? null, status: t.status ?? "requested", trip_code: t.trip_code ?? null,
    driver_name: t.driver?.name ?? null, driver_phone: t.driver?.phone ?? null, driver_rating: t.driver?.rating ?? null,
    vehicle_plate: t.vehicle?.plate ?? null, vehicle_label: [t.vehicle?.make, t.vehicle?.model, t.vehicle?.color].filter(Boolean).join(" ") || null,
    fare: t.fare ?? null, estimated_distance_km: t.estimated_distance_km ?? null, estimated_duration_minutes: t.estimated_duration_minutes ?? null,
    accepted_at: t.accepted_at ?? null, started_at: t.started_at ?? null, completed_at: t.completed_at ?? null,
    cancelled_at: t.cancelled_at ?? null, cancelled_by: t.cancelled_by ?? null, cancellation_reason: t.cancellation_reason ?? null,
    last_checked_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  };
}

// The app did not answer the booking: look for it by our reference before saying anything.
export async function findByReference(ref: string, sandbox: boolean): Promise<Any | null> {
  const r = await api("GET", "/v2/partner/trips?skip=0&limit=50", { sandbox });
  const items = (r.body?.data?.items ?? []) as Any[];
  return items.find((t) => t.partner_reference === ref) ?? null;
}

export async function refreshOne(db: SupabaseClient, row: Any) {
  if (FINAL.includes(row.status)) return row;
  let trip: Any = null;
  if (row.platform_trip_id) {
    const r = await api("GET", `/v2/partner/trips/${row.platform_trip_id}`, { sandbox: row.sandbox });
    if (r.ok) trip = r.body?.data ?? r.body;
  } else if (row.status === "unknown" || row.status === "booking") {
    trip = await findByReference(row.partner_reference, row.sandbox);
    if (!trip && Date.now() - Date.parse(row.created_at) > 10 * 60_000) {
      const { data } = await db.from("dispatches").update({ status: "failed", error: "The app never confirmed this booking.", last_checked_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", row.id).select().single();
      return data;
    }
  }
  if (!trip) {
    await db.from("dispatches").update({ last_checked_at: new Date().toISOString() }).eq("id", row.id);
    return row;
  }
  const { data } = await db.from("dispatches").update({ ...fromTrip(trip), error: null }).eq("id", row.id).select().single();
  return data ?? row;
}

