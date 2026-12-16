import { Fragment, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, BookOpen, Check, Copy, FlaskConical, Globe2, Handshake, KeyRound, Lock, LogOut, Plus, Radio, RefreshCw, ScrollText, Send, ShieldCheck, Trash2, Webhook, X,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { usePageTitle } from '../../os/workspace';
import { Box, EmptyState, Label, PageHeader, Tone, UnderlineTabs, fmtWhen } from '../../ui/kit';

// IT & Product → Tahura developer portal. Behind an IT login AND the portal code:
// the tahura-developer edge function checks the code and gives an 8-hour pass,
// serves the Tahura API guide, and manages partner keys and webhooks on Tahura.
// Secrets (a new key, a webhook signing secret) are shown once and never stored here.

const PASS_KEY = 'kd-tahura-dev-pass';

export interface Partner { id: string; name: string; slug: string; active: boolean; created_at: string }
export interface ApiKey { id: string; partner_id: string; mode: Mode; prefix: string; label: string; created_by: string; created_at: string; last_used_at: string | null; revoked_at: string | null }
export interface Hook { id: string; partner_id: string; mode: Mode; url: string; events: string[]; active: boolean; created_at: string }
export interface Delivery { id: number; webhook_id: string; event: string; status: string; attempts: number; last_status_code: number | null; last_error: string | null; created_at: string }
export interface Call { partner_id: string | null; mode: string | null; method: string; path: string; status: number; ms: number | null; error_code: string | null; created_at: string }
export interface Overview { partners: Partner[]; keys: ApiKey[]; webhooks: Hook[]; deliveries: Delivery[]; calls: Call[]; events: string[] }
export interface HistoryRow { action: string; detail: Record<string, unknown>; ok: boolean; created_at: string; profiles: { full_name: string } | null }
type Mode = 'test' | 'live';

/** Talks to the tahura-developer function. The page takes it as a prop, so it can be previewed with sample data. */
export type PortalApi = <T>(action: string, body?: Record<string, unknown>) => Promise<T>;

interface Pass { pass: string; expires_at: string }
function readPass(): Pass | null {
  try {
    const p = JSON.parse(sessionStorage.getItem(PASS_KEY) || 'null') as Pass | null;
    return p && new Date(p.expires_at) > new Date() ? p : null;
  } catch { return null; }
}

async function invoke<T>(action: string, body: Record<string, unknown> = {}, pass?: string | null): Promise<T> {
  const { data, error } = await supabase.functions.invoke('tahura-developer', {
    body: { action, ...body },
    headers: pass ? { 'X-Portal-Pass': pass } : undefined,
  });
  if (error) {
    // The function's own message is in the response body.
    const ctx = (error as { context?: Response }).context;
    const msg = ctx ? await ctx.json().then((j: { error?: string }) => j.error).catch(() => null) : null;
    throw new Error(msg || error.message);
  }
  return data as T;
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kigali' });
const modeTone = (m: string | null): Tone => (m === 'live' ? 'success' : 'neutral');
const ACTION_WORDS: Record<string, string> = {
  create_partner: 'added a partner', set_partner_active: 'switched a partner on or off', create_key: 'made a key', revoke_key: 'revoked a key',
  add_webhook: 'added a webhook', rotate_webhook_secret: 'made a new signing secret', set_webhook_active: 'switched a webhook on or off',
  delete_webhook: 'deleted a webhook', test_webhook: 'sent a test event', dispatch: 'sent queued events',
};

// ================================================================== page
type Tab = 'guide' | 'keys' | 'webhooks' | 'activity';

export default function TahuraDeveloperPage() {
  usePageTitle('Tahura developer portal');
  const [pass, setPass] = useState<Pass | null>(readPass);
  const lock = useCallback(() => { sessionStorage.removeItem(PASS_KEY); setPass(null); }, []);
  const api = useCallback<PortalApi>(async (action, body) => {
    try { return await invoke(action, body, pass?.pass); } catch (e) { if ((e as Error).message === 'locked') lock(); throw e; }
  }, [pass, lock]);

  if (!pass) {
    return <UnlockScreen onUnlock={async (code) => {
      const p = await invoke<Pass>('unlock', { code });
      sessionStorage.setItem(PASS_KEY, JSON.stringify(p));
      setPass(p);
    }} />;
  }
  return <Portal api={api} openUntil={pass.expires_at} onLock={lock} />;
}

export function Portal({ api, openUntil, onLock }: { api: PortalApi; openUntil: string; onLock: () => void }) {
  const [tab, setTab] = useState<Tab>('guide');
  const [o, setO] = useState<Overview | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [partnerId, setPartnerId] = useState('');

  const load = useCallback(() => {
    setLoadErr(null);
    api<Overview>('overview').then((r) => { setO(r); setPartnerId((p) => (r.partners.some((x) => x.id === p) ? p : r.partners[0]?.id ?? '')); })
      .catch((e: Error) => setLoadErr(e.message));
    api<{ history: HistoryRow[] }>('history').then((r) => setHistory(r.history)).catch(() => {});
  }, [api]);
  useEffect(load, [load]);

  const partner = o?.partners.find((p) => p.id === partnerId) ?? null;
  const keys = o && partner ? o.keys.filter((k) => k.partner_id === partner.id) : [];
  const hooks = o && partner ? o.webhooks.filter((h) => h.partner_id === partner.id) : [];

  return (
    <div className="animate-fade-in">
      <PageHeader icon={Globe2} title="Tahura developer portal"
        subtitle="Everything a partner needs to build on the Tahura API: the guide, API keys and webhooks."
        labels={<Label tone="success" icon={ShieldCheck} title="Opening the portal again after this needs the code">Open until {clock(openUntil)}</Label>}
        actions={<button className="btn-secondary" onClick={onLock}><LogOut size={14} /> Lock</button>} />

      <UnderlineTabs<Tab> value={tab} onChange={setTab}
        tabs={[
          { key: 'guide', label: 'API guide', icon: BookOpen },
          { key: 'keys', label: 'API keys', icon: KeyRound, count: keys.filter((k) => !k.revoked_at).length },
          { key: 'webhooks', label: 'Webhooks', icon: Webhook, count: hooks.length },
          { key: 'activity', label: 'Activity', icon: ScrollText },
        ]}
        right={tab !== 'guide' && o && o.partners.length > 1 ? (
          <select className="input !w-auto !h-8 !py-0 text-small" aria-label="Partner" value={partnerId} onChange={(e) => setPartnerId(e.target.value)}>
            {o.partners.map((p) => <option key={p.id} value={p.id}>{p.name}{p.active ? '' : ' (off)'}</option>)}
          </select>
        ) : undefined} />

      {tab === 'guide' ? <Guide api={api} />
        : !o ? (loadErr
          ? <div className="card"><EmptyState icon={AlertTriangle} title="Could not reach Tahura" body={loadErr} action={<button className="btn-secondary" onClick={load}><RefreshCw size={14} /> Try again</button>} /></div>
          : <Loading />)
          : tab === 'activity' ? <Activity o={o} history={history} onRefresh={load} />
            : !partner ? <FirstPartner api={api} onDone={(id) => { setPartnerId(id); load(); }} />
              : tab === 'keys' ? <Keys api={api} partner={partner} keys={keys} onChange={load} />
                : <Webhooks api={api} partner={partner} hooks={hooks} events={o.events} deliveries={o.deliveries.filter((d) => hooks.some((h) => h.id === d.webhook_id))} onChange={load} />}
    </div>
  );
}

function Loading() {
  return <div className="card px-4 py-10 text-center text-body text-fg-muted">Loading…</div>;
}

// ================================================================== unlock
export function UnlockScreen({ onUnlock }: { onUnlock: (code: string) => Promise<void> }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    if (!code.trim() || busy) return;
    setBusy(true); setErr(null);
    try { await onUnlock(code.trim()); } catch (e) { setErr((e as Error).message); setCode(''); } finally { setBusy(false); }
  };
  return (
    <div className="animate-fade-in flex justify-center pt-6 md:pt-16">
      <div className="card w-full max-w-[380px] p-6">
        <span className="w-11 h-11 rounded-xl bg-inset border border-line-muted flex items-center justify-center mb-4"><Lock size={19} className="text-fg-muted" /></span>
        <h1 className="text-h3 font-semibold">Tahura developer portal</h1>
        <p className="text-body text-fg-muted mt-1">Enter the portal code to open it. Administration gives the code to the developers who need it.</p>
        <form className="mt-5" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <label className="text-small font-medium" htmlFor="portal-code">Portal code</label>
          <input id="portal-code" className="input mt-1.5" type="password" autoComplete="off" autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
          {err && <p className="text-small text-danger mt-2 flex items-start gap-1.5"><AlertTriangle size={14} className="mt-0.5 shrink-0" />{err}</p>}
          <button className="btn-primary w-full mt-4" disabled={busy || !code.trim()}>{busy ? 'Checking…' : 'Open the portal'}</button>
        </form>
        <p className="text-caption text-fg-subtle mt-4">It stays open for 8 hours in this tab. Five wrong codes lock it for 15 minutes.</p>
      </div>
    </div>
  );
}

// ================================================================== small parts
function CopyButton({ text, label = 'Copy', className = '' }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={`inline-flex items-center gap-1.5 h-7 px-2 rounded-md text-small text-fg-muted hover:text-fg hover:bg-hover transition-colors ${className}`}
      onClick={() => { navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }}>
      {done ? <Check size={13} className="text-success" /> : <Copy size={13} />}{done ? 'Copied' : label}
    </button>
  );
}

