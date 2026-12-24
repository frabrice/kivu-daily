import { createClient } from "jsr:@supabase/supabase-js@2";
import { api, inRwanda } from "../_shared/kivuride.ts";
import { appDrivers, liveCars, type AppDriver, type Known, type LiveCar } from "./cars.ts";

// Where every driver of the Kivu Ride app is now, or was last: the map on
// Administration's home (24 Dec 2026). Read from the app when asked and never
// saved here: only the answer of the last 20 seconds is kept in memory.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};
const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const cronSecret = Deno.env.get("NOTIFICATIONS_CRON_SECRET");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

let last: { at: number; body: unknown } | null = null;

// deno-lint-ignore no-explicit-any
async function read(db: any): Promise<{ cars: LiveCar[]; fields: string[] }> {
  const [list, known, trips] = await Promise.all([
    appDrivers((path) => api("GET", path)),
    db.from("platform_driver_status").select("platform_driver_id, full_name, phone, vehicle_plate, kivu_driver_id, last_location_at, last_seen_at"),
    db.from("platform_trips").select("platform_driver_id").not("status", "in", "(completed,cancelled,requested)").not("platform_driver_id", "is", null)
      .gte("created_at", new Date(Date.now() - 6 * 3600_000).toISOString()),
  ]);
  const onTrip = new Set(((trips.data ?? []) as { platform_driver_id: number }[]).map((t) => t.platform_driver_id));
  const cars = liveCars(list as AppDriver[], (known.data ?? []) as Known[], onTrip, inRwanda);
  return { cars, fields: Object.keys(list[0] ?? {}) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // A check from our own database (the cron secret): how many, never who or where.
  const checking = !!cronSecret && req.headers.get("x-cron-secret") === cronSecret;
  if (checking) {
    try {
      const { cars, fields } = await read(db);
      const n = (f: (c: LiveCar) => boolean) => cars.filter(f).length;
      return json({ ok: true, drivers: cars.length, trip: n((c) => c.state === "trip"), online: n((c) => c.state === "online"), with_place: n((c) => c.lat !== null), with_heading: n((c) => c.heading !== null), fields });
    } catch (err) { return json({ error: String(err) }, 502); }
  }

  // Administration only, signed in with the code like every table asks.
  const user = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false } });
  const uid = (await user.auth.getUser()).data.user?.id ?? null;
  if (!uid) return json({ error: "Unauthorized" }, 401);
  const [{ data: p }, { data: codeOk }] = await Promise.all([
    db.from("profiles").select("role, is_active").eq("id", uid).maybeSingle(),
    user.rpc("login_ok"),
  ]);
  if (!p?.is_active || p.role !== "managing_director" || codeOk !== true) return json({ error: "Only Administration sees the live map." }, 403);

  if (last && Date.now() - last.at < 20_000) return json(last.body);
  try {
    const { cars, fields } = await read(db);
    const body = { ok: true, at: new Date().toISOString(), cars };
    // The names of the fields only, to see why when the app stops sending places.
    if (!cars.some((c) => c.lat !== null)) console.error("live-map: no place in", fields.join(","));
    last = { at: Date.now(), body };
    return json(body);
  } catch (err) {
    console.error("live-map", err);
    return json({ error: "The Kivu Ride app did not answer. Trying again shortly." }, 502);
  }
});
