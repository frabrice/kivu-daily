import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { bookingMode, chunks, digits, forWhatsApp, guestHello, guestPointer, incoming, type InMsg, linkCode, type OutMsg, sessionIdOf, sha256, signatureOk, waBody } from "./wa.ts";
import { api, FINAL, findByReference, fromTrip, liveKey, places, quote, refreshOne, reverse, said, sandboxReady } from "../_shared/kivuride.ts";
import { appPhone } from "../_shared/appMatch.ts";
import { bookAgain, type BookInput, CALL_CENTER, REACH_US, type Deps, type Event, expired, type Flow, type Loc, type Out, reprompt, startBooking, staffWantsRide, startFromPickup, stepBooking, tripNews, type Who } from "./booking.ts";
import { answer, identify } from "./people.ts";
import { sayWhen } from "./when.ts";
import { notHeard, transcribe } from "./voice.ts";

// Mr. Kivu on WhatsApp, for staff (20 Dec 2026).
//
// GET  : Meta's webhook check (hub.verify_token = WHATSAPP_VERIFY_TOKEN).
// POST from Meta (signed with WHATSAPP_APP_SECRET): each message from a
//      linked number is answered by the real Mr. Kivu (function mr-kivu),
//      asked AS that staff member through a short sign-in made for that one
//      question (10 minutes, then signed out), so his lookups see exactly what
//      that person may see, the daily limit applies and the question is in
//      the answers log (page "WhatsApp"). Files he makes come back as
//      WhatsApp documents. Unknown numbers get a "team only" reply.
// POST from Kivu Daily (signed-in user): {action: "status" | "start" | "unlink"}
//      to link a number: "start" gives a 6-digit code to send as "LINK 123456".
//
// Secrets: WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_APP_SECRET,
// WHATSAPP_VERIFY_TOKEN, WHATSAPP_NUMBER (shown to staff, e.g. 250788000000).
// Optional: WHATSAPP_REPLY_UNKNOWN=0 (say nothing to unlinked numbers; by default
// they get one cheeky hello a day and the chat is left to the Call Center),
// WHATSAPP_GRAPH_VERSION (default v23.0), KIVU_DAILY_URL
// (default https://kivu-daily.vercel.app). Off (503) until the first four are set.

const SECRET = (k: string) => Deno.env.get(k) || null;
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const CODE_MINUTES = 15;
const SESSION_MINUTES = 10;

const url = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