/** A small text button; `tone="danger"` for destructive ones. */
function SmallButton({ children, onClick, disabled, tone, title }: { children: ReactNode; onClick: () => void; disabled?: boolean; tone?: 'danger'; title?: string }) {
  return (
    <button type="button" title={title} disabled={disabled} onClick={onClick}
      className={`inline-flex items-center gap-1.5 h-7 px-2 rounded-md text-small transition-colors disabled:opacity-50 ${tone === 'danger' ? 'text-danger hover:bg-danger/10' : 'text-fg-muted hover:text-fg hover:bg-hover'}`}>
      {children}
    </button>
  );
}

/** Asks "are you sure?" in place, instead of a browser pop-up. */
function ConfirmButton({ children, question, yes, onConfirm, disabled }: { children: ReactNode; question: string; yes: string; onConfirm: () => void; disabled?: boolean }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <SmallButton tone="danger" disabled={disabled} onClick={() => setAsking(true)}>{children}</SmallButton>;
  return (
    <span className="inline-flex items-center gap-1 text-small">
      <span className="text-fg-muted mr-1">{question}</span>
      <button type="button" className="h-7 px-2 rounded-md bg-danger text-white font-medium hover:brightness-110" onClick={() => { setAsking(false); onConfirm(); }}>{yes}</button>
      <SmallButton onClick={() => setAsking(false)}>Cancel</SmallButton>
    </span>
  );
}

