import { Fragment, ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, Check, Copy, Globe2, KeyRound, Lock, LogOut, Plus, RefreshCw, ScrollText, Send, Trash2, Webhook } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { usePageTitle } from '../../os/workspace';
import { Box, EmptyState, Label, PageHeader, UnderlineTabs, fmtWhen } from '../../ui/kit';

// IT & Product → Tahura developer portal. Behind an IT login AND the portal code:
// the tahura-developer edge function checks the code and gives an 8-hour pass,
// serves the Tahura API guide, and manages partner keys and webhooks on Tahura.
// Secrets (a new key, a webhook signing secret) are shown once and never stored here.

const PASS_KEY = 'kd-tahura-dev-pass';

interface Partner { id: string; name: string; slug: string; active: boolean; created_at: string }
interface ApiKey { id: string; partner_id: string; mode: 'test' | 'live'; prefix: string; label: string; created_by: string; created_at: string; last_used_at: string | null; revoked_at: string | null }
interface Hook { id: string; partner_id: string; mode: 'test' | 'live'; url: string; events: string[]; active: boolean; created_at: string }
interface Delivery { id: number; webhook_id: string; event: string; status: string; attempts: number; last_status_code: number | null; last_error: string | null; created_at: string }
interface Call { partner_id: string | null; mode: string | null; method: string; path: string; status: number; ms: number | null; error_code: string | null; created_at: string }
interface Overview { partners: Partner[]; keys: ApiKey[]; webhooks: Hook[]; deliveries: Delivery[]; calls: Call[]; events: string[] }
interface HistoryRow { action: string; detail: Record<string, unknown>; ok: boolean; created_at: string; profiles: { full_name: string } | null }

function readPass(): string | null {
  try {
    const p = JSON.parse(sessionStorage.getItem(PASS_KEY) || 'null') as { pass: string; expires_at: string } | null;
    return p && new Date(p.expires_at) > new Date() ? p.pass : null;
  } catch { return null; }
}

async function call<T>(action: string, body: Record<string, unknown> = {}, pass?: string | null): Promise<T> {
  const { data, error } = await supabase.functions.invoke('tahura-developer', {
    body: { action, ...body },
    headers: pass ? { 'X-Portal-Pass': pass } : undefined,
  });
  if (error) {
    // deno-style errors come back in the response body
    const ctx = (error as { context?: Response }).context;
    const msg = ctx ? await ctx.json().then((j: { error?: string }) => j.error).catch(() => null) : null;
    throw new Error(msg || error.message);
  }
  return data as T;
}

// ------------------------------------------------------------------ the guide
function inline(text: string): ReactNode[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('`') && part.endsWith('`') ? <code key={i} className="px-1 py-px rounded bg-surface-2 border border-line-muted font-mono text-[0.85em]">{part.slice(1, -1)}</code>
      : part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong>
        : <Fragment key={i}>{part}</Fragment>);
}

