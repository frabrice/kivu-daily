import { test } from 'node:test';
import assert from 'node:assert/strict';
import { downloadProblem, finds, latestDownloads, mondayOf, newPeople, showPhone } from '../src/lib/usersMath.ts';
import type { DownloadCount, UserRow, UsersStats } from '../src/lib/usersMath.ts';

const rows: UsersStats['new'] = [
  { day: '2026-12-13', ch: 'all', n: 9 }, { day: '2026-12-14', ch: 'all', n: 1 }, { day: '2026-12-20', ch: 'all', n: 2 },
  { day: '2026-12-26', ch: 'all', n: 4 }, { day: '2026-12-26', ch: 'app', n: 3 },
];
test('weeks start on Monday, across a new year too', () => {
  assert.equal(mondayOf('2026-12-26'), '2026-12-21'); assert.equal(mondayOf('2026-12-21'), '2026-12-21');
  assert.equal(mondayOf('2026-12-27'), '2026-12-21'); assert.equal(mondayOf('2027-01-01'), '2026-12-28');
});
test('new people: empty days are shown, other channels and older days are not', () => {
  const d = newPeople(rows, 'all', 'day', '2026-12-26', 7);
  assert.equal(d.length, 7); assert.deepEqual([d[0], d[1], d[6]], [{ day: '2026-12-20', n: 2 }, { day: '2026-12-21', n: 0 }, { day: '2026-12-26', n: 4 }]);
  assert.deepEqual(newPeople(rows, 'all', 'week', '2026-12-26', 2), [{ day: '2026-12-14', n: 3 }, { day: '2026-12-21', n: 4 }]);
});
const counts: DownloadCount[] = [
  { store: 'android', day: '2026-12-20', total: 900, note: null }, { store: 'android', day: '2026-12-10', total: 850, note: null }, { store: 'ios', day: '2026-12-20', total: 300, note: null },
];
test('downloads: the latest of each store, and its growth', () => {
  assert.deepEqual(latestDownloads(counts, 'android'), { total: 900, day: '2026-12-20', grew: 50, since: '2026-12-10' });
  assert.equal(latestDownloads(counts, 'ios')!.grew, null); assert.equal(latestDownloads([], 'ios'), null);
});
test('downloads: a wrong number is stopped, a correction of the same day is not', () => {
  const sorted = [...counts].sort((a, b) => a.day.localeCompare(b.day));
  const p = (t: string, d: string) => downloadProblem(t, d, 'android', sorted, '2026-12-26');
  assert.equal(p('950', '2026-12-26'), null); assert.equal(p('890', '2026-12-20'), null);
  assert.match(p('500', '2026-12-26')!, /already 900/); assert.match(p('880', '2026-12-05')!, /only 850/);
  assert.match(p('500+', '2026-12-26')!, /digits/); assert.match(p('', '2026-12-26')!, /digits/); assert.match(p('950', '2026-12-27')!, /future/);
});
const person = (k: string, phone: string, name: string | null = null) => ({ k, phone, name }) as UserRow;
test('phones are shown and found in the usual ways', () => {
  const a = person('780000001', '250780000001', 'Example Person');
  assert.equal(showPhone(a), '0780 000 001'); assert.equal(showPhone(person('447700900123', '447700900123')), '+447700900123'); assert.equal(showPhone(person('bad:07812', '07812')), '07812');
  for (const q of ['0780 000 001', '+250 780 000 001', '780000', 'example', '']) assert.ok(finds(a, q), q);
  for (const q of ['0788', 'nobody', '9999']) assert.ok(!finds(a, q), q);
});
