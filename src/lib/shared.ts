import { useEffect, useState } from 'react';

// Small facts that many parts of a page need at once (who holds which duty,
// what the person may open). One request serves them all, the next page has the
// answer from the start, and it is asked again when it is over a minute old.
const FRESH = 60_000;
interface Entry { value?: unknown; at: number; asking?: Promise<void>; tell: Set<() => void> }
const store = new Map<string, Entry>();

/** ask() returns null when it failed: the last known answer then stays. */
export function useShared<T>(key: string | null, ask: () => PromiseLike<T | null>, empty: T): T {
  const [, redraw] = useState(0);
  const v = key ? store.get(key)?.value : undefined;
  useEffect(() => {
    if (!key) return;
    const e: Entry = store.get(key) ?? { at: 0, tell: new Set() };
    store.set(key, e);
    const l = () => redraw((n) => n + 1);
    e.tell.add(l);
    if (e.value !== v) l(); // it arrived between drawing and listening
    if (!e.asking && Date.now() - e.at > FRESH) {
      e.asking = Promise.resolve(ask()).then((v) => {
        if (v !== null) { e.value = v; e.at = Date.now(); }
      }, () => undefined).then(() => { e.asking = undefined; e.tell.forEach((f) => f()); });
    }
    return () => { e.tell.delete(l); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return v === undefined ? empty : (v as T);
}
