import { createClient, SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { appPhone, phoneKey } from "../_shared/appMatch.ts";
import { api, Any, findByReference, fromLink, fromTrip, inRwanda, liveKey, num, places, quote, refreshOne, reverse, said, sandboxReady, Stop, trimTo, vehicleTypes } from "../_shared/kivuride.ts";

// Dispatch (migration 20261101100000, page /dispatch): anyone on the team
// books a Kivu Ride trip for a caller, a friend or family member.
//
// The booking goes through the app's partner booking API
// (POST /v2/partner/trips): the app offers the trip to the nearest drivers
// and the first to accept takes it. Every booking is a row in `dispatches`
// with who made it; "status" (the page, every few seconds) and "refresh"
// (pg_cron, every minute) copy what the app says onto it: driver, car,
// trip code, status, final fare.
//
// Places: our own trips' addresses first (dispatch_known_places), then
// OpenStreetMap (Photon search, Nominatim for a dropped pin). A Google Maps
// or WhatsApp location link pasted by the agent is read for its coordinates.
//
// Every booking is real. The MD can tick "test" to book with the sandbox
// key (kr_test_): a test driver plays the trip through and nobody is sent.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey, x-cron-secret",
};
const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const cronSecret = Deno.env.get("NOTIFICATIONS_CRON_SECRET");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

interface Who { id: string; md: boolean; dept: string }

