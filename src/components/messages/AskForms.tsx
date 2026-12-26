import { useState } from 'react';
import Modal from '../Modal';
import { CommAsk, DEPTS, FROM, FromKind, GoodAnswer, LANG, LANGS, Source, SOURCE, Topic, TOPIC, TOPICS, Urgent, URGENT } from '../../lib/messages';
import { ago, waitOf } from '../../lib/messageRules';
import { kFormat } from '../../lib/kigali';
import { useAccess } from '../../os/access';
import { useDuties } from '../../lib/callTickets';
import { shortName } from '../../lib/rota';
import { useCallCenterPeople } from '../../lib/callCenterPeople';
import { Choice, Field, Save } from '../fleetMoney/parts';
import { InThree, three, useAct } from './parts';

const when = (iso: string) => kFormat(iso, 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });

/** An agent passes on a question they cannot answer. */
export function PassOn({ holder, onClose }: { holder: string; onClose: () => void }) {
  const { busy, error, act } = useAct();
  const [f, setF] = useState({ source: 'whatsapp' as Source, from_kind: 'customer' as FromKind, name: '', phone: '', email: '', topic: '' as Topic | '', question: '', urgent: '' as Urgent | '' });
  const set = (x: Partial<typeof f>) => setF((o) => ({ ...o, ...x }));
  const missing = !f.question.trim() ? 'Write what the person asks' : !f.phone.trim() && !f.email.trim() ? 'Add a phone number or an email' : !f.topic ? 'Choose what it is about' : undefined;
  return (
    <Modal open onClose={onClose} title={`Pass to ${holder}`} subtitle="For a question you cannot answer yourself" maxWidth="max-w-xl">
      <form className="space-y-5 text-[16px]" onSubmit={async (e) => { e.preventDefault(); if ((await act('add', 'add_comm_ask', { p: f })).ok) onClose(); }}>
        <Field label="What do they ask?">{(id) => <textarea id={id} className="input w-full" rows={3} maxLength={2000} autoFocus value={f.question} onChange={(e) => set({ question: e.target.value })} />}</Field>
        <Choice label="Who is it?" items={Object.entries(FROM) as [FromKind, string][]} value={f.from_kind} onChange={(from_kind) => set({ from_kind })} />
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Name">{(id) => <input id={id} className="input" maxLength={120} value={f.name} onChange={(e) => set({ name: e.target.value })} />}</Field>
          <Field label="Phone">{(id) => <input id={id} className="input" inputMode="tel" maxLength={30} value={f.phone} onChange={(e) => set({ phone: e.target.value })} />}</Field>
        </div>
        {f.source === 'email' && <Field label="Email">{(id) => <input id={id} type="email" className="input" maxLength={200} value={f.email} onChange={(e) => set({ email: e.target.value })} />}</Field>}
        <Choice label="How did they reach us?" items={(Object.entries(SOURCE) as [Source, string][]).filter(([k]) => k !== 'mr_kivu')} value={f.source} onChange={(source) => set({ source })} />
        <Field label="What is it about?">{(id) => <select id={id} className="input" value={f.topic} onChange={(e) => set({ topic: e.target.value as Topic })}><option value="">Choose</option>{TOPICS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>}</Field>
        <Choice label="Is it urgent?" items={[['', 'No'], ...(Object.entries(URGENT) as [Urgent, string][])]} value={f.urgent} onChange={(urgent) => set({ urgent })} />
        {f.urgent && <p className="rounded-[10px] bg-accent-muted px-4 py-3">{f.urgent === 'leaving' ? 'Administration is told at once.' : 'The head of the Call Center and Administration are told at once, and one of them answers. In danger, call 112 first.'}</p>}
        <Save busy={!!busy} error={error} missing={missing}>Pass it on</Save>
      </form>
    </Modal>
  );
}

/** One question: ask a department, read its answer, write what we answered. */
export function OneAsk({ ask: a, lead, canDanger, answers, onClose, onKeep }: { ask: CommAsk; lead: boolean; canDanger: boolean; answers: GoodAnswer[]; onClose: () => void; onKeep: (a: CommAsk, answer: string) => void }) {
  const { busy, error, act } = useAct();
  const acc = useAccess();
  const duties = useDuties();
  const people = useCallCenterPeople();
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [text, setText] = useState('');
  const [reply, setReply] = useState('');
  const [asking, setAsking] = useState(false);
  const now = Date.now(), open = !a.answered_at, danger = a.urgent === 'danger' || a.urgent === 'press';
  const wait = waitOf(a, now);
  const near = answers.filter((x) => x.state === 'live' && x.topic === a.topic);
  const who = (k: string) => { const id = duties[k]?.profile_id; return id ? people.name(id) : null; };
  const wa = a.phone?.replace(/\D/g, '').replace(/^0(?=7)/, '250');
  return (
    <Modal open onClose={onClose} title={a.name || 'No name'} subtitle={`${FROM[a.from_kind]}, ${SOURCE[a.source]}. ${TOPIC[a.topic]}`} maxWidth="max-w-xl">
      <div className="space-y-5 text-[16px]">
        {a.urgent && <p className="font-semibold text-danger">{URGENT[a.urgent]}</p>}
        <p className="whitespace-pre-wrap">{a.question}</p>
        <p className="text-[15px] text-fg-muted">{a.by ? `Passed on by ${shortName(a.by)}` : 'From Mr. Kivu'}, {when(a.created_at)}.{open && wait !== 'dept' && ` Answer before ${when(a.due_at)}.`}</p>
        {(a.phone || a.email) && <div className="flex flex-wrap gap-2">
          {a.phone && <a className="btn-secondary min-h-[44px] px-4 inline-flex items-center" href={`tel:${a.phone.replace(/\s/g, '')}`}>Call {a.phone}</a>}
          {wa && wa.length >= 11 && <a className="btn-secondary min-h-[44px] px-4 inline-flex items-center" href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer">WhatsApp</a>}
          {a.email && <a className="btn-secondary min-h-[44px] px-4 inline-flex items-center" href={`mailto:${a.email}`}>{a.email}</a>}
        </div>}
        {a.with_key && <div className="rounded-[10px] border border-line p-4">
          <p className="font-medium">{a.with_replied_at ? `${shortName(a.with_name ?? '')} answered` : `Waiting for ${shortName(a.with_name ?? 'someone')}`}</p>
          {a.with_note && <p className="text-[15px] text-fg-muted">We asked: {a.with_note}</p>}
          {a.with_reply ? <p className="mt-1 whitespace-pre-wrap">{a.with_reply}</p> : a.with_at && <p className="text-[15px] text-fg-muted">Asked {ago(a.with_at, now)} ago</p>}
        </div>}

        {open && a.mine && <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if ((await act('reply', 'reply_comm_ask', { p_id: a.id, p_reply: reply })).ok) onClose(); }}>
          <Field label="Your answer" hint="It goes to the person who asked you. They write to the customer.">{(id) => <textarea id={id} className="input w-full" rows={3} value={reply} onChange={(e) => setReply(e.target.value)} />}</Field>
          <Save busy={busy === 'reply'} error={busy ? '' : error} disabled={reply.trim().length < 2}>Send my answer</Save>
        </form>}

        {open && lead && danger && !canDanger && <p className="text-fg-muted">The head of the Call Center or Administration answers this one.</p>}
        {open && lead && (!danger || canDanger) && !a.mine && <>
          {near.length > 0 && <details className="rounded-[10px] border border-line px-4 py-3"><summary className="cursor-pointer font-medium min-h-[28px]">{near.length} good answer{near.length === 1 ? '' : 's'} on this subject</summary>
            <ul className="mt-3 space-y-4">{near.map((x) => <li key={x.id}><p className="font-medium">{x.question}</p>{LANGS.filter((l) => x[l]).map((l) => <button key={l} type="button" className="mt-1 block w-full text-left text-[15px] hover:underline underline-offset-4" onClick={() => setText(x[l]!)}><span className="text-fg-muted">{LANG[l]}: </span>{x[l]}</button>)}</li>)}</ul></details>}
          {asking ? <form className="space-y-4 rounded-[10px] border border-line p-4" onSubmit={async (e) => { e.preventDefault(); if ((await act('dept', 'ask_comm_dept', { p_id: a.id, p_key: to, p_note: note })).ok) onClose(); }}>
            <Choice label="Who can answer?" items={DEPTS.filter(([k]) => who(k) && !acc.duties.has(k)).map(([k, t]) => [k, `${who(k)}: ${t}`])} value={to} onChange={setTo} />
            <Field label="What do you need to know?">{(id) => <input id={id} className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
            <Save busy={busy === 'dept'} error={error} missing={to ? undefined : 'Choose who to ask'}>Ask</Save>
          </form> : <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if ((await act('answer', 'answer_comm_ask', { p_id: a.id, p_answer: text })).ok) onClose(); }}>
            <Field label="What did you answer?" hint="Answer the person first, then write it here.">{(id) => <textarea id={id} className="input w-full" rows={4} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
            <Save busy={busy === 'answer'} error={error} disabled={text.trim().length < 2}>Answered</Save>
            {(!a.with_key || a.with_replied_at) && <button type="button" className="min-h-[44px] link" onClick={() => setAsking(true)}>I need to ask someone first</button>}
          </form>}
        </>}
        {!open && <div><p className="font-medium">{shortName(a.answered_name ?? '')} answered, {when(a.answered_at!)}</p><p className="mt-1 whitespace-pre-wrap">{a.answer}</p>
          {lead && !danger && <button type="button" className="min-h-[44px] link" onClick={() => onKeep(a, a.answer ?? '')}>Keep it as a good answer</button>}</div>}
      </div>
    </Modal>
  );
}

