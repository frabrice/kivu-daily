import { useEffect, useState } from 'react';
import { Check, Route } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { phoneKey } from '../../lib/callTickets';
import { kigaliTime, PAYMENT_LABEL, shortAddress, statusOf } from '../../lib/trips';
import { Label } from '../../ui/kit';

// "This caller's trips" in the New call drawer (dashboard review, Dec 2026):
// once the phone number is typed, the last 5 trips where that number was the
// rider or the driver, with route, status, fare and payment. The agent picks
// the trip in question and it becomes the case's trip reference ("#id"),
// instead of free text that links to nothing.

type T = {
  id: number; status: string; requested_at: string | null; created_at: string | null; pickup_address: string | null; destination_address: string | null;
  total_fare: number | null; payment_method: string | null; payment_status: string | null; rider_phone: string | null; driver_name: string | null; rider_name: string | null;
};

export const tripRef = (id: number) => `#${id}`;

export default function CallerTrips({ phone, value, onPick }: { phone: string; value: string; onPick: (ref: string) => void }) {
  const key = phoneKey(phone);
  const [trips, setTrips] = useState<T[] | null>(null);
  useEffect(() => {
    if (key.length !== 9) { setTrips(null); return; }
    let live = true;
    const t = window.setTimeout(async () => {
      const { data } = await supabase.from('platform_trips')
        .select('id, status, requested_at, created_at, pickup_address, destination_address, total_fare, payment_method, payment_status, rider_phone, driver_name, rider_name')
        .or(`rider_phone.ilike.%${key}%,driver_phone.ilike.%${key}%`)
        .order('id', { ascending: false }).limit(5);
      if (live) setTrips((data as T[] | null) ?? []);
    }, 250);
    return () => { live = false; window.clearTimeout(t); };
  }, [key]);
  if (key.length !== 9 || trips === null) return null;
  if (!trips.length) return <p className="text-caption text-fg-muted">No trip found for this number in the Kivu Ride app.</p>;
  return (
    <div className="rounded-lg border border-line">
      <p className="px-3 py-2 text-caption font-medium text-fg-muted flex items-center gap-1.5 border-b border-line-muted"><Route size={12} /> This caller's last trips: tap the one they are calling about</p>
      <ul className="divide-y divide-line-muted">
        {trips.map((t) => {
          const st = statusOf(t.status), on = value.trim() === tripRef(t.id);
          const asRider = phoneKey(t.rider_phone) === key;
          return (
            <li key={t.id}>
              <button type="button" onClick={() => onPick(on ? '' : tripRef(t.id))} className={`w-full text-left px-3 py-2 hover:bg-hover flex items-start gap-2 ${on ? 'bg-accent/10' : ''}`}>
                <span className={`mt-0.5 w-4 h-4 rounded border shrink-0 flex items-center justify-center ${on ? 'bg-accent border-accent text-white' : 'border-line'}`}>{on && <Check size={11} />}</span>
                <span className="flex-1 min-w-0 text-small">
                  <span className="flex flex-wrap items-center gap-1.5"><b>#{t.id}</b> <span className="text-fg-muted">{kigaliTime(t.requested_at ?? t.created_at)}</span> <Label tone={st.tone}>{st.label}</Label> <span className="text-caption text-fg-muted">{asRider ? 'as rider' : 'as driver'}</span></span>
                  <span className="block text-caption text-fg-muted truncate">{shortAddress(t.pickup_address)} → {shortAddress(t.destination_address)}{asRider && t.driver_name ? ` · driver ${t.driver_name}` : !asRider && t.rider_name ? ` · rider ${t.rider_name}` : ''}</span>
                </span>
                <span className="text-right shrink-0">
                  <span className="block text-small font-semibold tabular-nums">{t.total_fare != null ? `${Math.round(Number(t.total_fare)).toLocaleString('en-US')} RWF` : '—'}</span>
                  <span className="block text-caption text-fg-muted">{PAYMENT_LABEL[t.payment_method ?? ''] ?? t.payment_method ?? ''}{t.payment_status ? ` · ${t.payment_status.replace(/_/g, ' ')}` : ''}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
