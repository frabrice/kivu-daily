import { useEffect, useRef } from 'react';
import { supabase } from './supabase';

// On a shared computer, signed out after 1 hour without using Kivu Daily.
// On the person's own device there is no idle sign-out: the sign-in lasts 30
// days from the email code (server rule, login_sessions.expires_at), and
// sensitive actions ask for a fresh code (17 Dec 2026; before: 3 hours idle
// for everyone).
// Activity in any open tab counts; the last moment is shared through
// localStorage, so a tab left in the background doesn't sign out someone
// working in another one. Coming back to a tab after 3 hours away
// (laptop asleep, browser closed) also signs out.
export const IDLE_MINUTES: number = 60;
export type Device = 'own' | 'shared';
const DEVICE_KEY = 'kivu-device';
export const getDevice = (): Device | null => { try { const v = localStorage.getItem(DEVICE_KEY); return v === 'own' || v === 'shared' ? v : null; } catch { return null; } };
export const setDevice = (d: Device) => { try { localStorage.setItem(DEVICE_KEY, d); } catch { /* blocked */ } };
/** How the limit reads to people, e.g. "3 hours". */
export const IDLE_LABEL = IDLE_MINUTES % 60 === 0 ? `${IDLE_MINUTES / 60} hour${IDLE_MINUTES === 60 ? "" : "s"}` : `${IDLE_MINUTES} minutes`;
const KEY = 'kivu-last-active';
export const IDLE_NOTE = 'kivu-idle-signout';

const now = () => Date.now();
const last = () => { try { return Number(localStorage.getItem(KEY) ?? 0); } catch { return 0; } };
/** Call when someone signs in, so an old timestamp doesn't sign them straight out. */
export const markActive = () => touch();
function touch() { try { localStorage.setItem(KEY, String(now())); } catch { /* blocked */ }
}

export function useIdleSignOut(active: boolean, signOut: () => Promise<void>) {
  const so = useRef(signOut);
  so.current = signOut;
  useEffect(() => {
    if (!active || getDevice() !== 'shared') return;
    const limit = IDLE_MINUTES * 60_000;
    let gone = false;
    const out = async () => {
      if (gone) return; gone = true;
      try { sessionStorage.setItem(IDLE_NOTE, '1'); } catch { /* ignore */ }
      try { localStorage.removeItem(KEY); } catch { /* ignore */ }
      await so.current();
      await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    };
    const check = () => { const l = last(); if (l && now() - l > limit) out(); };
    check();
    if (!last() || now() - last() <= limit) touch();
    let t = 0;
    const onAct = () => { if (now() - t > 10_000) { t = now(); touch(); } };
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
    events.forEach((e) => window.addEventListener(e, onAct, { passive: true, capture: true }));
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVisible);
    const id = window.setInterval(check, 30_000);
    return () => { events.forEach((e) => window.removeEventListener(e, onAct, { capture: true })); document.removeEventListener('visibilitychange', onVisible); window.clearInterval(id); };
  }, [active]);
}
