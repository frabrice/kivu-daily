import { MyFirstDays } from '../../components/firstDays/FirstDays';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BookOpen, Clapperboard, ClipboardList, Headphones, ListOrdered, PhoneIncoming, Radio, UserCheck } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { isResponseOverdue, isUnresolved, useCallTickets } from '../../lib/callTickets';
import { CallCenterShift } from '../../lib/shifts';
import { today } from '../../lib/performance';
import AgentToday from '../../components/callCenter/AgentToday';
import MyShifts from '../../components/callCenter/MyShifts';
import { useAccess } from '../../os/access';
import HeadHome from './HeadHome';
import CallCenterOverview from '../os/CallCenterOverview';
import { SoundWave } from './visuals';
import { Action, Hero, HomeLayout, Theme, APP_THEME } from './shell';

// The head (and Administration looking in) gets the head's page; agents get theirs.
export default function CallCenterHome() {
  const a = useAccess();
  // Duties arrive just after sign-in: wait for them a moment, so the page does not change under the reader.
  const [waited, setWaited] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setWaited(true), 3000); return () => window.clearTimeout(t); }, []);
  if (a.isMd || a.duties.has('route_call_center')) return <HeadHome />;
  if (!a.loaded && !waited) return <div className="h-72 skeleton rounded-[26px]" />;
  return <AgentHome />;
}

const THEME: Theme = APP_THEME;
const kigaliHour = (iso: string) => new Date(Date.parse(iso) + 2 * 3600_000).getUTCHours();

const ACTIONS: Action[] = [
  { label: 'New call', hint: 'Log a caller now', icon: PhoneIncoming, to: '/call-center/cases?new=call' },
  { label: 'Calls & cases', hint: 'Everything open', icon: ClipboardList, to: '/call-center/cases' },
  { label: 'Call queue', hint: 'Who to call next', icon: ListOrdered, to: '/call-center/queue' },
  { label: 'Ours on shift', hint: 'Drivers online now', icon: UserCheck, to: '/call-center/on-shift' },
  { label: 'Script book', hint: 'What to say', icon: BookOpen, to: '/call-center/scripts' },
  { label: 'The Studio', hint: 'Send an idea, vote on Sunday', icon: Clapperboard, to: '/growth/studio' },
  { label: 'Live board', hint: 'The whole center', icon: Radio, to: '/call-center' },
];

// Call Center: every call is a rider or driver we keep. The hero's wave is
// today's calls hour by hour.
function AgentHome() {
  const { tickets, personName, loading } = useCallTickets();
  const t = today();
  const shifts = useQuery({
    queryKey: ['home-cc-shifts'], refetchInterval: 60_000,
    queryFn: async () => ((await supabase.from('call_center_shifts').select('*').eq('status', 'open')).data as CallCenterShift[] | null) ?? [],
  });
  const now = Date.now();
  const todayList = tickets.filter((x) => x.created_at.slice(0, 10) === t);
  const hours = Array.from({ length: 24 }, (_, h) => todayList.filter((x) => kigaliHour(x.created_at) === h).length);
  const solved = todayList.filter((x) => x.resolved_on_call).length;
  const open = tickets.filter(isUnresolved);
  const waiting = open.filter((x) => isResponseOverdue(x, now));
  const onShift = shifts.data ?? [];
  const story = loading ? 'Listening…'
    : todayList.length
      ? <>{todayList.length} caller{todayList.length === 1 ? '' : 's'} reached us today, <span style={{ color: THEME.accent }}>{solved} solved on the call</span>.{waiting.length ? ` ${waiting.length} still wait for a reply.` : ''}</>
      : <>The lines are quiet so far today. {open.length ? `${open.length} case${open.length === 1 ? ' is' : 's are'} still open.` : 'Every case is closed.'}</>;
  return (
    <>
    <MyFirstDays />
    <HomeLayout theme={THEME} actions={ACTIONS} overviewTitle="The Call Center right now"
      hero={<Hero theme={THEME} dept="Call Center" icon={Headphones} mission="Every call is a rider or driver we keep: we answer, solve on the call when we can, follow up when we can't, and call back to close it."
        story={story}
        stats={[
          { label: 'Calls today', value: todayList.length, sub: `${solved} solved on the call`, to: '/call-center/cases' },
          { label: 'Open cases', value: open.length, sub: waiting.length ? `${waiting.length} no reply after 2 h` : 'All have a reply', to: '/call-center/cases' },
          { label: 'On shift', value: onShift.length, sub: onShift.length ? onShift.map((s) => personName(s.agent_id).split(' ')[0]).filter((n) => n && n !== '—').join(', ') || 'Signed in' : 'Nobody signed in', to: '/call-center/shifts' },
        ]}
        visual={<SoundWave hours={hours} nowHour={new Date(now + 2 * 3600_000).getUTCHours()} accent={THEME.accent} />} />}
      mine={<><AgentToday /><MyShifts /></>}
      overview={<CallCenterOverview />} />
    </>
  );
}
