import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { kFormat } from '../lib/kigali';
import { shortName } from '../lib/rota';
import { useUnreadNews, writesMessages } from '../lib/messages';
import { useAccess } from '../os/access';
import Modal from '../components/Modal';
import CreateAnnouncementModal from '../components/CreateAnnouncementModal';
import { Decide, useAct } from '../components/messages/parts';
import { Field, Loading, NotLoaded, Save } from '../components/fleetMoney/parts';
import { SimplePage } from '../ui/simple';

interface News { id: string; title: string; body: string; created_at: string; live_at: string | null; state: 'waiting' | 'live' | 'returned'; note: string | null; author_id: string | null; author: { full_name: string } | null }
type Reads = Record<string, { read: number; not_read: string[] }>;
const day = (iso: string) => kFormat(iso, 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

/** News for everyone at Kivu Ride, and who has read it (MD, 26 Dec 2026). */
export default function AnnouncementsPage() {
  const a = useAccess();
  const writes = writesMessages(a), decides = a.isMd || a.duties.has('route_call_center');
  const { busy, error, act } = useAct();
  const [form, setForm] = useState<{ title: string; body: string } | null>(null);
  const [edit, setEdit] = useState<News | null>(null);
  const unread = useUnreadNews().data ?? [];
  const q = useQuery({
    queryKey: ['team-news', writes], refetchInterval: 60_000,
    queryFn: async () => {
      const [l, r] = await Promise.all([
        supabase.from('announcements').select('id, title, body, created_at, live_at, state, note, author_id, author:profiles!announcements_author_id_fkey(full_name)').order('created_at', { ascending: false }).limit(60),
        writes ? supabase.rpc('news_reads') : null,
      ]);
      if (l.error) throw l.error;
      return { list: l.data as unknown as News[], reads: (r?.data ?? {}) as Reads };
    },
  });
  const remove = async (id: string) => { if (window.confirm('Remove this news for everyone?')) { await supabase.from('announcements').delete().eq('id', id); await q.refetch(); } };
  return (
    <SimplePage over="News for the whole team." title={unread.length ? `${unread.length} new for you.` : 'You have read everything.'}>
      <div className="space-y-6">
        {writes && <button type="button" className="btn-primary min-h-[48px] px-5 text-[16px]" onClick={() => setForm({ title: '', body: '' })}>Write news</button>}
        {error && <p role="alert" className="text-danger">{error}</p>}
        {!q.data ? (q.error ? <NotLoaded /> : <Loading />) : q.data.list.length === 0 ? <p className="text-fg-muted">No news yet.</p> : (
          <ul className="divide-y divide-line border-y border-line">{q.data.list.map((n) => {
            const r = q.data.reads[n.id], isNew = unread.some((x) => x.id === n.id);
            return (
              <li key={n.id} className="py-6">
                <p className="text-[14px] text-fg-muted">{n.author?.full_name ? shortName(n.author.full_name) : 'Administration'}, {day(n.live_at ?? n.created_at)}{n.state === 'waiting' && '. Waits for approval'}{n.state === 'returned' && `. Sent back: ${n.note}`}</p>
                <h2 className="mt-1 text-[20px] font-semibold">{n.title}</h2>
                {n.body && <p className="mt-1 max-w-[70ch] whitespace-pre-wrap">{n.body}</p>}
                {isNew && <button type="button" className="btn-primary min-h-[44px] px-5 mt-3" disabled={!!busy} onClick={() => void act('r', 'read_news', { p_id: n.id })}>I have read it</button>}
                {n.state === 'waiting' && decides && <Decide busy={!!busy} onYes={() => void act('d', 'decide_news', { p_id: n.id, p_yes: true })} onBack={(x) => void act('d', 'decide_news', { p_id: n.id, p_yes: false, p_note: x })} />}
                {n.state === 'returned' && n.author_id === a.profile?.id && <button type="button" className="min-h-[44px] link" onClick={() => setForm({ title: n.title, body: n.body })}>Write it again</button>}
                {r && <details className="mt-2"><summary className="cursor-pointer min-h-[44px] flex items-center link">{r.read} read it, {r.not_read.length} not yet</summary><p className="text-[15px] text-fg-muted">{r.not_read.length ? `Not yet: ${r.not_read.map(shortName).join(', ')}.` : 'Everyone read it.'}</p></details>}
                {a.isMd && <div className="flex gap-5"><button type="button" className="min-h-[44px] link" onClick={() => setEdit(n)}>Change</button><button type="button" className="min-h-[44px] link" onClick={() => void remove(n.id)}>Remove</button></div>}
              </li>
            );
          })}</ul>
        )}
      </div>
      {form && (
        <Modal open onClose={() => setForm(null)} title="News for the team" subtitle="Everyone sees it on their page until they read it" maxWidth="max-w-xl">
          <form className="space-y-5 text-[16px]" onSubmit={async (e) => { e.preventDefault(); if ((await act('w', 'write_news', { p_title: form.title, p_body: form.body })).ok) setForm(null); }}>
            <Field label="Title">{(id) => <input id={id} className="input" maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />}</Field>
            <Field label="The news">{(id) => <textarea id={id} className="input w-full" rows={7} maxLength={4000} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />}</Field>
            <Save busy={!!busy} error={error} missing={form.title.trim().length < 3 ? 'Write a title' : form.body.trim().length < 5 ? 'Write the news' : undefined}>{decides ? 'Tell everyone' : 'Send for approval'}</Save>
          </form>
        </Modal>
      )}
      <CreateAnnouncementModal open={!!edit} announcement={edit as never} onClose={() => setEdit(null)} onCreated={() => { setEdit(null); void q.refetch(); }} />
    </SimplePage>
  );
}