// ---------------------------------------------------------------- WhatsApp out
const graph = () => `https://graph.facebook.com/${SECRET("WHATSAPP_GRAPH_VERSION") ?? "v23.0"}`;
async function wa(body: Record<string, unknown>) {
  const r = await fetch(`${graph()}/${SECRET("WHATSAPP_PHONE_NUMBER_ID")}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${SECRET("WHATSAPP_TOKEN")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", ...body }),
  });
  if (!r.ok) console.error("mr-kivu-whatsapp send", r.status, (await r.text()).slice(0, 300));
  return r.ok;
}
const sendText = async (to: string, text: string) => { for (const part of chunks(text)) if (part.trim()) await wa({ to, type: "text", text: { body: part, preview_url: false } }); };
const sendDoc = (to: string, link: string, filename: string) => wa({ to, type: "document", document: { link, filename } });
// Blue ticks and "typing…" while he thinks (best effort).
const typing = (id: string) => wa({ status: "read", message_id: id, typing_indicator: { type: "text" } }).catch(() => false);

async function media(id: string): Promise<{ data: string; mime: string } | null> {
  const h = { Authorization: `Bearer ${SECRET("WHATSAPP_TOKEN")}` };
  const meta = await fetch(`${graph()}/${id}`, { headers: h }).then((r) => r.ok ? r.json() : null).catch(() => null);
  if (!meta?.url) return null;
  const bin = await fetch(meta.url, { headers: h }).then((r) => r.ok ? r.arrayBuffer() : null).catch(() => null);
  if (!bin || bin.byteLength > 5_000_000) return null;
  let s = "";
  const u = new Uint8Array(bin);
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return { data: btoa(s), mime: String(meta.mime_type ?? "") };
}

// ---------------------------------------------------------------- asking as the person
// A sign-in for this one question: a magic link made and used here (no email
// is sent), marked as code-checked for 10 minutes so the database lets it
// read, then signed out. It can't do anything Mr. Kivu can't: he only reads.
async function askAs(userId: string, email: string, messages: { role: string; content: string }[], attachment: { media_type: string; data: string } | null): Promise<string> {
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !link?.properties?.hashed_token) throw new Error(`link: ${error?.message}`);
  const pub = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: s, error: e2 } = await pub.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: "magiclink" });
  const token = s?.session?.access_token;
  if (e2 || !token || s.user?.id !== userId) throw new Error(`session: ${e2?.message}`);
  const sid = sessionIdOf(token);
  const now = Date.now();
  if (sid) await admin.from("login_sessions").upsert({ session_id: sid, user_id: userId, verified_at: new Date(now).toISOString(), device: "shared", expires_at: new Date(now + SESSION_MINUTES * 60_000).toISOString() });
  try {
    const r = await fetch(`${url}/functions/v1/mr-kivu`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, apikey: anon, "Content-Type": "application/json" },
      body: JSON.stringify({ messages, page: "WhatsApp", pageLabel: "WhatsApp", channel: "whatsapp", ...(attachment ? { attachment } : {}) }),
    });
    const text = await r.text();
    if (!r.ok) { try { return JSON.parse(text).error ?? "Sorry, I couldn't answer just now."; } catch { return "Sorry, I couldn't answer just now."; } }
    return text;
  } finally {
    if (sid) await admin.from("login_sessions").delete().eq("session_id", sid);
    await admin.auth.admin.signOut(token, "local").catch(() => null);
  }
}

// The last few WhatsApp questions and answers (2 hours), so follow-ups make sense.
async function history(userId: string) {
  const since = new Date(Date.now() - 2 * 3600_000).toISOString();
  const { data } = await admin.from("assistant_questions").select("question, answer").eq("user_id", userId).eq("page", "WhatsApp").gte("created_at", since).order("created_at", { ascending: false }).limit(5);
  return (data ?? []).reverse().filter((r) => r.answer).flatMap((r) => [{ role: "user", content: String(r.question).slice(0, 2000) }, { role: "assistant", content: String(r.answer).slice(0, 2000) }]);
}

const kigaliToday = () => new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);
// A voice note becomes text, and he shows what he heard. false = he already said why not.
async function hear(m: InMsg): Promise<boolean> {
  const key = SECRET("INTRON_API_KEY");
  if (!key) return true; // off: the usual "please type it" answer follows
  void typing(m.id);
  const day = `voice:${m.from}:${kigaliToday()}:`;
  const { count } = await admin.from("mr_kivu_whatsapp_seen").select("message_id", { count: "exact", head: true }).like("message_id", `${day}%`);
  if ((count ?? 0) >= 40) { await sendText(m.from, "My ears need a rest for today 😅 Please type it for me."); return false; }
  await admin.from("mr_kivu_whatsapp_seen").insert({ message_id: day + m.id });
  const f = await media(m.voiceId!);
  const got = f ? await transcribe(Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0)), f.mime || m.voiceMime || "audio/ogg", key, fetch, undefined, () => void sendText(m.from, "Still listening 👂 one moment…")) : { ok: false as const, why: "failed" as const };
  if (!got.ok) { await sendText(m.from, notHeard(got.why)); return false; }
  m.text = got.text; m.type = "text"; m.heard = true;
  await sendText(m.from, `🎤 _${got.text.replace(/_/g, " ")}_`);
  return true;
}

async function handle(m: InMsg) {
  const first = await admin.from("mr_kivu_whatsapp_seen").insert({ message_id: m.id });
  if (first.error) return; // already answered
  const to = m.from;

  // Linking: "LINK 123456" from the number to link.
  const code = linkCode(m.text);
  if (code) {
    const { data: waiting } = await admin.from("mr_kivu_whatsapp").select("profile_id, code_hash, code_expires_at").not("code_hash", "is", null).gt("code_expires_at", new Date().toISOString());
    let match: string | null = null;
    for (const w of waiting ?? []) if (w.code_hash === await sha256(`${w.profile_id}:${code}`)) match = w.profile_id;
    if (!match) return void await sendText(to, "That code isn't right or has expired. In Kivu Daily, open Mr. Kivu, tap \"WhatsApp\" and send the new code.");
    await admin.from("mr_kivu_whatsapp").update({ wa_phone: null }).eq("wa_phone", to).neq("profile_id", match); // a number belongs to one person
    await admin.from("mr_kivu_whatsapp").update({ wa_phone: to, code_hash: null, code_expires_at: null, linked_at: new Date().toISOString() }).eq("profile_id", match);
    const { data: p } = await admin.from("profiles").select("full_name").eq("id", match).maybeSingle();
    const first = String(p?.full_name ?? "").trim().split(/\s+/)[0];
    return void await sendText(to, `Linked! ${first ? `Hi ${first}, ` : ""}this WhatsApp is now connected to your Kivu Daily account. Ask me anything you'd ask me in Kivu Daily: drivers, payments, trips, how to do something, or "make me an Excel of…". 🚗`);
  }

  const { data: link } = await admin.from("mr_kivu_whatsapp").select("profile_id").eq("wa_phone", to).maybeSingle();
  if (m.voiceId && (link || canBook(to)) && !(await hear(m))) return;
  // Customers, drivers and car owners: the full Mr. Kivu once rider booking is
  // open to them (WHATSAPP_RIDERS=live, or a test number).
  if (!link && canBook(to)) return void await handlePublic(m);
  // Until then a rider or driver gets one cheeky hello per Kigali day. Nobody reads
  // this number, so later messages get a short pointer (at most one an hour).
  if (!link) {
    if (SECRET("WHATSAPP_REPLY_UNKNOWN") === "0") return;
    const day = new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);
    const once = await admin.from("mr_kivu_whatsapp_seen").insert({ message_id: `hello:${to}:${day}` });
    if (!once.error) await sendText(to, guestHello(Number(to.slice(-4)) + Number(day.slice(-2))));
    else {
      const hour = await admin.from("mr_kivu_whatsapp_seen").insert({ message_id: `point:${to}:${new Date().toISOString().slice(0, 13)}` });
      if (!hour.error) await sendText(to, guestPointer);
    }
    return;
  }
  const { data: p } = await admin.from("profiles").select("id, email, is_active").eq("id", link.profile_id).maybeSingle();
  if (!p?.email || p.is_active === false) return void await sendText(to, "This account can't use Mr. Kivu right now. Please ask Administration.");
  await admin.from("mr_kivu_whatsapp").update({ last_message_at: new Date().toISOString() }).eq("profile_id", p.id);

  // Staff book rides from the same chat, as any rider would.
  if (canBook(to)) {
    const { data: c } = await admin.from("mr_kivu_wa_contacts").select("flow").eq("wa_phone", to).maybeSingle();
    const flow = (c?.flow ?? null) as Flow | null;
    const open = flow && !expired(flow, { now: () => new Date() } as Deps) ? flow.step : null;
    if (staffWantsRide(m, open)) return void await handlePublic(m);
  }

  let question = (m.text ?? m.caption ?? "").trim();
  let attachment: { media_type: string; data: string } | null = null;
  if (m.mediaId) {
    const ok = m.type === "image" || m.mime === "application/pdf";
    const file = ok ? await media(m.mediaId) : null;
    if (!file) return void await sendText(to, "I can read photos and PDFs up to about 5 MB. For anything else, please type your question.");
    attachment = { media_type: m.type === "image" ? (file.mime || m.mime || "image/jpeg") : "application/pdf", data: file.data };
    if (!question) question = "What is this? Help me with it.";
  }
  if (!question) return void await sendText(to, "I can read text, photos and PDFs. Voice notes and stickers are beyond me, I'm afraid. Please type your question. 🙂");

  void typing(m.id);
  const messages = [...await history(p.id), { role: "user", content: question.slice(0, 4000) }];
  let answer: string;
  try { answer = await askAs(p.id, p.email, messages, attachment); }
  catch (e) { console.error("mr-kivu-whatsapp ask", e); answer = "Sorry, I couldn't answer just now. Please try again in a minute."; }

  const out = forWhatsApp(answer, SECRET("KIVU_DAILY_URL") ?? "https://kivu-daily.vercel.app");
  if (out.forms) out.text += "\n\n_I filled in a form for you, but forms can only be saved in Kivu Daily: open Mr. Kivu there and ask me again._";
  await sendText(to, out.text || "Here you go:");
  for (const f of out.files) await sendDoc(to, f.url, f.name);
}

