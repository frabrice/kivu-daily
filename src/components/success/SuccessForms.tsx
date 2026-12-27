import { useState } from 'react';
import Modal from '../Modal';
import DateInput from '../DateInput';
import { Choice, Field, Save } from '../fleetMoney/parts';
import { kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { phoneText } from '../../lib/transportRules';
import { Applicant, LOSS_REASON, LossReason, LostTrip, Problem, TALK_REASON, TalkReason, TalkStep, useSuccessAct } from '../../lib/success';
import { SENDS_TO, STEP_ASK } from '../../lib/successRules';
import { dayIn, dayWord, hhmm } from '../../lib/transport';

const form = 'space-y-5 text-[16px]';
export function CallLink({ phone, name }: { phone: string | null; name: string }) {
  if (!phone) return <span className="text-fg-muted">No phone number</span>;
  const d = phone.replace(/\D/g, '').replace(/^0/, '250');
  return <a className="link whitespace-nowrap inline-flex items-center min-h-[32px]" href={`tel:+${d}`} aria-label={`Call ${name}`}>{phoneText(d)}</a>;
}
const REASONS: Record<Exclude<TalkStep, 'new' | 'rule'>, TalkReason[]> = {
  online: ['phone', 'no_app', 'few_trips', 'garage', 'sick', 'day_off', 'payment', 'accident', 'left', 'other'],
  yes: ['not_heard', 'far', 'price', 'phone', 'no_app', 'other'],
  finish: ['far', 'price', 'client', 'phone', 'garage', 'other'],
  earn: ['few_trips', 'far', 'phone', 'no_app', 'price', 'garage', 'sick', 'other'],
};

/** A call to one of our drivers: the reason, what was agreed, and the day to look again. */
export function TalkForm({ driver, step, line, mark, onClose }: { driver: { id: string; name: string; phone: string | null; plate: string }; step: TalkStep; line: string; mark?: number; onClose: (saved?: string) => void }) {
  const { busy, error, act } = useSuccessAct();
  const [reached, setReached] = useState<'reached' | 'no_answer' | ''>('');
  const [reason, setReason] = useState<TalkReason | ''>('');
  const [agreed, setAgreed] = useState('');
  const [on, setOn] = useState(shiftDay(kigaliToday(), 1));
  const plan = step !== 'new' && step !== 'rule';
  const to = plan && reason ? SENDS_TO[reason] : undefined, must = reason === 'accident' || reason === 'left';
  const [send, setSend] = useState(true);
  const missing = !reached ? 'Call first, then choose what happened.' : reached === 'no_answer' ? undefined : plan && !reason ? 'Choose the reason.' : step !== 'rule' && agreed.trim().length < 5 ? (plan ? 'Write what you agreed.' : 'Write what the driver said.') : plan && !on ? 'Choose the day.' : undefined;
  return (
    <Modal open onClose={() => onClose()} title={`Call ${driver.name}`} subtitle={`${driver.plate}. ${line}`} maxWidth="max-w-lg">
      <form className={form} onSubmit={async (e) => {
        e.preventDefault();
        if (await act('t', 'save_driver_talk', { p: { driver: driver.id, step, result: reached, reason, agreed, check_on: plan ? on : '', mark: mark ?? '', send: !!to && send } })) onClose(reached === 'no_answer' ? 'Saved. Try once more today.' : to && (send || must) ? `Saved. ${to} gets it now.` : 'Saved.');
      }}>
        <div><CallLink phone={driver.phone} name={driver.name} />
          <p className="text-fg-muted">{step === 'rule' ? 'From Sunday 10 January, half of the daily deposit (22,500 RWF) comes from trips in the app. Explain it, and ask if it is clear.' : step === 'new' ? 'What is hard? How much do they earn? Will they pay on time?' : STEP_ASK[step]}</p></div>
        <Choice label="What happened?" items={[['reached', step === 'rule' ? 'Explained, it is clear' : 'We talked'], ['no_answer', 'No answer']]} value={reached} onChange={setReached} />
        {reached === 'reached' && plan && <Choice label="The reason" items={REASONS[step].map((r) => [r, TALK_REASON[r]])} value={reason} onChange={setReason} />}
        {reached === 'reached' && step !== 'rule' && <Field label={plan ? 'What did you agree?' : 'What did the driver say?'}>{(id) => <textarea id={id} rows={3} className="input" value={agreed} onChange={(e) => setAgreed(e.target.value)} />}</Field>}
        {reached === 'reached' && to && (must ? <p className="rounded-[10px] bg-accent-muted px-4 py-3">{to} is told at once.</p>
          : <Choice label={`Does ${to} need to solve something?`} items={[['yes', `Yes, send it to ${to}`], ['no', 'No']]} value={send ? 'yes' : 'no'} onChange={(x) => setSend(x === 'yes')} />)}
        {reached === 'reached' && plan && <Field label="Look again on" hint="Kivu Daily checks by itself the morning after.">{() => <DateInput value={on} min={shiftDay(kigaliToday(), 1)} max={shiftDay(kigaliToday(), 14)} onChange={setOn} />}</Field>}
        <Save busy={!!busy} error={error} missing={missing}>Save</Save>
      </form>
    </Modal>
  );
}

/** The first call to someone who wants to drive. */
export function ApplicantForm({ x, onClose }: { x: Applicant; onClose: (saved?: string) => void }) {
  const { busy, error, act } = useSuccessAct();
  const [reached, setReached] = useState<'reached' | 'no_answer' | ''>('');
  const [verdict, setVerdict] = useState<'good' | 'no' | ''>(x.verdict ?? '');
  const [why, setWhy] = useState(x.why ?? '');
  const [start, setStart] = useState(x.can_start ?? '');
  const [wish, setWish] = useState(x.wish ?? '');
  const missing = !reached ? 'Call first, then choose what happened.' : reached === 'no_answer' ? undefined : !verdict ? 'Say good or not good.' : why.trim().length < 5 ? 'Write why.' : undefined;
  return (
    <Modal open onClose={() => onClose()} title={`Call ${x.name}`} subtitle={`${x.years != null ? `${x.years} years of driving` : 'Experience not written'}${x.district ? `, lives in ${x.district}` : ''}`} maxWidth="max-w-lg">
      <form className={form} onSubmit={async (e) => { e.preventDefault(); if (await act('a', 'save_applicant_call', { p: { id: x.id, result: reached, verdict: reached === 'reached' ? verdict : '', why, can_start: start, wish } })) onClose(reached === 'no_answer' ? 'Saved. Try once more today.' : verdict === 'good' ? 'Saved. Placide is told.' : 'Saved.'); }}>
        <div><CallLink phone={x.phone} name={x.name} /><p className="text-fg-muted">Ask about their experience, other apps, and why they want to drive with us. Do not promise a car: Placide decides.</p></div>
        <Choice label="What happened?" items={[['reached', 'We talked'], ['no_answer', 'No answer']]} value={reached} onChange={setReached} />
        {reached === 'reached' && <>
          <Choice label="Is this a good driver for us?" items={[['good', 'Good'], ['no', 'Not good']]} value={verdict} onChange={setVerdict} />
          <Field label="Why?">{(id) => <textarea id={id} rows={3} className="input" value={why} onChange={(e) => setWhy(e.target.value)} />}</Field>
          <Field label="Can start on (if known)">{() => <DateInput value={start} min={kigaliToday()} onChange={setStart} />}</Field>
          <Field label="Which car or shift do they want? (if they said it)">{(id) => <input id={id} className="input" value={wish} onChange={(e) => setWish(e.target.value)} />}</Field>
        </>}
        <Save busy={!!busy} error={error} missing={missing}>Save</Save>
      </form>
    </Modal>
  );
}

/** A trip cancelled after a yes: does the client still need a car, and why was it cancelled? */
export function LostForm({ t, onClose }: { t: LostTrip; onClose: (saved?: string) => void }) {
  const { busy, error, act } = useSuccessAct();
  const [client, setClient] = useState<'sent' | 'no' | 'no_answer' | ''>('');
  const [reason, setReason] = useState<LossReason | ''>('');
  const [note, setNote] = useState('');
  const missing = !client ? 'Call the client, then choose what they said.' : !reason ? 'Choose why it was cancelled.' : reason === 'other' && note.trim().length < 3 ? 'Write what happened.' : undefined;
  return (
    <Modal open onClose={() => onClose()} title={`Call ${t.client?.trim() || 'the client'}`} subtitle={`${t.from ?? 'No place written'} to ${t.to ?? 'no place written'}, cancelled at ${hhmm(t.at)}`} maxWidth="max-w-lg">
      <form className={form} onSubmit={async (e) => { e.preventDefault(); if (await act('l', 'save_trip_loss', { p_trip: t.id, p_reason: reason, p_client: client, p_note: note })) onClose('Saved.'); }}>
        <div className="grid gap-1"><p>Client: <CallLink phone={t.client_phone} name={t.client ?? 'the client'} /></p><p>Driver: {t.driver?.trim() ?? 'not written'}{t.plate ? `, ${t.plate}` : ''} <CallLink phone={t.driver_phone} name={t.driver ?? 'the driver'} /></p></div>
        <Choice label="Does the client still need a car?" items={[['sent', 'Yes, I sent another one'], ['no', 'No'], ['no_answer', 'No answer']]} value={client} onChange={setClient} />
        {client === 'sent' && <p className="text-fg-muted">Not sent yet? <a href="/dispatch" target="_blank" rel="noreferrer" className="link">Open Dispatch</a> first.</p>}
        <Choice label="Why was it cancelled?" items={(Object.keys(LOSS_REASON) as LossReason[]).map((r) => [r, LOSS_REASON[r]])} value={reason} onChange={setReason} />
        <Field label={reason === 'other' ? 'What happened?' : 'Note (if needed)'}>{(id) => <textarea id={id} rows={2} className="input" value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
        <Save busy={!!busy} error={error} missing={missing}>Save</Save>
      </form>
    </Modal>
  );
}

/** Placide's or Baptiste's answer to a problem of a driver. */
export function AnswerForm({ x, onClose }: { x: Problem; onClose: (saved?: string) => void }) {
  const { busy, error, act } = useSuccessAct();
  const [how, setHow] = useState<'solved' | 'date' | 'no' | ''>('');
  const [note, setNote] = useState('');
  const [until, setUntil] = useState(shiftDay(kigaliToday(), 1));
  const missing = !how ? 'Choose an answer.' : note.trim().length < 3 ? 'Write what you did, or what is needed.' : undefined;
  return (
    <Modal open onClose={() => onClose()} title={x.driver} subtitle={`${TALK_REASON[x.reason]}${x.plate ? `, ${x.plate}` : ''}`} maxWidth="max-w-lg">
      <form className={form} onSubmit={async (e) => { e.preventDefault(); if (await act('p', 'answer_driver_problem', { p_id: x.id, p_state: how, p_note: note, p_until: how === 'date' ? until : null })) onClose('Saved. The person who follows the driver is told.'); }}>
        <div><CallLink phone={x.phone} name={x.driver} />{x.note && <p>{x.note}</p>}</div>
        <Choice label="Your answer" items={[['solved', 'It is solved'], ['date', 'It will be solved on a day'], ['no', 'It is not possible']]} value={how} onChange={setHow} />
        {how === 'date' && <Field label="Which day?">{() => <DateInput value={until} min={kigaliToday()} max={shiftDay(kigaliToday(), 21)} onChange={setUntil} />}</Field>}
        <Field label={how === 'solved' ? 'What did you do?' : how === 'no' ? 'Why not?' : 'What is needed?'}>{(id) => <textarea id={id} rows={3} className="input" value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
        <Save busy={!!busy} error={error} missing={missing}>Save</Save>
      </form>
    </Modal>
  );
}

/** One problem, with who has it and until when. */
export function ProblemRow({ x, onAnswer }: { x: Problem; onAnswer?: (x: Problem) => void }) {
  const open = x.state === 'open' || x.state === 'date', late = open && Date.parse(x.due) < Date.now();
  const due = new Date(x.due).toLocaleDateString('en-CA', { timeZone: 'Africa/Kigali' });
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-1 py-4 items-center">
      <div className="min-w-0"><p><b>{x.driver}</b>{x.plate && <span className="text-fg-muted"> {x.plate}</span>}: {TALK_REASON[x.reason].toLowerCase()}</p>
        <p className="text-[15px] text-fg-muted">{x.note}{x.source === 'repeat' ? '. Opened by Kivu Daily.' : ''} {x.answer && <span className="text-fg">{x.who}: {x.answer}</span>}</p></div>
      <div className="flex flex-col items-end gap-1 text-right">
        <span className={`text-[15px] ${late ? 'text-danger font-semibold' : x.state === 'solved' ? 'text-success font-semibold' : 'text-fg-muted'}`}>{x.state === 'solved' ? 'Solved' : x.state === 'no' ? 'Not possible' : late ? 'Late' : x.state === 'date' ? dayWord(due) : `Before ${dayIn(due)} ${hhmm(x.due)}`}</span>
        {open && x.mine && onAnswer ? <button type="button" className="btn-primary min-h-[44px] px-4" onClick={() => onAnswer(x)} aria-label={`Answer about ${x.driver}`}>Answer</button> : open && <span className="text-[14px] text-fg-muted">with {x.who ?? 'nobody'}</span>}</div>
    </li>
  );
}
