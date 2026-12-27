import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { Access } from '../os/access';
import { errorText } from './checkIns';
import { Place } from './roomRules';

// Meeting rooms (migration 20270108090000). Written by functions only.
export interface RoomMeeting { id: string; title: string; day: string; start: string; minutes: number; status: string; place: Place | null; place_note: string | null; room: string | null; screen: boolean; people: number; names: string; host: string | null; regular: boolean; by: string | null }
export interface Room { name: string; seats: number | null; screen: boolean; active: boolean }
export interface RoomBoard { keeper: string | null; mine: boolean; rooms: Room[]; returns: { id: string; room: string; title: string; day: string; start: string; why: 'cancelled' | 'time' | 'place' | 'room' }[]; meetings: RoomMeeting[] }
export interface RoomLine { mine: boolean; keeper: string | null; missing: number; week: number; unsaid: number; late: number; returns: number }
export interface TeamMeeting { start: string; place: Place; room: string | null; note: string | null; moved: string | null }

export const seesRooms = (a: Access) => a.isMd || a.duties.has('internal_transport') || a.duties.has('route_call_center');
async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> { const { data, error } = await supabase.rpc(fn, args); if (error) throw error; return data as T; }
export const useRoomBoard = () => useQuery({ queryKey: ['rooms', 'board'], refetchInterval: 60_000, queryFn: () => call<RoomBoard>('room_board') });
export const useRoomLine = (enabled = true) => useQuery({ queryKey: ['rooms', 'line'], enabled, refetchInterval: 60_000, queryFn: () => call<RoomLine | null>('room_line') });
export const useTeamMeeting = (team: 'call_center' | 'fleet', enabled = true) => useQuery({ queryKey: ['rooms', 'team', team], enabled, refetchInterval: 120_000, queryFn: () => call<TeamMeeting | null>('team_meeting_today', { p_team: team }) });

/** Saves, refreshes, and says in plain words what went wrong. */
export function useAct(keys: string[]) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const act = async <T,>(fn: string, args: Record<string, unknown>): Promise<{ ok: boolean; data: T | null }> => {
    setBusy(true); setError('');
    const { data, error: e } = await supabase.rpc(fn, args);
    if (e) { setBusy(false); setError(errorText(e, 'It was not saved. Try again.')); return { ok: false, data: null }; }
    await Promise.all(keys.map((k) => qc.invalidateQueries({ queryKey: [k] })));
    setBusy(false);
    return { ok: true, data: data as T };
  };
  return { busy, error, setError, act };
}
