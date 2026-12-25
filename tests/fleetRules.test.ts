import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayOfOwner, shareOfToday, step, type Unpaid } from '../src/lib/fleetRules.ts';

const u = (x: Partial<Unpaid>): Unpaid => ({ owes: 0, rate: 45000, missedYesterday: true, agreedDay: null, promise: null, takenOn: null, paidSince: false, ...x });
const T = '2026-12-25'; // a Friday

test('the ladder: call, meet, stop, change the driver', () => {
  assert.equal(step(u({}), T), 'ok');
  assert.equal(step(u({ owes: 45000 }), T), 'call');
  assert.equal(step(u({ owes: 20000, missedYesterday: false }), T), 'part');
  assert.equal(step(u({ owes: 90000 }), T), 'meet');
  assert.equal(step(u({ owes: 45000, promise: 'broken' }), T), 'meet');
  assert.equal(step(u({ owes: 90000, promise: 'broken' }), T), 'stop');
  assert.equal(step(u({ owes: 135000 }), T), 'stop');
  assert.equal(step(u({ owes: 135000, takenOn: '2026-12-24' }), T), 'stopped');
  assert.equal(step(u({ owes: 135000, takenOn: '2026-12-23' }), T), 'change');
  assert.equal(step(u({ owes: 135000, takenOn: '2026-12-20', paidSince: true }), T), 'stopped');
});
test('a date to pay holds the ladder until it passes', () => {
  assert.equal(step(u({ owes: 200000, promise: 'pending' }), T), 'plan');
  assert.equal(step(u({ owes: 200000, agreedDay: T }), T), 'plan');
  assert.equal(step(u({ owes: 200000, agreedDay: '2026-12-24' }), T), 'stop');
});
test('an owner is paid on their own weekday, never in the past', () => {
  assert.equal(dayOfOwner('2026-12-24', 'friday', '2026-12-21'), '2026-12-25');
  assert.equal(dayOfOwner('2026-12-24', 'Wednesday', '2026-12-21'), '2026-12-30');
  assert.equal(dayOfOwner('2026-12-22', null, '2026-12-21'), '2026-12-22');
  assert.equal(dayOfOwner('2026-11-12', 'thursday', T), T);
});
test('the weekly checks are shared over the days left', () => {
  assert.equal(shareOfToday(22, 0, '2026-12-20'), 4); // Sunday, seven days
  assert.equal(shareOfToday(20, 2, '2026-12-20'), 2);
  assert.equal(shareOfToday(5, 0, '2026-12-26'), 5);  // Saturday: all that is left
  assert.equal(shareOfToday(0, 3, T), 0);
});
