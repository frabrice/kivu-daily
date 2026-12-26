import { useState } from 'react';
import Modal from '../Modal';
import { Lang, LANG, LANGS, OwnerBoard, OwnerRow } from '../../lib/messages';
import { kFormat } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { shortName } from '../../lib/rota';
import { rwf } from '../../ui/kit';
import { simpleButton } from '../../ui/simple';
import { Choice, Field, Save } from '../fleetMoney/parts';
import { useAct } from './parts';

const day = (iso: string) => kFormat(iso, 'en-GB', { day: 'numeric', month: 'short' });
const noon = (d: string) => `${d}T12:00:00Z`;
export const weekText = (w: string) => `${day(noon(w))} to ${day(noon(shiftDay(w, 6)))}`;
const state = (o: OwnerRow): { text: string; tone: string } => o.sent_at ? { text: `Sent ${o.sent_how === 'email' ? 'by email' : 'on WhatsApp'}, ${day(o.sent_at)}`, tone: 'text-success' }
  : o.changed ? { text: 'Money changed, check again', tone: 'text-danger' } : o.checked_at ? { text: 'Ready to send', tone: 'text-attention font-semibold' } : { text: 'Money not checked', tone: 'text-fg-muted' };
const thisMonth = (iso: string | null) => !!iso && Date.now() - Date.parse(iso) < 31 * 86400_000;

/** Every owner hears from us each week: the money is checked, then it goes. */
export function OwnerNews({ b }: { b: OwnerBoard }) {
  const { busy, error, act } = useAct();
  const [open, setOpen] = useState<string | null>(null);
  const [done, setDone] = useState('');
  const o = b.owners.find((x) => x.id === open);
  const toCheck = b.owners.filter((x) => !x.sent_at && (!x.checked_at || x.changed));
  const mail = b.owners.filter((x) => !x.sent_at && x.checked_at && !x.changed && x.email);
  return (
    <div className="space-y-5">
      <p>News of the week {weekText(b.week)}. {b.can_check ? 'Check that the money is right. After that it can be sent.' : 'Placide checks the money first. Then you send it, on Monday.'}</p>
      <div className="flex flex-wrap gap-3">
        {b.can_send && mail.length > 0 && <button type="button" className="btn-primary min-h-[48px] px-5 text-[16px]" disabled={!!busy} onClick={async () => { if (!window.confirm(`Send the weekly news by email to ${mail.length} owner${mail.length === 1 ? '' : 's'}?`)) return; if ((await act('all', 'send_owner_news', { p_owners: mail.map((x) => x.id), p_how: 'email' })).ok) setDone(`It goes to ${mail.length} owner${mail.length === 1 ? '' : 's'} in the next minutes.`); }}>Email {mail.length} owner{mail.length === 1 ? '' : 's'}</button>}
      </div>
      {error && <p role="alert" className="text-danger">{error}</p>}{done && !error && <p role="status" className="text-success">{done}</p>}
      <ul className="divide-y divide-line border-y border-line">{b.owners.map((x) => { const t = state(x); return (
        <li key={x.id}><button type="button" onClick={() => setOpen(x.id)} className="w-full text-left grid gap-x-6 gap-y-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_210px] py-4 px-1 rounded-[8px] hover:bg-hover">
          <span className="min-w-0"><b className="block truncate">{x.name}</b><span className="text-[14px] text-fg-muted">{x.cars.map((c) => c.plate).join(', ')}</span></span>
          <span className="text-[15px]">Due {rwf(x.money.due)}, paid {rwf(x.money.paid)}{x.money.old > 0 && <span className="block text-danger">{rwf(x.money.old)} from before</span>}</span>
          <span className="text-[15px] md:text-right"><span className={t.tone}>{t.text}</span><span className={`block text-[14px] ${thisMonth(x.last_call) ? 'text-fg-muted' : 'text-attention'}`}>{x.last_call ? `Called ${day(x.last_call)}` : 'Not called yet'}</span></span>
        </button></li>); })}</ul>
      {b.can_check && toCheck.length > 0 && <p className="text-fg-muted">{toCheck.length} owner{toCheck.length === 1 ? '' : 's'} still to check. Open each one.</p>}
      {o && <OneOwner key={o.id} o={o} b={b} onClose={() => setOpen(null)} />}
    </div>
  );
}

