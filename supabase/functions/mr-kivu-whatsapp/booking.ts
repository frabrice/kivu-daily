// Booking a ride on WhatsApp (21 Dec 2026): the steps after "I need a ride".
// Buttons, lists and the location button do the work, not the AI, so each
// step is cheap and predictable. Pure: everything that talks to the world
// comes in `deps`, so booking.test.ts runs under node.
//
// Steps: where to (saved Home, a place name, or a pin) -> pickup (share
// location) -> car type with the fare -> which number the driver calls ->
// confirm -> booked in Dispatch. The rider can type "cancel" at any time.

import { APP_LINKS, type Lang, say } from "./lang.ts";
import { clockNow, fitsWindow, parseWhen, sayWhen, shortWhen, suggestTimes, typeExamples, type When } from "./when.ts";

export type Loc = { address: string; lat: number; lng: number };
// The app wants a name of at least 2 characters; a WhatsApp name can be "F", "." or only emoji.
export const riderName = (name?: string | null) => {
  const n = (name ?? "").replace(/\s+/g, " ").trim();
  const letters = n.match(/[\p{L}\p{N}]/gu) ?? [];
  return !letters.length ? "WhatsApp rider" : letters.length === 1 ? `${letters[0]} (WhatsApp)` : [...n].slice(0, 80).join("").trim();
};