// ---------------------------------------------------------------- everyone else
// Riders, drivers and car owners (people.ts decides who by the number).
// Booking runs on buttons (booking.ts); the AI handles free chat.
//
// WHATSAPP_RIDERS: "live" = everyone books real rides; "test" (default) =
// only WHATSAPP_TEST_NUMBERS can book, in the sandbox (no real driver is
// sent); others are told booking here is coming and get the app and 6023.
const ridersMode = () => (SECRET("WHATSAPP_RIDERS") ?? "test").toLowerCase();
// WHATSAPP_LIVE_NUMBERS: a few chosen numbers whose rides are real (a real
// driver, a real fare) while everyone else is still in "test".
const whoBooks = (phone: string) => bookingMode(phone, ridersMode(), SECRET("WHATSAPP_TEST_NUMBERS"), SECRET("WHATSAPP_LIVE_NUMBERS"));
const canBook = (phone: string) => whoBooks(phone) !== "none";
const sandboxFor = (phone: string) => whoBooks(phone) === "test";
const sendOut = async (to: string, out: (Out | OutMsg)[]) => { for (const o of out) await wa(waBody(to, o as OutMsg)); };
const DAILY_LIMIT = () => Number(SECRET("MR_KIVU_PUBLIC_DAILY_LIMIT") ?? 40);