function Markdown({ text }: { text: string }) {
  const blocks = useMemo(() => {
    const out: ReactNode[] = [];
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (line.startsWith('```')) {
        const code: string[] = [];
        i++;
        while (i < lines.length && !lines[i].startsWith('```')) code.push(lines[i++]);
        i++;
        out.push(<CodeBlock key={out.length} code={code.join('\n')} />);
      } else if (/^#{1,3} /.test(line)) {
        const level = line.indexOf(' ');
        const t = line.slice(level + 1);
        const id = t.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        out.push(level === 1 ? <h1 key={out.length} id={id} className="text-h2 font-semibold mt-2 mb-3">{inline(t)}</h1>
          : level === 2 ? <h2 key={out.length} id={id} className="text-h3 font-semibold mt-7 mb-2 scroll-mt-4">{inline(t)}</h2>
            : <h3 key={out.length} id={id} className="text-body font-semibold mt-5 mb-1.5 scroll-mt-4">{inline(t)}</h3>);
        i++;
      } else if (line.startsWith('|')) {
        const rows: string[][] = [];
        while (i < lines.length && lines[i].startsWith('|')) {
          if (!/^\|[\s:|-]+\|$/.test(lines[i])) rows.push(lines[i].slice(1, -1).split('|').map((c) => c.trim()));
          i++;
        }
        out.push(
          <div key={out.length} className="overflow-x-auto my-3"><table className="w-full text-small border border-line-muted rounded">
            <thead><tr>{rows[0].map((c, k) => <th key={k} className="text-left font-semibold px-2.5 py-1.5 bg-surface-2 border-b border-line-muted">{inline(c)}</th>)}</tr></thead>
            <tbody>{rows.slice(1).map((r, k) => <tr key={k} className="border-b border-line-muted last:border-0">{r.map((c, m) => <td key={m} className="px-2.5 py-1.5 align-top">{inline(c)}</td>)}</tr>)}</tbody>
          </table></div>,
        );
      } else if (/^(- |\d+\. )/.test(line)) {
        const ordered = /^\d+\. /.test(line);
        const items: string[] = [];
        while (i < lines.length && /^(- |\d+\. )/.test(lines[i])) items.push(lines[i++].replace(/^(- |\d+\. )/, ''));
        const List = ordered ? 'ol' : 'ul';
        out.push(<List key={out.length} className={`${ordered ? 'list-decimal' : 'list-disc'} pl-5 my-2 space-y-1`}>{items.map((t, k) => <li key={k}>{inline(t)}</li>)}</List>);
      } else if (line.trim() === '---') {
        out.push(<hr key={out.length} className="my-5 border-line-muted" />);
        i++;
      } else if (!line.trim()) {
        i++;
      } else {
        const para: string[] = [];
        while (i < lines.length && lines[i].trim() && !/^(#|```|\||- |\d+\. |---)/.test(lines[i])) para.push(lines[i++]);
        out.push(<p key={out.length} className="my-2 leading-relaxed">{inline(para.join(' '))}</p>);
      }
    }
    return out;
  }, [text]);
  return <div className="text-body max-w-[860px]">{blocks}</div>;
}

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button className="btn-ghost text-caption" onClick={() => { navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }}>
      {done ? <Check size={13} /> : <Copy size={13} />} {done ? 'Copied' : label}
    </button>
  );
}

function CodeBlock({ code }: { code: string }) {
  return (
    <div className="relative my-3 group">
      <pre className="bg-surface-2 border border-line-muted rounded-lg p-3 overflow-x-auto text-small font-mono leading-snug">{code}</pre>
      <span className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 transition-opacity"><CopyButton text={code} /></span>
    </div>
  );
}