function ModePicker({ value, onChange }: { value: Mode; onChange: (m: Mode) => void }) {
  return (
    <div className="inline-flex p-0.5 rounded-[10px] bg-inset border border-line" role="radiogroup" aria-label="Mode">
      {(['test', 'live'] as const).map((m) => (
        <button key={m} type="button" role="radio" aria-checked={value === m} onClick={() => onChange(m)}
          className={`h-7 px-3 rounded-lg text-small font-medium transition-colors ${value === m ? 'bg-surface-2 dark:bg-hover text-fg shadow-raised ring-1 ring-line' : 'text-fg-muted hover:text-fg'}`}>
          {m === 'test' ? 'Test' : 'Live'}
        </button>
      ))}
    </div>
  );
}

function ErrorLine({ text }: { text: string | null }) {
  if (!text) return null;
  return <p className="text-small text-danger flex items-start gap-1.5 px-4 py-2 border-b border-line-muted bg-danger/5"><AlertTriangle size={14} className="mt-0.5 shrink-0" />{text}</p>;
}

function SecretOnce({ title, secret, note, onClose }: { title: string; secret: string; note: string; onClose: () => void }) {
  const [saved, setSaved] = useState(false);
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal aria-labelledby="secret-title">
      <div className="card w-full max-w-[520px] p-5 animate-fade-in">
        <div className="flex items-start gap-3">
          <span className="w-9 h-9 rounded-lg bg-inset border border-line-muted flex items-center justify-center shrink-0"><KeyRound size={16} className="text-fg-muted" /></span>
          <div className="min-w-0">
            <h2 id="secret-title" className="text-h3 font-semibold leading-tight">{title}</h2>
            <p className="text-body text-fg-muted mt-1">{note}</p>
          </div>
        </div>
        <div className="mt-4 flex items-center gap-2 bg-inset border border-line rounded-[10px] pl-3 pr-1 py-1">
          <code className="font-mono text-small break-all flex-1 select-all py-1">{secret}</code>
          <CopyButton text={secret} />
        </div>
        <p className="mt-3 text-small text-attention flex items-start gap-1.5"><AlertTriangle size={14} className="mt-0.5 shrink-0" />This is the only time it is shown. Kivu Daily does not keep it.</p>
        <label className="mt-4 flex items-center gap-2 text-body cursor-pointer select-none">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="accent-accent w-4 h-4" />
          I have copied it somewhere safe
        </label>
        <div className="flex justify-end mt-4"><button className="btn-primary" disabled={!saved} onClick={onClose}>Done</button></div>
      </div>
    </div>
  );
}