async function book(db: SupabaseClient, who: Who, b: Any) {
  const sandbox = b.test === true;
  if (sandbox && !who.md) throw new Stop("Only Administration can make test bookings.");
  if (sandbox && !sandboxReady) throw new Stop("The sandbox key is not set, so test bookings are off.");
  if (!sandbox && !liveKey) throw new Stop("The live key is not set: bookings are off.");

  const name = trimTo(b.client_name, 80);
  const phoneDigits = phoneKey(b.client_phone);
  const email = trimTo(b.client_email, 120) || null;
  const pu = b.pickup ?? {}, de = b.destination ?? {};
  const forKind = ["hotline", "whatsapp", "friend_family", "company", "other"].includes(b.for_kind) ? b.for_kind : "hotline";
  const pay = b.payment_method === "mobile_money" ? "mobile_money" : "cash";
  if (name.length < 2) throw new Stop("Write the client's name.");
  if (phoneDigits.length !== 9 || !/^7[2389]/.test(phoneDigits)) throw new Stop("Write a Rwanda phone number, like 0788 123 456.");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Stop("That email address does not look right.");
  for (const [p, l] of [[pu, "pickup"], [de, "destination"]] as const) {
    if (!trimTo(p.address, 300) || !Number.isFinite(num(p.lat)) || !Number.isFinite(num(p.lng))) throw new Stop(`Choose the ${l} from the list, the map or a link.`);
    if (!inRwanda(num(p.lat), num(p.lng))) throw new Stop(`The ${l} is outside Rwanda.`);
  }
  const types = await vehicleTypes();
  const vt = types.find((t) => t.slug === b.vehicle_type);
  if (!vt) throw new Stop("Choose the car type.");

  let scheduled: string | null = null;
  if (b.scheduled_pickup_time) {
    const raw = String(b.scheduled_pickup_time);
    const at = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(raw) ? raw : `${raw}+02:00`);
    if (Number.isNaN(at.getTime())) throw new Stop("The pickup time is not a date.");
    if (at.getTime() < Date.now() + 10 * 60_000) throw new Stop("A pickup for later must be at least 10 minutes from now. For now, choose Now.");
    if (at.getTime() > Date.now() + 14 * 86_400_000) throw new Stop("Book at most 14 days ahead.");
    scheduled = at.toISOString();
  }

  // The same person booked for the same phone a moment ago and it is still running: ask first.
  if (!b.confirm_again) {
    const { data: recent } = await db.from("dispatches").select("id, client_name, status, created_at, client_phone")
      .gte("created_at", new Date(Date.now() - 15 * 60_000).toISOString()).not("status", "in", "(completed,cancelled,failed)");
    const same = ((recent ?? []) as Any[]).find((r) => phoneKey(r.client_phone) === phoneDigits);
    if (same) return { ok: false, again: true, error: `${same.client_name} already has a trip booked ${Math.max(1, Math.round((Date.now() - Date.parse(same.created_at)) / 60000))} min ago that is still running. Book another one anyway?` };
  }

  const { data: shift } = await db.from("call_center_shifts").select("id").eq("agent_id", who.id).eq("status", "open").maybeSingle();
  const id = crypto.randomUUID();
  const ref = `KD-${id.slice(0, 8).toUpperCase()}`;
  const row = {
    id, created_by: who.id, shift_id: shift?.id ?? null, for_kind: forKind,
    client_name: name, client_phone: appPhone(b.client_phone), client_email: email,
    pickup_address: trimTo(pu.address, 300), pickup_lat: num(pu.lat), pickup_lng: num(pu.lng),
    destination_address: trimTo(de.address, 300), destination_lat: num(de.lat), destination_lng: num(de.lng),
    vehicle_type: vt.slug, payment_method: pay, scheduled_pickup_time: scheduled, note: trimTo(b.note, 500) || null,
    estimated_fare: Number.isFinite(num(b.estimate?.fare)) ? num(b.estimate.fare) : null,
    estimated_distance_km: Number.isFinite(num(b.estimate?.distance_km)) ? num(b.estimate.distance_km) : null,
    estimated_duration_minutes: Number.isFinite(num(b.estimate?.duration_minutes)) ? num(b.estimate.duration_minutes) : null,
    nearby_drivers: Number.isFinite(num(b.nearby_drivers)) ? num(b.nearby_drivers) : null,
    partner_reference: ref, sandbox, status: "booking",
  };
  const { error: insErr } = await db.from("dispatches").insert(row);
  if (insErr) throw new Error(insErr.message);

  const payload: Record<string, unknown> = {
    pickup_address: row.pickup_address, pickup_lat: row.pickup_lat, pickup_lng: row.pickup_lng,
    destination_address: row.destination_address, destination_lat: row.destination_lat, destination_lng: row.destination_lng,
    vehicle_type: row.vehicle_type, client_name: row.client_name, client_phone: row.client_phone, payment_method: pay, partner_reference: ref,
  };
  if (email) payload.client_email = email;
  if (scheduled) payload.scheduled_pickup_time = scheduled;
  if (sandbox) payload.sandbox_autoplay = true;
  // Never sent twice: a booking with no answer is looked up by its reference instead.
  const r = await api("POST", "/v2/partner/trips", { body: payload, sandbox, timeout: 40_000 });
  if (r.ok) {
    const { data } = await db.from("dispatches").update(fromTrip(r.body?.data ?? r.body)).eq("id", id).select().single();
    return { ok: true, dispatch: data };
  }
  if (r.timedOut || r.status >= 500) {
    const found = await findByReference(ref, sandbox).catch(() => null);
    if (found) {
      const { data } = await db.from("dispatches").update(fromTrip(found)).eq("id", id).select().single();
      return { ok: true, dispatch: data };
    }
    const { data } = await db.from("dispatches").update({ status: "unknown", error: `The app did not answer (${said(r)}). Kivu Daily keeps checking; do not book again yet.`, updated_at: new Date().toISOString() }).eq("id", id).select().single();
    return { ok: true, dispatch: data };
  }
  const { data } = await db.from("dispatches").update({ status: "failed", error: said(r), updated_at: new Date().toISOString() }).eq("id", id).select().single();
  return { ok: false, error: `The app refused the booking: ${said(r)}`, dispatch: data };
}

