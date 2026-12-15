import { Fragment, ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowUp, CalendarCheck, Check, Copy, ListTodo, MapPin, Maximize2, Minimize2, Quote, RotateCcw, Sparkles, ThumbsDown, ThumbsUp, Users, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import './mrKivu.css';

// Mr. Kivu, everywhere: a living orb on every page (Ctrl/Cmd + J opens it),
// and an "Ask Mr. Kivu" chip on any text you select. He opens as a glass
// console that can go full screen. Questions go to the mr-kivu Edge Function
// with the page the person is on; the answer streams back as text. The chat
// lasts for the browser tab (sessionStorage); every question is also kept
// server-side for the MD.

type Turn = { role: 'user' | 'assistant'; content: string; quote?: string; id?: string; rating?: -1 | 1; error?: boolean };
type Mood = 'idle' | 'thinking' | 'speaking';

const STORE = 'mrkivu.chat';
const THINKING = ['Reading the handbook…', 'Checking the live numbers…', 'Putting it together…'];
const RW = /\b(ni|nde|iki|uyu|ese|zingahe|bangahe|nigute|ndashaka|mbwira|ubona|dufite|ninde|uwuhe|yego)\b/i;
const mod = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

// What the model sees for a turn: a quoted bit of the page comes first.
const wire = (t: Turn) => (t.quote ? `About this, on the page I'm on: "${t.quote}"\n\n${t.content}` : t.content);

function greeting(name?: string | null) {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Africa/Kigali' }).format(new Date()));
  const hello = h < 12 ? 'Mwaramutse' : h < 18 ? 'Mwiriwe' : 'Muraho';
  // Names are often SURNAME Given: greet by the given name.
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  const first = parts.find((p) => p !== p.toUpperCase()) ?? parts[0];
  return first ? `${hello}, ${first[0].toUpperCase()}${first.slice(1).toLowerCase()}` : hello;
}

export default function MrKivu({ pageLabel }: { pageLabel?: string }) {
  const { profile } = useAuth();
  const [open, setOpen] = useState(false);
  const [wide, setWide] = useState(false);
  const [turns, setTurns] = useState<Turn[]>(() => { try { return JSON.parse(sessionStorage.getItem(STORE) ?? '[]') as Turn[]; } catch { return []; } });
  const [draft, setDraft] = useState('');
  const [quote, setQuote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const [copied, setCopied] = useState<number | null>(null);
  const [chip, setChip] = useState<{ x: number; y: number; text: string } | null>(null);
  const loc = useLocation();
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const panel = useRef<HTMLElement>(null);

  const last = turns[turns.length - 1];
  const mood: Mood = !busy ? 'idle' : last?.role === 'assistant' && last.content ? 'speaking' : 'thinking';

  useEffect(() => { try { sessionStorage.setItem(STORE, JSON.stringify(turns.filter((t) => !t.error).slice(-40))); } catch { /* full or blocked */ } }, [turns]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [turns, open, wide]);
  useEffect(() => { if (open) input.current?.focus(); }, [open, quote]);
  useEffect(() => { if (mood !== 'thinking') return; const t = window.setInterval(() => setTick((x) => x + 1), 1700); return () => window.clearInterval(t); }, [mood]);
  // Grow the question box with its text.
  useLayoutEffect(() => { const el = input.current; if (!el) return; el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 160)}px`; }, [draft, open]);

  // Ctrl/Cmd + J anywhere opens or closes him; Escape steps back.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); setOpen((o) => !o); return; }
      if (e.key === 'Escape' && open) { if (wide) setWide(false); else setOpen(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, wide]);

  // Select any text on a page: a chip offers to ask him about it.
  useEffect(() => {
    let t = 0;
    const check = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        const sel = window.getSelection();
        const text = sel?.toString().replace(/\s+/g, ' ').trim() ?? '';
        if (!sel || sel.rangeCount === 0 || text.length < 2 || text.length > 500) { setChip(null); return; }
        const node = sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode?.parentElement;
        if (!node || panel.current?.contains(node) || node.closest('input,textarea,[contenteditable=true],[data-no-mrkivu]')) { setChip(null); return; }
        const r = sel.getRangeAt(0).getBoundingClientRect();
        if (!r.width && !r.height) { setChip(null); return; }
        const touch = matchMedia('(pointer: coarse)').matches;
        setChip({ x: Math.min(Math.max(r.left + r.width / 2, 90), window.innerWidth - 90), y: touch ? r.bottom + 12 : Math.max(r.top - 44, 8), text });
      }, 220);
    };
    const hide = () => setChip(null);
    document.addEventListener('selectionchange', check);
    window.addEventListener('scroll', hide, true);
    return () => { document.removeEventListener('selectionchange', check); window.removeEventListener('scroll', hide, true); window.clearTimeout(t); };
  }, []);

  function askAbout(text: string) {
    setQuote(text.length > 300 ? `${text.slice(0, 300)}…` : text);
    setChip(null);
    window.getSelection()?.removeAllRanges();
    setOpen(true);
  }

  async function ask(text: string) {
    const q = text.trim() || (quote ? 'What is this, and what should I do about it?' : '');
    if (!q || busy) return;
    const mine: Turn = { role: 'user', content: q, ...(quote ? { quote } : {}) };
    const history = [...turns.filter((t) => !t.error), mine];
    setTurns([...turns, mine, { role: 'assistant', content: '' }]);
    setDraft('');
    setQuote(null);
    setBusy(true);
    const put = (patch: Partial<Turn>) => setTurns((ts) => ts.map((t, i) => (i === ts.length - 1 ? { ...t, ...patch } : t)));
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/mr-kivu`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY },
        body: JSON.stringify({ messages: history.map((t) => ({ role: t.role, content: wire(t) })), page: loc.pathname, pageLabel }),
      });
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => null) as { error?: string } | null;
        put({ content: body?.error ?? 'Mr. Kivu could not answer just now. Please try again in a minute.', error: true });
        return;
      }
      put({ id: res.headers.get('X-Question-Id') || undefined });
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let acc = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        acc += dec.decode(value, { stream: true });
        put({ content: acc });
      }
      if (!acc.trim()) put({ content: 'Mr. Kivu could not answer just now. Please try again.', error: true });
    } catch {
      put({ content: 'No connection to Mr. Kivu. Check your internet and try again.', error: true });
    } finally {
      setBusy(false);
    }
  }

  async function rate(i: number, rating: -1 | 1) {
    const t = turns[i];
    if (!t.id) return;
    const next = t.rating === rating ? null : rating;
    setTurns((ts) => ts.map((x, j) => (j === i ? { ...x, rating: next ?? undefined } : x)));
    await supabase.from('assistant_questions').update({ rating: next }).eq('id', t.id);
  }

  async function copy(i: number) {
    try { await navigator.clipboard.writeText(turns[i].content); setCopied(i); window.setTimeout(() => setCopied(null), 1400); } catch { /* not allowed */ }
  }

  // His answers often end with an offer ("Want the full steps?"): one tap answers it.
  const lastUser = [...turns].reverse().find((t) => t.role === 'user');
  const rw = !!lastUser && RW.test(lastUser.content);
  const offer = !busy && last?.role === 'assistant' && !last.error && /\?\s*$/.test(last.content.trim());
  const followUps = rw ? ['Yego', 'Birambuye'] : ['Yes, please', 'More details'];

  const starters: { icon: ReactNode; text: string }[] = [
    ...(pageLabel ? [{ icon: <Sparkles size={15} />, text: `What can I do on the ${pageLabel} page?` }] : []),
    { icon: <CalendarCheck size={15} />, text: 'How is the week going?' },
    { icon: <Users size={15} />, text: 'Who is on shift today?' },
    { icon: <ListTodo size={15} />, text: 'Nigute nafunga icyumweru?' },
  ].slice(0, 4);

  return (
    <>
      {/* The orb, on every page. */}
      {!open && (
        <button onClick={() => setOpen(true)} aria-label={`Ask Mr. Kivu (${mod} + J)`}
          className="group fixed z-40 right-4 bottom-20 md:right-6 md:bottom-6 flex items-center gap-3">
          <span className="hidden md:flex items-center gap-2 pl-3.5 pr-2 h-9 rounded-full mk-glass text-ui font-semibold opacity-0 translate-x-3 pointer-events-none transition-all duration-200 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0">
            Ask Mr. Kivu <kbd className="text-caption font-mono px-1.5 py-0.5 rounded-md bg-inset text-fg-muted">{mod} J</kbd>
          </span>
          <span className="relative">
            <span className="mk-halo" />
            <Orb size={54} mood={mood} />
            {busy && <span className="mk-ring" />}
          </span>
        </button>
      )}

      {/* Ask about the text you selected. */}
      {chip && !busy && (
        <button onMouseDown={(e) => e.preventDefault()} onClick={() => askAbout(chip.text)} data-no-mrkivu
          style={{ left: chip.x, top: chip.y }}
          className="fixed z-[60] -translate-x-1/2 flex items-center gap-2 pl-1 pr-3 h-9 rounded-full mk-glass mk-in text-ui font-semibold hover:scale-105 transition-transform">
          <Orb size={26} mood="idle" /> Ask Mr. Kivu
        </button>
      )}

      {open && wide && <div className="fixed inset-0 z-[54] bg-black/30 backdrop-blur-[2px] mk-in" onClick={() => setWide(false)} />}
      {open && (
        <section ref={panel} role="dialog" aria-label="Mr. Kivu" data-no-mrkivu
          key={wide ? 'wide' : 'side'} className={`fixed z-[55] mk-glass mk-rise flex flex-col overflow-hidden inset-x-0 bottom-0 top-12 rounded-t-3xl md:rounded-3xl ${wide
            ? 'md:inset-0 md:m-auto md:w-[min(820px,calc(100vw-3rem))] md:h-[min(86vh,900px)]'
            : 'md:inset-auto md:right-6 md:bottom-6 md:w-[430px] md:h-[min(680px,calc(100vh-4rem))]'}`}>
          <div className="mk-aurora" />
          <div className="md:hidden mx-auto mt-2 h-1 w-10 rounded-full bg-line-strong relative" />
          <header className="relative flex items-center gap-3 px-4 pt-3 pb-2.5">
            <span className="relative"><Orb size={36} mood={mood} />{busy && <span className="mk-ring" />}</span>
            <div className="flex-1 min-w-0">
              <p className="text-ui font-semibold tracking-tight">Mr. Kivu</p>
              <p className="text-caption text-fg-muted truncate flex items-center gap-1.5">
                {mood === 'idle'
                  ? <><span className="w-1.5 h-1.5 rounded-full bg-success shadow-[0_0_6px] shadow-success" /> Here to help{pageLabel ? ` · on ${pageLabel}` : ''}</>
                  : <span className="mk-shimmer font-medium">{mood === 'thinking' ? THINKING[tick % THINKING.length] : 'Writing…'}</span>}
              </p>
            </div>
            {turns.length > 0 && <button onClick={() => { setTurns([]); setQuote(null); }} disabled={busy} className="btn-ghost p-2 rounded-full" aria-label="New chat" title="New chat"><RotateCcw size={15} /></button>}
            <button onClick={() => setWide((w) => !w)} className="hidden md:inline-flex btn-ghost p-2 rounded-full" aria-label={wide ? 'Smaller' : 'Full screen'} title={wide ? 'Smaller' : 'Full screen'}>{wide ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
            <button onClick={() => setOpen(false)} className="btn-ghost p-2 rounded-full" aria-label="Close" title={`Close (Esc)`}><X size={17} /></button>
          </header>

          <div className={`relative flex-1 overflow-y-auto px-4 pb-4 ${wide ? 'md:px-10' : ''}`}>
            {turns.length === 0 && (
              <div className="flex flex-col items-center text-center pt-6 mk-in">
                <span className="relative"><span className="mk-halo" /><Orb size={88} mood="idle" /></span>
                <h2 className="mt-5 text-xl font-semibold tracking-tight">{greeting(profile?.full_name)}</h2>
                <p className="mt-1 text-body text-fg-muted max-w-xs">Ask me anything about Kivu Daily: how to do it, or the live numbers. English, Kinyarwanda or French.</p>
                <div className={`mt-6 w-full grid gap-2 ${wide ? 'md:grid-cols-2 max-w-2xl' : 'grid-cols-1'}`}>
                  {starters.map((s) => (
                    <button key={s.text} onClick={() => void ask(s.text)} className="mk-card flex items-center gap-3 text-left text-body px-3.5 py-3 rounded-2xl border border-line bg-surface/60">
                      <span className="w-8 h-8 rounded-xl flex items-center justify-center bg-accent-muted text-accent-fg shrink-0">{s.icon}</span>{s.text}
                    </button>
                  ))}
                </div>
                <p className="mt-5 text-caption text-fg-subtle">Tip: select any text on a page to ask about it.</p>
              </div>
            )}
            <div className={`space-y-5 ${wide ? 'max-w-2xl mx-auto' : ''}`}>
              {turns.map((t, i) => t.role === 'user' ? (
                <div key={i} className="flex flex-col items-end gap-1 mk-in">
                  {t.quote && <p className="max-w-[85%] text-small text-fg-muted flex gap-1.5 items-start"><Quote size={12} className="mt-0.5 shrink-0 text-accent-fg" /><span className="italic line-clamp-3">{t.quote}</span></p>}
                  <p className="max-w-[85%] whitespace-pre-wrap text-body px-3.5 py-2 rounded-2xl rounded-br-md bg-accent-muted border border-accent/20">{t.content}</p>
                </div>
              ) : (
                <div key={i} className="flex gap-3 mk-in">
                  <Orb size={22} mood={busy && i === turns.length - 1 ? mood : 'idle'} />
                  <div className="flex-1 min-w-0">
                    <div className={`mk-answer pl-3 text-body leading-relaxed ${t.error ? 'text-danger' : ''}`}>
                      {t.content
                        ? <>{<Answer text={t.content} onLink={() => { setWide(false); if (window.innerWidth < 768) setOpen(false); }} />}{busy && i === turns.length - 1 && <span className="mk-caret" />}</>
                        : <span className="mk-shimmer text-body font-medium">{THINKING[tick % THINKING.length]}</span>}
                    </div>
                    {t.id && !t.error && !(busy && i === turns.length - 1) && (
                      <div className="flex items-center gap-0.5 mt-1.5 pl-2 text-fg-subtle">
                        <button onClick={() => void copy(i)} className="p-1.5 rounded-lg hover:bg-hover" aria-label="Copy" title="Copy">{copied === i ? <Check size={13} className="text-success" /> : <Copy size={13} />}</button>
                        <button onClick={() => void rate(i, 1)} className={`p-1.5 rounded-lg hover:bg-hover ${t.rating === 1 ? 'text-success' : ''}`} aria-label="Helpful" aria-pressed={t.rating === 1}><ThumbsUp size={13} /></button>
                        <button onClick={() => void rate(i, -1)} className={`p-1.5 rounded-lg hover:bg-hover ${t.rating === -1 ? 'text-danger' : ''}`} aria-label="Not right" aria-pressed={t.rating === -1}><ThumbsDown size={13} /></button>
                        {t.rating === -1 && <span className="text-caption ml-1">Thanks: Administration will see this and fix it.</span>}
                      </div>
                    )}
                    {offer && i === turns.length - 1 && (
                      <div className="flex flex-wrap gap-1.5 mt-2.5 pl-2">
                        {followUps.map((f) => <button key={f} onClick={() => void ask(f)} className="mk-card text-small font-medium px-3 py-1.5 rounded-full border border-line bg-surface/70">{f}</button>)}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div ref={end} />
          </div>

          <form onSubmit={(e) => { e.preventDefault(); void ask(draft); }} className={`relative px-3 pb-3 pt-1 ${wide ? 'md:px-10 md:pb-6' : ''}`}>
            <div className={`mk-composer rounded-3xl px-2 pt-2 pb-2 ${wide ? 'max-w-2xl mx-auto' : ''}`}>
              {(quote || pageLabel) && (
                <div className="flex flex-wrap items-center gap-1.5 px-1.5 pb-1.5">
                  {pageLabel && <span className="inline-flex items-center gap-1 text-caption text-fg-muted px-2 py-0.5 rounded-full bg-inset"><MapPin size={11} /> {pageLabel}</span>}
                  {quote && (
                    <span className="inline-flex items-center gap-1 max-w-full text-caption px-2 py-0.5 rounded-full bg-accent-muted text-accent-fg">
                      <Quote size={11} className="shrink-0" /><span className="truncate max-w-[240px]">{quote}</span>
                      <button type="button" onClick={() => setQuote(null)} aria-label="Remove the quote" className="ml-0.5 hover:text-fg"><X size={11} /></button>
                    </span>
                  )}
                </div>
              )}
              <div className="flex items-end gap-2">
                <textarea ref={input} value={draft} onChange={(e) => setDraft(e.target.value)} rows={1} maxLength={2000}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(draft); } }}
                  placeholder={quote ? 'Ask about this… (or just press Enter)' : 'Ask Mr. Kivu…'} aria-label="Your question"
                  className="flex-1 resize-none bg-transparent outline-none text-body px-2 py-2 max-h-40 placeholder:text-fg-subtle" />
                <button type="submit" disabled={busy || (!draft.trim() && !quote)} aria-label="Send"
                  className="mk-send w-9 h-9 rounded-full text-white flex items-center justify-center shrink-0 transition-all disabled:opacity-35 disabled:grayscale hover:scale-105 hover:shadow-[0_0_16px_rgb(47_143_131/0.7)]">
                  <ArrowUp size={17} strokeWidth={2.5} />
                </button>
              </div>
            </div>
            <p className="hidden md:block text-center text-[11px] text-fg-subtle mt-1.5">{mod} + J opens me anywhere · He reads live data but can't change anything</p>
          </form>
        </section>
      )}
    </>
  );
}

function Orb({ size, mood }: { size: number; mood: Mood }) {
  return <span className="mk-orb block" data-state={mood} style={{ width: size, height: size }} aria-hidden />;
}

// A small Markdown reader for answers: paragraphs, numbered and bullet
// lists, **bold**, `code` and [links](/path) (in-app paths open in the app).
function Answer({ text, onLink }: { text: string; onLink: () => void }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const items = list.items.map((it, i) => <li key={i}>{inline(it, onLink)}</li>);
    blocks.push(list.ordered ? <ol key={blocks.length} className="list-decimal pl-5 space-y-0.5">{items}</ol> : <ul key={blocks.length} className="list-disc pl-5 space-y-0.5">{items}</ul>);
    list = null;
  };
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const ul = line.match(/^\s*[-*•]\s+(.*)$/);
    if (ol || ul) {
      const ordered = !!ol;
      if (list && list.ordered !== ordered) flush();
      list ??= { ordered, items: [] };
      list.items.push((ol ?? ul)![1]);
      continue;
    }
    flush();
    if (!line.trim()) continue;
    const h = line.match(/^#{1,6}\s+(.*)$/);
    blocks.push(<p key={blocks.length} className={h ? 'font-semibold' : ''}>{inline(h ? h[1] : line, onLink)}</p>);
  }
  flush();
  return <div className="space-y-2">{blocks}</div>;
}

function inline(s: string, onLink: () => void): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    const k = out.length;
    if (m[1]) out.push(<b key={k}>{m[1]}</b>);
    else if (m[2]) out.push(<code key={k} className="px-1 rounded bg-inset text-small">{m[2]}</code>);
    else if (m[4].startsWith('/')) out.push(<Link key={k} to={m[4]} onClick={onLink} className="text-accent-fg underline underline-offset-2">{m[3]}</Link>);
    else if (/^https?:\/\//.test(m[4])) out.push(<a key={k} href={m[4]} target="_blank" rel="noreferrer" className="text-accent-fg underline underline-offset-2">{m[3]}</a>);
    else out.push(<Fragment key={k}>{m[3]}</Fragment>);
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}
