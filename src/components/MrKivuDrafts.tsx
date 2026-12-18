import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Check, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { safeAppPath } from '../os/taskLinks';
import { supabase } from '../lib/supabase';
import { kigaliToday } from '../lib/kigali';
import './mrKivu.css';

// Mr. Kivu's tasks for today (MD only): every morning he reads the numbers
// and drafts tasks for the team (mr-kivu-daily). Nothing reaches anyone until
// the MD approves it here; the MD may reword or reassign a draft first.

type Draft = { id: string; user_id: string; title: string; why: string | null; priority: 'normal' | 'high'; status: 'draft' | 'approved' | 'skipped'; link_path: string | null; link_label: string | null };
type Person = { id: string; full_name: string };

export default function MrKivuDrafts() {
  const today = kigaliToday();
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const [d, p] = await Promise.all([
      supabase.from('mr_kivu_task_drafts').select('id, user_id, title, why, priority, status, link_path, link_label').eq('day', today).order('created_at'),
      supabase.from('profiles').select('id, full_name').eq('is_active', true).is('terminated_at', null).order('full_name'),
    ]);
    if (d.error) { setErr(d.error.message); return; }
    setDrafts((d.data ?? []) as Draft[]);
    setPeople((p.data ?? []) as Person[]);
  }, [today]);
  useEffect(() => { void load(); }, [load]);

  async function decide(ids: string[], approve: boolean) {
    setBusy(ids.length > 1 ? 'all' : ids[0]); setErr('');
    const { error } = await supabase.rpc('decide_mr_kivu_drafts', { p_ids: ids, p_approve: approve });
    setBusy(null);
    if (error) setErr(error.message); else void load();
  }

  async function change(d: Draft, patch: Partial<Pick<Draft, 'title' | 'user_id' | 'link_path' | 'link_label'>>) {
    setDrafts((xs) => xs?.map((x) => (x.id === d.id ? { ...x, ...patch } : x)) ?? null);
    const { error } = await supabase.from('mr_kivu_task_drafts').update(patch).eq('id', d.id);
    if (error) setErr(error.message);
  }

  async function draftNow(again: boolean) {
    setBusy('run'); setErr('');
    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/mr-kivu-daily`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY },
      body: JSON.stringify({ again }),
    }).catch(() => null);
    const body = await res?.json().catch(() => null) as { error?: string } | null;
    setBusy(null);
    if (!res?.ok) setErr(body?.error ?? 'Mr. Kivu could not draft the tasks. Try again in a minute.');
    void load();
  }

  if (!drafts) return null;
  const open = drafts.filter((d) => d.status === 'draft');
  const approved = drafts.filter((d) => d.status === 'approved').length;
  const skipped = drafts.filter((d) => d.status === 'skipped').length;
  const name = (id: string) => people.find((p) => p.id === id)?.full_name ?? 'Someone';

  return (
    <section className="relative overflow-hidden rounded-card border border-line bg-surface p-4">
      <div className="mk-aurora opacity-60" />
      <div className="relative flex flex-wrap items-center gap-3">
        <span className="mk-orb block" data-state={busy === 'run' ? 'thinking' : 'idle'} style={{ width: 34, height: 34 }} aria-hidden />
        <div className="flex-1 min-w-0">
          <h2 className="text-ui font-semibold">Mr. Kivu's tasks for today</h2>
          <p className="text-caption text-fg-muted">
            {busy === 'run' ? <span className="mk-shimmer font-medium">Reading this morning's numbers…</span>
              : drafts.length === 0 ? 'He drafts them every morning at 06:00 from the live numbers. Nothing reaches the team until you approve it.'
              : `${open.length} waiting for you${approved ? ` · ${approved} approved` : ''}${skipped ? ` · ${skipped} skipped` : ''}`}
          </p>
        </div>
        {open.length > 1 && <button className="btn-primary" disabled={!!busy} onClick={() => void decide(open.map((d) => d.id), true)}>{busy === 'all' ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Approve all {open.length}</button>}
        <button className="btn-ghost" disabled={!!busy} onClick={() => void draftNow(drafts.length > 0)} title={drafts.length ? 'Replace the drafts still waiting with fresh ones' : 'Ask him now instead of waiting for 06:00'}>
          {busy === 'run' ? <Loader2 size={14} className="animate-spin" /> : drafts.length ? <RefreshCw size={14} /> : <Sparkles size={14} />} {drafts.length ? 'Draft again' : "Draft today's tasks"}
        </button>
      </div>
      {err && <p className="relative mt-2 text-small text-danger">{err}</p>}
      {open.length > 0 && (
        <ul className="relative mt-3 space-y-2">
          {open.map((d) => (
            <li key={d.id} className="rounded-xl border border-line bg-surface/80 p-3 mk-in">
              <div className="flex flex-wrap items-start gap-2">
                <div className="flex-1 min-w-[220px]">
                  <input value={d.title} onChange={(e) => setDrafts((xs) => xs?.map((x) => (x.id === d.id ? { ...x, title: e.target.value } : x)) ?? null)}
                    onBlur={(e) => { const t = e.target.value.trim(); if (t) void change(d, { title: t }); }}
                    className="w-full bg-transparent text-body font-medium outline-none rounded px-1 -mx-1 hover:bg-hover focus:bg-hover" aria-label="Task" />
                  {d.why && <p className="text-caption text-fg-muted mt-0.5">{d.why}</p>}
                  {safeAppPath(d.link_path) && (
                    <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-caption text-fg-muted">
                      Button on the task:
                      <Link to={safeAppPath(d.link_path)!} className="inline-flex items-center gap-1 rounded-md border border-brand/40 bg-brand/5 px-2 py-0.5 font-medium text-brand-700 dark:text-brand-300 hover:bg-brand/10" title={d.link_path!}>
                        {d.link_label || 'Open the page'} <ArrowRight size={11} />
                      </Link>
                      <button className="text-fg-subtle hover:text-fg underline-offset-2 hover:underline" onClick={() => void change(d, { link_path: null, link_label: null })}>Remove</button>
                    </p>
                  )}
                </div>
                {d.priority === 'high' && <span className="text-micro font-semibold px-1.5 py-0.5 rounded bg-danger/10 text-danger">High</span>}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <select className="input !w-auto py-1 text-small" value={d.user_id} onChange={(e) => void change(d, { user_id: e.target.value })} aria-label="For">
                  {people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                  {!people.some((p) => p.id === d.user_id) && <option value={d.user_id}>{name(d.user_id)}</option>}
                </select>
                <span className="flex-1" />
                <button className="btn-ghost py-1" disabled={!!busy} onClick={() => void decide([d.id], false)}><X size={14} /> Skip</button>
                <button className="btn-primary py-1" disabled={!!busy} onClick={() => void decide([d.id], true)}>{busy === d.id ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Approve</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
