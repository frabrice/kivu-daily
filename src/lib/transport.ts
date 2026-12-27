import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { Access } from '../os/access';
import { errorText } from './checkIns';
import { kFormat, kigaliDay, kigaliToday } from './kigali';
import { ShiftSlot } from './shifts';
import { shiftDay } from './fleet';
import { RideTimes } from './transportRules';

// Internal transport: motos for the Call Center, rides for the whole team, the
// team car (migration 20270105090000). Everything is written by functions.

export interface RiderCard { name: string; phone: string; plate: string | null }
export interface MyRide extends RideTimes { id: string; day: string; slot: ShiftSlot; car: boolean; rider: RiderCard | null; not_ready_at: string | null }
export interface MyRides { agent: boolean; me: { point: string | null; phone: string | null; alone: boolean } | null; ready: boolean; holder: string | null; rides: MyRide[] }

export type RideKind = 'danger' | 'customer' | 'meeting' | 'errand';
export const RIDE_KIND: Record<RideKind, string> = { danger: 'Danger or accident', customer: 'A customer, car or driver waits', meeting: 'Meeting with a fixed time', errand: 'Errand' };
export type RequestState = 'waiting' | 'md' | 'given' | 'no' | 'cancelled';
export interface RideRequest {
  id: string; by: string; by_id: string; kind: RideKind; from: string | null; to: string; why: string; start: string; end: string; far: boolean; state: RequestState; means: 'car' | 'moto' | null;
  rider: RiderCard | null; note: string | null; due: string; answered: string | null; km_out: number | null; km_in: number | null; left_at: string | null; back_at: string | null; asked: string;
}
export interface MyRequests { holder: string | null; car: { plate: string; drivers: string | null } | null; mine: RideRequest[]; busy: { start: string; end: string }[] }

export interface RidesNow {
  no_moto: { id: string; name: string; phone: string | null; point: string | null; way: 'in' | 'out'; at: string; change: string; said: string }[];
  not_home: { id: string; name: string; phone: string | null; at: string; asked: string; no_answer: string | null }[];
  riders: { id: string; name: string; phone: string; spare: boolean }[]; car: { plate: string; drivers: string | null; busy_until: string | null } | null;
}
export interface Rider { id: string; name: string; phone: string; plate: string | null; spare: boolean; ok: boolean; licence_ends: string | null; insurance_ends: string | null; checked_at: string | null; price: number | null }
export interface BoardRide extends RideTimes { id: string; day: string; slot: ShiftSlot; agent_id: string; name: string; phone: string | null; point: string | null; rider_id: string | null; car: boolean; not_ready_at: string | null; asked_home_at: string | null }
export interface MotoList { day: string; rider_id: string; text: string | null; sent_at: string | null; no: boolean; yes_at: string | null; changed: boolean | null }
export interface MotoWeek { id: string; week: string; rider: string; phone: string; planned: number; missed: number; price: number | null; amount: number | null; paid: string | null }
export interface TransportBoard {
  lead: boolean; papers: boolean; pay: boolean; md: boolean; head: boolean; holds: boolean; me: string; holder: string | null; last_week: string; riders: Rider[]; weeks: MotoWeek[];
  rides?: BoardRide[]; lists?: MotoList[]; people?: { id: string; name: string; point: string | null; phone: string | null; alone: boolean; travel: number; real: number | null }[]; requests?: RideRequest[];
  car?: { id: string; plate: string; drivers: string | null } | null; cars?: { id: string; plate: string }[]; to_send?: number; week?: { ok: number; of: number; late_moto: number }; late_self?: number; plan_until?: string | null;
}
export interface TransportLine {
  riders_check: number; to_pay: number; no_price: number; ok?: number; of?: number; late_moto?: number; waiting?: number; late?: number; md?: number; car_used?: number; riders?: number; no_rider?: number; to_send?: number; week_to_send?: number; no_point?: number; car_set?: boolean;
}

/** Who plans the rides, checks the riders' papers, or pays them. */
export const seesTransport = (a: Access) => a.isMd || ['internal_transport', 'route_call_center', 'fines_tracker', 'car_recovery'].some((d) => a.duties.has(d as never));

async function call<T>(fn: string): Promise<T> { const { data, error } = await supabase.rpc(fn); if (error) throw error; return data as T; }
export const useMyRides = (enabled = true) => useQuery({ queryKey: ['my-rides'], enabled, refetchInterval: 60_000, queryFn: () => call<MyRides>('my_rides') });
export const useMyRequests = () => useQuery({ queryKey: ['my-requests'], refetchInterval: 60_000, queryFn: () => call<MyRequests>('my_requests') });
export const useRidesNow = (enabled = true) => useQuery({ queryKey: ['rides-now'], enabled, refetchInterval: 60_000, queryFn: () => call<RidesNow | null>('rides_now') });
export const useTransportBoard = () => useQuery({ queryKey: ['transport-board'], refetchInterval: 60_000, queryFn: () => call<TransportBoard>('transport_board') });
export const useTransportLine = (enabled = true) => useQuery({ queryKey: ['transport-line'], enabled, refetchInterval: 60_000, queryFn: () => call<TransportLine | null>('transport_line') });

/** One write: says what went wrong, reads everything again when it worked. */
export function useRideAct() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const act = async (key: string, fn: string, args: Record<string, unknown> = {}) => {
    setBusy(key); setError('');
    const { data, error: e } = await supabase.rpc(fn, args);
    if (e) setError(errorText(e, 'It was not saved. Check the connection and try again.'));
    else await Promise.all(['my-rides', 'my-requests', 'rides-now', 'transport-board', 'transport-line', 'cc-scores'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
    setBusy('');
    return { ok: !e, data: data as unknown };
  };
  return { busy, error, setError, act };
}

export const hhmm = (x: string | number) => kFormat(x, 'en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
/** Today, Tomorrow, or Tuesday 5 January. */
export function dayWord(day: string): string {
  const today = kigaliToday();
  return day === today ? 'Today' : day === shiftDay(today, 1) ? 'Tomorrow' : day === shiftDay(today, -1) ? 'Yesterday' : kFormat(`${day}T10:00:00Z`, 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}
export function when(start: string, end: string): string {
  const a = kigaliDay(start), b = kigaliDay(end);
  return a === b ? `${dayWord(a)}, ${hhmm(start)} to ${hhmm(end)}` : `${dayWord(a)} ${hhmm(start)} to ${dayWord(b).toLowerCase()} ${hhmm(end)}`;
}
export const waTo = (phone: string, text?: string) => `https://wa.me/${phone.replace(/\D/g, '').replace(/^0/, '250')}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
export const weekText = (w: string) => { const f = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`; return `${f(w)} to ${f(shiftDay(w, 6))}`; };
/** The same inside a sentence: "today", but "Tuesday 5 January". */
export const dayIn = (day: string) => { const w = dayWord(day); return w.includes(' ') ? w : w.toLowerCase(); };