type Contact = { wa_phone: string; name: string | null; home: Loc | null; flow: Flow | null; history: { role: "user" | "assistant"; content: string }[]; nudged_at: string | null; blocked: boolean };

function deps(who: Who): Deps {
  return {
    search: (q) => places(admin, q),
    reverse,
    quote: async (p, dst) => (await quote(admin, p, dst)).map((t) => ({ slug: t.slug, name: t.name, fare: t.fare, minutes: t.duration_minutes, km: t.distance_km, error: t.error })),
    book: (b) => bookRide(who, b),
  };
}

// A WhatsApp booking is a Dispatch row (for_kind 'whatsapp', booked by Mr.
// Kivu), sent to the app exactly like the Dispatch page does.
async function bookRide(who: Who, b: BookInput): Promise<{ ok: boolean; error?: string; dispatchId?: string }> {
  const sandbox = sandboxFor(who.phone);
  if (sandbox && !sandboxReady) return { ok: false, error: "Test bookings are off (no sandbox key)" };
  if (!sandbox && !liveKey) return { ok: false, error: "Bookings are off right now" };
  const { count } = await admin.from("dispatches").select("id", { count: "exact", head: true }).eq("wa_phone", who.phone).not("status", "in", "(completed,cancelled,failed)").is("scheduled_pickup_time", null).gte("created_at", new Date(Date.now() - 6 * 3600_000).toISOString());
  if (!b.when && (count ?? 0) >= 2) return { ok: false, error: "You already have 2 rides on the way" };
  if (b.when) {
    const { count: later } = await admin.from("dispatches").select("id", { count: "exact", head: true }).eq("wa_phone", who.phone).not("status", "in", "(completed,cancelled,failed)").gt("scheduled_pickup_time", new Date().toISOString());
    if ((later ?? 0) >= 5) return { ok: false, error: "You already have 5 rides planned" };
  }
  const id = crypto.randomUUID();
  const ref = `KD-${id.slice(0, 8).toUpperCase()}`;
  const row = {
    id, created_by: null, for_kind: "whatsapp", wa_phone: who.phone,
    client_name: (who.name || "WhatsApp rider").slice(0, 80), client_phone: appPhone(b.callPhone),
    pickup_address: b.pickup.address.slice(0, 300), pickup_lat: b.pickup.lat, pickup_lng: b.pickup.lng,
    destination_address: b.dest.address.slice(0, 300), destination_lat: b.dest.lat, destination_lng: b.dest.lng,
    vehicle_type: b.type.slug, payment_method: "cash", scheduled_pickup_time: b.when ?? null,
    estimated_fare: b.type.fare, estimated_distance_km: b.type.km, estimated_duration_minutes: b.type.minutes,
    note: b.callPhone !== who.phone ? `Booked on WhatsApp by ${who.phone}` : "Booked on WhatsApp",
    partner_reference: ref, sandbox, status: "booking",
  };
  const { error } = await admin.from("dispatches").insert(row);
  if (error) { console.error("mr-kivu-whatsapp book insert", error.message); return { ok: false, error: "I couldn't save the booking" }; }
  const payload: Record<string, unknown> = {
    pickup_address: row.pickup_address, pickup_lat: row.pickup_lat, pickup_lng: row.pickup_lng,
    destination_address: row.destination_address, destination_lat: row.destination_lat, destination_lng: row.destination_lng,
    vehicle_type: row.vehicle_type, client_name: row.client_name, client_phone: row.client_phone, payment_method: "cash", partner_reference: ref,
  };
  if (b.when) payload.scheduled_pickup_time = b.when;
  if (sandbox) payload.sandbox_autoplay = true;
  const r = await api("POST", "/v2/partner/trips", { body: payload, sandbox, timeout: 40_000 });
  if (r.ok) { await admin.from("dispatches").update({ ...fromTrip(r.body?.data ?? r.body), wa_told: "requested" }).eq("id", id); return { ok: true, dispatchId: id }; }
  if (r.timedOut || r.status >= 500) {
    const found = await findByReference(ref, sandbox).catch(() => null);
    await admin.from("dispatches").update(found ? { ...fromTrip(found), wa_told: "requested" } : { status: "unknown", error: `The app did not answer (${said(r)}).`, wa_told: "requested", updated_at: new Date().toISOString() }).eq("id", id);
    return { ok: true, dispatchId: id };
  }
  await admin.from("dispatches").update({ status: "failed", error: said(r), wa_told: "failed", updated_at: new Date().toISOString() }).eq("id", id);
  // A rider never sees our own trouble (a refused key, no permission); staff see it in Dispatch.
  if (r.status === 401 || r.status === 403) { console.error("mr-kivu-whatsapp book", r.status, sandbox ? "test key" : "live key", said(r)); return { ok: false, error: "Our booking system is having a moment" }; }
  return { ok: false, error: `The app said: ${said(r)}` };
}

