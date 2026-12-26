// Booking a ride on WhatsApp (21 Dec 2026): the steps after "I need a ride".
// Buttons, lists and the location button do the work, not the AI, so each
// step is cheap and predictable. Pure: everything that talks to the world
// comes in `deps`, so booking.test.ts runs under node.
//
// Steps: where to (saved Home, a place name, or a pin) -> pickup (share
// location) -> car type with the fare -> which number the driver calls ->
// confirm -> booked in Dispatch. The rider can type "cancel" at any time.

import { clockNow, fitsWindow, parseWhen, sayWhen, shortWhen, suggestTimes, typeExamples, type When } from "./when.ts";

export type Loc = { address: string; lat: number; lng: number };
export type Option = { slug: string; name: string; fare: number | null; minutes: number | null; km: number | null; error?: string | null };
export type Flow = {
  step: "dest_text" | "dest_pick" | "pickup" | "pickup_pick" | "type" | "phone" | "phone_text" | "confirm" | "when_text" | "pay_text" | "feedback";
  dest?: Loc; pickup?: Loc; options?: Loc[]; types?: Option[]; type?: string; callPhone?: string; dispatchId?: string; at: string;
  when?: string; // pickup time (ISO) for a ride booked for later; empty = now
  later?: boolean; // they want it later but the time isn't settled: ask, never book it for now
};
export type Out =
  | { type: "text"; body: string }
  | { type: "buttons"; body: string; buttons: { id: string; title: string }[] }
  | { type: "list"; body: string; button: string; rows: { id: string; title: string; description?: string }[] }
  | { type: "location_request"; body: string };
export type Event =
  | { kind: "text"; text: string }
  | { kind: "location"; lat: number; lng: number; address?: string; name?: string }
  | { kind: "reply"; id: string; title?: string };
export type BookInput = { name: string; phone: string; callPhone: string; pickup: Loc; dest: Loc; type: Option; when?: string };
export type Deps = {
  search: (q: string) => Promise<Loc[]>;
  reverse: (lat: number, lng: number) => Promise<string>;
  quote: (pickup: Loc, dest: Loc) => Promise<Option[]>;
  book: (b: BookInput) => Promise<{ ok: boolean; error?: string; dispatchId?: string }>;
  now?: () => Date;
};
export type Who = { phone: string; name: string; home: Loc | null };
export type Result = { flow: Flow | null; out: Out[]; handled: boolean };

export const CALL_CENTER = "6023";
export const CALL_CENTER_WHATSAPP = "0799 526 948"; // the agents' own WhatsApp; nobody reads Mr. Kivu's number
export const REACH_US = `WhatsApp our Call Center on ${CALL_CENTER_WHATSAPP} or call ${CALL_CENTER}`;
export const FLOW_MINUTES = 30;
const inRwanda = (lat: number, lng: number) => lat > -2.95 && lat < -0.95 && lng > 28.75 && lng < 31.0;
const cut = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);
export const rwf = (n: number | null | undefined) => (n == null || !Number.isFinite(Number(n)) ? "?" : `${Math.round(Number(n)).toLocaleString("en-US")} RWF`);
const clock = (d: Deps) => d.now?.() ?? new Date();
const nowIso = (d: Deps) => clock(d).toISOString();
// Rwanda mobile: 07[2389]xxxxxxx, with or without +250.
export function rwPhone(s: string): string | null {
  const d = s.replace(/\D/g, "");
  const k = d.slice(-9);
  return (d.length === 9 || d.length === 10 || d.length === 12) && /^7[2389]\d{7}$/.test(k) ? `250${k}` : null;
}
export const localNumber = (p: string) => {
  const d = p.replace(/\D/g, "");
  if (d.length > 10 && !d.startsWith("250")) return `+${d}`; // a number from abroad stays as it is
  return d.length >= 9 ? `0${d.slice(-9)}` : p;
};
const CANCEL = /^\s*(cancel|stop|no|nevermind|never mind|forget it|reka|oya|annuler)\s*[.!]*\s*$/i;

export function expired(flow: Flow | null, d: Deps): boolean {
  if (!flow) return true;
  return (d.now?.() ?? new Date()).getTime() - Date.parse(flow.at) > FLOW_MINUTES * 60_000;
}

