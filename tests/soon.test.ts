import { test } from 'node:test';
import assert from 'node:assert/strict';

const doc = { visibilityState: 'visible', on: null as null | (() => void), addEventListener(_: string, f: () => void) { doc.on = f; } };
(globalThis as unknown as { document: unknown }).document = doc;
const { soon } = await import('../src/lib/soon.ts');
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('twenty changes at once: one reload now, one after', async () => {
  let n = 0; const load = async () => { n++; };
  for (let i = 0; i < 20; i++) soon(load);
  assert.equal(n, 1);
  await wait(1300); assert.equal(n, 2);
  await wait(1300); assert.equal(n, 2);
  soon(load); assert.equal(n, 3);
});
test('a slow reload is never started twice, and the last change is not lost', async () => {
  let now = 0, most = 0, n = 0; const load = async () => { n++; now++; most = Math.max(most, now); await wait(1500); now--; };
  soon(load); await wait(200); soon(load); await wait(1100); soon(load); await wait(1900);
  assert.equal(most, 1); assert.equal(n, 2);
});
test('a hidden tab waits and catches up once; a failing reload does not stop later ones', async () => {
  let n = 0; const load = () => { n++; throw new Error('offline'); };
  const err = console.error; console.error = () => undefined;
  doc.visibilityState = 'hidden'; soon(load); soon(load); assert.equal(n, 0);
  doc.visibilityState = 'visible'; doc.on!(); assert.equal(n, 1);
  await wait(1300); soon(load); assert.equal(n, 2); console.error = err;
});
