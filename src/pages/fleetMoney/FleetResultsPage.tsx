import { useState } from 'react';
import { useAuth } from '../../lib/auth';
import { useAccess } from '../../os/access';
import { useDuties } from '../../lib/callTickets';
import { useCallCenterPeople } from '../../lib/callCenterPeople';
import { FLEET_AREA, useFleetScores, usePromises } from '../../lib/checkIns';
import { kigaliToday } from '../../lib/kigali';
import { shiftDay } from '../../lib/fleet';
import { NotLoaded } from '../../components/fleetMoney/parts';
import { SimplePage, SimpleSection } from '../../ui/simple';
import { ScoreDetail, Weeks } from '../callCenter/ResultsPage';
import { PromiseList } from '../callCenter/CheckInsPage';

/** The score of whoever runs the cars and their money: every part, week by week. */
export default function FleetResultsPage() {
  const { profile } = useAuth();
  const a = useAccess();
  const people = useCallCenterPeople();
  const lead = useDuties().car_recovery?.profile_id ?? '';
  const [i, setI] = useState(0);
  const q = useFleetScores(4);
  const promises = usePromises(shiftDay(kigaliToday(), -30), 'fleet').data ?? [];
  const w = q.data?.[i];
  return (
    <SimplePage over={a.isMd ? `Fleet results, ${people.name(lead)}` : 'My results'} title={!w ? 'Counting the week' : w.score === null ? 'Nothing to count yet this week' : `${w.score} of 100`}>
      {q.error && <NotLoaded />}
      {q.data && w && <section className="-mt-6">
        <p className="text-fg-muted mb-5">{w.learning ? 'Learning weeks: the numbers show, but they do not count yet. ' : ''}Good from 80, to improve from 60.</p>
        <Weeks weeks={q.data} picked={i} onPick={setI} />
        <div className="mt-6"><ScoreDetail s={w} areas={FLEET_AREA} /></div>
        <p className="mt-4 text-[14px] text-fg-muted">An owner paid later because the company had no money does not count against anyone, when Administration and the owner were told before the day. The time a flag waits for Administration’s answer does not count either.</p>
      </section>}
      {promises.length > 0 && <SimpleSection title="Promises"><PromiseList items={promises.slice(0, 10)} name={people.name} me={profile?.id} /></SimpleSection>}
    </SimplePage>
  );
}