async function cancel(db: SupabaseClient, who: Who, id: string, reason: string) {
  const { data: row } = await db.from("dispatches").select("*").eq("id", id).maybeSingle();
  if (!row) throw new Stop("Booking not found.");
  if (!(row.created_by === who.id || who.md || who.dept === "call_center")) throw new Stop("Only the person who booked it, the Call Center or Administration can cancel it.");
  if (!row.platform_trip_id) throw new Stop("This booking has no trip in the app to cancel.");
  if (["in_progress", "driver_completed", "completed", "cancelled"].includes(row.status)) throw new Stop("The client is already picked up, or the trip is over: it cannot be cancelled.");
  const why = trimTo(reason, 200) || "Cancelled from Kivu Daily";
  const r = await api("POST", `/v2/partner/trips/${row.platform_trip_id}/cancel`, { body: { reason: why }, sandbox: row.sandbox });
  if (!r.ok) throw new Stop(`The app did not cancel it: ${said(r)}`);
  await db.from("dispatches").update({ ...fromTrip(r.body?.data ?? r.body), cancelled_by_profile: who.id }).eq("id", id);
  const { data } = await db.from("dispatches").select("*").eq("id", id).single();
  return { ok: true, dispatch: data };
}

async function pool<T, R>(items: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await f(items[k]); } }));
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action ?? "");

  if (action === "refresh") {
    if (!cronSecret || req.headers.get("x-cron-secret") !== cronSecret) return json({ error: "Unauthorized" }, 401);
    const { data } = await db.from("dispatches").select("*").not("status", "in", "(completed,cancelled,failed)").gte("created_at", new Date(Date.now() - 3 * 86_400_000).toISOString());
    const rows = (data ?? []) as Any[];
    await pool(rows, 4, (r) => refreshOne(db, r).catch(() => null));
    return json({ ok: true, checked: rows.length });
  }

  // Everyone on the team who is signed in and active.
  const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false } });
  const uid = (await userClient.auth.getUser()).data.user?.id ?? null;
  if (!uid) return json({ error: "Unauthorized" }, 401);
  const { data: p } = await db.from("profiles").select("role, is_active, department:departments(slug)").eq("id", uid).maybeSingle();
  if (!p?.is_active) return json({ error: "Unauthorized" }, 401);
  const who: Who = { id: uid, md: p.role === "managing_director", dept: (p.department as { slug?: string } | null)?.slug ?? "" };

  try {
    switch (action) {
      case "config":
        return json({ ok: true, live: !!liveKey, test: who.md && sandboxReady });
      case "places":
        return json({ ok: true, places: await places(db, String(body.q ?? "")) });
      case "reverse": {
        const lat = num(body.lat), lng = num(body.lng);
        if (!inRwanda(lat, lng)) throw new Stop("That point is outside Rwanda.");
        return json({ ok: true, place: { address: await reverse(lat, lng), lat, lng, source: "pin" } });
      }
      case "link":
        return json({ ok: true, place: await fromLink(String(body.text ?? "").slice(0, 2000)) });
      case "quote": {
        const pu = body.pickup ?? {}, de = body.destination ?? {};
        if (![pu.lat, pu.lng, de.lat, de.lng].every((v) => Number.isFinite(num(v)))) throw new Stop("Choose the pickup and the destination first.");
        return json({ ok: true, types: await quote(db, { lat: num(pu.lat), lng: num(pu.lng) }, { lat: num(de.lat), lng: num(de.lng) }) });
      }
      case "book":
        return json(await book(db, who, body));
      case "status": {
        const { data: row } = await db.from("dispatches").select("*").eq("id", String(body.id ?? "")).maybeSingle();
        if (!row || !(row.created_by === who.id || who.md || who.dept === "call_center")) throw new Stop("Booking not found.");
        return json({ ok: true, dispatch: await refreshOne(db, row) });
      }
      case "cancel":
        return json(await cancel(db, who, String(body.id ?? ""), String(body.reason ?? "")));
      default:
        return json({ ok: false, error: "Unknown action" }, 400);
    }
  } catch (err) {
    if (err instanceof Stop) return json({ ok: false, error: err.message });
    console.error(err);
    return json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
  }
});
