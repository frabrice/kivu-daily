import { useEffect, useState } from 'react';
import { Check, ExternalLink, Loader2, MessageCircle, X } from 'lucide-react';
import { supabase } from '../lib/supabase';

// "Mr. Kivu on WhatsApp": link your WhatsApp number to your Kivu Daily
// account. Kivu Daily shows a 6-digit code; you send "LINK 123456" to
// Mr. Kivu's number from the phone to link (edge function mr-kivu-whatsapp).
// After that he answers you on WhatsApp with exactly your access.

type Status = { ready: boolean; number: string | null; linked: boolean; phone_end: string | null; code?: string; link?: string; expires_at?: string; error?: string };

async function call(action: 'status' | 'start' | 'unlink'): Promise<Status> {
  const { data: { session } } = await supabase.auth.getSession();
  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/mr-kivu-whatsapp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY },
    body: JSON.stringify({ action }),
  });
  const body = await res.json().catch(() => null) as Status | null;
  if (!body) throw new Error('Mr. Kivu on WhatsApp is not available just now.');
  return body;
}

const pretty = (n: string) => `+${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6, 9)} ${n.slice(9)}`.trim();

export default function MrKivuWhatsApp({ onClose }: { onClose: () => void }) {
  const [s, setS] = useState<Status | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { call('status').then(setS, (e: Error) => setErr(e.message)); }, []);
  // While a code is waiting, check every 4 seconds whether the phone has linked.
  useEffect(() => {
    if (!s?.code || s.linked) return;
    const t = setInterval(() => { call('status').then((n) => { if (n.linked) setS(n); }).catch(() => null); }, 4000);
    return () => clearInterval(t);
  }, [s?.code, s?.linked]);

  const run = async (action: 'start' | 'unlink') => {
    setBusy(true); setErr('');
    try { const n = await call(action); if (n.error) setErr(n.error); setS(n); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <div className="mx-4 mb-3 rounded-2xl border border-line bg-surface p-4 mk-in" role="region" aria-label="Mr. Kivu on WhatsApp">
      <div className="flex items-center gap-2">
        <span className="w-8 h-8 rounded-xl flex items-center justify-center bg-[#25D366]/15 text-[#128C7E] shrink-0"><MessageCircle size={16} /></span>
        <p className="flex-1 text-ui font-semibold">Mr. Kivu on WhatsApp</p>
        <button onClick={onClose} className="btn-ghost p-1.5 rounded-full" aria-label="Close"><X size={14} /></button>
      </div>
      {!s && !err && <p className="mt-3 text-small text-fg-muted flex items-center gap-2"><Loader2 size={13} className="animate-spin" /> Checking…</p>}
      {s && !s.ready && !s.linked && <p className="mt-3 text-small text-fg-muted">Coming soon: Administration is connecting Mr. Kivu's WhatsApp number. You'll be able to ask him anything from WhatsApp, with the same access you have here.</p>}
      {s?.linked && (
        <div className="mt-3 space-y-2">
          <p className="text-small flex items-center gap-1.5"><Check size={14} className="text-success" /> Linked to your WhatsApp number ending in <b>{s.phone_end}</b>.</p>
          {s.number && <a href={`https://wa.me/${s.number}`} target="_blank" rel="noreferrer" className="btn-primary inline-flex items-center gap-1.5 text-small px-3 py-1.5 rounded-xl"><ExternalLink size={13} /> Chat with Mr. Kivu</a>}
          <button onClick={() => void run('unlink')} disabled={busy} className="block text-caption text-fg-muted hover:text-danger">Unlink this number</button>
        </div>
      )}
      {s && s.ready && !s.linked && !s.code && (
        <div className="mt-3 space-y-2">
          <p className="text-small text-fg-muted">Ask Mr. Kivu from WhatsApp, with the same access you have here. Link your number once:</p>
          <button onClick={() => void run('start')} disabled={busy} className="btn-primary text-small px-3 py-1.5 rounded-xl">{busy ? 'One moment…' : 'Get my link code'}</button>
        </div>
      )}
      {s?.code && !s.linked && (
        <div className="mt-3 space-y-2">
          <p className="text-small">From the phone you want to use, send this to Mr. Kivu{s.number ? <> on <b>{pretty(s.number)}</b></> : ''}:</p>
          <p className="text-xl font-semibold tracking-widest text-center py-2 rounded-xl bg-accent-muted">LINK {s.code}</p>
          {s.link && <a href={s.link} target="_blank" rel="noreferrer" className="btn-primary inline-flex items-center gap-1.5 text-small px-3 py-1.5 rounded-xl"><ExternalLink size={13} /> Open WhatsApp with the code</a>}
          <p className="text-caption text-fg-subtle flex items-center gap-1.5"><Loader2 size={11} className="animate-spin" /> Waiting for your message. The code works for 15 minutes.</p>
        </div>
      )}
      {err && <p className="mt-2 text-small text-danger">{err}</p>}
    </div>
  );
}
