import { createClient } from "jsr:@supabase/supabase-js@2";

// Copies KivuRide platform trips into platform_trips (see migration
// 20261016110000). Runs every 2 minutes from pg_cron (x-cron-secret), or
// on demand from the Trips page ("Sync now", any signed-in staff member
// who can see trips). The API key stays here as a secret (KIVURIDE_API_KEY).
//
// The platform's /admin/trips has no "changed since" filter, so a normal
// run re-reads trips created in the last 2 days plus any older trip we
// still have as in progress; every 6 hours (or with { full: true }) it
// re-reads everything. Only rows whose content changed are written, so
// the Trips page isn't flooded with identical updates.
//
// 13 Nov 2026: the full read asked for 500 trips a page and the platform
// answered 502 from 10 Nov (the page grew too big to answer in time); as the
// full read never finished, every run retried it and no trip came in for
// three days. Pages are now 100 trips, and when the full read fails the run
// still reads the last 2 days, so new trips keep coming in; the full read is
// tried again next run and the error stays visible on the Trips page.
//
// Same day, later: even at 100 a page the platform did not answer, and with
// 90-second waits and 3 retries a run was cut off by the time limit before
// it could save anything or say why. Now every run has a time budget: the
// recent trips are read FIRST (from the last good sync, at least 2 days back,
// so a gap like 10-13 Nov is filled), saved, and only then the full re-read
// is tried with the time left. Waits are short (25 s, one retry), so a run
// always ends and records what happened.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey, x-cron-secret",
};
const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const cronSecret = Deno.env.get("NOTIFICATIONS_CRON_SECRET");
// 16 Nov 2026: the old read key (KIVURIDE_API_KEY) was revoked by the app on
// 13 Nov; use the live key first, as Under Management (fleet-sync) does.
const apiKey = Deno.env.get("KIVURIDE_LIVE_API_KEY") || Deno.env.get("KIVURIDE_API_KEY");
const apiBase = Deno.env.get("KIVURIDE_API_URL") || "https://kivuride.onrender.com";

const FINAL = new Set(["completed", "cancelled"]);
const PAGE = 100;
const FULL_EVERY_MS = 6 * 3600_000;
const CAN_SEE = ["call_center", "fleet", "finance", "it"];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// deno-lint-ignore no-explicit-any
type Trip = Record<string, any>;

// The run's time budget (Supabase stops a function after about 150 s).
let deadline = Infinity;
const left = () => deadline - Date.now();

