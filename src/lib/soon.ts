// Live pages reload when something changes. A sync can change many rows in
// the same second, and people keep Kivu Daily open all day in tabs they are
// not looking at. soon(load) keeps that cheap:
//  - the first change reloads at once;
//  - changes that arrive meanwhile share one more reload afterwards;
//  - a tab nobody sees waits, and catches up the moment it is looked at.

type Load = () => unknown;
const PAUSE = 1200;
const state = new WeakMap<Load, { busy: boolean; again: boolean }>();
const waiting = new Set<Load>();

export function soon(load: Load): void {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') { waiting.add(load); return; }
  const s = state.get(load) ?? { busy: false, again: false };
  state.set(load, s);
  if (s.busy) { s.again = true; return; }
  s.busy = true;
  const pause = new Promise((ok) => setTimeout(ok, PAUSE));
  const work = (async () => { await load(); })().catch((e) => console.error('reload', e));
  void Promise.all([work, pause]).then(() => {
    s.busy = false;
    if (s.again) { s.again = false; soon(load); }
  });
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const list = [...waiting];
    waiting.clear();
    list.forEach(soon);
  });
}