// ------------------------------------------------------------------ start
export async function startBooking(who: Who, input: { destination?: string; use_home?: boolean; when?: string; later?: boolean }, d: Deps, current?: Flow | null): Promise<Result> {
  const at = nowIso(d);
  const w = input.when ? parseWhen(input.when, clock(d)) : null;
  // A time we can't use, or "later" without one: the ride is never booked for now by itself.
  const base: Partial<Flow> = w && "at" in w ? { when: w.at } : input.later || input.when ? { later: true } : {};
  const q = (input.destination ?? "").trim();
  // Only the time is new, in a booking that already has everything else: keep it.
  if (current && (current.step === "confirm" || current.step === "when_text") && current.dest && !input.use_home && sameDest(q, current.dest.address) && (input.when || input.later)) {
    return withTime({ ...current, at }, w, d) ?? askWhen({ ...current, at }, d);
  }
  if ((input.use_home || /^(my )?(home|house|murugo|mu rugo)$/i.test(q)) && who.home) return askPickup({ ...base, step: "pickup", dest: who.home, at }, d);
  if (!q) return askWhereTo(who, at, "", base);
  return searchDest(who, q, at, d, base);
}

const sameDest = (q: string, address: string) => !q || address.toLowerCase().includes(q.toLowerCase()) || q.toLowerCase().includes(address.split(",")[0].trim().toLowerCase());

function askWhereTo(who: Who, at: string, prefix = "", base: Partial<Flow> = {}): Result {
  const body = `${prefix}Where are we going? 📍 Type the place (like "Kigali Heights" or "Kimironko market"), or send a pin: 📎 → Location.`;
  const out: Out[] = who.home ? [{ type: "buttons", body, buttons: [{ id: "dest:home", title: "🏠 Home" }] }] : [{ type: "text", body }];
  return { flow: { ...base, step: "dest_text", options: undefined, at }, out, handled: true };
}

async function searchDest(who: Who, q: string, at: string, d: Deps, base: Partial<Flow> = {}): Promise<Result> {
  const found = (await d.search(q).catch(() => [])).filter((p) => inRwanda(p.lat, p.lng)).slice(0, 9);
  if (!found.length) return askWhereTo(who, at, `I couldn't find "${cut(q, 40)}" 🤔 `, base);
  return {
    flow: { ...base, step: "dest_pick", options: found, at },
    out: [{ type: "list", body: `Which "${cut(q, 40)}"? 👇`, button: "Choose the place", rows: [...found.map((p, i) => placeRow(`dest:${i}`, p)), { id: "dest:pin", title: "Not here: I'll send a pin" }] }],
    handled: true,
  };
}

function placeRow(id: string, p: Loc) {
  const [first, ...rest] = p.address.split(", ");
  return { id, title: cut(first || p.address, 24), description: cut(rest.join(", ") || p.address, 72) };
}

// They sent a location before saying anything: that's the pickup; ask where to.
export function startFromPickup(who: Who, pickup: Loc, d: Deps): Result {
  const r = askWhereTo(who, nowIso(d), `Got your location 📍 `);
  return { ...r, flow: { ...r.flow!, pickup } };
}

// "Try again" after a cancelled ride: same places, fresh prices.
export function bookAgain(pickup: Loc, dest: Loc, d: Deps): Promise<Result> {
  return askType({ step: "type", pickup, dest, at: nowIso(d) }, d);
}

function askPickup(flow: Flow, d?: Deps): Result | Promise<Result> {
  if (flow.pickup && d) return askType(flow, d);
  return {
    flow: { ...flow, step: "pickup" },
    out: [{ type: "location_request", body: `Going to *${cut(flow.dest!.address, 80)}* 👌\n\nNow, where should the driver pick you up? Tap the button to send your location 📍 (or type the place).` }],
    handled: true,
  };
}

async function askType(flow: Flow, d: Deps): Promise<Result> {
  const opts = (await d.quote(flow.pickup!, flow.dest!).catch(() => [] as Option[])).filter((o) => !o.error && o.fare != null).slice(0, 10);
  if (!opts.length) return { flow: null, out: [{ type: "text", body: `Hmm, the app couldn't price this trip right now 😕 Please try again in a minute, or ${REACH_US} and they'll book it for you.` }], handled: true };
  const head = opts[0];
  const trip = [head.km != null ? `${Number(head.km).toFixed(1)} km` : null, head.minutes != null ? `about ${Math.round(Number(head.minutes))} min` : null].filter(Boolean).join(", ");
  return {
    flow: { ...flow, step: "type", types: opts },
    out: [{ type: "list", body: `From *${cut(flow.pickup!.address, 60)}* to *${cut(flow.dest!.address, 60)}*${trip ? ` (${trip})` : ""}.\n\nPick your ride 🚗 Prices are estimates; you pay the driver at the end.`, button: "Choose a car", rows: opts.map((o) => ({ id: `type:${o.slug}`, title: cut(o.name, 24), description: `≈ ${rwf(o.fare)}` })) }],
    handled: true,
  };
}