// ================================================================== guide
interface Heading { id: string; text: string }
const slug = (t: string) => t.toLowerCase().replace(/`/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function inline(text: string): ReactNode[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((part, i) =>
    part.length > 2 && part.startsWith('`') && part.endsWith('`') ? <code key={i} className={`px-1 py-px rounded bg-inset border border-line-muted font-mono text-[0.86em] ${part.length < 40 ? 'whitespace-nowrap' : 'break-words'}`}>{part.slice(1, -1)}</code>
      : part.length > 4 && part.startsWith('**') && part.endsWith('**') ? <strong key={i} className="font-semibold">{part.slice(2, -2)}</strong>
        : <Fragment key={i}>{part}</Fragment>);
}

function CodeBlock({ code }: { code: string }) {
  return (
    <div className="my-3 rounded-[10px] border border-line-muted bg-inset overflow-hidden">
      <div className="flex justify-end px-1 pt-1 -mb-1"><CopyButton text={code} /></div>
      <pre className="px-3.5 pb-3 overflow-x-auto text-small font-mono leading-relaxed text-fg">{code}</pre>
    </div>
  );
}

function parseGuide(text: string): { blocks: ReactNode[]; headings: Heading[] } {
  const blocks: ReactNode[] = [];
  const headings: Heading[] = [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  const key = () => blocks.length;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith('```')) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) code.push(lines[i++]);
      i++;
      blocks.push(<CodeBlock key={key()} code={code.join('\n')} />);
    } else if (/^#{1,3} /.test(line)) {
      const level = line.indexOf(' ');
      const t = line.slice(level + 1);
      const id = slug(t);
      if (level === 1) blocks.push(<h1 key={key()} className="text-h2 font-semibold leading-tight mb-2">{inline(t)}</h1>);
      else if (level === 2) {
        headings.push({ id, text: t.replace(/`/g, '').replace(/^\d+\.\s*/, '') });
        blocks.push(<h2 key={key()} id={id} className="text-h3 font-semibold mt-9 mb-3 pt-6 border-t border-line-muted scroll-mt-20 first:mt-0">{inline(t)}</h2>);
      } else blocks.push(<h3 key={key()} id={id} className="text-ui font-semibold mt-6 mb-2 scroll-mt-20">{inline(t)}</h3>);
      i++;
    } else if (line.startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].startsWith('|')) {
        if (!/^\|[\s:|-]+\|$/.test(lines[i])) rows.push(lines[i].slice(1, -1).split('|').map((c) => c.trim()));
        i++;
      }
      blocks.push(
        <div key={key()} className="my-4 overflow-x-auto rounded-[10px] border border-line-muted">
          <table className="w-full text-small">
            <thead className="bg-inset text-left text-fg-muted"><tr>{rows[0].map((c, k) => <th key={k} className="px-3 py-2 font-medium">{inline(c)}</th>)}</tr></thead>
            <tbody className="divide-y divide-line-muted">{rows.slice(1).map((r, k) => <tr key={k}>{r.map((c, m) => <td key={m} className="px-3 py-2 align-top">{inline(c)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
    } else if (/^(- |\d+\. )/.test(line)) {
      const ordered = /^\d+\. /.test(line);
      const items: string[] = [];
      while (i < lines.length && /^(- |\d+\. )/.test(lines[i])) items.push(lines[i++].replace(/^(- |\d+\. )/, ''));
      const List = ordered ? 'ol' : 'ul';
      blocks.push(<List key={key()} className={`${ordered ? 'list-decimal' : 'list-disc'} pl-5 my-3 space-y-1.5 marker:text-fg-subtle`}>{items.map((t, k) => <li key={k} className="pl-1">{inline(t)}</li>)}</List>);
    } else if (line.trim() === '---' || !line.trim()) {
      i++;
    } else {
      const para: string[] = [];
      while (i < lines.length && lines[i].trim() && !/^(#|```|\||- |\d+\. |---)/.test(lines[i])) para.push(lines[i++]);
      blocks.push(<p key={key()} className="my-3 leading-relaxed text-fg">{inline(para.join(' '))}</p>);
    }
  }
  return { blocks, headings };
}

