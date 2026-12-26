import test from "node:test";
import assert from "node:assert/strict";
import { guessLang, type Lang, pickLang, say } from "./lang.ts";
import { type Deps, type Event, type Flow, type Loc, type Out, startBooking, stepBooking, tripNews, type Trip, type Who } from "./booking.ts";
import { parseWhen, shortWhen, typeExamples } from "./when.ts";
import { waBody } from "./wa.ts";

const NYAMI: Loc = { address: "Nyamirambo, Nyarugenge", lat: -1.98, lng: 30.04 }, HEIGHTS: Loc = { address: "Kigali Heights, Gasabo", lat: -1.95, lng: 30.09 };
const NOW = new Date("2026-12-26T17:10:00Z"); // Saturday 19:10 in Kigali
let booked: unknown = null;
const d: Deps = {
  search: async (q) => (/nyami/i.test(q) ? [NYAMI] : /heights/i.test(q) ? [HEIGHTS] : []),
  reverse: async () => "KG 7 Ave", quote: async () => [{ slug: "eco", name: "Eco", fare: 2000, minutes: 9, km: 4 }],
  book: async (b) => { booked = b; return { ok: true, dispatchId: "x" }; }, now: () => NOW,
};
const who = (lang: Lang | null, over: Partial<Who> = {}): Who => ({ phone: "250788000001", name: "T", home: null, lang, ...over });
const texts = (out: Out[]) => out.flatMap((o) => [o.body, ...(o.type === "buttons" ? o.buttons.map((b) => b.title) : []), ...(o.type === "list" ? [o.button, ...o.rows.filter((r) => /pin|pu:pin/.test(r.id)).map((r) => r.title)] : [])]).join("\n");
const ENGLISH = /\b(the|driver|should|your|you|where|pick|choose|book|cancel|please|from|now|tomorrow|today|this one|number|when)\b/i;

test("the language is heard from their words, and one borrowed word doesn't change it", () => {
  const is = (t: string) => guessLang(t)?.lang ?? null;
  for (const t of ["Hey ko nshaka kujya i Nyamirambusa.", "Njyana Kimironko ejo mu gitondo", "Muraho", "nkeneye imodoka", "mwiriwe neza"]) assert.equal(is(t), "rw", t);
  for (const t of ["Bonjour", "Je veux aller à Remera", "J\u2019ai besoin d'une voiture demain", "emmenez-moi à l'aéroport"]) assert.equal(is(t), "fr", t);
  for (const t of ["take me home", "Hello", "I need a ride to the airport"]) assert.equal(is(t), "en", t);
  for (const t of ["Kigali Heights", "0788 123 456", "ok", ""]) assert.equal(is(t), null, t);
  assert.equal(pickLang("hello", "rw"), "rw"); assert.equal(pickLang("take me to town please", "rw"), "en"); assert.equal(pickLang("Remera", "fr"), "fr"); assert.equal(pickLang("Remera", null), null);
});

for (const lang of ["rw", "fr"] as Lang[]) test(`a whole booking in ${lang} has no English in it`, async () => {
  booked = null;
  const me = who(lang);
  let r = await startBooking(me, { destination: "Nyamirambo" }, d);
  const seen: string[] = [texts(r.out)];
  const go = async (ev: Event) => { r = await stepBooking(me, r.flow as Flow, ev, d); assert.ok(r.handled, JSON.stringify(ev)); seen.push(texts(r.out)); };
  await go({ kind: "reply", id: "dest:0" });
  await go({ kind: "location", lat: -1.95, lng: 30.06, name: "KG 7 Ave" });
  await go({ kind: "reply", id: "type:eco" });
  await go({ kind: "reply", id: "phone:me" });
  assert.equal(r.flow?.step, "confirm");
  await go({ kind: "reply", id: "book:later" });
  await go({ kind: "text", text: lang === "rw" ? "ejo saa moya za mugitondo" : "demain 7h" });
  assert.equal(r.flow?.when, "2026-12-27T05:00:00.000Z"); assert.equal(booked, null);
  await go({ kind: "reply", id: "book:yes" });
  assert.ok(booked);
  for (const t of seen) assert.doesNotMatch(t.replace(/Kigali Heights|Kimironko market/g, ""), ENGLISH, t);
});

