import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Check, GraduationCap } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { kFormat, kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { errorText } from '../../lib/checkIns';
import { dayNumber, firstDaysLine, lateSteps, NewPerson, STEP, useMyFirstDays, useNewPeople } from '../../lib/firstDays';
import { Box, Label } from '../../ui/kit';
import { simpleButton, SimpleSection } from '../../ui/simple';
import DateInput from '../DateInput';
import Modal from '../Modal';

const d1 = (d: string) => kFormat(`${d}T12:00:00Z`, 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

function Steps({ p, mine }: { p: NewPerson; mine?: boolean }) {
  const today = kigaliToday();
  return (
    <ol className="divide-y divide-line-muted">
      {p.steps.map((s) => {
        const late = !s.done_at && s.due < today;
        return (
          <li key={s.key} className="flex items-center gap-3 py-2.5 min-h-[44px]">
            <span aria-hidden className={`shrink-0 w-6 h-6 rounded-full flex items-center justify-center border ${s.done_at ? 'bg-success border-success text-white' : 'border-dashed border-line-strong'}`}>{s.done_at && <Check size={14} />}</span>
            <span className="flex-1 min-w-0">{mine && !s.done_at ? <Link to={STEP[s.key].to} className="link">{STEP[s.key].title}</Link> : mine ? STEP[s.key].title : STEP[s.key].title.replace(/\bmy\b/, 'their')}</span>
            <span className={`text-[14px] ${late ? 'text-danger font-medium' : 'text-fg-muted'}`}>{s.done_at ? 'Done' : late ? `Late, was ${d1(s.due)}` : s.due === today ? 'Today' : `By ${d1(s.due)}`}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** On the new person's own home. */
export function MyFirstDays() {
  const { profile } = useAuth();
  const p = useMyFirstDays(profile?.id, true).data;
  if (!p || p.closed_at || !p.started_on) return null;
  const n = p.steps.filter((s) => s.done_at).length;
  return (
    <div className="mb-6"><Box title={`Your first two weeks, day ${dayNumber(p)}`} icon={GraduationCap} right={<span className="text-fg-muted text-caption tabular-nums">{n} of {p.steps.length} done</span>}>
      <p className="text-fg-muted mb-1">Each step ticks itself when Kivu Daily sees the work done.{p.decision === 'more_time' && p.until ? ` You have more time, until ${d1(p.until)}. ${p.decision_note ?? ''}` : ''}</p>
      <Steps p={p} mine />
    </Box></div>
  );
}

/** One line per new person, for their head and Administration. */
export function NewPeople({ name }: { name: (id: string) => string }) {
  const list = useNewPeople(true).data ?? [];
  if (!list.length) return null;
  return (
    <SimpleSection title="New people">
      <ul className="divide-y divide-line border-b border-line">
        {list.map((p) => (
          <li key={p.profile_id}><Link to={`/call-center/results?p=${p.profile_id}`} className="flex flex-wrap items-center gap-x-6 gap-y-1 py-4 min-h-[44px] rounded-[8px] hover:bg-hover">
            <span className="w-48 font-semibold">{name(p.profile_id)}</span><span className="flex-1 min-w-[200px] text-fg-muted">{firstDaysLine(p)}</span>
            <Label tone={lateSteps(p).length ? 'danger' : 'success'}>{!p.started_on ? 'Not started' : lateSteps(p).length ? 'Needs help' : 'On track'}</Label>
          </Link></li>
        ))}
      </ul>
    </SimpleSection>
  );
}

/** On their results page: every step, and Administration's decision. */
export function FirstDaysOf({ id, isMd, first }: { id: string; isMd: boolean; first: string }) {
  const p = useNewPeople(true).data?.find((x) => x.profile_id === id);
  const [ask, setAsk] = useState<null | 'ready' | 'more_time' | 'stopped'>(null);
  if (!p) return null;
  return (
    <SimpleSection title="First two weeks" right={<span className="text-fg-muted">{firstDaysLine(p)}</span>}>
      {p.started_on ? <Steps p={p} /> : <p className="py-3 text-fg-muted">The two weeks begin when {first} signs in for the first time.</p>}
      {p.decision_note && <p className="mt-3 text-fg-muted">More time given{p.decided_on ? ` on ${d1(p.decided_on)}` : ''}: {p.decision_note}</p>}
      {isMd && (
        <div className="mt-4 flex flex-wrap gap-2">
          {p.started_on && <><button type="button" className={simpleButton} onClick={() => setAsk('ready')}>{first} is ready</button><button type="button" className={simpleButton} onClick={() => setAsk('more_time')}>Give more time</button></>}
          <button type="button" className="btn-ghost min-h-[44px] px-4 text-[15px]" onClick={() => setAsk('stopped')}>{first} does not need this</button>
        </div>
      )}
      {ask && <Decide p={p} first={first} what={ask} onClose={() => setAsk(null)} />}
    </SimpleSection>
  );
}

function Decide({ p, first, what, onClose }: { p: NewPerson; first: string; what: 'ready' | 'more_time' | 'stopped'; onClose: () => void }) {
  const qc = useQueryClient();
  const [note, setNote] = useState(''); const [until, setUntil] = useState(shiftDay(kigaliToday(), 7));
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const left = p.steps.filter((s) => !s.done_at && s.key !== 'one_on_one').length;
  const save = async () => {
    setBusy(true); setError('');
    const { error: e } = await supabase.rpc('decide_first_days', { p_person: p.profile_id, p_decision: what, p_note: note, p_until: what === 'more_time' ? until : null });
    setBusy(false);
    if (e) { setError(errorText(e, 'It was not saved. Try again.')); return; }
    await qc.invalidateQueries({ queryKey: ['new-people'] }); onClose();
  };
  const title = what === 'ready' ? `${first} is ready` : what === 'more_time' ? 'Give more time' : `${first} does not need this`;
  return (
    <Modal open onClose={onClose} title={title}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <p className="mb-4 text-fg-muted">{what === 'stopped' ? 'The tour and its tasks stop, and the whole app opens. Use it for someone who already knows how we work.'
          : what === 'ready' ? `The two weeks close and the score starts to count from next week.${left ? ` ${left} step${left === 1 ? ' is' : 's are'} not done yet and will be removed.` : ''}` : 'Every open step gets this new date.'}</p>
        <label htmlFor="fd-note" className="block font-medium mb-1.5">Why?</label>
        <textarea id="fd-note" rows={3} className="input" value={note} onChange={(e) => setNote(e.target.value)} />
        <p className="mt-1 text-[14px] text-fg-muted">{first} and their head can read this.</p>
        {what === 'more_time' && <><p className="font-medium mt-4 mb-1.5">Until which day?</p><DateInput value={until} onChange={setUntil} /></>}
        {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
        <div className="mt-5 flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary min-h-[44px] disabled:opacity-50" disabled={busy || note.trim().length < 5}>{busy ? 'Saving' : title}</button></div>
      </form>
    </Modal>
  );
}
