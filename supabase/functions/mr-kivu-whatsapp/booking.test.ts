import { test } from "node:test";
import assert from "node:assert/strict";
import { type Deps, type Flow, rwPhone, startBooking, startFromPickup, stepBooking, tripNews, type Trip, type Who, expired, NUDGE, staffWantsRide } from "./booking.ts";
import { incoming, waBody } from "./wa.ts";
import { parseWhen, sayWhen } from "./when.ts";

const HEIGHTS = { address: "Kigali Heights, KG 7 Ave, Kimihurura", lat: -1.9535, lng: 30.0925 };
const REMERA = { address: "Remera, Gasabo", lat: -1.958, lng: 30.11 };
const HOME = { address: "Home, Kicukiro", lat: -1.98, lng: 30.1 };
const booked: unknown[] = [];
const d: Deps = {
  search: async (q) => (/heights/i.test(q) ? [HEIGHTS, { address: "Heights Hotel, Musanze", lat: -1.5, lng: 29.6 }] : []),
  reverse: async () => "Somewhere, Kigali",
  quote: async () => [{ slug: "eco", name: "Kivu Eco", fare: 3500, minutes: 12, km: 5.2 }, { slug: "xl", name: "Kivu XL", fare: 6000, minutes: 12, km: 5.2 }, { slug: "bad", name: "Broken", fare: null, minutes: null, km: null, error: "no" }],
  book: async (b) => { booked.push(b); return { ok: true, dispatchId: "11111111-2222-3333-4444-555555555555" }; },
  now: () => new Date("2026-12-21T20:00:00Z"),
};
const who: Who = { phone: "250788123456", name: "Aline", home: HOME };

test("full booking: place name -> list -> pin pickup -> car -> this number -> book", async () => {
  let r = await startBooking(who, { destination: "Kigali Heights" }, d);
  assert.equal(r.flow?.step, "dest_pick");
  assert.equal(r.out[0].type, "list");
  const rows = (r.out[0] as { rows: { id: string }[] }).rows;
  assert.deepEqual(rows.map((x) => x.id), ["dest:0", "dest:1", "dest:pin"]);

  r = await stepBooking(who, r.flow!, { kind: "reply", id: "dest:0" }, d);
  assert.equal(r.flow?.step, "pickup");
  assert.equal(r.out[0].type, "location_request");
  assert.equal(r.flow?.dest?.address, HEIGHTS.address);

  r = await stepBooking(who, r.flow!, { kind: "location", lat: REMERA.lat, lng: REMERA.lng }, d);
  assert.equal(r.flow?.step, "type");
  assert.equal(r.flow?.pickup?.address, "Somewhere, Kigali");
  const cars = (r.out[0] as { rows: { id: string; description: string }[] }).rows;
  assert.deepEqual(cars.map((x) => x.id), ["type:eco", "type:xl"], "cars with no fare are left out");
  assert.match(cars[0].description, /3,500 RWF/);

  r = await stepBooking(who, r.flow!, { kind: "reply", id: "type:xl" }, d);
  assert.equal(r.flow?.step, "phone");
  r = await stepBooking(who, r.flow!, { kind: "reply", id: "phone:me" }, d);
  assert.equal(r.flow?.step, "confirm");
  assert.match((r.out[0] as { body: string }).body, /Kivu XL: ≈ 6,000 RWF/);
  assert.match((r.out[0] as { body: string }).body, /0788123456/);

  r = await stepBooking(who, r.flow!, { kind: "reply", id: "book:yes" }, d);
  assert.equal(r.flow, null);
  assert.match((r.out[0] as { body: string }).body, /I got you/);
  assert.equal((r.out[0] as { buttons: { id: string }[] }).buttons[0].id, "cancel:11111111-2222-3333-4444-555555555555");
  const b = booked.at(-1) as { type: { slug: string }; callPhone: string; pickup: { lat: number } };
  assert.equal(b.type.slug, "xl");
  assert.equal(b.callPhone, "250788123456");
  assert.equal(b.pickup.lat, REMERA.lat);
});

test("home: 'take me home' with a saved Home skips the search", async () => {
  const r = await startBooking(who, { destination: "home" }, d);
  assert.equal(r.flow?.step, "pickup");
  assert.equal(r.flow?.dest, HOME);
});

test("no destination asks where to, with a Home button when saved", async () => {
  const r = await startBooking(who, {}, d);
  assert.equal(r.flow?.step, "dest_text");
  assert.equal(r.out[0].type, "buttons");
  const r2 = await startBooking({ ...who, home: null }, {}, d);
  assert.equal(r2.out[0].type, "text");
});

