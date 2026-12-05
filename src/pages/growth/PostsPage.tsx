import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, ChevronLeft, ChevronRight, Clapperboard, Crown, ExternalLink, Heart, Megaphone, Plus, Rocket, ThumbsUp, Trophy, Vote } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useAccess } from '../../os/access';
import { addDays, today } from '../../lib/performance';
import { Box, EmptyState, Label, PageHeader, rwf } from '../../ui/kit';
import Modal from '../../components/Modal';

// Posts by the team (MD, 6 Dec 2026). Every Call Center agent posts a video and
// a story on their day; each post is registered here, the whole team votes for
// the best one on Sunday, and the winner is boosted.

const PLATFORMS = ['Instagram', 'Facebook', 'TikTok', 'WhatsApp Status', 'X (Twitter)', 'LinkedIn'];
const FORMATS = ['Video', 'Reel', 'Story', 'Photo', 'Carousel'];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface Post {
  id: string; post_date: string; title: string | null; caption: string | null; platforms: string[]; format: string | null; status: string;
  made_by: string | null; created_by: string | null; posted_at: string | null; post_url: string | null; has_story: boolean; consent_ok: boolean;
  boosted: boolean; budget: number | null; boosted_at: string | null;
}
interface VoteRow { week_start: string; post_id: string; voter_id: string }
interface Stat { post_id: string; platform: string; captured_at: string; views: number | null; likes: number | null; comments: number | null; shares: number | null; source: string }
interface Person { id: string; full_name: string; department: { slug: string } | null }

