import { useState } from 'react';
import { Loading, NotLoaded } from '../../components/fleetMoney/parts';
import { CallLink, LostForm } from '../../components/success/SuccessForms';
import { LostTrip, useLostTrips } from '../../lib/success';
import { hhmm } from '../../lib/transport';
import { SimplePage } from '../../ui/simple';

/** Trips cancelled after a driver said yes: the agent on shift calls the client at once and writes why. */
export default function LostTripsPage() {
  const q = useLostTrips();
  const [t, setT] = useState<LostTrip | null>(null);
  const [said, setSaid] = useState('');
  const xs = q.data;
  return (
    <SimplePage over="Trips cancelled after a driver said yes." title={!xs ? 'Cancelled trips' : xs.length ? `${xs.length} client${xs.length === 1 ? '' : 's'} to call now.` : 'No client waits for a call.'}>
      {said && <p role="status" className="-mb-6 rounded-[10px] bg-accent-muted px-4 py-3">{said}</p>}
      {!xs ? (q.error ? <NotLoaded /> : <Loading />) : xs.length === 0 ? <p className="text-fg-muted">When a trip is cancelled after a yes, it comes here at once. Call the client, send another car if they still need one, and write why it was cancelled.</p> : (
        <ul className="divide-y divide-line border-b border-line">{xs.map((x) => (
          <li key={x.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 py-4 items-center">
            <div className="min-w-0"><p><b>{x.client?.trim() || 'Client without a name'}</b>, cancelled at {hhmm(x.at)}</p><p className="text-[15px] text-fg-muted">{x.from ?? 'No place written'} to {x.to ?? 'no place written'}. Driver {x.driver?.trim() ?? 'not written'}{x.ours ? ', our driver' : ''}</p><CallLink phone={x.client_phone} name={x.client ?? 'the client'} /></div>
            <button type="button" className="btn-primary min-h-[44px] px-4" onClick={() => { setSaid(''); setT(x); }} aria-label={`Write the call with ${x.client ?? 'the client'}`}>Call</button>
          </li>
        ))}</ul>
      )}
      {t && <LostForm t={t} onClose={(x) => { setT(null); if (x) setSaid(x); }} />}
    </SimplePage>
  );
}