async function api(path: string, attempt = 0): Promise<Trip> {
  if (left() < 5_000) throw new Error(`Out of time this run before ${path.split("?")[0]}`);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.min(25_000, left() - 2_000));
  try {
    const res = await fetch(`${apiBase}${path}`, { headers: { "X-API-Key": apiKey!, Accept: "application/json" }, signal: ctrl.signal });
    if (res.status === 429 || res.status >= 500) {
      if (attempt >= 1 || left() < 15_000) throw new Error(`The Kivu Ride app's server answered ${res.status} on ${path}`);
      await new Promise((r) => setTimeout(r, 2_000));
      return api(path, attempt + 1);
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`KivuRide API ${res.status} on ${path}: ${JSON.stringify(body?.detail ?? body).slice(0, 300)}`);
    return body;
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") {
      if (attempt < 1 && left() > 30_000) return api(path, attempt + 1);
      throw new Error(`The Kivu Ride app's server did not answer in time on ${path}`);
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function listAll(query: string): Promise<{ items: Trip[]; total: number }> {
  const items: Trip[] = [];
  let total = 0;
  // 16 Nov 2026: the app's lists now page with skip & limit (it refuses "page" with 422).
  for (let skip = 0; skip < 200 * PAGE; skip += PAGE) {
    const body = await api(`/admin/trips?limit=${PAGE}&skip=${skip}${query}`);
    const data = body?.data ?? {};
    const got = data.items ?? [];
    items.push(...got);
    total = data.total ?? items.length;
    if (!data.has_next || !got.length) break;
  }
  return { items, total };
}

const digits = (p: string | null | undefined) => {
  const d = (p ?? "").replace(/\D/g, "");
  return d.length >= 9 ? d.slice(-9) : d; // 07xx / +2507xx / 2507xx all end the same
};
const plateKey = (p: string | null | undefined) => (p ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

async function sha(text: string) {
  const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function toRow(t: Trip, match: { driver: Map<string, string>; vehicle: Map<string, string> }) {
  // Never keep the trip code (it starts a ride) or the heavy route lines.
  const { trip_code: _code, suggested_polyline: _sp, driven_polyline: _dp, ...raw } = t;
  const d = t.driver ?? null;
  const rider = t.rider ?? null;
  const riderName = rider?.full_name ?? t.guest_name ?? t.booker_name ?? null;
  const riderPhone = rider?.phone ?? t.guest_phone ?? t.booker_phone ?? null;
  const plate = d?.vehicle_plate ?? null;
  return {
    id: Number(t.id),
    status: String(t.status ?? "unknown"),
    created_at: t.created_at ?? t.requested_at ?? null,
    requested_at: t.requested_at ?? null,
    accepted_at: t.accepted_at ?? null,
    started_at: t.started_at ?? null,
    completed_at: t.completed_at ?? null,
    cancelled_at: t.cancelled_at ?? null,
    is_scheduled: !!t.is_scheduled,
    scheduled_pickup_time: t.scheduled_pickup_time ?? null,
    vehicle_type: t.vehicle_type ?? null,
    passenger_count: num(t.passenger_count),
    pickup_address: t.pickup_address ?? null, pickup_lat: num(t.pickup_lat), pickup_lng: num(t.pickup_lng),
    destination_address: t.destination_address ?? null, destination_lat: num(t.destination_lat), destination_lng: num(t.destination_lng),
    rider_kind: rider ? "app" : t.guest_name || t.guest_phone ? "guest" : t.booker_name ? "booked" : "unknown",
    rider_name: riderName,
    rider_phone: riderPhone,
    platform_driver_id: num(t.driver_id ?? d?.id),
    driver_name: d?.full_name ?? null,
    driver_phone: d?.phone ?? null,
    driver_rating: num(d?.rating),
    vehicle_plate: plate,
    vehicle_label: d ? [d.vehicle_make, d.vehicle_model, d.vehicle_color].filter(Boolean).join(" ") || null : null,
    platform_vehicle_id: num(t.vehicle_id),
    kivu_driver_id: (d?.phone && match.driver.get(digits(d.phone))) || null,
    kivu_vehicle_id: (plate && match.vehicle.get(plateKey(plate))) || null,
    dispatch_method: t.dispatch_method ?? null,
    dispatched_by_admin_id: num(t.dispatched_by_admin_id),
    preferred_driver_id: num(t.preferred_driver_id),
    rejected_driver_count: Array.isArray(t.rejected_driver_ids) ? t.rejected_driver_ids.length : 0,
    estimated_distance_km: num(t.estimated_distance_km), actual_distance_km: num(t.actual_distance_km),
    estimated_duration_minutes: num(t.estimated_duration_minutes), actual_duration_minutes: num(t.actual_duration_minutes),
    base_fare: num(t.base_fare), distance_fare: num(t.distance_fare), time_fare: num(t.time_fare), surge_multiplier: num(t.surge_multiplier),
    waiting_minutes: num(t.total_waiting_minutes), waiting_fee: num(t.waiting_fee),
    extras_total: Array.isArray(t.extra_costs) ? t.extra_costs.reduce((s: number, x: Trip) => s + (Number(x?.amount) || 0), 0) : null,
    total_fare: num(t.total_fare ?? t.fare),
    payment_method: t.payment_method ?? null,
    payment_status: t.payment_status ?? null,
    rider_rating: num(t.user_rating),
    driver_rating_of_rider: num(t.driver_rating),
    rider_feedback: t.user_feedback ?? null,
    driver_feedback: t.driver_feedback ?? null,
    fraud_flag: !!t.fraud_flag,
    code_verified: !!t.code_verified,
    distance_source: t.distance_source ?? null,
    telemetry_status: t.telemetry_status ?? null,
    raw,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeaders });
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const body = await req.json().catch(() => ({}));

  // Auth: the cron secret, or a signed-in member of a team that sees trips.
  const isCron = !!cronSecret && req.headers.get("x-cron-secret") === cronSecret;
  if (!isCron) {
    const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false } });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: "Unauthorized" }, 401);
    const { data: p } = await db.from("profiles").select("role, is_active, department:departments(slug)").eq("id", user.id).maybeSingle();
    const slug = (p?.department as { slug?: string } | null)?.slug ?? "";
    if (!p?.is_active || !(p.role === "managing_director" || CAN_SEE.includes(slug))) return json({ error: "Unauthorized" }, 401);
  }
  if (!apiKey) return json({ error: "KIVURIDE_LIVE_API_KEY is not set" }, 500);

  const started = new Date().toISOString();
  deadline = Date.now() + 115_000;
  const { data: state } = await db.from("platform_sync_state").select("*").eq("key", "trips").maybeSingle();
  await db.from("platform_sync_state").upsert({ key: "trips", last_run_at: started });

  try {
    const { count: have } = await db.from("platform_trips").select("id", { count: "exact", head: true });
    const full = !!body?.full || !have || !state?.last_full_at || Date.now() - Date.parse(state.last_full_at) > FULL_EVERY_MS;

    // 1. Recent trips first: from the last good sync (a day before it), at least 2 days back.
    const byId = new Map<number, Trip>();
    const lastOk = state?.last_ok_at ? Date.parse(state.last_ok_at) : Date.now();
    const since = new Date(Math.min(Date.now() - 2 * 86400_000, lastOk - 86400_000)).toLocaleDateString("en-CA", { timeZone: "Africa/Kigali" });
    for (const t of (await listAll(`&date_from=${since}`)).items) byId.set(Number(t.id), t);
    // Older trips we still have as in progress: read each one again.
    const { data: open } = await db.from("platform_trips").select("id").not("status", "in", "(completed,cancelled)").limit(60);
    for (const o of open ?? []) {
      if (byId.has(Number(o.id)) || left() < 40_000) continue;
      const one = await api(`/admin/trips/${o.id}`).catch(() => null);
      if (one?.data) byId.set(Number(one.data.id), one.data);
    }
    // 1b. Gaps (13 Dec 2026): the app's list leaves some trips out (1513, 1514
    // and 1533 never came back from /admin/trips, though the app shows them).
    // Any trip number missing among the last 400 is read on its own. A number
    // the app doesn't know either is tried 5 times, then left (kept under the
    // "trip_gaps" sync state so it isn't asked every 2 minutes).
    const { data: gapState } = await db.from("platform_sync_state").select("last_error").eq("key", "trip_gaps").maybeSingle();
    const gapTries: Record<string, number> = (() => { try { return JSON.parse(gapState?.last_error ?? "{}"); } catch { return {}; } })();
    const { data: top } = await db.from("platform_trips").select("id").order("id", { ascending: false }).limit(1);
    const maxId = Math.max(Number(top?.[0]?.id ?? 0), ...[...byId.keys()]);
    let gapsFound = 0;
    if (maxId > 0) {
      const { data: near } = await db.from("platform_trips").select("id").gte("id", maxId - 400);
      const have = new Set((near ?? []).map((r) => Number(r.id)));
      const gaps: number[] = [];
      for (let id = maxId; id > maxId - 400 && id > 0; id--) if (!have.has(id) && !byId.has(id) && (gapTries[id] ?? 0) < 5) gaps.push(id);
      for (const id of gaps.slice(0, 15)) {
        if (left() < 45_000) break;
        const one = await api(`/admin/trips/${id}`).catch(() => null);
        if (one?.data?.id) { byId.set(Number(one.data.id), one.data); delete gapTries[id]; gapsFound++; }
        else gapTries[id] = (gapTries[id] ?? 0) + 1;
      }
      await db.from("platform_sync_state").upsert({ key: "trip_gaps", last_run_at: new Date().toISOString(), last_error: JSON.stringify(gapTries).slice(0, 4000), last_changed: gapsFound });
    }

    // 2. The full re-read, when due, with the time left; the recent trips are kept either way.
    let total: number | null = null;
    let fullError: string | null = null;
    let didFull = false;
    if (full) {
      if (left() < 50_000) fullError = "not enough time left this run";
      else {
        try {
          const r = await listAll("");
          for (const t of r.items) byId.set(Number(t.id), t);
          total = r.total; didFull = true;
        } catch (e) {
          fullError = e instanceof Error ? e.message : String(e);
        }
      }
    }
    const trips = [...byId.values()];

    // Match to our own drivers (phone) and cars (plate).
    const [{ data: ds }, { data: vs }] = await Promise.all([
      db.from("drivers").select("id, phone, contract_status, updated_at"),
      db.from("vehicles").select("id, plate_number"),
    ]);
    const driver = new Map<string, string>();
    // Active contracts win over ended ones when a phone appears twice.
    for (const d of (ds ?? []).sort((a, b) => (a.contract_status === "active" ? 1 : 0) - (b.contract_status === "active" ? 1 : 0))) if (d.phone) driver.set(digits(d.phone), d.id);
    const vehicle = new Map<string, string>((vs ?? []).map((v) => [plateKey(v.plate_number), v.id]));

    // Only write what changed.
    const rows = await Promise.all(trips.filter((t) => t?.id).map(async (t) => {
      const row = toRow(t, { driver, vehicle });
      return { ...row, raw_hash: await sha(JSON.stringify(row)) };
    }));
    const existing = new Map<number, { raw_hash: string; status: string; status_changed_at: string }>();
    for (let i = 0; i < rows.length; i += 300) {
      const ids = rows.slice(i, i + 300).map((r) => r.id);
      const { data } = await db.from("platform_trips").select("id, raw_hash, status, status_changed_at").in("id", ids);
      for (const e of data ?? []) existing.set(Number(e.id), { raw_hash: e.raw_hash, status: e.status, status_changed_at: e.status_changed_at });
    }
    const now = new Date().toISOString();
    const changed = rows.filter((r) => existing.get(r.id)?.raw_hash !== r.raw_hash).map((r) => {
      const prev = existing.get(r.id);
      // Every row carries the same columns: a bulk upsert fills a missing
      // column with NULL, not with its default.
      return { ...r, synced_at: now, status_changed_at: prev && prev.status === r.status ? prev.status_changed_at : now };
    });
    for (let i = 0; i < changed.length; i += 200) {
      const { error } = await db.from("platform_trips").upsert(changed.slice(i, i + 200), { onConflict: "id" });
      if (error) throw new Error(`Saving trips: ${error.message}`);
    }
    const statusLog = changed.filter((r) => existing.get(r.id)?.status !== r.status).map((r) => ({ trip_id: r.id, status: r.status, seen_at: now }));
    for (let i = 0; i < statusLog.length; i += 500) await db.from("platform_trip_status_log").insert(statusLog.slice(i, i + 500));

    // 3. Offers (28 Nov 2026, Driver performance): the list has no offers, a trip's detail
    // does. Read each finished trip's detail once, newest first, with the time left;
    // older trips fill in over the next runs. A failed read is tried again next run.
    let offersRead = 0, offersSaved = 0;
    const { data: unread } = await db.from("platform_trips").select("id").in("status", ["completed", "cancelled"]).is("offers_read_at", null).order("created_at", { ascending: false }).limit(40);
    for (const u of unread ?? []) {
      if (left() < 20_000) break;
      const one = await api(`/admin/trips/${u.id}`).catch(() => null);
      if (!one?.data) continue;
      // deno-lint-ignore no-explicit-any
      const offers = (Array.isArray(one.data.offers) ? one.data.offers : []).filter((o: any) => o?.id && o?.offered_at).map((o: any) => ({
        trip_id: Number(u.id), platform_driver_id: Number(o.id), offered_at: o.offered_at, responded_at: o.responded_at ?? null,
        status: String(o.status ?? "unknown"), rejection_reason: o.rejection_reason ?? null, distance_km: num(o.distance_to_pickup_km),
        wave_index: num(o.wave_index), offer_sequence: num(o.offer_sequence), vehicle_type: o.vehicle_type ?? null, plate: o.plate ?? null, driver_name: o.name ?? null,
      }));
      // The same driver can't be offered the same trip twice at the same moment; keep one.
      const unique = [...new Map(offers.map((o: { platform_driver_id: number; offered_at: string }) => [`${o.platform_driver_id}|${o.offered_at}`, o])).values()];
      if (unique.length) {
        const { error } = await db.from("platform_trip_offers").upsert(unique, { onConflict: "trip_id,platform_driver_id,offered_at" });
        if (error) throw new Error(`Saving offers: ${error.message}`);
      }
      await db.from("platform_trips").update({ offers_read_at: new Date().toISOString() }).eq("id", u.id);
      offersRead++; offersSaved += unique.length;
    }

    await db.from("platform_sync_state").upsert({
      key: "trips", last_run_at: started, last_ok_at: new Date().toISOString(), last_changed: changed.length,
      last_error: fullError ? `New trips synced; the full re-read failed: ${fullError}`.slice(0, 500) : null,
      ...(didFull ? { last_full_at: new Date().toISOString(), platform_total: total } : {}),
    });
    return json({ ok: true, full: didFull, fullError, since, gapsFound, read: rows.length, changed: changed.length, new: changed.filter((r) => !existing.has(r.id)).length, offersRead, offersSaved });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db.from("platform_sync_state").upsert({ key: "trips", last_run_at: started, last_error: msg.slice(0, 500) });
    return json({ error: msg }, 502);
  }
});
