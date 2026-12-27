import { useQuery } from '@tanstack/react-query';
import { CalendarDays } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { kigaliToday } from '../../lib/kigali';
import { shortName, useMyRota } from '../../lib/rota';
import { SLOTS } from '../../lib/shifts';
import { supabase } from '../../lib/supabase';
import { Box } from '../../ui/kit';
import { hhmm, useMyRides } from '../../lib/transport';

const dayName = (d: string, today: string) => (d === today ? 'Today' : new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' }));

/** The agent's own shifts for the next seven days, and who they work with. */
export default function MyShifts() {
  const { profile } = useAuth();
  const today = kigaliToday();
  const mine = useMyRota(profile?.id, today);
  const rides = useMyRides().data;
  const moto = (day: string, slot: string, way: 'in' | 'out') => { const r = rides?.rides.find((x) => x.day === day && x.slot === slot && x.way === way); return !r ? null : r.alone ? 'alone' : r.car ? `${hhmm(r.at)} team car` : r.rider ? `${hhmm(r.at)} ${r.rider.name}` : null; };
  const names = useQuery({
    queryKey: ['cc-rota-names'],
    queryFn: async () => new Map((((await supabase.from('profiles').select('id, full_name')).data ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, shortName(p.full_name)])),
  });
  if (mine.isError || !mine.data) return null;
  return (
    <Box title="Your shifts, next 7 days" icon={CalendarDays} padded={false} right={<span className="flex gap-4"><Link to="/me/transport" className="text-caption link">My motos</Link><Link to="/call-center/rota" className="text-caption link">Whole team</Link></span>}>
      {mine.data.length === 0 ? <p className="p-4 text-body text-fg-muted">No shift is planned for you yet.</p> : (
        <ul className="divide-y divide-line-muted">
          {mine.data.map((e) => {
            const s = SLOTS.find((x) => x.key === e.slot)!;
            const partner = e.withIds.map((id) => names.data?.get(id)).filter(Boolean).join(' and ');
            return (
              <li key={`${e.day}${e.slot}`} className="flex flex-wrap items-center gap-x-4 gap-y-0.5 px-4 py-2.5">
                <span className="text-body font-medium w-40">{dayName(e.day, today)}</span>
                <span className="text-body">{s.label} <span className="text-fg-muted tabular-nums">{s.hours}</span></span>
                <span className="text-caption text-fg-muted sm:ml-auto">{partner ? `with ${partner}` : 'on your own'}</span>
                {(moto(e.day, e.slot, 'in') || moto(e.day, e.slot, 'out')) && <span className="w-full text-caption text-fg-muted">To work: {moto(e.day, e.slot, 'in') ?? 'no rider yet'}. Home: {moto(e.day, e.slot, 'out') ?? 'no rider yet'}.</span>}
              </li>
            );
          })}
        </ul>
      )}
    </Box>
  );
}
