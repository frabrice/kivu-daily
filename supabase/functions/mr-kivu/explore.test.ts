// Tests for Mr. Kivu's Explore bookings lookup (explore.ts), against a fake
// Kivu Ride server. Run: npm run test:mr-kivu
import { test } from "node:test";
import assert from "node:assert/strict";
import { booking, EXPLORE_TOOL, type Fetch, logExplore, reference, runExploreBookings, rwPhone } from "./explore.ts";

// deno-lint-ignore no-explicit-any
type Json = Record<string, any>;
const CFG = { url: "https://kivuride-test.example/", key: "test-key" };
const asDept = (dept: string | null, md = false) => ({ rpc: (fn: string) => Promise.resolve({ data: fn === "is_managing_director" ? md : dept }) });
function fakeServer(status: number, body: unknown) {
  const calls: { url: string; method: string; headers: Record<string, string>; body?: string }[] = [];
  const fetchFn: Fetch = (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body });
    return Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) });
  };
  return { fetchFn, calls };
}
const ORDER: Json = {
  id: 7, status: "confirmed", title: "Coffee farm visit", listing_type: "experience", date: "2027-01-05", guests: 2, reference: "BK-1000001",
  hold_expires_at: "2027-01-02T09:40:00Z", created_at: "2027-01-02T09:30:00Z", ride_status: "accepted", pickup_at: "2027-01-05T06:30:00Z",
  cancel_reason: null, refund_status: "none", refund_state: "no refund",
  // Fields the backend must not send; if it ever does, they must not pass.
  amount: 51480, total_minor: 51480, payment_reference: "KRPAY-1", phone: "+250788000000",
};

const ENVELOPE = (items: Json[]) => ({ success: true, message: "OK", data: { items, total: items.length, page: 1, pages: 1, limit: 20, has_next: false, has_prev: false } });

test("the real envelope (data.items) is read", async () => {
  const { fetchFn } = fakeServer(200, ENVELOPE([ORDER, { ...ORDER, reference: "BK-1000002" }]));
  const r = await runExploreBookings({ phone: "0788123456" }, asDept("call_center"), CFG, fetchFn);
  assert.deepEqual(r.bookings.map((b: Json) => b.reference), ["BK-1000001", "BK-1000002"]);
});

test("the tool takes a phone or a reference and nothing else", () => {
  assert.equal(EXPLORE_TOOL.name, "explore_bookings");
  assert.deepEqual(Object.keys(EXPLORE_TOOL.input_schema.properties).sort(), ["phone", "reference"]);
  assert.equal(EXPLORE_TOOL.input_schema.additionalProperties, false);
});

test("phone numbers are read the way riders give them", () => {
  for (const p of ["0788 123 456", "+250 788 123 456", "250788123456", "078-812-3456"]) assert.equal(rwPhone(p), "+250788123456", p);
  for (const p of ["12345", "0288123456", "", "BK-1000001"]) assert.equal(rwPhone(p), null, p);
  assert.equal(reference("bk 1000001"), "BK-1000001");
  assert.equal(reference("hello"), null);
});

test("only the Call Center, IT and Administration may look up bookings", async () => {
  for (const [dept, md, ok] of [["call_center", false, true], ["it", false, true], [null, true, true], ["finance", false, false], ["fleet", false, false], ["recovery", false, false]] as const) {
    const { fetchFn, calls } = fakeServer(200, ENVELOPE([ORDER]));
    const r = await runExploreBookings({ reference: "BK-1000001" }, asDept(dept, md), CFG, fetchFn);
    assert.equal(!r.error, ok, `${dept} md=${md}`);
    if (!ok) assert.equal(calls.length, 0, "no call to the server for someone not allowed");
  }
});