async function cancelRide(phone: string, id?: string): Promise<string> {
  let q = admin.from("dispatches").select("*").eq("wa_phone", phone).not("status", "in", "(completed,cancelled,failed)").order("created_at", { ascending: false }).limit(6);
  if (id) q = admin.from("dispatches").select("*").eq("wa_phone", phone).eq("id", id).limit(1);
  const { data: rows } = await q;
  if (!id && (rows?.length ?? 0) > 1) return `You have ${rows!.length} rides booked:\n${rows!.map((x) => `• ${x.scheduled_pickup_time ? sayWhen(x.scheduled_pickup_time, new Date()) : "now"}, to ${x.destination_address}`).join("\n")}\nTo cancel one, tap "Cancel the ride" under its booking message above.`;
  const row = rows?.[0];
  if (!row) return "There's no WhatsApp ride to cancel.";
  if (["cancelled", "failed", "completed"].includes(row.status)) return "That ride is already over or cancelled 👍";
  if (["in_progress", "driver_completed", "passenger_paid"].includes(row.status)) return "You're already in the car, so it can't be cancelled now 🙂";
  if (!row.platform_trip_id) return `It's still being sent to the drivers. Give me a minute and try again, or ${REACH_US}.`;
  const r = await api("POST", `/v2/partner/trips/${row.platform_trip_id}/cancel`, { body: { reason: "Cancelled by the rider on WhatsApp" }, sandbox: row.sandbox });
  if (!r.ok) return `I couldn't cancel it: ${said(r)}. Please ${REACH_US}.`;
  await admin.from("dispatches").update({ ...fromTrip(r.body?.data ?? r.body), wa_told: "cancelled" }).eq("id", row.id);
  return "Done, your ride is cancelled 👍 Need another one? Just tell me.";
}