// ------------------------------------------------------------------ secrets shown once
function SecretOnce({ title, secret, note, onClose }: { title: string; secret: string; note: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" role="dialog" aria-modal>
      <div className="card w-full max-w-lg p-5">
        <h2 className="text-h3 font-semibold mb-1">{title}</h2>
        <p className="text-small text-fg-muted mb-3">{note}</p>
        <div className="flex items-center gap-2 bg-surface-2 border border-line rounded-lg px-3 py-2">
          <code className="font-mono text-small break-all flex-1 select-all">{secret}</code>
          <CopyButton text={secret} />
        </div>
        <p className="text-caption text-danger mt-3">This is the only time it is shown. Kivu Daily does not keep it.</p>
        <div className="flex justify-end mt-4"><button className="btn-primary" onClick={onClose}>I have saved it</button></div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ page
type Tab = 'guide' | 'keys' | 'webhooks' | 'activity';

export default function TahuraDeveloperPage() {
  usePageTitle('Tahura developer portal');
  const [pass, setPass] = useState<string | null>(readPass);
  const [tab, setTab] = useState<Tab>('guide');

  const lock = useCallback(() => { sessionStorage.removeItem(PASS_KEY); setPass(null); }, []);

  if (!pass) return <Unlock onPass={(p, exp) => { sessionStorage.setItem(PASS_KEY, JSON.stringify({ pass: p, expires_at: exp })); setPass(p); }} />;

  return (
    <div className="p-4 md:p-6">
      <PageHeader icon={Globe2} title="Tahura developer portal" subtitle="The Tahura API for Kivu Ride: the guide, API keys and webhooks."
        labels={<Label tone="success" icon={Lock}>Unlocked</Label>}
        actions={<button className="btn-secondary" onClick={lock}><LogOut size={14} /> Lock</button>} />
      <UnderlineTabs<Tab> value={tab} onChange={setTab} tabs={[
        { key: 'guide', label: 'API guide', icon: BookOpen },
        { key: 'keys', label: 'API keys', icon: KeyRound },
        { key: 'webhooks', label: 'Webhooks', icon: Webhook },
        { key: 'activity', label: 'Activity', icon: ScrollText },
      ]} />
      <div className="mt-4">
        {tab === 'guide' ? <Guide pass={pass} onLocked={lock} /> : <Manage pass={pass} tab={tab} onLocked={lock} />}
      </div>
    </div>
  );
}

function Unlock({ onPass }: { onPass: (pass: string, expiresAt: string) => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    if (!code.trim() || busy) return;
    setBusy(true); setErr(null);
    try {
      const r = await call<{ pass: string; expires_at: string }>('unlock', { code });
      onPass(r.pass, r.expires_at);
    } catch (e) { setErr((e as Error).message); setCode(''); } finally { setBusy(false); }
  };
  return (
    <div className="p-4 md:p-6 flex justify-center">
      <div className="card w-full max-w-sm p-6 mt-10 text-center">
        <span className="mx-auto w-12 h-12 rounded-xl bg-surface-2 border border-line flex items-center justify-center mb-3"><Lock size={20} className="text-fg-muted" /></span>
        <h1 className="text-h3 font-semibold">Tahura developer portal</h1>
        <p className="text-small text-fg-muted mt-1 mb-4">Enter the portal code. Administration gives it to the developers who need it.</p>
        <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <input className="input text-center tracking-widest" type="password" autoComplete="off" autoFocus placeholder="Portal code" value={code} onChange={(e) => setCode(e.target.value)} />
          {err && <p className="text-caption text-danger mt-2">{err}</p>}
          <button className="btn-primary w-full mt-3" disabled={busy || !code.trim()}>{busy ? 'Checking…' : 'Open the portal'}</button>
        </form>
        <p className="text-caption text-fg-muted mt-3">The portal stays open for 8 hours on this tab.</p>
      </div>
    </div>
  );
}

function Guide({ pass, onLocked }: { pass: string; onLocked: () => void }) {
  const [md, setMd] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    call<{ markdown: string }>('guide', {}, pass).then((r) => setMd(r.markdown)).catch((e: Error) => (e.message === 'locked' ? onLocked() : setErr(e.message)));
  }, [pass, onLocked]);
  if (err) return <EmptyState icon={BookOpen} title="Could not load the guide" body={err} />;
  if (!md) return <p className="text-small text-fg-muted">Loading the guide…</p>;
  return (
    <Box padded>
      <div className="flex justify-end -mb-6"><CopyButton text={md} label="Copy as Markdown" /></div>
      <Markdown text={md} />
    </Box>
  );
}