test("stays off until the server address is set", async () => {
  const { fetchFn, calls } = fakeServer(200, ENVELOPE([ORDER]));
  const r = await runExploreBookings({ phone: "0788123456" }, asDept("call_center"), { url: null, key: "k" }, fetchFn);
  assert.match(r.error, /can't be looked up yet/);
  assert.equal(calls.length, 0);
});

test("a phone goes in the POST body, never in the URL", async () => {
  const { fetchFn, calls } = fakeServer(200, ENVELOPE([ORDER]));
  await runExploreBookings({ phone: "0788 123 456" }, asDept("call_center"), CFG, fetchFn);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].url, "https://kivuride-test.example/api/v2/admin/explore/orders/search?limit=20");
  assert.ok(!calls[0].url.includes("788"));
  assert.deepEqual(JSON.parse(calls[0].body!), { phone: "+250788123456" });
  assert.equal(calls[0].headers["X-API-Key"], "test-key");
});

test("a reference uses the GET", async () => {
  const { fetchFn, calls } = fakeServer(200, ENVELOPE([ORDER]));
  await runExploreBookings({ reference: "bk-1000001" }, asDept("it"), CFG, fetchFn);
  assert.equal(calls[0].method, "GET");
  assert.equal(calls[0].url, "https://kivuride-test.example/api/v2/admin/explore/orders?reference=BK-1000001&limit=20");
});

test("no amount, payment or phone ever reaches Mr. Kivu, even if the server sends one", async () => {
  const { fetchFn } = fakeServer(200, ENVELOPE([ORDER]));
  const r = await runExploreBookings({ phone: "0788123456" }, asDept("call_center"), CFG, fetchFn);
  const out = JSON.stringify(r.bookings);
  for (const bad of ["51480", "KRPAY", "+250788000000", "amount", "total", "payment_reference"]) assert.ok(!out.includes(bad), bad);
  assert.equal(r.bookings[0].place, "Coffee farm visit");
  assert.equal(r.bookings[0].status, "confirmed");
  assert.equal(r.bookings[0].ride, "accepted");
  assert.equal(r.bookings[0].refund, undefined);
});

test("statuses, cancellations and refunds come out in words", () => {
  const b = booking({ ...ORDER, status: "cancelled", cancel_reason: "weather", refund_status: "pending", refund_state: "refund pending" });
  assert.equal(b.why_cancelled, "cancelled for the weather");
  assert.equal(b.refund, "refund pending");
  assert.match(booking({ ...ORDER, status: "expired" }).status, /without payment/);
  assert.ok(booking({ ...ORDER, status: "held" }).hold_ends);
  assert.equal(booking({ ...ORDER, status: "confirmed" }).hold_ends, undefined);
});

test("server problems are explained, not guessed", async () => {
  for (const [status, re] of [[403, /explore_orders\.view/], [404, /can't be looked up/], [500, /could not answer/]] as const) {
    const { fetchFn } = fakeServer(status, {});
    const r = await runExploreBookings({ reference: "BK-1000001" }, asDept("call_center"), CFG, fetchFn);
    assert.match(r.error, re, String(status));
  }
  const down: Fetch = () => Promise.reject(new Error("timeout"));
  assert.match((await runExploreBookings({ reference: "BK-1000001" }, asDept("call_center"), CFG, down)).error, /did not answer/);
});

test("an empty answer says so; a bad phone asks again", async () => {
  const { fetchFn } = fakeServer(200, ENVELOPE([]));
  const r = await runExploreBookings({ phone: "0788123456" }, asDept("call_center"), CFG, fetchFn);
  assert.deepEqual(r.bookings, []);
  assert.match(r.note, /No Explore bookings/);
  const bad = await runExploreBookings({ phone: "12" }, asDept("call_center"), CFG, fetchFn);
  assert.match(bad.error, /not a Rwanda mobile number/);
});

test("the question log never keeps the whole phone number", () => {
  assert.deepEqual(logExplore({ phone: "0788 123 456" }), { name: "explore_bookings", input: { phone: "…456" } });
  assert.deepEqual(logExplore({ reference: "BK-1000001" }), { name: "explore_bookings", input: { reference: "BK-1000001" } });
});
