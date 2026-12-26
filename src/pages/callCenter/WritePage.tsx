import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Modal from '../../components/Modal';
import { LimitForm, SendForm, TextForm } from '../../components/messages/SendForms';
import { OwnerNews } from '../../components/messages/OwnerNews';
import { Decide, Tabs, useAct } from '../../components/messages/parts';
import { Field, Loading, NotLoaded, Save } from '../../components/fleetMoney/parts';
import { AUDIENCE, bySms, CommSend, CommText, LANG, LANGS, seesOwnerNews, useOwnerNews, useWriteBoard, writesMessages } from '../../lib/messages';
import { useAccess } from '../../os/access';
import { kFormat } from '../../lib/kigali';
import { shortName } from '../../lib/rota';
import { rwf } from '../../ui/kit';
import { GreenPanel, PanelRow, simpleButton, SimplePage, SimpleTop } from '../../ui/simple';

type Tab = 'texts' | 'sent' | 'owners';
const at = (iso: string) => kFormat(iso, 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
const toWhom = (x: CommSend) => (x.audience === 'owner_news' ? 'Weekly news to owners' : x.audience === 'test' ? 'A test' : AUDIENCE[x.audience]);
const STATE: Record<Exclude<CommText['state'], 'live'>, string> = { waiting_head: 'Waits for the head of the Call Center', waiting_md: 'Waits for Administration', returned: 'Sent back' };

/** We write first: ready messages, the weekly news to car owners, and what went out (MD, 26 Dec 2026). */
export default function WritePage() {
  const a = useAccess();
  const writes = writesMessages(a), owners = seesOwnerNews(a);
  const q = useWriteBoard(writes), o = useOwnerNews(owners);
  const { busy, error, act } = useAct();
  const [params, setParams] = useSearchParams();
  const [form, setForm] = useState<CommText | 'new' | null>(null);
  const [sending, setSending] = useState<CommText | null>(null);
  const [limit, setLimit] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [done, setDone] = useState('');
  const t = params.get('t');
  const tab: Tab = owners && (t === 'owners' || !writes) ? 'owners' : t === 'sent' ? 'sent' : 'texts';
  const b = q.data, news = o.data;
  if ((writes && !b) || (tab === 'owners' && !news)) return <SimplePage over="Messages" title="We write first.">{q.error || o.error ? <NotLoaded /> : <Loading />}</SimplePage>;
  const heard = news?.owners.filter((x) => x.sent_at).length ?? 0, all = news?.owners.length ?? 0;
  const checked = news?.owners.filter((x) => x.checked_at && !x.changed).length ?? 0;
  const live = b?.texts.filter((x) => x.state === 'live') ?? [], waiting = b?.texts.filter((x) => x.state !== 'live') ?? [];
  const mine = (x: CommText) => !!b && (b.md || (b.head && x.state === 'waiting_head'));
  const TextRow = ({ x }: { x: CommText }) => (
    <li className="py-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0"><p className="font-semibold">{x.title}</p><p className="text-[14px] text-fg-muted">{AUDIENCE[x.audience]}, by {bySms(x.audience) ? 'SMS' : 'email'}. {x.state === 'live' ? (x.last ? `Last sent ${at(x.last)}` : 'Not sent yet') : `${STATE[x.state]}${x.state === 'returned' && x.note ? `: ${x.note}` : ''}`}</p></div>
        {x.state === 'live' && <button type="button" className={simpleButton} onClick={() => { setDone(''); setSending(x); }}>Send</button>}
      </div>
      <details className="mt-1"><summary className="cursor-pointer min-h-[44px] flex items-center link">Read it</summary><div className="space-y-3 pb-2">{LANGS.filter((l) => x[l]).map((l) => <p key={l} lang={l} className="whitespace-pre-wrap"><span className="block text-[14px] text-fg-muted">{LANG[l]}</span>{x[l]}</p>)}
        <div className="flex gap-5"><button type="button" className="min-h-[44px] link" onClick={() => setForm(x)}>Change</button><button type="button" className="min-h-[44px] link" disabled={!!busy} onClick={() => { if (window.confirm(`Remove “${x.title}”?`)) void act('x', 'drop_comm_text', { p_id: x.id }); }}>Remove</button></div></div></details>
      {mine(x) && x.state !== 'returned' && <><p className="whitespace-pre-wrap mt-1">{x.rw ?? x.en ?? x.fr}</p><Decide busy={!!busy} onYes={() => void act('d', 'decide_comm_text', { p_id: x.id, p_yes: true })} onBack={(n) => void act('d', 'decide_comm_text', { p_id: x.id, p_yes: false, p_note: n })} /></>}
    </li>
  );
  return (
    <SimplePage over="Messages to drivers, car owners and clients." title={tab === 'owners' ? (heard === all && all ? 'Every owner heard from us.' : `${heard} of ${all} owners heard from us.`) : 'We write first.'}>
      <SimpleTop>
        <div className="min-w-0 space-y-6">
          {writes && <Tabs label="Show" value={tab} onChange={(k) => setParams(k === 'texts' ? {} : { t: k }, { replace: true })} items={[['texts', 'Ready messages'], ...(owners ? [['owners', 'Car owners'] as [Tab, string]] : []), ['sent', 'What went out']]} />}
          {error && <p role="alert" className="text-danger">{error}</p>}{done && <p role="status" className="text-success">{done}</p>}
          {tab === 'texts' && b && <div className="space-y-6">
            <button type="button" className="btn-primary min-h-[48px] px-5 text-[16px]" onClick={() => setForm('new')}>Write a new message</button>
            {waiting.length > 0 && <div><h2 className="text-[20px] font-semibold">Waiting for a yes</h2><ul className="divide-y divide-line border-b border-line">{waiting.map((x) => <TextRow key={x.id} x={x} />)}</ul></div>}
            <div><h2 className="text-[20px] font-semibold">Ready to send</h2>{live.length ? <ul className="divide-y divide-line border-b border-line">{live.map((x) => <TextRow key={x.id} x={x} />)}</ul> : <p className="py-4 text-fg-muted">Nothing is approved yet.</p>}</div>
          </div>}
          {tab === 'owners' && news && <OwnerNews b={news} />}
          {tab === 'sent' && b && (b.sends.length ? <ul className="divide-y divide-line border-y border-line">{b.sends.map((x) => (
            <li key={x.id} className="py-4"><div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2"><div className="min-w-0"><p className="font-semibold">{x.title}</p>
              <p className="text-[14px] text-fg-muted">{toWhom(x)}, by {x.channel === 'sms' ? 'SMS' : 'email'}. {at(x.send_at)}{x.by && `, ${shortName(x.by)}`}{x.cost > 0 && x.status !== 'stopped' && `, ${rwf(x.cost)}`}</p></div>
              {x.status === 'planned' ? <button type="button" className={simpleButton} disabled={!!busy} onClick={() => { if (window.confirm('Stop this message? Nobody gets it.')) void act('stop', 'stop_comm_send', { p_id: x.id }); }}>Stop it</button>
                : <span className={`text-[15px] ${x.status === 'stopped' ? 'text-fg-muted' : x.bad ? 'text-danger' : 'text-success'}`}>{x.status === 'stopped' ? 'Stopped' : x.status === 'sending' ? `Going out, ${x.ok} of ${x.people}` : `${x.ok} of ${x.people} sent`}</span>}</div>
              {x.status === 'planned' && <p className="text-[15px]">For {x.people} {x.people === 1 ? 'person' : 'people'}</p>}
              {x.example && <p className="mt-1 text-[15px] whitespace-pre-wrap line-clamp-3">{x.example}</p>}
              {x.failed.length > 0 && <p className="mt-1 text-[15px] text-danger">Did not arrive: {x.failed.join(', ')}{x.bad > x.failed.length ? ` and ${x.bad - x.failed.length} more` : ''}</p>}</li>))}</ul> : <p className="py-4 text-fg-muted">Nothing went out yet.</p>)}
        </div>
        <div className="space-y-6">
          {tab === 'owners' ? <GreenPanel label="Weekly news sent" value={`${heard} of ${all}`}><div className="mt-6"><PanelRow label="Money checked" value={`${checked} of ${all}`} /><PanelRow label="Called this month" value={news!.owners.filter((x) => x.last_call && Date.now() - Date.parse(x.last_call) < 31 * 86400_000).length} /></div></GreenPanel>
            : b && <GreenPanel label="SMS this month" value={b.limit === null ? 'Off' : rwf(b.spent)}><div className="mt-6"><PanelRow label="Limit" value={b.limit === null ? 'Not set' : rwf(b.limit)} /><PanelRow label="Our drivers" value={b.people.drivers} /><PanelRow label="App drivers, last 30 days" value={b.people.app_drivers} /></div></GreenPanel>}
          {b?.md && tab !== 'owners' && <button type="button" className={simpleButton} onClick={() => setLimit(true)}>{b.limit === null ? 'Set the SMS limit' : 'Change the SMS limit'}</button>}
          {writes && <ul className="text-[15px] text-fg-muted space-y-2"><li>Messages go out between 06:00 and 20:00.</li><li>One general message a day for each person, and one a week for app drivers.</li><li>A sent message cannot be taken back.</li></ul>}
          {writes && <p className="flex flex-col items-start"><button type="button" className="min-h-[44px] link" onClick={() => setStopping(true)}>Someone wants no more messages</button><Link className="min-h-[44px] link inline-flex items-center" to="/docs/announcements">News to our own team</Link></p>}
        </div>
      </SimpleTop>
      {form && b && <TextForm start={form === 'new' ? undefined : form} b={b} onClose={() => setForm(null)} />}
      {sending && b && <SendForm text={sending} b={b} onClose={() => setSending(null)} onSent={setDone} />}
      {limit && b && <LimitForm b={b} onClose={() => setLimit(false)} />}
      {stopping && <StopForm onClose={() => setStopping(false)} />}
    </SimplePage>
  );
}

function StopForm({ onClose }: { onClose: () => void }) {
  const { busy, error, act } = useAct();
  const [who, setWho] = useState('');
  const [why, setWhy] = useState('');
  return (
    <Modal open onClose={onClose} title="No more messages" subtitle="General messages stop for this person" maxWidth="max-w-xl">
      <form className="space-y-5 text-[16px]" onSubmit={async (e) => { e.preventDefault(); if ((await act('s', 'stop_messages_to', { p_address: who, p_why: why })).ok) onClose(); }}>
        <Field label="Their phone or email">{(id) => <input id={id} className="input" maxLength={200} value={who} onChange={(e) => setWho(e.target.value)} />}</Field>
        <Field label="What did they say?">{(id) => <input id={id} className="input" maxLength={200} value={why} onChange={(e) => setWhy(e.target.value)} />}</Field>
        <Save busy={!!busy} error={error} disabled={who.trim().length < 6}>Stop the messages</Save>
      </form>
    </Modal>
  );
}
