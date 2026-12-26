import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { Access } from '../os/access';

// Answers, messages to drivers and car owners, and news to the team
// (migration 20270104100000). Everything is written by functions of the database.

export type Topic = 'booking' | 'fare' | 'app' | 'lost' | 'driver' | 'car' | 'money' | 'fine' | 'join' | 'other';
export const TOPIC: Record<Topic, string> = { booking: 'Booking a ride', fare: 'Price of a ride', app: 'The app does not work', lost: 'Lost item', driver: 'Complaint about a driver', car: 'A car', money: 'Money and payments', fine: 'Fines', join: 'Joining as a driver', other: 'Something else' };
export const TOPICS = Object.entries(TOPIC) as [Topic, string][];
export type Source = 'whatsapp' | 'phone' | 'email' | 'mr_kivu' | 'other';
export const SOURCE: Record<Source, string> = { whatsapp: 'WhatsApp', phone: 'Phone', email: 'Email', mr_kivu: 'Mr. Kivu', other: 'In person' };
export type FromKind = 'customer' | 'driver' | 'owner' | 'client' | 'other';
export const FROM: Record<FromKind, string> = { customer: 'Customer', driver: 'Driver', owner: 'Car owner', client: 'Business client', other: 'Other' };
export type Urgent = 'danger' | 'press' | 'leaving';
export const URGENT: Record<Urgent, string> = { danger: 'Accident or danger', press: 'The press', leaving: 'An owner wants to leave' };
/** Who can be asked, and for what. */
export const DEPTS: [string, string][] = [
  ['car_recovery', 'Cars, drivers’ money, owner payments'], ['fines_tracker', 'Fines and papers'], ['driver_success', 'Driver success'],
  ['refund_approver', 'Refunds'], ['route_it', 'The app and IT'], ['internal_transport', 'Transport of the team'], ['route_md', 'Administration'],
];
export type Lang = 'rw' | 'en' | 'fr';
export const LANG: Record<Lang, string> = { rw: 'Kinyarwanda', en: 'English', fr: 'French' };
export const LANGS: Lang[] = ['rw', 'en', 'fr'];

export interface CommAsk {
  id: string; source: Source; from_kind: FromKind; name: string | null; phone: string | null; email: string | null; topic: Topic; question: string; urgent: Urgent | null;
  created_by: string | null; by: string | null; created_at: string; due_at: string;
  with_key: string | null; with_name: string | null; with_label: string | null; with_note: string | null; with_at: string | null; with_reply: string | null; with_replied_at: string | null; mine: boolean;
  answer: string | null; answered_at: string | null; answered_name: string | null;
}
export interface GoodAnswer { id: string; topic: Topic; question: string; rw: string | null; en: string | null; fr: string | null; sensitive: boolean; for_mr_kivu: boolean; state: 'waiting' | 'live' | 'returned'; note: string | null; by: string | null }
export interface MessageBoard {
  lead: boolean; agent: boolean; md: boolean; head: boolean; holds: boolean; me: string; holder: string | null;
  asks: CommAsk[]; answers: GoodAnswer[]; counted: number | null; counts: number | null; topics: Partial<Record<Topic, number>> | null; change: string | null;
}

export type Audience = 'drivers' | 'app_drivers' | 'owners' | 'clients';
export const AUDIENCE: Record<Audience, string> = { drivers: 'Our drivers', app_drivers: 'App drivers', owners: 'Car owners', clients: 'Business clients' };
export const bySms = (a: string) => a === 'drivers' || a === 'app_drivers';
export type About = 'general' | 'rules' | 'money';
export interface CommText { id: string; title: string; audience: Audience; about: About; rw: string | null; en: string | null; fr: string | null; state: 'waiting_head' | 'waiting_md' | 'live' | 'returned'; note: string | null; by: string | null; last: string | null }
export interface CommSend { id: string; title: string; audience: Audience | 'owner_news' | 'test'; channel: 'sms' | 'email'; send_at: string; status: 'planned' | 'sending' | 'sent' | 'stopped'; cost: number; by: string | null; people: number; ok: number; bad: number; failed: string[]; example: string | null }
export interface WriteBoard { md: boolean; head: boolean; price: number | null; limit: number | null; spent: number; tested: boolean; people: Record<Audience, number>; texts: CommText[]; sends: CommSend[] }

export interface OwnerRow {
  id: string; name: string; phone: string | null; wa: string | null; email: string | null; lang: Lang | null;
  cars: { plate: string; driver: boolean; trips: number }[]; money: { due: number; paid: number; old: number; costs: number }; note: string | null;
  checked_at: string | null; checked_by: string | null; changed: boolean; sent_at: string | null; sent_how: 'email' | 'whatsapp' | null; text: string;
  last_call: string | null; letter: boolean | null; meeting: boolean | null; calls: { at: string; by: string | null; reached: boolean; note: string | null }[];
}
export interface OwnerBoard { week: string; can_check: boolean; can_send: boolean; owners: OwnerRow[] }

export interface CommLine {
  mine: number; waiting?: number; oldest?: string | null; late?: number; urgent?: number; owners?: number; heard?: number; checked?: number; to_check?: number; texts_wait?: number; answers_wait?: number; news_wait?: number; returned?: number; sms_on?: boolean;
}

/** Who opens the waiting list: the Call Center, and whoever can be asked something. */
export const seesMessages = (a: Access) => a.in('call_center') || a.duties.has('communications') || DEPTS.some(([k]) => a.duties.has(k));
export const writesMessages = (a: Access) => a.isMd || a.duties.has('communications') || a.duties.has('route_call_center');
/** The car owners' names and phones: not for the head or the agents. */
export const seesOwnerNews = (a: Access) => a.isMd || a.duties.has('communications') || a.duties.has('car_recovery');

async function call<T>(fn: string): Promise<T> { const { data, error } = await supabase.rpc(fn); if (error) throw error; return data as T; }
export const useMessageBoard = () => useQuery({ queryKey: ['message-board'], refetchInterval: 60_000, queryFn: () => call<MessageBoard>('message_board') });
export const useWriteBoard = (enabled = true) => useQuery({ queryKey: ['write-board'], enabled, refetchInterval: 60_000, queryFn: () => call<WriteBoard>('write_board') });
export const useOwnerNews = (enabled = true) => useQuery({ queryKey: ['owner-news'], enabled, refetchInterval: 2 * 60_000, queryFn: () => call<OwnerBoard>('owner_news_board') });
export const useCommLine = (enabled = true) => useQuery({ queryKey: ['comm-line'], enabled, refetchInterval: 60_000, queryFn: () => call<CommLine | null>('comm_line') });
export interface TeamNews { id: string; title: string; body: string; at: string }
export const useUnreadNews = (enabled = true) => useQuery({ queryKey: ['unread-news'], enabled, refetchInterval: 5 * 60_000, queryFn: () => call<TeamNews[]>('unread_news') });

export function useRefreshMessages() {
  const qc = useQueryClient();
  return () => Promise.all(['message-board', 'write-board', 'owner-news', 'comm-line', 'unread-news', 'team-news', 'cc-scores'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
}
