import { useEffect, useState } from 'react';
import { useAccess } from '../../os/access';
import { hhmm, MyRide, RidesNow, useMyRides, useRideAct, useRidesNow, waTo } from '../../lib/transport';
import { phoneText, Press, presses, rideNow } from '../../lib/transportRules';

const btn = 'min-h-[48px] px-5 text-[16px]';
const LABEL: Record<Press, string> = { picked: 'Picked up', arrived: 'I am at work', home: 'I am home', no_moto: 'No moto' };

/** On top of every page when it matters: my ride of now, and whoever on shift can help now. */
export default function RideBar() {
  const a = useAccess();
  const cc = a.dept === 'call_center';
  const mine = useMyRides(cc).data;
  const help = useRidesNow(cc).data;
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const i = window.setInterval(() => setNow(Date.now()), 20_000); return () => window.clearInterval(i); }, []);
  const ride = mine && (mine.ready || mine.rides.some((r) => r.car)) ? rideNow(mine.rides, now) : null;
  if (!ride && !help?.no_moto.length && !help?.not_home.length) return null;
  return (
    <div className="mb-5 space-y-3 text-[16px]">
      {ride && <MineNow r={ride} now={now} />}
      {help && <HelpNow h={help} />}
    </div>
  );
}

function MineNow({ r, now }: { r: MyRide; now: number }) {
  const { busy, error, act } = useRideAct();
  const list = presses(r, now);
  const who = r.car ? 'The team car' : r.rider ? `${r.rider.name}${r.rider.plate ? `, ${r.rider.plate}` : ''}` : null;
  const title = r.no_moto_at && !r.picked_at ? (who ? `${who} is coming for you now` : 'We are finding another ride for you')
    : r.picked_at ? (r.way === 'in' ? 'On your way to work' : 'On your way home')
    : r.way === 'in' ? `Your moto comes at ${hhmm(r.at)}` : `Your moto home is at ${hhmm(r.at)}`;
  return (
    <section aria-label="Your ride" className="rounded-[14px] bg-accent-muted p-4 md:p-5">
      <p className="text-[18px] font-semibold">{title}</p>
      <p className="mt-0.5">{r.picked_at ? (r.way === 'in' ? 'Press the button when you are at the office.' : 'Press the button when you are home, so nobody worries.') : who ?? 'No rider yet. The person in charge of transport is on it.'}
        {!r.picked_at && r.rider && <> <a className="link" href={`tel:+${r.rider.phone}`}>{phoneText(r.rider.phone)}</a></>}</p>
      {list.length > 0 && <div className="mt-3 flex flex-wrap gap-2">
        {list.map((k, i) => <button key={k} type="button" disabled={!!busy} className={`${i === 0 ? 'btn-primary' : 'btn-secondary'} ${btn}`}
          onClick={() => { if (k !== 'no_moto' || window.confirm('Did no moto come? We send another one now.')) void act(k, 'press_ride', { p_id: r.id, p_what: k }); }}>{busy === k ? 'Saving' : LABEL[k]}</button>)}
      </div>}
      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
    </section>
  );
}

function HelpNow({ h }: { h: RidesNow }) {
  const { busy, error, act } = useRideAct();
  if (!h.no_moto.length && !h.not_home.length) return null;
  return (
    <section aria-label="Help a colleague" className="rounded-[14px] border border-attention p-4 md:p-5 space-y-4">
      {h.no_moto.map((m) => (
        <div key={m.id}>
          <p className="text-[18px] font-semibold">No moto for {m.name}</p>
          <p>{m.way === 'in' ? 'Waits' : 'Waits at the office'}{m.point && m.way === 'in' ? ` at ${m.point}` : ''} since {hhmm(m.at)}.{m.phone && <> <a className="link" href={`tel:+${m.phone}`}>{phoneText(m.phone)}</a></>} Call a rider first, then press who comes.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {h.riders.map((r) => <span key={r.id} className="inline-flex items-stretch rounded-[10px] border border-line overflow-hidden"><a className="min-h-[48px] px-3 inline-flex items-center link" href={`tel:+${r.phone}`}>{phoneText(r.phone)}</a>
              <button type="button" disabled={!!busy} className="min-h-[48px] px-4 border-l border-line font-semibold hover:bg-hover" onClick={() => void act(m.id, 'rescue_ride', { p_id: m.id, p_rider: r.id })}>{r.name} comes{r.spare ? ' (spare)' : ''}</button></span>)}
            {h.car && !h.car.busy_until && <button type="button" disabled={!!busy} className={`btn-secondary ${btn}`} onClick={() => void act(m.id, 'rescue_ride', { p_id: m.id, p_rider: null })}>The team car goes</button>}
          </div>
          {h.car?.busy_until && <p className="mt-1 text-[14px] text-fg-muted">The team car is out until {hhmm(h.car.busy_until)}.</p>}
        </div>
      ))}
      {h.not_home.map((m) => (
        <div key={m.id}>
          <p className="text-[18px] font-semibold">{m.no_answer ? `${m.name} does not answer` : `Is ${m.name} home?`}</p>
          <p>Left at {hhmm(m.at)} and has not pressed Home. {m.no_answer ? 'Administration is told. Keep calling.' : 'Call now.'} {m.phone ? <a className="link" href={`tel:+${m.phone}`}>{phoneText(m.phone)}</a> : 'No phone number is written.'}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={!!busy} className={`btn-primary ${btn}`} onClick={() => void act(m.id, 'home_check', { p_id: m.id, p_home: true })}>{m.name} is home</button>
            {!m.no_answer && <button type="button" disabled={!!busy} className={`btn-secondary ${btn}`} onClick={() => void act(m.id, 'home_check', { p_id: m.id, p_home: false })}>No answer</button>}
          </div>
        </div>
      ))}
      {error && <p role="alert" className="text-danger">{error}</p>}
      {h.no_moto.some((m) => m.phone) && h.riders.length > 0 && <p className="text-[14px] text-fg-muted">You can also write to a rider: {h.riders.map((r, i) => <span key={r.id}>{i > 0 && ', '}<a className="link" href={waTo(r.phone)} target="_blank" rel="noreferrer">{r.name}</a></span>)}.</p>}
    </section>
  );
}
