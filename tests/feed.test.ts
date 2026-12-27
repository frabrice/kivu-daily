import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// The app's own database client and React are swapped for tiny stand-ins.
const fake = {
  signIn: undefined as unknown as (e: string, s: unknown) => void, changed: [] as (() => void)[], open: 0,
};
(globalThis as unknown as { fake: typeof fake }).fake = fake;
(globalThis as unknown as { document: unknown }).document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
const stub = (code: string) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true });
registerHooks({
  resolve(name, ctx, next) {
    if (name === 'react') return stub('export const useSyncExternalStore = (_s, get) => get();');
    if (name === './supabase') return stub(`
      const f = globalThis.fake;
      export const supabase = {
        auth: { onAuthStateChange: (cb) => { f.signIn = cb; } },
        channel: () => { const c = { on: (_a, _b, cb) => { f.changed.push(cb); return c; }, subscribe: () => { f.open++; return c; } }; return c; },
        removeChannel: () => { f.open--; },
      };`);
    if (name === './soon') return next('./soon.ts', ctx);
    return next(name, ctx);
  },
});
const { createFeed } = await import('../src/lib/feed.ts');
const { linkTransactions } = await import('../src/lib/financeLinks.ts');
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const person = (id: string) => fake.signIn('SIGNED_IN', { user: { id } });

test('two viewers share one read and one live channel; the copy is kept for next time', async () => {
  let n = 0; const f = createFeed({ name: 'a', live: ['tasks'], load: async () => ++n });
  const off1 = f.subscribe(() => {}), off2 = f.subscribe(() => {});
  await wait(5); assert.equal(n, 1); assert.equal(f.get(), 1); assert.equal(fake.open, 1);
  off1(); off2(); assert.equal(fake.open, 0); assert.equal(f.get(), 1);
  const off3 = f.subscribe(() => {}); assert.equal(f.get(), 1); await wait(5); assert.equal(f.get(), 2); off3();
});
test('reload during a read reads once more, so a change just saved is seen', async () => {
  let v = 'old', n = 0; const f = createFeed({ name: 'b', live: [], load: async () => { n++; const x = v; await wait(20); return x; } });
  const off = f.subscribe(() => {}); await wait(5); v = 'new';
  await Promise.all([f.reload(), f.reload(), f.reload()]);
  assert.equal(f.get(), 'new'); assert.equal(n, 2); off();
});
test('a failed read keeps the last copy and says why', async () => {
  const err = console.error; console.error = () => undefined;
  let bad = false; const f = createFeed({ name: 'c', live: [], load: async () => { if (bad) throw new Error('offline'); return 1; } });
  const off = f.subscribe(() => {}); await wait(5); bad = true; await f.reload();
  assert.equal(f.get(), 1); assert.equal(f.error(), 'offline');
  bad = false; await f.reload(); assert.equal(f.error(), ''); off(); console.error = err;
});
test('another person never sees the last one\'s copy, even when they sign in mid-read', async () => {
  person('ann'); let me = 'ann';
  const f = createFeed({ name: 'd', live: [], load: async () => { const x = me; await wait(20); return x; } });
  const off = f.subscribe(() => {}); await wait(30); assert.equal(f.get(), 'ann');
  me = 'ben'; person('ben'); assert.equal(f.get(), null); await wait(50); assert.equal(f.get(), 'ben');
  void f.reload(); await wait(5); off(); me = 'cat'; person('cat'); assert.equal(f.get(), null);
  const seen: unknown[] = []; const off2 = f.subscribe(() => seen.push(f.get())); await wait(60);
  assert.equal(f.get(), 'cat'); assert.ok(!seen.includes('ben')); off2();
});
test('the same person signing in again keeps the copy', async () => {
  person('dan'); const f = createFeed({ name: 'e', live: [], load: async () => 7 });
  const off = f.subscribe(() => {}); await wait(5); person('dan'); assert.equal(f.get(), 7); off();
});
test('a transaction gets its account, car, driver and people from the lists', () => {
  const l = { accounts: [{ id: 'a' }], vehicles: [{ id: 'v' }], drivers: [{ id: 'd' }], people: [{ id: 'p' }], documents: [{ id: 'x' }] } as never;
  const [t, u] = linkTransactions([{ id: '1', account_id: 'a', linked_vehicle_id: 'v', linked_driver_id: 'd', prepared_by: 'p', approved_by: 'gone', supporting_document_id: 'x' }, { id: '2' }] as never, l);
  assert.equal(t.account?.id, 'a'); assert.equal(t.linked_vehicle?.id, 'v'); assert.equal(t.linked_driver?.id, 'd');
  assert.equal(t.preparer?.id, 'p'); assert.equal(t.approver, null); assert.equal(t.supporting_document?.id, 'x'); assert.equal(u.account, null);
});
