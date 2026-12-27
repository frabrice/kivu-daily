import test from 'node:test';
import assert from 'node:assert/strict';
import { callName, hours, stars, stepText, weekMessage, weekStep, type WeekRow } from '../src/lib/successRules.ts';

const row = (x: Partial<WeekRow> = {}): WeekRow => ({ id: 'a', name: 'NGOGA Innocent', phone: '0780000000', kept_off: false, days: 7, online: 3600, low: 1, trips: 10, offered: 20, accepted: 10, lost: 0, fares: 160000, target: 157500, before: 100000, before_days: 7, sent_at: null, body: null, ...x });

test('names and hours read well', () => {
  assert.equal(callName('NGOGA MUSONI Innocent'), 'Innocent');
  assert.equal(callName('Elie DUSABE'), 'Elie');
  assert.equal(callName('TUYISHIME DJABIRU '), 'DJABIRU');
  assert.equal(hours(412), '6 h 52');
  assert.equal(hours(1), '1 minute');
});
test('the week names one thing: the first step that fails', () => {
  assert.equal(weekStep(row({ low: 5, lost: 4, fares: 0 })), 'online');
  assert.equal(weekStep(row({ offered: 20, accepted: 1, lost: 4 })), 'yes');
  assert.equal(weekStep(row({ lost: 2 })), 'finish');
  assert.equal(weekStep(row({ fares: 1000 })), 'earn');
  assert.equal(weekStep(row()), null);
  assert.equal(weekStep(row({ target: 0, fares: 0 })), null);
});
test('nobody is the best without a trip, and nobody gets both names', () => {
  assert.deepEqual(stars([row({ trips: 0, fares: 0 })]), { best: null, better: null });
  assert.deepEqual(stars([row(), row({ id: 'b', fares: 50000, before: 10000 }), row({ id: 'c', fares: 40000, before: 0, before_days: 2 })]), { best: 'a', better: 'b' });
});
test('the message has the numbers, one advice and no empty line of praise', () => {
  const m = weekMessage(row({ low: 6 }), [14, 15, 8], 'best', 'Innocent', 'rw');
  for (const x of ['Muraho Innocent', '160,000 RWF', '14:00, 15:00, 08:00', 'Turagushimiye', 'nibura amasaha 8', '6023']) assert.ok(m.includes(x), x);
  assert.ok(!/undefined|null|\n\n\n|—/.test(m));
  const plain = weekMessage(row(), [], null, null, 'en');
  assert.ok(!plain.includes('Best driver') && !plain.includes('Clients ask') && !/undefined|null|\n\n\n/.test(plain));
  assert.ok(weekMessage(row({ id: 'b' }), [], null, 'Innocent', 'fr').includes('Meilleur chauffeur de la semaine : Innocent'));
});
test('a step reads as one plain sentence', () => {
  const f = { online: 0, offered: 9, accepted: 0, lost: 1, trips: 0, fares: 0, low_days: 3, days: 7 };
  assert.equal(stepText('online', f), 'Not online at all yesterday. Under 8 hours on 3 of the last 7 days.');
  assert.equal(stepText('finish', f), '1 trip cancelled after a yes this week, 0 finished.');
});