export function GuideView({ markdown }: { markdown: string }) {
  const { blocks, headings } = useMemo(() => parseGuide(markdown), [markdown]);
  const [active, setActive] = useState(headings[0]?.id ?? '');
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const els = headings.map((h) => document.getElementById(h.id)).filter(Boolean) as HTMLElement[];
    if (!els.length) return;
    const io = new IntersectionObserver((entries) => {
      const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (top) setActive(top.target.id);
    }, { rootMargin: '0px 0px -70% 0px' });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [headings]);

  return (
    <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)] items-start">
      <nav className="hidden lg:block sticky top-4" aria-label="Guide sections">
        <p className="section-title mb-2 px-2">On this page</p>
        <ul className="space-y-0.5">
          {headings.map((h) => (
            <li key={h.id}>
              <a href={`#${h.id}`} onClick={(e) => { e.preventDefault(); document.getElementById(h.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); setActive(h.id); }}
                className={`block px-2 py-1.5 rounded-md text-small leading-snug transition-colors ${active === h.id ? 'bg-hover text-fg font-medium' : 'text-fg-muted hover:text-fg hover:bg-hover'}`}>
                {h.text}
              </a>
            </li>
          ))}
        </ul>
        <div className="mt-3 pt-3 border-t border-line-muted px-1"><CopyButton text={markdown} label="Copy the guide (Markdown)" /></div>
      </nav>
      <article ref={body} className="card px-5 py-6 md:px-8 md:py-8 min-w-0">
        <div className="max-w-[720px] text-body">{blocks}</div>
      </article>
    </div>
  );
}

function Guide({ api }: { api: PortalApi }) {
  const [md, setMd] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api<{ markdown: string }>('guide').then((r) => setMd(r.markdown)).catch((e: Error) => setErr(e.message)); }, [api]);
  if (err) return <div className="card"><EmptyState icon={BookOpen} title="Could not load the guide" body={err} /></div>;
  if (!md) return <Loading />;
  return <GuideView markdown={md} />;
}

// ================================================================== first partner
function FirstPartner({ api, onDone }: { api: PortalApi; onDone: (id: string) => void }) {
  const [name, setName] = useState('Kivu Ride');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const add = async () => {
    setBusy(true); setErr(null);
    try { const r = await api<{ partner: Partner }>('create_partner', { name: name.trim() }); onDone(r.partner.id); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="card max-w-[520px] p-6">
      <span className="w-10 h-10 rounded-lg bg-inset border border-line-muted flex items-center justify-center mb-3"><Handshake size={18} className="text-fg-muted" /></span>
      <h2 className="text-h3 font-semibold">Add the first partner</h2>
      <p className="text-body text-fg-muted mt-1">A partner is a company that builds on the Tahura API. Its keys, webhooks and bookings belong to it.</p>
      <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) add(); }}>
        <input className="input" aria-label="Partner name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        <button className="btn-primary shrink-0" disabled={busy || !name.trim()}><Plus size={14} /> Add partner</button>
      </form>
      {err && <p className="text-small text-danger mt-2">{err}</p>}
    </div>
  );
}

