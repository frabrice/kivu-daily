import { useMemo, useState } from 'react';
import { ArrowLeft, ChevronDown, Download, FolderInput, Forward, ImageOff, Loader2, MailOpen, Reply, ReplyAll, Star, Trash2 } from 'lucide-react';
import { Folder, MailFile, MailMessage, fileSize, full, mailDate, safeDocument, saveFile, who } from '../../lib/mail';
import { MenuItem, Popover } from '../../ui/Popover';
import { FOLDER_ICON, Face, fileLook, folderLabel } from './parts';

export default function Reader({ m, account, folder, folders, busy, onBack, onReply, onUnread, onStar, onMove, onDelete, onError }: {
  m: MailMessage; account: string; folder: string; folders: Folder[]; busy: boolean; onBack: () => void; onReply: (k: 'reply' | 'all' | 'forward') => void; onUnread: () => void; onStar: () => void; onMove: (f: Folder) => void; onDelete: () => void; onError: (e: unknown) => void;
}) {
  const [pictures, setPictures] = useState(false);
  const [details, setDetails] = useState(false);
  const [saving, setSaving] = useState('');
  const view = useMemo(() => (m.html ? safeDocument(m.html, pictures) : null), [m.html, pictures]);
  const save = async (f: MailFile) => { setSaving(f.part); try { await saveFile(account, folder, m.uid, f); } catch (e) { onError(e); } setSaving(''); };
  const several = m.to.length + m.cc.length > 1;
  const tool = 'w-9 h-9 rounded-xl inline-flex items-center justify-center text-fg-muted hover:text-fg hover:bg-hover transition-colors disabled:opacity-50';
  const archive = folders.find((f) => f.kind === 'archive' && f.path !== folder);
  const ArchiveIcon = FOLDER_ICON.archive;
  return (
    <article className="flex-1 min-h-0 flex flex-col ml-in" aria-label={m.subject || 'Email'}>
      <div className="flex items-center gap-0.5 h-14 px-3 border-b border-line-muted shrink-0">
        <button className={`${tool} lg:hidden`} onClick={onBack} aria-label="Back to the list"><ArrowLeft size={18} /></button>
        {archive && <button className={tool} disabled={busy} onClick={() => onMove(archive)} aria-label="Archive" title="Archive"><ArchiveIcon size={17} /></button>}
        <button className={tool} disabled={busy} onClick={onDelete} aria-label="Delete" title="Delete"><Trash2 size={17} /></button>
        <Popover placement="bottom-start" width={220} trigger={<button className={tool} disabled={busy} aria-label="Move to folder" title="Move to folder"><FolderInput size={17} /></button>}>
          {(close) => <div className="py-1 max-h-72 overflow-y-auto">{folders.filter((f) => f.path !== folder && f.kind !== 'drafts').map((f) => <MenuItem key={f.path} icon={FOLDER_ICON[f.kind]} label={folderLabel(f)} onClick={() => { close(); onMove(f); }} />)}</div>}
        </Popover>
        <button className={tool} onClick={onUnread} aria-label="Mark as unread" title="Mark as unread"><MailOpen size={17} /></button>
        <button className={tool} onClick={onStar} aria-pressed={m.flagged} aria-label={m.flagged ? 'Remove star' : 'Star'} title="Star"><Star size={17} className={m.flagged ? 'fill-[#e3a33b] text-[#e3a33b]' : ''} /></button>
      </div>
      <header className="px-5 md:px-7 pt-5 pb-4 shrink-0">
        <h1 className="text-[22px] leading-snug font-semibold tracking-tight break-words text-balance">{m.subject || '(no subject)'}</h1>
        <div className="flex items-start gap-3 mt-4">
          <Face p={m.from[0]} size={42} />
          <div className="flex-1 min-w-0">
            <p className="text-ui font-semibold truncate">{who(m.from[0]) || 'Unknown sender'}</p>
            <button onClick={() => setDetails(!details)} aria-expanded={details} className="max-w-full text-small text-fg-muted hover:text-fg inline-flex items-center gap-1"><span className="truncate">to {[...m.to, ...m.cc].map(who).join(', ') || 'no one shown'}</span><ChevronDown size={13} className={`shrink-0 transition-transform ${details ? 'rotate-180' : ''}`} /></button>
          </div>
          <time className="text-small text-fg-muted shrink-0 hidden sm:block">{mailDate(m.date, true)}</time>
        </div>
        {details && <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-xl bg-inset px-4 py-3 text-small break-words">
          {([['From', m.from.map(full).join(', ')], ['To', m.to.map(full).join(', ')], ['Cc', m.cc.map(full).join(', ')], ['Bcc', m.bcc.map(full).join(', ')], ['Date', mailDate(m.date, true)]] as const).filter(([, v]) => v).map(([k, v]) => <div key={k} className="contents"><dt className="text-fg-muted">{k}</dt><dd className="min-w-0">{v}</dd></div>)}</dl>}
        {m.attachments.length > 0 && <ul className="flex flex-wrap gap-2 mt-4">{m.attachments.map((f) => { const { icon: Icon, tint } = fileLook(f.name, f.type); return (
          <li key={f.part}><button disabled={!!saving} onClick={() => void save(f)} title={`Save ${f.name}`} className="group flex items-center gap-3 w-[230px] rounded-xl border border-line hover:border-line-strong hover:shadow-raised pl-2 pr-3 py-2 text-left transition">
            <span className="w-9 h-9 rounded-lg inline-flex items-center justify-center text-white shrink-0" style={{ background: tint }}><Icon size={17} /></span>
            <span className="flex-1 min-w-0"><span className="block text-body font-medium truncate">{f.name}</span><span className="block text-caption text-fg-muted">{fileSize(f.size)}</span></span>
            {saving === f.part ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} className="text-fg-subtle group-hover:text-fg" />}</button></li>); })}</ul>}
        {view?.blocked && !pictures && <p className="mt-3 text-small text-fg-muted flex gap-1.5"><ImageOff size={13} className="mt-0.5 shrink-0" /><span>Pictures are hidden, so the sender can't see that you opened this. <button className="link font-medium" onClick={() => setPictures(true)}>Show pictures</button></span></p>}
      </header>
      {/* No allow-scripts and no allow-same-origin: an email can never run code or reach Kivu Daily. */}
      {view ? <iframe title="Email" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={view.doc} className="flex-1 min-h-0 w-full bg-white border-t border-line-muted" />
        : <div className="flex-1 min-h-0 overflow-y-auto px-5 md:px-7 py-5 border-t border-line-muted"><pre className="whitespace-pre-wrap break-words font-sans text-[15px] leading-relaxed max-w-[72ch]">{m.text || 'This email has no text.'}</pre></div>}
      <footer className="shrink-0 flex items-center gap-2 px-5 md:px-7 h-[68px] border-t border-line-muted pr-24">
        <button className="btn-primary !h-10 !px-5 !rounded-full" disabled={busy} onClick={() => onReply('reply')}><Reply size={15} /> Reply</button>
        {several && <button className="btn-secondary !h-10 !px-4 !rounded-full" disabled={busy} onClick={() => onReply('all')} aria-label="Reply to all"><ReplyAll size={15} /><span className="hidden sm:inline">Reply to all</span></button>}
        <button className="btn-secondary !h-10 !px-4 !rounded-full" disabled={busy} onClick={() => onReply('forward')} aria-label="Forward"><Forward size={15} /><span className="hidden sm:inline">Forward</span></button>
      </footer>
    </article>
  );
}
