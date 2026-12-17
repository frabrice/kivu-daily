import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, Coins, MessageSquare, Search, Sparkles, ThumbsDown, ThumbsUp, Users2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { Box, fmtWhen, Label, PageHeader, StatCard, StatGrid, UnderlineTabs } from '../../ui/kit';

// Admin -> Mr. Kivu answers (17 Dec 2026): every question staff asked Mr.
// Kivu, what he answered, which lookups he used and what it cost. "To check"
// holds the answers someone marked "Not right" and the ones that failed, so
// Administration can see what is wrong or missing from the handbook.
// Only Administration reads everyone's questions (row rule on
// assistant_questions); nothing here changes anything.

type Row = {
  id: string; user_id: string; page: string | null; question: string; answer: string | null; model: string | null;
  input_tokens: number | null; output_tokens: number | null; cache_read_tokens: number | null; cache_write_tokens: number | null;
  failed: string | null; rating: -1 | 1 | null; rating_note: string | null; lookups: { name: string; input?: unknown }[] | null; created_at: string;
};
type Person = { id: string; full_name: string; role: string; department: { name: string } | null };
type Tab = 'check' | 'all' | 'good';

// Claude Opus 5.5 list prices, US$ per million tokens (cache write = 5-minute cache).
const PRICE = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 };
const costOf = (r: Row) => ((r.input_tokens ?? 0) * PRICE.input + (r.output_tokens ?? 0) * PRICE.output
  + (r.cache_read_tokens ?? 0) * PRICE.cacheRead + (r.cache_write_tokens ?? 0) * PRICE.cacheWrite) / 1e6;
const usd = (n: number) => `$${n < 10 ? n.toFixed(2) : Math.round(n).toLocaleString('en-US')}`;
const toCheck = (r: Row) => r.rating === -1 || !!r.failed;