for (const lang of ["rw", "fr"] as Lang[]) test(`ride updates in ${lang} have no English in them`, () => {
  const t: Trip = { id: "11111111-1111-4111-8111-111111111111", status: "accepted", wa_told: null, driver_name: "Eric M", driver_phone: "0788111222", vehicle_plate: "RAH 214 C", vehicle_label: "BYD e2", fare: 2000, estimated_fare: 2000, trip_code: "4411", cancelled_by: null, error: null };
  for (const x of [{ status: "accepted" }, { status: "driver_arrived" }, { status: "completed" }, { status: "cancelled", cancelled_by: "driver" }, { status: "cancelled", cancelled_by: "partner" }, { status: "failed" }]) {
    const n = tripNews({ ...t, ...x }, true, null, lang)!;
    assert.doesNotMatch(texts(n.out).replace(/Call Center/g, ""), ENGLISH, texts(n.out));
    assert.equal(n.told, x.status);
  }
});

test("nothing is cut: every button and list title fits WhatsApp in all three languages", () => {
  for (const l of ["en", "rw", "fr"] as Lang[]) {
    const w = say(l);
    for (const t of [w.home, w.choosePlace, w.choosePickup, w.chooseCar, w.thisOne, w.otherNumber, w.bookIt, w.bookNow, w.changeTime, w.forLater, w.cancel, w.cancelRide, w.tryAgain, w.receipt, w.rate]) assert.ok(t.length <= 20, `${l}: ${t}`);
    for (const t of [w.notHere, w.myLocation]) assert.ok(t.length <= 24, `${l}: ${t}`);
    for (let i = 0; i < 14; i++) assert.ok(shortWhen(new Date(NOW.getTime() + i * 86_400_000).toISOString(), NOW, l).length <= 20);
    const m = waBody("250788000001", { type: "text", body: w.nudge }); assert.ok(JSON.stringify(m).includes("com.thicktek.kivuride"));
  }
});

test("the example times he suggests can really be typed, on any day, in every language", () => {
  for (const l of ["en", "rw", "fr"] as Lang[]) for (let i = 0; i < 7; i++) {
    const now = new Date(NOW.getTime() + i * 86_400_000);
    const ex = [...typeExamples(now, l).matchAll(/\*([^*]+)\*/g)].map((m) => m[1]);
    assert.equal(ex.length, 3);
    const got = ex.map((e) => parseWhen(e, now));
    got.forEach((w, k) => assert.ok(w && "at" in w, `${l}: ${ex[k]} ${JSON.stringify(w)}`));
    const en = [...typeExamples(now, "en").matchAll(/\*([^*]+)\*/g)].map((m) => parseWhen(m[1], now));
    assert.deepEqual(got, en, `${l} means the same as English`);
  }
});

test("both places in one sentence: they only choose, no pin needed", async () => {
  let r = await startBooking(who("en"), { destination: "Nyamirambo", pickup: "Kigali Heights" }, d);
  r = await stepBooking(who("en"), r.flow!, { kind: "reply", id: "dest:0" }, d);
  assert.equal(r.flow?.step, "pickup_pick"); assert.equal(r.out[0].type, "list");
  const pin = await stepBooking(who("en"), r.flow!, { kind: "reply", id: "pu:pin" }, d);
  assert.equal(pin.out[0].type, "location_request");
  r = await stepBooking(who("en"), r.flow!, { kind: "reply", id: "pu:0" }, d);
  assert.equal(r.flow?.step, "type"); assert.deepEqual(r.flow?.pickup, HEIGHTS); assert.deepEqual(r.flow?.dest, NYAMI);
});

test("a pickup said in words is read by the AI, and the destination stays", async () => {
  const f: Flow = { step: "pickup", dest: NYAMI, at: NOW.toISOString(), lang: "rw" };
  const s = await stepBooking(who("rw"), f, { kind: "text", text: "Ndi kuri Kigali Heights" }, d);
  assert.equal(s.handled, false); assert.ok(s.missed);
  const r = await startBooking(who("rw"), { pickup: "Kigali Heights" }, d, f);
  assert.equal(r.flow?.step, "pickup_pick"); assert.deepEqual(r.flow?.dest, NYAMI);
  const lost = await startBooking(who("rw"), { pickup: "Zzz" }, d, f);
  assert.equal(lost.out[0].type, "location_request"); assert.equal(lost.flow?.step, "pickup");
});
