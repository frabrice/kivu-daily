import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerMissing, controlNeeded, emptyFine, fineMissing, paperState, whoHad, type NewFine } from '../src/lib/fineRules.ts';

const T = '2026-12-26';
const f = (x: Partial<NewFine> = {}): NewFine => ({ ...emptyFine(), date: '2026-12-20', amount: '25000', driver: 'a', ...x });
const open = [{ id: '1', date: '2026-11-20', time: null, amount: 165500 }];
const base = { open, mode: 'changed' as const, reason: '', shown: '', cleared: [] as string[], fresh: [] as NewFine[] };

test('who had the car on the day of the fine', () => {
  const list = [{ id: 'a', from: '2026-11-01', to: '2026-11-17' }, { id: 'b', from: '2026-11-18', to: '2026-11-27' }, { id: 'c', from: '2026-11-27', to: null }];
  assert.deepEqual(whoHad(list, '2026-11-20'), ['b']);
  assert.deepEqual(whoHad(list, '2026-11-27'), ['b', 'c']); // two people: nobody is chosen for you
  assert.deepEqual(whoHad(list, T), ['c']);
  assert.deepEqual(whoHad(list, '2026-10-01'), []);
  assert.deepEqual(whoHad(list, ''), []);
});
test('a new fine needs its date, amount and driver', () => {
  assert.equal(fineMissing(f(), T), '');
  assert.match(fineMissing(f({ date: '' }), T), /date/);
  assert.match(fineMissing(f({ date: '2026-12-27' }), T), /future/);
  assert.match(fineMissing(f({ amount: '' }), T), /amount/);
  assert.match(fineMissing(f({ driver: '' }), T), /who had/);
});
test('the number on the website must match the list', () => {
  assert.match(answerMissing({ ...base, mode: '' }, T), /Choose/);
  assert.equal(answerMissing({ ...base, mode: 'same' }, T), '');
  assert.match(answerMissing({ ...base, mode: 'cant' }, T), /why/);
  assert.match(answerMissing(base, T), /Add the new fine/);
  assert.match(answerMissing({ ...base, fresh: [f()] }, T), /how many/);
  assert.match(answerMissing({ ...base, fresh: [f()], shown: '1' }, T), /shows 1 and your list has 2/);
  assert.equal(answerMissing({ ...base, fresh: [f()], shown: '2' }, T), '');
  assert.equal(answerMissing({ ...base, cleared: ['1'], shown: '0' }, T), '');
  assert.equal(answerMissing({ ...base, cleared: ['1'], fresh: [f()], shown: '1' }, T), '');
});
test('the same fine is never written twice', () => {
  assert.match(answerMissing({ ...base, fresh: [f(), f()], shown: '3' }, T), /twice/);
  assert.equal(answerMissing({ ...base, fresh: [f(), f({ time: '10:30' })], shown: '3' }, T), '');
  const again = f({ date: '2026-11-20', amount: '165500' });
  assert.match(answerMissing({ ...base, fresh: [again], shown: '2' }, T), /twice/);
  assert.equal(answerMissing({ ...base, cleared: ['1'], fresh: [again], shown: '1' }, T), '');
});
test('a 2026 car waits two years for its contrôle technique', () => {
  assert.equal(controlNeeded(2026, false, T), false);
  assert.equal(controlNeeded(2026, false, '2027-12-31'), false);
  assert.equal(controlNeeded(2026, true, '2028-01-01'), true);
  assert.equal(controlNeeded(2021, true, T), true);
  assert.equal(controlNeeded(null, true, T), false); // no year yet: what we wrote when the car came
  assert.equal(controlNeeded(null, false, T), true);
});
test('the state of a paper', () => {
  const c = { needed: true, has: true, ends: null as string | null };
  assert.equal(paperState({ ...c, needed: false }, T), 'not_needed');
  assert.equal(paperState({ ...c, has: false }, T), 'missing');
  assert.equal(paperState(c, T), 'ok');
  assert.equal(paperState({ ...c, ends: '2026-12-25' }, T), 'ended');
  assert.equal(paperState({ ...c, ends: T }, T), 'soon');
  assert.equal(paperState({ ...c, ends: '2027-01-25' }, T), 'soon');
  assert.equal(paperState({ ...c, ends: '2027-01-26' }, T), 'ok');
});
