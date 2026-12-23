import { ReactNode, useEffect, useState } from 'react';
import { Loader2, RotateCcw, X } from 'lucide-react';
import { LOGO } from '../../../supabase/functions/mail/logo';
import { Signature, asSignature, showPhone, signatureHtml } from '../../../supabase/functions/mail/signature';
import { MailAccount, MailError, mail } from '../../lib/mail';
import { Face } from './parts';

/** Exactly what is put under the email. Every value in it is escaped by signatureHtml. */
export const SignaturePreview = ({ signature, address }: { signature: Signature; address: string }) => (
  <div className="rounded-xl bg-white p-4 overflow-x-auto" dangerouslySetInnerHTML={{ __html: signatureHtml(signature, address, `data:image/png;base64,${LOGO}`) }} />
);

function Switch({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="w-full flex items-center gap-3 py-2 text-left text-body">
      <span className="flex-1">{children}</span>
      <span className={`w-9 h-5 rounded-full p-0.5 transition-colors ${on ? 'bg-accent' : 'bg-line-strong'}`}><span className={`block w-4 h-4 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-4' : ''}`} /></span>
    </button>
  );
}

/** Edit the details on the left, see the real signature on the right. The design is the same for everyone. */
export default function SignatureStudio({ account, first, onClose, onSaved }: { account: MailAccount; first?: boolean; onClose: () => void; onSaved: () => Promise<void> }) {
  const [s, setS] = useState(account.signature);
  const [busy, setBusy] = useState<'save' | 'fill' | null>(null);
  const [error, setError] = useState('');
  const set = (p: Partial<Signature>) => setS((x) => ({ ...x, ...p }));
  const run = async (kind: 'save' | 'fill', work: () => Promise<void>) => { setBusy(kind); setError(''); try { await work(); } catch (e) { setError((e as MailError).message); } setBusy(null); };
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose]);
  const field = (label: string, k: 'name' | 'title' | 'phone', hint: string, type = 'text') => (
    <label className="block"><span className="text-small font-semibold">{label}</span>
      <input className="input mt-1 !h-10" type={type} value={s[k]} maxLength={80} placeholder={hint} onChange={(e) => set({ [k]: e.target.value })} onBlur={k === 'phone' ? () => set({ phone: showPhone(s.phone) }) : undefined} /></label>
  );
  return (
    <div className="fixed inset-0 z-[58] flex items-center justify-center md:p-6">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[3px] animate-fade-in" onClick={onClose} />
      <section role="dialog" aria-modal aria-label="Your signature" className="relative w-full h-full md:h-auto md:max-h-[90dvh] md:max-w-[1040px] bg-surface-2 md:rounded-3xl shadow-overlay overflow-y-auto md:overflow-hidden grid md:grid-cols-[360px_1fr] ml-in">
        <div className="p-6 flex flex-col gap-4 md:overflow-y-auto">
          <div className="flex items-start gap-2"><div className="flex-1"><h2 className="text-h2 font-semibold">{first ? 'Check your signature' : 'Your signature'}</h2>
            <p className="text-body text-fg-muted mt-1">{first ? 'We filled it in from your Kivu Daily details. Correct anything that is wrong.' : `For ${account.address}`}</p></div>
            <button className="btn-ghost !p-1.5 md:hidden" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
          {field('Name', 'name', 'Your full name')}
          {field('Position', 'title', 'For example: Head of Fleet')}
          {field('Phone', 'phone', '+250 …', 'tel')}
          <div className="divide-y divide-line-muted border-y border-line-muted">
            <Switch on={s.showPhone} onChange={(v) => set({ showPhone: v })}>Show my phone</Switch>
            <Switch on={s.showNotice} onChange={(v) => set({ showNotice: v })}>Confidentiality notice</Switch>
            <Switch on={s.onNew} onChange={(v) => set({ onNew: v })}>Add to new emails</Switch>
            <Switch on={s.onReply} onChange={(v) => set({ onReply: v })}>Add to replies</Switch>
          </div>
          <button type="button" disabled={!!busy} className="self-start text-small link inline-flex items-center gap-1.5" onClick={() => void run('fill', async () => { const n = await mail<Signature>('suggest', {}, account.id); set({ name: n.name, title: n.title, phone: n.phone }); })}>{busy === 'fill' ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />} Fill in from my Kivu Daily details</button>
          {error && <p role="alert" className="text-small text-danger">{error}</p>}
          <div className="flex items-center gap-2 mt-auto pt-2">
            <button className="btn-primary !h-10 !px-5" disabled={!!busy || !s.name.trim()} onClick={() => void run('save', async () => { await mail('signature', { signature: s }, account.id); await onSaved(); onClose(); })}>{busy === 'save' && <Loader2 size={14} className="animate-spin" />} Save signature</button>
            <button className="btn-ghost" onClick={onClose}>{first ? 'Later' : 'Cancel'}</button></div>
        </div>
        <div className="ml-side p-5 md:p-10 flex items-center min-h-[420px] md:overflow-y-auto">
          <div className="w-full rounded-2xl bg-white text-[#17263a] shadow-2xl overflow-hidden">
            <div className="flex items-center gap-3 px-5 py-4 border-b border-[#eef0f3]"><Face p={{ name: s.name, address: account.address }} size={36} />
              <div className="min-w-0"><p className="text-ui font-semibold truncate">{s.name || 'Your name'}</p><p className="text-small text-[#6b7785] truncate">{account.address}</p></div></div>
            <div className="px-5 pt-5 text-[14px] leading-relaxed text-[#1f2937]"><p>Muraho,</p><p className="mt-2">Thank you for your message. Please find the document attached.</p></div>
            <div className="px-1 pt-3 pb-3"><SignaturePreview signature={asSignature(s)} address={account.address} /></div>
          </div>
        </div>
      </section>
    </div>
  );
}
