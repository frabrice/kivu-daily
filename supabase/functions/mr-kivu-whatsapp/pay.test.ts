import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_ASKS_A_DAY, cannotPay, cashText, mayAsk, momoFor, notPaid, paidText, payerPhone, payMore, payOffer, readPay, settled, waitingText, wantsToPay } from "./pay.ts";
import { type Lang, say } from "./lang.ts";
import { type Trip, tripNews } from "./booking.ts";
import { receiptLines } from "./receipt-lines.ts";

test("reading the app's payment answer: never 'failed' when it is unclear", () => {
  const ok = (status: string) => ({ status: 200, ok: true, body: { data: { status, amount: 17920, reference: "KR-1" } } });
  assert.deepEqual(readPay(ok("paid")), { status: "paid", amount: 17920, ref: "KR-1" });
  assert.equal(readPay({ status: 502, ok: false, body: null }), "unknown");
  assert.equal(readPay({ status: 0, ok: false, body: null, timedOut: true }), "unknown");
  assert.equal(readPay({ status: 200, ok: true, body: {} }), "unknown");
  for (const [code, want] of [[400, "closed"], [403, "off"], [404, "not_asked"], [422, "bad_phone"], [429, "too_many"]] as const) assert.equal(readPay({ status: code, ok: false, body: null }), want);
  assert.doesNotMatch(cannotPay("off"), /403|key|permission/i);
});

test("paying: words that protect the rider", () => {
  assert.match(waitingText(17920, "250788123456"), /17,920 RWF.*0788123456.*Never type your PIN/s);
  assert.match(say("en").pay.unsure, /don't pay cash yet/); assert.match(cashText(true), /don't approve/); assert.doesNotMatch(cashText(false), /approve/);
  for (const o of [payOffer("x", 1000, "Jean"), notPaid("x", "failed")]) { assert.equal(o.type, "buttons"); for (const b of (o as { buttons: { title: string }[] }).buttons) assert.ok(b.title.length <= 20, b.title); }
  assert.equal(payerPhone("14165550123"), null); assert.equal(payerPhone("250788123456"), "250788123456");
  for (const t of ["pay", "Pay now", "momo", "kwishyura", "nshaka kwishyura", "Kwishyura na MoMo", "je veux payer", "payer par momo"]) assert.ok(wantsToPay(t), t);
  for (const t of ["how do I pay?", "pay my driver tomorrow", undefined]) assert.ok(!wantsToPay(t), String(t));
});

test("MoMo is offered once when the ride ends, and rating comes after payment", () => {
  const t = { id: "a", status: "driver_completed", wa_told: "driver_arrived", driver_name: "Jean M", driver_phone: null, vehicle_plate: null, vehicle_label: null, fare: 4200, estimated_fare: 4000, trip_code: null, cancelled_by: null, error: null } as Trip;
  const offer = (x: Trip, dr: string) => payOffer(x.id, x.fare, dr);
  const a = tripNews(t, true, offer)!;
  assert.equal(a.told, "driver_completed"); assert.match((a.out[0] as { body: string }).body, /4,200 RWF.*Jean/s);
  assert.equal(tripNews({ ...t, wa_told: "driver_completed" }, true, offer), null);
  assert.equal(tripNews({ ...t, status: "completed", wa_told: "driver_completed" }, true, offer)!.out[0].type, "list");
  assert.equal(tripNews(t, true)!.told, "completed", "off: as before");
});

test("receipt: only a finished ride, marked when it is a test", () => {
  const t = { id: "11111111-2222", status: "completed", client_name: "Aline 🙂", pickup_address: "Remera", destination_address: "Kigali Heights", driver_name: "Jean", fare: 4200, completed_at: "2026-12-24T05:12:00Z", partner_reference: "KD-1", sandbox: true };
  const a = receiptLines(t)!;
  assert.equal(a.total, "4,200 RWF"); assert.match(a.test!, /TEST RIDE/); assert.equal(a.totalLabel, "Trip fare");
  assert.deepEqual(a.rows.find(([k]) => k === "Rider"), ["Rider", "Aline"]); assert.match(a.rows[0][1], /07:12/);
  assert.equal(receiptLines({ ...t, wa_pay_status: "paid", wa_pay_amount: 4500, wa_pay_ref: "KR-9", sandbox: false })!.totalLabel, "Paid by MoMo");
  assert.equal(receiptLines({ ...t, status: "in_progress" }), null); assert.equal(receiptLines({ ...t, fare: null }), null);
});

test("who may pay here: nobody by default, testers first, then everyone", () => {
  const T = ["250788000001, 250788000002", null];
  for (const off of [undefined, null, "", "off", "yes", "live"]) assert.equal(momoFor(off, "250788000001", T), false, String(off));
  assert.equal(momoFor("test", "250788000001", T), true); assert.equal(momoFor("test", "250788000009", T), false); assert.equal(momoFor("test", "788000001", T), false);
  assert.equal(momoFor("on", "250788000009", T), true);
});

