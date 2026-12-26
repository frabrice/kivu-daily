import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { bookingMode, chunks, digits, forWhatsApp, guestHello, guestPointer, incoming, type InMsg, linkCode, type OutMsg, type RideCard, sessionIdOf, sha256, signatureOk, waBody } from "./wa.ts";
import { api, FINAL, findByReference, fromTrip, liveKey, places, quote, refreshOne, reverse, said, sandboxReady } from "../_shared/kivuride.ts";
import { appPhone } from "../_shared/appMatch.ts";
import { bookAgain, type BookInput, CALL_CENTER, REACH_US, type Deps, type Event, expired, type Flow, type Loc, type Out, type Result, reprompt, riderName, rwf, startBooking, staffWantsRide, startFromPickup, stepBooking, tripNews, type Who } from "./booking.ts";
import { answer, identify } from "./people.ts";
import { sayWhen } from "./when.ts";
import { isLang, type Lang, pickLang, say } from "./lang.ts";
import { notHeard, transcribe } from "./voice.ts";
import { askPayNumber, cannotPay, cashText, mayAsk, momoFor, notPaid, paidText, payerPhone, payMore, payOffer, readPay, settled, unsureText, waitingText, wantsToPay, wrongFare } from "./pay.ts";
import { receiptLines } from "./receipt-lines.ts";
import { loadBrand } from "../mr-kivu/brand.ts";
import { BUCKET } from "../mr-kivu/files-store.ts";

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
async function askAs(userId: string, email: string, messages: { role: string; content: string }[], attachment: { media_type: string; data: string } | null, booking?: string): Promise<string> {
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
      body: JSON.stringify({ messages, page: "WhatsApp", pageLabel: "WhatsApp", channel: "whatsapp", ...(booking ? { booking } : {}), ...(attachment ? { attachment } : {}) }),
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
  const { data: known } = await admin.from("mr_kivu_wa_contacts").select("lang").eq("wa_phone", m.from).maybeSingle();
  const lang = (known?.lang ?? null) as Lang | null;
  const day = `voice:${m.from}:${kigaliToday()}:`;
  const { count } = await admin.from("mr_kivu_whatsapp_seen").select("message_id", { count: "exact", head: true }).like("message_id", `${day}%`);
  if ((count ?? 0) >= 40) { await sendText(m.from, say(lang).v_rest); return false; }
  await admin.from("mr_kivu_whatsapp_seen").insert({ message_id: day + m.id });
  const f = await media(m.voiceId!);
  const got = f ? await transcribe(Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0)), f.mime || m.voiceMime || "audio/ogg", key, fetch, undefined, () => void sendText(m.from, say(lang).v_listen)) : { ok: false as const, why: "failed" as const };
  if (!got.ok) { await sendText(m.from, notHeard(got.why, lang)); return false; }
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

  // Staff book rides from the same chat, as any rider would. Clear phrases and the
  // booking steps go straight there; for everything else the team assistant
  // understands the wish itself (book_ride), in any language.
  let booking: string | undefined;
  if (canBook(to)) {
    const { data: c } = await admin.from("mr_kivu_wa_contacts").select("flow").eq("wa_phone", to).maybeSingle();
    const flow = (c?.flow ?? null) as Flow | null;
    const open = flow && !expired(flow, { now: () => new Date() } as Deps) ? flow.step : null;
    if (staffWantsRide(m, open) && !(await handlePublic(m, true))) return;
    if (flow && open) booking = open === "dest_text" || open === "dest_pick" ? "choosing where to go" : `going to ${flow.dest?.address ?? "a place already chosen"}${open.startsWith("pickup") ? ", now giving the pickup place" : ""}`;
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
  try { answer = await askAs(p.id, p.email, messages, attachment, booking); }
  catch (e) { console.error("mr-kivu-whatsapp ask", e); answer = "Sorry, I couldn't answer just now. Please try again in a minute."; }

  const out = forWhatsApp(answer, SECRET("KIVU_DAILY_URL") ?? "https://kivu-daily.vercel.app");
  if (out.forms) out.text += "\n\n_I filled in a form for you, but forms can only be saved in Kivu Daily: open Mr. Kivu there and ask me again._";
  if (out.ride && !canBook(to)) return void await sendText(to, bookingSoon());
  await sendText(to, out.text || (out.ride ? say(isLang(out.ride.language) ? out.ride.language : pickLang(m.text, null)).gotYou : "Here you go:"));
  for (const f of out.files) await sendDoc(to, f.url, f.name);
  if (out.ride) await beginRide(m, out.ride);
}

