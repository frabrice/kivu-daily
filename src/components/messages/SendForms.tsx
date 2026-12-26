import { useState } from 'react';
import Modal from '../Modal';
import DateInput from '../DateInput';
import { About, Audience, AUDIENCE, bySms, CommText, LANG, LANGS, WriteBoard } from '../../lib/messages';
import { blanks, fill, sendHour, smsParts } from '../../lib/messageRules';
import { kFormat, kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { rwf } from '../../ui/kit';
import { simpleButton } from '../../ui/simple';
import { Choice, Field, Money, Save } from '../fleetMoney/parts';
import { InThree, three, useAct } from './parts';

const ABOUT: [About, string][] = [['general', 'News or help'], ['rules', 'Rules or contracts'], ['money', 'Money']];

/** A ready message: written once, approved once, used many times. */
export function TextForm({ start, b, onClose }: { start?: CommText; b: WriteBoard; onClose: () => void }) {
  const { busy, error, act } = useAct();
  const [title, setTitle] = useState(start?.title ?? '');
  const [audience, setAudience] = useState<Audience | ''>(start?.audience ?? '');
  const [about, setAbout] = useState<About>(start?.about ?? 'general');
  const [t, setT] = useState(three(start));
  const sms = bySms(audience), md = about !== 'general' || audience === 'owners';
  const own = b.md || (b.head && !md);
  const missing = title.trim().length < 3 ? 'Give it a short name' : !audience ? 'Choose who gets it' : !LANGS.some((l) => t[l].trim()) ? 'Write it in at least one language' : undefined;
  return (
    <Modal open onClose={onClose} title={start ? 'Change this message' : 'A new ready message'} subtitle={sms ? 'It goes by SMS' : audience ? 'It goes by email' : undefined} maxWidth="max-w-xl">
      <form className="space-y-5 text-[16px]" onSubmit={async (e) => { e.preventDefault(); if ((await act('s', 'save_comm_text', { p: { id: start?.id ?? '', title, audience, about, ...t } })).ok) onClose(); }}>
        <Field label="Short name" hint={audience && !sms ? 'This is also the title of the email.' : undefined}>{(id) => <input id={id} className="input" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
        <Choice label="Who gets it?" items={Object.entries(AUDIENCE) as [Audience, string][]} value={audience} onChange={setAudience} />
        <Choice label="What is it about?" items={ABOUT} value={about} onChange={setAbout} />
        <InThree value={t} onChange={setT} rows={sms ? 3 : 7} max={sms ? 450 : 5000} under={sms ? (x) => { const n = smsParts(x); return `${x.length} letters, ${n} SMS for each person`; } : undefined} />
        <p className="text-[14px] text-fg-muted">For a word that changes each time, write it like this: {'{place}'}. Use the same word in every language. Kivu Daily asks for it before sending.</p>
        <Save busy={!!busy} error={error} missing={missing}>{own ? 'Save' : md ? 'Send to Administration' : 'Send for approval'}</Save>
      </form>
    </Modal>
  );
}

const nowHm = () => kFormat(Date.now(), 'en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });

/** The last look before a message goes to many people. */
export function SendForm({ text: t, b, onClose, onSent }: { text: CommText; b: WriteBoard; onClose: () => void; onSent: (words: string) => void }) {
  const { busy, error, act } = useAct();
  const today = kigaliToday();
  const [v, setV] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<'now' | 'later'>(sendHour(nowHm()) ? 'now' : 'later');
  const [day, setDay] = useState(nowHm() < '06:00' ? today : shiftDay(today, 1));
  const [time, setTime] = useState('06:30');
  const [sent, setSent] = useState('');
  const sms = bySms(t.audience), n = b.people[t.audience];
  const words = blanks(t.rw, t.en, t.fr);
  const body = t.rw ?? t.en ?? t.fr ?? '', parts = smsParts(fill(sms ? body : '', v));
  const cost = sms && b.price ? n * parts * b.price : 0;
  const off = sms && (b.price === null || b.limit === null);
  const empty = words.find((w) => !v[w]?.trim());
  const at = `${day}T${time}:00+02:00`;
  const missing = empty ? `Fill in “${empty}”` : mode === 'later' && !sendHour(time) ? 'Choose a time between 06:00 and 20:00' : mode === 'later' && Date.parse(at) < Date.now() ? 'This time has passed' : !n ? 'Nobody to send to' : undefined;
  return (
    <Modal open onClose={onClose} title={t.title} subtitle={`${AUDIENCE[t.audience]}, ${n} ${n === 1 ? 'person' : 'people'}, by ${sms ? 'SMS' : 'email'}`} maxWidth="max-w-xl">
      <form className="space-y-5 text-[16px]" onSubmit={async (e) => {
        e.preventDefault();
        const r = await act<{ people: number; skipped: number }>('send', 'send_comm_text', { p_text: t.id, p_fill: v, p_at: mode === 'now' ? null : new Date(at).toISOString() });
        if (r.ok) { onSent(`${mode === 'now' ? 'It goes out in the next 5 minutes' : 'It is planned'}, to ${r.data?.people ?? 0} ${r.data?.people === 1 ? 'person' : 'people'}.${r.data?.skipped ? ` ${r.data.skipped} already get a message that day.` : ''}`); onClose(); }
      }}>
        {words.map((w) => <Field key={w} label={w.charAt(0).toUpperCase() + w.slice(1)}>{(id) => <input id={id} className="input" maxLength={80} value={v[w] ?? ''} onChange={(e) => setV((o) => ({ ...o, [w]: e.target.value }))} />}</Field>)}
        <div className="space-y-3">{LANGS.filter((l) => t[l]).map((l) => <div key={l} className="rounded-[10px] border border-line p-4"><p className="text-[14px] text-fg-muted">{LANG[l]}{sms && l !== 'rw' && t.rw ? '. Not sent: drivers get Kinyarwanda' : ''}</p><p className="whitespace-pre-wrap" lang={l}>{fill(t[l]!, v)}</p></div>)}</div>
        {off ? <p className="rounded-[10px] bg-accent-muted px-4 py-3">SMS is off. Administration sets the price of one SMS and the limit of the month first.</p> : <>
          <Choice label="When?" items={[...(sendHour(nowHm()) ? [['now', 'Now'] as ['now', string]] : []), ['later', 'Choose a time']]} value={mode} onChange={setMode} />
          {mode === 'later' && <div className="grid grid-cols-2 gap-4"><div><p className="font-medium mb-1.5">Day</p><DateInput value={day} onChange={setDay} min={today} max={shiftDay(today, 14)} /></div>
            <Field label="Time" hint="Between 06:00 and 20:00">{(id) => <input id={id} type="time" className="input" min="06:00" max="19:59" value={time} onChange={(e) => setTime(e.target.value)} />}</Field></div>}
          {sms && <p className="text-[15px] text-fg-muted">{parts} SMS for each person, about {rwf(cost)}. {rwf(Math.max(0, b.limit! - b.spent))} left this month.</p>}
          {sms && <div className="rounded-[10px] border border-line p-4"><p>{b.tested ? 'You can test it on your own phone first.' : 'Test it on your own phone first. Then it can go to others.'}</p>
            <button type="button" className={`${simpleButton} mt-3`} disabled={!!busy} onClick={async () => { const r = await act<string>('test', 'test_comm_sms', { p_text: t.id }); if (r.ok) setSent(`On its way to your phone ending in ${r.data}. It takes up to 5 minutes.`); }}>{busy === 'test' ? 'Sending' : 'Send me a test'}</button>
            {sent && <p className="mt-2 text-success" role="status">{sent}</p>}</div>}
          <Save busy={busy === 'send'} error={error} missing={missing} disabled={sms && !b.tested}>{mode === 'now' ? `Send to ${n}` : `Plan it for ${n}`}</Save>
        </>}
      </form>
    </Modal>
  );
}

/** Price and limit of the month: only Administration. */
export function LimitForm({ b, onClose }: { b: WriteBoard; onClose: () => void }) {
  const { busy, error, act } = useAct();
  const [price, setPrice] = useState(b.price?.toString() ?? '');
  const [limit, setLimit] = useState(b.limit?.toString() ?? '');
  const p = Number(price.replace(',', '.')), many = p > 0 && limit ? Math.floor(Number(limit) / p) : 0;
  return (
    <Modal open onClose={onClose} title="SMS limit of the month" subtitle="Kivu Daily stops at this amount" maxWidth="max-w-xl">
      <form className="space-y-5 text-[16px]" onSubmit={async (e) => { e.preventDefault(); if ((await act('l', 'set_sms_limit', { p_price: p, p_limit: Number(limit) })).ok) onClose(); }}>
        <Field label="Price of one SMS, in RWF" hint="InTouch gives you this price.">{(id) => <input id={id} className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d.,]/g, ''))} />}</Field>
        <Field label="Most we spend in a month" hint={many ? `About ${many.toLocaleString('en-US')} SMS` : undefined}>{(id) => <Money id={id} value={limit} onChange={setLimit} />}</Field>
        <Save busy={!!busy} error={error} missing={!(p > 0) ? 'Write the price' : !limit ? 'Write the limit' : undefined}>Save</Save>
        {b.limit !== null && <button type="button" className="min-h-[44px] link" disabled={!!busy} onClick={async () => { if ((await act('l', 'set_sms_limit', { p_price: b.price, p_limit: null })).ok) onClose(); }}>Turn SMS off</button>}
      </form>
    </Modal>
  );
}
