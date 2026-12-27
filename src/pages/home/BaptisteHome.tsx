import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAccess } from '../../os/access';
import { kigaliHour, kigaliToday } from '../../lib/kigali';
import { ItDesk, useItAct, useItDesk } from '../../lib/itDesk';
import { partName, saveText } from '../../lib/itWalk';
import { Problem, TALK_REASON, useMyProblems } from '../../lib/success';
import { mail, mailDate, MailList, MailStatus, who } from '../../lib/mail';
import { AnswerForm } from '../../components/success/SuccessForms';
import { HillStage } from '../../components/itDesk/HillStage';
import { RequestForm } from '../../components/itDesk/RequestForm';
import { NotLoaded } from '../../components/fleetMoney/parts';
import { ago } from '../../lib/it';
import { rwf } from '../../ui/kit';
import { simpleButton, SimpleSection } from '../../ui/simple';

const list = 'divide-y divide-line border-b border-line';
const strong = 'btn-primary min-h-[44px] px-5 text-[15px]';

/** The home of the person in charge of IT (MD, 27 Dec 2026): GitHub writes the work, he only answers people. */
export default function BaptisteHome() {
  const a = useAccess(), q = useItDesk(), d = q.data, pr = useMyProblems();
  const { busy, error, act } = useItAct();
  const [request, setRequest] = useState<ItDesk['requests'][number] | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [said, setSaid] = useState('');
  const [text, setText] = useState('');
  const [first, setFirst] = useState<string | null>(null);
  const [no, setNo] = useState<{ id: string; note: string } | null>(null);
  if (!d) return q.error ? <NotLoaded /> : <div className="h-[580px] skeleton rounded-[24px]" />;
  const problems = (pr.data ?? []).filter((x) => (x.state === 'open' || x.state === 'date') && x.reason === 'phone');
  const now = problems.filter((x) => x.state === 'open' || Date.parse(x.due) < Date.now());
  const open = d.first.filter((f) => f.state === 'open'), ready = d.first.filter((f) => f.state === 'ready');
  const nobody = !d.requests.length && !d.refunds.length && !d.cases.length && !now.length;
  const say = async (kind: 'note' | 'stuck') => { if (await act('say', 'it_say', { p_kind: kind, p_body: text })) { setText(''); setSaid(kind === 'stuck' ? 'Sent. Administration don see am.' : 'I don write am.'); } };
  const move = (id: string, to: string, note?: string) => act(id, 'it_first_move', { p_id: id, p_to: to, p_note: note ?? null });

  return (
    <div data-simple-page className="mx-auto max-w-[1240px] pb-12 text-[16px] leading-normal">
      <HillStage desk={d} problems={now.length} today={kigaliToday()} hour={kigaliHour(Date.now())} />
      {error && <p role="alert" className="mt-6 text-danger font-medium">{error}</p>}
      {said && <p role="status" className="mt-6 text-success font-medium">{said}</p>}

      <div className="mt-10 md:mt-14 grid grid-cols-1 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] gap-12 lg:gap-16 items-start md:px-3">
        <div className="grid gap-12">
          <SimpleSection title="Who dey wait for you">
            {nobody ? <p className="py-4 text-fg-muted">Nobody. When a driver, a client or a colleague needs you, it shows here.</p> : (
              <ul className={list}>
                {d.cases.map((c) => <Wait key={c.id} title={c.what || c.name || c.ref} note={`${c.ref}, from the Call Center, ${ago(c.at)}`} hot={c.urgent}><Link to={`/me/cases?ticket=${c.id}`} className={simpleButton}>Open</Link></Wait>)}
                {now.map((x) => <Wait key={x.id} title={`${x.driver} cannot work: ${TALK_REASON[x.reason].toLowerCase()}`} note={[x.note, ago(x.at)].filter(Boolean).join(', ')} hot={Date.parse(x.due) < Date.now()}><button type="button" className={simpleButton} onClick={() => { setSaid(''); setProblem(x); }}>Answer</button></Wait>)}
                {d.requests.map((r) => <Wait key={r.id} title={r.title} note={`${r.who ?? 'Someone'} asked, ${ago(r.at)}`} hot={Date.now() - Date.parse(r.at) > 2 * 86400_000}><button type="button" className={simpleButton} onClick={() => { setSaid(''); setRequest(r); }}>Answer</button></Wait>)}
                {d.refunds.map((r) => <Wait key={r.id} title={r.state === 'requested' ? `Say yes or no: give ${rwf(r.amount)} back to ${r.name}` : `Send ${rwf(r.amount)} back to ${r.name}`} note={`From the Call Center, ${ago(r.at)}`}><Link to="/call-center/refunds" className={simpleButton}>Open</Link></Wait>)}
              </ul>
            )}
          </SimpleSection>

          <SimpleSection title="Do these first" right={open.length < 3 && first === null ? <button type="button" className="min-h-[44px] font-semibold text-accent-fg hover:underline underline-offset-4" onClick={() => setFirst('')}>Add one</button> : undefined}>
            {first !== null && (
              <form className="flex flex-wrap gap-3 py-3" onSubmit={async (e) => { e.preventDefault(); if (await act('first', 'it_first_save', { p_title: first })) setFirst(null); }}>
                <input autoFocus aria-label="What comes first" className="input flex-1 min-w-[220px] min-h-[44px]" maxLength={120} value={first} onChange={(e) => setFirst(e.target.value)} placeholder="For example: drivers withdraw their money" />
                <button className={strong} disabled={!!busy || first.trim().length < 4}>Save</button><button type="button" className={simpleButton} onClick={() => setFirst(null)}>Cancel</button>
              </form>
            )}
            {!d.first.length && first === null ? <p className="py-4 text-fg-muted">Nothing is chosen. Three things is the most.</p> : (
              <ul className={list}>
                {open.map((f) => <Wait key={f.id} title={f.title} note={f.note ? `Not yet: ${f.note}` : undefined} hot={!!f.note}>
                  <button type="button" className={strong} disabled={!!busy} onClick={() => void move(f.id, 'ready')}>E don work</button><button type="button" className="min-h-[44px] px-2 text-fg-muted hover:underline underline-offset-4" disabled={!!busy} onClick={() => void move(f.id, 'dropped')} aria-label={`Remove ${f.title}`}>Remove</button></Wait>)}
                {ready.map((f) => <Wait key={f.id} title={f.title} note={a.isMd ? `${d.name} says it works. Is it live?` : 'Done. Administration will look at it.'}>
                  {a.isMd && (no?.id === f.id ? <form className="flex flex-wrap gap-2" onSubmit={async (e) => { e.preventDefault(); if (await move(f.id, 'open', no.note)) setNo(null); }}><input autoFocus aria-label="What does not work yet" className="input min-h-[44px]" placeholder="What does not work yet?" value={no.note} onChange={(e) => setNo({ id: f.id, note: e.target.value })} /><button className={simpleButton} disabled={!!busy}>Send</button></form>
                    : <><button type="button" className={strong} disabled={!!busy} onClick={() => void move(f.id, 'live')}>It is live</button><button type="button" className={simpleButton} onClick={() => setNo({ id: f.id, note: '' })}>Not yet</button></>)}</Wait>)}
              </ul>
            )}
          </SimpleSection>

          <SimpleSection title="Wetin you don build" right={<span className="text-fg-muted text-[14px]">From GitHub, by itself</span>}>
            {!d.latest.length ? <p className="py-4 text-fg-muted">GitHub is not connected yet. <Link to="/product/health?tab=settings" className="link">Connect it once</Link>, then you never write this by hand.</p> : <>
              {d.areas.length > 0 && <p className="pt-2 text-fg-muted">Last 7 days: {d.areas.slice(0, 5).map((x) => `${partName(x.a)} ${x.n}`).join(', ')}.</p>}
              <ul className={list}>{d.latest.map((x) => { const t = saveText(x.m); return (
                <li key={x.at + x.m} className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 py-3.5"><p className="min-w-0">{x.url ? <a href={x.url} target="_blank" rel="noreferrer" className="hover:underline underline-offset-4">{t.text}</a> : t.text}<span className="block text-[14px] text-fg-muted">{partName(t.part)}</span></p><span className="text-[14px] text-fg-muted whitespace-nowrap">{ago(x.at)}</span></li>); })}</ul>
            </>}
          </SimpleSection>
        </div>

        <div className="grid gap-12">
          {a.isMd && !d.mine ? null : (
            <section className="rounded-[20px] bg-inset p-6">
              <h2 className="text-[20px] font-semibold"><label htmlFor="it-line">Tell am for one line</label></h2>
              <textarea id="it-line" rows={3} maxLength={400} className="input mt-3 w-full" value={text} onChange={(e) => { setText(e.target.value); setSaid(''); }} placeholder="Pidgin, English or Kinyarwanda. Anything GitHub cannot see." />
              <div className="mt-3 flex flex-wrap gap-3"><button type="button" className={strong} disabled={!!busy || text.trim().length < 3} onClick={() => void say('note')}>Write am down</button><button type="button" className={simpleButton} disabled={!!busy || text.trim().length < 3} onClick={() => void say('stuck')}>I need Administration</button></div>
            </section>
          )}
          {d.said.length > 0 && <SimpleSection title={a.isMd && !d.mine ? `What ${d.name} wrote` : 'Wetin you talk'}><ul className={list}>{d.said.map((x) => <Said key={x.id} x={x} md={a.isMd} />)}</ul></SimpleSection>}
          {(!a.isMd || d.mine) && <MailBox />}
          <nav aria-label="More" className="flex flex-wrap gap-x-6 gap-y-1 text-[15px]">{([['/product/live', d.live_left ? `What is live? ${d.live_left} left` : 'What is live?'], ['/product/products', 'Products'], ['/product/app-uis', 'App screens'], ['/product/issues', 'All jobs'], ['/me/tasks', 'My tasks']] as const).map(([to, l]) => <Link key={to} to={to} className="min-h-[44px] inline-flex items-center font-semibold text-accent-fg hover:underline underline-offset-4">{l}</Link>)}</nav>
        </div>
      </div>
      {request && <RequestForm r={request} onClose={(t) => { setRequest(null); if (t) setSaid(t); }} />}
      {problem && <AnswerForm x={problem} onClose={(t) => { setProblem(null); if (t) setSaid(t); }} />}
    </div>
  );
}

function Wait({ title, note, hot, children }: { title: string; note?: string; hot?: boolean; children?: React.ReactNode }) {
  return <li className="flex flex-wrap items-center gap-x-5 gap-y-3 py-[18px]"><div className="flex-1 min-w-[210px]"><p className="font-medium">{title}</p>{note && <p className={`text-[14px] ${hot ? 'text-danger font-medium' : 'text-fg-muted'}`}>{note}</p>}</div>{children && <div className="flex flex-wrap items-center gap-2">{children}</div>}</li>;
}

function Said({ x, md }: { x: ItDesk['said'][number]; md: boolean }) {
  const { busy, error, act } = useItAct();
  const [reply, setReply] = useState('');
  const waits = x.kind === 'stuck' && !x.answered_at;
  return (
    <li className="py-3.5">
      <p className={waits ? 'font-medium' : ''}>{x.kind === 'done' ? `E don work: ${x.body}` : x.body}</p>
      <p className={`text-[14px] ${waits ? 'text-attention font-medium' : 'text-fg-muted'}`}>{waits ? 'Waits for Administration' : x.reply ? <>Administration: <span className="text-fg">{x.reply}</span></> : ago(x.at)}{waits && `, ${ago(x.at)}`}</p>
      {waits && md && <form className="mt-2 flex gap-2" onSubmit={async (e) => { e.preventDefault(); await act(x.id, 'it_answer', { p_id: x.id, p_reply: reply }); }}><input aria-label="Your answer" className="input flex-1 min-h-[44px]" value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Your answer" /><button className={simpleButton} disabled={!!busy || reply.trim().length < 2}>Send</button></form>}
      {error && <p role="alert" className="text-danger">{error}</p>}
    </li>
  );
}

/** Unread mail of the person's own mailbox. Nothing is kept. */
function MailBox() {
  const q = useQuery({
    queryKey: ['it-desk-mail'], refetchInterval: 5 * 60_000, retry: false,
    queryFn: async () => {
      const s = await mail<MailStatus>('status'), box = s.accounts[0];
      if (!box) return { on: false, list: null };
      return { on: true, list: (await mail<{ list: MailList }>('open', { folder: 'INBOX', page: 1, search: '', unread: true, starred: false }, box.id)).list };
    },
  });
  const l = q.data?.list;
  return (
    <SimpleSection title="Your mail" right={<Link to="/mail" className="min-h-[44px] inline-flex items-center font-semibold text-accent-fg hover:underline underline-offset-4">Open mail</Link>}>
      {q.isLoading ? <div className="h-14 skeleton rounded-[10px]" /> : q.error ? <p className="py-3 text-fg-muted">The mail did not load. Open it to try again.</p> : !q.data?.on ? <p className="py-3 text-fg-muted">Connect your mailbox once, and new mail shows here.</p>
        : !l?.messages.length ? <p className="py-3 text-fg-muted">No new mail.</p> : (
          <ul className={list}>{l.messages.slice(0, 4).map((m) => <li key={m.uid} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-3"><p className="min-w-0"><span className="block font-medium truncate">{who(m.from[0])}</span><span className="block truncate text-fg-muted">{m.subject || 'No subject'}</span></p><span className="text-[14px] text-fg-muted">{mailDate(m.date)}</span></li>)}{l.total > 4 && <li className="py-3 text-fg-muted">and {l.total - 4} more</li>}</ul>
        )}
    </SimpleSection>
  );
}
