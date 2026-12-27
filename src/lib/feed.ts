import { useSyncExternalStore } from 'react';
import { supabase } from './supabase';
import { soon } from './soon';

// One shared copy of a list for every page and panel that shows it.
//  - parts that open together share one request and one live channel;
//  - a page that opens again shows the last copy at once and refreshes it;
//  - coming back to the tab refreshes a copy that is no longer fresh;
//  - when another person signs in on this computer, every copy is dropped.

const drop = new Set<() => void>();
let who: string | null | undefined;
supabase.auth.onAuthStateChange((_e, s) => {
  const id = s?.user?.id ?? null;
  const other = who !== undefined && who !== id;
  who = id;
  if (other) drop.forEach((f) => f());
});
/** Runs when the signed-in person changes, for data kept outside a feed. */
export const onOtherPerson = (f: () => void) => { drop.add(f); };

export interface Feed<T> {
  subscribe: (l: () => void) => () => void;
  get: () => T | null;
  /** Why the last read failed, or ''. */
  error: () => string;
  /** Reads again now. Several calls while one read is under way share the next read. */
  reload: () => Promise<void>;
}

export interface FeedSpec<T> {
  name: string;
  /** Tables whose changes refresh it ("tasks" or "tasks:user_id=eq.<id>"). */
  live: string[];
  /** prev is the copy shown now; throw to keep it when the read failed. */
  load: (prev: T | null) => Promise<T>;
  /** After this long, coming back to the tab refreshes it. */
  fresh?: number;
}

let seq = 0;
export function createFeed<T>({ name, live, load, fresh = 60_000 }: FeedSpec<T>): Feed<T> {
  let snap: T | null = null;
  let error = '';
  let at = 0, turn = 0;
  let reading: Promise<void> | null = null, next: Promise<void> | null = null;
  let channel: ReturnType<typeof supabase.channel> | null = null;
  const listeners = new Set<() => void>();
  const tell = () => listeners.forEach((l) => l());

  const read = (): Promise<void> => {
    const mine = turn;
    reading = (async () => {
      try {
        const data = await load(snap);
        if (mine === turn) { snap = data; at = Date.now(); error = ''; }
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
        console.error(`${name}: could not refresh`, e);
      }
    })().finally(() => {
      reading = null; tell();
      // Another person signed in meanwhile, so that answer was thrown away.
      if (mine !== turn && listeners.size && !next) void read();
    });
    return reading;
  };
  const reload = (): Promise<void> => {
    if (!reading) return read();
    next ??= reading.then(() => { next = null; return reading ?? read(); });
    return next;
  };
  const back = () => { if (document.visibilityState === 'visible' && Date.now() - at > fresh) soon(reload); };

  drop.add(() => { turn++; snap = null; at = 0; tell(); if (listeners.size) void reload(); });

  return {
    get: () => snap,
    error: () => error,
    reload,
    subscribe: (l) => {
      listeners.add(l);
      if (listeners.size === 1) {
        let ch = supabase.channel(`${name}-${++seq}`);
        for (const t of live) {
          const [table, filter] = t.split(':');
          ch = ch.on('postgres_changes', { event: '*', schema: 'public', table, ...(filter ? { filter } : {}) }, () => soon(reload));
        }
        channel = ch.subscribe();
        document.addEventListener('visibilitychange', back);
        if (!reading) void read();
      }
      return () => {
        listeners.delete(l);
        if (listeners.size) return;
        if (channel) { supabase.removeChannel(channel); channel = null; }
        document.removeEventListener('visibilitychange', back);
      };
    },
  };
}

const none: Feed<never> = { get: () => null, error: () => '', subscribe: () => () => undefined, reload: async () => undefined };
export function useFeed<T>(feed: Feed<T> | null): T | null {
  const f = feed ?? (none as Feed<T>);
  return useSyncExternalStore(f.subscribe, f.get);
}

export const useFeedError = <T,>(feed: Feed<T>): string => useSyncExternalStore(feed.subscribe, feed.error);

/** One feed per key (for example per person), made the first time it is needed. */
export function feedsBy<T>(spec: (key: string) => FeedSpec<T>): (key: string | undefined) => Feed<T> | null {
  const made = new Map<string, Feed<T>>();
  return (key) => {
    if (!key) return null;
    let f = made.get(key);
    if (!f) { f = createFeed(spec(key)); made.set(key, f); }
    return f;
  };
}
