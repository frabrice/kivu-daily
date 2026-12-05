import { useEffect, useState, useCallback } from 'react';
import { supabase, Notification } from './supabase';

export function useNotifications(userId: string | undefined, limit = 30) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!userId) return;
    const { data } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);
    setNotifications((data as Notification[]) ?? []);
    setLoading(false);
  }, [userId, limit]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel(`notifications-${userId}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [userId, load]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const setRead = async (id: string, read: boolean) => {
    setNotifications((list) => list.map((n) => (n.id === id ? { ...n, read } : n)));
    await supabase.from('notifications').update({ read }).eq('id', id);
  };
  const markRead = (id: string) => setRead(id, true);
  const markUnread = (id: string) => setRead(id, false);

  const markAllRead = async () => {
    if (!userId) return;
    setNotifications((list) => list.map((n) => ({ ...n, read: true })));
    await supabase.from('notifications').update({ read: true }).eq('user_id', userId).eq('read', false);
  };

  return { notifications, unreadCount, loading, markRead, markUnread, markAllRead, reload: load };
}

/** Calls `onNew` for each notification that arrives while the app is open. */
export function useNewNotifications(userId: string | undefined, onNew: (n: Notification) => void) {
  useEffect(() => {
    if (!userId) return;
    const channel = supabase
      .channel(`notifications-new-${userId}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, (p) => onNew(p.new as Notification))
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps
}
