import { useState } from 'react';
import { Loading, NotLoaded } from '../../components/fleetMoney/parts';
import { AnswerForm, ProblemRow } from '../../components/success/SuccessForms';
import { Problem, useMyProblems } from '../../lib/success';
import { SimplePage, SimpleSection } from '../../ui/simple';

/** Problems of drivers that one person must solve: the phone for IT, money and cars for Placide. */
export default function DriverProblemsPage() {
  const q = useMyProblems();
  const [x, setX] = useState<Problem | null>(null);
  const [said, setSaid] = useState('');
  const all = q.data ?? [], open = all.filter((p) => p.state === 'open' || p.state === 'date'), done = all.filter((p) => !open.includes(p));
  const title = !q.data ? 'Problems of our drivers' : open.length ? `${open.length} driver${open.length === 1 ? ' waits' : 's wait'} for your answer.` : 'No driver waits for you.';
  return (
    <SimplePage over="Problems of our drivers. Each one keeps a driver off the road." title={title}>
      {said && <p role="status" className="-mb-6 rounded-[10px] bg-accent-muted px-4 py-3">{said}</p>}
      {!q.data ? (q.error ? <NotLoaded /> : <Loading />) : <>
        {open.length > 0 && <ul className="divide-y divide-line border-b border-line">{open.map((p) => <ProblemRow key={p.id} x={p} onAnswer={(y) => { setSaid(''); setX(y); }} />)}</ul>}
        {done.length > 0 && <SimpleSection title="Answered"><ul className="divide-y divide-line border-b border-line">{done.map((p) => <ProblemRow key={p.id} x={p} />)}</ul></SimpleSection>}
        {!all.length && <p className="text-fg-muted">When a driver cannot work because of a phone, a payment, a car or an accident, it comes here with a time to answer.</p>}
      </>}
      {x && <AnswerForm x={x} onClose={(t) => { setX(null); if (t) setSaid(t); }} />}
    </SimplePage>
  );
}
