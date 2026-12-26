import { ReactNode, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, Car, CircleDollarSign, Clock, ExternalLink, Flag, MapPin, Plus, Star, Timer, User } from 'lucide-react';
import Modal from '../Modal';
import { TripStage } from './TripsStage';
import { DISPATCH_LABEL, kigaliTime, loadTripDetail, mapsRoute, minutesBetween, PAYMENT_LABEL, PlatformTrip, statusOf } from '../../lib/trips';
import { EntityLink } from '../../os/EntityLink';
import { Label, rwf } from '../../ui/kit';

/** Everything about one trip: its way on the map, its steps, its money and its people. */
export default function TripPanel({ trip: t, company, tag, nameOf, canTag, onAssign, onClose }: {
  trip: PlatformTrip; company: { id: string; name: string } | null; tag: { added_by: string | null; added_at: string; status: string; verified_by: string | null; verified_at: string | null } | null;
  nameOf: (id: string | null | undefined) => string; canTag: boolean; onAssign: () => void; onClose: () => void;
}) {
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof loadTripDetail>> | null>(null);
  useEffect(() => { loadTripDetail(t.id).then(setDetail); }, [t.id]);
  const st = statusOf(t.status);
  const route = mapsRoute(t);
  const extras = ((detail?.raw?.extra_costs as { amount: number; reason: string }[] | undefined) ?? []);
  const steps: { label: string; at: string | null; note?: string }[] = [
    { label: 'Requested', at: t.requested_at ?? t.created_at },
    ...(t.is_scheduled ? [{ label: 'Pickup booked for', at: t.scheduled_pickup_time }] : []),
    { label: 'Driver accepted', at: t.accepted_at, note: minutesBetween(t.requested_at, t.accepted_at) !== null ? `after ${minutesBetween(t.requested_at, t.accepted_at)} min` : undefined },
    { label: 'Ride started', at: t.started_at, note: minutesBetween(t.accepted_at, t.started_at) !== null ? `${minutesBetween(t.accepted_at, t.started_at)} min to pick up` : undefined },
    t.status === 'cancelled'
      ? { label: 'Cancelled', at: t.cancelled_at }
      : { label: 'Completed', at: t.completed_at, note: minutesBetween(t.started_at, t.completed_at) !== null ? `${minutesBetween(t.started_at, t.completed_at)} min ride` : undefined },
  ];
  const row = (label: ReactNode, value: ReactNode) => <div className="flex justify-between gap-3 py-1 text-small"><span className="text-fg-muted">{label}</span><span className="text-right tabular-nums">{value}</span></div>;
  return (
    <Modal open onClose={onClose} title={`Trip #${t.id}`} subtitle={`${kigaliTime(t.created_at)} · ${t.vehicle_type ?? ''} · ${DISPATCH_LABEL[t.dispatch_method ?? ''] ?? t.dispatch_method ?? ''}`} maxWidth="max-w-2xl">
      <div className="space-y-5">
        <TripStage key={t.id} trip={t} />
        <div className="flex flex-wrap items-center gap-2">
          <Label tone={st.tone}>{st.label}</Label>
          {t.fraud_flag && <Label tone="danger" icon={Flag}>Flagged by the platform</Label>}
          {t.code_verified && <Label tone="success">Trip code checked</Label>}
          {company ? <Link to={`/trips/companies?c=${company.id}`}><Label tone="info" icon={Building2}>{company.name}</Label></Link> : canTag && <button onClick={onAssign} className="btn-secondary text-caption"><Plus size={13} /> Add to company</button>}
          {t.rejected_driver_count > 0 && <Label tone="attention">{t.rejected_driver_count} driver{t.rejected_driver_count === 1 ? '' : 's'} declined</Label>}
          {route && <a href={route} target="_blank" rel="noreferrer" className="ml-auto btn-ghost text-caption"><ExternalLink size={13} /> Route on Google Maps</a>}
        </div>

        {company && tag && (
          <p className="text-small rounded-lg bg-inset px-3 py-2">
            <Building2 size={13} className="inline mr-1.5 text-fg-subtle" />Added to <b>{company.name}</b> by <b>{nameOf(tag.added_by)}</b> · {kigaliTime(tag.added_at)}
            {tag.status === 'verified' ? <> · verified by <b>{nameOf(tag.verified_by)}</b>{tag.verified_at ? ` · ${kigaliTime(tag.verified_at)}` : ''}</> : <span className="text-attention"> · waiting for verification by Finance or Administration</span>}
          </p>
        )}
        <section>
          <h3 className="text-body font-semibold mb-2 flex items-center gap-1.5"><Clock size={14} /> Timeline</h3>
          <ol className="space-y-1.5">
            {steps.map((s) => (
              <li key={s.label} className="flex items-center gap-2 text-small">
                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${s.at ? (s.label === 'Cancelled' ? 'bg-danger' : 'bg-success') : 'bg-line-strong'}`} />
                <span className={`w-36 ${s.at ? '' : 'text-fg-subtle'}`}>{s.label}</span>
                <span className="tabular-nums">{s.at ? kigaliTime(s.at) : '—'}</span>
                {s.note && <span className="text-caption text-fg-muted">· {s.note}</span>}
              </li>
            ))}
          </ol>
          {!!detail?.log.length && <p className="mt-2 text-caption text-fg-muted">Seen by our sync: {detail.log.map((l) => `${statusOf(l.status).label} (${kigaliTime(l.seen_at, false)})`).join(' → ')}</p>}
        </section>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <section className="rounded-lg border border-line p-3">
            <h3 className="text-body font-semibold mb-1.5 flex items-center gap-1.5"><MapPin size={14} /> Route</h3>
            <p className="text-small"><span className="text-success font-medium">From</span> {t.pickup_address ?? '—'}</p>
            <p className="text-small mt-1"><span className="text-danger font-medium">To</span> {t.destination_address ?? '—'}</p>
            {row('Distance', (t.actual_distance_km ?? t.estimated_distance_km) !== null ? `${Number(t.actual_distance_km ?? t.estimated_distance_km).toFixed(1)} km${t.actual_distance_km === null ? ' (estimated)' : ''}` : '—')}
            {row('Duration', (t.actual_duration_minutes ?? t.estimated_duration_minutes) !== null ? `${Math.round(Number(t.actual_duration_minutes ?? t.estimated_duration_minutes))} min${t.actual_duration_minutes === null ? ' (estimated)' : ''}` : '—')}
            {row('Passengers', t.passenger_count ?? '—')}
          </section>
          <section className="rounded-lg border border-line p-3">
            <h3 className="text-body font-semibold mb-1.5 flex items-center gap-1.5"><CircleDollarSign size={14} /> Fare</h3>
            {row('Base', t.base_fare !== null ? rwf(Number(t.base_fare)) : '—')}
            {row('Distance', t.distance_fare !== null ? rwf(Number(t.distance_fare)) : '—')}
            {row('Time', t.time_fare !== null ? rwf(Number(t.time_fare)) : '—')}
            {Number(t.waiting_fee) > 0 && row(`Waiting (${t.waiting_minutes} min)`, rwf(Number(t.waiting_fee)))}
            {extras.map((x, i) => <div key={i}>{row(`Extra: ${x.reason}`, rwf(Number(x.amount)))}</div>)}
            {Number(t.surge_multiplier) > 1 && row('Surge', `× ${t.surge_multiplier}`)}
            <div className="border-t border-line-muted mt-1 pt-1">{row(<b>Total</b>, <b>{t.total_fare !== null ? rwf(Number(t.total_fare)) : '—'}</b>)}</div>
            {row('Payment', `${PAYMENT_LABEL[t.payment_method ?? ''] ?? t.payment_method ?? '—'} · ${t.payment_status === 'success' ? 'paid' : t.payment_status ?? '—'}`)}
          </section>
          <section className="rounded-lg border border-line p-3">
            <h3 className="text-body font-semibold mb-1.5 flex items-center gap-1.5"><User size={14} /> Rider</h3>
            <p className="text-small">{t.rider_name ?? '—'} <span className="text-fg-muted">· {t.rider_kind === 'guest' ? 'booked for a guest' : t.rider_kind === 'app' ? 'rider app' : 'unknown'}</span></p>
            {t.rider_phone && <a href={`tel:${t.rider_phone}`} className="link text-small">{t.rider_phone}</a>}
            {t.rider_rating !== null && <p className="text-small mt-1 flex items-center gap-1"><Star size={12} className="text-attention" /> Rated the trip {t.rider_rating}/5</p>}
            {t.rider_feedback && <p className="text-caption text-fg-muted mt-0.5">“{t.rider_feedback}”</p>}
          </section>
          <section className="rounded-lg border border-line p-3">
            <h3 className="text-body font-semibold mb-1.5 flex items-center gap-1.5"><Car size={14} /> Driver & car</h3>
            {t.driver_name ? <>
              <p className="text-small">{t.kivu_driver_id ? <EntityLink type="driver" id={t.kivu_driver_id} label={t.driver_name} /> : t.driver_name}{Number(t.driver_rating) > 0 && <span className="text-fg-muted"> · {Number(t.driver_rating).toFixed(1)}★</span>}</p>
              {t.driver_phone && <a href={`tel:${t.driver_phone}`} className="link text-small">{t.driver_phone}</a>}
              <p className="text-small mt-1">{t.kivu_vehicle_id ? <EntityLink type="car" id={t.kivu_vehicle_id} label={t.vehicle_plate ?? ''} className="font-mono" /> : <span className="font-mono">{t.vehicle_plate}</span>} <span className="text-fg-muted">{t.vehicle_label}</span></p>
              {(t.kivu_driver_id || t.kivu_vehicle_id) && <span className="mt-1 inline-block"><Label tone="accent">Our fleet</Label></span>}
            </> : <p className="text-small text-fg-muted">No driver assigned.</p>}
            {t.driver_rating_of_rider !== null && <p className="text-small mt-1 flex items-center gap-1"><Star size={12} className="text-attention" /> Rated the rider {t.driver_rating_of_rider}/5</p>}
            {t.driver_feedback && <p className="text-caption text-fg-muted mt-0.5">“{t.driver_feedback}”</p>}
          </section>
        </div>
        <p className="text-caption text-fg-muted flex items-center gap-1.5"><Timer size={12} /> Last changed {kigaliTime(t.status_changed_at)} · distance from {t.distance_source?.replace(/_/g, ' ') ?? '—'}</p>
      </div>
    </Modal>
  );
}