// The team assistant understood that a staff member wants a ride: same steps as any rider.
async function beginRide(m: InMsg, ask: RideCard) {
  const { data: c } = await admin.from("mr_kivu_wa_contacts").select("name, home, lang, flow").eq("wa_phone", m.from).maybeSingle();
  const lang = isLang(ask.language) ? ask.language : pickLang(m.text, c?.lang as Lang | null);
  const who: Who = { phone: m.from, name: (m.name ?? c?.name ?? "").trim(), home: (c?.home ?? null) as Loc | null, lang };
  const d = deps(who);
  const flow = (c?.flow ?? null) as Flow | null;
  const r = await startBooking(who, ask, d, flow && !expired(flow, d) ? flow : null);
  await admin.from("mr_kivu_wa_contacts").upsert({ wa_phone: m.from, name: m.name ?? c?.name ?? null, last_message_at: new Date().toISOString(), flow: r.flow, lang });
  await sendOut(m.from, r.out);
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

type Contact = { wa_phone: string; name: string | null; home: Loc | null; lang: Lang | null; flow: Flow | null; history: { role: "user" | "assistant"; content: string }[]; nudged_at: string | null; blocked: boolean };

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
  if (!b.when && (count ?? 0) >= 2) return { ok: false, error: say(who.lang).twoRides };
  if (b.when) {
    const { count: later } = await admin.from("dispatches").select("id", { count: "exact", head: true }).eq("wa_phone", who.phone).not("status", "in", "(completed,cancelled,failed)").gt("scheduled_pickup_time", new Date().toISOString());
    if ((later ?? 0) >= 5) return { ok: false, error: say(who.lang).fiveRides };
  }
  const id = crypto.randomUUID();
  const ref = `KD-${id.slice(0, 8).toUpperCase()}`;
  const row = {
    id, created_by: null, for_kind: "whatsapp", wa_phone: who.phone,
    client_name: riderName(who.name), client_phone: appPhone(b.callPhone),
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
  console.error("mr-kivu-whatsapp book", r.status, said(r));
  return { ok: false, error: "The app refused the booking" };
}

async function cancelRide(phone: string, id?: string, lang?: Lang | null): Promise<string> {
  const w = say(lang);
  let q = admin.from("dispatches").select("*").eq("wa_phone", phone).not("status", "in", "(completed,cancelled,failed)").order("created_at", { ascending: false }).limit(6);
  if (id) q = admin.from("dispatches").select("*").eq("wa_phone", phone).eq("id", id).limit(1);
  const { data: rows } = await q;
  if (!id && (rows?.length ?? 0) > 1) return `You have ${rows!.length} rides booked:\n${rows!.map((x) => `• ${x.scheduled_pickup_time ? sayWhen(x.scheduled_pickup_time, new Date()) : "now"}, to ${x.destination_address}`).join("\n")}\nTo cancel one, tap "Cancel the ride" under its booking message above.`;
  const row = rows?.[0];
  if (!row) return w.c_none;
  if (["cancelled", "failed", "completed"].includes(row.status)) return w.c_over;
  if (["in_progress", "driver_completed", "passenger_paid"].includes(row.status)) return w.c_in;
  if (!row.platform_trip_id) return w.c_wait;
  const r = await api("POST", `/v2/partner/trips/${row.platform_trip_id}/cancel`, { body: { reason: "Cancelled by the rider on WhatsApp" }, sandbox: row.sandbox });
  if (!r.ok) { console.error("mr-kivu-whatsapp cancel", said(r)); return w.c_fail; }
  await admin.from("dispatches").update({ ...fromTrip(r.body?.data ?? r.body), wa_told: "cancelled" }).eq("id", row.id);
  return w.c_done;
}

// ---------------------------------------------------------------- MoMo and receipts
// The Kivu Ride app charges and confirms; here we ask, follow and tell the rider.
const momoOk = (phone: string) => momoFor(SECRET("WHATSAPP_MOMO"), phone, [SECRET("WHATSAPP_TEST_NUMBERS"), SECRET("WHATSAPP_LIVE_NUMBERS")]);
// deno-lint-ignore no-explicit-any
type Ride = Record<string, any>;
const payPath = (row: Ride) => `/v2/partner/trips/${row.platform_trip_id}/pay`;

async function startPay(to: string, row: Ride, payer: string) {
  if (row.wa_pay_status === "paid") return void await sendText(to, "This ride is already paid ✅ Thank you!");
  if (row.wa_pay_status === "pending" && Date.now() - Date.parse(row.wa_pay_at) < 15 * 60_000) return void await sendText(to, "A MoMo request for this ride is already waiting 📲 Approve that one, or give it a few minutes to run out before trying again. I'll tell you what happens.");
  if (!row.platform_trip_id) return void await sendText(to, cannotPay("off"));
  const { data: asked, error: noLog } = await admin.from("mr_kivu_wa_pay_requests").select("payer_phone").eq("wa_phone", to).gte("created_at", new Date(Date.now() - 24 * 3600_000).toISOString());
  if (noLog) { console.error("mr-kivu-whatsapp pay log", noLog.message); return void await sendText(to, cannotPay("off")); }
  if (!mayAsk((asked ?? []).map((x) => x.payer_phone), payer, to)) return void await sendText(to, cannotPay("slow_down"));
  // Written down before asking: a request can never exist without a trace of it here.
  const at = new Date().toISOString();
  const { data: req, error } = await admin.from("mr_kivu_wa_pay_requests").insert({ dispatch_id: row.id, wa_phone: to, payer_phone: payer, amount: row.fare ?? null }).select("id").single();
  const { error: e2 } = await admin.from("dispatches").update({ wa_pay_status: "pending", wa_pay_amount: row.fare ?? null, wa_pay_at: at }).eq("id", row.id);
  if (error || e2) { console.error("mr-kivu-whatsapp pay save", error?.message ?? e2?.message); return void await sendText(to, cannotPay("off")); }
  const note = (patch: Ride) => admin.from("mr_kivu_wa_pay_requests").update(patch).eq("id", req.id);
  let p = readPay(await api("POST", payPath(row), { body: { phone_number: `0${payer.slice(-9)}` }, sandbox: row.sandbox, timeout: 40_000 }));
  if (p === "unknown") { const again = readPay(await api("GET", payPath(row), { sandbox: row.sandbox })); p = typeof again === "string" ? "unknown" : again; } // it may have gone through
  if (typeof p === "string" && p !== "unknown") { // the app refused, so nobody was asked now
    await note({ result: p });
    await admin.from("dispatches").update({ wa_pay_status: row.wa_pay_status ?? null, wa_pay_at: row.wa_pay_at ?? null }).eq("id", row.id).eq("wa_pay_status", "pending");
    return void await sendText(to, cannotPay(p));
  }
  const known = typeof p === "string" ? null : p;
  await note({ result: known?.status ?? "unknown", reference: known?.ref ?? null, amount: known?.amount ?? row.fare ?? null });
  const mine = { ...row, wa_pay_status: "pending", wa_pay_at: at };
  if (known && known.status !== "pending") return void await checkPay(mine);
  await sendText(to, known ? waitingText(known.amount, payer) : unsureText);
  for (let i = 0; i < 9; i++) { // most people approve within a minute; the every-minute check takes over after that
    await new Promise((ok) => setTimeout(ok, 5000));
    if (await checkPay(mine)) return;
  }
}

/** Asks the app how the payment went. True when it is settled; the rider hears it once. */
async function checkPay(row: Ride): Promise<boolean> {
  const p = readPay(await api("GET", payPath(row), { sandbox: row.sandbox }));
  const status = settled(p, Date.now() - Date.parse(row.wa_pay_at));
  // Money can arrive after we said it failed: keep looking for an hour, and only "paid" is news then.
  const late = row.wa_pay_status !== "pending";
  if (!status || (late && status !== "paid")) return false;
  const { data: mine } = await admin.from("dispatches").update({ wa_pay_status: status, ...(typeof p === "string" ? {} : { wa_pay_amount: p.amount ?? row.fare, wa_pay_ref: p.ref }) })
    .eq("id", row.id).in("wa_pay_status", late ? ["failed", "expired", "unknown"] : ["pending"]).select().maybeSingle();
  if (!mine) return true; // the other check already told them
  if (typeof p !== "string" && p.ref) await admin.from("mr_kivu_wa_pay_requests").update({ result: status }).eq("reference", p.ref);
  if (status === "paid") {
    await sendText(row.wa_phone, paidText(mine.wa_pay_amount) + (late ? "\n\nIt arrived late. If you already gave the driver cash, tell the Call Center so they can ask for a refund: " + REACH_US + "." : ""));
    await sendReceipt(row.wa_phone, mine);
  } else if (status === "unknown") await sendText(row.wa_phone, `I still can't confirm this MoMo payment 🤔 If money left your account, don't pay again: ${REACH_US} and they'll check it.`);
  else await sendOut(row.wa_phone, [notPaid(row.id, status as "failed" | "expired")]);
  return true;
}

async function sendReceipt(to: string, row: Ride): Promise<boolean> {
  const lines = receiptLines(row);
  if (!lines) return false;
  try {
    const { renderReceipt } = await import("./receipt.ts"); // the PDF code loads only when needed
    const bytes = await renderReceipt(lines, await loadBrand(admin));
    const path = `${row.id}/${Date.now()}-receipt.pdf`, name = `Kivu-Ride-receipt-${lines.number}.pdf`;
    const up = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: "application/pdf", upsert: false });
    if (up.error) throw up.error;
    const link = await admin.storage.from(BUCKET).createSignedUrl(path, 3600, { download: name });
    if (!link.data?.signedUrl) throw link.error;
    return await sendDoc(to, link.data.signedUrl, name);
  } catch (e) { console.error("mr-kivu-whatsapp receipt", e); return false; }
}
async function lastReceipt(to: string, id?: string): Promise<string> {
  let q = admin.from("dispatches").select("*").eq("wa_phone", to).or("status.eq.completed,wa_pay_status.eq.paid").order("created_at", { ascending: false }).limit(1);
  if (id) q = q.eq("id", id);
  const { data } = await q.maybeSingle();
  if (!data) return "No finished ride booked here on WhatsApp yet, so there is no receipt.";
  return await sendReceipt(to, data) ? "The receipt is sent as a PDF." : `The receipt could not be made. For help: ${REACH_US}.`;
}