export type Option = { slug: string; name: string; fare: number | null; minutes: number | null; km: number | null; error?: string | null };
export type Flow = {
  step: "dest_text" | "dest_pick" | "pickup" | "pickup_pick" | "type" | "phone" | "phone_text" | "confirm" | "when_text" | "pay_text" | "feedback";
  dest?: Loc; pickup?: Loc; options?: Loc[]; types?: Option[]; type?: string; callPhone?: string; dispatchId?: string; at: string;
  when?: string; // pickup time (ISO) for a ride booked for later; empty = now
  lang?: Lang; // the language of the steps
  pickupText?: string; // a pickup they said in words, still to be chosen from a list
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
export type Who = { phone: string; name: string; home: Loc | null; lang?: Lang | null };
// missed: what they typed as a place was not found, or is a whole sentence. The
// AI reads it (out is only the answer to give if the AI cannot be asked).
export type Result = { flow: Flow | null; out: Out[]; handled: boolean; missed?: string };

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
const CANCEL = /^\s*(cancel|stop|no|nevermind|never mind|forget it|reka|bireke|hagarika|oya|annuler|annule|annulez|non)\s*[.!]*\s*$/i;

export function expired(flow: Flow | null, d: Deps): boolean {
  if (!flow) return true;
  return (d.now?.() ?? new Date()).getTime() - Date.parse(flow.at) > FLOW_MINUTES * 60_000;
}

// ------------------------------------------------------------------ start
export type RideInput = { destination?: string; pickup?: string; use_home?: boolean; when?: string; later?: boolean };
export async function startBooking(who: Who, input: RideInput, d: Deps, current?: Flow | null): Promise<Result> {
  const at = nowIso(d), lang = who.lang ?? current?.lang;
  const w = input.when ? parseWhen(input.when, clock(d)) : null;
  // A time we can't use, or "later" without one: the ride is never booked for now by itself.
  const base: Partial<Flow> = w && "at" in w ? { when: w.at } : input.later || input.when ? { later: true } : {};
  if (lang) base.lang = lang;
  const from = (input.pickup ?? "").trim();
  if (from) base.pickupText = from.slice(0, 120);
  const q = (input.destination ?? "").trim();
  if (current) { // keep what they already gave and are not changing now
    if (!input.when && !input.later) { if (current.when) base.when = current.when; if (current.later) base.later = true; }
    if (!from) { if (current.pickup) base.pickup = current.pickup; if (current.pickupText) base.pickupText = current.pickupText; }
  }
  // Only the time is new, in a booking that already has everything else: keep it.
  if (current && (current.step === "confirm" || current.step === "when_text") && current.dest && !from && !input.use_home && sameDest(q, current.dest.address) && (input.when || input.later)) {
    return withTime({ ...current, at, lang }, w, d) ?? askWhen({ ...current, at, lang }, d);
  }
  // Only the pickup or the time is new: the destination they chose stays.
  if (current?.dest && !input.use_home && sameDest(q, current.dest.address) && (from || input.when || input.later)) return askPickup({ ...base, step: "pickup", dest: current.dest, at }, d);
  if ((input.use_home || /^(my )?(home|house|murugo|mu rugo|maison|chez moi)$/i.test(q)) && who.home) return askPickup({ ...base, step: "pickup", dest: who.home, at }, d);
  if (!q) return askWhereTo(who, at, "", base);
  return searchDest(who, q, at, d, base);
}

const sameDest = (q: string, address: string) => !q || address.toLowerCase().includes(q.toLowerCase()) || q.toLowerCase().includes(address.split(",")[0].trim().toLowerCase());
const found9 = async (d: Deps, q: string) => (await d.search(q).catch(() => [])).filter((p) => inRwanda(p.lat, p.lng)).slice(0, 9);

function askWhereTo(who: Who, at: string, prefix = "", base: Partial<Flow> = {}): Result {
  const w = say(base.lang ?? who.lang);
  const body = `${prefix}${w.whereTo}`;
  const out: Out[] = who.home ? [{ type: "buttons", body, buttons: [{ id: "dest:home", title: w.home }] }] : [{ type: "text", body }];
  return { flow: { ...base, step: "dest_text", options: undefined, at }, out, handled: true };
}

async function searchDest(who: Who, q: string, at: string, d: Deps, base: Partial<Flow> = {}): Promise<Result> {
  const w = say(base.lang ?? who.lang);
  const found = await found9(d, q);
  if (!found.length) return askWhereTo(who, at, w.notFound(cut(q, 40)), base);
  return {
    flow: { ...base, step: "dest_pick", options: found, at },
    out: [{ type: "list", body: w.which(cut(q, 40)), button: w.choosePlace, rows: [...found.map((p, i) => placeRow(`dest:${i}`, p)), { id: "dest:pin", title: w.notHere }] }],
    handled: true,
  };
}

function placeRow(id: string, p: Loc) {
  const [first, ...rest] = p.address.split(", ");
  return { id, title: cut(first || p.address, 24), description: cut(rest.join(", ") || p.address, 72) };
}

// They sent a location before saying anything: that's the pickup; ask where to.
export function startFromPickup(who: Who, pickup: Loc, d: Deps): Result {
  const r = askWhereTo(who, nowIso(d), say(who.lang).gotLocation);
  return { ...r, flow: { ...r.flow!, pickup } };
}

// "Try again" after a cancelled ride: same places, fresh prices.
export function bookAgain(pickup: Loc, dest: Loc, d: Deps, lang?: Lang): Promise<Result> {
  return askType({ step: "type", pickup, dest, at: nowIso(d), ...(lang ? { lang } : {}) }, d);
}

async function askPickup(flow: Flow, d: Deps): Promise<Result> {
  if (flow.pickup) return askType(flow, d);
  const w = say(flow.lang), dest = cut(flow.dest!.address, 80);
  // "From Kigali Heights to Nyamirambo": they only choose which one, no pin needed.
  if (flow.pickupText) {
    const found = await found9(d, flow.pickupText);
    if (found.length) return { flow: { ...flow, step: "pickup_pick", options: found, pickupText: undefined }, out: [{ type: "list", body: w.pickupWhich(dest), button: w.choosePickup, rows: [...found.map((p, i) => placeRow(`pu:${i}`, p)), { id: "pu:pin", title: w.myLocation }] }], handled: true };
  }
  return { flow: { ...flow, step: "pickup", pickupText: undefined }, out: [{ type: "location_request", body: w.pickupAt(dest) }], handled: true };
}

async function askType(flow: Flow, d: Deps): Promise<Result> {
  const opts = (await d.quote(flow.pickup!, flow.dest!).catch(() => [] as Option[])).filter((o) => !o.error && o.fare != null).slice(0, 10);
  const w = say(flow.lang);
  if (!opts.length) return { flow: null, out: [{ type: "text", body: w.noPrice }], handled: true };
  const head = opts[0];
  const trip = [head.km != null ? `${Number(head.km).toFixed(1)} km` : null, head.minutes != null ? w.min(Math.round(Number(head.minutes))) : null].filter(Boolean).join(", ");
  return {
    flow: { ...flow, step: "type", types: opts },
    out: [{ type: "list", body: w.pickRide(cut(flow.pickup!.address, 60), cut(flow.dest!.address, 60), trip ? ` (${trip})` : ""), button: w.chooseCar, rows: opts.map((o) => ({ id: `type:${o.slug}`, title: cut(o.name, 24), description: `≈ ${rwf(o.fare)}` })) }],
    handled: true,
  };
}

function askPhone(flow: Flow, who: Who): Result {
  const w = say(flow.lang);
  // Writing from abroad: the driver needs a Rwanda number to call.
  if (!rwPhone(who.phone)) return { flow: { ...flow, step: "phone_text" }, out: [{ type: "text", body: w.whichNumberAbroad }], handled: true };
  return {
    flow: { ...flow, step: "phone" },
    out: [{ type: "buttons", body: w.callYou(localNumber(who.phone)), buttons: [{ id: "phone:me", title: w.thisOne }, { id: "phone:other", title: w.otherNumber }] }],
    handled: true,
  };
}

export function summary(flow: Flow, now = new Date()): string {
  const t = flow.types?.find((o) => o.slug === flow.type);
  const { sum } = say(flow.lang);
  return [
    `🕒 ${sum.pickup}: ${flow.when ? `*${sayWhen(flow.when, now, flow.lang)}*` : sum.now}`,
    `📍 ${sum.from}: ${cut(flow.pickup!.address, 90)}`,
    `🏁 ${sum.to}: ${cut(flow.dest!.address, 90)}`,
    `🚗 ${t?.name ?? flow.type}: ≈ ${rwf(t?.fare)}, ${sum.pay}`,
    `📞 ${sum.calls}: ${localNumber(flow.callPhone ?? "")}`,
  ].join("\n");
}

const confirmButtons = (flow: Flow) => [
  { id: "book:yes", title: flow.when ? say(flow.lang).bookIt : say(flow.lang).bookNow },
  { id: "book:later", title: flow.when ? say(flow.lang).changeTime : say(flow.lang).forLater },
  { id: "book:no", title: say(flow.lang).cancel },
];
function askConfirm(flow: Flow, d: Deps): Result {
  if (flow.later && !flow.when) return askWhen(flow, d);
  return {
    flow: { ...flow, step: "confirm" },
    out: [{ type: "buttons", body: `${say(flow.lang).allGood}\n\n${summary(flow, clock(d))}`, buttons: confirmButtons(flow) }],
    handled: true,
  };
}

// ------------------------------------------------------------------ each answer
const timeButtons = (times: string[], now: Date, lang?: Lang) => times.map((x) => ({ id: `when:${x}`, title: shortWhen(x, now, lang) }));
function askWhen(flow: Flow, d: Deps, prefix = ""): Result {
  const now = clock(d);
  return {
    flow: { ...flow, step: "when_text", later: true, when: undefined },
    out: [{ type: "buttons", body: `${prefix}${say(flow.lang).whenAsk(clockNow(now, flow.lang), typeExamples(now, flow.lang))}`, buttons: timeButtons(suggestTimes(now), now, flow.lang) }],
    handled: true,
  };
}

// What to do with a time they gave. null: it wasn't a time.
function withTime(flow: Flow, w: When, d: Deps): Result | null {
  const now = clock(d);
  if (!w) return null;
  if ("at" in w) return askConfirm({ ...flow, when: w.at, later: undefined }, d);
  if ("choose" in w) return { flow: { ...flow, step: "when_text", later: true, when: undefined }, out: [{ type: "buttons", body: say(flow.lang).whichTime, buttons: timeButtons(w.choose, now, flow.lang) }], handled: true };
  return askWhen(flow, d, say(flow.lang)[w.problem]);
}

// "Nshaka kujya i Nyamirambo" or a question is for the AI: it is not the name of a place.
const isSentence = (s: string) => s.split(/\s+/).length >= 6 || /\?\s*$/.test(s) || /\b(n(da)?shaka|nkeneye|njyana|unjyane|kujya|ngiye|ndi (?:kuri|i|mu|hafi)|mfatira|i want|i need|i'?m (?:going|at|in|near)|take me|pick me|going to|je veux|je voudrais|je suis|aller|nataka|kwenda|nipeleke|combien|how much|angahe)\b/i.test(s);
// A time button. An old one, tapped when its time has gone, asks again.
const tappedTime = (f: Flow, id: string, d: Deps): Result => {
  const iso = id.slice(5);
  return Number.isNaN(Date.parse(iso)) ? askWhen(f, d) : withTime(f, fitsWindow(iso, clock(d)), d)!;
};
const YES = /^\s*(yes|yeah|yep|ok|okay|sure|book( it)?( now)?|confirm|yego|ni byo|byemeze|emeza|oui|d'accord|réserver?|reservez)\s*(please)?\s*[.!]*\s*$/i;

export async function stepBooking(who: Who, flow: Flow, ev: Event, d: Deps): Promise<Result> {
  const lang = who.lang ?? flow.lang;
  const w = say(lang);
  if (ev.kind === "text" && CANCEL.test(ev.text) && flow.step !== "feedback") return { flow: null, out: [{ type: "text", body: w.stopped }], handled: true };
  if (ev.kind === "reply" && ev.id === "book:no") return { flow: null, out: [{ type: "text", body: w.stopped }], handled: true };
  const at = nowIso(d);
  const f: Flow = { ...flow, at, ...(lang ? { lang } : {}) };
  const asLoc = async (e: Extract<Event, { kind: "location" }>): Promise<Loc | null> => {
    if (!inRwanda(e.lat, e.lng)) return null;
    const label = [e.name, e.address].filter(Boolean).join(", ");
    const found = label || await d.reverse(e.lat, e.lng).catch(() => "");
    // No name for the spot: say it's the shared pin (the driver gets the exact point anyway).
    return { address: !found || /^-?[\d.]+,\s*-?[\d.]+$/.test(found) ? `Shared pin (${e.lat.toFixed(5)}, ${e.lng.toFixed(5)})` : found, lat: e.lat, lng: e.lng };
  };
  const outside: Result = { flow: f, out: [{ type: "text", body: w.outside }], handled: true };

  switch (flow.step) {
    case "dest_text":
    case "dest_pick": {
      if (ev.kind === "reply" && ev.id === "dest:home" && who.home) return askPickup({ ...f, dest: who.home }, d);
      if (ev.kind === "reply" && ev.id === "dest:pin") return { flow: { ...f, step: "dest_text" }, out: [{ type: "text", body: w.sendPin }], handled: true };
      if (ev.kind === "reply" && ev.id.startsWith("dest:")) {
        const p = flow.options?.[Number(ev.id.slice(5))];
        if (p) return askPickup({ ...f, dest: p, options: undefined }, d);
      }
      if (ev.kind === "location") { const p = await asLoc(ev); return p ? askPickup({ ...f, dest: p }, d) : outside; }
      if (ev.kind === "text" && ev.text.trim().length >= 2) {
        const q = ev.text.trim();
        if (isSentence(q)) return { ...askWhereTo(who, at, "", f), handled: false, missed: q };
        const r = await searchDest(who, q, at, d, f);
        return r.flow?.step === "dest_text" ? { ...r, handled: false, missed: q } : r;
      }
      return { flow: f, out: [], handled: false };
    }
    case "pickup":
    case "pickup_pick": {
      if (ev.kind === "location") { const p = await asLoc(ev); return p ? askType({ ...f, pickup: p, options: undefined }, d) : outside; }
      if (ev.kind === "reply" && ev.id.startsWith("pu:")) {
        const p = flow.options?.[Number(ev.id.slice(3))];
        if (p) return askType({ ...f, pickup: p, options: undefined }, d);
      }
      if (ev.kind === "reply" && ev.id === "pu:pin") return { flow: { ...f, step: "pickup", options: undefined }, out: [{ type: "location_request", body: w.sendLocation }], handled: true };
      if (ev.kind === "text" && ev.text.trim().length >= 2) {
        const q = ev.text.trim();
        if (isSentence(q)) return { flow: f, out: [{ type: "location_request", body: w.sendLocation }], handled: false, missed: q };
        const found = await found9(d, q);
        if (!found.length) return { flow: { ...f, step: "pickup" }, out: [{ type: "location_request", body: w.pickupNotFound(cut(q, 40)) }], handled: false, missed: q };
        return { flow: { ...f, step: "pickup_pick", options: found }, out: [{ type: "list", body: w.pickupWhich(cut(flow.dest!.address, 80)), button: w.choosePickup, rows: [...found.map((p, i) => placeRow(`pu:${i}`, p)), { id: "pu:pin", title: w.myLocation }] }], handled: true };
      }
      return { flow: f, out: [], handled: false };
    }
    case "type": {
      if (ev.kind === "reply" && ev.id.startsWith("type:") && flow.types?.some((o) => o.slug === ev.id.slice(5))) return askPhone({ ...f, type: ev.id.slice(5) }, who);
      return { flow: f, out: [], handled: false };
    }
    case "phone": {
      if (ev.kind === "reply" && ev.id === "phone:me") return askConfirm({ ...f, callPhone: who.phone }, d);
      if (ev.kind === "reply" && ev.id === "phone:other") return { flow: { ...f, step: "phone_text" }, out: [{ type: "text", body: w.typeNumber }], handled: true };
      const p = ev.kind === "text" ? rwPhone(ev.text) : null;
      if (p) return askConfirm({ ...f, callPhone: p }, d);
      return { flow: f, out: [], handled: false };
    }
    case "phone_text": {
      const p = ev.kind === "text" ? rwPhone(ev.text) : null;
      if (p) return askConfirm({ ...f, callPhone: p }, d);
      if (ev.kind === "text" && /\d{4}/.test(ev.text)) return { flow: f, out: [{ type: "text", body: w.badNumber }], handled: true };
      return { flow: f, out: [], handled: false };
    }
    case "when_text": {
      if (ev.kind === "reply" && ev.id === "book:yes") return askWhen(f, d);
      if (ev.kind === "reply" && ev.id === "book:later") return askWhen(f, d);
      if (ev.kind === "reply" && ev.id.startsWith("when:")) return tappedTime(f, ev.id, d);
      if (ev.kind !== "text") return { flow: f, out: [], handled: false };
      if (/^\s*(now|right now|asap|nonaha|ubu|aka kanya|maintenant|tout de suite)\s*[.!]*\s*$/i.test(ev.text)) return askConfirm({ ...f, when: undefined, later: undefined }, d);
      const r = ASKS.test(ev.text) ? null : withTime(f, parseWhen(ev.text, clock(d)), d);
      if (r) return r;
      return /\d/.test(ev.text) && !ASKS.test(ev.text) ? askWhen(f, d, w.badTime) : { flow: f, out: [], handled: false };
    }
    case "confirm": {
      if (ev.kind === "reply" && ev.id === "book:later") return askWhen(f, d);
      if (ev.kind === "reply" && ev.id.startsWith("when:")) return tappedTime(f, ev.id, d);
      if (ev.kind === "text") { // "tomorrow 7am" typed instead of the button
        const r = ASKS.test(ev.text) ? null : withTime(f, parseWhen(ev.text, clock(d)), d);
        if (r) return r;
        if (YES.test(ev.text)) return { flow: f, out: [{ type: "buttons", body: `${w.tapToBook}\n\n${summary(f, clock(d))}`, buttons: confirmButtons(f) }], handled: true };
      }
      if (ev.kind === "reply" && ev.id === "book:yes") {
        const still = flow.when ? fitsWindow(flow.when, clock(d)) : null;
        if (still && "problem" in still) return askWhen(f, d, w.tooClose);
        const type = flow.types?.find((o) => o.slug === flow.type);
        if (!type || !flow.pickup || !flow.dest || !flow.callPhone) return { flow: null, out: [{ type: "text", body: w.mixedUp }], handled: true };
        const r = await d.book({ name: who.name, phone: who.phone, callPhone: flow.callPhone, pickup: flow.pickup, dest: flow.dest, type, when: flow.when }).catch((e): { ok: boolean; error?: string; dispatchId?: string } => ({ ok: false, error: String(e?.message ?? e) }));
        // Only our own two reasons are shown; anything technical stays in Dispatch and the logs.
        if (!r.ok) return { flow: null, out: [{ type: "text", body: w.notBooked(r.error && [w.twoRides, w.fiveRides].includes(r.error) ? `${r.error.replace(/[.\s]+$/, "")}. ` : "") }], handled: true };
        return {
          flow: null,
          out: [{ type: "buttons", body: flow.when ? laterBooked(flow.when, clock(d), lang) : w.looking, buttons: [{ id: `cancel:${r.dispatchId}`, title: w.cancelRide }] }],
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
export function laterBooked(when: string, now: Date, lang?: Lang): string {
  const far = Date.parse(when) - now.getTime() > 23 * 3600_000;
  const w = say(lang);
  return `${w.later(sayWhen(when, now, lang))}${far ? `\n\n${w.laterHi}` : ""}`;
}

// The step's question again, when the rider wandered off and the AI answered.
export function reprompt(flow: Flow, d: Deps = {} as Deps): Out[] {
  const w = say(flow.lang);
  switch (flow.step) {
    case "type": return [{ type: "list", body: w.pickAgain, button: w.chooseCar, rows: (flow.types ?? []).map((o) => ({ id: `type:${o.slug}`, title: cut(o.name, 24), description: `≈ ${rwf(o.fare)}` })) }];
    case "phone": return [{ type: "buttons", body: w.callYouAgain, buttons: [{ id: "phone:me", title: w.thisOne }, { id: "phone:other", title: w.otherNumber }] }];
    case "confirm": return [{ type: "buttons", body: `${w.shallI}\n\n${summary(flow)}`, buttons: confirmButtons(flow) }];
    case "when_text": return askWhen(flow, d).out;
    case "pickup": return [{ type: "location_request", body: w.sendLocation }];
    default: return [];
  }
}

// ------------------------------------------------------------------ after booking
export { APP_LINKS };
export const NUDGE = say("en").nudge;

export type Trip = {
  id: string; status: string; wa_told: string | null; driver_name: string | null; driver_phone: string | null;
  vehicle_plate: string | null; vehicle_label: string | null; fare: number | null; estimated_fare: number | null;
  trip_code: string | null; cancelled_by: string | null; error: string | null;
};
const ACCEPTED = ["accepted", "driver_arriving"];

// What to tell the rider about a change in their trip, and the status to remember.
export function tripNews(t: Trip, nudged: boolean, offer?: ((t: Trip, driver: string) => Out) | null, lang?: Lang | null): { out: Out[]; told: string; nudge: boolean } | null {
  const s = t.status, w = say(lang);
  const told = t.wa_told ?? "";
  const first = (t.driver_name ?? "").trim().split(/\s+/)[0] || w.yourDriver;
  if (ACCEPTED.includes(s) && !ACCEPTED.includes(told) && !["driver_arrived", "in_progress", "completed"].includes(told)) {
    const body = [
      w.found(first),
      t.driver_phone ? `📞 ${localNumber(t.driver_phone)}` : null,
      [t.vehicle_label, t.vehicle_plate ? `${w.plate} *${t.vehicle_plate}*` : null].filter(Boolean).join(", ") ? `🚗 ${[t.vehicle_label, t.vehicle_plate ? `${w.plate} *${t.vehicle_plate}*` : null].filter(Boolean).join(", ")}` : null,
      t.trip_code ? w.code(t.trip_code) : null,
      w.willCall(first),
    ].filter(Boolean).join("\n");
    return { out: [{ type: "buttons", body, buttons: [{ id: `cancel:${t.id}`, title: w.cancelRide }] }], told: s, nudge: false };
  }
  if (s === "driver_arrived" && told !== "driver_arrived" && !["in_progress", "completed"].includes(told)) {
    return { out: [{ type: "text", body: w.outsideNow(first, t.vehicle_plate) }], told: s, nudge: false };
  }
  // The ride has ended and is not paid yet: offer MoMo (when it is on), rate later.
  if (offer && s === "driver_completed" && told !== "completed") return told === "driver_completed" ? null : { out: [offer(t, first)], told: s, nudge: false };
  if (["completed", "passenger_paid", "driver_completed"].includes(s) && told !== "completed") {
    const out: Out[] = [{
      type: "list", body: w.madeIt(rwf(t.fare ?? t.estimated_fare), first), button: w.rate,
      rows: [5, 4, 3, 2, 1].map((n) => ({ id: `rate:${t.id}:${n}`, title: "⭐".repeat(n), description: w.stars[n] })),
    }];
    if (!nudged) out.push({ type: "text", body: w.nudge });
    return { out, told: "completed", nudge: !nudged };
  }
  if (s === "cancelled" && told !== "cancelled") {
    const byRider = /passenger|rider|partner|client|kivu daily/i.test(t.cancelled_by ?? "");
    if (byRider) return { out: [{ type: "text", body: w.youCancelled }], told: s, nudge: false };
    return { out: [{ type: "buttons", body: w.theyCancelled, buttons: [{ id: `again:${t.id}`, title: w.tryAgain }] }], told: s, nudge: false };
  }
  if (s === "failed" && told !== "failed") {
    return { out: [{ type: "text", body: w.failed }], told: s, nudge: false };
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