test("a place we can't find asks again", async () => {
  const r = await startBooking(who, { destination: "Atlantis" }, d);
  assert.equal(r.flow?.step, "dest_text");
  assert.match(JSON.stringify(r.out), /couldn't find/);
});

test("another number: bad then good", async () => {
  const f: Flow = { step: "phone", dest: HEIGHTS, pickup: REMERA, types: [{ slug: "eco", name: "Kivu Eco", fare: 3500, minutes: 12, km: 5 }], type: "eco", at: "2026-12-21T19:59:00Z" };
  let r = await stepBooking(who, f, { kind: "reply", id: "phone:other" }, d);
  assert.equal(r.flow?.step, "phone_text");
  r = await stepBooking(who, r.flow!, { kind: "text", text: "12345678" }, d);
  assert.equal(r.flow?.step, "phone_text");
  assert.match(JSON.stringify(r.out), /doesn't look like/);
  r = await stepBooking(who, r.flow!, { kind: "text", text: "0722 555 444" }, d);
  assert.equal(r.flow?.step, "confirm");
  assert.equal(r.flow?.callPhone, "250722555444");
});

test("cancel any time; chat in a button step goes to the AI", async () => {
  const f: Flow = { step: "type", dest: HEIGHTS, pickup: REMERA, types: [], at: "2026-12-21T19:59:00Z" };
  const r = await stepBooking(who, f, { kind: "text", text: "cancel" }, d);
  assert.equal(r.flow, null);
  const q = await stepBooking(who, f, { kind: "text", text: "how long will it take?" }, d);
  assert.equal(q.handled, false);
});

test("a pin outside Rwanda is refused", async () => {
  const f: Flow = { step: "pickup", dest: HEIGHTS, at: "2026-12-21T19:59:00Z" };
  const r = await stepBooking(who, f, { kind: "location", lat: 0.3, lng: 32.5 }, d);
  assert.equal(r.flow?.step, "pickup");
  assert.match(JSON.stringify(r.out), /outside Rwanda/);
});

test("location first: it's the pickup, then where to, then straight to the cars", async () => {
  let r = startFromPickup(who, REMERA, d);
  assert.equal(r.flow?.step, "dest_text");
  r = await stepBooking(who, r.flow!, { kind: "text", text: "kigali heights" }, d);
  r = await stepBooking(who, r.flow!, { kind: "reply", id: "dest:0" }, d);
  assert.equal(r.flow?.step, "type", "pickup already known");
});

test("a booking older than 30 minutes has expired", () => {
  assert.equal(expired({ step: "type", at: "2026-12-21T19:20:00Z" }, d), true);
  assert.equal(expired({ step: "type", at: "2026-12-21T19:45:00Z" }, d), false);
});

test("rwPhone", () => {
  assert.equal(rwPhone("0788 123 456"), "250788123456");
  assert.equal(rwPhone("+250 722 555 444"), "250722555444");
  assert.equal(rwPhone("0755 123 456"), null);
  assert.equal(rwPhone("12"), null);
});

const trip = (p: Partial<Trip>): Trip => ({ id: "t1", status: "requested", wa_told: "requested", driver_name: "Jean Bosco", driver_phone: "+250788999000", vehicle_plate: "RAH 123 A", vehicle_label: "BYD Dolphin white", fare: null, estimated_fare: 3500, trip_code: "123456", cancelled_by: null, error: null, ...p });

test("trip news: accepted once, arrived, completed with rating and one nudge", () => {
  assert.equal(tripNews(trip({}), false), null);
  const a = tripNews(trip({ status: "accepted" }), false)!;
  assert.match((a.out[0] as { body: string }).body, /Jean.*on the way[\s\S]*0788999000[\s\S]*RAH 123 A[\s\S]*123456/);
  assert.equal(tripNews(trip({ status: "driver_arriving", wa_told: "accepted" }), false), null, "not twice");
  const b = tripNews(trip({ status: "driver_arrived", wa_told: "accepted" }), false)!;
  assert.match((b.out[0] as { body: string }).body, /outside/);
  const c = tripNews(trip({ status: "completed", wa_told: "in_progress", fare: 4200 }), false)!;
  assert.equal(c.told, "completed");
  assert.equal(c.out.length, 2);
  assert.equal((c.out[1] as { body: string }).body, NUDGE);
  assert.equal(c.nudge, true);
  assert.match((c.out[0] as { body: string }).body, /4,200 RWF/);
  assert.equal((c.out[0] as { rows: { id: string }[] }).rows[0].id, "rate:t1:5");
  const again = tripNews(trip({ status: "completed", wa_told: "in_progress" }), true)!;
  assert.equal(again.out.length, 1, "nudged only once");
  assert.equal(tripNews(trip({ status: "completed", wa_told: "completed" }), true), null);
});

test("trip news: cancelled by the driver offers to try again", () => {
  const r = tripNews(trip({ status: "cancelled", wa_told: "accepted", cancelled_by: "driver" }), false)!;
  assert.equal((r.out[0] as { buttons: { id: string }[] }).buttons[0].id, "again:t1");
  const own = tripNews(trip({ status: "cancelled", wa_told: "accepted", cancelled_by: "partner" }), false)!;
  assert.equal(own.out[0].type, "text");
});

test("waBody: buttons, list and location request in Cloud API shape", () => {
  const b = waBody("250788123456", { type: "buttons", body: "Ok?", buttons: [{ id: "a", title: "A very long button title here" }] });
  assert.equal(b.interactive.type, "button");
  assert.equal(b.interactive.action.buttons[0].reply.title.length, 20);
  const l = waBody("250788123456", { type: "list", body: "Pick", button: "Choose", rows: Array.from({ length: 12 }, (_, i) => ({ id: `r${i}`, title: `Row ${i}` })) });
  assert.equal(l.interactive.action.sections[0].rows.length, 10);
  const loc = waBody("250788123456", { type: "location_request", body: "Where?" });
  assert.equal(loc.interactive.type, "location_request_message");
  assert.equal(loc.interactive.action.name, "send_location");
});

test("incoming: a tapped button, a list row and a shared location", () => {
  const msgs = incoming({ entry: [{ changes: [{ value: { contacts: [{ wa_id: "250788123456", profile: { name: "Aline" } }], messages: [
    { id: "1", from: "250788123456", type: "interactive", interactive: { type: "button_reply", button_reply: { id: "book:yes", title: "✅ Book it" } } },
    { id: "2", from: "250788123456", type: "interactive", interactive: { type: "list_reply", list_reply: { id: "type:eco", title: "Kivu Eco" } } },
    { id: "3", from: "250788123456", type: "location", location: { latitude: -1.95, longitude: 30.06, name: "Kigali Heights" } },
  ] } }] }] });
  assert.equal(msgs[0].reply?.id, "book:yes");
  assert.equal(msgs[0].text, "✅ Book it");
  assert.equal(msgs[1].reply?.id, "type:eco");
  assert.deepEqual(msgs[2].location, { lat: -1.95, lng: 30.06, name: "Kigali Heights", address: undefined });
  assert.equal(msgs[2].name, "Aline");
});

test("linked staff: ride messages go to booking, everything else to the team assistant", () => {
  const ride = (text: string, step: Flow["step"] | null = null) => staffWantsRide({ text }, step);
  for (const t of ["But I just want a ride", "Mr. Kivu, I gotta get home", "take me to Remera", "book me a taxi", "I need a car to the airport", "can I get a ride?", "ride", "Ndashaka imodoka", "cancel my ride", "Where is my driver?"]) assert.ok(ride(t), t);
  for (const t of ["How many drivers paid this week?", "Show me the car owners", "call driver Jean", "I need a car report", "I want the ride list for today", "how many people want a ride today", "who has fines", "Hi", "What does RAK 219 K owe?", "cancel"]) assert.ok(!ride(t), t);
  assert.ok(ride("Kigali Heights", "dest_text"));
  assert.ok(ride("0788 123 456", "phone_text"));
  assert.ok(ride("cancel", "confirm"));
  assert.ok(!ride("How much did we collect today", "dest_text"));
  assert.ok(!ride("Total fines this week?", "pickup"));
  assert.ok(!ride("drivers with debts", "confirm"));
  assert.ok(staffWantsRide({ reply: { id: "book:yes" } }, "confirm"));
  assert.ok(staffWantsRide({ location: { lat: -1.9, lng: 30 } }, null));
  assert.ok(!staffWantsRide({ mediaId: "1", text: "take me to" }, "dest_text"));
});

test("a pin with no place name, and a failed booking, read well", async () => {
  const bad: Deps = { ...d, reverse: async () => "-1.94407, 30.09017", book: async () => ({ ok: false, error: "The app said: No cars there." }) };
  const base: Flow = { step: "pickup", at: "2026-12-21T20:00:00Z", dest: HEIGHTS };
  let r = await stepBooking(who, base, { kind: "location", lat: -1.94407, lng: 30.09017 }, bad);
  assert.equal(r.flow?.pickup?.address, "Shared pin (-1.94407, 30.09017)");
  r = await stepBooking(who, { ...r.flow!, step: "confirm", type: "eco", callPhone: who.phone }, { kind: "reply", id: "book:yes" }, bad);
  const body = (r.out[0] as { body: string }).body;
  assert.match(body, /No cars there\. Please call/);
  assert.doesNotMatch(body, /\.\./);
});

// Wednesday 23 Dec 2026, 22:00 in Kigali.
const NOW = new Date("2026-12-23T20:00:00Z");
const said = (t: string, now = NOW) => { const w = parseWhen(t, now); return w && "at" in w ? sayWhen(w.at, now) : w && "problem" in w ? w.problem : null; };

test("pickup times as people type them, in Kigali time", () => {
  for (const [t, want] of [
    ["tomorrow 7:30", "tomorrow (Thu 24 Dec) at 07:30"], ["Tomorrow at 7am", "tomorrow (Thu 24 Dec) at 07:00"], ["ejo 7h30", "tomorrow (Thu 24 Dec) at 07:30"],
    ["Friday 6am", "Fri 25 Dec at 06:00"], ["saturday at 6 pm", "Sat 26 Dec at 18:00"], ["24 Dec 07:30", "tomorrow (Thu 24 Dec) at 07:30"], ["Dec 26 14:00", "Sat 26 Dec at 14:00"],
    ["2 January 9:00", "Sat 2 Jan at 09:00"], ["27/12 08:15", "Sun 27 Dec at 08:15"], ["tomorrow evening at 7", "tomorrow (Thu 24 Dec) at 19:00"], ["tomorrow noon", "tomorrow (Thu 24 Dec) at 12:00"],
    ["in 2 hours", "tomorrow (Thu 24 Dec) at 00:00"], ["in 30 min", "today at 22:30"], ["today 23:15", "today at 23:15"], ["tonight 11pm", "today at 23:00"], ["7:30", "tomorrow (Thu 24 Dec) at 07:30"], ["12 am tomorrow", "tomorrow (Thu 24 Dec) at 00:00"],
    ["demain 8h", "tomorrow (Thu 24 Dec) at 08:00"], ["today 18:00", "too_soon"], ["in 5 minutes", "too_soon"], ["20 Jan 10:00", "too_far"], ["tomorrow", "no_time"], ["Friday", "no_time"], ["hello", null], ["how much is it?", null], ["tomorrow 25:00", null],
  ] as [string, string | null][]) assert.equal(said(t), want, t);
});

test("a ride for later: button, time, confirm, booked with the time", async () => {
  const got: { when?: string }[] = [];
  const e: Deps = { ...d, now: () => NOW, book: async (b) => { got.push(b); return { ok: true, dispatchId: "11111111-2222-3333-4444-555555555555" }; } };
  let r = await startBooking(who, { use_home: true }, e);
  r = await stepBooking(who, r.flow!, { kind: "location", lat: REMERA.lat, lng: REMERA.lng }, e);
  r = await stepBooking(who, r.flow!, { kind: "reply", id: "type:eco" }, e);
  r = await stepBooking(who, r.flow!, { kind: "reply", id: "phone:me" }, e);
  const btns = (r.out[0] as { buttons: { id: string; title: string }[] }).buttons;
  assert.deepEqual(btns.map((b) => b.id), ["book:yes", "book:later", "book:no"]);
  for (const b of btns) assert.ok(b.title.length <= 20, b.title);
  r = await stepBooking(who, r.flow!, { kind: "reply", id: "book:later" }, e);
  assert.equal(r.flow?.step, "when_text");
  r = await stepBooking(who, r.flow!, { kind: "text", text: "tomorrow" }, e);
  assert.equal(r.flow?.step, "when_text");
  r = await stepBooking(who, r.flow!, { kind: "text", text: "tomorrow 23:30" }, e);
  assert.equal(r.flow?.step, "confirm");
  assert.match((r.out[0] as { body: string }).body, /tomorrow \(Thu 24 Dec\) at 23:30/);
  const late = await stepBooking(who, r.flow!, { kind: "reply", id: "book:yes" }, { ...e, now: () => new Date("2026-12-24T21:25:00Z") });
  assert.equal(late.flow?.step, "when_text", "the time has come too close");
  r = await stepBooking(who, r.flow!, { kind: "reply", id: "book:yes" }, e);
  assert.equal(got.length, 1);
  assert.equal(got[0].when, "2026-12-24T21:30:00.000Z");
  assert.match((r.out[0] as { body: string }).body, /Booked for \*tomorrow .*hi/s);
});

test("a time given at the start is kept to the end; staff can schedule too", async () => {
  const e: Deps = { ...d, now: () => NOW };
  let r = await startBooking(who, { destination: "Kigali Heights", when: "24 Dec 07:30" }, e);
  r = await stepBooking(who, r.flow!, { kind: "reply", id: "dest:0" }, e);
  r = await stepBooking(who, r.flow!, { kind: "location", lat: REMERA.lat, lng: REMERA.lng }, e);
  assert.equal(r.flow?.when, "2026-12-24T05:30:00.000Z");
  assert.ok(staffWantsRide({ text: "Schedule a ride for tomorrow 7am" }, null));
  assert.ok(staffWantsRide({ text: "tomorrow 7:30" }, "when_text"));
  assert.ok(!staffWantsRide({ text: "who is on shift tomorrow" }, "when_text"));
});
