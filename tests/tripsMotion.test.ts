import { test } from 'node:test';
import assert from 'node:assert/strict';
import { along, bend, byDay, byHour, clock, inPeriod, kigaliMinute, laneOf, sumUp } from '../src/lib/tripsMotion.ts';
import type { MotionTrip } from '../src/lib/tripsMotion.ts';

const trip = (x: Partial<MotionTrip> = {}): MotionTrip => ({
  id: 1, status: 'completed', created_at: '2026-12-25T10:00:00Z', requested_at: '2026-12-25T10:00:00Z', accepted_at: '2026-12-25T10:01:00Z', started_at: '2026-12-25T10:10:00Z',
  pickup_lat: -1.95, pickup_lng: 30.06, destination_lat: -1.96, destination_lng: 30.13, actual_duration_minutes: 20, estimated_duration_minutes: 18,
  actual_distance_km: 8, estimated_distance_km: 7, total_fare: 6000, payment_method: 'cash', dispatch_method: 'app', ...x,
});
test('the clock is Kigali time, over midnight too', () => {
  assert.equal(kigaliMinute('2026-12-25T10:10:00Z'), 730); assert.equal(kigaliMinute('2026-12-25T22:30:00Z'), 30); assert.equal(clock(730), '12:10');
});
test('a trip is a line from pickup to destination; a wrong place is left out', () => {
  assert.deepEqual(laneOf(trip()), { id: 1, outcome: 'done', from: [30.06, -1.95], to: [30.13, -1.96], start: 730, end: 775, side: 1 });
  assert.equal(laneOf(trip({ destination_lat: 0, destination_lng: 0 })), null); assert.equal(laneOf(trip({ pickup_lat: null })), null);
  assert.equal(laneOf(trip({ status: 'driver_arrived' }))!.outcome, 'live');
});
test('the light starts at the pickup and ends at the destination', () => {
  const a = { x: 0, y: 0 }, b = { x: 100, y: 0 }, c = bend(a, b, 1);
  assert.deepEqual(along(a, c, b, 0), a); assert.deepEqual(along(a, c, b, 1), b); assert.equal(along(a, c, b, 0.5).y, 10);
});
test('days: the late evening belongs to the next Kigali day, and empty days are kept', () => {
  const d = byDay([trip(), trip({ status: 'cancelled', created_at: '2026-12-25T22:30:00Z' })], '2026-12-26', 3);
  assert.deepEqual(d.map((x) => [x.day, x.done, x.cancelled, x.all]), [['2026-12-24', 0, 0, 0], ['2026-12-25', 1, 0, 1], ['2026-12-26', 0, 1, 1]]);
  assert.ok(inPeriod('2026-12-25T22:30:00Z', 'today', '2026-12-26')); assert.ok(!inPeriod('2026-12-25T10:00:00Z', 'today', '2026-12-26'));
  assert.ok(inPeriod('2026-12-20T10:00:00Z', '7d', '2026-12-26')); assert.ok(!inPeriod('2026-12-19T10:00:00Z', '7d', '2026-12-26'));
  assert.ok(inPeriod('2026-12-25T10:00:00Z', 'day:2026-12-25', '2026-12-26')); assert.equal(byHour([trip()])[12], 1);
});
test('money and kilometres count finished trips only', () => {
  const s = sumUp([trip(), trip({ total_fare: 2000, actual_distance_km: null }), trip({ status: 'cancelled', total_fare: 9000 }), trip({ status: 'requested', accepted_at: null })]);
  assert.deepEqual([s.all, s.done, s.cancelled, s.live, s.fares, s.km, s.average, s.finishedShare, s.wait], [4, 2, 1, 1, 8000, 15, 4000, 67, 60]);
  assert.equal(sumUp([]).finishedShare, null);
});
