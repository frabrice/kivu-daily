import { Fragment, ReactNode, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Send, ThumbsDown, ThumbsUp, X, RotateCcw } from 'lucide-react';
import { supabase } from '../lib/supabase';

// "Ask Mr. Kivu": the how-to helper on every page. Questions go to the
// mr-kivu Edge Function with the page the person is on; the answer
// streams back as text. The chat lives only in this tab (a reload starts
// a new one); every question is also kept server-side for the MD.

type Turn = { role: 'user' | 'assistant'; content: string; id?: string; rating?: -1 | 1; error?: boolean };

const STARTERS = [
  'How do I record a driver\'s payment?',
  'How do I ask for an adjustment?',
  'Nigute nafunga icyumweru?',
  'Where do I see my tasks for today?',
];

export default function MrKivu({ pageLabel }: { pageLabel?: string }) {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const loc = useLocation();
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [turns, open]);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && open) setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  async function ask(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    const history = [...turns.filter((t) => !t.error), { role: 'user' as const, content: q }];
    setTurns([...turns, { role: 'user', content: q }, { role: 'assistant', content: '' }]);
    setDraft('');
    setBusy(true);
    const put = (patch: Partial<Turn>) => setTurns((ts) => ts.map((t, i) => (i === ts.length - 1 ? { ...t, ...patch } : t)));
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/mr-kivu`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY },
        body: JSON.stringify({ messages: history.map(({ role, content }) => ({ role, content })), page: loc.pathname, pageLabel }),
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

  return (
    <>
      {!open && (
        <button onClick={() => setOpen(true)} aria-label="Ask Mr. Kivu"
          className="fixed z-40 right-4 bottom-20 md:bottom-5 h-11 pl-1.5 pr-4 rounded-full bg-accent text-white shadow-overlay flex items-center gap-2 hover:brightness-110">
          <MrKivuFace /> <span className="text-ui font-semibold">Ask Mr. Kivu</span>
        </button>
      )}
      {open && (
        <section role="dialog" aria-label="Mr. Kivu"
          className="fixed z-[55] inset-x-0 bottom-0 top-14 md:inset-auto md:right-5 md:bottom-5 md:w-[400px] md:h-[min(620px,calc(100vh-5rem))] flex flex-col bg-surface border border-line md:rounded-2xl shadow-overlay overflow-hidden">
          <header className="flex items-center gap-2.5 px-3 py-2.5 border-b border-line-muted">
            <MrKivuFace />
            <div className="flex-1 min-w-0">
              <p className="text-ui font-semibold">Mr. Kivu</p>
              <p className="text-caption text-fg-muted truncate">Ask how to do anything in Kivu Daily</p>
            </div>
            {turns.length > 0 && <button onClick={() => setTurns([])} disabled={busy} className="btn-ghost p-2" aria-label="New chat" title="New chat"><RotateCcw size={15} /></button>}
            <button onClick={() => setOpen(false)} className="btn-ghost p-2" aria-label="Close"><X size={17} /></button>
          </header>

          <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3">
            {turns.length === 0 && (
              <div className="space-y-3">
                <p className="text-body text-fg-muted">Muraho! I know how Kivu Daily works. Ask me in English, Kinyarwanda or French.</p>
                <div className="flex flex-col gap-1.5">
                  {STARTERS.map((s) => (
                    <button key={s} onClick={() => void ask(s)} className="text-left text-body px-3 py-2 rounded-lg border border-line hover:bg-hover">{s}</button>
                  ))}
                </div>
              </div>
            )}
            {turns.map((t, i) => t.role === 'user' ? (
              <div key={i} className="flex justify-end"><p className="max-w-[85%] whitespace-pre-wrap text-body px-3 py-2 rounded-2xl rounded-br-md bg-accent text-white">{t.content}</p></div>
            ) : (
              <div key={i} className="max-w-[95%]">
                <div className={`text-body leading-relaxed ${t.error ? 'text-danger' : ''}`}>
                  {t.content ? <Answer text={t.content} onLink={() => { if (window.innerWidth < 768) setOpen(false); }} /> : <span className="inline-flex gap-1 py-1"><Dot /><Dot d={150} /><Dot d={300} /></span>}
                </div>
                {t.id && !t.error && !(busy && i === turns.length - 1) && (
                  <div className="flex items-center gap-1 mt-1 text-fg-subtle">
                    <button onClick={() => void rate(i, 1)} className={`p-1 rounded hover:bg-hover ${t.rating === 1 ? 'text-success' : ''}`} aria-label="Helpful" aria-pressed={t.rating === 1}><ThumbsUp size={13} /></button>
                    <button onClick={() => void rate(i, -1)} className={`p-1 rounded hover:bg-hover ${t.rating === -1 ? 'text-danger' : ''}`} aria-label="Not right" aria-pressed={t.rating === -1}><ThumbsDown size={13} /></button>
                    {t.rating === -1 && <span className="text-caption">Thanks: the MD will see this and fix it.</span>}
                  </div>
                )}
              </div>
            ))}
            <div ref={end} />
          </div>

          <form onSubmit={(e) => { e.preventDefault(); void ask(draft); }} className="flex items-end gap-2 p-2.5 border-t border-line-muted">
            <textarea ref={input} value={draft} onChange={(e) => setDraft(e.target.value)} rows={1} maxLength={2000}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(draft); } }}
              placeholder="Ask a question…" aria-label="Your question"
              className="input flex-1 resize-none max-h-32 min-h-[38px] py-2" />
            <button type="submit" disabled={busy || !draft.trim()} className="btn-primary h-[38px] w-[38px] p-0 justify-center" aria-label="Send"><Send size={16} /></button>
          </form>
        </section>
      )}
    </>
  );
}

function MrKivuFace() {
  return <span className="w-8 h-8 rounded-full bg-white border border-line flex items-center justify-center overflow-hidden shrink-0"><img src="/kivu-ride-logo.png" alt="" className="w-5 h-5 object-contain" /></span>;
}
function Dot({ d = 0 }: { d?: number }) {
  return <span className="w-1.5 h-1.5 rounded-full bg-fg-subtle animate-pulse" style={{ animationDelay: `${d}ms` }} />;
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
