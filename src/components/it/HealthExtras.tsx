import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CloudOff, Link2Off, MailX, RefreshCw, Search } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { Box, Label } from '../../ui/kit';

// Two IT Health tabs (dashboard review, Dec 2026).
// Messages: emails and notifications that didn't arrive (email_logs,
//   notification_outbox), and a search for one person's last messages, so
//   "I never got it" is checked here first. Needs the IT read rule in
//   migration 20261223090000.
// Data sync: the Kivu Ride app syncs (platform_sync_state), Fleet's sync
//   cases still open, and drivers whose app link was refused
//   (app_match_rejects), which had no page.

type Email = { id: string; user_id: string | null; email_type: string | null; recipient_email: string | null; subject: string | null; status: string | null; error_message: string | null; created_at: string };
type Out = { id: string; rule_key: string | null; recipient_email: string | null; subject: string | null; status: string; attempts: number | null; error: string | null; created_at: string; sent_at: string | null };
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kigali' });
const ago = (iso: string | null) => {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};

export function MessagesTab() {
  const since = new Date(Date.now() - 14 * 86400_000).toISOString();
  const q = useQuery({
    queryKey: ['it-messages', since.slice(0, 13)],
    queryFn: async () => {
      const [e, o] = await Promise.all([
        supabase.from('email_logs').select('*').gte('created_at', since).order('created_at', { ascending: false }).limit(2000),
        supabase.from('notification_outbox').select('id, rule_key, recipient_email, subject, status, attempts, error, created_at, sent_at').gte('created_at', since).order('created_at', { ascending: false }).limit(2000),
      ]);
      return { emails: (e.data as Email[]) ?? [], outbox: (o.data as Out[]) ?? [], denied: !!e.error || !!o.error };
    },
  });
  const [term, setTerm] = useState('');
  const emails = useMemo(() => q.data?.emails ?? [], [q.data]);
  const outbox = q.data?.outbox ?? [];
  const failedEmails = emails.filter((x) => x.status && x.status !== 'sent');
  const stuck = outbox.filter((x) => x.status === 'failed' || (x.status === 'pending' && Date.now() - Date.parse(x.created_at) > 30 * 60_000));
  const t = term.trim().toLowerCase();
  const found = useMemo(() => (t.length < 3 ? [] : emails.filter((x) => `${x.recipient_email ?? ''} ${x.subject ?? ''}`.toLowerCase().includes(t)).slice(0, 20)), [emails, t]);
  if (q.isLoading) return <div className="h-40 skeleton rounded-card" />;
  // The database hides rows it doesn't let you read (no error), so an empty log may mean "no access yet".
  if (!emails.length && !outbox.length) return <p className="card p-5 text-body text-fg-muted">No email or notification to show for the last 14 days. If messages were sent, IT can't read the logs yet: that needs the read rule in the dashboards migration (20261223090000).</p>;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card p-3.5"><p className="text-caption text-fg-muted">Emails, 14 days</p><p className="text-h2 font-semibold tabular-nums">{emails.length}</p></div>
        <div className="card p-3.5"><p className="text-caption text-fg-muted">Emails that failed</p><p className={`text-h2 font-semibold tabular-nums ${failedEmails.length ? 'text-danger' : ''}`}>{failedEmails.length}</p></div>
        <div className="card p-3.5"><p className="text-caption text-fg-muted">Notifications sent</p><p className="text-h2 font-semibold tabular-nums">{outbox.filter((x) => x.status === 'sent').length}</p></div>
        <div className="card p-3.5"><p className="text-caption text-fg-muted">Failed or stuck</p><p className={`text-h2 font-semibold tabular-nums ${stuck.length ? 'text-danger' : ''}`}>{stuck.length}</p></div>
      </div>
      <Box title="Did this person get it?" icon={Search}>
        <input value={term} onChange={(e) => setTerm(e.target.value)} className="input" placeholder="Their email, or words from the subject" />
        {t.length >= 3 && (found.length ? (
          <ul className="mt-2 divide-y divide-line-muted">
            {found.map((x) => <li key={x.id} className="flex flex-wrap items-center gap-2 py-1.5 text-small"><span className="w-28 text-caption text-fg-muted">{when(x.created_at)}</span><span className="flex-1 truncate">{x.subject ?? x.email_type}</span><span className="text-caption text-fg-muted">{x.recipient_email}</span><Label tone={x.status === 'sent' ? 'success' : 'danger'}>{x.status ?? '—'}</Label></li>)}
          </ul>
        ) : <p className="mt-2 text-small text-fg-muted">No email to "{term.trim()}" in the last 14 days. Login codes are not in this log.</p>)}
      </Box>
      <Box title={`Messages that didn't arrive · ${failedEmails.length + stuck.length}`} icon={MailX} padded={false}>
        {failedEmails.length + stuck.length ? (
          <div className="overflow-x-auto"><table className="w-full text-small min-w-[640px]">
            <thead><tr className="text-caption text-fg-muted text-left bg-inset">{['When', 'To', 'What', 'Status', 'Error'].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {[...failedEmails.map((x) => ({ id: x.id, at: x.created_at, to: x.recipient_email, what: x.subject ?? x.email_type, status: x.status ?? '', err: x.error_message })),
                ...stuck.map((x) => ({ id: x.id, at: x.created_at, to: x.recipient_email, what: x.subject ?? x.rule_key, status: x.status === 'pending' ? 'stuck, not sent' : `failed (${x.attempts ?? 0} tries)`, err: x.error }))]
                .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 100).map((x) => (
                <tr key={x.id} className="border-t border-line-muted"><td className="px-3 py-2 whitespace-nowrap">{when(x.at)}</td><td className="px-3 py-2">{x.to}</td><td className="px-3 py-2 max-w-[240px] truncate">{x.what}</td><td className="px-3 py-2"><Label tone="danger">{x.status}</Label></td><td className="px-3 py-2 text-caption text-fg-muted max-w-[260px] truncate" title={x.err ?? ''}>{x.err ?? ''}</td></tr>
              ))}
            </tbody>
          </table></div>
        ) : <p className="px-4 py-6 text-center text-body text-fg-muted">Every email and notification of the last 14 days went out.</p>}
      </Box>
    </div>
  );
}

