import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Loader2, Maximize2, Minimize2, MoreHorizontal, Paperclip, PenLine, Send, Trash2, X } from 'lucide-react';
import { Draft, MailAccount, MailError, Person, fileSize, mail, safeDocument, toSendFile } from '../../lib/mail';
import PeopleField from './PeopleField';
import RichEditor from './RichEditor';
import { SignaturePreview } from './SignatureStudio';
import { fileLook } from './parts';

const LIMIT = 10_000_000;

/** The writing window. It floats, so other emails can be read meanwhile. Closing keeps the text in Drafts. */
export default function Compose({ start, account, known, onSignature, onClose }: { start: Draft; account: MailAccount; known: Person[]; onSignature: () => void; onClose: (note: string, changed: boolean) => void }) {
  const [d, setD] = useState(start);
  const [more, setMore] = useState(!!(start.cc || start.bcc));
  const [size, setSize] = useState<'small' | 'large' | 'bar'>('small');
  const [busy, setBusy] = useState<'send' | 'save' | 'drop' | null>(null);
  const [error, setError] = useState('');
  const [ask, setAsk] = useState<'subject' | 'drop' | null>(null);
  const [showQuote, setShowQuote] = useState(false);
  const [over, setOver] = useState(false);
  const touched = useRef(false), pick = useRef<HTMLInputElement>(null);
  const set = (p: Partial<Draft>) => { touched.current = true; setD((x) => ({ ...x, ...p })); };
  const quote = useMemo(() => (d.quote ? safeDocument(d.quote, false).doc : ''), [d.quote]);

  const act = async (kind: 'send' | 'save' | 'drop', work: () => Promise<string>) => {
    if (busy) return;
    setBusy(kind); setError(''); setAsk(null);
    try { onClose(await work(), true); } catch (e) { setError((e as MailError).message); setBusy(null); if (size === 'bar') setSize('small'); }
  };
  const send = (sure = false) => {
    if (!sure && !d.subject.trim()) { setAsk('subject'); return; }
    void act('send', async () => {
      const r = await mail<{ saved: boolean; refused: string[] }>('send', d, account.id);
      if (r.refused.length) return `Sent, but the mail server refused: ${r.refused.join(', ')}`;
      return r.saved ? 'Email sent.' : 'Email sent, but no copy was saved in your Sent folder.';
    });
  };
  const close = () => {
    if (busy) return;
    if (!touched.current) { onClose('', false); return; }
    void act('save', async () => { await mail('draft', d, account.id); return 'Saved in Drafts.'; });
  };
  const drop = (sure = false) => {
    if (!sure && (touched.current || d.draftUid)) { setAsk('drop'); return; }
    if (!d.draftUid) { onClose('', false); return; }
    void act('drop', async () => { await mail('delete', { folder: d.draftFolder, uids: [d.draftUid] }, account.id); return 'Draft deleted.'; });
  };
  const add = async (chosen: File[]) => {
    if (!chosen.length) return;
    setError('');
    if ([...d.files, ...chosen].reduce((s, f) => s + f.size, 0) > LIMIT) { setError('The files are more than 10 MB together. Send a link instead.'); return; }
    try { const files = await Promise.all(chosen.map((f) => toSendFile(f, f.name, f.type))); touched.current = true; setD((x) => ({ ...x, files: [...x.files, ...files] })); } catch (e) { setError((e as MailError).message); }
    if (pick.current) pick.current.value = '';
  };
  // Leaving the site with unsaved text asks first.
  useEffect(() => {
    const stop = (e: BeforeUnloadEvent) => { if (touched.current) e.preventDefault(); };
    window.addEventListener('beforeunload', stop);
    return () => window.removeEventListener('beforeunload', stop);
  }, []);

  const title = d.subject.trim() || (start.inReplyTo ? 'Reply' : 'New email');
  const head = 'p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10';
  return (
    <>
      {size === 'large' && <div className="fixed inset-0 z-[51] bg-black/30 backdrop-blur-[2px]" onClick={() => setSize('small')} />}
      <section role="dialog" aria-label={title} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } }}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }} onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); setOver(false); void add([...e.dataTransfer.files]); } }}
        className={`fixed z-[52] flex flex-col bg-surface-2 border border-line shadow-overlay overflow-hidden ml-in ${size === 'bar' ? 'right-4 md:right-24 bottom-16 md:bottom-0 w-72 h-11 rounded-t-2xl' : size === 'large' ? 'inset-0 md:inset-x-[12vw] md:inset-y-[6vh] md:rounded-2xl' : 'inset-0 md:inset-auto md:right-6 md:bottom-0 md:w-[640px] md:h-[min(720px,calc(100dvh-5rem))] md:rounded-t-2xl'}`}>
        <header className="ml-side flex items-center gap-1 h-11 pl-5 pr-2 shrink-0 text-white">
          <button type="button" className="flex-1 min-w-0 text-left text-ui font-semibold truncate" onClick={() => setSize(size === 'bar' ? 'small' : 'bar')}>{title}</button>
          <button type="button" className={`${head} hidden md:block`} onClick={() => setSize(size === 'bar' ? 'small' : 'bar')} aria-label={size === 'bar' ? 'Open' : 'Minimise'}><ChevronDown size={16} className={size === 'bar' ? 'rotate-180' : ''} /></button>
          {size !== 'bar' && <button type="button" className={`${head} hidden md:block`} onClick={() => setSize(size === 'large' ? 'small' : 'large')} aria-label={size === 'large' ? 'Smaller' : 'Larger'}>{size === 'large' ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>}
          <button type="button" className={head} disabled={!!busy} onClick={close} aria-label="Close and keep in Drafts" title="Close and keep in Drafts">{busy === 'save' ? <Loader2 size={16} className="animate-spin" /> : <X size={16} />}</button>
        </header>
        <fieldset disabled={!!busy} className={`flex-1 min-h-0 flex flex-col ${size === 'bar' ? 'hidden' : ''}`}>
          <PeopleField label="To" start={start.to} known={known} autoFocus={!start.to} onChange={(to) => set({ to })} right={!more && <button type="button" className="text-small text-fg-muted hover:text-fg leading-7" onClick={() => setMore(true)}>Cc Bcc</button>} />
          {more && <><PeopleField label="Cc" start={start.cc} known={known} onChange={(cc) => set({ cc })} /><PeopleField label="Bcc" start={start.bcc} known={known} onChange={(bcc) => set({ bcc })} /></>}
          <label className="flex items-center gap-3 px-5 py-2 border-b border-line-muted"><span className="w-12 shrink-0 text-small text-fg-muted">Subject</span>
            <input className="flex-1 min-w-0 h-7 bg-transparent text-ui font-semibold outline-none" value={d.subject} onChange={(e) => set({ subject: e.target.value })} maxLength={500} /></label>
          <RichEditor start={start.html} autoFocus={!!start.to} disabled={!!busy} onChange={(html, text) => set({ html, text })} onFiles={(f) => void add(f)}>
            {d.signed ? (
              <div className="group relative mt-6"><SignaturePreview signature={account.signature} address={account.address} />
                <span className="absolute top-0 right-0 flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                  <button type="button" className="btn-secondary !h-7" onClick={onSignature}><PenLine size={12} /> Edit</button>
                  <button type="button" className="btn-secondary !h-7" onClick={() => set({ signed: false })}><X size={12} /> Leave out</button></span></div>
            ) : <button type="button" className="mt-4 text-small link" onClick={() => set({ signed: true })}>Add my signature</button>}
            {d.quote && <div className="mt-5">
              <button type="button" onClick={() => setShowQuote(!showQuote)} aria-expanded={showQuote} aria-label="Earlier email" title="Earlier email" className="h-5 px-2 rounded-full bg-inset hover:bg-hover text-fg-muted inline-flex items-center"><MoreHorizontal size={14} /></button>
              {showQuote && <iframe title="Earlier email" sandbox="" srcDoc={quote} className="mt-2 w-full h-72 rounded-xl border border-line-muted bg-white" />}</div>}
          </RichEditor>
          {d.files.length > 0 && <ul className="flex flex-wrap gap-2 px-5 py-2 max-h-28 overflow-y-auto border-t border-line-muted">{d.files.map((f, i) => { const { icon: Icon, tint } = fileLook(f.name, f.type); return (
            <li key={i} className="inline-flex items-center gap-2 rounded-xl border border-line pl-2 pr-1 py-1 text-small"><Icon size={15} style={{ color: tint }} /><span className="max-w-[200px] truncate font-medium">{f.name}</span><span className="text-fg-subtle">{fileSize(f.size)}</span>
              <button type="button" className="p-1 rounded-md hover:bg-hover" aria-label={`Remove ${f.name}`} onClick={() => set({ files: d.files.filter((_, j) => j !== i) })}><X size={12} /></button></li>); })}</ul>}
          {error && <p role="alert" className="px-5 py-2 text-small text-danger bg-danger-muted">{error}</p>}
          {ask ? (
            <div role="alertdialog" aria-label={ask === 'subject' ? 'No subject' : 'Delete draft'} className="flex items-center gap-2 px-5 h-14 border-t border-line-muted bg-inset">
              <span className="flex-1 text-body font-medium">{ask === 'subject' ? 'Send without a subject?' : 'Delete this draft?'}</span>
              <button type="button" className="btn-ghost" onClick={() => setAsk(null)}>{ask === 'subject' ? 'Go back' : 'Keep it'}</button>
              {ask === 'subject' ? <button type="button" autoFocus className="btn-primary" onClick={() => send(true)}>Send anyway</button> : <button type="button" autoFocus className="btn-danger" onClick={() => drop(true)}>Delete</button>}
            </div>
          ) : (
            <div className="flex items-center gap-2 px-5 h-14 border-t border-line-muted">
              <button type="button" className="btn-primary !h-9 !px-5" onClick={() => send()} disabled={!d.to && !d.cc && !d.bcc} title="Ctrl + Enter">{busy === 'send' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} {busy === 'send' ? 'Sending…' : 'Send'}</button>
              <button type="button" className="btn-ghost inline-flex items-center gap-1.5" onClick={() => pick.current?.click()}><Paperclip size={15} /> Attach</button>
              <input ref={pick} type="file" multiple hidden onChange={(e) => void add([...(e.target.files ?? [])])} />
              <span className="flex-1 min-w-0 truncate text-right text-caption text-fg-subtle">From {account.address}</span>
              <button type="button" className="btn-ghost" onClick={() => drop()} aria-label="Delete draft" title="Delete draft"><Trash2 size={15} /></button>
            </div>)}
        </fieldset>
        {over && <div className="absolute inset-2 z-20 rounded-xl border-2 border-dashed border-accent bg-surface-2/90 flex items-center justify-center text-ui font-semibold pointer-events-none"><Paperclip size={16} className="mr-2" /> Drop files to attach</div>}
      </section>
    </>
  );
}