function askPhone(flow: Flow, who: Who): Result {
  // Writing from abroad: the driver needs a Rwanda number to call.
  if (!rwPhone(who.phone)) return { flow: { ...flow, step: "phone_text" }, out: [{ type: "text", body: "Which Rwanda number should the driver call? 📞 Type it like 0788 123 456. It can be yours here, or the person riding." }], handled: true };
  return {
    flow: { ...flow, step: "phone" },
    out: [{ type: "buttons", body: `Should the driver call you on this number (${localNumber(who.phone)})?`, buttons: [{ id: "phone:me", title: "📞 Yes, this one" }, { id: "phone:other", title: "Another number" }] }],
    handled: true,
  };
}

export function summary(flow: Flow, now = new Date()): string {
  const t = flow.types?.find((o) => o.slug === flow.type);
  return [
    `🕒 Pickup: ${flow.when ? `*${sayWhen(flow.when, now)}*` : "now"}`,
    `📍 From: ${cut(flow.pickup!.address, 90)}`,
    `🏁 To: ${cut(flow.dest!.address, 90)}`,
    `🚗 ${t?.name ?? flow.type}: ≈ ${rwf(t?.fare)}, cash or MoMo to the driver`,
    `📞 Driver calls: ${localNumber(flow.callPhone ?? "")}`,
  ].join("\n");
}

const confirmButtons = (flow: Flow) => [
  { id: "book:yes", title: flow.when ? "✅ Book it" : "✅ Book it now" },
  { id: "book:later", title: flow.when ? "🕒 Change the time" : "🕒 For later" },
  { id: "book:no", title: "❌ Cancel" },
];
function askConfirm(flow: Flow, d: Deps): Result {
  if (flow.later && !flow.when) return askWhen(flow, d);
  return {
    flow: { ...flow, step: "confirm" },
    out: [{ type: "buttons", body: `All good? 👇\n\n${summary(flow, clock(d))}`, buttons: confirmButtons(flow) }],
    handled: true,
  };
}

// ------------------------------------------------------------------ each answer
const timeButtons = (times: string[], now: Date) => times.map((x) => ({ id: `when:${x}`, title: shortWhen(x, now) }));
function askWhen(flow: Flow, d: Deps, prefix = ""): Result {
  const now = clock(d);
  return {
    flow: { ...flow, step: "when_text", later: true, when: undefined },
    out: [{ type: "buttons", body: `${prefix}When should the driver pick you up? 🕒 It's ${clockNow(now)} in Kigali now.\n\nTap a time, or type your own, like ${typeExamples(now)}. (Up to 14 days ahead.)`, buttons: timeButtons(suggestTimes(now), now) }],
    handled: true,
  };
}

// What to do with a time they gave. null: it wasn't a time.
function withTime(flow: Flow, w: When, d: Deps): Result | null {
  const now = clock(d);
  if (!w) return null;
  if ("at" in w) return askConfirm({ ...flow, when: w.at, later: undefined }, d);
  if ("choose" in w) return { flow: { ...flow, step: "when_text", later: true, when: undefined }, out: [{ type: "buttons", body: "Just to be sure, which one? 🕒", buttons: timeButtons(w.choose, now) }], handled: true };
  const why = { no_time: "Got the day 👍 What time exactly? ", past: "That time has already passed 😅 ", too_soon: "That's less than 10 minutes away 😅 Type *now* for a ride right away, or pick a later time. ", too_far: "That's more than 14 days away 🔭 " };
  return askWhen(flow, d, why[w.problem]);
}