async function handlePublic(m: InMsg) {
  const to = m.from;
  const { data: got } = await admin.from("mr_kivu_wa_contacts").select("wa_phone, name, home, flow, history, nudged_at, blocked").eq("wa_phone", to).maybeSingle();
  const c: Contact = (got as Contact | null) ?? { wa_phone: to, name: m.name ?? null, home: null, flow: null, history: [], nudged_at: null, blocked: false };
  if (c.blocked) return;
  const save = (patch: Partial<Contact>) => admin.from("mr_kivu_wa_contacts").upsert({ wa_phone: to, name: m.name ?? c.name, last_message_at: new Date().toISOString(), ...patch });
  await save({});
  const who: Who = { phone: to, name: (m.name ?? c.name ?? "").trim(), home: c.home };
  const d = deps(who);
  const reply = m.reply?.id ?? "";

  // Buttons that work without a booking in progress.
  const rate = /^rate:([0-9a-f-]{36}):([1-5])$/.exec(reply);
  if (rate) {
    const n = Number(rate[2]);
    await admin.from("dispatches").update({ rider_rating: n }).eq("id", rate[1]).eq("wa_phone", to);
    if (n <= 2) { await save({ flow: { step: "feedback", dispatchId: rate[1], at: new Date().toISOString() } }); return void await sendText(to, "Thanks for telling me, and sorry it wasn't great 😔 What went wrong? Write it here and I'll pass it to the team."); }
    return void await sendText(to, n === 5 ? "5 stars! 🌟 Thank you, I'll tell the driver they're a legend 😎" : "Thanks for rating 🙏 See you on the next ride!");
  }
  const cancel = /^cancel:([0-9a-f-]{36})$/.exec(reply);
  if (cancel) return void await sendText(to, await cancelRide(to, cancel[1]));
  const again = /^again:([0-9a-f-]{36})$/.exec(reply);
  if (again) {
    if (!canBook(to)) return void await sendText(to, bookingSoon());
    const { data: r } = await admin.from("dispatches").select("*").eq("id", again[1]).eq("wa_phone", to).maybeSingle();
    if (!r) return void await sendText(to, "Tell me where you're going and I'll find you a ride 🚗");
    const res = await bookAgain({ address: r.pickup_address, lat: r.pickup_lat, lng: r.pickup_lng }, { address: r.destination_address, lat: r.destination_lat, lng: r.destination_lng }, d);
    await save({ flow: res.flow, flow_at: new Date().toISOString() } as Partial<Contact>);
    return void await sendOut(to, res.out);
  }

  // A booking in progress: the next answer belongs to it.
  let flow = c.flow && !expired(c.flow, d) ? c.flow : null;
  const ev: Event | null = m.reply ? { kind: "reply", id: m.reply.id, title: m.reply.title } : m.location ? { kind: "location", ...m.location } : m.text ? { kind: "text", text: m.text } : null;
  if (flow?.step === "feedback") {
    if (m.text?.trim()) {
      await admin.from("dispatches").update({ rider_feedback: m.text.trim().slice(0, 1000) }).eq("id", flow.dispatchId!).eq("wa_phone", to);
      await save({ flow: null });
      return void await sendText(to, "Got it, thank you 🙏 The team will look into it. If it's urgent, call " + CALL_CENTER + ".");
    }
    flow = null;
  }
  if (flow && ev) {
    const r = await stepBooking(who, flow, ev, d);
    if (r.handled) { await save({ flow: r.flow }); return void await sendOut(to, r.out); }
  } else if (!flow && m.location) {
    if (!canBook(to)) return void await sendText(to, bookingSoon());
    const { lat, lng, name, address } = m.location;
    if (lat < -2.95 || lat > -0.95 || lng < 28.75 || lng > 31) return void await sendText(to, "That pin is outside Rwanda 🌍 We only drive in Rwanda for now.");
    const pickup: Loc = { address: [name, address].filter(Boolean).join(", ") || await reverse(lat, lng), lat, lng };
    const r = startFromPickup(who, pickup, d);
    await save({ flow: r.flow });
    return void await sendOut(to, r.out);
  } else if (reply && !flow) {
    return void await sendText(to, "That booking timed out ⏱️ Tell me where you're going and we'll start again.");
  }

  // Free chat (and questions in the middle of a booking).
  if (m.mediaId || (!m.text && !m.location)) return void await sendText(to, m.type === "audio" ? "I can't listen to voice notes yet 🙉 (working on it!) Please type it for me." : "I can only read text for now 🙂 Tell me what you need.");
  const question = (m.text ?? "").trim().slice(0, 1500);
  if (!question) return;
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { count } = await admin.from("mr_kivu_wa_log").select("id", { count: "exact", head: true }).eq("wa_phone", to).gte("created_at", since);
  if ((count ?? 0) >= DAILY_LIMIT()) return void await sendText(to, `I've loved chatting today 😅 but I need a break. To book, use the app. For help, ${REACH_US}.`);

  void typing(m.id);
  const person = await identify(admin, to, m.name ?? c.name ?? undefined, c.home);
  let flowOut: Out[] = [];
  let newFlow: Flow | null | undefined;
  const flowNote = flow ? `They are in the middle of booking a ride (step: ${flow.step}). If they want to change the destination or the pickup time, or start over, call book_ride again; if they want to stop, say it's cancelled. Otherwise answer briefly: the booking question is sent again after your reply.` : null;
  const r = await answer({
    db: admin, person,
    startBooking: async (input) => {
      if (!canBook(to)) { newFlow = null; return `Booking on WhatsApp isn't open for this number yet. Tell them warmly it's coming very soon, and to book now in the app (the links are in your facts), or ${REACH_US}.`; }
      const res = await startBooking(who, input, d, flow);
      newFlow = res.flow; flowOut = res.out;
      return "NOTHING IS BOOKED YET: the next booking step is sent right after your reply. Reply with one short friendly line only. Never say it is done or booked, and don't repeat the time.";
    },
    cancelRide: () => cancelRide(to),
  }, (c.history ?? []).slice(-8), question, flowNote);

  const text = r.text;
  if (text) await sendText(to, forWhatsApp(text, "https://kivuride.com").text);
  if (newFlow !== undefined) { flow = newFlow; await sendOut(to, flowOut); }
  else if (flow) await sendOut(to, reprompt(flow));
  const history = [...(c.history ?? []), { role: "user" as const, content: question }, { role: "assistant" as const, content: text.slice(0, 1500) }].slice(-10);
  await save({ flow: flow ?? null, history });
  await admin.from("mr_kivu_wa_log").insert({
    wa_phone: to, kind: person.kinds.filter((k) => k !== "customer")[0] ?? "customer", question, answer: text, model: r.model,
    tools: r.tools.length ? r.tools : null, input_tokens: r.usage.input, output_tokens: r.usage.output, cache_read_tokens: r.usage.cacheRead, failed: r.failed,
  });
}

