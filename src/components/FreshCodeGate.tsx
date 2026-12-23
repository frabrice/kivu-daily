import { useEffect, useRef, useState } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
import { supabase, setFreshCodeAsker } from '../lib/supabase';
import Modal from './Modal';

// Sensitive actions (confirming driver money, payroll payments, removing
// staff, changing someone's access) need a code entered in the last
// 15 minutes. When the server says one is needed (KD002), the app's fetch
// waits on this window: a code is sent (SMS or email), the person types it, and the same
// action is sent again. Closing the window leaves the action undone.

interface Reply { ok?: boolean; error?: string; channel?: 'sms' | 'email'; to?: string }
async function call(action: 'send' | 'verify', more: { code?: string; via?: 'email' } = {}): Promise<Reply> {
  const { data, error } = await supabase.functions.invoke('login-code', { body: { action, ...more, purpose: 'confirm' } });
  if (error) {
    try { const body = await (error as { context?: Response }).context?.json(); if (body?.error) return { error: body.error }; } catch { /* not json */ }
    return { error: 'Kivu Daily could not be reached. Check your internet and try again.' };
  }
  return data as Reply;
}

export default function FreshCodeGate() {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [sms, setSms] = useState(false);
  const done = useRef<((ok: boolean) => void) | null>(null);
  const pending = useRef<Promise<boolean> | null>(null);

  const send = async (via?: 'email') => {
    setBusy(true); setError(''); setNote('');
    const r = await call('send', { via });
    setBusy(false);
    if (r.error) setError(r.error); else { setSms(r.channel === 'sms'); setNote(r.channel === 'sms' ? `We sent a 6-digit code by SMS to your phone ending ${(r.to ?? '').replace(/\D/g, '')}.` : 'We emailed you a 6-digit code.'); }
  };

  useEffect(() => {
    // Several actions at once share one window.
    setFreshCodeAsker(() => {
      if (pending.current) return pending.current;
      pending.current = new Promise<boolean>((resolve) => {
        done.current = (ok) => { pending.current = null; done.current = null; setOpen(false); resolve(ok); };
        setCode(''); setOpen(true); void send();
      });
      return pending.current;
    });
    return () => setFreshCodeAsker(null);
  }, []);

  const verify = async () => {
    const c = code.replace(/\D/g, '');
    if (c.length !== 6) { setError('Type the 6 digits of the code.'); return; }
    setBusy(true); setError('');
    const r = await call('verify', { code: c });
    setBusy(false);
    if (r.ok) done.current?.(true);
    else { setError(r.error ?? 'That code did not work.'); setCode(''); }
  };

  if (!open) return null;
  return (
    <Modal open onClose={() => done.current?.(false)} title="Confirm it's you" maxWidth="max-w-sm">
      <div className="space-y-3">
        <p className="text-body text-fg-muted flex gap-2"><ShieldCheck size={18} className="text-accent-fg shrink-0 mt-0.5" />
          This is a sensitive action. Type the code we just sent you. It's asked at most once every 15 minutes.</p>
        <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" autoFocus
          onKeyDown={(e) => { if (e.key === 'Enter') void verify(); }} placeholder="6-digit code" aria-label="6-digit code"
          className="input text-center text-[20px] tracking-[0.4em] font-bold tabular-nums" disabled={busy} />
        {error && <p role="alert" className="text-small text-danger">{error}</p>}
        {note && !error && <p className="text-small text-accent-fg">{note}</p>}
        <div className="flex items-center gap-2">
          <button className="link text-small" disabled={busy} onClick={() => void send()}>Send a new code</button>
          {sms && <button className="link text-small" disabled={busy} onClick={() => void send('email')}>Email it instead</button>}
          <span className="flex-1" />
          <button className="btn-ghost" disabled={busy} onClick={() => done.current?.(false)}>Cancel</button>
          <button className="btn-primary" disabled={busy || code.length !== 6} onClick={() => void verify()}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : null} Confirm
          </button>
        </div>
      </div>
    </Modal>
  );
}
