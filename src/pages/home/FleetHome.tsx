import { useMemo } from 'react';
import { Banknote, CalendarOff, Car, Flag, Gavel, ShieldCheck, Truck, Users } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { useAccess } from '../../os/access';
import PlacideHome from './PlacideHome';
import { canSeeDriverPayments, computeDepositStanding, useFleetData } from '../../lib/fleet';
import { PerfData, fleetDays, today } from '../../lib/performance';
import { rwf } from '../../ui/kit';
import FleetOverview from '../os/FleetOverview';
import { FlagsForMe } from '../../components/callCenter/AgentToday';
import { Road } from './visuals';
import { Action, Hero, HomeLayout, Theme, APP_THEME } from './shell';

const THEME: Theme = APP_THEME;

const ACTIONS: Action[] = [
  { label: 'Under management', hint: 'Every car, right now', icon: ShieldCheck, to: '/fleet/under-management' },
  { label: 'Trips', hint: 'What our drivers make', icon: Banknote, to: '/fleet/trips' },
  { label: 'Drivers', hint: 'Contracts and pipeline', icon: Users, to: '/fleet/drivers' },
  { label: 'Cars', hint: 'Plates, licences, owners', icon: Car, to: '/fleet/cars' },
  { label: 'Days off', hint: 'Approve and track', icon: CalendarOff, to: '/fleet/days-off' },
  { label: 'Recovery', hint: 'This week, day by day', icon: Gavel, to: '/recovery' },
  { label: 'Flagged drivers', hint: 'Who needs your decision', icon: Flag, to: '/call-center/driver-follow-up' },
];

// Fleet: every car on the road, every driver paid up. The hero's road carries
// one car for each car working today; the rest wait at the side.
export default function FleetHome() {
  const a = useAccess();
  // Whoever runs the cars and their money has their own page; Administration sees that one too.
  return a.isMd || a.duties.has('car_recovery') ? <PlacideHome /> : <FleetTeamHome />;
}

function FleetTeamHome() {
  const { profile } = useAuth();
  const showMoney = canSeeDriverPayments(profile);
  const { drivers, vehicles, deposits, contractEvents, loading } = useFleetData();
  const t = today();
  const data = useMemo(() => ({ drivers, vehicles, deposits, events: contractEvents }) as unknown as PerfData, [drivers, vehicles, deposits, contractEvents]);
  const day = useMemo(() => (loading ? null : fleetDays(data, t, t)[0] ?? null), [data, loading, t]);
  const onRoad = drivers.filter((d) => d.contract_status === 'active' && d.vehicle_id && d.start_date);
  const rows = onRoad.map((d) => computeDepositStanding(d, deposits.filter((x) => x.driver_id === d.id)));
  const owing = rows.filter((s) => !s.isCleared && !s.pausedToday);
  const owed = rows.reduce((a, s) => a + s.owes, 0);
  const collectedToday = deposits.filter((x) => x.paid_date === t).reduce((a, x) => a + Number(x.amount), 0);
  const working = day?.working ?? 0;
  const story = loading ? 'Counting the cars…'
    : <><span style={{ color: THEME.accent }}>{working} of {vehicles.length} cars</span> are working today.{showMoney ? (owing.length ? ` ${owing.length} driver${owing.length === 1 ? '' : 's'} still owe ${rwf(owed)}.` : ' Every driver is paid up.') : ''}</>;
  return (
    <HomeLayout theme={THEME} actions={ACTIONS} overviewTitle="The fleet right now"
      hero={<Hero theme={THEME} dept="Fleet" icon={Truck} mission="We keep every car on the road with a driver who is paid up, rested and on time, and every owner earning."
        story={story}
        stats={[
          { label: 'Working today', value: `${working}/${vehicles.length}`, sub: day ? `${day.paused} off · ${day.rest} resting · ${day.no_driver} no driver` : undefined, to: '/fleet/under-management' },
          showMoney ? { label: 'Collected today', value: rwf(collectedToday), sub: `${rows.length - owing.length}/${rows.length} paid up`, to: '/recovery' } : { label: 'Drivers on the road', value: onRoad.length, to: '/fleet/drivers' },
          { label: 'Not paid up', value: owing.length, sub: showMoney ? (owed ? `${rwf(owed)} owed` : 'Nobody owes') : 'drivers', to: '/recovery' },
        ]}
        visual={<Road working={working} total={vehicles.length} accent={THEME.accent} />} />}
      mine={<FlagsForMe />}
      overview={<FleetOverview />} />
  );
}
