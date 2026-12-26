import test from "node:test";
import assert from "node:assert/strict";
import { cleanRide, runBookRide } from "./ride.ts";
import { forWhatsApp } from "../mr-kivu-whatsapp/wa.ts";
import { type Deps, type Flow, type Loc, startBooking, stepBooking, type Who } from "../mr-kivu-whatsapp/booking.ts";

const NYAMI: Loc = { address: "Nyamirambo, Nyarugenge, Kigali", lat: -1.98, lng: 30.04 };
const HERE: Loc = { address: "Kigali Heights", lat: -1.95, lng: 30.09 };
const who: Who = { phone: "250788000001", name: "Test", home: null };
const now = new Date("2026-12-26T17:10:00Z");
const searched: string[] = [];
const d: Deps = {
  search: async (q) => { searched.push(q); return q === "Nyamirambo" ? [NYAMI] : []; },
  reverse: async () => "", quote: async () => [{ slug: "eco", name: "Eco", fare: 2000, minutes: 9, km: 4 }],
  book: async () => { throw new Error("must not book"); }, now: () => now,
};
const flow = (f: Partial<Flow> = {}): Flow => ({ step: "dest_text", at: now.toISOString(), ...f });

test("the staff assistant starts a booking: the marker becomes the ride, not text", () => {
  const r = runBookRide({ destination: " Nyamirambo ", when: "", later: "yes", extra: 1 }, "whatsapp");
  const card = JSON.stringify(r.card);
  const out = forWhatsApp(`[[mk-card:${encodeURIComponent(card)}]]\n\nNdaguha imodoka 🚗`, "https://x.y");
  assert.equal(out.text, "Ndaguha imodoka 🚗");
  assert.equal(out.forms, 0);
  assert.equal(out.ride?.destination, "Nyamirambo");
  assert.equal(out.ride?.later, undefined);
  assert.equal(forWhatsApp("Hello", "https://x.y").ride, null);
});

test("in Kivu Daily itself he points to Dispatch and starts nothing", () => {
  const r = runBookRide({ destination: "Remera" });
  assert.equal(r.card, undefined);
  assert.match(String(r.result.error), /dispatch/);
  assert.deepEqual(cleanRide(null), { destination: undefined, pickup: undefined, language: undefined, use_home: undefined, when: undefined, later: undefined });
});

test("a whole sentence is read by the AI, never searched as a place", async () => {
  for (const t of ["Hey ko nshaka kujya i Nyamirambusa.", "Ndashaka kujya Remera", "njyana mu mujyi", "je veux aller à Kacyiru", "I want to go to Nyamirambo", "nataka kwenda Kimironko"]) {
    searched.length = 0;
    const r = await stepBooking(who, flow({ pickup: HERE }), { kind: "text", text: t }, d);
    assert.equal(r.handled, false, t); assert.equal(r.missed, t); assert.equal(searched.length, 0, t);
  }
});

test("a place is searched; one that isn't found goes to the AI with a fallback answer", async () => {
  const ok = await stepBooking(who, flow(), { kind: "text", text: "Nyamirambo" }, d);
  assert.ok(ok.handled); assert.equal(ok.flow?.step, "dest_pick");
  const no = await stepBooking(who, flow(), { kind: "text", text: "Nyamirambusa" }, d);
  assert.equal(no.handled, false); assert.equal(no.missed, "Nyamirambusa"); assert.ok(no.out.length);
  assert.ok((await stepBooking(who, flow(), { kind: "text", text: "Oya" }, d)).handled); // cancel still works
});

test("correcting the place keeps the pickup and the time already given", async () => {
  const at = "2026-12-27T05:00:00.000Z";
  const r = await startBooking(who, { destination: "Nyamirambo" }, d, flow({ pickup: HERE, when: at }));
  assert.equal(r.flow?.step, "dest_pick"); assert.deepEqual(r.flow?.pickup, HERE); assert.equal(r.flow?.when, at);
  const now2 = await startBooking(who, { destination: "Nyamirambo", later: true }, d, flow({ when: at }));
  assert.equal(now2.flow?.when, undefined); assert.equal(now2.flow?.later, true);
});