// A time button. An old one, tapped when its time has gone, asks again.
const tappedTime = (f: Flow, id: string, d: Deps): Result => {
  const iso = id.slice(5);
  return Number.isNaN(Date.parse(iso)) ? askWhen(f, d) : withTime(f, fitsWindow(iso, clock(d)), d)!;
};
const YES = /^\s*(yes|yeah|yep|ok|okay|sure|book( it)?( now)?|confirm|yego|oui|d'accord)\s*(please)?\s*[.!]*\s*$/i;

export async function stepBooking(who: Who, flow: Flow, ev: Event, d: Deps): Promise<Result> {
  if (ev.kind === "text" && CANCEL.test(ev.text) && flow.step !== "feedback") return { flow: null, out: [{ type: "text", body: "No problem, booking cancelled 👍 I'm here whenever you need a ride." }], handled: true };
  if (ev.kind === "reply" && ev.id === "book:no") return { flow: null, out: [{ type: "text", body: "No problem, booking cancelled 👍 I'm here whenever you need a ride." }], handled: true };
  const at = nowIso(d);
  const f: Flow = { ...flow, at };
  const asLoc = async (e: Extract<Event, { kind: "location" }>): Promise<Loc | null> => {
    if (!inRwanda(e.lat, e.lng)) return null;
    const label = [e.name, e.address].filter(Boolean).join(", ");
    const found = label || await d.reverse(e.lat, e.lng).catch(() => "");
    // No name for the spot: say it's the shared pin (the driver gets the exact point anyway).
    return { address: !found || /^-?[\d.]+,\s*-?[\d.]+$/.test(found) ? `Shared pin (${e.lat.toFixed(5)}, ${e.lng.toFixed(5)})` : found, lat: e.lat, lng: e.lng };
  };
  const outside: Result = { flow: f, out: [{ type: "text", body: "That pin is outside Rwanda 🌍 We only drive in Rwanda for now. Send another one?" }], handled: true };

  switch (flow.step) {
    case "dest_text":
    case "dest_pick": {
      if (ev.kind === "reply" && ev.id === "dest:home" && who.home) return askPickup({ ...f, dest: who.home }, d);
      if (ev.kind === "reply" && ev.id === "dest:pin") return { flow: { ...f, step: "dest_text" }, out: [{ type: "text", body: "Send me the pin: tap 📎 → Location → pick the spot on the map 📍" }], handled: true };
      if (ev.kind === "reply" && ev.id.startsWith("dest:")) {
        const p = flow.options?.[Number(ev.id.slice(5))];
        if (p) return askPickup({ ...f, dest: p, options: undefined }, d);
      }
      if (ev.kind === "location") { const p = await asLoc(ev); return p ? askPickup({ ...f, dest: p }, d) : outside; }
      if (ev.kind === "text" && ev.text.trim().length >= 2) return searchDest(who, ev.text.trim(), at, d, f);
      return { flow: f, out: [], handled: false };
    }
    case "pickup":
    case "pickup_pick": {
      if (ev.kind === "location") { const p = await asLoc(ev); return p ? askType({ ...f, pickup: p, options: undefined }, d) : outside; }
      if (ev.kind === "reply" && ev.id.startsWith("pu:")) {
        const p = flow.options?.[Number(ev.id.slice(3))];
        if (p) return askType({ ...f, pickup: p, options: undefined }, d);
      }
      if (ev.kind === "text" && ev.text.trim().length >= 2) {
        const q = ev.text.trim();
        const found = (await d.search(q).catch(() => [])).filter((p) => inRwanda(p.lat, p.lng)).slice(0, 10);
        if (!found.length) return { flow: { ...f, step: "pickup" }, out: [{ type: "location_request", body: `I couldn't find "${cut(q, 40)}" 🤔 Tap the button to send your location instead 📍` }], handled: true };
        return { flow: { ...f, step: "pickup_pick", options: found }, out: [{ type: "list", body: "Where exactly? 👇", button: "Choose pickup", rows: found.map((p, i) => placeRow(`pu:${i}`, p)) }], handled: true };
      }
      return { flow: f, out: [], handled: false };
    }
    case "type": {
      if (ev.kind === "reply" && ev.id.startsWith("type:") && flow.types?.some((o) => o.slug === ev.id.slice(5))) return askPhone({ ...f, type: ev.id.slice(5) }, who);
      return { flow: f, out: [], handled: false };
    }
    case "phone": {
      if (ev.kind === "reply" && ev.id === "phone:me") return askConfirm({ ...f, callPhone: who.phone }, d);
      if (ev.kind === "reply" && ev.id === "phone:other") return { flow: { ...f, step: "phone_text" }, out: [{ type: "text", body: "Type the number the driver should call (like 0788 123 456) 📞" }], handled: true };
      const p = ev.kind === "text" ? rwPhone(ev.text) : null;
      if (p) return askConfirm({ ...f, callPhone: p }, d);
      return { flow: f, out: [], handled: false };
    }
    case "phone_text": {
      const p = ev.kind === "text" ? rwPhone(ev.text) : null;
      if (p) return askConfirm({ ...f, callPhone: p }, d);
      if (ev.kind === "text" && /\d{4}/.test(ev.text)) return { flow: f, out: [{ type: "text", body: "That doesn't look like a Rwandan mobile number 🤔 Try like 0788 123 456." }], handled: true };
      return { flow: f, out: [], handled: false };
    }
    case "when_text": {
      if (ev.kind === "reply" && ev.id === "book:yes") return askWhen(f, d);
      if (ev.kind === "reply" && ev.id === "book:later") return askWhen(f, d);
      if (ev.kind === "reply" && ev.id.startsWith("when:")) return tappedTime(f, ev.id, d);
      if (ev.kind !== "text") return { flow: f, out: [], handled: false };
      if (/^\s*(now|right now|asap|nonaha|maintenant)\s*[.!]*\s*$/i.test(ev.text)) return askConfirm({ ...f, when: undefined, later: undefined }, d);
      const r = ASKS.test(ev.text) ? null : withTime(f, parseWhen(ev.text, clock(d)), d);
      if (r) return r;
      return /\d/.test(ev.text) && !ASKS.test(ev.text) ? askWhen(f, d, "I didn't get that time 🤔 ") : { flow: f, out: [], handled: false };
    }
    case "confirm": {
      if (ev.kind === "reply" && ev.id === "book:later") return askWhen(f, d);
      if (ev.kind === "reply" && ev.id.startsWith("when:")) return tappedTime(f, ev.id, d);
      if (ev.kind === "text") { // "tomorrow 7am" typed instead of the button
        const r = ASKS.test(ev.text) ? null : withTime(f, parseWhen(ev.text, clock(d)), d);
        if (r) return r;
        if (YES.test(ev.text)) return { flow: f, out: [{ type: "buttons", body: `Tap the button to book it 👇\n\n${summary(f, clock(d))}`, buttons: confirmButtons(f) }], handled: true };
      }
      if (ev.kind === "reply" && ev.id === "book:yes") {
        const still = flow.when ? fitsWindow(flow.when, clock(d)) : null;
        if (still && "problem" in still) return askWhen(f, d, "That pickup time has come too close ⏱️ ");
        const type = flow.types?.find((o) => o.slug === flow.type);
        if (!type || !flow.pickup || !flow.dest || !flow.callPhone) return { flow: null, out: [{ type: "text", body: "Something got mixed up on my side 😅 Say \"ride\" and we'll start again." }], handled: true };
        const r = await d.book({ name: who.name, phone: who.phone, callPhone: flow.callPhone, pickup: flow.pickup, dest: flow.dest, type, when: flow.when }).catch((e): { ok: boolean; error?: string; dispatchId?: string } => ({ ok: false, error: String(e?.message ?? e) }));
        if (!r.ok) return { flow: null, out: [{ type: "text", body: `I couldn't book it 😔 ${r.error ? `${cut(r.error, 160).replace(/[.\s]+$/, "")}. ` : ""}Please ${REACH_US} and they'll sort you out.` }], handled: true };
        return {
          flow: null,
          out: [{ type: "buttons", body: flow.when ? laterBooked(flow.when, clock(d)) : "I got you 🙌 Looking for a driver near you right now. The moment someone accepts, I'll send you their name, phone and plate.", buttons: [{ id: `cancel:${r.dispatchId}`, title: "Cancel the ride" }] }],
          handled: true,
        };
      }
      return { flow: f, out: [], handled: false };
    }
    case "pay_text": // answered before the booking steps, in index.ts
    case "feedback":
      return { flow: null, out: [], handled: false };
  }
  return { flow: f, out: [], handled: false };
}

// WhatsApp only lets us write within 24 hours of the rider's last message.
export function laterBooked(when: string, now: Date): string {
  const far = Date.parse(when) - now.getTime() > 23 * 3600_000;
  return `Booked for *${sayWhen(when, now)}* 🙌 I'll start looking for a driver about 15 minutes before, then send you their name, phone and plate.${far ? "\n\nOne small favour: send me a quick \"hi\" that day before the ride. WhatsApp only lets me write to you within 24 hours of your last message 🙏" : ""}`;
}

// The step's question again, when the rider wandered off and the AI answered.
export function reprompt(flow: Flow, d: Deps = {} as Deps): Out[] {
  switch (flow.step) {
    case "type": return [{ type: "list", body: "Whenever you're ready, pick your ride 👇", button: "Choose a car", rows: (flow.types ?? []).map((o) => ({ id: `type:${o.slug}`, title: cut(o.name, 24), description: `≈ ${rwf(o.fare)}` })) }];
    case "phone": return [{ type: "buttons", body: "Should the driver call you on this number?", buttons: [{ id: "phone:me", title: "📞 Yes, this one" }, { id: "phone:other", title: "Another number" }] }];
    case "confirm": return [{ type: "buttons", body: `Shall I book it?\n\n${summary(flow)}`, buttons: confirmButtons(flow) }];
    case "when_text": return askWhen(flow, d).out;
    case "pickup": return [{ type: "location_request", body: "Send me your pickup location when you're ready 📍" }];
    default: return [];
  }
}

// ------------------------------------------------------------------ after booking
export const APP_LINKS = "Android: https://play.google.com/store/apps/details?id=com.thicktek.kivuride\niPhone: https://apps.apple.com/us/app/kivu-ride/id6752255202";
export const NUDGE = `Psst 🤫 the Kivu Ride app does all this faster, and I get a day off 😅 Download it, please 🙏\n\n${APP_LINKS}\n\nPS: parents, ask about *Kivu Kids* (safe school rides 🎒), and for that VIP feeling, *Kivu Prestige* ✨`;

export type Trip = {
  id: string; status: string; wa_told: string | null; driver_name: string | null; driver_phone: string | null;
  vehicle_plate: string | null; vehicle_label: string | null; fare: number | null; estimated_fare: number | null;
  trip_code: string | null; cancelled_by: string | null; error: string | null;
};
const ACCEPTED = ["accepted", "driver_arriving"];

// What to tell the rider about a change in their trip, and the status to remember.
export function tripNews(t: Trip, nudged: boolean, offer?: (t: Trip, driver: string) => Out): { out: Out[]; told: string; nudge: boolean } | null {
  const s = t.status;
  const told = t.wa_told ?? "";
  const first = (t.driver_name ?? "").trim().split(/\s+/)[0] || "Your driver";
  if (ACCEPTED.includes(s) && !ACCEPTED.includes(told) && !["driver_arrived", "in_progress", "completed"].includes(told)) {
    const body = [
      `Driver found! 🎉 *${first}* is on the way.`,
      t.driver_phone ? `📞 ${localNumber(t.driver_phone)}` : null,
      [t.vehicle_label, t.vehicle_plate ? `plate *${t.vehicle_plate}*` : null].filter(Boolean).join(", ") ? `🚗 ${[t.vehicle_label, t.vehicle_plate ? `plate *${t.vehicle_plate}*` : null].filter(Boolean).join(", ")}` : null,
      t.trip_code ? `🔑 Trip code: *${t.trip_code}* (give it to the driver)` : null,
      `${first} will call you in a few minutes.`,
    ].filter(Boolean).join("\n");
    return { out: [{ type: "buttons", body, buttons: [{ id: `cancel:${t.id}`, title: "Cancel the ride" }] }], told: s, nudge: false };
  }
  if (s === "driver_arrived" && told !== "driver_arrived" && !["in_progress", "completed"].includes(told)) {
    return { out: [{ type: "text", body: `${first} is outside 🚗${t.vehicle_plate ? ` Look for *${t.vehicle_plate}*.` : ""}` }], told: s, nudge: false };
  }
  // The ride has ended and is not paid yet: offer MoMo (when it is on), rate later.
  if (offer && s === "driver_completed" && told !== "completed") return told === "driver_completed" ? null : { out: [offer(t, first)], told: s, nudge: false };
  if (["completed", "passenger_paid", "driver_completed"].includes(s) && told !== "completed") {
    const out: Out[] = [{
      type: "list", body: `You made it! 🏁 Fare: *${rwf(t.fare ?? t.estimated_fare)}*. Thanks for riding with Kivu Ride 💚\n\nHow was ${first}?`, button: "Rate the trip",
      rows: [5, 4, 3, 2, 1].map((n) => ({ id: `rate:${t.id}:${n}`, title: "⭐".repeat(n), description: ["", "Bad", "Not great", "OK", "Good", "Excellent"][n] })),
    }];
    if (!nudged) out.push({ type: "text", body: NUDGE });
    return { out, told: "completed", nudge: !nudged };
  }
  if (s === "cancelled" && told !== "cancelled") {
    const byRider = /passenger|rider|partner|client|kivu daily/i.test(t.cancelled_by ?? "");
    if (byRider) return { out: [{ type: "text", body: "Your ride is cancelled 👍 Need another one? Just tell me." }], told: s, nudge: false };
    return { out: [{ type: "buttons", body: "So sorry 😔 the ride was cancelled before pickup. Shall I find you another driver?", buttons: [{ id: `again:${t.id}`, title: "🔁 Yes, try again" }] }], told: s, nudge: false };
  }
  if (s === "failed" && told !== "failed") {
    return { out: [{ type: "text", body: `I couldn't get your ride booked 😔 Please ${REACH_US}, they'll sort you out fast.` }], told: s, nudge: false };
  }
  return null;
}

// Linked staff have both sides of Mr. Kivu on one phone: the team assistant
// and ride booking. This decides which one a message is for. Anything that
// isn't clearly about a ride goes to the team assistant.
const ASKS = /^\s*(how|what|who|which|why|when|where|show|list|give|make|tell|compare|explain|is|are|do|does|did|can|could)\b/i;
const WANTS_RIDE = [
  /^\s*(a\s+)?(ride|taxi|cab)(\s+(please|now))?\s*[.!?]*\s*$/i,
  /\b(need|want|book|order|get|find|call)\s+(me\s+)?(a|an|another|my)\s+(ride|taxi|cab|lift)\b/i,
  /\b(need|want|book|order|get me|find me|call me)\s+(me\s+)?a\s+car\s*([.!?]|$|\b(to|from|now|please|home|at)\b)/i,
  /\b(take|drive)\s+me\s+(home|to)\b|\bpick\s+me\s+up\b/i,
  /\b(gotta|got to|have to|need to|want to|wanna)\s+(get|go)\s+home\b/i,
  /\b(book|schedule|plan|reserve)\s+(me\s+)?(a|an|my)\s+(ride|trip|taxi|car|pickup)\b/i,
  /\b(ndashaka|nkeneye)\s+(imodoka|gutaha|taxi)\b/i,
  /\bje\s+(veux|voudrais)\s+(une\s+course|un\s+taxi|rentrer)\b/i,
];
const MY_RIDE = /\bcancel\s+(my|the)\s+(ride|taxi|booking)\b|\bwhere('?s| is)\s+my\s+(driver|ride|taxi)\b/i;
const TYPED_STEPS = ["pay_text", "when_text", "dest_text", "dest_pick", "pickup", "pickup_pick", "phone", "phone_text", "feedback"];
export function staffWantsRide(m: { text?: string; reply?: unknown; location?: unknown; mediaId?: string }, step: Flow["step"] | null): boolean {
  if (m.reply || m.location) return true; // only the booking side sends buttons or asks for a location
  if (m.mediaId || !m.text) return false;
  const t = m.text.replace(/^\s*(hey|hi|hello|yo)?[\s,]*(mr\.?\s*kivu)?[\s,!.:]*/i, "");
  if (MY_RIDE.test(t)) return true;
  const counting = /^\s*(how|what|who|which|why|show|list|give|make|tell|compare|explain)\b/i.test(t);
  if (!counting && WANTS_RIDE.some((r) => r.test(t))) return true;
  if (!step) return false;
  if (CANCEL.test(t)) return true;
  if (step === "confirm" && !ASKS.test(t) && !/\?\s*$/.test(t)) { // "yes", or a new time, instead of the buttons
    const w = parseWhen(t, new Date());
    return YES.test(t) || !!w && !("problem" in w);
  }
  return TYPED_STEPS.includes(step) && !ASKS.test(t) && !/\?\s*$/.test(t); // an address, a phone number, a comment
}