const bookingSoon = () => `Booking rides right here on WhatsApp is coming very soon 🔥 For now, book in the Kivu Ride app, or ${REACH_US} 📞`;

// Every minute (pg_cron): check WhatsApp bookings and tell riders what changed.
async function tick(): Promise<number> {
  const ago = new Date(Date.now() - 12 * 3600_000).toISOString();
  const { data } = await admin.from("dispatches").select("*").not("wa_phone", "is", null).or(`created_at.gte.${ago},scheduled_pickup_time.gte.${ago}`);
  let sent = 0;
  for (const row0 of (data ?? [])) {
    if (FINAL.includes(row0.status) && row0.wa_told === row0.status) continue;
    let row = row0;
    // A ride for later needs no minute-by-minute check until close to its time.
    const every = row.scheduled_pickup_time && Date.parse(row.scheduled_pickup_time) - Date.now() > 45 * 60_000 ? 30 * 60_000 : 20_000;
    if (!FINAL.includes(row.status) && (!row.last_checked_at || Date.now() - Date.parse(row.last_checked_at) > every)) row = (await refreshOne(admin, row).catch(() => row)) ?? row;
    const { data: ct } = await admin.from("mr_kivu_wa_contacts").select("nudged_at").eq("wa_phone", row.wa_phone).maybeSingle();
    const news = tripNews(row, !!ct?.nudged_at);
    if (!news) continue;
    await sendOut(row.wa_phone, news.out);
    await admin.from("dispatches").update({ wa_told: news.told }).eq("id", row.id);
    if (news.nudge) await admin.from("mr_kivu_wa_contacts").update({ nudged_at: new Date().toISOString() }).eq("wa_phone", row.wa_phone);
    sent++;
  }
  return sent;
}

