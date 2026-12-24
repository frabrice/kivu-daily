import test from "node:test";
import assert from "node:assert/strict";
import { appDrivers, liveCars } from "./cars.ts";

const inside = (lat: number, lng: number) => lat > -2.95 && lat < -0.95 && lng > 28.75 && lng < 31;
const k = (id: number, x = {}) => ({ platform_driver_id: id, full_name: `K${id}`, phone: null, vehicle_plate: "RAA 001", kivu_driver_id: null, last_location_at: "2026-12-01T00:00:00Z", last_seen_at: null, ...x });

test("states: a running trip wins, then online, the rest offline", () => {
  const cars = liveCars([{ id: 1, is_online: true }, { id: 2, is_online: true }, { id: 3, driver_status: "break" }, { id: 4, is_deleted: true }], [k(1)], new Set([1]), inside);
  assert.deepEqual(cars.map((c) => c.state), ["trip", "online", "offline"]);
  assert.equal(cars[0].name, "K1");
});
test("places: known field names, and none for 0,0 or outside Rwanda", () => {
  const at = (d: Record<string, unknown>) => { const [c] = liveCars([{ id: 1, ...d }], [], new Set(), inside); return [c.lat, c.lng]; };
  assert.deepEqual(at({ current_lat: "-1.95", current_lng: 30.06 }), [-1.95, 30.06]);
  assert.deepEqual(at({ last_location: { latitude: -1.9, longitude: 30.1 } }), [-1.9, 30.1]);
  assert.deepEqual(at({ current_lat: 0, current_lng: 0 }), [null, null]);
  assert.deepEqual(at({}), [null, null]);
});
test("reads every page once", async () => {
  const pages = [{ items: [{ id: 1 }, { id: 2 }], has_next: true }, { items: [{ id: 2 }, { id: 3 }], has_next: false }];
  let n = 0;
  const all = await appDrivers(async () => ({ ok: true, status: 200, body: { data: pages[n++] } }));
  assert.deepEqual(all.map((d) => d.id), [1, 2, 3]);
  await assert.rejects(appDrivers(async () => ({ ok: false, status: 401, body: null })), /401/);
});