const dow = (d: string) => (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
const mondayOf = (d: string) => addDays(d, -dow(d));
const short = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const kigaliTime = (iso: string) => new Date(Date.parse(iso) + 2 * 3600_000).toISOString().slice(11, 16);
const n = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10_000 ? 0 : 1)}k` : String(v));

/** The latest reading per platform, added up across platforms. */
function totals(stats: Stat[], postId: string) {
  const latest = new Map<string, Stat>();
  for (const s of stats.filter((x) => x.post_id === postId)) { const cur = latest.get(s.platform); if (!cur || cur.captured_at < s.captured_at) latest.set(s.platform, s); }
  const list = [...latest.values()];
  const sum = (k: 'views' | 'likes' | 'comments' | 'shares') => list.reduce((a, s) => a + (s[k] ?? 0), 0);
  return { has: list.length > 0, views: sum('views'), likes: sum('likes'), comments: sum('comments'), shares: sum('shares'), api: list.some((s) => s.source === 'api') };
}

/** Most votes wins; a tie goes to the post with more views, then the earlier one. */
function winnerOf(posts: Post[], votes: VoteRow[], stats: Stat[], week: string) {
  const inWeek = posts.filter((p) => p.status === 'posted' && p.post_date >= week && p.post_date <= addDays(week, 6));
  const count = (id: string) => votes.filter((v) => v.week_start === week && v.post_id === id).length;
  const ranked = inWeek.map((p) => ({ p, votes: count(p.id), views: totals(stats, p.id).views })).filter((x) => x.votes > 0)
    .sort((a, b) => b.votes - a.votes || b.views - a.views || a.p.post_date.localeCompare(b.p.post_date));
  return ranked[0] ?? null;
}

function usePosts() {
  return useQuery({
    queryKey: ['posts-register'], refetchInterval: 60_000,
    queryFn: async () => {
      const since = addDays(today(), -120);
      const [p, v, s, people] = await Promise.all([
        supabase.from('content_calendar').select('id, post_date, title, caption, platforms, format, status, made_by, created_by, posted_at, post_url, has_story, consent_ok, boosted, budget, boosted_at').gte('post_date', since).order('post_date', { ascending: false }),
        supabase.from('content_votes').select('week_start, post_id, voter_id').gte('week_start', addDays(since, -7)),
        supabase.from('content_post_stats').select('post_id, platform, captured_at, views, likes, comments, shares, source').order('captured_at', { ascending: false }).limit(3000),
        supabase.from('profiles').select('id, full_name, department:departments(slug)').eq('is_active', true),
      ]);
      return { posts: (p.data as Post[] | null) ?? [], votes: (v.data as VoteRow[] | null) ?? [], stats: (s.data as Stat[] | null) ?? [], people: (people.data as unknown as Person[] | null) ?? [] };
    },
  });
}

export default function PostsPage() {
  const { profile } = useAuth();
  const access = useAccess();
  const qc = useQueryClient();
  const q = usePosts();
  const t = today();
  const [week, setWeek] = useState(() => mondayOf(t));
  const [editing, setEditing] = useState<Post | 'new' | null>(null);
  const [statsFor, setStatsFor] = useState<Post | null>(null);
  const [boosting, setBoosting] = useState<Post | null>(null);
  const [err, setErr] = useState('');

  const posts = q.data?.posts ?? [], votes = q.data?.votes ?? [], stats = q.data?.stats ?? [], people = q.data?.people ?? [];
  const name = (id: string | null) => people.find((p) => p.id === id)?.full_name.trim() ?? '—';
  const first = (id: string | null) => name(id).split(' ').slice(-1)[0];
  const canManage = access.isMd || access.dept === 'social_media';
  const thisWeek = mondayOf(t);
  const isSunday = dow(t) === 6;
  const votingOpen = isSunday && week === thisWeek;
  const weekPosts = posts.filter((p) => p.post_date >= week && p.post_date <= addDays(week, 6));
  const posted = weekPosts.filter((p) => p.status === 'posted');
  const myVote = votes.find((v) => v.week_start === week && v.voter_id === profile?.id);
  const voteCount = (id: string) => votes.filter((v) => v.week_start === week && v.post_id === id).length;
  const voters = new Set(votes.filter((v) => v.week_start === week).map((v) => v.voter_id)).size;
  const winner = winnerOf(posts, votes, stats, week);
  const agents = people.filter((p) => p.department?.slug === 'call_center');
  const reload = () => qc.invalidateQueries({ queryKey: ['posts-register'] });

  const vote = async (post: Post) => {
    setErr('');
    const res = myVote
      ? await supabase.from('content_votes').update({ post_id: post.id }).eq('week_start', week).eq('voter_id', profile!.id)
      : await supabase.from('content_votes').insert({ week_start: week, post_id: post.id });
    if (res.error) setErr('Your vote did not go through. Voting is open on Sunday, for posts published that week.');
    reload();
  };

  // Past winners, newest first.
  const pastWeeks = Array.from({ length: 8 }, (_, i) => addDays(thisWeek, -7 * (i + 1)));
  const hall = pastWeeks.map((w) => ({ w, win: winnerOf(posts, votes, stats, w) })).filter((x) => x.win);

  return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader icon={Clapperboard} title="Posts and post of the week"
        subtitle="Every agent posts a video and a story on their day. Register it here; on Sunday the whole team picks the best one and we boost it."
        actions={<button className="btn-primary" onClick={() => setEditing('new')}><Plus size={14} /> Register a post</button>} />

      <div className="flex items-center gap-2">
        <button className="btn-ghost p-1.5" aria-label="Previous week" onClick={() => setWeek(addDays(week, -7))}><ChevronLeft size={16} /></button>
        <span className="text-ui font-semibold">Week of {short(week)} – {short(addDays(week, 6))}</span>
        <button className="btn-ghost p-1.5" aria-label="Next week" disabled={week >= thisWeek} onClick={() => setWeek(addDays(week, 7))}><ChevronRight size={16} /></button>
        {week !== thisWeek && <button className="text-caption link" onClick={() => setWeek(thisWeek)}>This week</button>}
        <span className="flex-1" />
        <span className="text-caption text-fg-muted">{posted.length} posted · {agents.filter((a) => posted.some((p) => p.made_by === a.id)).length}/{agents.length} agents</span>
      </div>

      {/* The week, day by day */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {DAYS.map((d, i) => {
          const date = addDays(week, i);
          const list = weekPosts.filter((p) => p.post_date === date);
          return (
            <div key={d} className={`card p-2.5 min-h-[120px] ${date === t ? 'ring-2 ring-brand/40' : ''}`}>
              <p className="text-micro font-semibold uppercase tracking-wide text-fg-subtle">{d} · {short(date)}</p>
              <div className="space-y-1.5 mt-1.5">
                {list.map((p) => (
                  <button key={p.id} onClick={() => setEditing(p)} className="w-full text-left rounded-[10px] bg-inset px-2 py-1.5 hover:bg-hover">
                    <span className="block text-small font-medium truncate">{p.title ?? 'Untitled'}</span>
                    <span className="block text-caption text-fg-muted truncate">{first(p.made_by)}{p.has_story ? ' · + story' : ''}{p.status !== 'posted' ? ` · ${p.status}` : ''}</span>
                  </button>
                ))}
                {!list.length && date <= t && <p className="text-caption text-fg-subtle">Nothing posted</p>}
              </div>
            </div>
          );
        })}
      </div>

      {/* Sunday vote */}
      <Box title={votingOpen ? 'Vote for the post of the week' : 'Post of the week'} icon={votingOpen ? Vote : Trophy}
        right={<span className="text-caption text-fg-muted">{voters} vote{voters === 1 ? '' : 's'} this week</span>} padded={false}>
        {err && <p className="px-4 pt-3 text-small text-danger">{err}</p>}
        {!votingOpen && (
          <p className="px-4 pt-3 text-small text-fg-muted">
            {week === thisWeek ? 'Voting opens on Sunday, for everyone in the company. Pick the most creative, clearest and most useful video.' : winner ? <>Winner: <b>{winner.p.title}</b> by {name(winner.p.made_by)}, {winner.votes} vote{winner.votes === 1 ? '' : 's'}.</> : 'No votes were cast that week.'}
          </p>
        )}
        {posted.length === 0 ? <EmptyState icon={Clapperboard} title="No posts this week yet" body="Each agent registers their video and story on their day." /> : (
          <ul className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 p-4">
            {posted.map((p) => {
              const s = totals(stats, p.id), c = voteCount(p.id), mine = myVote?.post_id === p.id, win = winner?.p.id === p.id && week < thisWeek;
              return (
                <li key={p.id} className={`rounded-card border p-3 flex flex-col gap-2 ${win ? 'border-attention bg-attention/5' : mine ? 'border-brand' : 'border-line'}`}>
                  <div className="flex items-start gap-2">
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center gap-1.5 text-small font-semibold">{win && <Crown size={14} className="text-attention" />}<span className="truncate">{p.title ?? 'Untitled'}</span></span>
                      <span className="block text-caption text-fg-muted">{name(p.made_by)} · {DAYS[dow(p.post_date)]} {p.posted_at ? kigaliTime(p.posted_at) : ''}</span>
                    </span>
                    {p.post_url && <a href={p.post_url} target="_blank" rel="noreferrer" className="btn-ghost p-1" aria-label="Open the post"><ExternalLink size={14} /></a>}
                  </div>
                  {p.caption && <p className="text-caption text-fg-muted line-clamp-2">{p.caption}</p>}
                  <div className="flex flex-wrap gap-1">{p.platforms.map((x) => <Label key={x}>{x}</Label>)}{p.boosted && <Label tone="success" icon={Rocket}>Boosted{p.budget ? ` · ${rwf(p.budget)}` : ''}</Label>}</div>
                  <div className="flex items-center gap-3 text-caption text-fg-muted">
                    {s.has ? <><span className="tabular-nums">{n(s.views)} views</span><span className="inline-flex items-center gap-0.5 tabular-nums"><Heart size={11} />{n(s.likes)}</span><span className="tabular-nums">{n(s.comments)} comments</span></> : <span>No numbers yet</span>}
                    <button className="link ml-auto" onClick={() => setStatsFor(p)}><BarChart3 size={12} className="inline" /> Numbers</button>
                  </div>
                  <div className="flex items-center gap-2 mt-auto">
                    <span className="text-small font-semibold tabular-nums">{c} vote{c === 1 ? '' : 's'}</span>
                    <span className="flex-1" />
                    {votingOpen && <button className={mine ? 'btn-primary' : 'btn-secondary'} onClick={() => vote(p)} disabled={mine}><ThumbsUp size={14} /> {mine ? 'Your vote' : myVote ? 'Move my vote here' : 'Vote'}</button>}
                    {win && canManage && !p.boosted && <button className="btn-primary" onClick={() => setBoosting(p)}><Rocket size={14} /> Boost it</button>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Box>

      {/* The register */}
      <Box title="Every post" icon={Megaphone} padded={false}>
        {posts.length === 0 ? <EmptyState icon={Megaphone} title="No posts registered" body="Register each video and story after it goes out: when, title, caption and the link." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-small">
              <thead><tr className="text-left text-caption text-fg-muted border-b border-line">
                <th className="px-4 py-2 font-medium">When</th><th className="px-2 py-2 font-medium">By</th><th className="px-2 py-2 font-medium">Title and caption</th><th className="px-2 py-2 font-medium">Where</th><th className="px-2 py-2 font-medium text-right">Views</th><th className="px-2 py-2 font-medium text-right">Likes</th><th className="px-4 py-2 font-medium text-right">Votes</th>
              </tr></thead>
              <tbody className="divide-y divide-line-muted">
                {posts.slice(0, 200).map((p) => {
                  const s = totals(stats, p.id), c = votes.filter((v) => v.post_id === p.id).length, won = winnerOf(posts, votes, stats, mondayOf(p.post_date))?.p.id === p.id && mondayOf(p.post_date) < thisWeek;
                  return (
                    <tr key={p.id} className="hover:bg-hover/60 cursor-pointer" onClick={() => setEditing(p)}>
                      <td className="px-4 py-2 whitespace-nowrap">{short(p.post_date)}{p.posted_at ? <span className="text-fg-muted"> · {kigaliTime(p.posted_at)}</span> : null}</td>
                      <td className="px-2 py-2 whitespace-nowrap">{first(p.made_by)}</td>
                      <td className="px-2 py-2 max-w-[380px]"><span className="flex items-center gap-1 font-medium">{won && <Crown size={12} className="text-attention" />}<span className="truncate">{p.title ?? 'Untitled'}</span>{p.status !== 'posted' && <Label>{p.status}</Label>}</span><span className="block text-caption text-fg-muted truncate">{p.caption ?? ''}</span></td>
                      <td className="px-2 py-2 text-caption text-fg-muted">{p.platforms.join(', ')}{p.has_story ? ' · story' : ''}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{s.has ? n(s.views) : '—'}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{s.has ? n(s.likes) : '—'}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{c || ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Box>

      {hall.length > 0 && (
        <Box title="Past winners" icon={Trophy} padded={false}>
          <ul className="divide-y divide-line-muted">
            {hall.map(({ w, win }) => (
              <li key={w} className="flex items-center gap-3 px-4 py-2.5 text-small">
                <Crown size={14} className="text-attention" /><span className="w-28 text-fg-muted">{short(w)}</span>
                <span className="flex-1 min-w-0 truncate"><b>{win!.p.title}</b> · {name(win!.p.made_by)}</span>
                <span className="tabular-nums text-fg-muted">{win!.votes} votes</span>
                {win!.p.boosted ? <Label tone="success" icon={Rocket}>Boosted</Label> : canManage ? <button className="btn-secondary" onClick={() => setBoosting(win!.p)}><Rocket size={14} /> Boost</button> : <Label>Not boosted</Label>}
              </li>
            ))}
          </ul>
        </Box>
      )}

      {editing && <PostForm post={editing === 'new' ? null : editing} agents={agents} people={people} canPick={canManage || access.dept === 'call_center'} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {statsFor && <StatsForm post={statsFor} onClose={() => setStatsFor(null)} onSaved={() => { setStatsFor(null); reload(); }} />}
      {boosting && <BoostForm post={boosting} onClose={() => setBoosting(null)} onSaved={() => { setBoosting(null); reload(); }} />}
    </div>
  );
}

function PostForm({ post, agents, people, canPick, onClose, onSaved }: { post: Post | null; agents: Person[]; people: Person[]; canPick: boolean; onClose: () => void; onSaved: () => void }) {
  const { profile } = useAuth();
  const t = today();
  const [f, setF] = useState(() => ({
    title: post?.title ?? '', caption: post?.caption ?? '', post_date: post?.post_date ?? t,
    time: post?.posted_at ? kigaliTime(post.posted_at) : '', platforms: post?.platforms ?? ['Instagram', 'Facebook', 'TikTok'],
    format: post?.format ?? 'Video', post_url: post?.post_url ?? '', has_story: post?.has_story ?? true, consent_ok: post?.consent_ok ?? false,
    made_by: post?.made_by ?? profile?.id ?? '', status: post?.status ?? 'posted',
  }));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const who = useMemo(() => {
    const list = agents.length ? [...agents] : [];
    if (profile && !list.some((a) => a.id === profile.id)) list.unshift(people.find((p) => p.id === profile.id) ?? { id: profile.id, full_name: profile.full_name, department: null });
    if (post?.made_by && !list.some((a) => a.id === post.made_by)) { const p = people.find((x) => x.id === post.made_by); if (p) list.push(p); }
    return list;
  }, [agents, people, profile, post]);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  const save = async () => {
    if (!f.title.trim()) { setErr('Give the post a title.'); return; }
    if (f.status === 'posted' && !f.consent_ok) { setErr('Confirm that everyone who appears agreed to be in it.'); return; }
    if (!f.platforms.length) { setErr('Pick at least one place it went out.'); return; }
    setSaving(true); setErr('');
    const row = {
      title: f.title.trim(), caption: f.caption.trim() || null, post_date: f.post_date, platforms: f.platforms, format: f.format,
      post_url: f.post_url.trim() || null, has_story: f.has_story, consent_ok: f.consent_ok, made_by: f.made_by || null, status: f.status,
      posted_at: f.status === 'posted' && f.time ? new Date(`${f.post_date}T${f.time}:00+02:00`).toISOString() : null,
    };
    const res = post ? await supabase.from('content_calendar').update(row).eq('id', post.id) : await supabase.from('content_calendar').insert({ ...row, created_by: profile?.id });
    setSaving(false);
    if (res.error) { setErr(`Could not save: ${res.error.message}`); return; }
    onSaved();
  };

  return (
    <Modal open onClose={onClose} title={post ? 'Edit post' : 'Register a post'} subtitle="When it went out, what it says and where to see it." maxWidth="max-w-lg">
      <div className="space-y-3">
        <label className="block"><span className="text-caption text-fg-muted">Title</span><input className="input mt-1" value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="Driver Jean shows how to book a ride" autoFocus /></label>
        <label className="block"><span className="text-caption text-fg-muted">Caption</span><textarea className="input mt-1 min-h-[90px]" value={f.caption} onChange={(e) => set('caption', e.target.value)} placeholder="The words that went with it" /></label>
        <div className="grid grid-cols-3 gap-2">
          <label className="block"><span className="text-caption text-fg-muted">Day</span><input type="date" className="input mt-1" value={f.post_date} max={t} onChange={(e) => set('post_date', e.target.value)} /></label>
          <label className="block"><span className="text-caption text-fg-muted">Time (Kigali)</span><input type="time" className="input mt-1" value={f.time} onChange={(e) => set('time', e.target.value)} /></label>
          <label className="block"><span className="text-caption text-fg-muted">Status</span>
            <select className="input mt-1" value={f.status} onChange={(e) => set('status', e.target.value)}><option value="posted">Posted</option><option value="scheduled">Scheduled</option><option value="drafted">Being made</option><option value="idea">Idea</option></select></label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className="text-caption text-fg-muted">Made by</span>
            <select className="input mt-1" value={f.made_by} disabled={!canPick} onChange={(e) => set('made_by', e.target.value)}>{who.map((a) => <option key={a.id} value={a.id}>{a.full_name.trim()}</option>)}</select></label>
          <label className="block"><span className="text-caption text-fg-muted">Format</span>
            <select className="input mt-1" value={f.format} onChange={(e) => set('format', e.target.value)}>{FORMATS.map((x) => <option key={x}>{x}</option>)}</select></label>
        </div>
        <div><span className="text-caption text-fg-muted">Where it went out</span>
          <div className="flex flex-wrap gap-1.5 mt-1">{PLATFORMS.map((x) => { const on = f.platforms.includes(x); return <button type="button" key={x} onClick={() => set('platforms', on ? f.platforms.filter((y) => y !== x) : [...f.platforms, x])} className={`text-caption rounded-full px-2.5 py-1 border ${on ? 'border-brand bg-brand/10 text-fg' : 'border-line text-fg-muted'}`}>{x}</button>; })}</div></div>
        <label className="block"><span className="text-caption text-fg-muted">Link to the post</span><input className="input mt-1" value={f.post_url} onChange={(e) => set('post_url', e.target.value)} placeholder="https://www.instagram.com/p/…" /></label>
        <label className="flex items-center gap-2 text-small"><input type="checkbox" checked={f.has_story} onChange={(e) => set('has_story', e.target.checked)} /> A story went out too</label>
        <label className="flex items-center gap-2 text-small"><input type="checkbox" checked={f.consent_ok} onChange={(e) => set('consent_ok', e.target.checked)} /> Everyone who appears agreed to be in it, and it shares no customer's private details</label>
        {err && <p className="text-small text-danger">{err}</p>}
        <div className="flex justify-end gap-2 pt-1"><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : post ? 'Save' : 'Register'}</button></div>
      </div>
    </Modal>
  );
}

function StatsForm({ post, onClose, onSaved }: { post: Post; onClose: () => void; onSaved: () => void }) {
  const [platform, setPlatform] = useState(post.platforms[0] ?? 'Instagram');
  const [v, setV] = useState({ views: '', likes: '', comments: '', shares: '' });
  const [err, setErr] = useState('');
  const num = (s: string) => (s.trim() === '' ? null : Math.max(0, Math.round(Number(s))));
  const save = async () => {
    const row = { post_id: post.id, platform, views: num(v.views), likes: num(v.likes), comments: num(v.comments), shares: num(v.shares), source: 'manual' };
    if ([row.views, row.likes, row.comments, row.shares].every((x) => x == null)) { setErr('Type at least one number.'); return; }
    const res = await supabase.from('content_post_stats').insert(row);
    if (res.error) { setErr(`Could not save: ${res.error.message}`); return; }
    onSaved();
  };
  return (
    <Modal open onClose={onClose} title="How the post is doing" subtitle={`${post.title ?? 'Untitled'}. Copy today's numbers from the platform; they fill in by themselves once the platforms are connected.`}>
      <div className="space-y-3">
        <label className="block"><span className="text-caption text-fg-muted">Platform</span><select className="input mt-1" value={platform} onChange={(e) => setPlatform(e.target.value)}>{(post.platforms.length ? post.platforms : PLATFORMS).map((x) => <option key={x}>{x}</option>)}</select></label>
        <div className="grid grid-cols-4 gap-2">
          {(['views', 'likes', 'comments', 'shares'] as const).map((k) => <label key={k} className="block"><span className="text-caption text-fg-muted capitalize">{k}</span><input inputMode="numeric" className="input mt-1" value={v[k]} onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value.replace(/[^\d]/g, '') }))} /></label>)}
        </div>
        {err && <p className="text-small text-danger">{err}</p>}
        <div className="flex justify-end gap-2"><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={save}>Save numbers</button></div>
      </div>
    </Modal>
  );
}

function BoostForm({ post, onClose, onSaved }: { post: Post; onClose: () => void; onSaved: () => void }) {
  const [budget, setBudget] = useState('');
  const [err, setErr] = useState('');
  const save = async () => {
    const res = await supabase.from('content_calendar').update({ boosted: true, budget: budget ? Number(budget) : null, boosted_at: new Date().toISOString() }).eq('id', post.id);
    if (res.error) { setErr(`Could not save: ${res.error.message}`); return; }
    onSaved();
  };
  return (
    <Modal open onClose={onClose} title="Boost the post of the week" subtitle={`${post.title ?? 'Untitled'}. Record it here once the boost is running on the platform.`}>
      <div className="space-y-3">
        <label className="block"><span className="text-caption text-fg-muted">Budget (RWF)</span><input inputMode="numeric" className="input mt-1" value={budget} onChange={(e) => setBudget(e.target.value.replace(/[^\d]/g, ''))} /></label>
        {err && <p className="text-small text-danger">{err}</p>}
        <div className="flex justify-end gap-2"><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={save}><Rocket size={14} /> Mark as boosted</button></div>
      </div>
    </Modal>
  );
}
