import test from 'node:test';
import assert from 'node:assert/strict';
import { ago, blanks, fill, sendHour, smsParts, sortAsks, waitOf } from '../src/lib/messageRules.ts';

const now = Date.parse('2027-01-05T10:00:00Z');
const at = (h: number) => new Date(now + h * 3600_000).toISOString();
const ask = (x: object) => ({ urgent: null, due_at: at(5), with_key: null, with_replied_at: null, ...x });

test('an SMS is counted like the network counts it', () => {
  assert.equal(smsParts('a'.repeat(160)), 1);
  assert.equal(smsParts('a'.repeat(161)), 2);
  assert.equal(smsParts('é'.repeat(100)), 1);
  assert.equal(smsParts('ê'.repeat(70)), 1);
  assert.equal(smsParts('ê'.repeat(71)), 2);
  assert.equal(smsParts('It’s'), 1);
});
test('blanks are found once, and filled only when written', () => {
  assert.deepEqual(blanks('{road} and {time}', '{road}', null), ['road', 'time']);
  assert.equal(fill('{road} at {time}', { road: 'KN 3', time: ' ' }), 'KN 3 at {time}');
});
test('time with a department is not late', () => {
  assert.equal(waitOf(ask({ due_at: at(-3) }), now), 'late');
  assert.equal(waitOf(ask({ due_at: at(-3), with_key: 'route_it' }), now), 'dept');
  assert.equal(waitOf(ask({ due_at: at(1), with_key: 'route_it', with_replied_at: at(-1) }), now), 'soon');
  assert.equal(waitOf(ask({}), now), 'ok');
});
test('danger comes first, then the oldest, then what a department has', () => {
  const l = [ask({ id: 'dept', with_key: 'x', due_at: at(-9) }), ask({ id: 'b', due_at: at(4) }), ask({ id: 'a', due_at: at(2) }), ask({ id: 'd', urgent: 'danger', due_at: at(9) })];
  assert.deepEqual(sortAsks(l, now).map((x) => (x as unknown as { id: string }).id), ['d', 'a', 'b', 'dept']);
});
test('times in words, and the hours for messages', () => {
  assert.equal(ago(at(-1), now), '1 hour'); assert.equal(ago(at(-50), now), '2 days'); assert.equal(ago(at(1), now), 'just now');
  assert.ok(sendHour('06:00')); assert.ok(!sendHour('20:00')); assert.ok(!sendHour('05:59'));
});
