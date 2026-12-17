import { ClipboardEvent, KeyboardEvent, useEffect, useRef, useState } from 'react';
import { Laptop, Loader2, MailCheck, RotateCw, Users } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import AuthCard from '../components/AuthCard';
import { Device, getDevice, setDevice } from '../lib/idle';

// Step two of every sign-in: the 6-digit code emailed to the person.
const SENT_KEY = 'kivu-code-sent';
const mask = (e: string) => e.replace(/^(.{2})[^@]*(@.*)$/, (_, a, b) => `${a}•••${b}`);

async function call(action: 'send' | 'verify', code?: string, device?: Device): Promise<{ ok?: boolean; error?: string }> {
  const { data, error } = await supabase.functions.invoke('login-code', { body: { action, code, device } });
  if (error) {
    try { const body = await (error as { context?: Response }).context?.json(); if (body?.error) return { error: body.error }; } catch { /* not json */ }
    return { error: 'Kivu Daily could not be reached. Check your internet and try again.' };
  }
  return data as { ok?: boolean; error?: string };
}

export default function LoginCodePage() {
  const { user, session, codeEntered, signOut } = useAuth();
  const [digits, setDigits] = useState(['', '', '', '', '', '']);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [wait, setWait] = useState(0);
  // Own device: signed in for 30 days. Shared computer: out after 1 hour unused.
  const [device, pickDevice] = useState<Device>(() => getDevice() ?? 'own');
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const sid = session?.access_token.slice(-24) ?? '';

  const send = async (auto = false) => {
    setSending(true); setError(''); setNote('');
    const r = await call('send');
    setSending(false);
    if (r.error) { setError(r.error); return; }
    try { sessionStorage.setItem(SENT_KEY, JSON.stringify({ sid, at: Date.now() })); } catch { /* private mode */ }
    setNote(auto ? '' : 'A new code is on its way. Only the newest code works.');
    setWait(60);
    setDigits(['', '', '', '', '', '']);
    boxes.current[0]?.focus();
  };

  // Send a code once when this sign-in arrives here (not again on reload, while the last one still works).
  useEffect(() => {
    let last: { sid: string; at: number } | null = null;
    try { last = JSON.parse(sessionStorage.getItem(SENT_KEY) ?? 'null'); } catch { /* ignore */ }
    if (!last || last.sid !== sid || Date.now() - last.at > 9 * 60_000) send(true);
    else setWait(Math.max(0, 60 - Math.round((Date.now() - last.at) / 1000)));
    boxes.current[0]?.focus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait((w) => w - 1), 1000); return () => clearTimeout(t); }, [wait]);

  const verify = async (code: string) => {
    setBusy(true); setError('');
    const r = await call('verify', code, device);
    if (r.ok) { setDevice(device); try { sessionStorage.removeItem(SENT_KEY); } catch { /* ignore */ } await codeEntered(); return; }
    setBusy(false);
    setError(r.error ?? 'That code did not work.');
    setDigits(['', '', '', '', '', '']);
    boxes.current[0]?.focus();
  };

  const put = (i: number, v: string) => {
    const d = v.replace(/\D/g, '');
    if (!d) { setDigits((x) => x.map((y, j) => (j === i ? '' : y))); return; }
    const next = [...digits];
    for (let k = 0; k < d.length && i + k < 6; k++) next[i + k] = d[k];
    setDigits(next);
    const to = Math.min(5, i + d.length);
    boxes.current[to]?.focus();
    if (next.every((x) => x)) verify(next.join(''));
  };
  const onKey = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[i] && i > 0) boxes.current[i - 1]?.focus();
    if (e.key === 'ArrowLeft' && i > 0) boxes.current[i - 1]?.focus();
    if (e.key === 'ArrowRight' && i < 5) boxes.current[i + 1]?.focus();
  };
  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => { e.preventDefault(); put(0, e.clipboardData.getData('text').slice(0, 6)); };

  return (
    <AuthCard icon={MailCheck} title="Check your email"
      subtitle={<>We sent a 6-digit code to <b className="text-fg">{mask(user?.email ?? 'your email')}</b>. Type it to enter Kivu Daily.</>}
      footer={<button onClick={signOut} className="link">Not you? Use another account</button>}>
      <div className="flex justify-between gap-2" role="group" aria-label="6-digit code">
        {digits.map((d, i) => (
          <input key={i} ref={(el) => { boxes.current[i] = el; }} value={d} inputMode="numeric" autoComplete={i === 0 ? 'one-time-code' : 'off'} maxLength={6}
            aria-label={`Digit ${i + 1}`} disabled={busy}
            onChange={(e) => put(i, e.target.value)} onKeyDown={(e) => onKey(i, e)} onPaste={onPaste} onFocus={(e) => e.target.select()}
            className={`w-12 h-14 rounded-[12px] border text-center text-[22px] font-bold tabular-nums bg-inset text-fg outline-none transition-shadow ${error ? 'border-danger' : 'border-line focus:border-accent'} focus:shadow-[0_0_0_4px_rgba(81,122,79,.14)]`} />
        ))}
      </div>
      {error && <p role="alert" className="mt-3 text-small text-danger">{error}</p>}
      <fieldset className="mt-4 grid grid-cols-2 gap-2" disabled={busy}>
        <legend className="sr-only">This computer or phone</legend>
        {([['own', Laptop, 'My own device', 'Stay signed in for 30 days'], ['shared', Users, 'Shared computer', 'Sign out after 1 hour unused']] as const).map(([k, Icon, title, sub]) => (
          <label key={k} className={`cursor-pointer rounded-[12px] border px-3 py-2.5 transition-colors ${device === k ? 'border-accent bg-accent-muted' : 'border-line hover:bg-hover'}`}>
            <input type="radio" name="device" className="sr-only" checked={device === k} onChange={() => pickDevice(k)} />
            <span className="flex items-center gap-1.5 text-small font-semibold"><Icon size={14} className="text-accent-fg" /> {title}</span>
            <span className="block text-caption text-fg-muted mt-0.5">{sub}</span>
          </label>
        ))}
      </fieldset>
      {note && !error && <p className="mt-3 text-small text-accent-fg">{note}</p>}
      <button className="btn-primary w-full h-11 mt-5 text-ui" disabled={busy || digits.some((x) => !x)} onClick={() => verify(digits.join(''))}>
        {busy ? <><Loader2 size={15} className="animate-spin" /> Checking…</> : 'Enter Kivu Daily'}
      </button>
      <div className="mt-4 flex items-center justify-between text-small text-fg-muted">
        <span>The code works for 10 minutes.</span>
        <button className="link inline-flex items-center gap-1 disabled:opacity-50 disabled:no-underline" disabled={wait > 0 || sending} onClick={() => send()}>
          {sending ? <Loader2 size={13} className="animate-spin" /> : <RotateCw size={13} />} {wait > 0 ? `Send again in ${wait}s` : 'Send a new code'}
        </button>
      </div>
    </AuthCard>
  );
}