type SyncRow = { key: string; last_run_at: string | null; last_ok_at: string | null; last_error: string | null; last_changed: number | null; platform_total: number | null };
type Case = { id: string; kind: string; title: string; status: string; first_seen_at: string };
type Reject = { id: string; driver_id: string; platform_driver_id: number; rejected_at: string; driver: { full_name: string } | null };

export function SyncTab() {
  const q = useQuery({
    queryKey: ['it-sync'], refetchInterval: 60_000,
    queryFn: async () => {
      const [s, c, r] = await Promise.all([
        supabase.from('platform_sync_state').select('*').order('key'),
        supabase.from('fleet_sync_cases').select('id, kind, title, status, first_seen_at').eq('status', 'open').order('first_seen_at'),
        supabase.from('app_match_rejects').select('id, driver_id, platform_driver_id, rejected_at, driver:drivers(full_name)').order('rejected_at', { ascending: false }).limit(100),
      ]);
      return { sync: (s.data as SyncRow[]) ?? [], cases: (c.data as Case[]) ?? [], rejects: (r.data as unknown as Reject[]) ?? [] };
    },
  });
  if (q.isLoading) return <div className="h-40 skeleton rounded-card" />;
  const d = q.data!;
  const late = (x: SyncRow) => !x.last_ok_at || Date.now() - Date.parse(x.last_ok_at) > 15 * 60_000;
  const kinds = [...new Set(d.cases.map((c) => c.kind))].map((k) => ({ k, n: d.cases.filter((c) => c.kind === k).length })).sort((a, b) => b.n - a.n);
  return (
    <div className="space-y-4">
      <Box title="Syncs from the Kivu Ride app" icon={RefreshCw} padded={false}>
        {d.sync.length ? (
          <ul className="divide-y divide-line-muted">
            {d.sync.map((x) => (
              <li key={x.key} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-body">
                {late(x) || x.last_error ? <CloudOff size={15} className="text-danger" /> : <RefreshCw size={15} className="text-success" />}
                <b className="capitalize">{x.key.replace(/_/g, ' ')}</b>
                <span className="text-caption text-fg-muted">last good {ago(x.last_ok_at)} · last run {ago(x.last_run_at)}{x.platform_total != null ? ` · ${x.platform_total} in the app` : ''}{x.last_changed != null ? ` · ${x.last_changed} changed` : ''}</span>
                <span className="ml-auto">{late(x) ? <Label tone="danger">Late</Label> : x.last_error ? <Label tone="attention">Error</Label> : <Label tone="success">On time</Label>}</span>
                {x.last_error && <p className="basis-full text-caption text-danger truncate" title={x.last_error}>{x.last_error}</p>}
              </li>
            ))}
          </ul>
        ) : <p className="px-4 py-6 text-center text-fg-muted">No sync has run yet.</p>}
      </Box>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Box title={`Kivu Daily and the app differ · ${d.cases.length} open`} icon={AlertTriangle} padded={false} right={<Link to="/fleet/under-management" className="text-caption link">Under Management</Link>}>
          {d.cases.length ? (
            <>
              <p className="px-4 py-2 text-caption text-fg-muted border-b border-line-muted">{kinds.map((x) => `${x.n} ${x.k.replace(/_/g, ' ')}`).join(' · ')}</p>
              <ul className="divide-y divide-line-muted max-h-[300px] overflow-y-auto">
                {d.cases.slice(0, 40).map((c) => <li key={c.id} className="flex items-center gap-2 px-4 py-2 text-small"><span className="flex-1 truncate">{c.title}</span><span className="text-caption text-fg-muted">since {ago(c.first_seen_at)}</span></li>)}
              </ul>
            </>
          ) : <p className="px-4 py-6 text-center text-fg-muted">Kivu Daily and the app agree.</p>}
        </Box>
        <Box title={`App links refused · ${d.rejects.length}`} icon={Link2Off} padded={false}>
          {d.rejects.length ? (
            <ul className="divide-y divide-line-muted max-h-[300px] overflow-y-auto">
              {d.rejects.map((r) => <li key={r.id} className="flex items-center gap-2 px-4 py-2 text-small"><span className="flex-1 truncate">{r.driver?.full_name ?? 'A driver'}</span><span className="text-caption text-fg-muted">app account #{r.platform_driver_id} · {ago(r.rejected_at)}</span></li>)}
            </ul>
          ) : <p className="px-4 py-6 text-center text-fg-muted">No app link was refused.</p>}
        </Box>
      </div>
    </div>
  );
}