export default function MrKivuAnswersPage() {
  const [days, setDays] = useState<7 | 30>(7);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [people, setPeople] = useState<Map<string, Person>>(new Map());
  const [tab, setTab] = useState<Tab>('check');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    setRows(null);
    const since = new Date(Date.now() - days * 86400000).toISOString();
    const [{ data }, { data: ppl }] = await Promise.all([
      supabase.from('assistant_questions')
        .select('id, user_id, page, question, answer, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, failed, rating, rating_note, lookups, created_at')
        .gte('created_at', since).order('created_at', { ascending: false }).limit(2000),
      supabase.from('profiles').select('id, full_name, role, department:departments(name)'),
    ]);
    setPeople(new Map(((ppl ?? []) as unknown as Person[]).map((p) => [p.id, p])));
    setRows((data ?? []) as Row[]);
  }, [days]);
  useEffect(() => { void load(); }, [load]);

  const all = rows ?? [];
  const who = (id: string) => people.get(id);
  const deptOf = (id: string) => { const p = who(id); return p?.role === 'managing_director' ? 'Administration' : p?.department?.name ?? 'No department'; };
  const counts = { check: all.filter(toCheck).length, all: all.length, good: all.filter((r) => r.rating === 1).length };
  const cost = all.reduce((s, r) => s + costOf(r), 0);
  const askers = new Set(all.map((r) => r.user_id)).size;
  const needle = q.trim().toLowerCase();
  const shown = all
    .filter((r) => (tab === 'check' ? toCheck(r) : tab === 'good' ? r.rating === 1 : true))
    .filter((r) => !needle || `${r.question} ${r.answer ?? ''} ${r.page ?? ''} ${who(r.user_id)?.full_name ?? ''}`.toLowerCase().includes(needle));

  // Where questions come from and which lookups he leans on.
  const tally = (keys: string[]) => {
    const m = new Map<string, number>();
    for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  };
  const pages = tally(all.map((r) => r.page || 'Unknown page'));
  const depts = tally(all.map((r) => deptOf(r.user_id)));
  const lookups = tally(all.flatMap((r) => (r.lookups ?? []).map((l) => l.name)));

  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="animate-fade-in">
      <PageHeader icon={Sparkles} title="Mr. Kivu answers"
        subtitle="What staff ask Mr. Kivu, what he answered and what it cost. Start with the answers marked “Not right” and the ones that failed: they show what is wrong or missing from his handbook."
        actions={
          <div className="flex gap-1">
            {([7, 30] as const).map((d) => (
              <button key={d} onClick={() => setDays(d)} className={d === days ? 'btn-primary text-caption' : 'btn-secondary text-caption'}>Last {d} days</button>
            ))}
          </div>
        } />

      {!rows ? (
        <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-16 skeleton rounded-card" />)}</div>
      ) : (
        <>
          <StatGrid cols={5}>
            <StatCard label="Questions" icon={MessageSquare} value={all.length} sub={`last ${days} days`} onClick={() => setTab('all')} />
            <StatCard label="People asking" icon={Users2} value={askers} sub={askers ? `${(all.length / askers).toFixed(1)} questions each` : 'nobody yet'} />
            <StatCard label="Not right" icon={ThumbsDown} value={all.filter((r) => r.rating === -1).length} sub="marked by the person who asked" tone={all.some((r) => r.rating === -1) ? 'danger' : 'success'} onClick={() => setTab('check')} />
            <StatCard label="Failed" icon={AlertTriangle} value={all.filter((r) => r.failed).length} sub="cut off, refused or an error" tone={all.some((r) => r.failed) ? 'attention' : 'success'} onClick={() => setTab('check')} />
            <StatCard label="Cost" icon={Coins} value={usd(cost)} sub={all.length ? `about ${usd(cost / all.length)} a question` : 'at Claude list prices'} />
          </StatGrid>

          <div className="grid lg:grid-cols-3 gap-3 mb-4">
            <Tally title="Asked from" rows={pages} total={all.length} mono />
            <Tally title="Asked by" rows={depts} total={all.length} />
            <Tally title="Lookups he used" rows={lookups} total={0} mono empty="No lookups yet." />
          </div>

          <UnderlineTabs<Tab> value={tab} onChange={setTab}
            tabs={[
              { key: 'check', label: 'To check', icon: ThumbsDown, count: counts.check, tone: 'danger' },
              { key: 'all', label: 'All questions', icon: MessageSquare, count: counts.all },
              { key: 'good', label: 'Helpful', icon: ThumbsUp, count: counts.good },
            ]}
            right={<label className="relative block"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" /><input value={q} onChange={(e) => setQ(e.target.value)} className="input !pl-8 !py-1.5 w-56" placeholder="Search questions, answers, people" aria-label="Search" /></label>} />

          {shown.length ? (
            <div className="card p-0 divide-y divide-line-muted">
              {shown.map((r) => {
                const p = who(r.user_id);
                const isOpen = open.has(r.id);
                const tokens = (r.input_tokens ?? 0) + (r.output_tokens ?? 0) + (r.cache_read_tokens ?? 0) + (r.cache_write_tokens ?? 0);
                return (
                  <div key={r.id} className="px-4 py-3">
                    <button onClick={() => toggle(r.id)} className="w-full text-left flex items-start gap-2" aria-expanded={isOpen}>
                      {isOpen ? <ChevronDown size={15} className="mt-0.5 text-fg-subtle shrink-0" /> : <ChevronRight size={15} className="mt-0.5 text-fg-subtle shrink-0" />}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                          {r.rating === -1 && <Label tone="danger" icon={ThumbsDown}>Not right</Label>}
                          {r.rating === 1 && <Label tone="success" icon={ThumbsUp}>Helpful</Label>}
                          {r.failed && <Label tone="attention" icon={AlertTriangle} title={r.failed}>Failed</Label>}
                          <span className="text-caption text-fg-muted">{p?.full_name ?? 'Someone who left'} · {deptOf(r.user_id)} · {fmtWhen(r.created_at)}</span>
                        </div>
                        <p className="text-body text-fg">{r.question}</p>
                        {!isOpen && r.answer && <p className="text-caption text-fg-muted truncate mt-0.5">{r.answer.replace(/\s+/g, ' ')}</p>}
                      </div>
                    </button>
                    {isOpen && (
                      <div className="ml-6 mt-2 space-y-2">
                        <div className="rounded-lg bg-inset px-3 py-2 text-body whitespace-pre-wrap break-words">{r.answer || <span className="text-fg-muted">No answer was given.</span>}</div>
                        {r.failed && <p className="text-caption text-danger">What went wrong: {r.failed}</p>}
                        {r.rating_note && <p className="text-caption">Their note: {r.rating_note}</p>}
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-fg-muted">
                          {r.page && <span>On <span className="font-mono">{r.page}</span></span>}
                          {r.lookups?.length ? <span>Looked up: {r.lookups.map((l) => l.name).join(', ')}</span> : <span>No lookups: answered from the handbook</span>}
                          {tokens > 0 && <span>{tokens.toLocaleString('en-US')} tokens · {usd(costOf(r))}</span>}
                          {r.model && <span className="font-mono">{r.model}</span>}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="card p-10 text-center text-body text-fg-muted">
              {needle ? 'No match.' : tab === 'check' ? 'Nothing to check: no answer was marked “Not right” and none failed.' : 'No questions in this period.'}
            </div>
          )}
          <p className="text-caption text-fg-subtle mt-2">
            Cost is an estimate at Claude Opus 5.5 list prices; the bill from Anthropic is the real figure. To fix a wrong answer, ask IT to add the missing rule to Mr. Kivu's handbook.
          </p>
        </>
      )}
    </div>
  );
}

function Tally({ title, rows, total, mono, empty = 'No questions yet.' }: { title: string; rows: [string, number][]; total: number; mono?: boolean; empty?: string }) {
  const max = Math.max(1, ...rows.map(([, n]) => n));
  return (
    <Box title={title}>
      {rows.length ? (
        <ul className="space-y-1.5">
          {rows.map(([k, n]) => (
            <li key={k} className="text-caption">
              <div className="flex justify-between gap-2"><span className={`truncate ${mono ? 'font-mono' : ''}`}>{k}</span><span className="text-fg-muted tabular-nums">{n}{total ? ` · ${Math.round((n / total) * 100)}%` : ''}</span></div>
              <div className="h-1 rounded-full bg-inset mt-0.5"><div className="h-1 rounded-full bg-accent" style={{ width: `${(n / max) * 100}%` }} /></div>
            </li>
          ))}
        </ul>
      ) : <p className="text-caption text-fg-muted">{empty}</p>}
    </Box>
  );
}