// ---------------------------------------------------------------- Kivu Daily: link a number
async function fromApp(req: Request, db: SupabaseClient): Promise<Response> {
  const asUser = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false } });
  const { data: { user } } = await asUser.auth.getUser();
  if (!user) return json({ error: "Sign in first." }, 401);
  const body = await req.json().catch(() => ({})) as { action?: string };
  const number = digits(SECRET("WHATSAPP_NUMBER"));
  const ready = !!(SECRET("WHATSAPP_TOKEN") && SECRET("WHATSAPP_PHONE_NUMBER_ID") && SECRET("WHATSAPP_APP_SECRET") && number);
  const { data: row } = await db.from("mr_kivu_whatsapp").select("wa_phone, linked_at").eq("profile_id", user.id).maybeSingle();
  const status = { ready, number: number || null, linked: !!row?.wa_phone, phone_end: row?.wa_phone ? row.wa_phone.slice(-3) : null, linked_at: row?.linked_at ?? null };
  if (body.action === "unlink") {
    await db.from("mr_kivu_whatsapp").update({ wa_phone: null, code_hash: null, code_expires_at: null, linked_at: null }).eq("profile_id", user.id);
    return json({ ...status, linked: false, phone_end: null });
  }
  if (body.action === "start") {
    if (!ready) return json({ ...status, error: "Mr. Kivu's WhatsApp number isn't connected yet. Administration is setting it up." }, 503);
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
    const expires = new Date(Date.now() + CODE_MINUTES * 60_000).toISOString();
    await db.from("mr_kivu_whatsapp").upsert({ profile_id: user.id, code_hash: await sha256(`${user.id}:${code}`), code_expires_at: expires });
    return json({ ...status, code, expires_at: expires, link: `https://wa.me/${number}?text=${encodeURIComponent(`LINK ${code}`)}` });
  }
  return json(status);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const u = new URL(req.url);
  if (req.method === "GET") {
    const want = SECRET("WHATSAPP_VERIFY_TOKEN");
    if (want && u.searchParams.get("hub.mode") === "subscribe" && u.searchParams.get("hub.verify_token") === want) return new Response(u.searchParams.get("hub.challenge") ?? "", { status: 200 });
    return new Response("forbidden", { status: 403 });
  }
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  // pg_cron, every minute: tell WhatsApp riders about their trips.
  const cron = req.headers.get("x-cron-secret");
  if (cron) {
    const want = SECRET("NOTIFICATIONS_CRON_SECRET");
    if (!want || cron !== want) return json({ error: "Unauthorized" }, 401);
    if (!SECRET("WHATSAPP_TOKEN") || !SECRET("WHATSAPP_PHONE_NUMBER_ID")) return json({ ok: true, off: true });
    return json({ ok: true, sent: await tick() });
  }

  // Meta's webhook carries a signature; the app sends a user token instead.
  const sig = req.headers.get("x-hub-signature-256");
  if (!sig) return await fromApp(req, admin);

  const secret = SECRET("WHATSAPP_APP_SECRET");
  if (!secret || !SECRET("WHATSAPP_TOKEN") || !SECRET("WHATSAPP_PHONE_NUMBER_ID")) return json({ error: "not set up" }, 503);
  const raw = await req.text();
  if (!(await signatureOk(raw, sig, secret))) return json({ error: "bad signature" }, 401);
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return json({ ok: true }); }
  // Answer Meta at once; Mr. Kivu replies in the background (he can take a minute).
  const work = Promise.all(incoming(payload as Record<string, unknown>).map((m) => handle(m).catch((e) => console.error("mr-kivu-whatsapp", e))));
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(work); else await work;
  return json({ ok: true });
});
