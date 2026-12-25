import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Lock } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { useAccess } from '../../os/access';
import { useDuties } from '../../lib/callTickets';
import { supabase } from '../../lib/supabase';
import { kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { CheckInKind, errorText, kindOf, PROMISE_LABEL, promiseState, useCheckIns, usePromises } from '../../lib/checkIns';
import { useCallCenterPeople } from '../../lib/callCenterPeople';
import { dayText } from '../../lib/fleetMoney';
import { simpleButton, SimplePage, SimpleSection } from '../../ui/simple';
import { Meeting, PromiseList } from '../callCenter/CheckInsPage';

/** Which meetings of today are still to hold: daily but on Sunday, the review on Saturday, one-on-one once a month. */
export function fleetMeetingsDue(list: { kind: CheckInKind; day: string; status: string }[], isMd: boolean, today = kigaliToday()): CheckInKind[] {
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
  const done = (k: CheckInKind) => list.some((c) => c.kind === k && c.day === today && c.status === 'done');
  const lastPrivate = list.find((c) => c.kind === 'private')?.day ?? '';
  return [
    ...(dow !== 0 && dow !== 6 && !done('daily') ? ['daily' as const] : []),
    ...(dow === 6 && !done('weekly') ? ['weekly' as const] : []),
    ...(isMd && dow !== 0 && lastPrivate < shiftDay(today, -28) ? ['private' as const] : []),
  ];
}

export default function FleetMeetingsPage() {
  const [params, setParams] = useSearchParams();
  const id = params.get('m');
  return id ? <Meeting key={id} id={id} onBack={() => setParams({})} /> : <List onOpen={(m) => setParams({ m })} />;
}

function List({ onOpen }: { onOpen: (id: string) => void }) {
  const { profile } = useAuth();
  const a = useAccess();
  const qc = useQueryClient();
  const people = useCallCenterPeople();
  const lead = useDuties().car_recovery?.profile_id ?? '';
  const today = kigaliToday();
  const list = useCheckIns(shiftDay(today, -90), 30_000, 'fleet');
  const promises = usePromises(shiftDay(today, -30), 'fleet').data ?? [];
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const all = list.data ?? [];
  const start = async (kind: CheckInKind) => {
    setBusy(kind); setError('');
    const { data, error: e } = await supabase.rpc('start_fleet_meeting', { p_kind: kind });
    setBusy('');
    if (e || !data) { setError(errorText(e, 'The meeting could not be opened.')); return; }
    await qc.invalidateQueries({ queryKey: ['check-ins'] });
    onOpen(data as string);
  };
  const open = all.filter((c) => c.status === 'open');
  const due = list.data ? fleetMeetingsDue(all, a.isMd, today).filter((k) => !open.some((c) => c.kind === k && c.day === today)) : [];
  const left = promises.filter((p) => ['open', 'broken'].includes(promiseState(p)));
  const other: CheckInKind[] = (['daily', 'weekly', ...(a.isMd ? ['private'] : [])] as CheckInKind[]).filter((k) => !due.includes(k) && !all.some((c) => c.kind === k && c.day === today));
  const name = a.isMd ? people.name(lead) : 'Administration';
  return (
    <SimplePage over="Fleet meetings" title={`Meetings with ${name}`}>
      {(error || list.error) && <p role="alert" className="text-danger -mt-6">{error || 'The meetings could not be loaded. Reload in a moment.'}</p>}
      <SimpleSection title="To hold today">
        {list.isLoading ? <div className="h-24 skeleton rounded-[10px]" /> : <ul className="divide-y divide-line border-b border-line">
          {open.map((c) => <li key={c.id} className="flex items-center gap-4 py-[18px]"><div className="flex-1 min-w-0"><p className="font-medium">{kindOf(c).title}</p><p className="text-[14px] text-fg-muted">{c.day === today ? 'Started today' : `From ${dayText(c.day)}, not finished`}. {c.recorder_id === profile?.id ? 'You fill in the form.' : `${people.name(c.recorder_id)} fills in the form.`}</p></div><button type="button" className={simpleButton} onClick={() => onOpen(c.id)}>Open</button></li>)}
          {due.map((k) => { const t = kindOf({ kind: k, team: 'fleet' }); return <li key={k} className="flex items-center gap-4 py-[18px]"><div className="flex-1 min-w-0"><p className="font-medium flex items-center gap-2">{t.title}{k === 'private' && <Lock size={14} aria-label="Private" className="text-fg-muted" />}</p><p className="text-[14px] text-fg-muted">{t.minutes}. {t.about}. The numbers are already filled in.</p></div><button type="button" className={simpleButton} disabled={!!busy} onClick={() => start(k)}>{busy === k ? 'Opening' : 'Start'}</button></li>; })}
          {!open.length && !due.length && <li className="py-4 text-fg-muted">Every meeting of today is done.</li>}
        </ul>}
        {other.length > 0 && <p className="mt-3 text-[15px] text-fg-muted">Another one now: {other.map((k) => <button key={k} type="button" className="link min-h-[44px] mr-4" disabled={!!busy} onClick={() => start(k)}>{kindOf({ kind: k, team: 'fleet' }).title}</button>)}</p>}
      </SimpleSection>
      {left.length > 0 && <SimpleSection title="Promises still open"><PromiseList items={left} name={people.name} me={profile?.id} /></SimpleSection>}
      <SimpleSection title="Finished meetings"><ul className="divide-y divide-line border-b border-line">
        {all.filter((c) => c.status === 'done').slice(0, 30).map((c) => <li key={c.id}><button type="button" onClick={() => onOpen(c.id)} className="w-full text-left flex flex-wrap items-center gap-x-4 gap-y-1 py-3.5 min-h-[44px] hover:bg-hover rounded-[8px]"><span className="w-28 text-fg-muted">{dayText(c.day)}</span><span className="flex-1 min-w-[180px] font-medium">{kindOf(c).title}</span><span className="text-[14px] text-fg-muted">{promises.filter((p) => p.check_in_id === c.id).map((p) => PROMISE_LABEL[promiseState(p)]).join(', ')}</span></button></li>)}
        {!all.some((c) => c.status === 'done') && <li className="py-4 text-fg-muted">No meeting is finished yet.</li>}</ul></SimpleSection>
    </SimplePage>
  );
}
