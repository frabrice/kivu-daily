import test from 'node:test';
import assert from 'node:assert/strict';
import { chatter, ground, headline, hillLine, hills, saveText } from '../src/lib/itWalk.ts';

const D = (x = {}) => ({ name: 'Baptiste', mine: true, days: [], week: 0, total: 0, areas: [], latest: [], github: null, app: { ok_at: null, down: null }, trips: { asked: 0, done: 0 }, online: 0, requests: [], refunds: [], cases: [], first: [], said: [], live_left: 0, ...x }) as never;

test('a big day is the highest hill and an empty day is flat', () => {
  const h = hills([{ d: 'a', n: 0 }, { d: 'b', n: 100 }, { d: 'c', n: 25 }], 300, 200, 100);
  assert.deepEqual(h.map((x) => x.y), [200, 100, 150]);
  assert.equal(ground(h, h[1].x, 200), 100);
  assert.equal(ground(h, -5, 200), 200);
  const mid = ground(h, (h[0].x + h[1].x) / 2, 200);
  assert.ok(mid > 100 && mid < 200);
});
test('no saves at all does not break the ground', () => { const h = hills([{ d: 'a', n: 0 }, { d: 'b', n: 0 }], 100, 50, 40); assert.equal(ground(h, 50, 50), 50); assert.equal(ground([], 5, 50), 50); });
test('the headline puts a broken app first', () => {
  assert.equal(headline(D({ app: { ok_at: null, down: 'x' }, requests: [1] }), 2), 'Wahala! App no dey answer.');
  assert.equal(headline(D(), 0), 'Nobody dey wait for you. Code in peace.');
  assert.equal(headline(D(), 1), 'One person dey wait for you.');
  assert.equal(headline(D({ requests: [1], cases: [1] }), 1), '3 people dey wait for you.');
});
test('he says true things only', () => {
  const l = chatter(D({ trips: { asked: 7, done: 4 } }), 0, 9);
  assert.ok(l.some((x) => x.startsWith('7 trips today, 4 don finish')));
  assert.ok(!l.some((x) => x.includes('saves since October')));
  assert.ok(chatter(D({ app: { ok_at: null, down: 'x' } }), 0, 9)[0].startsWith('Drop everything'));
  assert.ok(hillLine({ d: '2026-12-15', n: 121 }, '2026-12-27').startsWith('15 December: 121 saves'));
});
test('a save reads like a sentence', () => { assert.deepEqual(saveText('feat(kids): change the first day'), { part: 'kids', text: 'Change the first day' }); assert.deepEqual(saveText('trigger deployment'), { part: null, text: 'Trigger deployment' }); });