// A case for the Call Center, like one an agent logs (channel WhatsApp).
async function openCase(phone: string, name: string, summary: string, test: boolean): Promise<string | null> {
  const { data, error } = await admin.rpc("mr_kivu_open_case", { p: { phone: `0${phone.slice(-9)}`, name: name || "WhatsApp customer", caller_type: "passenger", category: "fares_payments", priority: "urgent", details: `${test ? "[TEST] " : ""}${summary}` } });
  if (error || !data?.reference) { console.error("mr-kivu-whatsapp case", error?.message); return null; }
  return data.reference;
}

// true = staff wrote something the booking steps did not understand: the team assistant reads it.
async function handlePublic(m: InMsg, staff = false): Promise<boolean | void> {
  const to = m.from;
  const { data: got } = await admin.from("mr_kivu_wa_contacts").select("wa_phone, name, home, lang, flow, history, nudged_at, blocked").eq("wa_phone", to).maybeSingle();
  const c: Contact = (got as Contact | null) ?? { wa_phone: to, name: m.name ?? null, home: null, lang: null, flow: null, history: [], nudged_at: null, blocked: false };
  if (c.blocked) return;
  const save = (patch: Partial<Contact>) => admin.from("mr_kivu_wa_contacts").upsert({ wa_phone: to, name: m.name ?? c.name, last_message_at: new Date().toISOString(), ...patch });
  // The language they write in, remembered for the steps and the ride updates.
  const lang = pickLang(m.text, c.lang);
  await save(lang !== c.lang ? { lang } : {});
  const who: Who = { phone: to, name: (m.name ?? c.name ?? "").trim(), home: c.home, lang };
  const words = say(lang);
  const d = deps(who);
  const reply = m.reply?.id ?? "";

  // Buttons that work without a booking in progress.
  const rate = /^rate:([0-9a-f-]{36}):([1-5])$/.exec(reply);
  if (rate) {
    const n = Number(rate[2]);
    await admin.from("dispatches").update({ rider_rating: n }).eq("id", rate[1]).eq("wa_phone", to);
    if (n <= 2) { await save({ flow: { step: "feedback", dispatchId: rate[1], at: new Date().toISOString() } }); return void await sendText(to, words.sorryRate); }
    return void await sendOut(to, [{ type: "buttons", body: n === 5 ? words.five : words.thanksRate, buttons: [{ id: `receipt:${rate[1]}`, title: words.receipt }] }]);
  }
  if (/^receipt:[0-9a-f-]{36}$/.test(reply)) { const got = await lastReceipt(to, reply.slice(8)); return void (got.startsWith("The receipt is sent") || await sendText(to, got)); }
  const pay = /^pay:([0-9a-f-]{36}):(me|other|cash|more|wrong)$/.exec(reply);
  if (pay || (momoOk(to) && wantsToPay(m.text))) {
    let q = admin.from("dispatches").select("*").eq("wa_phone", to).order("created_at", { ascending: false }).limit(1);
    q = pay ? q.eq("id", pay[1]) : q.eq("status", "driver_completed");
    const { data: ride } = await q.maybeSingle();
    if (!ride) return void await sendText(to, "I don't see a finished ride waiting to be paid. You can pay here when the ride ends 🙂");
    const want = pay?.[2];
    if (want === "cash") return void await sendText(to, cashText(ride.wa_pay_status === "pending"));
    if (want === "wrong") return void await sendText(to, wrongFare(await openCase(to, who.name, `Says the fare looks wrong (${rwf(ride.fare ?? ride.estimated_fare)}, estimate ${rwf(ride.estimated_fare)}). Ride ${ride.partner_reference}: ${ride.pickup_address} to ${ride.destination_address}, driver ${ride.driver_name ?? "unknown"}. Not paid by MoMo yet.`, !!ride.sandbox)));
    if (want === "more") return void await sendOut(to, [payMore(ride.id)]);
    if (!momoOk(to)) return void await sendText(to, cannotPay("off"));
    const from = payerPhone(to);
    if (want === "other" || !from) { await save({ flow: { step: "pay_text", dispatchId: ride.id, at: new Date().toISOString() } }); return void await sendText(to, askPayNumber); }
    return void await startPay(to, ride, from);
  }
  const cancel = /^cancel:([0-9a-f-]{36})$/.exec(reply);
  if (cancel) return void await sendText(to, await cancelRide(to, cancel[1], lang));
  const again = /^again:([0-9a-f-]{36})$/.exec(reply);
  if (again) {
    if (!canBook(to)) return void await sendText(to, bookingSoon());
    const { data: r } = await admin.from("dispatches").select("*").eq("id", again[1]).eq("wa_phone", to).maybeSingle();
    if (!r) return void await sendText(to, words.whereTo);
    const res = await bookAgain({ address: r.pickup_address, lat: r.pickup_lat, lng: r.pickup_lng }, { address: r.destination_address, lat: r.destination_lat, lng: r.destination_lng }, d, lang ?? undefined);
    await save({ flow: res.flow, flow_at: new Date().toISOString() } as Partial<Contact>);
    return void await sendOut(to, res.out);
  }

  // A booking in progress: the next answer belongs to it.
  let flow = c.flow && !expired(c.flow, d) ? c.flow : null;
  let missed: Result | null = null;
  const ev: Event | null = m.reply ? { kind: "reply", id: m.reply.id, title: m.reply.title } : m.location ? { kind: "location", ...m.location } : m.text ? { kind: "text", text: m.text } : null;
  if (flow?.step === "pay_text") {
    const from = m.text ? payerPhone(m.text) : null;
    if (from) {
      await save({ flow: null });
      const { data: ride } = await admin.from("dispatches").select("*").eq("id", flow.dispatchId!).eq("wa_phone", to).maybeSingle();
      return void (ride ? await startPay(to, ride, from) : await sendText(to, cannotPay("closed")));
    }
    if (m.text && /\d{5,}/.test(m.text.replace(/\s/g, ""))) return void await sendText(to, `${cannotPay("bad_phone")} ${askPayNumber}`);
    await save({ flow: null });
    flow = null;
  }
  if (flow?.step === "feedback") {
    if (m.text?.trim()) {
      await admin.from("dispatches").update({ rider_feedback: m.text.trim().slice(0, 1000) }).eq("id", flow.dispatchId!).eq("wa_phone", to);
      await save({ flow: null });
      return void await sendText(to, words.gotFeedback);
    }
    flow = null;
  }
  if (flow && ev) {
    const r = await stepBooking(who, flow, ev, d);
    if (r.handled) { await save({ flow: r.flow }); return void await sendOut(to, r.out); }
    missed = r.missed ? r : null;
    // Staff: the team assistant reads it, unless it is plainly about the ride.
    if (staff && !staffWantsRide(m, null)) return true;
  } else if (!flow && m.location) {
    if (!canBook(to)) return void await sendText(to, bookingSoon());
    const { lat, lng, name, address } = m.location;
    if (lat < -2.95 || lat > -0.95 || lng < 28.75 || lng > 31) return void await sendText(to, words.outside);
    const pickup: Loc = { address: [name, address].filter(Boolean).join(", ") || await reverse(lat, lng), lat, lng };
    const r = startFromPickup(who, pickup, d);
    await save({ flow: r.flow });
    return void await sendOut(to, r.out);
  } else if (reply && !flow) {
    return void await sendText(to, words.timedOut);
  }

  // Free chat (and questions in the middle of a booking).
  if (m.mediaId || (!m.text && !m.location)) return void await sendText(to, words.textOnly);
  const question = (m.text ?? "").trim().slice(0, 1500);
  if (!question) return;
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { count } = await admin.from("mr_kivu_wa_log").select("id", { count: "exact", head: true }).eq("wa_phone", to).gte("created_at", since);
  if ((count ?? 0) >= DAILY_LIMIT() && missed) return void await sendOut(to, missed.out);
  if ((count ?? 0) >= DAILY_LIMIT()) return void await sendText(to, words.rest);

  void typing(m.id);
  const person = await identify(admin, to, m.name ?? c.name ?? undefined, c.home);
  let flowOut: Out[] = [];
  let newFlow: Flow | null | undefined;
  let chosen: Lang | null = null; // the language the AI heard, when it differs
  const atPickup = !!flow?.step.startsWith("pickup");
  const missedNote = missed ? ` Their message answers "${atPickup ? "Where should the driver pick you up?" : "Where are we going?"}": if it holds a place, even misspelled or misheard, call book_ride with only that place (corrected) as the ${atPickup ? "pickup" : "destination"}. If it holds none, answer in one line and ask again.` : "";
  const flowNote = flow ? `They are in the middle of booking a ride (step: ${flow.step}). If they want to change the destination or the pickup time, or start over, call book_ride again; if they want to stop, say it's cancelled. Otherwise answer briefly: the booking question is sent again after your reply.${missedNote}` : null;
  const r = await answer({
    db: admin, person,
    startBooking: async (input) => {
      if (!canBook(to)) { newFlow = null; return `Booking on WhatsApp isn't open for this number yet. Tell them warmly it's coming very soon, and to book now in the app (the links are in your facts), or ${REACH_US}.`; }
      if (isLang(input.language)) { who.lang = input.language; chosen = input.language; }
      const res = await startBooking(who, input, d, flow);
      newFlow = res.flow; flowOut = res.out;
      return "NOTHING IS BOOKED YET: the next booking step is sent right after your reply. Reply with one short friendly line only. Never say it is done or booked, and don't repeat the time.";
    },
    cancelRide: () => cancelRide(to, undefined, lang),
    receipt: () => lastReceipt(to),
    momo: momoOk(to),
  }, (c.history ?? []).slice(-8), question, flowNote);

  const text = r.text;
  if (text) await sendText(to, forWhatsApp(text, "https://kivuride.com").text);
  if (newFlow !== undefined) { flow = newFlow; await sendOut(to, flowOut); }
  else if (flow) await sendOut(to, reprompt(flow));
  const history = [...(c.history ?? []), { role: "user" as const, content: question }, { role: "assistant" as const, content: text.slice(0, 1500) }].slice(-10);
  await save({ flow: flow ?? null, history, ...(chosen && chosen !== lang ? { lang: chosen } : {}) });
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
    const payAge = row0.wa_pay_at ? Date.now() - Date.parse(row0.wa_pay_at) : 0;
    if (row0.platform_trip_id && (row0.wa_pay_status === "pending" || (["failed", "expired", "unknown"].includes(row0.wa_pay_status) && payAge < 3600_000))) await checkPay(row0).catch((e) => console.error("mr-kivu-whatsapp pay", e));
    if (FINAL.includes(row0.status) && row0.wa_told === row0.status) continue;
    let row = row0;
    // A ride for later needs no minute-by-minute check until close to its time.
    const every = row.scheduled_pickup_time && Date.parse(row.scheduled_pickup_time) - Date.now() > 45 * 60_000 ? 30 * 60_000 : 20_000;
    if (!FINAL.includes(row.status) && (!row.last_checked_at || Date.now() - Date.parse(row.last_checked_at) > every)) row = (await refreshOne(admin, row).catch(() => row)) ?? row;
    const { data: ct } = await admin.from("mr_kivu_wa_contacts").select("nudged_at, lang").eq("wa_phone", row.wa_phone).maybeSingle();
    const news = tripNews(row, !!ct?.nudged_at, momoOk(row.wa_phone) ? (t, driver) => payOffer(t.id, t.fare ?? t.estimated_fare, driver) : undefined, ct?.lang as Lang | null);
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