function OneOwner({ o, b, onClose }: { o: OwnerRow; b: OwnerBoard; onClose: () => void }) {
  const { busy, error, act } = useAct();
  const [note, setNote] = useState(o.note ?? '');
  const [calling, setCalling] = useState(false);
  const ready = !!o.checked_at && !o.changed && !o.sent_at;
  const M = ({ l, v, bad }: { l: string; v: number; bad?: boolean }) => <div className="flex justify-between gap-4 py-2.5"><span className="text-fg-muted">{l}</span><b className={`tabular-nums ${bad && v > 0 ? 'text-danger' : ''}`}>{rwf(v)}</b></div>;
  if (calling) return <CallForm o={o} onClose={() => setCalling(false)} />;
  return (
    <Modal open onClose={onClose} title={o.name} subtitle={`Week ${weekText(b.week)}. ${o.lang ? LANG[o.lang] : 'Language not known yet'}`} maxWidth="max-w-xl">
      <div className="space-y-6 text-[16px]">
        <div className="divide-y divide-line border-y border-line"><M l="Due this week" v={o.money.due} /><M l="Paid" v={o.money.paid} /><M l="Still to pay from before" v={o.money.old} bad /><M l="Car costs the owner pays" v={o.money.costs} /></div>
        {b.can_check && !o.sent_at && (ready ? <p className="text-success">Checked by {shortName(o.checked_by ?? '')}.</p> : <div>
          {o.changed && <p className="mb-2 text-danger">The money changed after the last check.</p>}
          <p className="mb-3 text-fg-muted">Not right? Correct it on the page of owner payments first.</p>
          <button type="button" className="btn-primary min-h-[48px] px-5" disabled={!!busy} onClick={() => void act('c', 'check_owner_news', { p_owners: [o.id] })}>The money is right</button></div>)}
        {b.can_send && !o.sent_at && <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void act('n', 'note_owner_news', { p_owner: o.id, p_note: note }); }}>
          <Field label="Something to add?" hint="For example a repair or a new driver. No money here, and in the owner’s language.">{(id) => <textarea id={id} className="input w-full" rows={3} maxLength={600} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
          {note.trim() !== (o.note ?? '') && <button className={simpleButton} disabled={!!busy}>Add it to the message</button>}
        </form>}
        <div><p className="font-medium mb-1.5">What the owner reads</p><p className="whitespace-pre-wrap rounded-[10px] border border-line p-4 text-[15px]">{o.text}</p></div>
        {error && <p role="alert" className="text-danger">{error}</p>}
        {b.can_send && (o.sent_at ? <p className="text-success">{state(o).text}.</p> : ready ? <div className="flex flex-wrap gap-3">
          {o.email && <button type="button" className="btn-primary min-h-[48px] px-5" disabled={!!busy || note.trim() !== (o.note ?? '')} onClick={async () => { if ((await act('e', 'send_owner_news', { p_owners: [o.id], p_how: 'email' })).ok) onClose(); }}>Send by email</button>}
          {o.wa && <a className={simpleButton} href={`https://wa.me/${o.wa}?text=${encodeURIComponent(o.text)}`} target="_blank" rel="noreferrer">Open in WhatsApp</a>}
          {o.wa && <button type="button" className="btn-secondary min-h-[44px] px-4" disabled={!!busy} onClick={async () => { if ((await act('w', 'send_owner_news', { p_owners: [o.id], p_how: 'whatsapp' })).ok) onClose(); }}>I sent it on WhatsApp</button>}
        </div> : <p className="text-fg-muted">It can be sent after the money is checked.</p>)}
        <div className="border-t border-line pt-5"><div className="flex flex-wrap items-center justify-between gap-3"><p className="font-medium">Calls</p>{b.can_send && <button type="button" className={simpleButton} onClick={() => setCalling(true)}>Write down a call</button>}</div>
          {o.phone && <p className="mt-1"><a className="link" href={`tel:${o.phone.replace(/\s/g, '')}`}>{o.phone}</a></p>}
          {o.calls.length ? <ul className="mt-2 space-y-3">{o.calls.map((c) => <li key={c.at}><p className="text-[14px] text-fg-muted">{day(c.at)}, {shortName(c.by ?? '')}{c.reached ? '' : ', no answer'}</p>{c.note && <p>{c.note}</p>}</li>)}</ul> : <p className="mt-2 text-fg-muted">No call written down yet. Each owner gets one a month.</p>}
          {(o.letter !== null || o.meeting !== null) && <p className="mt-2 text-[15px] text-fg-muted">{[o.letter !== null && (o.letter ? 'Got the letter' : 'Did not get the letter'), o.meeting !== null && (o.meeting ? 'comes to the meeting' : 'does not come to the meeting')].filter(Boolean).join(', ')}.</p>}
        </div>
      </div>
    </Modal>
  );
}

