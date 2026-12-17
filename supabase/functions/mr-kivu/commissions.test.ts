// Tests for Mr. Kivu's commissions lookup (commissions.ts). Run: npm run test:mr-kivu
import { test } from "node:test";
import assert from "node:assert/strict";
import { type CTrip, runCommissions, summarise } from "./commissions.ts";

const trip = (id: number, fare: number, method: string, driver = "Jean", phone = "0788111222", extra: Partial<CTrip> = {}): CTrip =>
  ({ id, total_fare: fare, payment_method: method, driver_name: driver, driver_phone: phone, platform_driver_id: 1, kivu_driver_id: null, company: null, decision: null, ...extra });

test("10% of cash fares is owed; app payments are already taken", () => {
  const s = summarise([trip(1, 10000, "cash"), trip(2, 5000, "mobile_money")], []);
  assert.equal(s.total.expected, 1500);
  assert.equal(s.total.cash, 1000);
  assert.equal(s.total.byApp, 500);
  assert.equal(s.total.owed, 1000);
});

test("what the Call Center recorded as paid comes off, matched by phone", () => {
  const s = summarise([trip(1, 10000, "cash")], [{ day: "2026-12-15", driver_name: "J. B.", driver_phone: "+250 788 111 222", amount_owed: 1000, outcome: "paid", promised_date: null, amount_paid: 600, created_at: "2026-12-15T10:00:00Z" }]);
  assert.equal(s.drivers[0].paid, 600);
  assert.equal(s.drivers[0].owed, 400);
  assert.equal(s.drivers[0].last?.outcome, "paid");
});

test("company trips and exempt trips owe nothing; a saved decision wins", () => {
  const s = summarise([
    trip(1, 10000, "cash", "A", "0788000001", { company: [{ client_id: "c" }] }),
    trip(2, 10000, "cash", "B", "0788000002", { decision: { exempt: true } }),
    trip(3, 10000, "cash", "C", "0788000003", { company: { client_id: "c" }, decision: { exempt: false } }),
  ], []);
  assert.equal(s.exempt, 2);
  assert.equal(s.total.owed, 1000);
  assert.equal(s.drivers[0].name, "C");
});

test("the lookup reads with the asker's own access and caps the period", async () => {
  const reads: string[] = [];
  const q = (rows: unknown[]) => { const b: Record<string, unknown> = {}; for (const m of ["select", "eq", "or", "order", "gte", "lte"]) b[m] = () => b; b.range = () => Promise.resolve({ data: rows, error: null }); return b; };
  const db = { from: (t: string) => { reads.push(t); return q(t === "platform_trips" ? [trip(1, 20000, "cash", "Aline", "0788999000")] : []); } };
  const r = await runCommissions({ from: "2026-12-10", to: "2026-12-16" }, db, "2026-12-18");
  assert.deepEqual(reads.sort(), ["commission_followups", "platform_trips"]);
  assert.equal(r.totals.still_owed, 2000);
  assert.equal(r.drivers[0].driver, "Aline");
  const one = await runCommissions({ driver: "0788 999 000" }, db, "2026-12-18");
  assert.equal(one.drivers.length, 1);
  const long = await runCommissions({ from: "2026-10-01", to: "2026-12-16" }, db, "2026-12-18");
  assert.match(long.error, /31 days/);
});
