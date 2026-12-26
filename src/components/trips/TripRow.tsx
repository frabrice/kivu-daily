import { Building2, Flag } from 'lucide-react';
import { kigaliTime, PAYMENT_LABEL, PlatformTrip, shortAddress, statusOf } from '../../lib/trips';
import { outcomeOf } from '../../lib/tripsMotion';
import { EntityLink } from '../../os/EntityLink';
import { Label, rwf } from '../../ui/kit';

const COLOR = { done: 'text-[#1FA98A]', cancelled: 'text-[#E0703A]', live: 'text-attention' };

/** A trip as the journey it was: from, the way, to. */
export default function TripRow({ trip: t, company, pick, onOpen }: {
  trip: PlatformTrip; company?: { name: string; waiting: boolean; by: string } | null;
  pick?: { on: boolean; can: boolean; toggle: () => void } | null; onOpen: () => void;
}) {
  const st = statusOf(t.status), out = outcomeOf(t.status), km = Number(t.actual_distance_km ?? t.estimated_distance_km ?? 0);
  return (
    <li className={`trip-row group relative grid grid-cols-[1fr_auto] gap-x-5 gap-y-3 border-b border-line-muted px-3 py-5 transition-colors hover:bg-hover/70 md:grid-cols-[92px_minmax(0,1fr)_190px_132px] md:items-center md:px-4 ${pick?.on ? 'bg-accent/5' : ''}`}>
      <button type="button" onClick={onOpen} aria-label={`Open trip ${t.id}, ${st.label}`} className="absolute inset-0 rounded-[10px]" />
      <div className="flex items-center gap-2.5 md:block">
        <p className="text-[20px] font-semibold leading-tight tracking-[-0.02em] tabular-nums">{kigaliTime(t.created_at, false)}</p>
        <p className="flex items-center gap-1.5 text-[12px] tabular-nums text-fg-muted">
          {pick?.can && <input type="checkbox" checked={pick.on} onChange={pick.toggle} aria-label={`Select trip ${t.id}`} className="relative z-10 h-4 w-4" />}#{t.id}
        </p>
      </div>
      <div className="col-span-2 row-start-2 min-w-0 md:col-span-1 md:row-start-auto">
        {/* On a phone the two places stand one under the other, so both can be read. */}
        <div className="flex gap-3 md:hidden">
          <span className={`flex w-2.5 shrink-0 flex-col items-center py-[7px] ${COLOR[out]}`} aria-hidden="true">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full border-2 border-current" /><span className="w-[2px] flex-1 bg-line" /><span className="h-2.5 w-2.5 shrink-0 rounded-full bg-current" />
          </span>
          <div className="min-w-0 flex-1 space-y-1.5"><p className="truncate font-medium">{shortAddress(t.pickup_address)}</p><p className="truncate font-medium">{shortAddress(t.destination_address)}</p></div>
          {km > 0 && <span className="self-center whitespace-nowrap text-[13px] tabular-nums text-fg-muted">{km.toFixed(1)} km</span>}
        </div>
        <div className="hidden items-center gap-3 md:flex">
          <p className="min-w-0 max-w-[38%] truncate font-medium" title={t.pickup_address ?? undefined}>{shortAddress(t.pickup_address)}</p>
          <span className={`flex min-w-[56px] flex-1 items-center ${COLOR[out]}`} aria-hidden="true">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full border-2 border-current" />
            <span className="trip-line h-[2px] flex-1" />
            {km > 0 && <span className="whitespace-nowrap px-2 text-[12px] tabular-nums text-fg-muted">{km.toFixed(1)} km</span>}
            <span className="trip-line h-[2px] flex-1" />
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-current" />
          </span>
          <p className="min-w-0 max-w-[38%] truncate font-medium" title={t.destination_address ?? undefined}>{shortAddress(t.destination_address)}</p>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-fg-muted">
          <Label tone={st.tone}>{st.label}</Label>
          {t.is_scheduled && <span>Booked for {kigaliTime(t.scheduled_pickup_time)}</span>}
          {t.fraud_flag && <Label tone="danger" icon={Flag}>Flagged</Label>}
          {company && <span title={`Added by ${company.by}`}><Label tone={company.waiting ? 'attention' : 'info'} icon={Building2}>{company.name}{company.waiting ? ' · to verify' : ''}</Label></span>}
          <span className="truncate">{t.rider_name ?? 'No rider name'}{t.rider_kind === 'guest' ? ', guest' : ''}</span>
        </div>
      </div>
      <div className="min-w-0 text-[14px]">
        <p className="truncate">{t.kivu_driver_id ? <span className="relative z-10"><EntityLink type="driver" id={t.kivu_driver_id} label={t.driver_name ?? 'Driver'} /></span> : t.driver_name ?? <span className="text-fg-subtle">No driver</span>}</p>
        {t.vehicle_plate && <p className="flex items-center gap-1.5 truncate text-[13px] text-fg-muted">
          {t.kivu_vehicle_id ? <span className="relative z-10"><EntityLink type="car" id={t.kivu_vehicle_id} label={t.vehicle_plate} className="font-mono" /></span> : <span className="font-mono">{t.vehicle_plate}</span>}
          {(t.kivu_driver_id || t.kivu_vehicle_id) && <Label tone="accent">Ours</Label>}
        </p>}
      </div>
      <div className="col-start-2 row-start-1 text-right md:col-start-auto md:row-start-auto">
        <p className={`text-[17px] font-semibold tabular-nums ${out === 'cancelled' ? 'text-fg-subtle line-through decoration-1' : ''}`}>{t.total_fare !== null ? rwf(Number(t.total_fare)) : '—'}</p>
        <p className="text-[13px] text-fg-muted">{PAYMENT_LABEL[t.payment_method ?? ''] ?? t.payment_method ?? ''}{out === 'done' && (t.payment_status === 'success' ? ', paid' : `, ${t.payment_status ?? 'not paid'}`)}</p>
      </div>
    </li>
  );
}