type YN = '' | 'yes' | 'no';
const YES_NO: [YN, string][] = [['yes', 'Yes'], ['no', 'No']];
const bool = (x: YN) => (x === '' ? null : x === 'yes');
function CallForm({ o, onClose }: { o: OwnerRow; onClose: () => void }) {
  const { busy, error, act } = useAct();
  const [reached, setReached] = useState<YN>('');
  const [note, setNote] = useState('');
  const [lang, setLang] = useState<Lang | ''>(o.lang ?? '');
  const [email, setEmail] = useState(o.email ?? '');
  const [phone, setPhone] = useState('');
  const [letter, setLetter] = useState<YN>('');
  const [meeting, setMeeting] = useState<YN>('');
  const [leaving, setLeaving] = useState<YN>('');
  const yes = reached === 'yes';
  const missing = !reached ? 'Did they answer?' : yes && !lang ? 'Choose their language' : yes && note.trim().length < 3 ? 'Write what they said' : undefined;
  return (
    <Modal open onClose={onClose} title={`Call with ${o.name}`} subtitle={o.phone ?? undefined} maxWidth="max-w-xl">
      <form className="space-y-5 text-[16px]" onSubmit={async (e) => { e.preventDefault(); if ((await act('c', 'log_owner_call', { p: { owner: o.id, reached: yes, ...(yes ? { note, lang, email: email.trim() === (o.email ?? '') ? '' : email, phone, letter: bool(letter), meeting: bool(meeting), leaving: leaving === 'yes' } : {}) } })).ok) onClose(); }}>
        <Choice label="Did they answer?" items={YES_NO} value={reached} onChange={setReached} />
        {yes && <>
          <Field label="What did they say?">{(id) => <textarea id={id} className="input w-full" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
          <Choice label="Which language do they want?" items={LANGS.map((l) => [l, LANG[l]])} value={lang} onChange={setLang} />
          <Field label="Their email">{(id) => <input id={id} type="email" className="input" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
          <Field label="A new phone number?" hint="Placide calls the owner before it changes, because money is sent there.">{(id) => <input id={id} className="input" inputMode="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} />}</Field>
          <Choice label="Did they get our letter?" items={YES_NO} value={letter} onChange={setLetter} />
          <Choice label="Do they come to the owners’ meeting?" items={YES_NO} value={meeting} onChange={setMeeting} />
          <Choice label="Do they want to stop working with us?" items={YES_NO} value={leaving} onChange={setLeaving} />
          {leaving === 'yes' && <p className="rounded-[10px] bg-accent-muted px-4 py-3">Administration is told at once.</p>}
        </>}
        <Save busy={!!busy} error={error} missing={missing}>Save the call</Save>
      </form>
    </Modal>
  );
}
