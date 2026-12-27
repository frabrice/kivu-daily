import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import AskRide from '../../components/transport/AskRide';
import MyShiftRides from '../../components/transport/MyShiftRides';
import RequestRow from '../../components/transport/RequestRow';
import { Loading, NotLoaded } from '../../components/fleetMoney/parts';
import { useAccess } from '../../os/access';
import { seesTransport, useMyRequests, when } from '../../lib/transport';
import { SimplePage, SimpleSection, simpleButton } from '../../ui/simple';

/** Everyone's own transport: ask for a ride, see the answer, and for agents the moto of each shift. */
export default function MyTransportPage() {
  const a = useAccess();
  const agent = a.dept === 'call_center';
  const q = useMyRequests();
  const [params, setParams] = useSearchParams();
  const [asking, setAsking] = useState(params.get('new') === '1');
  const [sent, setSent] = useState('');
  const b = q.data;
  const now = Date.now();
  const coming = (b?.mine ?? []).filter((x) => (Date.parse(x.end) > now || (x.left_at && !x.back_at)) && x.state !== 'cancelled').sort((x, y) => x.start.localeCompare(y.start));
  const past = (b?.mine ?? []).filter((x) => !coming.includes(x)).slice(0, 12);
  const waiting = coming.filter((x) => x.state === 'waiting' || x.state === 'md').length;
  const title = !b ? 'Your rides' : coming.length === 0 ? (agent ? 'Your shifts and your rides.' : 'You have no ride planned.') : waiting ? `${waiting} ride${waiting === 1 ? ' waits' : 's wait'} for an answer.` : `${coming.length} ride${coming.length === 1 ? ' is' : 's are'} confirmed.`;
  return (
    <SimplePage over={`Transport${b?.holder ? `. ${b.holder} plans the rides` : ''}.`} title={title}>
      <div className="-mt-6 flex flex-wrap gap-3">
        <button type="button" className="btn-primary min-h-[48px] px-5 text-[16px]" disabled={!b} onClick={() => setAsking(true)}>{a.isMd ? 'Keep the team car' : 'Ask for a ride'}</button>
        {seesTransport(a) && <Link to="/call-center/transport" className={simpleButton}>Rides of the team</Link>}
      </div>
      {sent && <p role="status" className="-mt-6 rounded-[10px] bg-accent-muted px-4 py-3">{sent}</p>}
      {agent && <SimpleSection title="Your shifts and motos"><MyShiftRides /></SimpleSection>}
      <SimpleSection title={agent ? 'Other rides you asked for' : 'Your rides'}>
        {q.error ? <NotLoaded /> : !b ? <Loading /> : coming.length === 0 ? <p className="py-4 text-fg-muted">Nothing planned. When work needs a ride, ask here. A confirmed ride shows who drives.</p>
          : <ul className="divide-y divide-line border-b border-line">{coming.map((x) => <RequestRow key={x.id} q={x} drivers={b.car?.drivers} />)}</ul>}
      </SimpleSection>
      {b?.car && <SimpleSection title="When the team car is taken">
        {b.busy.length ? <ul className="divide-y divide-line border-b border-line">{b.busy.map((x) => <li key={x.start} className="py-3">{when(x.start, x.end)}</li>)}</ul> : <p className="py-4 text-fg-muted">The car is free.</p>}
      </SimpleSection>}
      {past.length > 0 && <SimpleSection title="Before"><ul className="divide-y divide-line border-b border-line">{past.map((x) => <RequestRow key={x.id} q={x} />)}</ul></SimpleSection>}
      {asking && b && <AskRide b={b} onClose={() => { setAsking(false); if (params.has('new')) setParams({}, { replace: true }); }} onSent={setSent} />}
    </SimplePage>
  );
}
