import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Copy } from 'lucide-react';
import { AnswerForm, OneAsk, PassOn } from '../../components/messages/AskForms';
import { Decide, Tabs, useAct } from '../../components/messages/parts';
import { Loading, NotLoaded } from '../../components/fleetMoney/parts';
import { CommAsk, FROM, GoodAnswer, LANG, LANGS, Topic, TOPIC, URGENT, useMessageBoard } from '../../lib/messages';
import { ago, sortAsks, waitOf } from '../../lib/messageRules';
import { shortName } from '../../lib/rota';
import { useAccess } from '../../os/access';
import { writesMessages } from '../../lib/messages';
import { GreenPanel, PanelRow, simpleButton, SimplePage, SimpleSection, SimpleTop } from '../../ui/simple';

type Tab = 'now' | 'done' | 'answers';
const s = (n: number) => (n === 1 ? '' : 's');

/** Everyone who waits for an answer from Kivu Ride, in one list (MD, 26 Dec 2026). */
export default function MessagesPage() {
  const a = useAccess();
  const q = useMessageBoard();
  const { busy, error, act } = useAct();
  const [params, setParams] = useSearchParams();
  const [passing, setPassing] = useState(false);
  const [form, setForm] = useState<Partial<GoodAnswer> | null>(null);
  const [find, setFind] = useState('');
  const [copied, setCopied] = useState('');
  const [change, setChange] = useState<string | null>(null);
  const b = q.data;
  const t = params.get('t');
  const tab: Tab = t === 'answers' && (b?.lead || b?.agent) ? 'answers' : t === 'done' ? 'done' : 'now';
  const go = (x: Record<string, string>) => setParams(x, { replace: true });
  if (!b) return <SimplePage over="Messages" title="Who is waiting for us?">{q.error ? <NotLoaded /> : <Loading />}</SimplePage>;

  const now = Date.now(), holder = shortName(b.holder ?? '') || 'the person in charge';
  const open = sortAsks(b.asks.filter((x) => !x.answered_at), now), done = b.asks.filter((x) => x.answered_at);
  const late = open.filter((x) => waitOf(x, now) === 'late').length;
  const picked = b.asks.find((x) => x.id === params.get('m'));
  const mine = open.filter((x) => x.mine).length;
  const title = !b.lead && !b.agent ? (mine ? `${mine} question${s(mine)} for you.` : 'No question is waiting for you.') : open.length === 0 ? 'Nobody is waiting for us.' : b.lead ? `${open.length} ${open.length === 1 ? 'person waits' : 'people wait'} for an answer.` : `${open.length} question${s(open.length)} still open.`;
  const answers = b.answers.filter((x) => !find.trim() || `${x.question} ${TOPIC[x.topic]} ${x.rw ?? ''} ${x.en ?? ''} ${x.fr ?? ''}`.toLowerCase().includes(find.trim().toLowerCase()));
  const top = Object.entries(b.topics ?? {}).sort((x, y) => y[1] - x[1]).slice(0, 5) as [Topic, number][];
  const copy = async (key: string, text: string) => { try { await navigator.clipboard.writeText(text); setCopied(key); window.setTimeout(() => setCopied(''), 2000); } catch { /* the text is on screen */ } };

  const Row = ({ x }: { x: CommAsk }) => {
    const w = waitOf(x, now);
    return (
      <li><button type="button" onClick={() => go({ ...(tab === 'now' ? {} : { t: tab }), m: x.id })} className="w-full text-left grid gap-x-6 gap-y-1 md:grid-cols-[minmax(0,1fr)_200px] py-4 px-1 rounded-[8px] hover:bg-hover">
        <span className="min-w-0"><b>{x.name || 'No name'}</b> <span className="text-fg-muted">{FROM[x.from_kind]}, {TOPIC[x.topic].toLowerCase()}</span><span className="block truncate">{x.question}</span></span>
        <span className="text-[15px] md:text-right">{x.answered_at ? <span className="text-fg-muted">Answered {ago(x.answered_at, now)} ago</span>
          : x.urgent ? <b className="text-danger">{URGENT[x.urgent]}</b>
          : x.mine ? <b>Needs your answer</b>
          : w === 'dept' ? <span className="text-fg-muted">With {shortName(x.with_name ?? '')}</span>
          : x.with_replied_at ? <b>{shortName(x.with_name ?? '')} answered</b>
          : <span className={w === 'late' ? 'text-danger font-semibold' : w === 'soon' ? 'text-attention font-semibold' : ''}>{w === 'late' ? 'Late, ' : ''}waits {ago(x.created_at, now)}</span>}</span>
      </button></li>
    );
  };

  return (
    <SimplePage over={b.lead ? 'WhatsApp, phone, email and Mr. Kivu, in one list.' : 'What you passed on, and what others ask you.'} title={title}>
      <SimpleTop>
        <div className="min-w-0 space-y-6">
          <div className="flex flex-wrap gap-3">
            {(b.agent || b.lead) && <button type="button" className="btn-primary min-h-[48px] px-5 text-[16px]" onClick={() => setPassing(true)}>{b.holds ? 'Write down a question' : `Pass to ${holder}`}</button>}
            {writesMessages(a) && <Link to="/call-center/write" className={simpleButton}>Write to drivers or owners</Link>}
          </div>
          <Tabs label="Show" value={tab} onChange={(k) => go(k === 'now' ? {} : { t: k })} items={[['now', `Waiting (${open.length})`], ['done', 'Answered'], ...(b.lead || b.agent ? [['answers', 'Good answers'] as [Tab, string]] : [])]} />
          {error && <p role="alert" className="text-danger">{error}</p>}
          {tab === 'now' && (open.length ? <ul className="divide-y divide-line border-y border-line">{open.map((x) => <Row key={x.id} x={x} />)}</ul> : <p className="py-4 text-fg-muted">Every question has its answer.</p>)}
          {tab === 'done' && (done.length ? <ul className="divide-y divide-line border-y border-line">{done.map((x) => <Row key={x.id} x={x} />)}</ul> : <p className="py-4 text-fg-muted">No answer in the last 30 days.</p>)}
          {tab === 'answers' && <div className="space-y-4">
            <div className="flex flex-wrap gap-3"><input type="search" className="input !min-h-[44px] flex-1 min-w-[200px]" placeholder="Search a question" aria-label="Search a good answer" value={find} onChange={(e) => setFind(e.target.value)} />
              {b.lead && <button type="button" className={simpleButton} onClick={() => setForm({})}>Add an answer</button>}</div>
            {answers.length === 0 && <p className="py-4 text-fg-muted">{b.answers.length ? 'No answer with these words.' : 'No good answer yet. Start with the question people ask most.'}</p>}
            <ul className="divide-y divide-line border-y border-line empty:hidden">{answers.map((x) => (
              <li key={x.id} className="py-5">
                <p className="font-semibold">{x.question}</p>
                <p className="text-[14px] text-fg-muted">{TOPIC[x.topic]}{x.state === 'waiting' ? '. Waits for Administration' : x.state === 'returned' ? `. Sent back: ${x.note}` : x.for_mr_kivu ? '. Mr. Kivu uses it too' : ''}</p>
                {LANGS.filter((l) => x[l]).map((l) => <div key={l} className="mt-3 flex gap-3 items-start"><p className="flex-1 min-w-0 whitespace-pre-wrap" lang={l}><span className="block text-[14px] text-fg-muted">{LANG[l]}</span>{x[l]}</p>
                  {x.state === 'live' && <button type="button" className="shrink-0 min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-[10px] border border-line text-[15px] hover:bg-hover" onClick={() => void copy(x.id + l, x[l]!)} aria-label={`Copy the ${LANG[l]} answer`}><Copy size={15} />{copied === x.id + l ? 'Copied' : 'Copy'}</button>}</div>)}
                {x.state === 'waiting' && b.md && <Decide busy={!!busy} onYes={() => void act('d', 'decide_good_answer', { p_id: x.id, p_yes: true })} onBack={(n) => void act('d', 'decide_good_answer', { p_id: x.id, p_yes: false, p_note: n })} />}
                {b.lead && <div className="mt-2 flex gap-5"><button type="button" className="min-h-[44px] link" onClick={() => setForm(x)}>Change</button>
                  <button type="button" className="min-h-[44px] link" disabled={!!busy} onClick={() => { if (window.confirm('Remove this answer? Agents and Mr. Kivu stop using it.')) void act('x', 'drop_good_answer', { p_id: x.id }); }}>Remove</button></div>}
              </li>))}</ul>
          </div>}
        </div>

        <div className="space-y-8">
          {b.lead ? <GreenPanel label="Late answers" value={late}>
            <div className="mt-6"><PanelRow label="Waiting" value={open.length} /><PanelRow label="With a department" value={open.filter((x) => waitOf(x, now) === 'dept').length} /><PanelRow label="Answered at once, 7 days" value={b.counts ?? 0} /></div>
          </GreenPanel> : null}
          {b.agent && <section className="rounded-[14px] border border-line p-5">
            <h2 className="font-semibold">Solved a question at once?</h2>
            <p className="mt-1 text-[15px] text-fg-muted">Press once for each one. You counted {b.counted ?? 0} today.</p>
            <div className="mt-3 flex gap-2"><button type="button" className="btn-primary min-h-[48px] flex-1" disabled={!!busy} onClick={() => void act('c', 'count_comm', { p_by: 1 })}>Solved one</button>
              {(b.counted ?? 0) > 0 && <button type="button" className="btn-secondary min-h-[48px] px-4" disabled={!!busy} onClick={() => void act('c', 'count_comm', { p_by: -1 })}>Undo</button>}</div>
          </section>}
          {b.lead && <SimpleSection title="Asked most, 30 days">
            {top.length ? <ul className="divide-y divide-line border-b border-line">{top.map(([k, n]) => <li key={k} className="py-3 flex justify-between gap-4"><span>{TOPIC[k]}</span><b className="tabular-nums">{n}</b></li>)}</ul> : <p className="py-3 text-fg-muted">Nothing counted yet.</p>}
            {b.holds ? <form className="mt-4 space-y-2" onSubmit={async (e) => { e.preventDefault(); if ((await act('m', 'save_month_change', { p_text: change ?? b.change ?? '' })).ok) setChange(null); }}>
              <label className="block"><span className="block font-medium mb-1.5">What should we change this month?</span><textarea className="input w-full" rows={3} maxLength={1000} value={change ?? b.change ?? ''} onChange={(e) => setChange(e.target.value)} /></label>
              {change !== null && change !== (b.change ?? '') && <button className={simpleButton} disabled={!!busy || change.trim().length < 5}>Save</button>}
            </form> : b.change && <p className="mt-4"><span className="block text-[14px] text-fg-muted">What {holder} would change</span>{b.change}</p>}
          </SimpleSection>}
        </div>
      </SimpleTop>
      {passing && <PassOn holder={b.holds ? 'your list' : holder} onClose={() => setPassing(false)} />}
      {picked && <OneAsk key={picked.id} ask={picked} lead={b.lead} canDanger={b.md || b.head} answers={b.answers} onClose={() => go(tab === 'now' ? {} : { t: tab })} onKeep={(x, answer) => { setForm({ topic: x.topic, question: x.question.slice(0, 300), en: answer }); go({ t: 'answers' }); }} />}
      {form && <AnswerForm key={form.id ?? 'new'} start={form} md={b.md} onClose={() => setForm(null)} />}
    </SimplePage>
  );
}