/** A good answer, for every agent and for Mr. Kivu. */
export function AnswerForm({ start, md, onClose }: { start: Partial<GoodAnswer>; md: boolean; onClose: () => void }) {
  const { busy, error, act } = useAct();
  const [topic, setTopic] = useState<Topic | ''>(start.topic ?? '');
  const [question, setQuestion] = useState(start.question ?? '');
  const [t, setT] = useState(three({ rw: start.rw ?? null, en: start.en ?? null, fr: start.fr ?? null }));
  const [sens, setSens] = useState(start.sensitive ?? false);
  const [mk, setMk] = useState(start.for_mr_kivu ?? true);
  const needs = !md && (sens || topic === 'money' || topic === 'fine');
  const missing = question.trim().length < 5 ? 'Write the question' : !topic ? 'Choose the subject' : !t.rw.trim() && !t.en.trim() && !t.fr.trim() ? 'Write the answer in at least one language' : undefined;
  return (
    <Modal open onClose={onClose} title={start.id ? 'Change this answer' : 'A new good answer'} subtitle="Every agent can use it, and Mr. Kivu too" maxWidth="max-w-xl">
      <form className="space-y-5 text-[16px]" onSubmit={async (e) => { e.preventDefault(); if ((await act('save', 'save_good_answer', { p: { id: start.id ?? '', topic, question, ...t, sensitive: sens, for_mr_kivu: mk } })).ok) onClose(); }}>
        <Field label="What people ask" hint="No names and no phone numbers.">{(id) => <input id={id} className="input" maxLength={300} value={question} onChange={(e) => setQuestion(e.target.value)} />}</Field>
        <Field label="Subject">{(id) => <select id={id} className="input" value={topic} onChange={(e) => setTopic(e.target.value as Topic)}><option value="">Choose</option>{TOPICS.map(([k, x]) => <option key={k} value={k}>{x}</option>)}</select>}</Field>
        <InThree value={t} onChange={setT} max={1500} />
        <label className="flex items-start gap-3 min-h-[44px]"><input type="checkbox" className="mt-1 h-5 w-5" checked={sens} onChange={(e) => setSens(e.target.checked)} /><span>It speaks about money, contracts or rules</span></label>
        <label className="flex items-start gap-3 min-h-[44px]"><input type="checkbox" className="mt-1 h-5 w-5" checked={mk} onChange={(e) => setMk(e.target.checked)} /><span>Mr. Kivu may use it with customers</span></label>
        {needs && <p className="text-fg-muted">Administration reads it first. It is used after the yes.</p>}
        <Save busy={!!busy} error={error} missing={missing}>{needs ? 'Send for approval' : 'Save'}</Save>
      </form>
    </Modal>
  );
}
