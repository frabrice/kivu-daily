import { ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Check, LogOut } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useCallCenterPeople } from '../../lib/callCenterPeople';
import { NewPerson } from '../../lib/firstDays';
import { kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { shortName } from '../../lib/rota';
import { TOUR_VERSION } from '../welcomeTour/stories';
import { PART_NAME, PartKey, PARTS, QUIZ, QuizKey } from './tourContent';
import '../mrKivu.css';

type Answers = Partial<Record<QuizKey, string>>;
const field = 'input w-full min-h-[44px]';

/**
 * A new person's first 10 minutes. Nothing else opens until it is finished;
 * closing it keeps the place. Practice stays on the screen: nothing is saved.
 */
export default function FirstDaysTour({ me, id, name, role, onSignOut }: { me: NewPerson; id: string; name: string; role: string | null; onSignOut: () => void }) {
  const qc = useQueryClient();
  const people = useCallCenterPeople();
  // The answers are not kept, so someone who comes back at the end answers again.
  const [at, setAt] = useState(() => Math.min(me.tour_step, PARTS.indexOf('quiz')));
  const [done, setDone] = useState<Set<PartKey>>(() => new Set(PARTS.slice(0, me.tour_step)));
  const [answers, setAnswers] = useState<Answers>({});
  const [again, setAgain] = useState<QuizKey[]>([]);   // wrong answers still to look at again
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const top = useRef<HTMLHeadingElement>(null);
  const part = PARTS[at];
  const first = shortName(name);
  const duty = useQuery({ queryKey: ['my-duty', id], queryFn: async () => ((await supabase.from('responsibilities').select('label, description').eq('profile_id', id).neq('key', 'route_call_center').limit(1)).data?.[0] ?? null) as { label: string; description: string | null } | null }).data;
  const head = people.headName || 'the Call Center head';

  // The two weeks begin the first time this opens.
  useEffect(() => {
    if (me.started_on) return;
    void supabase.rpc('start_first_days').then(({ error: e }) => {
      if (e) setError('The tour could not start. Check your connection and reload.');
      else void qc.invalidateQueries({ queryKey: ['my-first-days'] });
    });
  }, [me.started_on, qc]);
  useEffect(() => { top.current?.focus(); window.scrollTo(0, 0); }, [at]);

  const go = (to: number) => {
    setError(''); setAt(to);
    void supabase.rpc('save_tour_step', { p_step: to }).then(() => undefined);
  };
  const passed = () => setDone((d) => new Set(d).add(part));
  const next = () => {
    passed();
    // Looking at a part again after a wrong answer: straight back to the questions.
    if (again.length && part !== 'quiz') { const rest = again.filter((k) => QUIZ.find((q) => q.key === k)!.part !== part); setAgain(rest); go(rest.length ? PARTS.indexOf(QUIZ.find((q) => q.key === rest[0])!.part) : PARTS.indexOf('quiz')); return; }
    go(at + 1);
  };

  const check = async (roleOk: boolean) => {
    setBusy(true); setError('');
    const { data, error: e } = await supabase.rpc('finish_tour', { p_answers: answers, p_role_ok: roleOk, p_version: TOUR_VERSION });
    setBusy(false);
    const wrong = (data ?? []) as QuizKey[];
    if (wrong.length) {
      setAnswers((a) => Object.fromEntries(Object.entries(a).filter(([k]) => !wrong.includes(k as QuizKey))) as Answers);
      setDone((d) => { const n = new Set(d); wrong.forEach((k) => n.delete(QUIZ.find((q) => q.key === k)!.part)); return n; });
      setAgain(wrong);
      go(PARTS.indexOf(QUIZ.find((q) => q.key === wrong[0])!.part));
      return;
    }
    if (roleOk) { if (e) setError('It was not saved. Check your connection and try again.'); else await qc.invalidateQueries({ queryKey: ['my-first-days'] }); return; }
    // Every answer is right: the database only asks for the last confirmation now.
    if (e && !/Confirm that you read/.test(e.message)) { setError('The answers could not be checked. Try again.'); return; }
    passed(); go(at + 1);
  };

  const canGo = done.has(part) || ['welcome', 'help'].includes(part);
  return (
    <div className="fixed inset-0 z-[53] overflow-y-auto bg-canvas text-fg" data-first-days>
      <header className="sticky top-0 z-10 bg-surface border-b border-line">
        <div className="mx-auto max-w-[760px] px-5 py-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[15px]">
          <span className="mk-orb block shrink-0" data-state="idle" style={{ width: 30, height: 30 }} aria-hidden />
          <span className="font-semibold flex-1 min-w-[140px]">Your first day with Mr. Kivu</span>
          <Link to="/me/employment" className="link inline-flex items-center min-h-[44px]">My details</Link>
          <Link to="/docs/help" className="link inline-flex items-center min-h-[44px]">Help</Link>
          <button type="button" onClick={onSignOut} className="link inline-flex items-center gap-1.5 min-h-[44px]"><LogOut size={15} /> Sign out</button>
        </div>
        <div className="h-1 bg-line" role="progressbar" aria-label="Tour progress" aria-valuemin={0} aria-valuemax={PARTS.length} aria-valuenow={at}><div className="h-full bg-accent transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${(at / PARTS.length) * 100}%` }} /></div>
      </header>

      <main className="mx-auto max-w-[760px] px-5 pt-10 pb-28 text-[17px] leading-relaxed">
        <p className="text-fg-muted text-[15px]">{at + 1} of {PARTS.length}, {PART_NAME[part]}</p>
        {again.length > 0 && part !== 'quiz' && <p role="status" className="mt-3 rounded-[10px] bg-attention-muted px-4 py-3 text-[15px]">One of your answers was about this part. Read it again and do the practice once more.</p>}
        <div key={`${part}${again.length}`} className="animate-fade-in">
          {part === 'welcome' && (
            <Part innerRef={top} title={`Welcome, ${first}. I am Mr. Kivu.`}>
              <p>In about 10 minutes you will know how we work. You will try each thing yourself. Nothing you type here is saved, so mistakes are fine.</p>
              <Facts rows={[
                ['You are', duty?.label ? `Call Center agent, and ${duty.label}` : role && role !== 'Call Center head' ? `Call Center agent, ${role}` : 'Call Center agent'],
                ...(duty?.description ? [['Your extra role', duty.description] as [string, string]] : []),
                ['You answer to', `${head}, for everything you do here`],
                ['Your main work', 'Every client who calls 6023 gets an answer, and every booking gets a car'],
              ]} />
              <p>If you close this page, you come back to the same place. The rest of Kivu Daily opens when you finish.</p>
            </Part>
          )}
          {part === 'shift' && (
            <Part innerRef={top} title="Your shift starts when you press the button">
              <p>There are three shifts: 07:00 to 15:00, 15:00 to 23:00, and 23:00 to 07:00. Yours are planned every week, and you get an email when they change.</p>
              <p>Come in, sit at the computer, press <b>Start my shift</b>. More than 10 minutes after the hour counts as late. {head} is told after 10 minutes, Administration after 30.</p>
              <Practice title="Try it: it is 06:57 and you have just sat down at Computer 2" onDone={passed} done={done.has('shift')}>{(finish) => <PracticeShift finish={finish} />}</Practice>
            </Part>
          )}
          {part === 'call' && (
            <Part innerRef={top} title="A call that is not saved did not happen">
              <p>Save every call before you take the next one, even a short one you solved at once. That is how the next agent knows the client, and how your work is seen.</p>
              <Practice title="Try it: save this call" onDone={passed} done={done.has('call')}>{(finish) => <PracticeCall finish={finish} />}</Practice>
            </Part>
          )}
          {part === 'handover' && (
            <Part innerRef={top} title="Hand over so nobody has to ask twice">
              <p>When you end your shift, you write a short report and a handover. The next agent reads it before their first call. A good handover says who waits, for what, and the next step.</p>
              <Practice title="Try it: what must the next agent know?" onDone={passed} done={done.has('handover')}>{(finish) => <PracticeHandover finish={finish} />}</Practice>
            </Part>
          )}
          {part === 'score' && (
            <Part innerRef={top} title="Your work gives you a score out of 100">
              <p>Kivu Daily counts it every week from the work itself. Nobody can change it by hand. 80 or more is good.</p>
              <Facts rows={[['Shifts started on time', '25 points'], ['Calls saved', '25 points'], ['Tasks finished', '25 points'], ['Promises kept on time', '25 points']]} />
              <p>In your first two weeks you see your score, but it does not count yet.</p>
              <Practice title="Try it: which agent gets the better score?" onDone={passed} done={done.has('score')}>{(finish) => <PracticeChoice finish={finish} name="score" right="b" options={{ a: 'Took 40 calls and saved 12 of them', b: 'Took 25 calls and saved all 25' }}
                yes="Yes. We count saved calls against calls taken, so 25 of 25 beats 12 of 40." no="Look again. The first agent took more calls, but 28 of them were never saved." />}</Practice>
            </Part>
          )}
          {part === 'meeting' && (
            <Part innerRef={top} title="You bring the explanations">
              <p>Once a week you meet Administration and {head} for 15 to 30 minutes. The numbers are already in the form. You explain each one below the goal, then you promise one to three things.</p>
              <p>Each promise becomes a task with a date. Once a month you also have a private talk with Administration. {head} cannot read that one.</p>
              <Practice title="Try it: fill in a small form" onDone={passed} done={done.has('meeting')}>{(finish) => <PracticeMeeting finish={finish} />}</Practice>
            </Part>
          )}
          {part === 'never' && (
            <Part innerRef={top} title="You never talk to drivers about what they owe">
              <p>You talk to drivers about trips, the app, and the 10% commission on trips. Placide handles deposits, debts, unpaid fines and cars, and nobody else.</p>
              <p>An accident, or a driver who cannot be found: call Placide at once, and flag the driver in <b>Driver follow-up</b>.</p>
              <Practice title={'Try it: a driver calls. "I only have 20,000 today. Can I bring the rest on Friday?"'} onDone={passed} done={done.has('never')}>{(finish) => <PracticeChoice finish={finish} name="never" right="c" options={{ a: '"Yes, Friday is fine."', b: '"No. You must pay today or lose the car."', c: '"Placide decides that. I am telling Placide now, and Placide will call you."' }}
                yes="Exactly. You are kind, you promise nothing, and the right person decides." no="That answer makes a promise or a threat about money. Which one passes it to the right person?" />}</Practice>
            </Part>
          )}
          {part === 'help' && (
            <Part innerRef={top} title="You are never alone with a problem">
              <Facts rows={[
                ['How do I do this?', 'Ask me. I am the glowing circle at the bottom of every page, in English, French or Kinyarwanda'],
                ['What do I say to a client?', 'Open the Script Book, or ask me'],
                ['An angry client, or a problem with work', `${head}`],
                ['A driver’s money, or a car', 'Placide'],
                ['Something only Administration can solve', 'Write it on your home, under “What I need from Administration”'],
              ]} />
            </Part>
          )}
          {part === 'quiz' && (
            <Part innerRef={top} title="Five short questions">
              <p>If one is wrong, we look at that part again together.</p>
              {QUIZ.map((q, i) => (
                <fieldset key={q.key} className="mt-7"><legend className="font-semibold">{i + 1}. {q.ask}</legend>
                  <div className="mt-2 space-y-2">{(Object.entries(q.options) as [string, string][]).map(([k, text]) => <Option key={k} name={q.key} checked={answers[q.key] === k} onPick={() => setAnswers((a) => ({ ...a, [q.key]: k }))}>{text}</Option>)}</div>
                </fieldset>
              ))}
            </Part>
          )}
          {part === 'role' && (
            <Part innerRef={top} title={`Well done, ${first}. You are ready to start.`}>
              <p>Your next two weeks are in your tasks. Kivu Daily ticks each one when it sees the work done:</p>
              <Facts rows={[
                ['Today', 'Fill in and send your details'],
                ['By day 3', 'Start a shift on time, save every call, write a handover'],
                ['By day 7', 'Your first meeting, and your first promise kept'],
                ['Week two', 'One whole shift done right, and a look at your score'],
                ['Day 14', 'A private talk with Administration about how it went'],
              ]} />
              <p>If a step is late, you get a reminder. After two days {head} knows, and after three days Administration.</p>
              <label className="mt-6 flex items-start gap-3 rounded-[12px] border border-line p-4 cursor-pointer"><input type="checkbox" className="mt-1.5 w-5 h-5" checked={ok} onChange={(e) => setOk(e.target.checked)} /><span>I read my role. I know I answer to {head}, and I know what is expected of me.</span></label>
            </Part>
          )}
        </div>
        {error && <p role="alert" className="mt-5 text-danger">{error}</p>}
      </main>

      <footer className="fixed bottom-0 inset-x-0 bg-surface border-t border-line">
        <div className="mx-auto max-w-[760px] px-5 py-3 pr-24 flex items-center gap-3">
          {at > 0 && !again.length && <button type="button" className="btn-secondary min-h-[44px] px-4 text-[15px]" onClick={() => go(at - 1)}><ArrowLeft size={16} /> Back</button>}
          {part === 'quiz' ? <button type="button" className="btn-primary min-h-[44px] px-5 text-[15px] disabled:opacity-50" disabled={busy || Object.keys(answers).length < QUIZ.length} onClick={() => void check(false)}>{busy ? 'Checking' : 'Check my answers'}</button>
            : part === 'role' ? <button type="button" className="btn-primary min-h-[44px] px-5 text-[15px] disabled:opacity-50" disabled={busy || !ok} onClick={() => (Object.keys(answers).length < QUIZ.length ? go(PARTS.indexOf('quiz')) : void check(true))}>{busy ? 'Opening' : 'Open Kivu Daily'}</button>
            : <button type="button" className="btn-primary min-h-[44px] px-5 text-[15px] disabled:opacity-50" disabled={!canGo} onClick={next}>{part === 'welcome' ? 'Start' : 'Next'} <ArrowRight size={16} /></button>}
          {!canGo && !['quiz', 'role'].includes(part) && <span className="text-[14px] text-fg-muted">Do the practice first</span>}
        </div>
      </footer>
    </div>
  );
}

function Part({ title, children, innerRef }: { title: string; children: ReactNode; innerRef: React.Ref<HTMLHeadingElement> }) {
  return <><h1 ref={innerRef} tabIndex={-1} className="mt-2 text-[30px] md:text-[36px] leading-[1.15] font-semibold tracking-[-0.02em] outline-none" style={{ textWrap: 'balance' }}>{title}</h1><div className="mt-5 space-y-4">{children}</div></>;
}
function Facts({ rows }: { rows: [string, string][] }) {
  return <dl className="divide-y divide-line border-y border-line !my-6">{rows.map(([k, v]) => <div key={k} className="grid sm:grid-cols-[200px_minmax(0,1fr)] gap-x-6 py-3"><dt className="text-fg-muted">{k}</dt><dd className="font-medium">{v}</dd></div>)}</dl>;
}
function Option({ name, checked, onPick, children }: { name: string; checked: boolean; onPick: () => void; children: ReactNode }) {
  return <label className={`flex items-start gap-3 min-h-[44px] px-4 py-2.5 rounded-[10px] border cursor-pointer ${checked ? 'border-accent bg-accent-muted' : 'border-line hover:bg-hover'}`}><input type="radio" name={name} checked={checked} onChange={onPick} className="mt-1.5" /><span>{children}</span></label>;
}

/** A practice box: the page moves on only after it is done right. */
function Practice({ title, done, onDone, children }: { title: string; done: boolean; onDone: () => void; children: (finish: (say: string) => void) => ReactNode }) {
  const [said, setSaid] = useState('');
  return (
    <section className="!mt-8 rounded-[16px] border border-line bg-surface p-5 md:p-6">
      <h2 className="font-semibold">{title}</h2>
      <p className="text-[14px] text-fg-muted">Practice. Nothing here is saved.</p>
      <div className="mt-4">{children((say) => { setSaid(say); onDone(); })}</div>
      {(said || done) && <p role="status" className="mt-4 flex gap-2.5 font-medium"><Check size={20} className="shrink-0 mt-1 text-success" />{said || 'You have done this one.'}</p>}
    </section>
  );
}
const Say = ({ children }: { children: ReactNode }) => <p role="alert" className="mt-3 text-attention">{children}</p>;

function PracticeShift({ finish }: { finish: (s: string) => void }) {
  const [pc, setPc] = useState(''); const [hint, setHint] = useState('');
  return (
    <>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Computer">{['Computer 1', 'Computer 2'].map((x) => <button key={x} type="button" aria-pressed={pc === x} onClick={() => setPc(x)} className={`min-h-[44px] px-5 rounded-[10px] border ${pc === x ? 'border-accent bg-accent-muted font-semibold' : 'border-line hover:bg-hover'}`}>{x}</button>)}</div>
      <button type="button" className="btn-primary mt-4 min-h-[44px] px-5 text-[15px]" onClick={() => { if (pc !== 'Computer 2') setHint(pc ? 'You are sitting at Computer 2.' : 'Choose your computer first.'); else { setHint(''); finish('Started at 06:57. On time.'); } }}>Start my shift</button>
      {hint && <Say>{hint}</Say>}
    </>
  );
}
function PracticeCall({ finish }: { finish: (s: string) => void }) {
  const [name, setName] = useState(''); const [phone, setPhone] = useState(''); const [why, setWhy] = useState(''); const [solved, setSolved] = useState(''); const [hint, setHint] = useState('');
  const save = () => {
    if (!/aline/i.test(name)) return setHint('Who called? Look at what the client said.');
    if (phone.replace(/\D/g, '').slice(-9) !== '788123456') return setHint('Check the phone number. One wrong digit and nobody can call back.');
    if (why !== 'lost') return setHint('Why did the client call?');
    if (solved !== 'no') return setHint('The phone is still in the car. Is it solved?');
    setHint(''); finish('Saved. The next agent now sees Aline, the phone in the car, and that someone must follow it up.');
  };
  return (
    <>
      <blockquote className="border-l-4 border-accent pl-4 italic">“Hello, this is Aline, 0788 123 456. I left my phone in the car this morning. Please find it for me.”</blockquote>
      <div className="mt-4 grid sm:grid-cols-2 gap-4">
        <label className="block"><span className="block mb-1 text-[15px] font-medium">Client’s name</span><input className={field} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" /></label>
        <label className="block"><span className="block mb-1 text-[15px] font-medium">Phone</span><input className={field} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="off" /></label>
        <label className="block"><span className="block mb-1 text-[15px] font-medium">Reason</span><select className={field} value={why} onChange={(e) => setWhy(e.target.value)}><option value="">Choose</option><option value="booking">Booking a ride</option><option value="lost">Lost item</option><option value="complaint">Complaint</option></select></label>
        <label className="block"><span className="block mb-1 text-[15px] font-medium">Solved during the call?</span><select className={field} value={solved} onChange={(e) => setSolved(e.target.value)}><option value="">Choose</option><option value="yes">Yes</option><option value="no">No, someone must follow it</option></select></label>
      </div>
      <button type="button" className="btn-primary mt-4 min-h-[44px] px-5 text-[15px]" onClick={save}>Save the call</button>
      {hint && <Say>{hint}</Say>}
    </>
  );
}
const FACTS: [string, string, boolean][] = [
  ['aline', 'Aline (0788 123 456) waits for news about the phone. The driver brings it at 17:00', true],
  ['lunch', 'I had lunch at 13:00', false],
  ['booking', 'The booking for 05:30 tomorrow has no driver yet. Find one before 21:00', true],
  ['calls', 'It was a busy day', false],
];
function PracticeHandover({ finish }: { finish: (s: string) => void }) {
  const [on, setOn] = useState<string[]>([]); const [hint, setHint] = useState('');
  return (
    <>
      <div className="space-y-2">{FACTS.map(([k, t]) => <label key={k} className={`flex items-start gap-3 min-h-[44px] px-4 py-2.5 rounded-[10px] border cursor-pointer ${on.includes(k) ? 'border-accent bg-accent-muted' : 'border-line hover:bg-hover'}`}><input type="checkbox" className="mt-1.5" checked={on.includes(k)} onChange={() => setOn((o) => (o.includes(k) ? o.filter((x) => x !== k) : [...o, k]))} /><span>{t}</span></label>)}</div>
      <button type="button" className="btn-primary mt-4 min-h-[44px] px-5 text-[15px]" onClick={() => { const missing = FACTS.some(([k, , y]) => y && !on.includes(k)), extra = FACTS.some(([k, , y]) => !y && on.includes(k)); if (missing) setHint('Someone who still waits is missing.'); else if (extra) setHint('Keep only what the next agent must act on.'); else { setHint(''); finish('Yes. Who waits, for what, and the next step. That is a good handover.'); } }}>Hand over</button>
      {hint && <Say>{hint}</Say>}
    </>
  );
}
function PracticeChoice({ finish, name, options, right, yes, no }: { finish: (s: string) => void; name: string; options: Record<string, string>; right: string; yes: string; no: string }) {
  const [pick, setPick] = useState('');
  return <><div className="space-y-2">{Object.entries(options).map(([k, t]) => <Option key={k} name={`practice-${name}`} checked={pick === k} onPick={() => { setPick(k); if (k === right) finish(yes); }}>{t}</Option>)}</div>{pick && pick !== right && <Say>{no}</Say>}</>;
}
function PracticeMeeting({ finish }: { finish: (s: string) => void }) {
  const [why, setWhy] = useState(''); const [promise, setPromise] = useState(''); const [due, setDue] = useState(''); const [hint, setHint] = useState('');
  const today = kigaliToday();
  return (
    <>
      <div className="flex justify-between gap-4 border-y border-line py-3"><span className="font-medium">Shifts started on time</span><span><b className="tabular-nums">3 of 5</b> <span className="text-danger">below the goal</span></span></div>
      <label className="block mt-4"><span className="block mb-1 text-[15px] font-medium">Why, and what will change?</span><textarea rows={2} className="input w-full" value={why} onChange={(e) => setWhy(e.target.value)} placeholder="For example: I left home late twice. From Monday I leave 20 minutes earlier" /></label>
      <div className="mt-4 grid sm:grid-cols-[minmax(0,1fr)_180px] gap-4">
        <label className="block"><span className="block mb-1 text-[15px] font-medium">What do you promise?</span><input className={field} value={promise} onChange={(e) => setPromise(e.target.value)} placeholder="For example: every shift on time this week" /></label>
        <label className="block"><span className="block mb-1 text-[15px] font-medium">By which day?</span><input type="date" className={field} min={today} max={shiftDay(today, 45)} value={due} onChange={(e) => setDue(e.target.value)} /></label>
      </div>
      <button type="button" className="btn-primary mt-4 min-h-[44px] px-5 text-[15px]" onClick={() => { if (why.trim().length < 15) setHint('Say why it happened and what you will change. One short sentence is enough.'); else if (promise.trim().length < 5 || !due) setHint('A promise needs words and a day.'); else if (due < today) setHint('Choose a day that is still to come.'); else { setHint(''); finish('That is a complete meeting form. In real life, this promise is now a task with your name on it.'); } }}>Finish the meeting</button>
      {hint && <Say>{hint}</Say>}
    </>
  );
}
