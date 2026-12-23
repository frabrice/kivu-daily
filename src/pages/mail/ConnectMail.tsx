import { FormEvent, useState } from 'react';
import { KeyRound, Loader2, Lock } from 'lucide-react';
import { MailError, mail } from '../../lib/mail';
import { Lake } from './parts';

// Once per mailbox: the company address and a Purelymail app password.
export default function ConnectMail({ domain, address: known, reason, onDone, onCancel }: { domain: string; address?: string; reason: 'first' | 'more' | 'again'; onDone: (id: string, fresh: boolean) => void; onCancel?: () => void }) {
  const [address, setAddress] = useState(known ?? '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try { const r = await mail<{ id: string; fresh: boolean }>('connect', { address, password }); onDone(r.id, r.fresh); } catch (x) { setError((x as MailError).message); setBusy(false); }
  };
  return (
    <div className="flex-1 min-h-0 overflow-y-auto grid lg:grid-cols-[1fr_minmax(0,560px)] bg-surface-2">
      <div className="ml-side relative overflow-hidden text-white p-8 md:p-14 flex flex-col justify-center min-h-[220px]">
        <h1 className="relative text-[clamp(28px,3.4vw,44px)] leading-[1.1] font-semibold tracking-tight max-w-md text-balance">Your company email, inside Kivu Daily.</h1>
        <p className="relative mt-4 text-title text-white/75 max-w-sm">Read, write and send from here. Outlook keeps working, and both always show the same mail.</p>
        <Lake className="absolute inset-x-0 bottom-0 w-full h-40 brightness-200" />
      </div>
      <form onSubmit={submit} className="p-6 md:p-12 flex flex-col justify-center gap-5">
        <h2 className="text-h2 font-semibold">{reason === 'again' ? 'Connect your email again' : reason === 'more' ? 'Add another mailbox' : 'Connect your mailbox'}</h2>
        {reason === 'again' && <p className="text-body text-fg-muted -mt-3">The mail server no longer accepts the saved password. Create a new app password and paste it here.</p>}
        <ol className="space-y-3 text-body">{[
          <>Sign in at <a className="link font-medium" href="https://purelymail.com" target="_blank" rel="noopener noreferrer">purelymail.com</a> with your company email.</>,
          <>In your account settings, create an <b>app password</b> named "Kivu Daily".</>,
          <>Paste it below. It is not your normal password, and you can cancel it at any time.</>,
        ].map((t, i) => <li key={i} className="flex gap-3"><span className="w-6 h-6 shrink-0 rounded-full bg-accent/15 text-accent-fg text-small font-semibold inline-flex items-center justify-center">{i + 1}</span><span className="pt-0.5">{t}</span></li>)}</ol>
        <label className="block"><span className="text-small font-semibold">Company email</span>
          <input className="input mt-1 !h-11" type="email" required value={address} onChange={(e) => setAddress(e.target.value)} placeholder={`name@${domain}`} autoComplete="off" readOnly={reason === 'again'} /></label>
        <label className="block"><span className="text-small font-semibold">App password</span>
          <input className="input mt-1 !h-11" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" /></label>
        {error && <p role="alert" className="text-small text-danger bg-danger-muted rounded-lg px-3 py-2">{error}</p>}
        <div className="flex gap-2"><button className="btn-primary !h-11 !px-6 text-ui" disabled={busy || !address || !password}>{busy ? <Loader2 size={15} className="animate-spin" /> : <KeyRound size={15} />} {busy ? 'Checking…' : 'Connect'}</button>
          {onCancel && <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>}</div>
        <p className="text-small text-fg-muted flex gap-1.5"><Lock size={13} className="mt-0.5 shrink-0" /> Only people who connect this mailbox can read it here. Administration can't open it from your dashboard.</p>
      </form>
    </div>
  );
}
