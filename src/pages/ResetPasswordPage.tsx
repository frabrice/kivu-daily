import { FormEvent, useState } from 'react';
import { Check, Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import AuthCard from '../components/AuthCard';

// Opened from the "Choose a new password" email.
const PASSWORD_RULES = [
  { label: 'At least 8 characters', ok: (p: string) => p.length >= 8 },
  { label: 'A letter and a number', ok: (p: string) => /[A-Za-z]/.test(p) && /\d/.test(p) },
];

export default function ResetPasswordPage() {
  const { recoveryDone, signOut } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const good = PASSWORD_RULES.every((r) => r.ok(password));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!good) { setError('Make the password stronger first.'); return; }
    if (password !== confirm) { setError('The two passwords are not the same.'); return; }
    setBusy(true);
    const { error: err } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (err) { setError(/same/i.test(err.message) ? 'Choose a password you have not used here before.' : /expired|invalid/i.test(err.message) ? 'This link has expired. Ask for a new one from the sign-in page.' : err.message); return; }
    recoveryDone();
  };

  return (
    <AuthCard icon={KeyRound} title="Choose a new password" subtitle="After this, we email you a code to finish signing in." footer={<button onClick={() => { recoveryDone(); signOut(); }} className="link">Back to sign in</button>}>
      <form onSubmit={submit} className="space-y-3">
        <label className="block"><span className="block text-caption font-medium text-fg-muted mb-1">New password</span>
          <span className="relative block">
            <input type={show ? 'text' : 'password'} autoComplete="new-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} className="input h-11 pr-10" />
            <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 text-fg-subtle hover:text-fg" aria-label={show ? 'Hide password' : 'Show password'}>{show ? <EyeOff size={15} /> : <Eye size={15} />}</button>
          </span>
        </label>
        <ul className="space-y-1">{PASSWORD_RULES.map((r) => <li key={r.label} className={`flex items-center gap-1.5 text-caption ${r.ok(password) ? 'text-accent-fg' : 'text-fg-subtle'}`}><Check size={12} /> {r.label}</li>)}</ul>
        <label className="block"><span className="block text-caption font-medium text-fg-muted mb-1">Type it again</span>
          <input type={show ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="input h-11" /></label>
        {error && <p role="alert" className="text-small text-danger">{error}</p>}
        <button type="submit" className="btn-primary w-full h-11 text-ui" disabled={busy}>{busy ? <><Loader2 size={15} className="animate-spin" /> Saving…</> : 'Save the new password'}</button>
      </form>
    </AuthCard>
  );
}