function Manage({ pass, tab, onLocked }: { pass: string; tab: Tab; onLocked: () => void }) {
  const [o, setO] = useState<Overview | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [secret, setSecret] = useState<{ title: string; secret: string; note: string } | null>(null);
  const [partnerId, setPartnerId] = useState<string>('');

  const fail = useCallback((e: Error) => (e.message === 'locked' ? onLocked() : setErr(e.message)), [onLocked]);
  const load = useCallback(() => {
    setErr(null);
    call<Overview>('overview', {}, pass).then((r) => { setO(r); setPartnerId((p) => p || r.partners[0]?.id || ''); }).catch(fail);
    call<{ history: HistoryRow[] }>('history', {}, pass).then((r) => setHistory(r.history)).catch(() => {});
  }, [pass, fail]);
  useEffect(load, [load]);

  const act = async <T,>(key: string, action: string, body: Record<string, unknown>, after?: (r: T) => void) => {
    setBusy(key); setErr(null);
    try { const r = await call<T>(action, body, pass); after?.(r); load(); } catch (e) { fail(e as Error); } finally { setBusy(null); }
  };

  if (!o) return err ? <EmptyState icon={Globe2} title="Could not reach Tahura" body={err} action={<button className="btn-secondary" onClick={load}><RefreshCw size={14} /> Try again</button>} /> : <p className="text-small text-fg-muted">Loading…</p>;

  const partner = o.partners.find((p) => p.id === partnerId);
  const partnerName = (id: string | null) => o.partners.find((p) => p.id === id)?.name ?? '—';

  return (
    <div className="space-y-4">
      {err && <div className="card px-4 py-2 text-small text-danger">{err}</div>}
      {secret && <SecretOnce {...secret} onClose={() => setSecret(null)} />}

      {tab !== 'activity' && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-small text-fg-muted">Partner</span>
          {o.partners.map((p) => (
            <button key={p.id} className={p.id === partnerId ? 'btn-primary text-caption' : 'btn-secondary text-caption'} onClick={() => setPartnerId(p.id)}>
              {p.name}{!p.active && ' (off)'}
            </button>
          ))}
          <NewPartner busy={busy === 'partner'} onCreate={(name) => act<{ partner: Partner }>('partner', 'create_partner', { name }, (r) => setPartnerId(r.partner.id))} />
        </div>
      )}

      {tab === 'keys' && (partner ? (
        <Box title={`${partner.name}: API keys`} icon={KeyRound} padded={false} right={
          <div className="flex gap-2">
            {(['test', 'live'] as const).map((mode) => (
              <button key={mode} className={mode === 'live' ? 'btn-primary text-caption' : 'btn-secondary text-caption'} disabled={!!busy}
                onClick={() => {
                  const label = window.prompt(`What is this ${mode} key for? (e.g. "Kivu Ride server ${mode === 'test' ? 'staging' : 'production'}")`, '');
                  if (label === null) return;
                  act<{ secret: string }>(`key-${mode}`, 'create_key', { partner_id: partner.id, mode, label }, (r) => setSecret({
                    title: `New ${mode} key for ${partner.name}`, secret: r.secret,
                    note: mode === 'live' ? 'This key makes real bookings. Put it only in the partner\'s server secrets.' : 'Sandbox key: real listings, test bookings only.',
                  }));
                }}>
                <Plus size={13} /> New {mode} key
              </button>
            ))}
          </div>
        }>
          <KeyTable keys={o.keys.filter((k) => k.partner_id === partner.id)} busy={busy}
            onRevoke={(k) => window.confirm(`Revoke ${k.prefix}…? Anything using it stops working at once.`) && act('revoke-' + k.id, 'revoke_key', { key_id: k.id })} />
        </Box>
      ) : <EmptyState icon={KeyRound} title="No partner yet" body="Add Kivu Ride as a partner first, then make its keys." />)}

      {tab === 'webhooks' && (partner ? (
        <>
          <Box title={`${partner.name}: webhooks`} icon={Webhook} padded={false}
            right={<NewWebhook busy={busy === 'hook'} onAdd={(url, mode) => act<{ signing_secret: string }>('hook', 'add_webhook', { partner_id: partner.id, url, mode }, (r) => setSecret({
              title: 'Webhook signing secret', secret: r.signing_secret, note: `Tahura signs every ${mode} event to ${url} with this secret (the Tahura-Signature header).`,
            }))} />}>
            {o.webhooks.filter((h) => h.partner_id === partner.id).length === 0
              ? <p className="text-small text-fg-muted px-4 py-3">No webhook yet. Add the partner's HTTPS address, once for test and once for live.</p>
              : (
                <table className="w-full text-small">
                  <thead><tr className="text-left text-fg-muted border-b border-line-muted"><th className="px-4 py-2 font-medium">Address</th><th className="px-2 font-medium">Mode</th><th className="px-2 font-medium">Events</th><th className="px-4" /></tr></thead>
                  <tbody>
                    {o.webhooks.filter((h) => h.partner_id === partner.id).map((h) => (
                      <tr key={h.id} className="border-b border-line-muted last:border-0">
                        <td className="px-4 py-2 font-mono break-all">{h.url}{!h.active && <span className="ml-2"><Label tone="attention">Off</Label></span>}</td>
                        <td className="px-2"><Label tone={h.mode === 'live' ? 'success' : 'info'}>{h.mode}</Label></td>
                        <td className="px-2 text-caption text-fg-muted">{h.events.length === o.events.length ? 'All' : h.events.join(', ')}</td>
                        <td className="px-4 py-2 text-right whitespace-nowrap">
                          <button className="btn-ghost text-caption" disabled={!!busy} onClick={() => act<{ delivered: boolean; status_code?: number; error?: string }>('test-' + h.id, 'test_webhook', { webhook_id: h.id },
                            (r) => window.alert(r.delivered ? `Delivered (HTTP ${r.status_code}).` : `Not delivered: ${r.error ?? `HTTP ${r.status_code}`}`))}><Send size={13} /> Send test</button>
                          <button className="btn-ghost text-caption" disabled={!!busy} onClick={() => act('on-' + h.id, 'set_webhook_active', { webhook_id: h.id, active: !h.active })}>{h.active ? 'Turn off' : 'Turn on'}</button>
                          <button className="btn-ghost text-caption" disabled={!!busy} onClick={() => window.confirm('Make a new signing secret? The old one stops working at once.') && act<{ signing_secret: string }>('rot-' + h.id, 'rotate_webhook_secret', { webhook_id: h.id },
                            (r) => setSecret({ title: 'New signing secret', secret: r.signing_secret, note: `For ${h.url}. Update the partner's server now.` }))}><RefreshCw size={13} /> New secret</button>
                          <button className="btn-ghost text-caption text-danger" disabled={!!busy} onClick={() => window.confirm(`Delete the webhook to ${h.url}?`) && act('del-' + h.id, 'delete_webhook', { webhook_id: h.id })}><Trash2 size={13} /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
          </Box>
          <Box title="Latest deliveries" icon={Send} padded={false} right={<button className="btn-ghost text-caption" disabled={!!busy} onClick={() => act('dispatch', 'dispatch', {})}><RefreshCw size={13} /> Send queued now</button>}>
            <DeliveryTable rows={o.deliveries.filter((d) => o.webhooks.some((h) => h.id === d.webhook_id && h.partner_id === partner.id))} />
          </Box>
        </>
      ) : <EmptyState icon={Webhook} title="No partner yet" body="Add Kivu Ride as a partner first." />)}

      {tab === 'activity' && (
        <>
          <Box title="Latest API calls" icon={ScrollText} padded={false} right={<button className="btn-ghost text-caption" onClick={load}><RefreshCw size={13} /> Refresh</button>}>
            {o.calls.length === 0 ? <p className="text-small text-fg-muted px-4 py-3">No calls yet.</p> : (
              <table className="w-full text-small">
                <thead><tr className="text-left text-fg-muted border-b border-line-muted"><th className="px-4 py-2 font-medium">When</th><th className="px-2 font-medium">Partner</th><th className="px-2 font-medium">Call</th><th className="px-2 font-medium">Result</th><th className="px-4 font-medium text-right">Time</th></tr></thead>
                <tbody>{o.calls.map((c, i) => (
                  <tr key={i} className="border-b border-line-muted last:border-0">
                    <td className="px-4 py-1.5 whitespace-nowrap text-fg-muted">{fmtWhen(c.created_at)}</td>
                    <td className="px-2">{partnerName(c.partner_id)}{c.mode && <span className="ml-1"><Label tone={c.mode === 'live' ? 'success' : 'info'}>{c.mode}</Label></span>}</td>
                    <td className="px-2 font-mono">{c.method} {c.path}</td>
                    <td className="px-2"><Label tone={c.status < 300 ? 'success' : c.status < 500 ? 'attention' : 'danger'}>{c.status}{c.error_code ? ` ${c.error_code}` : ''}</Label></td>
                    <td className="px-4 text-right text-fg-muted">{c.ms != null ? `${c.ms} ms` : ''}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          </Box>
          <Box title="Changes made from this portal" icon={KeyRound} padded={false}>
            {history.length === 0 ? <p className="text-small text-fg-muted px-4 py-3">Nothing changed yet.</p> : (
              <ul className="divide-y divide-line-muted">{history.map((h, i) => (
                <li key={i} className="px-4 py-2 text-small flex gap-3">
                  <span className="text-fg-muted whitespace-nowrap">{fmtWhen(h.created_at)}</span>
                  <span className="flex-1">{h.profiles?.full_name ?? 'Someone'}: {h.action.replace(/_/g, ' ')}{h.detail?.mode ? ` (${h.detail.mode})` : ''}{h.detail?.url ? ` ${h.detail.url}` : ''}{h.detail?.label ? ` “${h.detail.label}”` : ''}</span>
                  {!h.ok && <Label tone="danger">failed</Label>}
                </li>
              ))}</ul>
            )}
          </Box>
        </>
      )}
    </div>
  );
}

function KeyTable({ keys, busy, onRevoke }: { keys: ApiKey[]; busy: string | null; onRevoke: (k: ApiKey) => void }) {
  if (!keys.length) return <p className="text-small text-fg-muted px-4 py-3">No keys yet. Start with a test key: it books into the sandbox only.</p>;
  return (
    <table className="w-full text-small">
      <thead><tr className="text-left text-fg-muted border-b border-line-muted"><th className="px-4 py-2 font-medium">Key</th><th className="px-2 font-medium">For</th><th className="px-2 font-medium">Made</th><th className="px-2 font-medium">Last used</th><th className="px-4" /></tr></thead>
      <tbody>{keys.map((k) => (
        <tr key={k.id} className={`border-b border-line-muted last:border-0 ${k.revoked_at ? 'opacity-50' : ''}`}>
          <td className="px-4 py-2 whitespace-nowrap"><code className="font-mono">{k.prefix}…</code> <Label tone={k.mode === 'live' ? 'success' : 'info'}>{k.mode}</Label></td>
          <td className="px-2">{k.label || '—'}</td>
          <td className="px-2 text-fg-muted">{fmtWhen(k.created_at)}{k.created_by ? ` · ${k.created_by}` : ''}</td>
          <td className="px-2 text-fg-muted">{k.last_used_at ? fmtWhen(k.last_used_at) : 'Never'}</td>
          <td className="px-4 text-right">{k.revoked_at ? <Label tone="danger">Revoked</Label>
            : <button className="btn-ghost text-caption text-danger" disabled={!!busy} onClick={() => onRevoke(k)}>Revoke</button>}</td>
        </tr>
      ))}</tbody>
    </table>
  );
}

function DeliveryTable({ rows }: { rows: Delivery[] }) {
  if (!rows.length) return <p className="text-small text-fg-muted px-4 py-3">No events sent yet.</p>;
  return (
    <table className="w-full text-small">
      <thead><tr className="text-left text-fg-muted border-b border-line-muted"><th className="px-4 py-2 font-medium">When</th><th className="px-2 font-medium">Event</th><th className="px-2 font-medium">Result</th><th className="px-4 font-medium">Tries</th></tr></thead>
      <tbody>{rows.map((d) => (
        <tr key={d.id} className="border-b border-line-muted last:border-0">
          <td className="px-4 py-1.5 text-fg-muted whitespace-nowrap">{fmtWhen(d.created_at)}</td>
          <td className="px-2 font-mono">{d.event}</td>
          <td className="px-2"><Label tone={d.status === 'delivered' ? 'success' : d.status === 'failed' ? 'danger' : 'attention'}>{d.status}{d.last_status_code ? ` · HTTP ${d.last_status_code}` : ''}</Label>{d.last_error && d.status !== 'delivered' && <span className="ml-2 text-caption text-fg-muted">{d.last_error}</span>}</td>
          <td className="px-4">{d.attempts}</td>
        </tr>
      ))}</tbody>
    </table>
  );
}

function NewPartner({ busy, onCreate }: { busy: boolean; onCreate: (name: string) => void }) {
  return (
    <button className="btn-ghost text-caption" disabled={busy} onClick={() => { const n = window.prompt('Partner name (e.g. Kivu Ride)'); if (n?.trim()) onCreate(n.trim()); }}>
      <Plus size={13} /> Add partner
    </button>
  );
}

function NewWebhook({ busy, onAdd }: { busy: boolean; onAdd: (url: string, mode: 'test' | 'live') => void }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [mode, setMode] = useState<'test' | 'live'>('test');
  if (!open) return <button className="btn-secondary text-caption" onClick={() => setOpen(true)}><Plus size={13} /> Add webhook</button>;
  return (
    <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (/^https:\/\//.test(url)) { onAdd(url.trim(), mode); setOpen(false); setUrl(''); } }}>
      <input className="input text-small h-8 w-64" placeholder="https://…/tahura/webhooks" value={url} onChange={(e) => setUrl(e.target.value)} autoFocus />
      <select className="input text-small h-8 w-24" value={mode} onChange={(e) => setMode(e.target.value as 'test' | 'live')}><option value="test">test</option><option value="live">live</option></select>
      <button className="btn-primary text-caption" disabled={busy || !/^https:\/\//.test(url)}>Add</button>
      <button type="button" className="btn-ghost text-caption" onClick={() => setOpen(false)}>Cancel</button>
    </form>
  );
}
