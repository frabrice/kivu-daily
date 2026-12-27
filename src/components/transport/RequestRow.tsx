import { useState } from 'react';
import { RideRequest, useRideAct, when } from '../../lib/transport';
import { phoneText } from '../../lib/transportRules';

export const STATE_TEXT = (q: RideRequest): [string, string] => q.back_at ? ['Finished', 'text-fg-muted'] : q.left_at ? ['On the road', 'text-accent-fg font-semibold']
  : q.state === 'given' ? (Date.parse(q.end) < Date.now() ? ['Finished', 'text-fg-muted'] : ['Confirmed', 'text-success font-semibold']) : q.state === 'md' ? ['Waits for Administration', 'text-attention font-semibold'] : q.state === 'waiting' ? (Date.parse(q.end) < Date.now() ? ['Not answered', 'text-danger font-semibold'] : ['Waiting for an answer', 'text-attention font-semibold'])
  : q.state === 'no' ? ['Refused', 'text-danger font-semibold'] : ['Cancelled', 'text-fg-muted'];

/** Kilometres when the car leaves and when it comes back. */
export function Km({ q }: { q: RideRequest }) {
  const { busy, error, act } = useRideAct();
  const [km, setKm] = useState('');
  if (q.means !== 'car' || q.state !== 'given' || q.back_at || Date.parse(q.start) > Date.now() + 3600_000 || (!q.left_at && Date.parse(q.end) < Date.now() - 12 * 3600_000)) return null;
  return (
    <form className="mt-3" onSubmit={async (e) => { e.preventDefault(); if ((await act('km', 'car_km', { p_id: q.id, p_km: Number(km) })).ok) setKm(''); }}>
      <label className="block"><span className="block font-medium mb-1.5">{q.left_at ? `Kilometres now, the car is back (it was ${q.km_out?.toLocaleString('en-US')})` : 'Kilometres before you leave'}</span>
        <span className="flex gap-2"><input className="input !min-h-[44px] max-w-[180px] tabular-nums" inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value.replace(/\D/g, '').slice(0, 7))} /><button className="btn-primary min-h-[44px] px-5" disabled={!!busy || !km}>{q.left_at ? 'The car is back' : 'Leave now'}</button></span></label>
      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
    </form>
  );
}

/** One of my own requests. */
export default function RequestRow({ q, drivers }: { q: RideRequest; drivers?: string | null }) {
  const { busy, error, act } = useRideAct();
  const [text, tone] = STATE_TEXT(q);
  const open = ['waiting', 'md', 'given'].includes(q.state) && !q.left_at && Date.parse(q.end) > Date.now();
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1"><p className="font-semibold">{q.to}</p><p className={`text-[15px] ${tone}`}>{text}</p></div>
      <p className="text-fg-muted">{when(q.start, q.end)}. {q.why}</p>
      {q.state === 'given' && q.means === 'car' && !q.back_at && <p>The team car{drivers ? `. Who may drive: ${drivers}` : ''}</p>}
      {q.state === 'given' && q.rider && <p>Moto: {q.rider.name}{q.rider.plate ? `, ${q.rider.plate}` : ''} <a className="link whitespace-nowrap" href={`tel:+${q.rider.phone}`}>{phoneText(q.rider.phone)}</a></p>}
      {q.note && <p>“{q.note}”</p>}
      {q.back_at && q.km_in !== null && q.km_out !== null && <p className="text-[15px] text-fg-muted">{(q.km_in - q.km_out).toLocaleString('en-US')} km</p>}
      <Km q={q} />
      {open && <button type="button" className="min-h-[44px] link" disabled={!!busy} onClick={() => { if (window.confirm('Cancel this ride?')) void act('c', 'cancel_ride', { p_id: q.id }); }}>Cancel this ride</button>}
      {error && <p role="alert" className="text-danger">{error}</p>}
    </li>
  );
}
