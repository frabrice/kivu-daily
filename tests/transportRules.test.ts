import test from 'node:test';
import assert from 'node:assert/strict';
import { betterTravel, howLong, inTheWay, phoneGood, phoneText, presses, rideNow, rideState } from '../src/lib/transportRules.ts';

const now = Date.parse('2027-01-05T12:30:00Z');
const at = (m: number) => new Date(now + m * 60_000).toISOString();
const ride = (x: object = {}) => ({ way: 'in' as const, change: at(30), at: at(0), alone: false, picked_at: null, arrived_at: null, home_at: null, no_moto_at: null, rider_id: 'r', car: false, ...x });

test('the ride on top of the page comes an hour before and goes when it is over', () => {
  assert.ok(rideNow([ride({ at: at(59), change: at(89) })], now));
  assert.equal(rideNow([ride({ at: at(61), change: at(91) })], now), null);
  assert.equal(rideNow([ride({ arrived_at: at(-1) })], now), null);
  assert.equal(rideNow([ride({ alone: true })], now), null);
  assert.ok(rideNow([ride({ way: 'out', at: at(-120), change: at(-120) })], now), 'still waits for Home');
  assert.equal(rideNow([ride({ way: 'out', at: at(-120), change: at(-120), home_at: at(-60) })], now), null);
});
test('"No moto" can be pressed 10 minutes after the pickup time, not before', () => {
  assert.deepEqual(presses(ride(), now), ['picked']);
  assert.deepEqual(presses(ride({ at: at(-9) }), now), ['picked']);
  assert.deepEqual(presses(ride({ at: at(-10) }), now), ['picked', 'no_moto']);
  assert.deepEqual(presses(ride({ at: at(-10), no_moto_at: at(0) }), now), ['picked', 'arrived']);
  assert.deepEqual(presses(ride({ at: at(-10), picked_at: at(-5) }), now), ['arrived']);
});
test('going home: Home is there once the person left', () => {
  assert.deepEqual(presses(ride({ way: 'out', change: at(0) }), now), ['picked']);
  assert.deepEqual(presses(ride({ way: 'out', change: at(0), picked_at: at(0) }), now), ['home']);
  assert.deepEqual(presses(ride({ way: 'out', at: at(-30), change: at(-30) }), now), ['home', 'no_moto']);
});
test('how a ride stands', () => {
  assert.equal(rideState(ride({ rider_id: null }), now), 'none');
  assert.equal(rideState(ride({ rider_id: null, car: true }), now), 'soon');
  assert.equal(rideState(ride({ at: at(-11) }), now), 'late');
  assert.equal(rideState(ride({ at: at(300), change: at(330) }), now), 'planned');
  assert.equal(rideState(ride({ no_moto_at: at(-1), rider_id: null }), now), 'no_moto');
});
test('the pickup time follows the real road', () => {
  assert.equal(betterTravel(20, 33), 35);
  assert.equal(betterTravel(20, 22), null);
  assert.equal(betterTravel(20, null), null);
});
test('phones, lengths and the car calendar', () => {
  assert.equal(phoneText('250788123456'), '0788 123 456');
  assert.ok(phoneGood('0788 123 456') && phoneGood('+250788123456') && !phoneGood('123'));
  assert.equal(howLong(90), '1 h 30 min'); assert.equal(howLong(1440), '1 day'); assert.equal(howLong(120), '2 hours');
  const busy = [{ start: at(0), end: at(60) }];
  assert.ok(inTheWay(busy, now + 59 * 60_000, now + 90 * 60_000));
  assert.equal(inTheWay(busy, now + 60 * 60_000, now + 90 * 60_000), null);
});