test("the chat can't be used to bother strangers with requests", () => {
  const me = "250788000001", a = "250788000002", b = "250788000003", c = "250788000004";
  assert.equal(mayAsk([], a, me), true); assert.equal(mayAsk([a, b], c, me), false, "a third other number");
  assert.equal(mayAsk([a, b], a, me), true, "one already used"); assert.equal(mayAsk([a, b], me, me), true, "their own");
  assert.equal(mayAsk(Array(MAX_ASKS_A_DAY).fill(me), me, me), false);
});

test("following a payment: never 'failed' too early, never waiting for ever", () => {
  const p = (status: "pending" | "paid" | "failed" | "expired") => ({ status, amount: 1500, ref: "KR-1" });
  assert.equal(settled(p("pending"), 60_000), null); assert.equal(settled(p("pending"), 16 * 60_000), "unknown");
  assert.equal(settled(p("paid"), 5_000), "paid"); assert.equal(settled(p("expired"), 5_000), "expired");
  assert.equal(settled("not_asked", 5_000), null, "our request may still be on its way"); assert.equal(settled("not_asked", 120_000), "failed");
  assert.equal(settled("unknown", 60_000), null); assert.equal(settled("off", 16 * 60_000), "unknown");
});

test("three buttons at most, and a way to say the fare is wrong before paying", () => {
  for (const o of [payOffer("x", 1500, "Eric"), payMore("x"), notPaid("x", "failed")]) {
    assert.ok(o.type === "buttons" && o.buttons.length <= 3); for (const b of o.buttons) assert.ok([...b.title].length <= 20, b.title);
  }
  const more = payMore("x"); assert.ok(more.type === "buttons" && more.buttons.some((b) => b.id === "pay:x:wrong"));
  for (const l of ["en", "rw", "fr"] as Lang[]) { assert.match(say(l).pay.wrongFare("CC-2026-12-001"), /CC-2026-12-001/); assert.match(say(l).pay.wrongFare(null), /0799 526 948.*6023/); }
});

const ENGLISH = /\b(the|your|you|please|pay|paid|driver|ride|receipt|phone|request|money|again|number|fare|approve|trip|car)\b/i;
for (const lang of ["rw", "fr"] as Lang[]) test(`paying and the receipt in ${lang}: no English, nothing cut, every safety warning there`, () => {
  const w = say(lang).pay, all: string[] = [];
  for (const o of [payOffer("x", 17920, "Eric", lang), payMore("x", lang), notPaid("x", "failed", lang), notPaid("x", "expired", lang)]) {
    assert.ok(o.type === "buttons" && o.buttons.length === 3); all.push(o.body);
    for (const b of o.buttons) { assert.ok(b.title.length <= 20, b.title); all.push(b.title); }
  }
  for (const why of ["closed", "too_many", "bad_phone", "off", "slow_down"] as const) all.push(cannotPay(why, lang));
  all.push(waitingText(17920, "250788123456", lang), cashText(true, lang), cashText(false, lang), paidText(17920, true, lang), w.wrongFare("CC-1"), w.askNumber, w.unsure, w.already, w.alreadyAsked, w.cantConfirm, w.noRide, w.noReceipt, w.receiptFailed);
  for (const t of all) assert.doesNotMatch(t.normalize("NFD").replace(/[\u0300-\u036f]|Call Center/g, ""), ENGLISH, t);
  assert.match(waitingText(17920, "250788123456", lang), /17,920 RWF.*0788123456.*PIN.*PIN.*cash/s);
  assert.match(cashText(true, lang), lang === "rw" ? /\*ntubwemeze\*/ : /\*ne la validez pas\*/);
  assert.match(paidText(17920, true, lang), /17,920 RWF.*0799 526 948.*6023/s); assert.doesNotMatch(paidText(17920, false, lang), /6023/);
  assert.match((payOffer("x", 1, say(lang).yourDriver, lang) as { body: string }).body, lang === "rw" ? /uhe umushoferi/ : /à votre chauffeur/);
  const r = receiptLines({ id: "1", status: "completed", wa_pay_status: "paid", wa_pay_amount: 4500, wa_pay_ref: "KR-9", client_name: "Aline", pickup_address: "Remera", destination_address: "Kimironko", driver_name: "Eric", vehicle_label: "BYD e2", vehicle_plate: "RAH 214 C", completed_at: "2026-12-24T05:12:00Z", partner_reference: "KD-1", sandbox: true }, lang)!;
  assert.equal(r.rows.length, 9); assert.equal(r.rows[0][1], "24/12/2026, 07:12");
  const slip = [r.title, r.test, r.totalLabel, ...r.rows.map(([k]) => k)].join("\n");
  assert.doesNotMatch(slip.normalize("NFD").replace(/[\u0300-\u036f]/g, ""), ENGLISH, slip); assert.match(slip, /^[\x20-\x7E\xA0-\xFF\n]+$/, "the PDF's font can draw it");
});
