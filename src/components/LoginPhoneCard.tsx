import { useEffect, useState } from 'react';
import { Loader2, Smartphone } from 'lucide-react';
import { askFreshCode, supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';

// Settings: the phone that gets this person's sign-in codes by SMS. The
// server saves it only after a code sent to that phone is typed back.

async function call(body: object): Promise<{ ok?: boolean; error?: string; to?: string }> {
  for (let again = false; ; again = true) {
    const { data, error } = await supabase.functions.invoke('login-code', { body });
    if (!error) return data;
    const res = (error as { context?: unknown }).context;
    const said = res instanceof Response ? await res.json().catch(() => null) as { error?: string; code?: string } | null : null;
    // Changing the phone needs a code typed in the last 15 minutes.
    if (said?.code === 'KD002' && !again && await askFreshCode()) continue;
    return { error: said?.error ?? 'Kivu Daily could not be reached. Check your internet and try again.' };
  }
}

export default function LoginPhoneCard() {
  const { realProfile, viewing } = useAuth();
  const [phone, setPhone] = useState<string | null | undefined>(undefined);
  const [typed, setTyped] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'show' | 'number' | 'code'>('show');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = async (id: string) => {
    const { data, error: e } = await supabase.from('login_phones').select('phone').eq('profile_id', id).maybeSingle();
    if (e) { setError('Your phone could not be loaded. Refresh the page.'); return; }
    setPhone((data as { phone: string } | null)?.phone ?? null);
  };
  useEffect(() => { if (realProfile?.id && !viewing) void load(realProfile.id); }, [realProfile?.id, viewing]);
  if (viewing || !realProfile) return null;

  const run = async (body: object, next: () => void) => {
    setBusy(true); setError('');
    const r = await call(body);
    setBusy(false);
    if (r.error) setError(r.error); else next();
  };
  const back = () => { setStep('show'); setCode(''); setTyped(''); setError(''); void load(realProfile.id); };

  return (
    <div className="card p-6">
      <div className="flex items-center gap-2 mb-1"><Smartphone size={18} className="text-accent-fg" /><h3 className="font-semibold">Phone for sign-in codes</h3></div>
      <p className="text-small text-fg-muted mb-4">Your sign-in codes come by SMS to this phone. If an SMS doesn't arrive, you can still ask for the code by email.</p>
      {step === 'show' && phone !== undefined && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-body font-medium">{phone ? `+${phone}` : 'No phone yet: your codes go to your email.'}</span>
          <button className={phone ? 'btn-secondary' : 'btn-primary'} disabled={busy} onClick={() => { setError(''); setStep('number'); }}>{phone ? 'Change' : 'Add your phone'}</button>
          {phone && <button className="btn-ghost" disabled={busy} onClick={() => void run({ action: 'phone-remove' }, back)}>Remove</button>}
        </div>
      )}
      {step === 'number' && (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void run({ action: 'phone-start', phone: typed }, () => setStep('code')); }}>
          <input className="input !w-56" type="tel" autoComplete="tel" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="0788 123 456" aria-label="Phone number" />
          <button className="btn-primary" disabled={busy || typed.replace(/\D/g, '').length < 9}>{busy && <Loader2 size={14} className="animate-spin" />} Send me a code</button>
          <button type="button" className="btn-ghost" onClick={back}>Cancel</button>
        </form>
      )}
      {step === 'code' && (
        <form className="flex flex-wrap gap-2 items-center" onSubmit={(e) => { e.preventDefault(); void run({ action: 'phone-verify', code }, back); }}>
          <span className="w-full text-small">Type the code we sent to <b>{typed}</b>.</span>
          <input className="input !w-40 tracking-[0.3em] font-semibold" inputMode="numeric" autoComplete="one-time-code" autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6 digits" aria-label="6-digit code" />
          <button className="btn-primary" disabled={busy || code.length !== 6}>{busy && <Loader2 size={14} className="animate-spin" />} Confirm phone</button>
          <button type="button" className="btn-ghost" onClick={back}>Cancel</button>
        </form>
      )}
      {error && <p role="alert" className="text-small text-danger mt-3">{error}</p>}
    </div>
  );
}