// ================================================================== keys
function Keys({ api, partner, keys, onChange }: { api: PortalApi; partner: Partner; keys: ApiKey[]; onChange: () => void }) {
  const [adding, setAdding] = useState(false);
  const [mode, setMode] = useState<Mode>('test');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [secret, setSecret] = useState<{ title: string; secret: string; note: string } | null>(null);
  const [showRevoked, setShowRevoked] = useState(false);
  const active = keys.filter((k) => !k.revoked_at);
  const revoked = keys.filter((k) => k.revoked_at);

  const run = async (id: string, f: () => Promise<void>) => {
    setBusy(id); setErr(null);
    try { await f(); onChange(); } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };
  const create = () => run('create', async () => {
    const r = await api<{ secret: string }>('create_key', { partner_id: partner.id, mode, label: label.trim() });
    setSecret({
      title: `New ${mode} key for ${partner.name}`, secret: r.secret,
      note: mode === 'live' ? 'This key makes real bookings. Put it only in the partner\'s server secrets, never in an app.' : 'A sandbox key: real listings and prices, test bookings only.',
    });
    setAdding(false); setLabel(''); setMode('test');
  });

  return (
    <div className="space-y-4">
      {secret && <SecretOnce {...secret} onClose={() => setSecret(null)} />}
      <Box title={`${partner.name} · API keys`} icon={KeyRound} padded={false}
        right={!adding && <button className="btn-primary" onClick={() => setAdding(true)}><Plus size={14} /> New key</button>}>
        <ErrorLine text={err} />
        {adding && (
          <form className="flex flex-wrap items-end gap-3 px-4 py-3 border-b border-line-muted" onSubmit={(e) => { e.preventDefault(); create(); }}>
            <div className="flex-1 min-w-[220px]">
              <label className="text-small font-medium" htmlFor="key-label">What is it for?</label>
              <input id="key-label" className="input mt-1" autoFocus maxLength={80} placeholder={mode === 'test' ? 'Kivu Ride server, staging' : 'Kivu Ride server, production'} value={label} onChange={(e) => setLabel(e.target.value)} />
            </div>
            <div>
              <span className="text-small font-medium block mb-1">Mode</span>
              <ModePicker value={mode} onChange={setMode} />
            </div>
            <div className="flex gap-2">
              <button className="btn-primary" disabled={busy === 'create'}>{busy === 'create' ? 'Making…' : `Make ${mode} key`}</button>
              <button type="button" className="btn-secondary" onClick={() => setAdding(false)}>Cancel</button>
            </div>
            {mode === 'live' && <p className="basis-full text-small text-attention flex items-center gap-1.5"><AlertTriangle size={14} />A live key makes real bookings that hosts see and Tahura pays out. Make one only after the partner has finished testing.</p>}
          </form>
        )}
        {active.length === 0 && !adding ? (
          <EmptyState icon={KeyRound} title="No keys yet" body="Start with a test key: it books into the sandbox only, so nothing reaches a host." />
        ) : active.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-small">
              <thead className="text-caption text-fg-muted text-left border-b border-line-muted">
                <tr><th className="px-4 py-2 font-medium">Key</th><th className="px-3 py-2 font-medium">For</th><th className="px-3 py-2 font-medium">Made</th><th className="px-3 py-2 font-medium">Last used</th><th className="px-4 py-2" /></tr>
              </thead>
              <tbody className="divide-y divide-line-muted">
                {active.map((k) => (
                  <tr key={k.id}>
                    <td className="px-4 py-2.5 whitespace-nowrap"><span className="inline-flex items-center gap-2"><code className="font-mono">{k.prefix}…</code><Label tone={modeTone(k.mode)}>{k.mode}</Label></span></td>
                    <td className="px-3 py-2.5">{k.label || <span className="text-fg-subtle">—</span>}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{fmtWhen(k.created_at)}{k.created_by && <span className="block text-caption text-fg-muted">{k.created_by}</span>}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{k.last_used_at ? fmtWhen(k.last_used_at) : <span className="text-fg-subtle">Never</span>}</td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <ConfirmButton question="Stop it working now?" yes="Revoke" disabled={!!busy} onConfirm={() => run(k.id, () => api('revoke_key', { key_id: k.id }))}><Trash2 size={13} /> Revoke</ConfirmButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {revoked.length > 0 && (
          <div className="border-t border-line-muted">
            <button type="button" className="w-full text-left px-4 py-2 text-small text-fg-muted hover:text-fg hover:bg-hover" onClick={() => setShowRevoked((v) => !v)}>
              {showRevoked ? 'Hide' : 'Show'} {revoked.length} revoked key{revoked.length > 1 ? 's' : ''}
            </button>
            {showRevoked && (
              <ul className="divide-y divide-line-muted border-t border-line-muted">
                {revoked.map((k) => (
                  <li key={k.id} className="px-4 py-2 text-small text-fg-muted flex flex-wrap items-center gap-x-3 gap-y-1">
                    <code className="font-mono line-through">{k.prefix}…</code><Label tone="neutral">{k.mode}</Label>
                    <span>{k.label}</span><span className="ml-auto">revoked {fmtWhen(k.revoked_at!)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Box>
      <div className="grid gap-3 md:grid-cols-2">
        <Hint icon={FlaskConical} title="Test keys (tah_test_…)" body="Real listings and prices, but bookings go into a sandbox. Nothing reaches a host, an attraction or a payout." />
        <Hint icon={Radio} title="Live keys (tah_live_…)" body="Real bookings. Give one only after the partner passes the checklist at the end of the guide. Revoke a key at once if it leaks." />
      </div>
    </div>
  );
}

function Hint({ icon: Icon, title, body }: { icon: typeof KeyRound; title: string; body: string }) {
  return (
    <div className="card-muted px-4 py-3 flex gap-3">
      <Icon size={16} className="text-fg-muted mt-0.5 shrink-0" />
      <div><p className="text-body font-medium">{title}</p><p className="text-small text-fg-muted mt-0.5">{body}</p></div>
    </div>
  );
}

// ================================================================== webhooks
function Webhooks({ api, partner, hooks, events, deliveries, onChange }: { api: PortalApi; partner: Partner; hooks: Hook[]; events: string[]; deliveries: Delivery[]; onChange: () => void }) {
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState('');
  const [mode, setMode] = useState<Mode>('test');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [secret, setSecret] = useState<{ title: string; secret: string; note: string } | null>(null);
  const [tested, setTested] = useState<Record<string, { ok: boolean; text: string }>>({});
  const urlOk = /^https:\/\/[^\s/]+\.[^\s]+$/.test(url.trim());

  const run = async (id: string, f: () => Promise<void>, refresh = true) => {
    setBusy(id); setErr(null);
    try { await f(); if (refresh) onChange(); } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };
  const add = () => run('add', async () => {
    const r = await api<{ signing_secret: string }>('add_webhook', { partner_id: partner.id, url: url.trim(), mode });
    setSecret({ title: 'Webhook signing secret', secret: r.signing_secret, note: `Tahura signs every ${mode} event it sends to ${url.trim()} with this secret, in the Tahura-Signature header.` });
    setAdding(false); setUrl(''); setMode('test');
  });
  const test = (h: Hook) => run(h.id, async () => {
    const r = await api<{ delivered: boolean; status_code?: number; error?: string }>('test_webhook', { webhook_id: h.id });
    setTested((t) => ({ ...t, [h.id]: { ok: r.delivered, text: r.delivered ? `Test event delivered (HTTP ${r.status_code})` : `Not delivered: ${r.error ?? `HTTP ${r.status_code}`}` } }));
  }, false);

  return (
    <div className="space-y-4">
      {secret && <SecretOnce {...secret} onClose={() => setSecret(null)} />}
      <Box title={`${partner.name} · webhooks`} icon={Webhook} padded={false}
        right={!adding && <button className="btn-primary" onClick={() => setAdding(true)}><Plus size={14} /> Add webhook</button>}>
        <ErrorLine text={err} />
        {adding && (
          <form className="flex flex-wrap items-end gap-3 px-4 py-3 border-b border-line-muted" onSubmit={(e) => { e.preventDefault(); if (urlOk) add(); }}>
            <div className="flex-1 min-w-[260px]">
              <label className="text-small font-medium" htmlFor="hook-url">The partner's HTTPS address</label>
              <input id="hook-url" className="input mt-1 font-mono text-small" autoFocus placeholder="https://api.kivuride.com/tahura/webhooks" value={url} onChange={(e) => setUrl(e.target.value)} />
            </div>
            <div>
              <span className="text-small font-medium block mb-1">Mode</span>
              <ModePicker value={mode} onChange={setMode} />
            </div>
            <div className="flex gap-2">
              <button className="btn-primary" disabled={!urlOk || busy === 'add'}>{busy === 'add' ? 'Adding…' : 'Add'}</button>
              <button type="button" className="btn-secondary" onClick={() => setAdding(false)}>Cancel</button>
            </div>
          </form>
        )}
        {hooks.length === 0 && !adding ? (
          <EmptyState icon={Webhook} title="No webhooks yet" body="Add the partner's HTTPS address so Tahura can tell it when a booking is paid, changed, cancelled or expires. Add one for test and one for live." />
        ) : (
          <ul className="divide-y divide-line-muted">
            {hooks.map((h) => (
              <li key={h.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Label tone={modeTone(h.mode)}>{h.mode}</Label>
                  {!h.active && <Label tone="attention">Off</Label>}
                  <code className="font-mono text-small break-all flex-1 min-w-[200px]">{h.url}</code>
                </div>
                <p className="text-caption text-fg-muted mt-1">
                  {h.events.length >= events.length ? 'All booking events' : h.events.join(', ')} · added {fmtWhen(h.created_at)}
                </p>
                <div className="flex flex-wrap items-center gap-1 mt-2 -ml-2">
                  <SmallButton disabled={!!busy} onClick={() => test(h)}><Send size={13} /> {busy === h.id ? 'Sending…' : 'Send test'}</SmallButton>
                  <SmallButton disabled={!!busy} onClick={() => run(h.id, () => api('set_webhook_active', { webhook_id: h.id, active: !h.active }))}>{h.active ? 'Turn off' : 'Turn on'}</SmallButton>
                  <ConfirmButton question="The old secret stops working." yes="New secret" disabled={!!busy}
                    onConfirm={() => run(h.id, async () => {
                      const r = await api<{ signing_secret: string }>('rotate_webhook_secret', { webhook_id: h.id });
                      setSecret({ title: 'New signing secret', secret: r.signing_secret, note: `For ${h.url}. Update the partner's server now.` });
                    })}><RefreshCw size={13} /> New secret</ConfirmButton>
                  <ConfirmButton question="Delete this webhook?" yes="Delete" disabled={!!busy} onConfirm={() => run(h.id, () => api('delete_webhook', { webhook_id: h.id }))}><Trash2 size={13} /> Delete</ConfirmButton>
                </div>
                {tested[h.id] && (
                  <p className={`mt-2 text-small flex items-center gap-1.5 ${tested[h.id].ok ? 'text-success' : 'text-danger'}`}>
                    {tested[h.id].ok ? <Check size={14} /> : <X size={14} />}{tested[h.id].text}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </Box>

      <Box title="Latest deliveries" icon={Send} padded={false}
        right={<SmallButton disabled={!!busy} onClick={() => run('dispatch', () => api('dispatch'))}><RefreshCw size={13} /> Send queued now</SmallButton>}>
        {deliveries.length === 0 ? <p className="text-body text-fg-muted px-4 py-6 text-center">No events sent yet.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-small">
              <thead className="text-caption text-fg-muted text-left border-b border-line-muted">
                <tr><th className="px-4 py-2 font-medium">When</th><th className="px-3 py-2 font-medium">Event</th><th className="px-3 py-2 font-medium">Result</th><th className="px-4 py-2 font-medium text-right">Tries</th></tr>
              </thead>
              <tbody className="divide-y divide-line-muted">
                {deliveries.map((d) => (
                  <tr key={d.id}>
                    <td className="px-4 py-2 whitespace-nowrap text-fg-muted">{fmtWhen(d.created_at)}</td>
                    <td className="px-3 py-2"><code className="font-mono">{d.event}</code></td>
                    <td className="px-3 py-2">
                      <Label tone={d.status === 'delivered' ? 'success' : d.status === 'failed' ? 'danger' : 'attention'}>{d.status === 'pending' ? 'retrying' : d.status}{d.last_status_code ? ` · ${d.last_status_code}` : ''}</Label>
                      {d.last_error && d.status !== 'delivered' && <span className="block text-caption text-fg-muted mt-0.5">{d.last_error}</span>}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">{d.attempts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Box>
    </div>
  );
}

// ================================================================== activity
function Activity({ o, history, onRefresh }: { o: Overview; history: HistoryRow[]; onRefresh: () => void }) {
  const partnerName = (id: string | null) => o.partners.find((p) => p.id === id)?.name ?? '—';
  return (
    <div className="space-y-4">
      <Box title="Latest API calls" icon={ScrollText} padded={false} right={<SmallButton onClick={onRefresh}><RefreshCw size={13} /> Refresh</SmallButton>}>
        {o.calls.length === 0 ? <p className="text-body text-fg-muted px-4 py-6 text-center">No calls yet. They show here as soon as a partner uses a key.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-small">
              <thead className="text-caption text-fg-muted text-left border-b border-line-muted">
                <tr><th className="px-4 py-2 font-medium">When</th><th className="px-3 py-2 font-medium">Partner</th><th className="px-3 py-2 font-medium">Call</th><th className="px-3 py-2 font-medium">Result</th><th className="px-4 py-2 font-medium text-right">Time</th></tr>
              </thead>
              <tbody className="divide-y divide-line-muted">
                {o.calls.map((c, i) => (
                  <tr key={i}>
                    <td className="px-4 py-2 whitespace-nowrap text-fg-muted">{fmtWhen(c.created_at)}</td>
                    <td className="px-3 py-2 whitespace-nowrap"><span className="inline-flex items-center gap-1.5">{partnerName(c.partner_id)}{c.mode && <Label tone={modeTone(c.mode)}>{c.mode}</Label>}</span></td>
                    <td className="px-3 py-2"><code className="font-mono"><span className="text-fg-muted">{c.method}</span> {c.path}</code></td>
                    <td className="px-3 py-2 whitespace-nowrap"><Label tone={c.status < 300 ? 'success' : c.status < 500 ? 'attention' : 'danger'}>{c.status}{c.error_code ? ` · ${c.error_code}` : ''}</Label></td>
                    <td className="px-4 py-2 text-right tabular-nums text-fg-muted">{c.ms != null ? `${c.ms} ms` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Box>
      <Box title="Changes made here" icon={ShieldCheck} padded={false}>
        {history.length === 0 ? <p className="text-body text-fg-muted px-4 py-6 text-center">Nothing changed yet.</p> : (
          <ul className="divide-y divide-line-muted">
            {history.map((h, i) => (
              <li key={i} className="px-4 py-2.5 text-small flex items-start gap-3">
                <span className="text-fg-muted whitespace-nowrap w-28 shrink-0">{fmtWhen(h.created_at)}</span>
                <span className="flex-1 min-w-0">
                  <span className="font-medium">{h.profiles?.full_name ?? 'Someone'}</span> {ACTION_WORDS[h.action] ?? h.action.replace(/_/g, ' ')}
                  {h.detail?.mode ? <> · <Label tone={modeTone(String(h.detail.mode))}>{String(h.detail.mode)}</Label></> : null}
                  {h.detail?.label ? <span className="text-fg-muted"> “{String(h.detail.label)}”</span> : null}
                  {h.detail?.url ? <code className="block font-mono text-caption text-fg-muted truncate mt-0.5">{String(h.detail.url)}</code> : null}
                </span>
                {!h.ok && <Label tone="danger">failed</Label>}
              </li>
            ))}
          </ul>
        )}
      </Box>
    </div>
  );
}
