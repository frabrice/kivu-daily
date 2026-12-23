import { ClipboardEvent, FormEvent, useEffect, useRef, useState } from 'react';
import { Bold, Italic, Link2, List, ListOrdered, RemoveFormatting, Underline } from 'lucide-react';
import { escapeHtml, richText } from '../../lib/mail';

// The writing box: simple formatting only, which every email program shows.
const TOOLS = [['bold', Bold, 'Bold'], ['italic', Italic, 'Italic'], ['underline', Underline, 'Underline'], ['insertUnorderedList', List, 'Bullet list'], ['insertOrderedList', ListOrdered, 'Numbered list']] as const;

export default function RichEditor({ start, autoFocus, onChange, onFiles, children, disabled }: {
  start: string; autoFocus: boolean; onChange: (html: string, text: string) => void; onFiles: (f: File[]) => void; children?: React.ReactNode; disabled?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null), range = useRef<Range | null>(null);
  const [on, setOn] = useState<Record<string, boolean>>({});
  const [link, setLink] = useState<string | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.innerHTML = richText(start);
    document.execCommand('defaultParagraphSeparator', false, 'div');
    if (autoFocus) { el.focus(); getSelection()?.collapse(el, 0); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const look = () => { if (box.current?.contains(getSelection()?.anchorNode ?? null)) setOn(Object.fromEntries(TOOLS.map(([c]) => [c, document.queryCommandState(c)]))); };
    document.addEventListener('selectionchange', look);
    return () => document.removeEventListener('selectionchange', look);
  }, []);
  const changed = () => { const el = box.current; if (!el) return; if (!el.textContent?.trim() && !el.querySelector('li')) { if (el.innerHTML === '<br>') el.innerHTML = ''; } onChange(richText(el.innerHTML), el.innerText); };
  const run = (command: string, value?: string) => { box.current?.focus(); document.execCommand(command, false, value); changed(); };
  const paste = (e: ClipboardEvent) => {
    e.preventDefault();
    const files = [...e.clipboardData.files], html = e.clipboardData.getData('text/html'), text = e.clipboardData.getData('text/plain');
    if (files.length && !text) { onFiles(files); return; }
    document.execCommand('insertHTML', false, html ? richText(html) : escapeHtml(text).replace(/\r?\n/g, '<br>'));
    changed();
  };
  const askLink = () => { const s = getSelection(); if (s?.rangeCount && box.current?.contains(s.anchorNode)) range.current = s.getRangeAt(0).cloneRange(); setLink(''); };
  const putLink = (e: FormEvent) => {
    e.preventDefault();
    const typed = (link ?? '').trim(); setLink(null);
    if (!typed) return;
    const url = /^(https?:|mailto:|tel:)/i.test(typed) ? typed : typed.includes('@') ? `mailto:${typed}` : `https://${typed}`;
    box.current?.focus();
    if (range.current) { const s = getSelection(); s?.removeAllRanges(); s?.addRange(range.current); }
    if (getSelection()?.isCollapsed !== false) run('insertHTML', `<a href="${escapeHtml(url)}">${escapeHtml(typed)}</a>&nbsp;`); else run('createLink', url);
  };
  const tool = 'w-8 h-8 rounded-lg inline-flex items-center justify-center transition-colors';
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 cursor-text" onClick={(e) => { if (e.target === e.currentTarget) box.current?.focus(); }}>
        <div ref={box} contentEditable={!disabled} suppressContentEditableWarning role="textbox" aria-multiline aria-label="Message" data-placeholder="Write your message…" onInput={changed} onPaste={paste}
          className="ml-write !min-h-[150px] text-[15px] leading-relaxed" />
        {children}
      </div>
      <div className="flex items-center gap-0.5 px-3 h-11 border-t border-line-muted" role="toolbar" aria-label="Formatting">
        {link === null ? <>
          {TOOLS.map(([c, Icon, label]) => <button key={c} type="button" title={label} aria-label={label} aria-pressed={!!on[c]} onMouseDown={(e) => e.preventDefault()} onClick={() => run(c)} className={`${tool} ${on[c] ? 'bg-accent/15 text-accent-fg' : 'text-fg-muted hover:bg-hover hover:text-fg'}`}><Icon size={15} /></button>)}
          <button type="button" title="Link" aria-label="Link" onMouseDown={(e) => e.preventDefault()} onClick={askLink} className={`${tool} text-fg-muted hover:bg-hover hover:text-fg`}><Link2 size={15} /></button>
          <button type="button" title="Clear formatting" aria-label="Clear formatting" onMouseDown={(e) => e.preventDefault()} onClick={() => run('removeFormat')} className={`${tool} text-fg-muted hover:bg-hover hover:text-fg`}><RemoveFormatting size={15} /></button>
        </> : (
          <form onSubmit={putLink} className="flex items-center gap-2 flex-1"><Link2 size={15} className="text-fg-muted ml-2" />
            <input autoFocus className="input flex-1" value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setLink(null); } }} placeholder="Paste a link, then press Enter" aria-label="Link address" />
            <button className="btn-secondary">Add link</button></form>)}
      </div>
    </div>
  );
}
